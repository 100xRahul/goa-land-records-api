import { Effect, Match, Schema } from "effect"

import { getPropertyDropdownValues } from "../api/options"
import { SourceId } from "../api/schemas"
import { DropdownCache, geographyCacheKey } from "../cache/dropdown-cache"
import { type AppError, NotFoundError, ValidationError } from "../errors"
import {
  hasPlaceText,
  isPossiblePlace,
  pickPlace,
  placeMatchScore,
} from "./place-name"
import { getSource } from "./registry"

const GeographyVillage = Schema.Struct({
  v: Schema.String,
  l: Schema.String,
})

const GeographyTaluka = Schema.Struct({
  v: Schema.String,
  l: Schema.String,
  villages: Schema.Array(GeographyVillage),
})

const GeographyDistrict = Schema.Struct({
  v: Schema.String,
  l: Schema.String,
  talukas: Schema.Array(GeographyTaluka),
})

const CachedGeography = Schema.Struct({
  source: Schema.String,
  status: Schema.Literals(["ok"]),
  hint: Schema.String,
  districts: Schema.optional(Schema.Array(GeographyDistrict)),
  talukas: Schema.optional(Schema.Array(GeographyTaluka)),
})

export type GeographyVillage = {
  readonly v: string
  readonly l: string
}

export type GeographyTalukaView = {
  readonly v: string
  readonly l: string
  readonly villages?: ReadonlyArray<GeographyVillage>
}

export type GeographyDistrictView = {
  readonly v: string
  readonly l: string
  readonly talukas: ReadonlyArray<GeographyTalukaView>
}

export type GeographyResult = {
  readonly source: string
  readonly status: "ok" | "partial"
  readonly cached: boolean
  readonly hint: string
  readonly districts?: ReadonlyArray<GeographyDistrictView>
  readonly talukas?: ReadonlyArray<GeographyTalukaView>
}

const GEOGRAPHY_HINT =
  "Pass taluka (name or official code) to list villages. Fetch tools accept names or codes. Use get_property_dropdown_values only for survey and subdiv."

const loadOptions = Effect.fn("geographyLoadOptions")(function* (
  sourceId: string,
  field: "district" | "taluka" | "village",
  parent: Record<string, string>
) {
  const result = yield* getPropertyDropdownValues(sourceId, field, parent)

  if (result.status !== "ok") {
    return { ok: false as const, error: result.upstreamError ?? result.hint }
  }

  return { ok: true as const, options: result.options }
})

const buildF114Tree = Effect.fn("buildF114Geography")(function* () {
  const districtsLive = yield* loadOptions("goa-f114", "district", {})

  if (!districtsLive.ok) {
    return {
      source: "goa-f114",
      status: "partial" as const,
      cached: false,
      hint: districtsLive.error,
    } satisfies GeographyResult
  }

  const districts: Array<typeof GeographyDistrict.Type> = []
  let partial = false

  for (const district of districtsLive.options) {
    const talukasLive = yield* loadOptions("goa-f114", "taluka", {
      district: district.value,
    })

    if (!talukasLive.ok) {
      partial = true
      continue
    }

    const talukas: Array<typeof GeographyTaluka.Type> = []

    for (const taluka of talukasLive.options) {
      const villagesLive = yield* loadOptions("goa-f114", "village", {
        district: district.value,
        taluka: taluka.value,
      })

      if (!villagesLive.ok) {
        partial = true
        continue
      }

      talukas.push({
        v: taluka.value,
        l: taluka.label,
        villages: villagesLive.options.map((option) => ({
          v: option.value,
          l: option.label,
        })),
      })
    }

    districts.push({
      v: district.value,
      l: district.label,
      talukas,
    })
  }

  return {
    source: "goa-f114",
    status: partial ? ("partial" as const) : ("ok" as const),
    cached: false,
    hint: GEOGRAPHY_HINT,
    districts,
  } satisfies GeographyResult
})

