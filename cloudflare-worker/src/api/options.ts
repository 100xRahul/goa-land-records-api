import { Effect, Match, Schema } from "effect"

import { DropdownCache, dropdownCacheKey } from "../cache/dropdown-cache"
import { type AppError, NotFoundError, ValidationError } from "../errors"
import { type FormFields } from "../form"
import type { FieldName, OptionsResult } from "../sources/options-types"
import { resolveDropdownParent } from "../sources/geography"
import { dropdownValuesForSource, getSource } from "../sources/registry"
import { SourceId } from "./schemas"

const F114_FIELDS: ReadonlyArray<FieldName> = [
  "district",
  "taluka",
  "village",
  "survey",
  "subdiv",
]

const ONLINE_FIELDS: ReadonlyArray<FieldName> = [
  "taluka",
  "village",
  "survey",
  "subdiv",
]

const FieldNameSchema = Schema.Literals([
  "district",
  "taluka",
  "village",
  "survey",
  "subdiv",
])

export const getDropdownFields = (sourceId: string): ReadonlyArray<FieldName> =>
  Match.value(sourceId).pipe(
    Match.when("goa-f114", () => F114_FIELDS),
    Match.when("goa-online-property-register", () => ONLINE_FIELDS),
    Match.orElse(() => [])
  )

const allowedFieldsFor = (sourceId: string): ReadonlyArray<FieldName> =>
  getDropdownFields(sourceId)

export const getPropertyDropdownValues = Effect.fn("getPropertyDropdownValues")(
  function* (
    sourceId: string,
    field: string,
    parent: FormFields
  ): Effect.fn.Return<OptionsResult, AppError, DropdownCache> {
    const source = getSource(sourceId)

    if (!source) {
      return yield* new NotFoundError({ message: `Unknown source: ${sourceId}` })
    }

    const decodedField = yield* Schema.decodeUnknownEffect(FieldNameSchema)(field).pipe(
      Effect.catch(
        () =>
          new ValidationError({
            message: `Invalid field "${field}" for ${sourceId}. Allowed: ${allowedFieldsFor(sourceId).join(", ") || "none"}`,
          })
      )
    )

    const allowed = allowedFieldsFor(sourceId)

    if (!allowed.includes(decodedField)) {
      return yield* new ValidationError({
        message: `Invalid field "${field}" for ${sourceId}. Allowed: ${allowed.join(", ") || "none"}`,
      })
    }

    yield* Schema.decodeUnknownEffect(SourceId)(sourceId).pipe(
      Effect.catch(
        () =>
          new NotFoundError({
            message: `Unknown source: ${sourceId}`,
          })
      )
    )

    const cache = yield* DropdownCache
    const resolved = yield* resolveDropdownParent(sourceId, parent)
    const cacheKey = dropdownCacheKey(sourceId, decodedField, resolved)

    if (cacheKey) {
      const hit = yield* cache.getDropdown(cacheKey)

      if (hit) {
        return hit
      }
    }

    const live = yield* dropdownValuesForSource(sourceId, decodedField, resolved)

    if (cacheKey) {
      yield* cache.putDropdown(cacheKey, live)
    }

    return live
  }
)

export const compactDropdownResponse = (result: OptionsResult) => {
  const response = {
    source: result.source,
    field: result.field,
    status: result.status,
    cached: Boolean(result.cached),
    next: result.nextField,
    parent: result.parent,
    values: result.options.map((option) => ({ v: option.value, l: option.label })),
    hint: result.hint,
  }

  if (result.upstreamError) {
    return { ...response, upstreamError: result.upstreamError }
  }

  return response
}
