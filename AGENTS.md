# AGENTS.md

Gateway for Goa land/property records. A Cloudflare Worker scrapes two government portals and exposes the same tools over **MCP 2026-07-28 stateless** (`/mcp`) and REST. No Durable Objects; each request is self-contained.

Human setup lives in `README.md`. This file is for coding agents.

## Commands

Run from `cloudflare-worker/` unless noted.

```bash
npm install
npm run typecheck
npm run lint
npm run lint:fix
npm run dev          # MCP at http://localhost:8787/mcp
npm run deploy
```

From `web/`:

```bash
npm install
npm run typecheck
npm run lint
npm run lint:fix
npm run dev          # http://localhost:3000
```

From repo root (Playwright, not Effect):

```bash
npm run manual:goa-f114
npm run manual:goa-online
```

After Worker or `web/` changes: `typecheck` + `lint`. There is no automated test suite yet.

## Stack

- Worker: TypeScript 5.7, Effect 4 (`effect@^4.0.0-rc.116`), Wrangler 3, MCP SDK `@modelcontextprotocol/server` v2, `agents` `createMcpHandler`
- Lint: oxlint + vendored `dmmulroy/anti-slop` (`cloudflare-worker/oxlint.config.ts`, `web/oxlint.config.ts`). Do not add ESLint.
- Web: Next.js 16 App Router, Effect 4 on the server, AI SDK 7 (`ai`, `@ai-sdk/react`, `@ai-sdk/mcp`), json-render. Env: `WORKSPACE_PASSPHRASE`, `AI_GATEWAY_API_KEY`, optional `MCP_URL` / `MCP_API_KEY` / `ROR_MODEL`. History lives in `web/data/` (do not commit).

## Structure

```
cloudflare-worker/src/index.ts      # HTTP + MCP entry; do not import billing
cloudflare-worker/src/mcp/server.ts # MCP tool registration
cloudflare-worker/src/api/          # tools, dropdowns, vision content blocks
cloudflare-worker/src/sources/      # government adapters; register in registry.ts
cloudflare-worker/src/billing/      # OAuth/access draft — not mounted
ocr-server/                         # captcha OCR
scripts/                            # manual Playwright; leave as plain TS
web/                                # Next.js RoR Desk; Effect server, oxlint + anti-slop
web/data/                           # local SQLite + page images; gitignored
```

## Architecture

- New government sites: add `src/sources/<id>.ts`, register in `registry.ts`. Tools appear on MCP and REST automatically.
- Dropdowns: `get_property_geography` for district/taluka/village (KV-cached, sliced). Default is districts+talukas only; pass `taluka` (name or code) to list villages. Fetch tools accept names or codes. `get_property_dropdown_values` only for survey/subdiv when those are unknown. Never invent codes.
- Caching: every dropdown level is KV-cached, survey/subdiv included (24h; places 7d). Keys normalise case and whitespace, and a per-isolate memo sits in front of KV so repeat calls in one isolate skip the round trip and the schema decode. `get_property_dropdown_values` resolves place names in `parent` to codes and backfills `district` for goa-f114.
- Geography is crawled with one ASP.NET session per branch (`crawlGoaF114Geography`, `crawlGoaOnlineGeography`), not by re-entering the per-field path per node. One crawl seeds both the tree blob and every per-field dropdown entry. Keep it that way — the per-field entry point re-cascades from the top and turns a crawl into ~40 serial round trips.
- A nightly cron (`scheduled` in `index.ts`) warms both trees so no caller pays for a cold crawl. `POST /admin/warm-geography` does the same on demand.
- Place names: exact official code or exact normalized label first (trim, lowercase, accents/punctuation stripped). Then a unique prefix of length ≥ 4. Then Damerau–Levenshtein on labels only (1 edit if the name is 4–9 characters, 2 if longer). Official codes are never fuzzy. If two places are equally close, fail and ask for the official code. No regex matching, no Fuse.js, no guessed aliases.
  - `goa-f114`: district → taluka → village → survey → subdiv (DSLR 8-digit codes).
  - `goa-online-property-register`: taluka → village → survey → subdiv (values like `1:1`, not DSLR codes).
