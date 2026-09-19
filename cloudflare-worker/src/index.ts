import { createMcpHandler } from "agents/mcp/server"
import { Effect, Schema } from "effect"

import { compactDropdownResponse, getPropertyDropdownValues } from "./api/options"
import {
  LandRecordInput,
  OptionsBody,
  parentFields,
  ToolCallEnvelope,
} from "./api/schemas"
import {
  callSource,
  callTool,
  getOpenApiSpec,
  getToolDefinitions,
} from "./api/tools"
import { visualBytesFromContent } from "./api/vision"
import type { Env } from "./env"
import { errorMessage, ValidationError } from "./errors"
import { createPropertyMcpServer } from "./mcp/server"
import { AppConfig, appLayer } from "./services"
import { getPropertyGeography, refreshAllGeography } from "./sources/geography"
import { listSources } from "./sources/registry"

export type { Env }

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-API-Key, Mcp-Method, Mcp-Name, MCP-Protocol-Version",
} as const

const mcpOptions = { route: "/mcp", corsOptions: { origin: "*" } }

/**
 * createMcpHandler builds a stateless handler plus a legacy-compat handler on
 * construction. Rebuilding both on every MCP request — including each
 * tools/list — was pure per-request setup. env is fixed for the isolate.
 */
let mcpHandler: ReturnType<typeof createMcpHandler> | undefined

const getMcpHandler = (env: Env): ReturnType<typeof createMcpHandler> => {
  if (!mcpHandler) {
    mcpHandler = createMcpHandler(() => createPropertyMcpServer(env), mcpOptions)
  }

  return mcpHandler
}

const json = (data: typeof Schema.Json.Type, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
    },
  })

const unauthorized = (): Response => json({ error: "Unauthorized" }, 401)

const isAuthorized = (request: Request, apiKey: string | undefined): boolean => {
  if (!apiKey) {
    return true
  }

  const headerKey = request.headers.get("X-API-Key")
  const auth = request.headers.get("Authorization")
  const bearer = auth?.startsWith("Bearer ") ? auth.slice(7) : null

  return headerKey === apiKey || bearer === apiKey
}

const decodeJson = <A>(
  schema: Schema.Codec<A>,
  raw: typeof Schema.Json.Type
): Effect.Effect<A, ValidationError> =>
  Schema.decodeUnknownEffect(schema)(raw).pipe(
    Effect.mapError(
      (error) => new ValidationError({ message: error.message })
    )
  )

const readJson = Effect.fn("readJson")(function* (request: Request) {
  const parsed = yield* Effect.tryPromise({
    try: () => request.json(),
    catch: () => new ValidationError({ message: "Invalid JSON body" }),
  })

  return yield* Schema.decodeUnknownEffect(Schema.Json)(parsed).pipe(
    Effect.mapError(() => new ValidationError({ message: "Invalid JSON body" }))
  )
})

