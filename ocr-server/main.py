import base64
import os
from io import BytesIO
from typing import Annotated

import ddddocr
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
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


@app.post("/ocr")
async def ocr_captcha(
    request: Request,
    x_api_key: Annotated[str | None, Header()] = None,
) -> dict[str, str]:
    check_api_key(x_api_key)
    image_bytes = await request.body()

    if not image_bytes:
        raise HTTPException(status_code=400, detail="Empty image body")

    text = ocr.classification(image_bytes)
    cleaned = "".join(ch for ch in text if ch.isalnum())

    if not cleaned:
        raise HTTPException(status_code=422, detail="Could not read captcha")

    return {"text": cleaned}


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


@app.get("/")
def root() -> dict[str, object]:
    return {
        "service": "goa-captcha-ocr",
        "endpoints": {
            "health": "GET /health",
            "ocr": "POST /ocr",
            "extract_pdf_text": "POST /extract-pdf-text",
        },
    }
