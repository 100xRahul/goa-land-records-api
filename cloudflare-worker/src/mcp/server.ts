import { McpServer, type CallToolResult } from "@modelcontextprotocol/server"
import { Effect } from "effect"
import { z } from "zod"

import { callDropdownTool, callGeographyTool, callTool } from "../api/tools"
import type { DropdownCache } from "../cache/dropdown-cache"
import { type AppError, errorMessage } from "../errors"
import type { Env } from "../env"
import { type AppConfig, appLayer, type Ocr } from "../services"
import { listEnabledSources, listSources } from "../sources/registry"

const goaF114InputSchema = z.object({
  district: z.string().describe("District name or code, e.g. North Goa or 01"),
  taluka: z.string().describe("Taluka name or official code, e.g. Ponda"),
  village: z.string().describe("Village name or official code, e.g. Durbhat"),
  survey: z.string().describe("Survey number"),
  subdiv: z.string().describe("Subdivision number"),
})

/**
 * Stateless MCP rebuilds the server per request, so anything constructed
 * inside the factory is rebuilt too. Schemas are constant — hoist them.
 */
const geographyInputSchema = z.object({
  source: z
    .enum(["goa-f114", "goa-online-property-register"])
    .describe("Which government portal"),
  district: z.string().optional().describe("District name or code, e.g. North Goa"),
  taluka: z.string().optional().describe("Taluka name or code, e.g. Ponda"),
  village: z.string().optional().describe("Village name or code, e.g. Durbhat"),
})

const dropdownInputSchema = z.object({
  source: z
    .enum(["goa-f114", "goa-online-property-register"])
    .describe("Which government portal"),
  field: z
    .string()
    .describe(
      "Which dropdown to list values for. goa-f114: district|taluka|village|survey|subdiv. goa-online: taluka|village|survey|subdiv."
    ),
  parent: z
    .record(z.string(), z.string())
    .optional()
    .describe(
      'Already chosen values. Names work as well as codes, e.g. { taluka: "Ponda" }'
    ),
})

const goaOnlineInputSchema = z.object({
  taluka: z.string().describe("Taluka name or Goa Online value, e.g. Bardez or 1:1"),
  village: z.string().describe("Village name or Goa Online dropdown value"),
  survey: z.string().describe("Survey / PT sheet dropdown value"),
  subdiv: z.string().describe("Subdivision / Chalta dropdown value"),
  registrationNo: z.string().optional(),
  wardNo: z.string().optional(),
  houseNo: z.string().optional(),
})

const runApp = <A>(env: Env, program: Effect.Effect<A, AppError, AppConfig | Ocr | DropdownCache>) =>
  Effect.runPromise(
    program.pipe(
      Effect.provide(appLayer(env)),
      Effect.catch((error) =>
        Effect.fail(new Error(errorMessage(error)))
      )
    )
  )

export function createPropertyMcpServer(env: Env): McpServer {
  const server = new McpServer({
    name: "property-records-gateway",
    version: "1.0.0",
  })

  server.registerTool(
    "list_property_sources",
    {
      description:
        "List government property / land record sources available through this gateway.",
    },
    async () => ({
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              sources: listSources().map((source) => ({
                id: source.id,
                name: source.name,
                region: source.region,
                website: source.website,
                toolName: source.toolName,
                enabled: source.enabled,
                statusNote: source.statusNote,
              })),
            },
            null,
            2
          ),
        },
      ],
    })
  )

  server.registerTool(
    "get_property_geography",
    {
      description:
        "Look up official place names and codes (cached). Close unique spellings are accepted; pass the official code if more than one place is equally close. With no taluka, returns districts and talukas only. " +
        "Pass taluka (name or code, e.g. Ponda) to list that taluka's villages. " +
        "Pass village to pin one place. Fetch tools accept these names directly.",
      inputSchema: geographyInputSchema,
    },
    async (args) => {
      const result = await runApp(env, callGeographyTool(args))

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(result),
          },
        ],
      }
    }
  )

  server.registerTool(
    "get_property_dropdown_values",
    {
      description:
        "Get dropdown option values (codes + labels). Prefer get_property_geography for district/taluka/village. " +
        "Use this for survey and subdiv only. Skip it if the user already provided survey and subdiv — fetch instead. " +
        "Parent values may be names or codes. Cached; a miss queries the portal and takes a few seconds.",
      inputSchema: dropdownInputSchema,
    },
    async (args) => {
      const result = await runApp(env, callDropdownTool(args))

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(result),
          },
        ],
      }
    }
  )

  for (const source of listEnabledSources()) {
    const inputSchema =
      source.id === "goa-f114" ? goaF114InputSchema : goaOnlineInputSchema

    server.registerTool(
      source.toolName,
      {
        description:
          `${source.description} Official page: ${source.website} ` +
          "Accepts place names or official codes. Returns page images of the official record, " +
          "plus an exact text extraction of the PDF's own text layer when it has one. " +
          "Solves a captcha against a government portal, so expect roughly 20-40 seconds.",
        inputSchema,
      },
      async (args: z.infer<typeof goaF114InputSchema> | z.infer<typeof goaOnlineInputSchema>) => {
        const result = await runApp(env, callTool(source.toolName, args))

        // SAFETY: VisionContentBlock is the MCP 2026-07-28 text/image/resource_link wire shape.
        const content: CallToolResult["content"] = result.content as CallToolResult["content"]

        return {
          content,
          structuredContent: result.structuredContent,
        }
      }
    )
  }

  return server
}