const buildOnlineTree = Effect.fn("buildOnlineGeography")(function* () {
  const talukasLive = yield* loadOptions(
    "goa-online-property-register",
    "taluka",
    {}
  )

  if (!talukasLive.ok) {
    return {
      source: "goa-online-property-register",
      status: "partial" as const,
      cached: false,
      hint: talukasLive.error,
    } satisfies GeographyResult
  }

  const talukas: Array<typeof GeographyTaluka.Type> = []
  let partial = false

  for (const taluka of talukasLive.options) {
    const villagesLive = yield* loadOptions(
      "goa-online-property-register",
      "village",
      { taluka: taluka.value }
    )

    if (!villagesLive.ok) {
      partial = true
      continue
    }

    talukas.push({
      v: taluka.value,
      l: taluka.label,
      villages: villagesLive.options.map((option) => ({
        v: option.value,
        l: option.label,
      })),
    })
  }

  return {
    source: "goa-online-property-register",
    status: partial ? ("partial" as const) : ("ok" as const),
    cached: false,
    hint: GEOGRAPHY_HINT,
    talukas,
  } satisfies GeographyResult
})

const persistGeography = Effect.fn("persistGeography")(function* (
  result: GeographyResult
) {
  if (result.status !== "ok") {
    return
  }

  const cache = yield* DropdownCache

  const stored = {
    source: result.source,
    status: "ok" as const,
    hint: result.hint,
    districts: result.districts,
    talukas: result.talukas,
  }

  yield* cache.putText(geographyCacheKey(result.source), JSON.stringify(stored))
})

const readCachedGeography = Effect.fn("readCachedGeography")(function* (
  sourceId: string
) {
  const cache = yield* DropdownCache
  const text = yield* cache.getText(geographyCacheKey(sourceId))

  if (!text) {
    return null
  }

  const parsed = yield* Effect.try({
    try: () => JSON.parse(text),
    catch: () => "invalid-json",
  }).pipe(Effect.catch(() => Effect.succeed(null)))

  if (parsed === null) {
    return null
  }

  const decoded = yield* Schema.decodeUnknownEffect(CachedGeography)(parsed).pipe(
    Effect.catch(() => Effect.succeed(null))
  )

  if (!decoded) {
    return null
  }

  const result: GeographyResult = {
    source: decoded.source,
    status: "ok",
    cached: true,
    hint: decoded.hint,
  }

  if (decoded.districts) {
    return {
      ...result,
      districts: decoded.districts,
    } satisfies GeographyResult
  }

  if (decoded.talukas) {
    return {
      ...result,
      talukas: decoded.talukas,
    } satisfies GeographyResult
  }

  return result
})

const withoutVillages = (
  talukas: ReadonlyArray<GeographyTalukaView>
): Array<GeographyTalukaView> => {
  const out: Array<GeographyTalukaView> = []

  for (const taluka of talukas) {
    out.push({ v: taluka.v, l: taluka.l })
  }

  return out
}

const villagesOf = (
  taluka: GeographyTalukaView
): ReadonlyArray<GeographyVillage> => taluka.villages ?? []

