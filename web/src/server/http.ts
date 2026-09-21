import { Effect, Schema } from "effect"

import type { AppError } from "./errors"
import { errorMessage, errorStatus } from "./errors"
import { webLayer } from "./runtime"
import type { Auth } from "./auth"
import type { AppConfig } from "./config"
import type { Media } from "./media"
import type { Sqlite } from "./sqlite"
import type { DeskStore } from "./store"

export type WebServices = AppConfig | Sqlite | Auth | Media | DeskStore

export const jsonResponse = (
  body: typeof Schema.Json.Type,
  status = 200,
  extraHeaders?: Headers
): Response => {
  const headers = new Headers(extraHeaders)

  headers.set("Content-Type", "application/json")

  return new Response(JSON.stringify(body), { status, headers })
}

export const runRoute = (
  program: Effect.Effect<Response, AppError, WebServices>
): Promise<Response> =>
  Effect.runPromise(
    program.pipe(
      Effect.provide(webLayer),
      Effect.catch((error: AppError) =>
        Effect.succeed(jsonResponse({ error: errorMessage(error) }, errorStatus(error)))
      )
    )
  )
