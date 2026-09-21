<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# RoR Desk

Custom Next.js chat desk for Goa land records. Clerks look up Form I & XIV (`goa-f114`) and the Goa Online Property Register through the Cloudflare Worker MCP, see record pages in the main thread, attach paid/certified copies, and keep chats in client folders.

Repo-wide Worker rules live in `../AGENTS.md`. This file is for work under `web/`. Human setup: copy `.env.example` to `.env.local`.

## Commands

```bash
npm install
npm run typecheck
npm run lint
npm run lint:fix
npm run dev          # http://localhost:3000 — stop it when you are not verifying UI
```

After changes: `typecheck` + `lint`. Do not add ESLint. Do not leave `next dev` running on an 8 GB machine; write code with it off, start it only to check a UI change, then stop it.

## Stack

- Next.js 16 App Router, React 19, Tailwind 4
- Effect 4 on the **server only** (`Effect.fn`, `Schema.TaggedError`, `Context.Service` / `Layer`, `Match.valueTags`). Copy `src/server/` files; do not build async/await towers there. Client components stay React.
- AI SDK 7: `ai`, `@ai-sdk/react` (`useChat`, `DefaultChatTransport`), `@ai-sdk/mcp` (`createMCPClient` HTTP)
- json-render (`@json-render/core` + `@json-render/react`) via `src/catalog/`
- AI Elements PromptInput + Attachments under `src/components/ai-elements/` (shadcn-based). Do not lint or rewrite those files or `src/components/ui/` unless a type error blocks the desk. `cn` is `@/lib/utils` (clsx + tailwind-merge), not the npm `cn` package.
- Lint: oxlint + vendored `dmmulroy/anti-slop` including Effect rules (`oxlint.config.ts`). Effect anti-slop stays on because `effect` is a direct dependency.

## Env (`web/.env.local`)

| Var | Role |
|-----|------|
| `WORKSPACE_PASSPHRASE` | Required. Shared desk passphrase. |
| `AI_GATEWAY_API_KEY` | Required for chat. Vercel AI Gateway; AI SDK reads it from the environment. |
| `MCP_URL` | Optional. Default `https://goa-land-records-api.rahulmadwalkar5.workers.dev/mcp`. Local Worker: `http://localhost:8787/mcp`. |
| `MCP_API_KEY` | Worker `X-API-Key` when the Worker has `API_KEY` set. |
| `ROR_MODEL` | Optional. Default `anthropic/claude-sonnet-5`. |

Do not put Worker OCR secrets (`OCR_SERVER_URL`, `OCR_API_KEY`) on the website. Do not commit `.env*` or `web/data/`.

## Auth

Workspace passphrase + clerk name. Cookie `ror_session` (30 days). `GET /` is the login gate; `/desk` is client-gated via `GET /api/desk` (401 without a session). `GET /api/auth` is 405 — only `POST` (sign in) and `DELETE` (sign out).

## Persistence

**Worker** never stores fetched PDFs/PNGs. **This website does** — that is product storage so clerks can leave and come back.

- SQLite + files under `web/data/` (gitignored). Tables: projects (client folders), chats (`messages_json`), sessions, media metadata.
- Chat JSON stores compact file URLs: `/api/media/{id}`. Never persist data URLs or leftover `blob:` URLs.
- Before `convertToModelMessages`, `hydrateMessageFiles` rebuilds `data:` URLs in a copy. `new URL(part.url)` fails on relative `/api/media/…` paths.
- MCP fetch pages: tool `execute` saves PNG bytes via `Media.savePng`, then `toModelOutput` rehydrates file parts for the model. The UI reads the same `/api/media/{id}` URLs (`record-pages.tsx` filmstrip + lightbox).
- User uploads (paid copies): PromptInput converts blob URLs to data URLs on submit → `persistUserMessageFiles` → disk + compact URL. Allowed: PNG, JPEG, WebP, GIF, PDF. Cap: 8 files, 15 MiB (`src/lib/desk-files.ts`). Prefer attached official copies over MCP previews in clerk instructions.

## MCP

