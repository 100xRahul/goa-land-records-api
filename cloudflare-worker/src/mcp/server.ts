import { McpServer, type CallToolResult } from "@modelcontextprotocol/server"
import { Effect } from "effect"
import { z } from "zod"

import { callDropdownTool, callTool } from "../api/tools"
import { errorMessage } from "../errors"
import type { Env } from "../env"
import { appLayer } from "../services"
import { listEnabledSources, listSources } from "../sources/registry"

const goaF114InputSchema = z.object({
  district: z.string().describe("District code, e.g. 01 = North Goa"),
  taluka: z.string().describe("8-digit taluka code"),
  village: z.string().describe("8-digit village code"),
  survey: z.string().describe("Survey number"),
  subdiv: z.string().describe("Subdivision number"),
})

const goaOnlineInputSchema = z.object({
  taluka: z.string().describe("Taluka dropdown value, e.g. 1:1 = Bardez"),
  village: z.string().describe("Village dropdown value"),
  survey: z.string().describe("Survey / PT sheet dropdown value"),
  subdiv: z.string().describe("Subdivision / Chalta dropdown value"),
  registrationNo: z.string().optional(),
  wardNo: z.string().optional(),
  houseNo: z.string().optional(),
})

const runApp = <A>(env: Env, program: Effect.Effect<A, import("../errors").AppError, import("../services").AppConfig | import("../services").Ocr>) =>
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
    "get_property_dropdown_values",
    {
      description:
        "Get actual dropdown option values (codes + labels) from a property portal. " +
        "Call step-by-step: district → taluka → village → survey → subdiv for goa-f114; " +
        "taluka → village → survey → subdiv for goa-online-property-register. " +
        "Pass prior selections in parent so dependent lists load correctly.",
      inputSchema: z.object({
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
            'Already chosen values, e.g. { district: "01" } before loading taluka'
          ),
      }),
    },
    async (args) => {
      const result = await runApp(env, callDropdownTool(args))

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(result, null, 2),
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
        description: `${source.description} Official page: ${source.website} Returns the visual record (PDF as an embedded resource, or image content) so a multimodal model can read it directly.`,
        inputSchema,
      },
      async (args: z.infer<typeof goaF114InputSchema> | z.infer<typeof goaOnlineInputSchema>) => {
        const result = await runApp(env, callTool(source.toolName, args))

        // SAFETY: VisionContentBlock is the MCP 2026-07-28 text/image/resource/resource_link wire shape.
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
