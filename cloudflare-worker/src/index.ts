import {
  compactDropdownResponse,
  getPropertyDropdownValues,
} from "./api/options";
import {
  callDropdownTool,
  callSource,
  callTool,
  getOpenApiSpec,
  getToolDefinitions,
} from "./api/tools";
import { createPropertyMcpServer } from "./mcp/server";
import { listSources } from "./sources/registry";
import { createMcpHandler } from "agents/mcp/server";
import type { Env } from "./env";

export type { Env };

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-API-Key, Mcp-Method, Mcp-Name, MCP-Protocol-Version",
};

const mcpOptions = { route: "/mcp", corsOptions: { origin: "*" } };

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
    },
  });
}

function unauthorized(): Response {
  return json({ error: "Unauthorized" }, 401);
}

function isAuthorized(request: Request, env: Env): boolean {
  if (!env.API_KEY) return true;

  const headerKey = request.headers.get("X-API-Key");
  const auth = request.headers.get("Authorization");
  const bearer = auth?.startsWith("Bearer ") ? auth.slice(7) : null;

  return headerKey === env.API_KEY || bearer === env.API_KEY;
}

function ocrConfig(env: Env) {
  if (!env.OCR_SERVER_URL) {
    throw new Error("OCR_SERVER_URL is not configured");
  }
  return {
    serverUrl: env.OCR_SERVER_URL,
    apiKey: env.OCR_API_KEY ?? "",
  };
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext
  ): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
      if (!isAuthorized(request, env)) {
        return unauthorized();
      }
      return createMcpHandler(
        () => createPropertyMcpServer(env),
        mcpOptions
      )(request, env, ctx);
    }

    const publicGet =
      request.method === "GET" &&
      (url.pathname === "/health" || url.pathname === "/openapi.json");

    if (!publicGet && !isAuthorized(request, env)) {
      return unauthorized();
    }

    if (request.method === "GET" && url.pathname === "/health") {
      return json({
        ok: true,
        service: "property-records-gateway",
        ocrConfigured: Boolean(env.OCR_SERVER_URL),
        mcp: "/mcp",
        sources: listSources().map((s) => s.id),
      });
    }

    if (request.method === "GET" && url.pathname === "/openapi.json") {
      return json(getOpenApiSpec(url.origin));
    }

    if (request.method === "GET" && url.pathname === "/api/tools") {
      return json({
        schema_version: "1.0",
        description:
          "OpenAI-compatible tool definitions. Use POST /api/tools/call to execute.",
        tools: getToolDefinitions(),
        sources: listSources().map((source) => ({
          id: source.id,
          name: source.name,
          region: source.region,
          website: source.website,
          toolName: source.toolName,
        })),
      });
    }

    if (request.method === "POST" && url.pathname === "/api/tools/call") {
      let body: { name?: string; arguments?: Record<string, unknown> };
      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON body" }, 400);
      }

      if (!body.name) {
        return json({ error: "Missing tool name" }, 400);
      }

      try {
        const args = body.arguments ?? {};
        const result =
          body.name === "get_property_dropdown_values"
            ? await callDropdownTool(args)
            : await callTool(body.name, args, ocrConfig(env));
        return json(result);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        return json({ success: false, error: message }, 502);
      }
    }

    const optionsMatch = url.pathname.match(/^\/api\/v1\/([^/]+)\/options$/);
    if (request.method === "POST" && optionsMatch) {
      let body: { field?: string; parent?: Record<string, string> };
      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON body" }, 400);
      }

      if (!body.field) {
        return json({ error: "Missing field" }, 400);
      }

      try {
        const result = await getPropertyDropdownValues(
          optionsMatch[1],
          body.field,
          body.parent ?? {}
        );
        return json(compactDropdownResponse(result));
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        return json({ error: message }, 502);
      }
    }

    const sourceMatch = url.pathname.match(/^\/api\/v1\/([^/]+)\/fetch$/);
    if (request.method === "POST" && sourceMatch) {
      let body: Record<string, unknown>;
      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON body" }, 400);
      }

      try {
        const result = await callSource(
          sourceMatch[1],
          body,
          ocrConfig(env)
        );
        return json(result);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        return json({ success: false, error: message }, 502);
      }
    }

    if (request.method === "POST" && url.pathname === "/api/land-record") {
      let body: Record<string, unknown>;
      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON body" }, 400);
      }

      try {
        const result = await callTool(
          "fetch_goa_land_record",
          body,
          ocrConfig(env)
        );
        const pdfBytes = Uint8Array.from(atob(result.pdfBase64), (c) =>
          c.charCodeAt(0)
        );

        return new Response(pdfBytes, {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            "Content-Type": "application/pdf",
            "Content-Disposition": `inline; filename="land-record.pdf"`,
            "X-Captcha-Attempts": String(result.captchaAttempts),
          },
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        return json({ error: message }, 502);
      }
    }

    if (request.method === "GET" && url.pathname === "/") {
      return json({
        service: "property-records-gateway",
        mcp: {
          endpoint: "/mcp",
          transport: "streamable-http (MCP 2026-07-28 stateless)",
        },
        llm: {
          list_tools: "GET /api/tools",
          call_tool: "POST /api/tools/call",
          openapi: "GET /openapi.json",
        },
        sources: listSources().map((source) => ({
          id: source.id,
          dropdownValues: `POST /api/v1/${source.id}/options`,
          fetch: `POST /api/v1/${source.id}/fetch`,
          toolName: source.toolName,
        })),
      });
    }

    return json({ error: "Not found" }, 404);
  },
};
