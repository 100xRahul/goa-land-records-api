import { Effect, Match, Schema } from "effect"

import { SourceId } from "../api/schemas"
import {
  DropdownCache,
  dropdownCacheKey,
  geographyCacheKey,
} from "../cache/dropdown-cache"
import { createIsolateCache } from "../cache/isolate-cache"
import { type AppError, NotFoundError, ValidationError } from "../errors"
import type { FormFields } from "../form"
import { buildDropdownHint } from "./dropdown-status"
import { crawlGoaF114Geography } from "./goa-f114-options"
import { crawlGoaOnlineGeography } from "./goa-online-options"
import type { FieldName, FieldOption } from "./options-types"
import {
  hasPlaceText,
  isPossiblePlace,
  pickPlace,
  preparePlaceQuery,
  scorePreparedPlace,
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

const buildF114Tree = Effect.fn("buildF114Geography")(function* () {
  const crawled = yield* crawlGoaF114Geography()

  return {
    source: "goa-f114",
    status: crawled.partial ? ("partial" as const) : ("ok" as const),
    cached: false,
    hint: GEOGRAPHY_HINT,
    districts: crawled.districts,
  } satisfies GeographyResult
})

const buildOnlineTree = Effect.fn("buildOnlineGeography")(function* () {
  const crawled = yield* crawlGoaOnlineGeography()

  return {
    source: "goa-online-property-register",
    status: crawled.partial ? ("partial" as const) : ("ok" as const),
    cached: false,
    hint: GEOGRAPHY_HINT,
    talukas: crawled.talukas,
  } satisfies GeographyResult
})

type DropdownSeed = {
  readonly field: FieldName
  readonly nextField: FieldName | null
  readonly parent: Record<string, string>
  readonly options: ReadonlyArray<FieldOption>
}

const toOptions = (
  places: ReadonlyArray<{ readonly v: string; readonly l: string }>
): ReadonlyArray<FieldOption> =>
  places.map((place) => ({ value: place.v, label: place.l }))

/**
 * The tree and the per-field dropdown entries used to be filled independently,
 * so a warm tree did nothing for get_property_dropdown_values. One crawl now
 * seeds both.
 */
const dropdownSeeds = (result: GeographyResult): ReadonlyArray<DropdownSeed> => {
  const seeds: DropdownSeed[] = []

  if (result.districts) {
    seeds.push({
      field: "district",
      nextField: "taluka",
      parent: {},
      options: toOptions(result.districts),
    })

    for (const district of result.districts) {
      seeds.push({
        field: "taluka",
        nextField: "village",
        parent: { district: district.v },
        options: toOptions(district.talukas),
      })

      for (const taluka of district.talukas) {
        seeds.push({
          field: "village",
          nextField: "survey",
          parent: { district: district.v, taluka: taluka.v },
          options: toOptions(taluka.villages ?? []),
        })
      }
    }
  }

  if (result.talukas) {
    seeds.push({
      field: "taluka",
      nextField: "village",
      parent: {},
      options: toOptions(result.talukas),
    })

    for (const taluka of result.talukas) {
      seeds.push({
        field: "village",
        nextField: "survey",
        parent: { taluka: taluka.v },
        options: toOptions(taluka.villages ?? []),
      })
    }
  }

  return seeds
}

const fetchToolFor = (sourceId: string): string =>
  sourceId === "goa-f114"
    ? "fetch_goa_land_record"
    : "fetch_goa_online_property_register"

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

  const seeds = dropdownSeeds(result)

  yield* Effect.forEach(
    seeds,
    (seed) => {
      const key = dropdownCacheKey(result.source, seed.field, seed.parent)

      if (!key || seed.options.length === 0) {
        return Effect.void
      }

      return cache.putDropdown(key, {
        source: result.source,
        field: seed.field,
        nextField: seed.nextField,
        parent: seed.parent,
        options: seed.options,
        status: "ok",
        hint: buildDropdownHint(
          seed.field,
          seed.nextField,
          "ok",
          fetchToolFor(result.source)
        ),
      })
    },
    { concurrency: 8, discard: true }
  )
})

const decodeCachedGeography = Schema.decodeUnknownEffect(CachedGeography)

/** Long enough to cover a burst of tool calls, short enough to pick up a cron refresh. */
const GEOGRAPHY_ISOLATE_TTL_MS = 10 * 60 * 1000

const geographyMemo = createIsolateCache<GeographyResult>(
  GEOGRAPHY_ISOLATE_TTL_MS,
  4
)

