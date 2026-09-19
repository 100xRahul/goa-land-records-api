import { Effect } from "effect"

import { ConfigError, NetworkError, OcrError } from "./errors"
import { Ocr } from "./services"
import {
  filenameForStem,
  isImageMime,
  PNG_MIME,
  toBase64,
  type VisualBytes,
  type VisualDocument,
} from "./media"

export type RenderedDocuments = {
  readonly documents: ReadonlyArray<VisualDocument>
  readonly pageCount: number
  readonly renderedPages: number
  readonly truncated: boolean
  /** Exact characters from the PDF's own text layer, when it has one. */
  readonly recordText?: string
}

export const toPngDocuments = Effect.fn("toPngDocuments")(function* (
  visual: VisualBytes,
  stem: string
): Effect.fn.Return<
  RenderedDocuments,
  ConfigError | NetworkError | OcrError,
  Ocr
> {
  if (isImageMime(visual.mimeType)) {
    return {
      documents: [
        {
          data: toBase64(visual.bytes),
          mimeType: visual.mimeType,
          filename: filenameForStem(stem, visual.mimeType),
        },
      ],
      pageCount: 1,
      renderedPages: 1,
      truncated: false,
    } satisfies RenderedDocuments
  }

  const ocr = yield* Ocr
  const rendered = yield* ocr.renderPdf(visual.bytes)
  const documents: VisualDocument[] = []

  for (let index = 0; index < rendered.pages.length; index += 1) {
    const page = rendered.pages[index]

    if (!page) {
      continue
    }

    documents.push({
      data: page,
      mimeType: PNG_MIME,
      filename: filenameForStem(`${stem}-p${index + 1}`, PNG_MIME),
    })
  }

  return {
    documents,
    pageCount: rendered.pageCount,
    renderedPages: documents.length,
    truncated: rendered.truncated,
  } satisfies RenderedDocuments
})

/**
 * Rasterise and read the text layer at the same time. Both are independent
 * round trips to the OCR box, so running them in sequence just added latency.
 */
export const toPngDocumentsWithText = Effect.fn("toPngDocumentsWithText")(
  function* (
    visual: VisualBytes,
    stem: string
  ): Effect.fn.Return<
    RenderedDocuments,
    ConfigError | NetworkError | OcrError,
    Ocr
  > {
    if (isImageMime(visual.mimeType)) {
      return yield* toPngDocuments(visual, stem)
    }

    const ocr = yield* Ocr

    const [rendered, recordText] = yield* Effect.all(
      [toPngDocuments(visual, stem), ocr.extractPdfText(visual.bytes)],
      { concurrency: 2 }
    )

    if (!recordText) {
      return rendered
    }

    return { ...rendered, recordText } satisfies RenderedDocuments
  }
)

export const toPngDocument = Effect.fn("toPngDocument")(function* (
  visual: VisualBytes,
  stem: string
) {
  const rendered = yield* toPngDocuments(visual, stem)
  const first = rendered.documents[0]

  if (!first) {
    return yield* new OcrError({ message: "PDF render returned no pages" })
  }

  return first
})
