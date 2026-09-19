#!/usr/bin/env bash
set -euo pipefail

BASE="${WORKER_URL:-https://goa-land-records-api.rahulmadwalkar5.workers.dev}"

echo "== health =="
curl -fsS "$BASE/health"
echo

echo "== districts (REST) =="
curl -fsS -X POST "$BASE/api/v1/goa-f114/options" \
  -H "Content-Type: application/json" \
  -d '{"field":"district"}'
echo

echo "== MCP tools/list =="
curl -fsS -X POST "$BASE/mcp" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' \
  | head -c 400
echo "..."

echo "OK"