const handleRequest = Effect.fn("handleRequest")(function* (
  request: Request,
  env: Env,
  ctx: ExecutionContext
) {
  if (request.method === "OPTIONS") {
    return new Response(null, { headers: CORS_HEADERS })
  }

  const url = new URL(request.url)
  const config = yield* AppConfig

  if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
    if (!isAuthorized(request, config.apiKey)) {
      return unauthorized()
    }

    return getMcpHandler(env)(request, env, ctx)
  }

  const publicGet =
    request.method === "GET" &&
    (url.pathname === "/health" || url.pathname === "/openapi.json")

  if (!publicGet && !isAuthorized(request, config.apiKey)) {
    return unauthorized()
  }

  if (request.method === "GET" && url.pathname === "/health") {
    return json({
      ok: true,
      service: "property-records-gateway",
      ocrConfigured: Boolean(config.ocrServerUrl),
      dropdownCache: Boolean(env.DROPDOWN_CACHE),
      mcp: "/mcp",
      sources: listSources().map((source) => source.id),
    })
  }

  if (request.method === "POST" && url.pathname === "/admin/warm-geography") {
    const results = yield* refreshAllGeography()

    return json({ warmed: results })
  }

  if (request.method === "GET" && url.pathname === "/openapi.json") {
    return json(getOpenApiSpec(url.origin))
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
    })
  }

  if (request.method === "POST" && url.pathname === "/api/tools/call") {
    const raw = yield* readJson(request)
    const body = yield* decodeJson(ToolCallEnvelope, raw)

    if (!body.name) {
      return json({ error: "Missing tool name" }, 400)
    }

    const result = yield* callTool(body.name, body.arguments)

    return json(result)
  }

  const optionsMatch = url.pathname.match(/^\/api\/v1\/([^/]+)\/options$/)

  if (request.method === "POST" && optionsMatch) {
    const raw = yield* readJson(request)
    const body = yield* decodeJson(OptionsBody, raw)

    if (!body.field) {
      return json({ error: "Missing field" }, 400)
    }

    const result = yield* getPropertyDropdownValues(
      optionsMatch[1],
      body.field,
      parentFields(body.parent)
    )

    return json(compactDropdownResponse(result))
  }

  const geographyMatch = url.pathname.match(/^\/api\/v1\/([^/]+)\/geography$/)

  if (request.method === "GET" && geographyMatch) {
    const result = yield* getPropertyGeography(
      geographyMatch[1],
      url.searchParams.get("district") ?? undefined,
      url.searchParams.get("taluka") ?? undefined,
      url.searchParams.get("village") ?? undefined
    )

    return json(result)
  }

  const sourceMatch = url.pathname.match(/^\/api\/v1\/([^/]+)\/fetch$/)

  if (request.method === "POST" && sourceMatch) {
    const raw = yield* readJson(request)
    const result = yield* callSource(sourceMatch[1], raw)

    return json(result)
  }

  if (request.method === "POST" && url.pathname === "/api/land-record") {
    const raw = yield* readJson(request)
    const input = yield* decodeJson(LandRecordInput, raw)
    const result = yield* callTool("fetch_goa_land_record", input)

    const visual = visualBytesFromContent(result.content)

    if (!visual) {
      return json(
        {
          error:
            "No image in response. Use /api/tools/call for the multimodal JSON payload.",
        },
        400
      )
    }

    return new Response(visual.bytes, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "Content-Type": visual.mimeType,
        "Content-Disposition": `inline; filename="${visual.filename}"`,
        "X-Captcha-Attempts": String(result.captchaAttempts),
        "X-Record-Pages": String(result.structuredContent.renderedPages ?? 1),
        "X-Record-Page-Count": String(result.structuredContent.pageCount ?? 1),
      },
    })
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
        geography: `GET /api/v1/${source.id}/geography`,
        fetch: `POST /api/v1/${source.id}/fetch`,
        toolName: source.toolName,
      })),
    })
  }

  return json({ error: "Not found" }, 404)
})

const toErrorResponse = (error: import("./errors").AppError): Response =>
  json({ success: false, error: errorMessage(error) }, 502)

export default {
  /**
   * Cron-warmed geography. Crawling two portals takes long enough that no real
   * caller should ever be the one to trigger it; on a cold KV that used to be
   * ~40 serial round trips inside someone's tool call.
   */
  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    ctx.waitUntil(
      Effect.runPromise(
        refreshAllGeography().pipe(Effect.provide(appLayer(env)))
      )
    )
  },

  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext
  ): Promise<Response> {
    return Effect.runPromise(
      handleRequest(request, env, ctx).pipe(
        Effect.provide(appLayer(env)),
        Effect.catchTag("ValidationError", (error) =>
          Effect.succeed(json({ error: error.message }, 400))
        ),
        Effect.catchTag("NotFoundError", (error) =>
          Effect.succeed(json({ error: error.message }, 404))
        ),
        Effect.catchTag("ConfigError", (error) =>
          Effect.succeed(json({ error: error.message }, 500))
        ),
        Effect.catch((error) => Effect.succeed(toErrorResponse(error)))
      )
    )
  },
}
