import { Effect, Match, Schema } from "effect"

import { buildPostBody, parseAspNetForm, parseSelectOptions } from "../aspnet"
import { type AppError, ValidationError } from "../errors"
import { type FormFields } from "../form"
import { fetchBytes } from "../http"
import { buildDropdownHint, resolveDropdownStatus } from "./dropdown-status"
import type { FieldName, OptionsResult } from "./options-types"

const BASE_URL = "https://dslr.goa.gov.in/f114new.aspx"

const F = {
  district: "ctl00$ContentPlaceHolder1$ddlDistrict",
  taluka: "ctl00$ContentPlaceHolder1$DDtaluka",
  village: "ctl00$ContentPlaceHolder1$DDVillage",
  survey: "ctl00$ContentPlaceHolder1$DDSurvey",
  subdiv: "ctl00$ContentPlaceHolder1$DDSubdiv",
  ruralUrban: "ctl00$ContentPlaceHolder1$grpRuralUrban",
}

const FIELD_ORDER = ["district", "taluka", "village", "survey", "subdiv"] as const

const GoaF114Field = Schema.Literals(FIELD_ORDER)

type GoaF114Field = typeof GoaF114Field.Type

const SELECT_BY_FIELD = {
  district: F.district,
  taluka: F.taluka,
  village: F.village,
  survey: F.survey,
  subdiv: F.subdiv,
} as const

type OptionsSession = {
  readonly cookie: string
  readonly form: FormFields
  readonly html: string
}

const withRuralUrban = (form: FormFields): FormFields => {
  if (form[F.ruralUrban]) {
    return form
  }

  return { ...form, [F.ruralUrban]: "rbtnRural" }
}

const dropdownValues = (
  parent: FormFields,
  include: ReadonlyArray<(typeof FIELD_ORDER)[number]>
): FormFields => {
  const out: FormFields = {}

  for (const field of include) {
    const value = parent[field]

    if (value !== undefined && value !== "") {
      out[F[field]] = value
    }
  }

  return out
}

const nextField = (field: GoaF114Field): GoaF114Field | null =>
  Match.value(field).pipe(
    Match.when("district", () => "taluka" as const),
    Match.when("taluka", () => "village" as const),
    Match.when("village", () => "survey" as const),
    Match.when("survey", () => "subdiv" as const),
    Match.orElse(() => null)
  )


const loadForm = Effect.fn("goaF114LoadForm")(function* (cookie: string) {
  const result = yield* fetchBytes({
    method: "GET",
    url: BASE_URL,
    cookie,
    headers: {},
  })

  return {
    cookie: result.cookie,
    form: withRuralUrban(parseAspNetForm(result.text)),
    html: result.text,
  } satisfies OptionsSession
})

const sitePost = Effect.fn("goaF114OptionsPost")(function* (cookie: string, body: string) {
  const result = yield* fetchBytes({
    method: "POST",
    url: BASE_URL,
    cookie,
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  })

  return {
    cookie: result.cookie,
    form: withRuralUrban(parseAspNetForm(result.text)),
    html: result.text,
  } satisfies OptionsSession
})

const cascadeToField = Effect.fn("goaF114CascadeToField")(function* (
  parent: FormFields,
  targetField: GoaF114Field
) {
  let state = yield* loadForm("")
  const targetIndex = FIELD_ORDER.indexOf(targetField)

  for (let i = 0; i < targetIndex; i += 1) {
    const field = FIELD_ORDER[i]
    const value = parent[field]

    if (!value) {
      return yield* new ValidationError({
        message: `Missing parent.${field} required before loading ${targetField}`,
      })
    }

    const updates = dropdownValues(parent, FIELD_ORDER.slice(0, i + 1))
    const body = buildPostBody(state.form, updates, SELECT_BY_FIELD[field])

    state = yield* sitePost(state.cookie, body)
  }

  return state
})

const loadFieldSession = Effect.fn("goaF114LoadFieldSession")(function* (
  field: GoaF114Field,
  parent: FormFields
) {
  return yield* Match.value(field).pipe(
    Match.when("district", () => loadForm("")),
    Match.orElse(() => cascadeToField(parent, field))
  )
})