const sliceF114Village = Effect.fn("sliceF114Village")(function* (
  tree: GeographyResult,
  districtInput: string | undefined,
  talukaInput: string | undefined,
  villageInput: string
) {
  const districts = tree.districts ?? []
  let bestScore: number | undefined

  const hits: Array<{
    district: GeographyDistrictView
    taluka: GeographyTalukaView
    village: GeographyVillage
  }> = []

  for (const district of districts) {
    if (hasPlaceText(districtInput) && !isPossiblePlace(districtInput, district)) {
      continue
    }

    for (const taluka of district.talukas) {
      if (hasPlaceText(talukaInput) && !isPossiblePlace(talukaInput, taluka)) {
        continue
      }

      for (const village of villagesOf(taluka)) {
        const score = placeMatchScore(villageInput, village)

        if (score === undefined) {
          continue
        }

        if (bestScore === undefined || score < bestScore) {
          bestScore = score
          hits.length = 0
          hits.push({ district, taluka, village })
          continue
        }

        if (score === bestScore) {
          hits.push({ district, taluka, village })
        }
      }
    }
  }

  if (hits.length === 0) {
    return yield* new ValidationError({
      message: `Unknown village "${villageInput}". Pass taluka to list villages.`,
    })
  }

  if (hits.length > 1) {
    const listed: string[] = []

    for (const hit of hits) {
      listed.push(`${hit.village.l} in ${hit.taluka.l} (${hit.taluka.v})`)
    }

    return yield* new ValidationError({
      message: `"${villageInput}" matches more than one village: ${listed.join(", ")}. Pass taluka or the official village code.`,
    })
  }

  const hit = hits[0]

  return {
    source: tree.source,
    status: tree.status,
    cached: tree.cached,
    hint: "Place pinned. If survey and subdiv are known, fetch the record. Otherwise list survey then subdiv.",
    districts: [
      {
        v: hit.district.v,
        l: hit.district.l,
        talukas: [
          {
            v: hit.taluka.v,
            l: hit.taluka.l,
            villages: [hit.village],
          },
        ],
      },
    ],
  } satisfies GeographyResult
})

const sliceF114Taluka = Effect.fn("sliceF114Taluka")(function* (
  tree: GeographyResult,
  districtInput: string | undefined,
  talukaInput: string
) {
  const districts = tree.districts ?? []
  let bestScore: number | undefined

  const hits: Array<{
    district: GeographyDistrictView
    taluka: GeographyTalukaView
  }> = []

  for (const district of districts) {
    if (hasPlaceText(districtInput) && !isPossiblePlace(districtInput, district)) {
      continue
    }

    for (const taluka of district.talukas) {
      const score = placeMatchScore(talukaInput, taluka)

      if (score === undefined) {
        continue
      }

      if (bestScore === undefined || score < bestScore) {
        bestScore = score
        hits.length = 0
        hits.push({ district, taluka })
        continue
      }

      if (score === bestScore) {
        hits.push({ district, taluka })
      }
    }
  }

  if (hits.length === 0) {
    return yield* new ValidationError({
      message: `Unknown taluka "${talukaInput}". Call get_property_geography without taluka to list talukas.`,
    })
  }

  if (hits.length > 1) {
    const listed: string[] = []

    for (const hit of hits) {
      listed.push(`${hit.taluka.l} (${hit.taluka.v}) in ${hit.district.l}`)
    }

    return yield* new ValidationError({
      message: `"${talukaInput}" matches more than one taluka: ${listed.join(", ")}. Pass the official code.`,
    })
  }

  const hit = hits[0]

  return {
    source: tree.source,
    status: tree.status,
    cached: tree.cached,
    hint: "Pick a village name or code. Then list survey/subdiv, or fetch if those are already known.",
    districts: [
      {
        v: hit.district.v,
        l: hit.district.l,
        talukas: [hit.taluka],
      },
    ],
  } satisfies GeographyResult
})

const sliceF114District = Effect.fn("sliceF114District")(function* (
  tree: GeographyResult,
  districtInput: string
) {
  const districts = tree.districts ?? []
  const district = yield* pickPlace(districtInput, districts, "district")

  let node: GeographyDistrictView | undefined

  for (const item of districts) {
    if (item.v === district.v) {
      node = item
      break
    }
  }

  if (!node) {
    return yield* new ValidationError({
      message: `Unknown district "${districtInput}"`,
    })
  }

  return {
    source: tree.source,
    status: tree.status,
    cached: tree.cached,
    hint: GEOGRAPHY_HINT,
    districts: [
      {
        v: node.v,
        l: node.l,
        talukas: withoutVillages(node.talukas),
      },
    ],
  } satisfies GeographyResult
})

