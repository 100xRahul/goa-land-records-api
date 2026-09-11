import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { compactDropdownResponse, getPropertyDropdownValues } from "../api/options";
import { callTool } from "../api/tools";
import { listEnabledSources, listSources } from "../sources/registry";
import type { Env } from "../env";

function ocrConfig(env: Env) {
  if (!env.OCR_SERVER_URL) {
    throw new Error("OCR_SERVER_URL is not configured");
  }
  return {
    serverUrl: env.OCR_SERVER_URL,
    apiKey: env.OCR_API_KEY ?? "",
  };
}

const goaInputSchema = z.object({
  district: z.string().describe("District code, e.g. 01 = North Goa"),
  taluka: z.string().describe("8-digit taluka code"),
  village: z.string().describe("8-digit village code"),
  survey: z.string().describe("Survey number"),
  subdiv: z.string().describe("Subdivision number"),
});

export function createPropertyMcpServer(env: Env): McpServer {
  const server = new McpServer({
    name: "property-records-gateway",
    version: "1.0.0",
  });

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
  );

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
            "Already chosen values, e.g. { district: \"01\" } before loading taluka"
          ),
      }),
    },
    async (args) => {
      const result = await getPropertyDropdownValues(
        args.source,
        args.field,
        args.parent ?? {}
      );
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(compactDropdownResponse(result), null, 2),
          },
        ],
      };
    }
  );

  for (const source of listEnabledSources()) {
    const inputSchema =
      source.id === "goa-f114"
        ? goaInputSchema
        : z.object({
            district: z.string().optional(),
            taluka: z.string().optional(),
            village: z.string().optional(),
            survey: z.string().optional(),
            subdiv: z.string().optional(),
          });

    server.registerTool(
      source.toolName,
      {
        description: `${source.description} Official page: ${source.website}`,
        inputSchema,
      },
      async (args: Record<string, unknown>) => {
        const result = await callTool(
          source.toolName,
          args,
          ocrConfig(env)
        );

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  success: result.success,
                  source: result.source,
                  fetchedAt: result.fetchedAt,
                  captchaAttempts: result.captchaAttempts,
                  metadata: result.metadata,
                  llmContext: result.llmContext,
                  pdfBase64: result.pdfBase64,
                  analysisHint:
                    "Decode pdfBase64 to analyze ownership, survey, tenure, occupants, and area. This is informational only unless user obtains a certified copy.",
                },
                null,
                2
              ),
            },
          ],
        };
      }
    );
  }

  return server;
}
