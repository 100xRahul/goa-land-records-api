import { Effect, Match, Schema } from "effect"

import { accessStatus, decideAccess } from "./access"
import {
  authorizationServerMetadata,
  parseAuthorizeQuery,
  protectedResourceMetadata,
  unauthorizedHeaders,
} from "./oauth-metadata"
import { authorizePageHtml, grantJson } from "./pages"
import { FREE_PLAN, planById } from "./plans"
import { getCustomerByEmail, listCustomers, upsertCustomer } from "./store"
import type { BillingEnv } from "./types"

const PlanIdSchema = Schema.Literals(["free", "starter", "pro"])

const json = (data: typeof Schema.Json.Type, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  })

const envFromRequest = (request: Request): BillingEnv => ({
  publicOrigin: new URL(request.url).origin,
})

const html = (body: string, status = 200): Response =>
  new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  })

const notWired = (endpoint: string): Response =>
  json(
    {
      error: "not_wired",
      endpoint,
      message:
        "Token and client registration will be served by workers-oauth-provider when /mcp is connected. This folder is isolated for testing.",
    },
    501
  )

const readForm = Effect.fn("billingReadForm")(function* (request: Request) {
  const raw = yield* Effect.tryPromise({
    try: () => request.formData(),
    catch: () => new Error("Invalid form body"),
  })

  const get = (name: string): string => String(raw.get(name) ?? "")

  return {
    email: get("email"),
    plan: get("plan"),
    clientId: get("client_id"),
    redirectUri: get("redirect_uri"),
    state: get("state"),
    codeChallenge: get("code_challenge"),
    scope: get("scope"),
    resource: get("resource"),
  }
})

const handleAuthorizePost = Effect.fn("billingAuthorizePost")(function* (
  request: Request
) {
  const form = yield* readForm(request)

  const decodedPlan = yield* Schema.decodeUnknownEffect(PlanIdSchema)(form.plan).pipe(
    Effect.catch(() => Effect.succeed(FREE_PLAN.id))
  )

  if (!form.email.includes("@")) {
    return html(
      authorizePageHtml(
        {
          clientId: form.clientId,
          redirectUri: form.redirectUri,
          state: form.state,
          codeChallenge: form.codeChallenge,
          scope: form.scope,
          resource: form.resource,
        },
        "Enter a valid email."
      ),
      400
    )
  }

  const customer = upsertCustomer(form.email, decodedPlan)
  const plan = planById(customer.planId)

  return json(
    grantJson(
      customer.email,
      plan.id,
      customer.id,
      customer.fetchCreditsRemaining
    )
  )
})

const handlePreviewAccess = (request: Request): Response => {
  const url = new URL(request.url)
  const email = url.searchParams.get("email") ?? ""
  const tool = url.searchParams.get("tool") ?? "fetch_goa_land_record"
  const method = url.searchParams.get("method") ?? "tools/call"
  const customer = email ? getCustomerByEmail(email) : undefined
  const decision = decideAccess(customer, method, tool)

  return json({
    email,
    tool,
    method,
    status: accessStatus(decision),
    decision,
    customer: customer
      ? {
          id: customer.id,
          planId: customer.planId,
          fetchCreditsRemaining: customer.fetchCreditsRemaining,
        }
      : null,
  })
}

/**
 * Isolated billing/OAuth preview. Not imported by src/index.ts.
 * Mount later by calling handleBillingRequest before createMcpHandler.
 */
export const handleBillingRequest = Effect.fn("handleBillingRequest")(
  function* (request: Request) {
    const url = new URL(request.url)
    const env = envFromRequest(request)
    const path = url.pathname
    const method = request.method

    if (method === "GET" && path === "/.well-known/oauth-protected-resource") {
      return json(protectedResourceMetadata(env))
    }

    if (method === "GET" && path === "/.well-known/oauth-protected-resource/mcp") {
      return json(protectedResourceMetadata(env))
    }

    if (method === "GET" && path === "/.well-known/oauth-authorization-server") {
      return json(authorizationServerMetadata(env))
    }

    if (method === "GET" && path === "/authorize") {
      return html(authorizePageHtml(parseAuthorizeQuery(url), ""))
    }

    if (method === "POST" && path === "/authorize") {
      return yield* handleAuthorizePost(request)
    }

    if (method === "POST" && path === "/oauth/token") {
      return notWired("/oauth/token")
    }

    if (method === "POST" && path === "/oauth/register") {
      return notWired("/oauth/register")
    }

    if (method === "GET" && path === "/billing/preview") {
      return handlePreviewAccess(request)
    }

    if (method === "GET" && path === "/billing/customers") {
      return json({
        customers: listCustomers().map((customer) => ({
          id: customer.id,
          email: customer.email,
          planId: customer.planId,
          fetchCreditsRemaining: customer.fetchCreditsRemaining,
        })),
      })
    }

    if (method === "GET" && path === "/billing/challenge") {
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: unauthorizedHeaders(env),
      })
    }

    return Match.value(path.startsWith("/billing") || path === "/authorize").pipe(
      Match.when(true, () => json({ error: "Not found" }, 404)),
      Match.when(false, () => undefined)
    )
  }
)
