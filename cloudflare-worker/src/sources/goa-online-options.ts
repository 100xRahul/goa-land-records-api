import { Effect, Match, Schema } from "effect"

import { parseSelectOptions } from "../aspnet"
import { type AppError, ValidationError } from "../errors"
import { type FormFields } from "../form"
import { buildDropdownHint, resolveDropdownStatus } from "./dropdown-status"
import type { FieldName, OptionsResult } from "./options-types"
import {
  dropdownValues,
  enterGoaOnlinePropertyRegister,
  GOA_ONLINE_FIELD_ORDER,
  GOA_ONLINE_FIELDS,
  goaOnlineAsyncPost,
  type GoaOnlineFieldName,
  type GoaOnlineSessionState,
} from "./goa-online-session"

const GoaOnlineOptionsField = Schema.Literals(GOA_ONLINE_FIELD_ORDER)

const SELECT_BY_FIELD: Record<GoaOnlineFieldName, string> = {
  taluka: GOA_ONLINE_FIELDS.taluka,
  village: GOA_ONLINE_FIELDS.village,
  survey: GOA_ONLINE_FIELDS.survey,
  subdiv: GOA_ONLINE_FIELDS.subdiv,
}

const AJAX_FIELDS: GoaOnlineFieldName[] = ["taluka", "village", "survey"]

const cascadeToField = Effect.fn("cascadeToField")(function* (
  parent: FormFields,
  targetField: GoaOnlineFieldName
) {
  let state: GoaOnlineSessionState = yield* enterGoaOnlinePropertyRegister()
  const targetIndex = GOA_ONLINE_FIELD_ORDER.indexOf(targetField)

  for (let i = 0; i < targetIndex; i += 1) {
    const field = GOA_ONLINE_FIELD_ORDER[i]
    const value = parent[field]

    if (!value) {
      return yield* new ValidationError({
        message: `Missing parent.${field} required before loading ${targetField} values`,
      })
    }

    if (AJAX_FIELDS.includes(field)) {
      const include = GOA_ONLINE_FIELD_ORDER.slice(
        0,
        GOA_ONLINE_FIELD_ORDER.indexOf(field) + 1
      )

      state = yield* goaOnlineAsyncPost(
        state,
        GOA_ONLINE_FIELDS[field],
        dropdownValues(
          {
            taluka: parent.taluka,
            village: parent.village,
            survey: parent.survey,
            subdiv: parent.subdiv,
          },
          include
        )
      )
    }
  }

  return state
})

const nextField = (field: GoaOnlineFieldName): FieldName | null =>
  Match.value(field).pipe(
    Match.when("taluka", () => "village" as const),
    Match.when("village", () => "survey" as const),
    Match.when("survey", () => "subdiv" as const),
    Match.orElse(() => null)
  )

const loadFieldSession = Effect.fn("loadGoaOnlineFieldSession")(function* (
  field: GoaOnlineFieldName,
  parent: FormFields
) {
  return yield* Match.value(field).pipe(
    Match.when("taluka", () => enterGoaOnlinePropertyRegister()),
    Match.orElse(() => cascadeToField(parent, field))
  )
})

export const getGoaOnlineOptions = Effect.fn("getGoaOnlineOptions")(function* (
  field: FieldName,
  parent: FormFields = {}
): Effect.fn.Return<OptionsResult, AppError> {
  const decodedField = yield* Schema.decodeUnknownEffect(GoaOnlineOptionsField)(
    field
  ).pipe(
    Effect.catch(
      () =>
        new ValidationError({
          message: `Invalid field "${field}" for goa-online-property-register. Use: ${GOA_ONLINE_FIELD_ORDER.join(", ")}`,
        })
    )
  )

  const session = yield* loadFieldSession(decodedField, parent)
  const selectName = SELECT_BY_FIELD[decodedField]
  const options = parseSelectOptions(session.html, selectName)

  const { status, upstreamError } = resolveDropdownStatus(
    session.html,
    selectName,
    options,
    decodedField
  )

  const following = nextField(decodedField)

  return {
    source: "goa-online-property-register",
    field: decodedField,
    nextField: status === "ok" ? following : null,
    parent,
    options,
    status,
    upstreamError,
    hint: buildDropdownHint(
      decodedField,
      following,
      status,
      "fetch_goa_online_property_register"
    ),
  }
})

export const GOA_ONLINE_FIELDS_LIST: FieldName[] = [...GOA_ONLINE_FIELD_ORDER]
