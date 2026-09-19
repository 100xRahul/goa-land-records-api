import base64
import os
from io import BytesIO
from typing import Annotated

import ddddocr
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel

app = FastAPI(title="Goa Captcha OCR", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

OCR_API_KEY = os.getenv("OCR_API_KEY", "")
ocr = ddddocr.DdddOcr(show_ad=False)


def check_api_key(api_key: str | None) -> None:
    if OCR_API_KEY and api_key != OCR_API_KEY:
        raise HTTPException(status_code=401, detail="Unauthorized")


@app.get("/health")
def health() -> dict[str, str]:
    return {"ok": "true", "service": "goa-captcha-ocr"}


def _clean_captcha(text: str) -> str:
    return "".join(ch for ch in text if ch.isalnum())


def _captcha_variants(image_bytes: bytes) -> list[bytes]:
    variants = [image_bytes]

    try:
        from PIL import Image, ImageOps

        image = Image.open(BytesIO(image_bytes)).convert("L")
        image = ImageOps.autocontrast(image)
        scaled = image.resize(
            (max(1, image.width * 2), max(1, image.height * 2)),
            Image.Resampling.LANCZOS,
        )
        inverted = ImageOps.invert(scaled)

        for candidate in (scaled, inverted):
            buffer = BytesIO()
            candidate.save(buffer, format="PNG")
            variants.append(buffer.getvalue())
    except Exception:
        return variants

    return variants


@app.post("/ocr")
async def ocr_captcha(
    request: Request,
    x_api_key: Annotated[str | None, Header()] = None,
) -> dict[str, str]:
    check_api_key(x_api_key)
    image_bytes = await request.body()

    if not image_bytes:
        raise HTTPException(status_code=400, detail="Empty image body")

    cleaned = ""

    for variant in _captcha_variants(image_bytes):
        cleaned = _clean_captcha(ocr.classification(variant))

        if cleaned:
            return {"text": cleaned}

    return {"text": "", "error": "Could not read captcha"}


class PdfExtractRequest(BaseModel):
    pdf_base64: str


@app.post("/extract-pdf-text")
async def extract_pdf_text(
    body: PdfExtractRequest,
    x_api_key: Annotated[str | None, Header()] = None,
) -> dict[str, str | int]:
    """Optional helper for LLM pipelines: extract text from a PDF."""
    check_api_key(x_api_key)

    try:
        from pypdf import PdfReader
    except ImportError:
        raise HTTPException(
            status_code=501,
            detail="Install pypdf to enable PDF text extraction",
        )

    try:
        pdf_bytes = base64.b64decode(body.pdf_base64)
        reader = PdfReader(BytesIO(pdf_bytes))
        pages = [page.extract_text() or "" for page in reader.pages]
        text = "\n\n".join(pages).strip()
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=422, detail=f"PDF parse failed: {exc}")

    if not text:
        raise HTTPException(status_code=422, detail="No text found in PDF")

    return {"text": text, "page_count": len(pages)}


MAX_RENDER_WIDTH = 1600
RENDER_SCALE = 2
MAX_RENDER_PAGES = 6


def _fit_width(image):
    if image.width <= MAX_RENDER_WIDTH:
        return image.convert("RGB")

    ratio = MAX_RENDER_WIDTH / image.width
    resized = image.resize(
        (MAX_RENDER_WIDTH, max(1, int(image.height * ratio))),
    )
    return resized.convert("RGB")


def _stack_pages(images):
    if len(images) == 1:
        return images[0]

    from PIL import Image

    width = max(image.width for image in images)
    height = sum(image.height for image in images)
    stacked = Image.new("RGB", (width, height), (255, 255, 255))
    top = 0

    for image in images:
        stacked.paste(image, (0, top))
        top += image.height

    return stacked


@app.post("/render-pdf")
async def render_pdf(
    request: Request,
    x_api_key: Annotated[str | None, Header()] = None,
) -> Response:
    """Rasterize PDF pages to one PNG so multimodal MCP clients can read it."""
    check_api_key(x_api_key)
    pdf_bytes = await request.body()

    if not pdf_bytes:
        raise HTTPException(status_code=400, detail="Empty PDF body")

    try:
        import pypdfium2 as pdfium
    except ImportError as exc:
        raise HTTPException(
            status_code=501,
            detail="Install pypdfium2 to enable PDF rendering",
        ) from exc

    try:
        pdf = pdfium.PdfDocument(pdf_bytes)

        try:
            page_count = len(pdf)

            if page_count == 0:
                raise HTTPException(status_code=422, detail="PDF has no pages")

            pages = []

            for index in range(min(page_count, MAX_RENDER_PAGES)):
                page = pdf[index]
                bitmap = page.render(scale=RENDER_SCALE)
                pages.append(_fit_width(bitmap.to_pil()))

            image = _stack_pages(pages)
        finally:
            pdf.close()
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=422, detail=f"PDF render failed: {exc}") from exc

    buffer = BytesIO()
    image.save(buffer, format="PNG", optimize=True)

    return Response(content=buffer.getvalue(), media_type="image/png")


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
