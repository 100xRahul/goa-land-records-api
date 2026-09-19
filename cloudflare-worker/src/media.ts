import { Buffer } from "node:buffer"
import { Match } from "effect"

import { extractPdfFromBytes, isPdf } from "./pdf"

export const PDF_MIME = "application/pdf" as const

export const PNG_MIME = "image/png" as const

export const JPEG_MIME = "image/jpeg" as const

export const GIF_MIME = "image/gif" as const

export const WEBP_MIME = "image/webp" as const

export type ImageMime =
  | typeof PNG_MIME
  | typeof JPEG_MIME
  | typeof GIF_MIME
  | typeof WEBP_MIME

export type VisualMime = typeof PDF_MIME | ImageMime

export type VisualBytes = {
  readonly bytes: ArrayBuffer
  readonly mimeType: VisualMime
}

/**
 * Output-side document: already base64 because that is the only shape MCP
 * accepts. Keeping bytes here forced an encode/decode round trip per page.
 */
export type VisualDocument = {
  readonly data: string
  readonly mimeType: VisualMime
  readonly filename: string
}

const startsWith = (
  bytes: Uint8Array,
  magic: ReadonlyArray<number>
): boolean => {
  if (bytes.length < magic.length) {
    return false
  }

  for (let index = 0; index < magic.length; index += 1) {
    if (bytes[index] !== magic[index]) {
      return false
    }
  }

  return true
}

const isPng = (bytes: Uint8Array): boolean =>
  startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const isJpeg = (bytes: Uint8Array): boolean =>
  startsWith(bytes, [0xff, 0xd8, 0xff])

const isGif = (bytes: Uint8Array): boolean =>
  startsWith(bytes, [0x47, 0x49, 0x46, 0x38])

const isWebp = (bytes: Uint8Array): boolean =>
  bytes.length >= 12 &&
  startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
  bytes[8] === 0x57 &&
  bytes[9] === 0x45 &&
  bytes[10] === 0x42 &&
  bytes[11] === 0x50

export const isImageMime = (mimeType: string): mimeType is ImageMime =>
  mimeType === PNG_MIME ||
  mimeType === JPEG_MIME ||
  mimeType === GIF_MIME ||
  mimeType === WEBP_MIME

export const sniffImageMime = (bytes: Uint8Array): ImageMime | undefined => {
  if (isPng(bytes)) {
    return PNG_MIME
  }

  if (isJpeg(bytes)) {
    return JPEG_MIME
  }

  if (isGif(bytes)) {
    return GIF_MIME
  }

  if (isWebp(bytes)) {
    return WEBP_MIME
  }

  return undefined
}

const copyBytes = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)

  return copy.buffer
}

export const extractVisualBytes = (
  bytes: Uint8Array
): VisualBytes | undefined => {
  const pdf = extractPdfFromBytes(bytes)

  if (pdf) {
    return { bytes: pdf, mimeType: PDF_MIME }
  }

  const imageMime = sniffImageMime(bytes)

  if (imageMime) {
    return { bytes: copyBytes(bytes), mimeType: imageMime }
  }

  if (isPdf(bytes)) {
    return { bytes: copyBytes(bytes), mimeType: PDF_MIME }
  }

  return undefined
}

export const extensionForMime = (mimeType: VisualMime): string =>
  Match.value(mimeType).pipe(
    Match.when(PDF_MIME, () => "pdf"),
    Match.when(PNG_MIME, () => "png"),
    Match.when(JPEG_MIME, () => "jpg"),
    Match.when(GIF_MIME, () => "gif"),
    Match.when(WEBP_MIME, () => "webp"),
    Match.orElse(() => "bin")
  )

export const filenameForStem = (stem: string, mimeType: VisualMime): string =>
  `${stem}.${extensionForMime(mimeType)}`

export const toBase64Bytes = (bytes: Uint8Array): string =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64")

export const toBase64 = (buffer: ArrayBuffer): string => toBase64Bytes(new Uint8Array(buffer))

export const fromBase64 = (encoded: string): Uint8Array => {
  const decoded = Buffer.from(encoded, "base64")
  const bytes = new Uint8Array(decoded.byteLength)
  bytes.set(decoded)

  return bytes
}

/** Packed `/render-pdf` page lines are ASCII; latin1 copies bytes to a string with no UTF-8 work. */
export const asciiFromBytes = (bytes: Uint8Array): string =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1")

/**
 * PNG magic (89 50 4E 47 0D 0A 1A 0A) encodes to a fixed 11-character base64
 * prefix, so a rendered page can be validated without decoding it first.
 */
const PNG_BASE64_PREFIX = "iVBORw0KGgo"

export const isPngBase64 = (encoded: string): boolean =>
  encoded.startsWith(PNG_BASE64_PREFIX)
