# Property Records Gateway

Serverless LLM + MCP API for government property / land record portals.

```
LLM / MCP client
    ↓
Cloudflare Worker
  ├── /mcp          → MCP v2 stateless (Streamable HTTP)
  ├── /api/tools    → OpenAI function-calling
  └── /api/v1/...   → REST fetch
    ↓
Your OCR server (ddddocr captcha + PDF → PNG)
    ↓
Government websites
```

## Folder layout

```
goa-land-records-api/
├── cloudflare-worker/   # API + serverless MCP at /mcp
└── ocr-server/          # your server: captcha OCR + PDF rasterize
```

---

## Serverless MCP (recommended)

MCP runs **inside the Worker** at `/mcp` using Cloudflare MCP v2 (`createMcpHandler`).

No separate Node MCP process. No Durable Objects. Stateless per request.

### Connect from Cursor

```json
{
  "mcpServers": {
    "property-records": {
      "url": "https://YOUR-WORKER.workers.dev/mcp",
      "headers": {
        "X-API-Key": "your-worker-api-key"
      }
    }
  }
}
```

Or via local proxy if your client needs it:

```json
{
  "mcpServers": {
    "property-records": {
      "command": "npx",
      "args": [
        "mcp-remote",
        "https://YOUR-WORKER.workers.dev/mcp",
        "--header",
        "X-API-Key:your-worker-api-key"
      ]
    }
  }
}
```

### MCP tools

| Tool | Purpose |
|------|---------|
| `list_property_sources` | Lists available govt portals |
| `get_property_dropdown_values` | **Dropdown values** (codes + labels) — district/taluka/village/survey/subdiv |
| `fetch_goa_land_record` | Fetches Goa Form I/XIV as page images, plus the PDF's exact text layer |
| `fetch_goa_online_property_register` | REV31 search → PNG preview + plot-map image + map PDF link |

Use `get_property_dropdown_values` step-by-step so the LLM never guesses codes:

```json
{ "source": "goa-f114", "field": "district" }
→ { "source": "goa-f114", "field": "taluka", "parent": { "district": "01" } }
→ … village, survey, subdiv …
→ fetch_goa_land_record with the chosen codes
```

Goa Online (REV31) is the same pattern but starts at `taluka` (values like `1:1` for Bardez, not DSLR 8-digit codes). Fetch returns MCP images plus a `resource_link` to the GIS map PDF. HTML text is only included when no image is available.

New fetch tools auto-register when a source is enabled in `sources/registry.ts`.

### Test with MCP Inspector

```bash
cd cloudflare-worker
npm run dev
npx @modelcontextprotocol/inspector@latest
# Connect to http://localhost:8787/mcp
```

---

## REST API (for any LLM)

### List tools

```bash
curl https://YOUR-WORKER.workers.dev/api/tools \
  -H "X-API-Key: your-key"
```

### Call a tool

```bash
curl -X POST https://YOUR-WORKER.workers.dev/api/tools/call \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your-key" \
  -d '{
    "name": "fetch_goa_land_record",
    "arguments": {
      "district": "01",
      "taluka": "30010002",
      "village": "40113000",
      "survey": "1",
      "subdiv": "1"
    }
  }'
```

Returns JSON with MCP image content (PNG), `metadata`, and `llmContext`.

### Dropdown values (no OCR needed)

```bash
# Step 1 — list districts (Form I & XIV)
curl -X POST https://YOUR-WORKER.workers.dev/api/v1/goa-f114/options \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your-key" \
  -d '{ "field": "district" }'

# Step 2 — talukas in North Goa
curl -X POST https://YOUR-WORKER.workers.dev/api/v1/goa-f114/options \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your-key" \
  -d '{ "field": "taluka", "parent": { "district": "01" } }'
```

Response shape (token-efficient):

```json
{
  "source": "goa-f114",
  "field": "taluka",
  "next": "village",
  "parent": { "district": "01" },
  "values": [{ "v": "30010002", "l": "BARDEZ" }],
  "hint": "Pick one value, then request dropdown values for \"village\" with parent updated."
}
```

Or via tool call:

```bash
curl -X POST https://YOUR-WORKER.workers.dev/api/tools/call \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your-key" \
  -d '{
    "name": "get_property_dropdown_values",
    "arguments": { "source": "goa-online-property-register", "field": "taluka" }
  }'
```

---

## OCR server (your machine)

```bash
cd ocr-server
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn main:app --host 0.0.0.0 --port 8080
```

| Endpoint | Purpose |
|----------|---------|
| `POST /ocr` | Captcha image → text (shared by all sources) |
| `POST /render-pdf` | PDF bytes → one base64 PNG per page |
| `POST /extract-pdf-text` | PDF bytes → exact text layer (names, khata, survey, areas) |

All three take raw bytes and run off the event loop, so concurrent callers overlap instead of queuing.

---

## Deploy Worker

```bash
cd cloudflare-worker
npm install
wrangler login
wrangler secret put OCR_SERVER_URL
wrangler secret put OCR_API_KEY
wrangler secret put API_KEY
npm run deploy
```

MCP is live at: `https://YOUR-WORKER.workers.dev/mcp`

### Warm the dropdown cache

A nightly cron crawls both portals so no user ever waits on a cold cache. After
the first deploy, prime it immediately:

```bash
curl -X POST https://YOUR-WORKER.workers.dev/admin/warm-geography \
  -H "X-API-Key: your-key"
```

---

## Adding a new government website

1. Add `cloudflare-worker/src/sources/your-source.ts`
2. Register in `sources/registry.ts`
3. Redeploy Worker

The new source appears automatically in:
- `/mcp` tools
- `/api/tools`
- `/api/v1/{id}/fetch`

All sources share the same OCR server for word/number captchas.

---

## Architecture

```
User asks about property
    ↓
LLM calls MCP tool (serverless on Worker)
    ↓
Worker POSTs to govt site + OCR on your server
    ↓
PNG image + llmContext returned
    ↓
LLM analyzes ownership, survey, risks
```
