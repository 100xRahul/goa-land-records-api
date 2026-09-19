import { Effect, Match, Schema } from "effect"

import { NotFoundError, ValidationError } from "../errors"
import { type FormFields } from "../form"
import {
  fetchGoaF114,
  fetchGoaOnline,
  getSource,
  getSourceByToolName,
  listEnabledSources,
  listSources,
} from "../sources/registry"
import type { PropertySource, ToolCallResult } from "../sources/types"
import { compactDropdownResponse, getPropertyDropdownValues } from "./options"
import {
  DropdownRequest,
  GoaOnlineInput,
  LandRecordInput,
  parentFields,
} from "./schemas"
import { toToolResult } from "./vision"

const DROPDOWN_TOOL = {
  type: "function" as const,
  function: {
    name: "get_property_dropdown_values",
    description:
      "List dropdown option values (code + label) from goa-f114 or goa-online-property-register. " +
      "Use parent to pass prior selections before loading dependent lists.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["source", "field"],
      properties: {
        source: {
          type: "string",
          enum: ["goa-f114", "goa-online-property-register"],
        },
        field: {
          type: "string",
          description:
            "goa-f114: district, taluka, village, survey, subdiv. goa-online: taluka, village, survey, subdiv.",
        },
        parent: {
          type: "object",
          additionalProperties: { type: "string" },
          description:
            'Prior selections, e.g. { district: "01", taluka: "30010002" }',
        },
      },
    },
  },
}

export const getToolDefinitions = () => {
  const fetchTools = listEnabledSources().map((source) => ({
    type: "function" as const,
    function: {
      name: source.toolName,
      description: `${source.description} Source: ${source.website}. Returns MCP image/PDF content for multimodal reading.`,
      parameters: source.inputSchema,
    },
  }))

  return [DROPDOWN_TOOL, ...fetchTools]
}

const decodeArgs = <A>(
  schema: Schema.Codec<A>,
  args: typeof Schema.Json.Type | undefined,
  label: string
): Effect.Effect<A, ValidationError> =>
  Schema.decodeUnknownEffect(schema)(args ?? {}).pipe(
    Effect.mapError(
      (error) =>
        new ValidationError({
          message: `${label}: ${error.message}`,
        })
    )
  )

export const callDropdownTool = Effect.fn("callDropdownTool")(function* (
  args: typeof Schema.Json.Type | undefined
) {
  const decoded = yield* decodeArgs(DropdownRequest, args, "dropdown arguments")

  const result = yield* getPropertyDropdownValues(
    decoded.source,
    decoded.field,
    parentFields(decoded.parent)
  )

  return compactDropdownResponse(result)
})

export const getOpenApiSpec = (baseUrl: string) => {
  const tools = listSources().map((source) => ({
    name: source.toolName,
    sourceId: source.id,
    description: source.description,
    parameters: source.inputSchema,
  }))

  return {
    openapi: "3.1.0",
    info: {
      title: "Property Records Gateway",
      version: "1.0.0",
      description:
        "LLM-friendly API for fetching government property / land records. Add more sources over time.",
    },
    servers: [{ url: baseUrl }],
    paths: {
      "/api/tools": {
        get: {
          summary: "List callable tools with JSON Schema parameters",
          responses: { "200": { description: "Tool list" } },
        },
      },
      "/api/tools/call": {
        post: {
          summary: "Invoke a tool by name",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["name", "arguments"],
                  properties: {
                    name: { type: "string", enum: tools.map((tool) => tool.name) },
                    arguments: { type: "object", additionalProperties: true },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Structured record payload" } },
        },
      },
    },
    "x-tools": tools,
  }
}

const metadataOf = (fields: FormFields): FormFields => fields

const requireEnabled = (
  source: PropertySource | undefined,
  missing: string
): Effect.Effect<PropertySource, NotFoundError> => {
  if (!source) {
    return Effect.fail(new NotFoundError({ message: missing }))
  }

  if (!source.enabled) {
    return Effect.fail(
      new NotFoundError({
        message:
          source.statusNote ||
          `Source ${source.id} is disabled until the upstream site is available.`,
      })
    )
  }

  return Effect.succeed(source)
}

export const callTool = Effect.fn("callTool")(function* (
  toolName: string,
  args: typeof Schema.Json.Type | undefined
) {
  if (toolName === "get_property_dropdown_values") {
    const dropdown = yield* callDropdownTool(args)

    const fetchedAt = new Date().toISOString()
    const text = JSON.stringify(dropdown, null, 2)

    return {
      success: true,
      source: dropdown.source,
      tool: toolName,
      fetchedAt,
      captchaAttempts: 0,
      content: [{ type: "text" as const, text }],
      structuredContent: {
        success: true as const,
        source: dropdown.source,
        tool: toolName,
        fetchedAt,
        captchaAttempts: 0,
        metadata: {},
      },
      metadata: {},
      llmContext: dropdown.hint,
    } satisfies ToolCallResult
  }

  const source = yield* requireEnabled(
    getSourceByToolName(toolName),
    `Unknown tool: ${toolName}`
  )

  return yield* Match.value(toolName).pipe(
    Match.when("fetch_goa_land_record", () =>
      Effect.gen(function* () {
        const input = yield* decodeArgs(LandRecordInput, args, "land record arguments")
        const result = yield* fetchGoaF114(input)

        return toToolResult(source, metadataOf(input), result)
      })
    ),
    Match.when("fetch_goa_online_property_register", () =>
      Effect.gen(function* () {
        const input = yield* decodeArgs(GoaOnlineInput, args, "property register arguments")
        const result = yield* fetchGoaOnline(input)

        const metadata: FormFields = {
          taluka: input.taluka,
          village: input.village,
          survey: input.survey,
          subdiv: input.subdiv,
        }

        if (input.registrationNo) {
          metadata.registrationNo = input.registrationNo
        }

        if (input.wardNo) {
          metadata.wardNo = input.wardNo
        }

        if (input.houseNo) {
          metadata.houseNo = input.houseNo
        }

        return toToolResult(source, metadata, result)
      })
    ),
    Match.orElse(() =>
      Effect.fail(new NotFoundError({ message: `Unknown tool: ${toolName}` }))
    )
  )
})

export const callSource = Effect.fn("callSource")(function* (
  sourceId: string,
  args: typeof Schema.Json.Type | undefined
) {
  const source = yield* requireEnabled(
    getSource(sourceId),
    `Unknown source: ${sourceId}`
  )

  return yield* callTool(source.toolName, args)
})
