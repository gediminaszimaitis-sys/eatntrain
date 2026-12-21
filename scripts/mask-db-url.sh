#!/usr/bin/env bash
# Prints GitHub Actions "::add-mask::" lines for a database address and every secret-looking part inside it, so that none of
# them shows in a log (this repository is public: logs are public). Reads the address from the environment variable
# SUPABASE_DB_URL (never from arguments).
# postgresql://USER:PASSWORD@HOST:PORT/DB  ->  masks the whole address, the password (also as typed in the address, percent-encoded),
# the user, the project id (the part of the user after the first ".") and the host. A part shorter than 6 characters is not masked
# (a mask that short would hide ordinary words everywhere, e.g. the user "postgres" is 8 but is skipped below on purpose).
set -euo pipefail

url="${SUPABASE_DB_URL:-}"
if [ -z "$url" ]; then exit 0; fi

mask() {
  local v="${1:-}"
  # one line only: a value with a line break would split the command
  case "$v" in *$'\n'*|*$'\r'*) return 0 ;; esac
  if [ "${#v}" -ge 6 ] && [ "$v" != "postgres" ]; then echo "::add-mask::$v"; fi
}

echo "::add-mask::$url"
rest="${url#*://}"
authority="${rest%%/*}"                # user:password@host:port
if [[ "$authority" == *@* ]]; then
  userpass="${authority%@*}"           # the password may hold "@" only when percent-encoded, so the LAST "@" splits
  hostport="${authority##*@}"
else
  userpass=""
  hostport="$authority"
fi
user="${userpass%%:*}"
password=""
if [[ "$userpass" == *:* ]]; then password="${userpass#*:}"; fi
host="${hostport%%:*}"

if [ -n "$password" ]; then echo "::add-mask::$password"; fi
# the password as it is meant after decoding (%40 -> @ ...)
if [ -n "$password" ]; then mask "$(printf '%b' "${password//%/\\x}")"; fi
mask "$user"
if [[ "$user" == *.* ]]; then mask "${user#*.}"; fi    # postgres.<project id> -> <project id>
mask "$host"
