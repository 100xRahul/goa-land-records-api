import { PLANS } from "./plans"
import type { AuthorizeQuery, GrantResult } from "./types"

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")

export const authorizePageHtml = (
  query: AuthorizeQuery,
  notice: string
): string => {
  const planOptions = PLANS.map(
    (plan) =>
      `<option value="${plan.id}">${escapeHtml(plan.name)} — ${String(plan.monthlyFetchCredits)} fetches / month</option>`
  ).join("")

  const noticeBlock = notice
    ? `<p class="notice">${escapeHtml(notice)}</p>`
    : ""

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Connect Property Records</title>
    <style>
      body { font-family: ui-sans-serif, system-ui, sans-serif; margin: 0; background: #0f172a; color: #e2e8f0; }
      main { max-width: 32rem; margin: 3rem auto; padding: 1.5rem; background: #1e293b; border-radius: 1rem; }
      h1 { font-size: 1.25rem; }
      label, p { display: block; margin: 0.75rem 0 0.35rem; font-size: 0.9rem; }
      input, select { width: 100%; padding: 0.6rem; border-radius: 0.5rem; border: 1px solid #334155; background: #0f172a; color: inherit; }
      button { margin-top: 1rem; width: 100%; padding: 0.75rem; border: 0; border-radius: 0.5rem; background: #38bdf8; color: #0f172a; font-weight: 600; cursor: pointer; }
      .meta { font-size: 0.8rem; color: #94a3b8; word-break: break-all; }
      .notice { background: #0f766e; padding: 0.6rem 0.8rem; border-radius: 0.5rem; }
    </style>
  </head>
  <body>
    <main>
      <h1>Connect to Property Records MCP</h1>
      <p>An MCP client wants access. Sign in with email and pick a plan. Payment is not wired yet — plans are granted directly for testing.</p>
      ${noticeBlock}
      <p class="meta">Client: ${escapeHtml(query.clientId || "(unknown)")}</p>
      <p class="meta">Redirect: ${escapeHtml(query.redirectUri || "(none)")}</p>
      <form method="post" action="/authorize">
        <input type="hidden" name="client_id" value="${escapeHtml(query.clientId)}" />
        <input type="hidden" name="redirect_uri" value="${escapeHtml(query.redirectUri)}" />
        <input type="hidden" name="state" value="${escapeHtml(query.state)}" />
        <input type="hidden" name="code_challenge" value="${escapeHtml(query.codeChallenge)}" />
        <input type="hidden" name="scope" value="${escapeHtml(query.scope)}" />
        <input type="hidden" name="resource" value="${escapeHtml(query.resource)}" />
        <label for="email">Email</label>
        <input id="email" name="email" type="email" required autocomplete="email" />
        <label for="plan">Plan</label>
        <select id="plan" name="plan">
          ${planOptions}
        </select>
        <button type="submit">Allow access</button>
      </form>
    </main>
  </body>
</html>`
}

export const grantJson = (
  email: string,
  planId: string,
  customerId: string,
  credits: number
): GrantResult => ({
  status: "granted",
  note: "OAuth token exchange is not wired to /mcp yet. This payload is the future token props.",
  email,
  planId,
  customerId,
  fetchCreditsRemaining: credits,
})
