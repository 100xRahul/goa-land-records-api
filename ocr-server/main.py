import base64
import json
import os
import threading
from io import BytesIO
from typing import Annotated, Iterator

import ddddocr
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

app = FastAPI(title="Goa Captcha OCR", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

OCR_API_KEY = os.getenv("OCR_API_KEY", "")
ocr = ddddocr.DdddOcr(show_ad=False)

# One ONNX session shared by every request, and it is not re-entrant. Endpoints
# now run on the threadpool, so guard it.
_ocr_lock = threading.Lock()


def check_api_key(api_key: str | None) -> None:
    if OCR_API_KEY and api_key != OCR_API_KEY:
        raise HTTPException(status_code=401, detail="Unauthorized")


@app.get("/health")
def health() -> dict[str, str]:
    return {"ok": "true", "service": "goa-captcha-ocr"}


def _clean_captcha(text: str) -> str:
    return "".join(ch for ch in text if ch.isalnum())


def _captcha_variants(image_bytes: bytes) -> Iterator[bytes]:
    """Yield lazily: the unmodified image usually wins, and the fallbacks cost
    a LANCZOS upscale plus two PNG encodes that were previously always paid."""
    yield image_bytes

    try:
        from PIL import Image, ImageOps

        image = Image.open(BytesIO(image_bytes)).convert("L")
        image = ImageOps.autocontrast(image)
        scaled = image.resize(
            (max(1, image.width * 2), max(1, image.height * 2)),
            Image.Resampling.LANCZOS,
        )
    except Exception:
        return

    for candidate in (scaled, ImageOps.invert(scaled)):
        buffer = BytesIO()
        candidate.save(buffer, format="PNG")
        yield buffer.getvalue()


def _classify(image_bytes: bytes) -> str:
    with _ocr_lock:
        return ocr.classification(image_bytes)


def _solve_captcha(image_bytes: bytes) -> dict[str, str]:
    for variant in _captcha_variants(image_bytes):
        cleaned = _clean_captcha(_classify(variant))

        if cleaned:
            return {"text": cleaned}

    return {"text": "", "error": "Could not read captcha"}


@app.post("/ocr")
async def ocr_captcha(
    request: Request,
    x_api_key: Annotated[str | None, Header()] = None,
) -> dict[str, str]:
    check_api_key(x_api_key)
    image_bytes = await request.body()

    if not image_bytes:
        raise HTTPException(status_code=400, detail="Empty image body")

    # ONNX inference and PIL work are blocking CPU. On the event loop they
    # serialised every concurrent caller and stalled /health along with them.
    return await run_in_threadpool(_solve_captcha, image_bytes)


def _extract_text(pdf_bytes: bytes) -> dict[str, str | int]:
    from pypdf import PdfReader

    reader = PdfReader(BytesIO(pdf_bytes))
    pages = [page.extract_text() or "" for page in reader.pages]

    return {"text": "\n\n".join(pages).strip(), "page_count": len(pages)}


@app.post("/extract-pdf-text")
async def extract_pdf_text(
    request: Request,
    x_api_key: Annotated[str | None, Header()] = None,
) -> dict[str, str | int]:
    """Exact text layer of a record PDF — occupant, khata, survey, areas and
    assessment as real characters rather than something read off a raster."""
    check_api_key(x_api_key)
    pdf_bytes = await request.body()

    if not pdf_bytes:
        raise HTTPException(status_code=400, detail="Empty PDF body")

    try:
        from pypdf import PdfReader  # noqa: F401
    except ImportError as exc:
        raise HTTPException(
            status_code=501,
            detail="Install pypdf to enable PDF text extraction",
        ) from exc

    try:
        result = await run_in_threadpool(_extract_text, pdf_bytes)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=422, detail=f"PDF parse failed: {exc}") from exc

    if not result["text"]:
        raise HTTPException(status_code=422, detail="No text found in PDF")

    return result


# Vision models downscale to roughly this on the long edge, so rendering past
# it buys nothing and costs render time, PNG size and upload bytes.
TARGET_LONG_EDGE = 1600
MIN_RENDER_SCALE = 1.0
MAX_RENDER_SCALE = 4.0
MAX_RENDER_PAGES = 20


def _render_scale(page) -> float:
    """Pick the scale that lands the long edge on target in a single pass.

    The old fixed 2x under-shot on small pages and over-shot on large ones,
    then a second resize cleaned up only the width — never the height.
    """
    long_edge_pt = max(page.get_width(), page.get_height())

    if long_edge_pt <= 0:
        return 2.0

    scale = TARGET_LONG_EDGE / long_edge_pt

    return min(MAX_RENDER_SCALE, max(MIN_RENDER_SCALE, scale))


def _png_bytes(image) -> bytes:
    buffer = BytesIO()
    # optimize=True is max-effort zlib and cost seconds per page on a
    # multi-page record; these bytes are base64'd and discarded either way.
    image.save(buffer, format="PNG", compress_level=6)
    return buffer.getvalue()


def _pack_pages(
    page_count: int,
    rendered: int,
    truncated: bool,
    pages: list[str],
) -> bytes:
    """Tiny JSON header, then one already-packed PNG per line.

    The Worker forwards those lines as MCP image data. A JSON array of pages
    would force it to parse megabytes just to peel the strings back out.
    """
    header = json.dumps(
        {
            "pageCount": page_count,
            "rendered": rendered,
            "truncated": truncated,
        },
        separators=(",", ":"),
    ).encode("ascii")
    parts = [header]

    for page in pages:
        parts.append(b"\n")
        parts.append(page.encode("ascii"))

    return b"".join(parts)


def _render_pages(pdf_bytes: bytes) -> bytes:
    import pypdfium2 as pdfium

    pdf = pdfium.PdfDocument(pdf_bytes)

    try:
        page_count = len(pdf)

        if page_count == 0:
            raise ValueError("PDF has no pages")

        rendered = min(page_count, MAX_RENDER_PAGES)
        pages: list[str] = []

        for index in range(rendered):
            page = pdf[index]
            bitmap = page.render(scale=_render_scale(page))
            image = bitmap.to_pil().convert("RGB")
            pages.append(base64.b64encode(_png_bytes(image)).decode("ascii"))
    finally:
        pdf.close()

    return _pack_pages(page_count, rendered, page_count > rendered, pages)


@app.post("/render-pdf")
async def render_pdf(
    request: Request,
    x_api_key: Annotated[str | None, Header()] = None,
) -> Response:
    """Rasterize each PDF page to its own PNG. Bytes stay in memory and are discarded with the request."""
    check_api_key(x_api_key)
    pdf_bytes = await request.body()

    if not pdf_bytes:
        raise HTTPException(status_code=400, detail="Empty PDF body")

    try:
        import pypdfium2  # noqa: F401
    except ImportError as exc:
        raise HTTPException(
            status_code=501,
            detail="Install pypdfium2 to enable PDF rendering",
        ) from exc

    try:
        packed = await run_in_threadpool(_render_pages, pdf_bytes)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=422, detail=f"PDF render failed: {exc}") from exc

    return Response(content=packed, media_type="application/vnd.goa.pages.v1")


@app.get("/")
def root() -> dict[str, object]:
    return {
        "service": "goa-captcha-ocr",
        "endpoints": {
            "health": "GET /health",
            "ocr": "POST /ocr",
            "extract_pdf_text": "POST /extract-pdf-text",
            "render_pdf": "POST /render-pdf",
        },
    }