const sliceF114 = Effect.fn("sliceF114Geography")(function* (
  tree: GeographyResult,
  districtInput: string | undefined,
  talukaInput: string | undefined,
  villageInput: string | undefined
) {
  if (hasPlaceText(villageInput)) {
    return yield* sliceF114Village(tree, districtInput, talukaInput, villageInput)
  }

  if (hasPlaceText(talukaInput)) {
    return yield* sliceF114Taluka(tree, districtInput, talukaInput)
  }

  if (hasPlaceText(districtInput)) {
    return yield* sliceF114District(tree, districtInput)
  }

  const districts: Array<GeographyDistrictView> = []

  for (const district of tree.districts ?? []) {
    districts.push({
      v: district.v,
      l: district.l,
      talukas: withoutVillages(district.talukas),
    })
  }

  return {
    source: tree.source,
    status: tree.status,
    cached: tree.cached,
    hint: GEOGRAPHY_HINT,
    districts,
  } satisfies GeographyResult
})

const sliceOnlineVillage = Effect.fn("sliceOnlineVillage")(function* (
  tree: GeographyResult,
  talukaInput: string | undefined,
  villageInput: string
) {
  const talukas = tree.talukas ?? []
  let bestScore: number | undefined

  const hits: Array<{
    taluka: GeographyTalukaView
    village: GeographyVillage
  }> = []

  for (const taluka of talukas) {
    if (hasPlaceText(talukaInput) && !isPossiblePlace(talukaInput, taluka)) {
      continue
    }

    for (const village of villagesOf(taluka)) {
      const score = placeMatchScore(villageInput, village)

      if (score === undefined) {
        continue
      }

      if (bestScore === undefined || score < bestScore) {
        bestScore = score
        hits.length = 0
        hits.push({ taluka, village })
        continue
      }

      if (score === bestScore) {
        hits.push({ taluka, village })
      }
    }
  }

  if (hits.length === 0) {
    return yield* new ValidationError({
      message: `Unknown village "${villageInput}". Pass taluka to list villages.`,
    })
  }

  if (hits.length > 1) {
    const listed: string[] = []

    for (const hit of hits) {
      listed.push(`${hit.village.l} in ${hit.taluka.l} (${hit.taluka.v})`)
    }

    return yield* new ValidationError({
      message: `"${villageInput}" matches more than one village: ${listed.join(", ")}. Pass taluka or the official village value.`,
    })
  }

  const hit = hits[0]

  return {
    source: tree.source,
    status: tree.status,
    cached: tree.cached,
    hint: "Place pinned. If survey and subdiv are known, fetch the record. Otherwise list survey then subdiv.",
    talukas: [
      {
        v: hit.taluka.v,
        l: hit.taluka.l,
        villages: [hit.village],
      },
    ],
  } satisfies GeographyResult
})

const sliceOnlineTaluka = Effect.fn("sliceOnlineTaluka")(function* (
  tree: GeographyResult,
  talukaInput: string
) {
  const talukas = tree.talukas ?? []
  const taluka = yield* pickPlace(talukaInput, talukas, "taluka")

  let node: GeographyTalukaView | undefined

  for (const item of talukas) {
    if (item.v === taluka.v) {
      node = item
      break
    }
  }

  if (!node) {
    return yield* new ValidationError({
      message: `Unknown taluka "${talukaInput}"`,
    })
  }

  return {
    source: tree.source,
    status: tree.status,
    cached: tree.cached,
    hint: "Pick a village name or value. Then list survey/subdiv, or fetch if those are already known.",
    talukas: [node],
  } satisfies GeographyResult
})

const sliceOnline = Effect.fn("sliceOnlineGeography")(function* (
  tree: GeographyResult,
  talukaInput: string | undefined,
  villageInput: string | undefined
) {
  if (hasPlaceText(villageInput)) {
    return yield* sliceOnlineVillage(tree, talukaInput, villageInput)
  }

  if (hasPlaceText(talukaInput)) {
    return yield* sliceOnlineTaluka(tree, talukaInput)
  }

  const talukas: Array<{ v: string; l: string }> = []

  for (const taluka of tree.talukas ?? []) {
    talukas.push({ v: taluka.v, l: taluka.l })
  }

  return {
    source: tree.source,
    status: tree.status,
    cached: tree.cached,
    hint: GEOGRAPHY_HINT,
    talukas,
  } satisfies GeographyResult
})

