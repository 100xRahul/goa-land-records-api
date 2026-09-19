import { Context, Effect, Layer, Match, Schema } from "effect"

import type { Env } from "./env"
import { CaptchaError, ConfigError, NetworkError, OcrError } from "./errors"
import { type FormFields } from "./form"
import { fetchBytes } from "./http"
import { DropdownCache } from "./cache/dropdown-cache"
import { asciiFromBytes, isPngBase64, PNG_MIME, sniffImageMime, toBase64Bytes } from "./media"

/** Rasterising a 20-page record on a modest box outlasts the default budget. */
const RENDER_TIMEOUT_MS = 90_000

const EXTRACT_TEXT_TIMEOUT_MS = 30_000

const OcrResponse = Schema.Struct({
  text: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
})

const RenderPdfHeader = Schema.Struct({
  pageCount: Schema.Number,
  rendered: Schema.Number,
  truncated: Schema.Boolean,
})

const RenderPdfResponse = Schema.Struct({
  pageCount: Schema.Number,
  rendered: Schema.Number,
  truncated: Schema.Boolean,
  pages: Schema.Array(Schema.String),
})

const ExtractTextResponse = Schema.Struct({
  text: Schema.String,
  page_count: Schema.optional(Schema.Number),
})

/**
 * Pages stay base64 from the OCR server all the way to the MCP image block.
 * Decoding them here only to re-encode for the wire cost two full passes over
 * every page.
 */
export type RenderedPdf = {
  readonly pageCount: number
  readonly rendered: number
  readonly truncated: boolean
  readonly pages: ReadonlyArray<string>
}

export class AppConfig extends Context.Service<
  AppConfig,
  {
    readonly ocrServerUrl: string
    readonly ocrApiKey: string
    readonly apiKey: string | undefined
  }
>()("AppConfig") {}

type AppConfigValue = AppConfig["Service"]

const decodeOcrResponse = Schema.decodeUnknownEffect(OcrResponse)

const decodeRenderPdfHeader = Schema.decodeUnknownEffect(RenderPdfHeader)

const decodeRenderPdfResponse = Schema.decodeUnknownEffect(RenderPdfResponse)

const decodeExtractTextResponse = Schema.decodeUnknownEffect(ExtractTextResponse)

const ocrHeaders = (config: AppConfigValue, contentType: string): FormFields => {
  const headers: FormFields = { "Content-Type": contentType }

  if (config.ocrApiKey) {
    headers["X-API-Key"] = config.ocrApiKey
  }

  return headers
}

const ocrEndpoint = (ocrServerUrl: string, pathname: string): string => {
  const parsed = new URL(ocrServerUrl)
  parsed.pathname = pathname
  parsed.search = ""

  return parsed.href
}

const solveCaptcha = Effect.fn("solveCaptcha")(function* (
  config: AppConfigValue,
  bytes: ArrayBuffer,
  contentType: string
) {
  if (!config.ocrServerUrl) {
    return yield* new ConfigError({ message: "OCR_SERVER_URL is not configured" })
  }

  const result = yield* fetchBytes({
    method: "POST",
    url: config.ocrServerUrl,
    cookie: "",
    headers: ocrHeaders(
      config,
      contentType.split(";")[0] || "application/octet-stream"
    ),
    body: bytes,
    // A stale captcha is worthless; fail fast and let the caller fetch a new one.
    retry: false,
  }).pipe(
    Effect.catchTag("HttpStatusError", (error) =>
      Match.value(error.status).pipe(
        Match.when(422, () =>
          Effect.fail(
            new CaptchaError({
              message: "OCR could not read captcha. Retrying with a new image.",
            })
          )
        ),
        Match.orElse(() =>
          Effect.fail(
            new OcrError({
              message: `OCR server error (${error.status}): ${error.message}`,
            })
          )
        )
      )
    )
  )

  const parsedJson = yield* Effect.try({
    try: () => JSON.parse(result.text),
    catch: (cause) =>
      new OcrError({ message: "OCR server returned invalid JSON", cause }),
  })

  const decoded = yield* decodeOcrResponse(parsedJson).pipe(
    Effect.mapError(
      (error) => new OcrError({ message: `OCR response parse failed: ${error.message}` })
    )
  )

  const text = (decoded.text ?? "").replace(/\s+/g, "").trim()

  if (!text) {
    return yield* new CaptchaError({
      message: decoded.error || "OCR could not read captcha. Retrying with a new image.",
    })
  }

  return text
})

const HEADER_SCAN = 512

const newlineIndex = (bytes: Uint8Array, limit: number): number => {
  const end = bytes.length < limit ? bytes.length : limit

  for (let index = 0; index < end; index += 1) {
    if (bytes[index] === 0x0a) {
      return index
    }
  }

  return -1
}

const splitPageLines = (bytes: Uint8Array): string[] => {
  const pages: string[] = []
  let start = 0

  for (let index = 0; index <= bytes.length; index += 1) {
    if (index !== bytes.length && bytes[index] !== 0x0a) {
      continue
    }

    if (index > start) {
      pages.push(asciiFromBytes(bytes.subarray(start, index)))
    }

    start = index + 1
  }

  return pages
}

const parsePackedPages = Effect.fn("parsePackedPages")(function* (bytes: Uint8Array) {
  const split = newlineIndex(bytes, HEADER_SCAN)

  if (split < 2) {
    return undefined
  }

  const parsedJson = yield* Effect.try({
    try: () => JSON.parse(asciiFromBytes(bytes.subarray(0, split))),
    catch: () => undefined,
  }).pipe(Effect.catch(() => Effect.succeed(undefined)))

  if (parsedJson === undefined) {
    return undefined
  }

  const header = yield* decodeRenderPdfHeader(parsedJson).pipe(
    Effect.catch(() => Effect.succeed(undefined))
  )

  if (!header) {
    return undefined
  }

  const pages = splitPageLines(bytes.subarray(split + 1))

  if (pages.length === 0) {
    return undefined
  }

  for (const encoded of pages) {
    if (!isPngBase64(encoded)) {
      return yield* new OcrError({
        message: "PDF render included a page that was not a PNG",
      })
    }
  }

  return {
    pageCount: header.pageCount,
    rendered: pages.length,
    truncated: header.truncated || header.pageCount > pages.length,
    pages,
  } satisfies RenderedPdf
})