`createMCPClient` HTTP to `MCP_URL`, header `X-API-Key` when `MCP_API_KEY` is set. Tools come from the Worker; do not reimplement geography or fetch. Protocol MCP 2026-07-28.

| Tool | Use |
|------|-----|
| `list_property_sources` | Which portals are live |
| `get_property_geography` | District / taluka / village (names or codes) |
| `get_property_dropdown_values` | Survey / subdiv lists only |
| `fetch_goa_land_record` | Form I & XIV (~20–40s, captcha) |
| `fetch_goa_online_property_register` | Property Register; may include map image + `resource_link` |

Fetch `content`: instruction `text`, then one `image` per page (base64 PNG, no `data:` prefix), optional map image, optional GIS `resource_link` (session-bound — link only, not a durable URL). Do not parse page bytes out of the text block. `structuredContent.recordText` is the PDF text layer (Latin codes/names); images are source of truth for Devanagari and layout.

Render MCP images in the **main chat**, not only inside expanded tool-call output.

## Routes

Thin App Router wrappers call Effect handlers via `runRoute`:

- `POST /api/chat` — session, persist uploads, save compact history, hydrate, `streamText` + MCP tools, json-render stream. `maxDuration` 300.
- `GET /api/desk` — snapshot (clerk, projects, chats)
- `POST|DELETE /api/auth`
- `POST /api/projects`, `PATCH /api/projects/:id` (rename)
- `POST /api/chats`, `GET|PATCH /api/chats/:id` (move `{ projectId }`)
- `GET /api/media/:id` — session required

Pages: `/` login, `/desk` empty landing, `/desk/[chatId]` thread.

## UI

- Inset rounded stage on paper wash, film grain, laterite/palm atmosphere (`globals.css` oklch tokens). Login is the atmospheric full-bleed form (`login-gate.tsx`).
- Sculpted sidebar: client folders, relative time, hover rename / move. Mobile: blur drawer.
- Thread: document-width assistant, compact laterite user chips, floating glass composer (`ror-composer` + `composer-theme.css`; add `ror-composer-wait` while submitted/streaming).
- Record pages: horizontal filmstrip → `FilmLightbox` (Escape, arrows, no wrap).
- Empty states: `EmptyLanding` / `EmptyChat` editorial copy in `src/lib/desk-copy.ts`.
- json-render catalog: `RecordSummary`, `FactGrid`, `OccupantList`, `PlaceList`, `Callout`, `Stack` (`src/catalog/catalog.ts` + `registry.tsx`).
- Do not put a global `h1 { font-size: clamp(...) }` back — it blows up the chat header. Huge type is `.login-title` and explicit empty-landing classes.
- Composer uses AI Elements, not a hand-rolled file input.

## Structure

```
src/server/           # Effect: config, auth, sqlite, store, media, uploads, mcp, chat, handlers
src/app/api/          # thin route files only
src/app/desk/         # desk pages
src/components/desk/  # RoR UI (Stage, sidebar, chat-pane, composer, lightbox, …)
src/components/ai-elements/  # vendored PromptInput + Attachments — leave alone
src/components/ui/    # shadcn pulled by Elements — leave alone unless types break
src/catalog/          # json-render catalog + React registry
src/hooks/            # snapshot, chat messages, escape, paged index
src/lib/              # desk-files, desk-copy, record-pages, relative-time, utils
data/                 # gitignored SQLite + media
```

## Conventions

- React client: `useCallback` for handlers passed down, cancel effects on unmount, no derived state that should be computed during render.
- anti-slop: readable spacing, SAFETY comments on assertions, no `typeof`, no `unknown` params, no `filter().map()`, Effect `Match` instead of tag if/else.
- `PageProps<"/desk/[chatId]">` is unreliable here; use `{ params: Promise<{ chatId: string }> }`.
- `next.config.ts` sets `turbopack.root` to this `web/` directory so the parent lockfile is ignored.
- Media `Response` body must be `Uint8Array`, not `Buffer`.

## Git

- After each completed change, commit and push to `origin/main`. One commit per logical change; message says why.
- Do not commit `.env`, `.env.local`, keys, `.cursor/`, `output/`, or `web/data/`.
- Do not amend pushed commits, force-push, or skip hooks.
