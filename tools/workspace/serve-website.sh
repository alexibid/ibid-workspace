#!/bin/sh

first_port=4200
last_port=4299
configuration=${IBID_SERVE_CONFIGURATION:-development}

is_port_in_use() {
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

find_free_port() {
  port=$first_port
  while [ "$port" -le "$last_port" ]; do
    if ! is_port_in_use "$port"; then
      echo "$port"
      return 0
    fi
    port=$((port + 1))
  done
  return 1
}

find_explicit_port() {
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --port=*) echo "${1#--port=}"; return 0 ;;
      --port) echo "$2"; return 0 ;;
    esac
    shift
  done
  return 1
}

if port=$(find_explicit_port "$@"); then
  port_argument=""
else
  port=$(find_free_port) || {
    echo "No free port between $first_port and $last_port." >&2
    exit 1
  }
  port_argument="--port=$port"
fi

printf '\n'
printf 'ibid-website → http://localhost:%s\n' "$port"
printf '\n'
printf '\033]0;ibid-website :%s\007' "$port"

exec npx nx run "ibid-website:serve-dev-server:$configuration" $port_argument "$@"