- Goa Online: enter via `DeptServices?__DocId=REV&__ServiceId=REV31` then Proceed. Direct `propertyregister` logs out.
- DSLR success page `rorpage.aspx` is an HTML shell. The PDF is `rorview.aspx` with the same session cookie.
- Fetch tools return MCP visual content, not JSON-wrapped base64 for the model:

```ts
// raster (Form I & XIV and Property Register)
{ type: "image", mimeType, data }
// human-openable GIS map URL — never an embedded PDF blob
{ type: "resource_link", uri, mimeType: "application/pdf" }
// metadata only
structuredContent
```

- Government PDFs (DSLR Form I & XIV, Goa Online preview/map) are rasterized via OCR `/render-pdf` before MCP. Each PDF page becomes its own MCP `type: "image"` (up to 20 pages). Do not stack pages into one tall PNG and do not attach `application/pdf` as an embedded `resource`. If the PDF is longer, say so in the text. Instruction text must match attached blocks.
- Pages stay packed from `/render-pdf` all the way to the MCP image block. The OCR body is a tiny JSON header line, then one base64 PNG per line — do not `JSON.parse` the page payloads. `VisualDocument.data` is that string. Validate with `isPngBase64`. Both OCR endpoints take raw bytes, never JSON-wrapped base64.
- `/render-pdf` and `/extract-pdf-text` run concurrently (`toPngDocumentsWithText`). The DSLR PDF has a real text layer — exact occupant, khata, survey, areas and assessment — surfaced as `structuredContent.recordText` and appended to the instruction text. Devanagari in it is garbled by the portal's font encoding, so the image stays the source of truth for those. Text extraction is best-effort and never fails a fetch.
- Never persist fetched records. PDF/PNG/captcha bytes stay in request memory on the Worker and OCR box, then drop when the response is sent. KV and the in-isolate memo hold only dropdown names/codes. Do not write records to disk, R2, or logs.
- `fetchBytes` carries a timeout and retries transient failures (network, 429, 5xx) with backoff. Pass `retry: false` where a repeat is worthless — a captcha solve, for instance. `.text` is a lazy getter, so binary paths must not touch it.

- Government viewer URLs are session-bound; do not treat them as durable public links.
- Captcha bytes never go to the LLM.

## Conventions

Worker `src/` uses Effect: `Effect.fn`, `Schema.TaggedError` (`src/errors.ts`), `Context.Service` / `Layer`. Copy existing files, not new async/await towers.

```ts
// good
export const fetchCaptcha = Effect.fn("goaF114FetchCaptcha")(function* (cookie: string) {
  return yield* siteGet(cookie, CAPTCHA_URL)
})
```

Do not convert `scripts/` to Effect.

## Git

- After each completed change, commit and push to `origin/main`. Do not wait to be asked.
- One commit per logical change. Message says why, not a file list.
- Do not commit `.env`, `.dev.vars`, keys, `.cursor/`, or `output/`.
- Do not amend pushed commits, force-push, or skip hooks.
- Secrets: `wrangler secret put OCR_SERVER_URL|OCR_API_KEY|API_KEY`.

## Boundaries

Always:

- Keep billing out of `/mcp` until explicitly asked to wire it.
- Prefer attaching the RoR as MCP image content (PNG).
- Keep land-record bytes ephemeral. Do not save PDFs or page images after the tool result is sent.

Ask first:

- Adding a payment provider.
- Hosting fetched PDFs (R2, etc.) for clickable URLs.
- Mounting `src/billing/` or `workers-oauth-provider`.

Never:

- Wire Stripe or another payment gateway without being asked.
- Commit secrets.
- Edit `node_modules/` or vendored `tools/oxlint/anti-slop/` except for lint config.
- Guess dropdown codes or skip the REV31 entry path.