const renderPdf = Effect.fn("renderPdf")(function* (
  config: AppConfigValue,
  bytes: ArrayBuffer
) {
  if (!config.ocrServerUrl) {
    return yield* new ConfigError({ message: "OCR_SERVER_URL is not configured" })
  }

  const result = yield* fetchBytes({
    method: "POST",
    url: ocrEndpoint(config.ocrServerUrl, "/render-pdf"),
    cookie: "",
    headers: ocrHeaders(config, "application/pdf"),
    body: bytes,
    timeoutMs: RENDER_TIMEOUT_MS,
  }).pipe(
    Effect.catchTag(
      "HttpStatusError",
      (error) =>
        new OcrError({
          message: `PDF render error (${error.status}): ${error.message}`,
        })
    )
  )

  if (result.bytes.byteLength === 0) {
    return yield* new OcrError({ message: "PDF render returned an empty image" })
  }

  if (sniffImageMime(result.bytes) === PNG_MIME) {
    return {
      pageCount: 1,
      rendered: 1,
      truncated: false,
      pages: [toBase64Bytes(result.bytes)],
    } satisfies RenderedPdf
  }

  const packed = yield* parsePackedPages(result.bytes)

  if (packed) {
    return packed
  }

  const parsedJson = yield* Effect.try({
    try: () => JSON.parse(result.text),
    catch: () =>
      new OcrError({
        message: "PDF render returned neither PNG nor JSON pages",
      }),
  })

  const decoded = yield* decodeRenderPdfResponse(parsedJson).pipe(
    Effect.catch(
      () =>
        Effect.fail(
          new OcrError({
            message: "PDF render JSON was missing page images",
          })
        )
    )
  )

  const pages: string[] = []

  for (const encoded of decoded.pages) {
    if (!isPngBase64(encoded)) {
      return yield* new OcrError({
        message: "PDF render included a page that was not a PNG",
      })
    }

    pages.push(encoded)
  }

  if (pages.length === 0) {
    return yield* new OcrError({ message: "PDF render returned no pages" })
  }

  return {
    pageCount: decoded.pageCount,
    rendered: pages.length,
    truncated: decoded.truncated || decoded.pageCount > pages.length,
    pages,
  } satisfies RenderedPdf
})

/**
 * The DSLR RoR carries a real text layer — occupant, khata, survey, areas and
 * assessment as exact characters. Rasterising it and asking a vision model to
 * read the numbers back threw that away. Best-effort: a PDF without a text
 * layer is normal, so this never fails the fetch.
 */
const extractPdfText = Effect.fn("extractPdfText")(function* (
  config: AppConfigValue,
  bytes: ArrayBuffer
) {
  if (!config.ocrServerUrl) {
    return undefined
  }

  const result = yield* fetchBytes({
    method: "POST",
    url: ocrEndpoint(config.ocrServerUrl, "/extract-pdf-text"),
    cookie: "",
    headers: ocrHeaders(config, "application/pdf"),
    body: bytes,
    timeoutMs: EXTRACT_TEXT_TIMEOUT_MS,
    retry: false,
  }).pipe(Effect.catch(() => Effect.succeed(undefined)))

  if (!result) {
    return undefined
  }

  const parsedJson = yield* Effect.try({
    try: () => JSON.parse(result.text),
    catch: () => undefined,
  }).pipe(Effect.catch(() => Effect.succeed(undefined)))

  if (parsedJson === undefined) {
    return undefined
  }

  const decoded = yield* decodeExtractTextResponse(parsedJson).pipe(
    Effect.catch(() => Effect.succeed(undefined))
  )

  const text = decoded?.text.trim()

  return text ? text : undefined
})

export class Ocr extends Context.Service<
  Ocr,
  {
    readonly solve: (
      bytes: ArrayBuffer,
      contentType: string
    ) => Effect.Effect<string, CaptchaError | ConfigError | NetworkError | OcrError>
    readonly renderPdf: (
      bytes: ArrayBuffer
    ) => Effect.Effect<RenderedPdf, ConfigError | NetworkError | OcrError>
    readonly extractPdfText: (
      bytes: ArrayBuffer
    ) => Effect.Effect<string | undefined>
  }
>()("Ocr") {
  static readonly layer = Layer.effect(
    Ocr,
    Effect.gen(function* () {
      const config = yield* AppConfig

      return Ocr.of({
        solve: (bytes, contentType) => solveCaptcha(config, bytes, contentType),
        renderPdf: (bytes) => renderPdf(config, bytes),
        extractPdfText: (bytes) => extractPdfText(config, bytes),
      })
    })
  )
}

export const appLayer = (env: Env): Layer.Layer<AppConfig | Ocr | DropdownCache> => {
  const configLayer = Layer.succeed(
    AppConfig,
    AppConfig.of({
      ocrServerUrl: env.OCR_SERVER_URL ?? "",
      ocrApiKey: env.OCR_API_KEY ?? "",
      apiKey: env.API_KEY,
    })
  )

  const cacheLayer = DropdownCache.layer(env.DROPDOWN_CACHE)

  return Layer.mergeAll(
    configLayer,
    Ocr.layer.pipe(Layer.provide(configLayer)),
    cacheLayer
  )
}
