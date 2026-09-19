import { Effect } from "effect"

import { ValidationError } from "../errors"

export type NamedPlace = {
  readonly v: string
  readonly l: string
}

export const foldPlaceText = (value: string): string => value.trim().toLowerCase()

export const isSamePlace = (input: string, option: NamedPlace): boolean =>
  foldPlaceText(option.v) === foldPlaceText(input) ||
  foldPlaceText(option.l) === foldPlaceText(input)

export const hasPlaceText = (value: string | undefined): value is string =>
  value !== undefined && value.trim() !== ""

const listKnown = (options: ReadonlyArray<NamedPlace>): string => {
  const limit = options.length < 25 ? options.length : 25
  const parts: string[] = []

  for (let index = 0; index < limit; index += 1) {
    const option = options[index]
    parts.push(`${option.l} (${option.v})`)
  }

  if (options.length > limit) {
    parts.push(`and ${options.length - limit} more`)
  }

  return parts.join(", ")
}

export const pickPlace = Effect.fn("pickPlace")(function* (
  input: string,
  options: ReadonlyArray<NamedPlace>,
  field: string
) {
  const hits: NamedPlace[] = []

  for (const option of options) {
    if (isSamePlace(input, option)) {
      hits.push(option)
    }
  }

  if (hits.length === 1) {
    return hits[0]
  }

  if (hits.length === 0) {
    return yield* new ValidationError({
      message: `Unknown ${field} "${input}". Known: ${listKnown(options)}`,
    })
  }

  const listed: string[] = []

  for (const hit of hits) {
    listed.push(`${hit.l} (${hit.v})`)
  }

  return yield* new ValidationError({
    message: `"${input}" matches more than one ${field}: ${listed.join(", ")}. Pass the official code.`,
  })
})
