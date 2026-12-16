#!/usr/bin/env bash
# One-time init of the local Garage: layout, dev key, buckets. Idempotent.
set -euo pipefail
g() { docker compose exec -T garage /garage "$@"; }
node=$(g status | awk '/^[0-9a-f]{16}/ {print $1; exit}')
g layout show | grep -q "$node" || { g layout assign -z dc1 -c 1G "$node"; g layout apply --version 1; }
g key info khoster-dev >/dev/null 2>&1 || \
  g key import --yes -n khoster-dev GK000000000000000000000000 \
    0000000000000000000000000000000000000000000000000000000000000000
for b in khoster-uploads; do
  g bucket info "$b" >/dev/null 2>&1 || g bucket create "$b"
  g bucket allow --read --write "$b" --key khoster-dev
done
