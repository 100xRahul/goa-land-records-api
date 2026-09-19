import { Effect } from "effect"

import { mergeSetCookie } from "./aspnet"
import { HttpStatusError, NetworkError } from "./errors"
import { BROWSER_USER_AGENT, type FormFields } from "./form"

export type FetchSpec = {
  readonly method: "GET" | "POST"
  readonly url: string
  readonly cookie: string
  readonly headers: FormFields
  readonly body?: BodyInit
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

export const fetchBytes = Effect.fn("fetchBytes")(function* (spec: FetchSpec) {
  const headers = buildHeaders(spec)

  const init: RequestInit = {
    method: spec.method,
    headers,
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

  return {
    status: response.status,
    url: response.url || spec.url,
    cookie: mergeSetCookie(spec.cookie, response.headers.get("set-cookie")),
    bytes,
    text: new TextDecoder("utf-8").decode(bytes),
  } satisfies FetchBytes
})
