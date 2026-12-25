#!/bin/sh
# 由指定的固定版 checkout 安裝本專案的 bench-review。
set -eu
cd -P -- "$(dirname -- "$0")/.."

if ! command -v node >/dev/null 2>&1; then
  echo "請先將 Node.js 22.20 以上加入 PATH。安裝步驟見 dev/README.md。" >&2
  exit 1
fi
exec node scripts/benchmark-x.mjs "$@"
