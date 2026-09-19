import { Context, Effect, Layer, Match, Schema } from "effect"

import type { FormFields } from "../form"
import type { FieldName, OptionsResult } from "../sources/options-types"
import { createIsolateCache } from "./isolate-cache"

/** Districts, talukas and villages are effectively fixed. */
const PLACE_TTL_SECONDS = 60 * 60 * 24 * 7

/**
 * Survey and subdivision lists move only when land is actually subdivided, but
 * they are the ones a caller reaches for most, so keep them fresher.
 */
const PARCEL_TTL_SECONDS = 60 * 60 * 24

/**
 * KV defaults to a 60s edge cache. These values change on the order of days,
 * so let a colo keep them far longer than that.
 */
const EDGE_CACHE_TTL_SECONDS = 60 * 60 * 6

const ISOLATE_TTL_MS = 10 * 60 * 1000

/** Goa has two districts and twelve talukas; this is slack for both sources. */
const ISOLATE_MAX_ENTRIES = 64

const dropdownMemo = createIsolateCache<OptionsResult>(
  ISOLATE_TTL_MS,
  ISOLATE_MAX_ENTRIES
)

const FieldNameSchema = Schema.Literals([
  "district",
  "taluka",
  "village",
  "survey",
  "subdiv",
])

const CachedDropdown = Schema.Struct({
  source: Schema.String,
  field: FieldNameSchema,
  nextField: Schema.NullOr(FieldNameSchema),
  parent: Schema.Record(Schema.String, Schema.String),
  options: Schema.Array(
    Schema.Struct({
      value: Schema.String,
      label: Schema.String,
    })
  ),
  status: Schema.Literals(["ok"]),
  hint: Schema.String,
})

type CachedDropdown = typeof CachedDropdown.Type

const ancestorKeys = (
  sourceId: string,
  field: FieldName
): ReadonlyArray<FieldName> | null =>
  Match.value(sourceId).pipe(
    Match.when("goa-f114", () =>
      Match.value(field).pipe(
        Match.when("district", () => [] as const),
        Match.when("taluka", () => ["district"] as const),
        Match.when("village", () => ["district", "taluka"] as const),
        Match.when("survey", () => ["district", "taluka", "village"] as const),
        Match.when(
          "subdiv",
          () => ["district", "taluka", "village", "survey"] as const
        ),
        Match.orElse(() => null)
      )
    ),
    Match.when("goa-online-property-register", () =>
      Match.value(field).pipe(
        Match.when("taluka", () => [] as const),
        Match.when("village", () => ["taluka"] as const),
        Match.when("survey", () => ["taluka", "village"] as const),
        Match.when("subdiv", () => ["taluka", "village", "survey"] as const),
        Match.orElse(() => null)
      )
    ),
    Match.orElse(() => null)
  )

export const ttlSecondsForField = (field: FieldName): number =>
  field === "survey" || field === "subdiv"
    ? PARCEL_TTL_SECONDS
    : PLACE_TTL_SECONDS

export const dropdownCacheKey = (
  sourceId: string,
  field: FieldName,
  parent: FormFields
): string | null => {
  const keys = ancestorKeys(sourceId, field)

  if (!keys) {
    return null
  }

  const parts: string[] = []

  for (const key of keys) {
    const value = parent[key]

    if (!value) {
      return null
    }

    parts.push(`${key}=${value.trim().toLowerCase()}`)
  }

  const suffix = parts.length === 0 ? "_" : parts.join("&")

  return `dropdown:v1:${sourceId}:${field}:${suffix}`
}

export const geographyCacheKey = (sourceId: string): string =>
  `geography:v1:${sourceId}`

const toCached = (result: OptionsResult): CachedDropdown | null => {
  if (result.status !== "ok" || result.options.length === 0) {
    return null
  }

  return {
    source: result.source,
    field: result.field,
    nextField: result.nextField,
    parent: result.parent,
    options: result.options,
    status: "ok",
    hint: result.hint,
  } satisfies CachedDropdown
}

const fromCached = (cached: CachedDropdown): OptionsResult => ({
  source: cached.source,
  field: cached.field,
  nextField: cached.nextField,
  parent: cached.parent,
  options: cached.options.map((option) => ({
    value: option.value,
    label: option.label,
  })),
  status: "ok",
  hint: cached.hint,
  cached: true,
})

const decodeCachedDropdown = Schema.decodeUnknownEffect(CachedDropdown)

const readText = (
  kv: KVNamespace | undefined,
  key: string
): Effect.Effect<string | null> => {
  if (!kv) {
    return Effect.succeed(null)
  }

  return Effect.tryPromise({
    try: () =>
      kv.get(key, { type: "text", cacheTtl: EDGE_CACHE_TTL_SECONDS }),
    catch: () => null,
  }).pipe(Effect.catch(() => Effect.succeed(null)))
}

const writeText = (
  kv: KVNamespace | undefined,
  key: string,
  value: string,
  ttlSeconds: number
): Effect.Effect<void> => {
  if (!kv) {
    return Effect.void
  }

  return Effect.tryPromise({
    try: () => kv.put(key, value, { expirationTtl: ttlSeconds }),
    catch: () => undefined,
  }).pipe(
    Effect.catch(() => Effect.void),
    Effect.asVoid
  )
}

export class DropdownCache extends Context.Service<
  DropdownCache,
  {
    readonly getDropdown: (
      key: string
    ) => Effect.Effect<OptionsResult | null>
    readonly putDropdown: (key: string, result: OptionsResult) => Effect.Effect<void>
    readonly getText: (key: string) => Effect.Effect<string | null>
    readonly putText: (
      key: string,
      value: string,
      ttlSeconds?: number
    ) => Effect.Effect<void>
  }
>()("DropdownCache") {
  static readonly layer = (kv: KVNamespace | undefined): Layer.Layer<DropdownCache> =>
    Layer.succeed(
      DropdownCache,
      DropdownCache.of({
        getDropdown: Effect.fn("dropdownCacheGet")(function* (key: string) {
          const memo = dropdownMemo.get(key)

          if (memo) {
            return memo
          }

          const text = yield* readText(kv, key)

          if (!text) {
            return null
          }

          const parsed = yield* Effect.try({
            try: () => JSON.parse(text),
            catch: () => null,
          }).pipe(Effect.catch(() => Effect.succeed(null)))

          if (parsed === null) {
            return null
          }

          const decoded = yield* decodeCachedDropdown(parsed).pipe(
            Effect.catch(() => Effect.succeed(null))
          )

          if (!decoded) {
            return null
          }

          const result = fromCached(decoded)
          dropdownMemo.set(key, result)

          return result
        }),
        putDropdown: Effect.fn("dropdownCachePut")(function* (
          key: string,
          result: OptionsResult
        ) {
          const payload = toCached(result)

          if (!payload) {
            return
          }

          dropdownMemo.set(key, fromCached(payload))

          yield* writeText(
            kv,
            key,
            JSON.stringify(payload),
            ttlSecondsForField(result.field)
          )
        }),
        getText: (key) => readText(kv, key),
        putText: (key, value, ttlSeconds) =>
          writeText(kv, key, value, ttlSeconds ?? PLACE_TTL_SECONDS),
      })
    )
}
