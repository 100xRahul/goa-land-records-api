import type { AuthorizeQuery, BillingEnv } from "./types"

export const MCP_RESOURCE_PATH = "/mcp" as const

export const protectedResourceUrl = (origin: string): string =>
  `${origin}/.well-known/oauth-protected-resource`

export const protectedResourceMetadata = (env: BillingEnv) => {
  const resource = `${env.publicOrigin}${MCP_RESOURCE_PATH}`

  return {
    resource,
    authorization_servers: [env.publicOrigin],
    scopes_supported: ["mcp:read", "mcp:fetch"],
    bearer_methods_supported: ["header"],
    resource_documentation: env.publicOrigin,
  }
}

export const authorizationServerMetadata = (env: BillingEnv) => ({
  issuer: env.publicOrigin,
  authorization_endpoint: `${env.publicOrigin}/authorize`,
  token_endpoint: `${env.publicOrigin}/oauth/token`,
  registration_endpoint: `${env.publicOrigin}/oauth/register`,
  response_types_supported: ["code"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none"],
  scopes_supported: ["mcp:read", "mcp:fetch"],
  authorization_response_iss_parameter_supported: true,
  client_id_metadata_document_supported: true,
})

export const unauthorizedHeaders = (env: BillingEnv): Headers => {
  const metadata = protectedResourceUrl(env.publicOrigin)
  const headers = new Headers()

  headers.set("WWW-Authenticate", `Bearer realm="mcp", resource_metadata="${metadata}"`)
  headers.set("Content-Type", "application/json")

  return headers
}

export const parseAuthorizeQuery = (url: URL): AuthorizeQuery => ({
  clientId: url.searchParams.get("client_id") ?? "",
  redirectUri: url.searchParams.get("redirect_uri") ?? "",
  state: url.searchParams.get("state") ?? "",
  codeChallenge: url.searchParams.get("code_challenge") ?? "",
  scope: url.searchParams.get("scope") ?? "mcp:read mcp:fetch",
  resource: url.searchParams.get("resource") ?? `${url.origin}${MCP_RESOURCE_PATH}`,
})
