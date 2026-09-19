import { Schema } from "effect"

import type { FormFields } from "../form"

export const SourceId = Schema.Literals([
  "goa-f114",
  "goa-online-property-register",
])

export type SourceId = typeof SourceId.Type

export const StringFields = Schema.Record(Schema.String, Schema.String)

export const DropdownRequest = Schema.Struct({
  source: SourceId,
  field: Schema.String,
  parent: Schema.optional(StringFields),
})

export type DropdownRequest = typeof DropdownRequest.Type

export const GeographyRequest = Schema.Struct({
  source: SourceId,
  district: Schema.optional(Schema.String),
  taluka: Schema.optional(Schema.String),
  village: Schema.optional(Schema.String),
})

export type GeographyRequest = typeof GeographyRequest.Type

export const OptionsBody = Schema.Struct({
  field: Schema.String,
  parent: Schema.optional(StringFields),
})

export type OptionsBody = typeof OptionsBody.Type

export const LandRecordInput = Schema.Struct({
  district: Schema.String,
  taluka: Schema.String,
  village: Schema.String,
  survey: Schema.String,
  subdiv: Schema.String,
})

export type LandRecordInput = typeof LandRecordInput.Type

export const GoaOnlineInput = Schema.Struct({
  taluka: Schema.String,
  village: Schema.String,
  survey: Schema.String,
  subdiv: Schema.String,
  registrationNo: Schema.optional(Schema.String),
  wardNo: Schema.optional(Schema.String),
  houseNo: Schema.optional(Schema.String),
})

export type GoaOnlineInput = typeof GoaOnlineInput.Type

export const ToolCallEnvelope = Schema.Struct({
  name: Schema.String,
  arguments: Schema.optional(Schema.Json),
})

export type ToolCallEnvelope = typeof ToolCallEnvelope.Type

export const parentFields = (parent: FormFields | undefined): FormFields =>
  parent ?? {}
