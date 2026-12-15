#!/bin/sh

listening=$(lsof -nP -iTCP -sTCP:LISTEN -Fpcn 2>/dev/null)

if [ -z "$listening" ]; then
  echo "No TCP server is listening."
  exit 0
fi

printf '%s\n' "$listening" | awk '
  /^p/ { pid = substr($0, 2) }
  /^c/ { name = substr($0, 2) }
  /^n/ {
    address = substr($0, 2)
    port = address
    sub(/.*:/, "", port)
    print port, pid, name
  }
' | sort -n -u -k1,1 -k2,2 | while read -r port pid name; do
  directory=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')
  printf '%-6s %-7s %-16s %s\n' "$port" "$pid" "$name" "${directory:--}"
done
