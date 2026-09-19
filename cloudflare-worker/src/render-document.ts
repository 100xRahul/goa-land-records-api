import { Effect } from "effect"

import { OcrError } from "./errors"
import { Ocr } from "./services"
import {
  filenameForStem,
  isImageMime,
  PNG_MIME,
  type VisualBytes,
  type VisualDocument,
} from "./media"

export type RenderedDocuments = {
  readonly documents: ReadonlyArray<VisualDocument>
  readonly pageCount: number
  readonly renderedPages: number
  readonly truncated: boolean
}

export const toPngDocuments = Effect.fn("toPngDocuments")(function* (
  visual: VisualBytes,
  stem: string
) {
  if (isImageMime(visual.mimeType)) {
    return {
      documents: [
        {
          bytes: visual.bytes,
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
      bytes: page,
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