const readCachedGeography = Effect.fn("readCachedGeography")(function* (
  sourceId: string
) {
  const memoKey = geographyCacheKey(sourceId)
  const memo = geographyMemo.get(memoKey)

  if (memo) {
    return memo
  }

  const cache = yield* DropdownCache
  const text = yield* cache.getText(memoKey)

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

  const decoded = yield* decodeCachedGeography(parsed).pipe(
    Effect.catch(() => Effect.succeed(null))
  )

  if (!decoded) {
    return null
  }

  const base: GeographyResult = {
    source: decoded.source,
    status: "ok",
    cached: true,
    hint: decoded.hint,
  }

  const result: GeographyResult = decoded.districts
    ? { ...base, districts: decoded.districts }
    : decoded.talukas
      ? { ...base, talukas: decoded.talukas }
      : base

  // Every fetch resolves a place name, so without this each one re-parsed and
  // re-decoded the whole tree.
  geographyMemo.set(memoKey, result)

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
  const villageQuery = preparePlaceQuery(villageInput)
  let bestScore: number | undefined

  const hits: Array<{
    district: GeographyDistrictView
    taluka: GeographyTalukaView
    village: GeographyVillage
  }> = []

  if (!villageQuery) {
    return yield* new ValidationError({
      message: `Unknown village "${villageInput}". Pass taluka to list villages.`,
    })
  }

  for (const district of districts) {
    if (hasPlaceText(districtInput) && !isPossiblePlace(districtInput, district)) {
      continue
    }

    for (const taluka of district.talukas) {
      if (hasPlaceText(talukaInput) && !isPossiblePlace(talukaInput, taluka)) {
        continue
      }

      for (const village of villagesOf(taluka)) {
        const score = scorePreparedPlace(villageQuery, village)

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
  const talukaQuery = preparePlaceQuery(talukaInput)
  let bestScore: number | undefined

  const hits: Array<{
    district: GeographyDistrictView
    taluka: GeographyTalukaView
  }> = []

  if (!talukaQuery) {
    return yield* new ValidationError({
      message: `Unknown taluka "${talukaInput}". Call get_property_geography without taluka to list talukas.`,
    })
  }

  for (const district of districts) {
    if (hasPlaceText(districtInput) && !isPossiblePlace(districtInput, district)) {
      continue
    }

    for (const taluka of district.talukas) {
      const score = scorePreparedPlace(talukaQuery, taluka)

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
  const villageQuery = preparePlaceQuery(villageInput)
  let bestScore: number | undefined

  const hits: Array<{
    taluka: GeographyTalukaView
    village: GeographyVillage
  }> = []

  if (!villageQuery) {
    return yield* new ValidationError({
      message: `Unknown village "${villageInput}". Pass taluka to list villages.`,
    })
  }

  for (const taluka of talukas) {
    if (hasPlaceText(talukaInput) && !isPossiblePlace(talukaInput, taluka)) {
      continue
    }

    for (const village of villagesOf(taluka)) {
      const score = scorePreparedPlace(villageQuery, village)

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

const buildGeographyTree = (
  sourceId: string
): Effect.Effect<GeographyResult, AppError, never> =>
  Match.value(sourceId).pipe(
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

/**
 * Crawl a source and write it to KV regardless of what is already cached.
 * Run from the cron so no caller ever pays for a cold tree.
 */
export const refreshGeography = Effect.fn("refreshGeography")(function* (
  sourceId: string
): Effect.fn.Return<GeographyResult, AppError, DropdownCache> {
  const live = yield* buildGeographyTree(sourceId)

  yield* persistGeography(live)

  return live
})

export const refreshAllGeography = Effect.fn("refreshAllGeography")(
  function* (): Effect.fn.Return<
    ReadonlyArray<{ source: string; status: string; ok: boolean }>,
    never,
    DropdownCache
  > {
    const sources = ["goa-f114", "goa-online-property-register"]

    // Sequential on purpose: two different government portals, but the crawls
    // are already internally concurrent and there is no deadline here.
    return yield* Effect.forEach(sources, (source) =>
      refreshGeography(source).pipe(
        Effect.map((result) => ({
          source,
          status: result.status,
          ok: result.status === "ok",
        })),
        Effect.catch((error) =>
          Effect.succeed({ source, status: error.message, ok: false })
        )
      )
    )
  }
)

const loadGeographyTree = Effect.fn("loadGeographyTree")(function* (
  sourceId: string
): Effect.fn.Return<GeographyResult, AppError, DropdownCache> {
  const cached = yield* readCachedGeography(sourceId)

  if (cached) {
    return cached
  }

  const live = yield* buildGeographyTree(sourceId)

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

const F114_PLACE_FIELDS = ["district", "taluka", "village"] as const

const ONLINE_PLACE_FIELDS = ["taluka", "village"] as const

const flattenTalukas = (
  districts: ReadonlyArray<GeographyDistrictView>
): Array<{ district: GeographyDistrictView; taluka: GeographyTalukaView }> => {
  const out: Array<{
    district: GeographyDistrictView
    taluka: GeographyTalukaView
  }> = []

  for (const district of districts) {
    for (const taluka of district.talukas) {
      out.push({ district, taluka })
    }
  }

  return out
}

const resolveF114Parent = Effect.fn("resolveF114Parent")(function* (
  tree: GeographyResult,
  parent: FormFields
) {
  const districts = tree.districts ?? []
  const resolved: FormFields = { ...parent }

  let districtNode: GeographyDistrictView | undefined

  if (hasPlaceText(parent.district)) {
    const hit = yield* pickPlace(parent.district, districts, "district")
    districtNode = districts.find((item) => item.v === hit.v)
    resolved.district = hit.v
  }

  if (hasPlaceText(parent.taluka)) {
    if (districtNode) {
      const hit = yield* pickPlace(parent.taluka, districtNode.talukas, "taluka")
      resolved.taluka = hit.v
    } else {
      // Taluka names are unique across Goa, so a caller can skip the district
      // and we can fill it in for them — the DSLR cascade needs it.
      const pairs = flattenTalukas(districts)

      const hit = yield* pickPlace(
        parent.taluka,
        pairs.map((pair) => pair.taluka),
        "taluka"
      )

      const pair = pairs.find((item) => item.taluka.v === hit.v)
      districtNode = pair?.district
      resolved.taluka = hit.v

      if (pair) {
        resolved.district = pair.district.v
      }
    }
  }

  if (hasPlaceText(parent.village)) {
    const talukaNode = districtNode?.talukas.find(
      (item) => item.v === resolved.taluka
    )

    if (talukaNode) {
      const hit = yield* pickPlace(
        parent.village,
        villagesOf(talukaNode),
        "village"
      )

      resolved.village = hit.v
    }
  }

  return resolved
})

const resolveOnlineParent = Effect.fn("resolveOnlineParent")(function* (
  tree: GeographyResult,
  parent: FormFields
) {
  const talukas = tree.talukas ?? []
  const resolved: FormFields = { ...parent }

  let talukaNode: GeographyTalukaView | undefined

  if (hasPlaceText(parent.taluka)) {
    const hit = yield* pickPlace(parent.taluka, talukas, "taluka")
    talukaNode = talukas.find((item) => item.v === hit.v)
    resolved.taluka = hit.v
  }

  if (hasPlaceText(parent.village) && talukaNode) {
    const hit = yield* pickPlace(parent.village, villagesOf(talukaNode), "village")
    resolved.village = hit.v
  }

  return resolved
})

/**
 * Fetch tools already accepted "Ponda"; the dropdown tool did not, and posted
 * the name straight into the portal's select, so the caller got an opaque
 * upstream error instead of an answer. Resolve place parents the same way
 * everywhere. Survey and subdiv are passed through untouched.
 */
export const resolveDropdownParent = Effect.fn("resolveDropdownParent")(
  function* (
    sourceId: string,
    parent: FormFields
  ): Effect.fn.Return<FormFields, AppError, DropdownCache> {
    const fields =
      sourceId === "goa-f114" ? F114_PLACE_FIELDS : ONLINE_PLACE_FIELDS

    const needsWork = fields.some((field) => hasPlaceText(parent[field]))

    if (!needsWork) {
      return parent
    }

    const tree = yield* loadGeographyTree(sourceId).pipe(
      Effect.catch(() => Effect.succeed(undefined))
    )

    // Portal unreachable: fall back to treating the input as codes, which is
    // exactly what happened before.
    if (!tree || tree.status !== "ok") {
      return parent
    }

    return yield* Match.value(sourceId).pipe(
      Match.when("goa-f114", () => resolveF114Parent(tree, parent)),
      Match.when("goa-online-property-register", () =>
        resolveOnlineParent(tree, parent)
      ),
      Match.orElse(() => Effect.succeed(parent))
    )
  }
)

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