export const getGoaF114Options = Effect.fn("getGoaF114Options")(function* (
  field: FieldName,
  parent: FormFields = {}
): Effect.fn.Return<OptionsResult, AppError> {
  const decoded = yield* Schema.decodeUnknownEffect(GoaF114Field)(field).pipe(
    Effect.catch(
      () =>
        new ValidationError({
          message: `Invalid field "${field}" for goa-f114`,
        })
    )
  )

  const session = yield* loadFieldSession(decoded, parent)
  const selectName = SELECT_BY_FIELD[decoded]
  const options = parseSelectOptions(session.html, selectName)

  const { status, upstreamError } = resolveDropdownStatus(
    session.html,
    selectName,
    options,
    decoded
  )

  const following = nextField(decoded)

  return {
    source: "goa-f114",
    field: decoded,
    nextField: status === "ok" ? following : null,
    parent,
    options,
    status,
    upstreamError,
    hint: buildDropdownHint(
      decoded,
      following,
      status,
      "fetch_goa_land_record"
    ),
  } satisfies OptionsResult
})

export type CrawledTaluka = {
  readonly v: string
  readonly l: string
  readonly villages: ReadonlyArray<{ readonly v: string; readonly l: string }>
}

export type CrawledDistrict = {
  readonly v: string
  readonly l: string
  readonly talukas: ReadonlyArray<CrawledTaluka>
}

export type CrawledF114 = {
  readonly districts: ReadonlyArray<CrawledDistrict>
  readonly partial: boolean
}

/** Two districts in Goa; one ASP.NET session each, walked concurrently. */
const DISTRICT_CONCURRENCY = 2

/**
 * Walk district -> taluka -> village inside a single session per district.
 *
 * The per-field entry point re-opens the form and re-cascades from the top on
 * every call, so building the whole tree through it cost ~41 serial round
 * trips (one GET + two POSTs for each of twelve talukas, plus the districts).
 * Threading one session down a branch makes it one POST per taluka.
 */
const crawlDistrict = Effect.fn("goaF114CrawlDistrict")(function* (
  district: { readonly value: string; readonly label: string }
) {
  let state = yield* loadForm("")
  let partial = false

  state = yield* sitePost(
    state.cookie,
    buildPostBody(state.form, { [F.district]: district.value }, F.district)
  )

  const talukas = parseSelectOptions(state.html, F.taluka)
  const collected: CrawledTaluka[] = []

  for (const taluka of talukas) {
    const next = yield* sitePost(
      state.cookie,
      buildPostBody(
        state.form,
        { [F.district]: district.value, [F.taluka]: taluka.value },
        F.taluka
      )
    ).pipe(Effect.catch(() => Effect.succeed(undefined)))

    if (!next) {
      partial = true
      continue
    }

    state = next

    collected.push({
      v: taluka.value,
      l: taluka.label,
      villages: parseSelectOptions(state.html, F.village).map((option) => ({
        v: option.value,
        l: option.label,
      })),
    })
  }

  return {
    district: {
      v: district.value,
      l: district.label,
      talukas: collected,
    } satisfies CrawledDistrict,
    partial,
  }
})

export const crawlGoaF114Geography = Effect.fn("crawlGoaF114Geography")(
  function* (): Effect.fn.Return<CrawledF114, AppError> {
    const root = yield* loadForm("")
    const districts = parseSelectOptions(root.html, F.district)

    if (districts.length === 0) {
      return yield* new ValidationError({
        message: "District list was empty — the portal may be down.",
      })
    }

    const branches = yield* Effect.forEach(
      districts,
      (district) => crawlDistrict(district),
      { concurrency: DISTRICT_CONCURRENCY }
    )

    return {
      districts: branches.map((branch) => branch.district),
      partial: branches.some((branch) => branch.partial),
    } satisfies CrawledF114
  }
)

export const GOA_F114_FIELDS: FieldName[] = [...FIELD_ORDER]