const loadGeographyTree = Effect.fn("loadGeographyTree")(function* (
  sourceId: string
): Effect.fn.Return<GeographyResult, AppError, DropdownCache> {
  const cached = yield* readCachedGeography(sourceId)

  if (cached) {
    return cached
  }

  const live = yield* Match.value(sourceId).pipe(
    Match.when("goa-f114", () => buildF114Tree()),
    Match.when("goa-online-property-register", () => buildOnlineTree()),
    Match.orElse(() =>
      Effect.fail(
        new ValidationError({
          message: `No geography handler for source: ${sourceId}`,
        })
      )
    )
  )

  yield* persistGeography(live)

  return live
})

export const resolveF114Place = Effect.fn("resolveF114Place")(function* (
  districtInput: string,
  talukaInput: string,
  villageInput: string
) {
  const tree = yield* loadGeographyTree("goa-f114")
  const districts = tree.districts ?? []

  if (districts.length === 0) {
    return yield* new ValidationError({
      message: "goa-f114 geography is empty. Retry get_property_geography.",
    })
  }

  const district = yield* pickPlace(districtInput, districts, "district")
  let districtNode: GeographyDistrictView | undefined

  for (const item of districts) {
    if (item.v === district.v) {
      districtNode = item
      break
    }
  }

  if (!districtNode) {
    return yield* new ValidationError({
      message: `Unknown district "${districtInput}"`,
    })
  }

  const taluka = yield* pickPlace(talukaInput, districtNode.talukas, "taluka")
  let talukaNode: GeographyTalukaView | undefined

  for (const item of districtNode.talukas) {
    if (item.v === taluka.v) {
      talukaNode = item
      break
    }
  }

  if (!talukaNode) {
    return yield* new ValidationError({
      message: `Unknown taluka "${talukaInput}"`,
    })
  }

  const village = yield* pickPlace(villageInput, villagesOf(talukaNode), "village")

  return {
    district: district.v,
    taluka: taluka.v,
    village: village.v,
  }
})

export const resolveOnlinePlace = Effect.fn("resolveOnlinePlace")(function* (
  talukaInput: string,
  villageInput: string
) {
  const tree = yield* loadGeographyTree("goa-online-property-register")
  const talukas = tree.talukas ?? []

  if (talukas.length === 0) {
    return yield* new ValidationError({
      message:
        "goa-online-property-register geography is empty. Retry get_property_geography.",
    })
  }

  const taluka = yield* pickPlace(talukaInput, talukas, "taluka")
  let talukaNode: GeographyTalukaView | undefined

  for (const item of talukas) {
    if (item.v === taluka.v) {
      talukaNode = item
      break
    }
  }

  if (!talukaNode) {
    return yield* new ValidationError({
      message: `Unknown taluka "${talukaInput}"`,
    })
  }

  const village = yield* pickPlace(villageInput, villagesOf(talukaNode), "village")

  return {
    taluka: taluka.v,
    village: village.v,
  }
})

export const getPropertyGeography = Effect.fn("getPropertyGeography")(function* (
  sourceId: string,
  district?: string,
  taluka?: string,
  village?: string
): Effect.fn.Return<GeographyResult, AppError, DropdownCache> {
  const source = getSource(sourceId)

  if (!source) {
    return yield* new NotFoundError({ message: `Unknown source: ${sourceId}` })
  }

  yield* Schema.decodeUnknownEffect(SourceId)(sourceId).pipe(
    Effect.catch(
      () =>
        new ValidationError({
          message: `Unknown source: ${sourceId}`,
        })
    )
  )

  const tree = yield* loadGeographyTree(sourceId)

  if (tree.status !== "ok") {
    return tree
  }

  return yield* Match.value(sourceId).pipe(
    Match.when("goa-f114", () =>
      sliceF114(tree, district, taluka, village)
    ),
    Match.when("goa-online-property-register", () =>
      sliceOnline(tree, taluka, village)
    ),
    Match.orElse(() => Effect.succeed(tree))
  )
})
