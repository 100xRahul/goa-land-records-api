import { Context, Effect, Layer, Match, Schema } from "effect"

import type { Env } from "./env"
import { CaptchaError, ConfigError, NetworkError, OcrError } from "./errors"
import { fetchBytes } from "./http"
import { DropdownCache } from "./cache/dropdown-cache"
import { fromBase64, PNG_MIME, sniffImageMime } from "./media"

const OcrResponse = Schema.Struct({
  text: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
})

const RenderPdfResponse = Schema.Struct({
  pageCount: Schema.Number,
  rendered: Schema.Number,
  truncated: Schema.Boolean,
  pages: Schema.Array(Schema.String),
})

export type RenderedPdf = {
  readonly pageCount: number
  readonly rendered: number
  readonly truncated: boolean
  readonly pages: ReadonlyArray<ArrayBuffer>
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

const solveCaptcha = Effect.fn("solveCaptcha")(function* (
  config: AppConfigValue,
  bytes: ArrayBuffer,
  contentType: string
) {
  if (!config.ocrServerUrl) {
    return yield* new ConfigError({ message: "OCR_SERVER_URL is not configured" })
  }

  const headers = new Headers()

  headers.set(
    "Content-Type",
    contentType.split(";")[0] || "application/octet-stream"
  )

  if (config.ocrApiKey) {
    headers.set("X-API-Key", config.ocrApiKey)
  }

  const result = yield* fetchBytes({
    method: "POST",
    url: config.ocrServerUrl,
    cookie: "",
    headers: Object.fromEntries(headers.entries()),
    body: bytes,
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

  const decoded = yield* Schema.decodeUnknownEffect(OcrResponse)(parsedJson).pipe(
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

const renderPdfUrl = (ocrServerUrl: string): string => {
  const parsed = new URL(ocrServerUrl)
  parsed.pathname = "/render-pdf"
  parsed.search = ""

  return parsed.href
}

const renderPdf = Effect.fn("renderPdf")(function* (
  config: AppConfigValue,
  bytes: ArrayBuffer
) {
  if (!config.ocrServerUrl) {
    return yield* new ConfigError({ message: "OCR_SERVER_URL is not configured" })
  }

  const headers = new Headers()

  headers.set("Content-Type", "application/pdf")

  if (config.ocrApiKey) {
    headers.set("X-API-Key", config.ocrApiKey)
  }

  const payload = new Uint8Array(bytes.byteLength)
  payload.set(new Uint8Array(bytes))

  const result = yield* fetchBytes({
    method: "POST",
    url: renderPdfUrl(config.ocrServerUrl),
    cookie: "",
    headers: Object.fromEntries(headers.entries()),
    body: payload,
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

  const copy = new Uint8Array(result.bytes.byteLength)
  copy.set(result.bytes)

  if (sniffImageMime(copy) === PNG_MIME) {
    return {
      pageCount: 1,
      rendered: 1,
      truncated: false,
      pages: [copy.buffer],
    } satisfies RenderedPdf
  }

  const parsedJson = yield* Effect.try({
    try: () => JSON.parse(result.text),
    catch: () =>
      new OcrError({
        message: "PDF render returned neither PNG nor JSON pages",
      }),
  })

  const decoded = yield* Schema.decodeUnknownEffect(RenderPdfResponse)(parsedJson).pipe(
    Effect.catch(
      () =>
        Effect.fail(
          new OcrError({
            message: "PDF render JSON was missing page images",
          })
        )
    )
  )

  const pages: ArrayBuffer[] = []

  for (const encoded of decoded.pages) {
    const bytes = fromBase64(encoded)

    if (sniffImageMime(bytes) !== PNG_MIME) {
      return yield* new OcrError({
        message: "PDF render included a page that was not a PNG",
      })
    }

    const page = new Uint8Array(bytes.byteLength)
    page.set(bytes)
    pages.push(page.buffer)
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
  }
>()("Ocr") {
  static readonly layer = Layer.effect(
    Ocr,
    Effect.gen(function* () {
      const config = yield* AppConfig

      return Ocr.of({
        solve: (bytes, contentType) => solveCaptcha(config, bytes, contentType),
        renderPdf: (bytes) => renderPdf(config, bytes),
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
