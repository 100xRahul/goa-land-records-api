import { Effect, Match } from "effect"

import { type AppError, ValidationError } from "../errors"
import { type FormFields } from "../form"
import { filenameForStem, type VisualDocument } from "../media"
import { fetchLandRecordPdf } from "./goa-f114"
import { getGoaF114Options } from "./goa-f114-options"
import { getGoaOnlineOptions } from "./goa-online-options"
import {
  fetchGoaOnlinePropertyRegister,
  GOA_ONLINE_PROPERTY_REGISTER_URL,
} from "./goa-online-property-register"
import type { FieldName, OptionsResult } from "./options-types"
import type { FetchResult, PropertySource, ToolInputSchema } from "./types"

const goaF114Schema: ToolInputSchema = {
  type: "object",
  additionalProperties: false,
  required: ["district", "taluka", "village", "survey", "subdiv"],
  properties: {
    district: {
      type: "string",
      description: "District code. Example: 01 = North Goa, 02 = South Goa.",
    },
    taluka: {
      type: "string",
      description: "8-digit taluka code from the government dropdown.",
    },
    village: {
      type: "string",
      description: "8-digit village code from the government dropdown.",
    },
    survey: {
      type: "string",
      description: "Survey number.",
    },
    subdiv: {
      type: "string",
      description: "Subdivision number.",
    },
  },
}

const goaOnlineSchema: ToolInputSchema = {
  type: "object",
  additionalProperties: false,
  required: ["taluka", "village", "survey", "subdiv"],
  properties: {
    taluka: {
      type: "string",
      description:
        "Taluka dropdown value from get_property_dropdown_values, e.g. 1:1 for Bardez (not DSLR 8-digit code).",
    },
    village: {
      type: "string",
      description: "Village dropdown value from get_property_dropdown_values.",
    },
    survey: {
      type: "string",
      description: "Survey / PT sheet dropdown value.",
    },
    subdiv: {
      type: "string",
      description: "Subdivision / Chalta dropdown value.",
    },
    registrationNo: {
      type: "string",
      description: "Optional transaction deed registration number.",
    },
    wardNo: {
      type: "string",
      description: "Optional property tax ward number.",
    },
    houseNo: {
      type: "string",
      description: "Optional property tax house number.",
    },
  },
}

const goaF114: PropertySource = {
  id: "goa-f114",
  name: "Goa Form I & XIV (DSLR)",
  description:
    "Informational Record of Rights (Form I & XIV) from Goa Directorate of Settlement & Land Records.",
  region: "Goa, India",
  website: "https://dslr.goa.gov.in/f114new.aspx",
  toolName: "fetch_goa_land_record",
  enabled: true,
  inputSchema: goaF114Schema,
}

const goaOnlinePropertyRegister: PropertySource = {
  id: "goa-online-property-register",
  name: "Goa Online Property Register (REV31)",
  description:
    "Property Register preview from goaonline.gov.in — RoR, map, registration and property tax details.",
  region: "Goa, India",
  website: GOA_ONLINE_PROPERTY_REGISTER_URL,
  toolName: "fetch_goa_online_property_register",
  enabled: true,
  statusNote:
    "Goa Online can be intermittent (timeouts / logout). Entry is always via DeptServices REV31 Proceed.",
  inputSchema: goaOnlineSchema,
}

const SOURCES: ReadonlyArray<PropertySource> = [goaF114, goaOnlinePropertyRegister]

export const listSources = (): ReadonlyArray<PropertySource> => SOURCES

export const listEnabledSources = (): ReadonlyArray<PropertySource> =>
  SOURCES.flatMap((source) => (source.enabled ? [source] : []))

export const getSource = (id: string): PropertySource | undefined =>
  SOURCES.find((source) => source.id === id)

export const getSourceByToolName = (toolName: string): PropertySource | undefined =>
  SOURCES.find((source) => source.toolName === toolName)

export const fetchGoaF114 = Effect.fn("fetchGoaF114")(function* (input: {
  readonly district: string
  readonly taluka: string
  readonly village: string
  readonly survey: string
  readonly subdiv: string
}) {
  const result = yield* fetchLandRecordPdf(input)

  const slug = `${input.taluka}-${input.village}-${input.survey}-${input.subdiv}`
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .slice(0, 80)

  const document: VisualDocument | null = result.document
    ? {
        bytes: result.document.bytes,
        mimeType: result.document.mimeType,
        filename: filenameForStem(`goa-ror-${slug}`, result.document.mimeType),
      }
    : null

  return {
    document,
    captchaAttempts: result.captchaAttempts,
    htmlPreview: result.htmlPreview,
    extras: result.extras,
  } satisfies FetchResult
})

export const fetchGoaOnline = fetchGoaOnlinePropertyRegister

export const dropdownValuesForSource = Effect.fn("dropdownValuesForSource")(
  function* (
    sourceId: string,
    field: FieldName,
    parent: FormFields
  ): Effect.fn.Return<OptionsResult, AppError> {
    return yield* Match.value(sourceId).pipe(
      Match.when("goa-f114", () => getGoaF114Options(field, parent)),
      Match.when("goa-online-property-register", () =>
        getGoaOnlineOptions(field, parent)
      ),
      Match.orElse(() =>
        Effect.fail(
          new ValidationError({
            message: `No dropdown handler for source: ${sourceId}`,
          })
        )
      )
    )
  }
)
