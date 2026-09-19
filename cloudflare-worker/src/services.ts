import { Context, Effect, Layer, Schema } from "effect"

import type { Env } from "./env"
import { ConfigError, NetworkError, OcrError } from "./errors"
import { fetchBytes } from "./http"

const OcrResponse = Schema.Struct({
  text: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
})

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
    Effect.catchTag(
      "HttpStatusError",
      (error) =>
        new OcrError({
          message: `OCR server error (${error.status}): ${error.message}`,
        })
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
    return yield* new OcrError({
      message: decoded.error || "OCR server returned empty text",
    })
  }

  return text
})

export class Ocr extends Context.Service<
  Ocr,
  {
    readonly solve: (
      bytes: ArrayBuffer,
      contentType: string
    ) => Effect.Effect<string, ConfigError | NetworkError | OcrError>
  }
>()("Ocr") {
  static readonly layer = Layer.effect(
    Ocr,
    Effect.gen(function* () {
      const config = yield* AppConfig

      return Ocr.of({
        solve: (bytes, contentType) => solveCaptcha(config, bytes, contentType),
      })
    })
  )
}

export const appLayer = (env: Env): Layer.Layer<AppConfig | Ocr> => {
  const configLayer = Layer.succeed(
    AppConfig,
    AppConfig.of({
      ocrServerUrl: env.OCR_SERVER_URL ?? "",
      ocrApiKey: env.OCR_API_KEY ?? "",
      apiKey: env.API_KEY,
    })
  )

  return Layer.mergeAll(configLayer, Ocr.layer.pipe(Layer.provide(configLayer)))
}
