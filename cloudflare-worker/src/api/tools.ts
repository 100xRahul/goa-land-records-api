import {
  compactDropdownResponse,
  getPropertyDropdownValues,
} from "./options";
import {
  getSource,
  getSourceByToolName,
  listEnabledSources,
  listSources,
} from "../sources/registry";
import type { OcrConfig, ToolCallResult } from "../sources/types";

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function validateInput(
  schema: Record<string, unknown>,
  input: Record<string, unknown>
): Record<string, string> | string {
  const required = (schema.required as string[] | undefined) ?? [];
  const properties =
    (schema.properties as Record<string, { type?: string }> | undefined) ?? {};

  const normalized: Record<string, string> = {};

  for (const key of required) {
    const value = input[key];
    if (value === undefined || value === null || String(value).trim() === "") {
      return `Missing required field: ${key}`;
    }
    normalized[key] = String(value).trim();
  }

  for (const [key, value] of Object.entries(input)) {
    if (!(key in properties)) continue;
    if (value === undefined || value === null) continue;
    normalized[key] = String(value).trim();
  }

  return normalized;
}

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
          description: "Prior selections, e.g. { district: \"01\", taluka: \"30010002\" }",
        },
      },
    },
  },
};

export function getToolDefinitions() {
  const fetchTools = listEnabledSources().map((source) => ({
    type: "function" as const,
    function: {
      name: source.toolName,
      description: `${source.description} Source: ${source.website}`,
      parameters: source.inputSchema,
    },
  }));

  return [DROPDOWN_TOOL, ...fetchTools];
}

export async function callDropdownTool(
  args: Record<string, unknown>
): Promise<ReturnType<typeof compactDropdownResponse>> {
  const source = String(args.source ?? "");
  const field = String(args.field ?? "");
  const parent =
    args.parent && typeof args.parent === "object"
      ? Object.fromEntries(
          Object.entries(args.parent).map(([k, v]) => [k, String(v)])
        )
      : {};

  if (!source || !field) {
    throw new Error("Missing required fields: source, field");
  }

  const result = await getPropertyDropdownValues(source, field, parent);
  return compactDropdownResponse(result);
}

export function getOpenApiSpec(baseUrl: string) {
  const tools = listSources().map((source) => ({
    name: source.toolName,
    sourceId: source.id,
    description: source.description,
    parameters: source.inputSchema,
  }));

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
                    name: { type: "string", enum: tools.map((t) => t.name) },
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
  };
}

export async function callTool(
  toolName: string,
  args: Record<string, unknown>,
  ocr: OcrConfig
): Promise<ToolCallResult> {
  const source = getSourceByToolName(toolName);
  if (!source) {
    throw new Error(`Unknown tool: ${toolName}`);
  }
  if (!source.enabled) {
    throw new Error(
      source.statusNote ||
        `Source ${source.id} is disabled until the upstream site is available.`
    );
  }

  const validated = validateInput(source.inputSchema, args);
  if (typeof validated === "string") {
    throw new Error(validated);
  }

  const result = await source.fetch(validated, ocr);

  return {
    success: true,
    source: source.id,
    tool: source.toolName,
    fetchedAt: new Date().toISOString(),
    captchaAttempts: result.captchaAttempts,
    pdfBase64: toBase64(result.pdf),
    metadata: validated,
    llmContext: [
      `Source: ${source.name}`,
      `Region: ${source.region}`,
      `Official page: ${source.website}`,
      "Document type: informational Record of Rights preview (not a legally signed copy).",
      "Use the PDF content to summarize ownership, survey number, subdivision, occupants, tenure, and area.",
      "Flag if data looks incomplete or if the user should obtain a certified copy via Goa Online.",
    ].join("\n"),
  };
}

export async function callSource(
  sourceId: string,
  args: Record<string, unknown>,
  ocr: OcrConfig
): Promise<ToolCallResult> {
  const source = getSource(sourceId);
  if (!source) {
    throw new Error(`Unknown source: ${sourceId}`);
  }
  return callTool(source.toolName, args, ocr);
}
