#!/usr/bin/env bash
# Prints GitHub Actions "::add-mask::" lines for a database address and the password inside it, so that neither
# shows in the log. Reads the address from the environment variable SUPABASE_DB_URL (never from arguments).
# postgresql://USER:PASSWORD@HOST:PORT/DB -> masks the whole address and the password itself.
set -euo pipefail

url="${SUPABASE_DB_URL:-}"
if [ -n "$url" ]; then
  echo "::add-mask::$url"
  rest="${url#*://}"
  userpass="${rest%@*}"
  password="${userpass#*:}"
  if [ -n "$password" ]; then echo "::add-mask::$password"; fi
fi
