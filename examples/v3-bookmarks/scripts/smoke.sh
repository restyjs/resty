#!/usr/bin/env bash
# Exercises a running deployment: ./scripts/smoke.sh http://localhost:3000
set -euo pipefail
BASE="${1:-http://localhost:3000}"
EMAIL="smoke-$(date +%s)@example.com"
PASSWORD="correct horse battery"
json() { curl -fsS -H 'content-type: application/json' "$@"; }

curl -fsS "$BASE/ready" | grep -q ready
json -X POST "$BASE/auth/register" -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" >/dev/null
TOKEN=$(json -X POST "$BASE/auth/login" -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" | sed -E 's/.*"token":"([^"]+)".*/\1/')
json -X POST "$BASE/bookmarks" -H "authorization: Bearer $TOKEN" -d '{"url":"https://resty.dev","title":"Resty","tags":["ts"]}' >/dev/null
curl -fsS "$BASE/bookmarks?tag=ts" -H "authorization: Bearer $TOKEN" | grep -q '"title":"Resty"'
test "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/bookmarks")" = 401
echo "smoke test passed against $BASE"
