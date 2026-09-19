import { Effect, Predicate, Schedule } from "effect"

import { mergeSetCookie } from "./aspnet"
import { HttpStatusError, NetworkError } from "./errors"
import { BROWSER_USER_AGENT, type FormFields } from "./form"

/** Government portals stall rather than refuse; without this a hung socket hangs the Worker. */
const DEFAULT_TIMEOUT_MS = 30_000

const RETRY_ATTEMPTS = 2

const RETRY_BASE_MS = 400

export type FetchSpec = {
  readonly method: "GET" | "POST"
  readonly url: string
  readonly cookie: string
  readonly headers: FormFields
  readonly body?: BodyInit
  readonly timeoutMs?: number
  /** Skip retries where a repeat costs more than a fast failure. */
  readonly retry?: boolean
}

export type FetchBytes = {
  readonly status: number
  readonly url: string
  readonly cookie: string
  readonly bytes: Uint8Array
  readonly text: string
}

const buildHeaders = (spec: FetchSpec): Headers => {
  const headers = new Headers({ "User-Agent": BROWSER_USER_AGENT })

  for (const [key, value] of Object.entries(spec.headers)) {
    headers.set(key, value)
  }

  if (spec.cookie) {
    headers.set("Cookie", spec.cookie)
  }

  return headers
}

/**
 * Binary bodies (captcha GIFs, RoR PDFs, rendered PNGs) never read `.text`.
 * Decode on first access so those paths skip building a throwaway string.
 */
const withLazyText = (
  base: Omit<FetchBytes, "text">
): FetchBytes => {
  let decoded: string | undefined

  return {
    ...base,
    get text(): string {
      if (decoded === undefined) {
        decoded = new TextDecoder("utf-8").decode(base.bytes)
      }

      return decoded
    },
  }
}

const isNetworkError = Predicate.isTagged("NetworkError")

/** Transient upstream trouble only: a 4xx means the request itself is wrong. */
const isRetryable = (error: NetworkError | HttpStatusError): boolean =>
  isNetworkError(error) || error.status === 429 || error.status >= 500

const fetchOnce = Effect.fn("fetchOnce")(function* (spec: FetchSpec) {
  const init: RequestInit = {
    method: spec.method,
    headers: buildHeaders(spec),
    signal: AbortSignal.timeout(spec.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  }

  if (spec.body !== undefined) {
    init.body = spec.body
  }

  const response = yield* Effect.tryPromise({
    try: () => fetch(spec.url, init),
    catch: (cause) =>
      new NetworkError({ message: `Request failed: ${spec.url}`, cause }),
  })

  const buffer = yield* Effect.tryPromise({
    try: () => response.arrayBuffer(),
    catch: (cause) =>
      new NetworkError({ message: `Failed to read body: ${spec.url}`, cause }),
  })

  const bytes = new Uint8Array(buffer)

  if (!response.ok) {
    return yield* new HttpStatusError({
      message: `HTTP ${response.status} for ${spec.url}`,
      status: response.status,
      url: spec.url,
    })
  }

  return withLazyText({
    status: response.status,
    url: response.url || spec.url,
    cookie: mergeSetCookie(spec.cookie, response.headers.get("set-cookie")),
    bytes,
  })
})

/** A single portal blip used to fail the whole tool call and cost the user a full re-run. */
export const fetchBytes = Effect.fn("fetchBytes")(function* (spec: FetchSpec) {
  if (spec.retry === false) {
    return yield* fetchOnce(spec)
  }

  return yield* fetchOnce(spec).pipe(
    Effect.retry({
      times: RETRY_ATTEMPTS,
      while: isRetryable,
      schedule: Schedule.exponential(RETRY_BASE_MS),
    })
  )
})
