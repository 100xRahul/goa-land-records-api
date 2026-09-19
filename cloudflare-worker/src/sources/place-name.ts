import { Effect } from "effect"

import { ValidationError } from "../errors"

export type NamedPlace = {
  readonly v: string
  readonly l: string
}

const SCORE_EXACT = 0

const SCORE_PREFIX = 1

const SCORE_EDIT = 10

const MIN_FUZZY_LENGTH = 4

const SHORT_EDIT_LIMIT = 9

export const foldPlaceText = (value: string): string => value.trim().toLowerCase()

export const hasPlaceText = (value: string | undefined): value is string =>
  value !== undefined && value.trim() !== ""

const isCombiningMark = (code: number): boolean => code >= 0x0300 && code <= 0x036f

const isNamePunctuation = (char: string): boolean =>
  char === "'" ||
  char === "’" ||
  char === "." ||
  char === "," ||
  char === "-" ||
  char === "–" ||
  char === "/"

const isSpace = (char: string): boolean => char === " " || char === "\t" || char === "\n"

export const normalizePlaceText = (value: string): string => {
  const folded = foldPlaceText(value).normalize("NFD")
  let collapsed = ""
  let pendingSpace = false

  for (const char of folded) {
    if (isCombiningMark(char.charCodeAt(0))) {
      continue
    }

    if (isNamePunctuation(char) || isSpace(char)) {
      pendingSpace = collapsed.length > 0
      continue
    }

    if (pendingSpace) {
      collapsed += " "
      pendingSpace = false
    }

    collapsed += char
  }

  return collapsed
}

const isCodeLike = (value: string): boolean => {
  const folded = foldPlaceText(value)

  if (folded.length === 0) {
    return false
  }

  for (const char of folded) {
    const digit = char >= "0" && char <= "9"

    if (!digit && char !== ":") {
      return false
    }
  }

  return true
}

const maxEditDistance = (length: number): number => {
  if (length < MIN_FUZZY_LENGTH) {
    return 0
  }

  if (length <= SHORT_EDIT_LIMIT) {
    return 1
  }

  return 2
}

const damerauLevenshtein = (left: string, right: string, limit: number): number => {
  if (left === right) {
    return 0
  }

  const leftLen = left.length
  const rightLen = right.length

  if (leftLen === 0) {
    return rightLen > limit ? limit + 1 : rightLen
  }

  if (rightLen === 0) {
    return leftLen > limit ? limit + 1 : leftLen
  }

  if (Math.abs(leftLen - rightLen) > limit) {
    return limit + 1
  }

  const width = rightLen + 1
  const cells = new Int16Array((leftLen + 1) * width)

  for (let row = 0; row <= leftLen; row += 1) {
    cells[row * width] = row
  }

  for (let column = 0; column <= rightLen; column += 1) {
    cells[column] = column
  }

  for (let row = 1; row <= leftLen; row += 1) {
    const leftChar = left[row - 1] ?? ""
    let rowMin = row

    for (let column = 1; column <= rightLen; column += 1) {
      const rightChar = right[column - 1] ?? ""
      const cost = leftChar === rightChar ? 0 : 1
      const deletion = (cells[(row - 1) * width + column] ?? 0) + 1
      const insertion = (cells[row * width + column - 1] ?? 0) + 1
      const substitution = (cells[(row - 1) * width + column - 1] ?? 0) + cost
      let value = deletion < insertion ? deletion : insertion

      if (substitution < value) {
        value = substitution
      }

      if (
        row > 1 &&
        column > 1 &&
        leftChar === (right[column - 2] ?? "") &&
        (left[row - 2] ?? "") === rightChar
      ) {
        const transposed = (cells[(row - 2) * width + column - 2] ?? 0) + 1

        if (transposed < value) {
          value = transposed
        }
      }

      cells[row * width + column] = value

      if (value < rowMin) {
        rowMin = value
      }
    }

    if (rowMin > limit) {
      return limit + 1
    }
  }

  return cells[leftLen * width + rightLen] ?? limit + 1
}

/**
 * Folding and normalising the *input* is independent of the option being
 * compared, but the old shape redid both for every candidate — ~400 times when
 * matching a village. Prepare once, then score against each option.
 */
export type PreparedPlaceQuery = {
  readonly folded: string
  readonly name: string
  readonly codeLike: boolean
  readonly editLimit: number
}

export const preparePlaceQuery = (input: string): PreparedPlaceQuery | undefined => {
  const folded = foldPlaceText(input)

  if (folded.length === 0) {
    return undefined
  }

  const codeLike = isCodeLike(folded)
  const name = codeLike ? "" : normalizePlaceText(input)

  return {
    folded,
    name,
    codeLike,
    editLimit: maxEditDistance(name.length),
  }
}

export const scorePreparedPlace = (
  query: PreparedPlaceQuery,
  option: NamedPlace
): number | undefined => {
  if (foldPlaceText(option.v) === query.folded) {
    return SCORE_EXACT
  }

  if (query.codeLike || query.name.length === 0) {
    return undefined
  }

  const labelName = normalizePlaceText(option.l)

  if (labelName.length === 0) {
    return undefined
  }

  if (query.name === labelName) {
    return SCORE_EXACT
  }

  if (query.name.length >= MIN_FUZZY_LENGTH && labelName.startsWith(query.name)) {
    return SCORE_PREFIX
  }

  if (query.editLimit === 0) {
    return undefined
  }

  const distance = damerauLevenshtein(query.name, labelName, query.editLimit)

  if (distance > query.editLimit) {
    return undefined
  }

  return SCORE_EDIT + distance
}

export const placeMatchScore = (
  input: string,
  option: NamedPlace
): number | undefined => {
  const query = preparePlaceQuery(input)

  return query ? scorePreparedPlace(query, option) : undefined
}

export const isPossiblePlace = (input: string, option: NamedPlace): boolean =>
  placeMatchScore(input, option) !== undefined

export const pickBestPlaces = (
  input: string,
  options: ReadonlyArray<NamedPlace>
): NamedPlace[] => {
  const query = preparePlaceQuery(input)
  let bestScore: number | undefined
  const hits: NamedPlace[] = []

  if (!query) {
    return hits
  }

  for (const option of options) {
    const score = scorePreparedPlace(query, option)

    if (score === undefined) {
      continue
    }

    if (bestScore === undefined || score < bestScore) {
      bestScore = score
      hits.length = 0
      hits.push(option)
      continue
    }

    if (score === bestScore) {
      hits.push(option)
    }
  }

  return hits
}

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

const listHits = (hits: ReadonlyArray<NamedPlace>): string => {
  const listed: string[] = []

  for (const hit of hits) {
    listed.push(`${hit.l} (${hit.v})`)
  }

  return listed.join(", ")
}

export const pickPlace = Effect.fn("pickPlace")(function* (
  input: string,
  options: ReadonlyArray<NamedPlace>,
  field: string
) {
  const hits = pickBestPlaces(input, options)

  if (hits.length === 1) {
    return hits[0]
  }

  if (hits.length === 0) {
    return yield* new ValidationError({
      message: `Unknown ${field} "${input}". Known: ${listKnown(options)}`,
    })
  }

  return yield* new ValidationError({
    message: `"${input}" matches more than one ${field}: ${listHits(hits)}. Pass the official code.`,
  })
})
