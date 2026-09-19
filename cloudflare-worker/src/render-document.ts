import { Effect } from "effect"

import { Ocr } from "./services"
import {
  filenameForStem,
  isImageMime,
  PNG_MIME,
  type VisualBytes,
  type VisualDocument,
} from "./media"

export const toPngDocument = Effect.fn("toPngDocument")(function* (
  visual: VisualBytes,
  stem: string
) {
  if (isImageMime(visual.mimeType)) {
    return {
      bytes: visual.bytes,
      mimeType: visual.mimeType,
      filename: filenameForStem(stem, visual.mimeType),
    } satisfies VisualDocument
  }

  const ocr = yield* Ocr
  const png = yield* ocr.renderPdf(visual.bytes)

  return {
    bytes: png,
    mimeType: PNG_MIME,
    filename: filenameForStem(stem, PNG_MIME),
  } satisfies VisualDocument
})
