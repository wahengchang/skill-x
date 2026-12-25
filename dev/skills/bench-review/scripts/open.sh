#!/bin/sh
# 保留原路徑的離線格式與資格檢查。完整評閱由專案安裝的固定版提供。
set -eu
here=$(cd -P -- "$(dirname -- "$0")" && pwd)
project=$(cd -P -- "$here/../../../.." && pwd)
suite=${1:-}
mode=${2:-}

if ! root=$(git rev-parse --show-toplevel 2>/dev/null); then
  root=$(pwd -P)
  while [ "$root" != / ] && [ ! -d "$root/benchmarks" ]; do root=$(dirname -- "$root"); done
  if [ "$root" = / ]; then echo "找不到 benchmarks/，請在專案內執行。" >&2; exit 1; fi
  if [ -e "$root/.git" ]; then echo "注意：讀不到這個專案的 git 資料，可能是磁碟沒有接上或沒有權限。評分照常保存，但暫時不能重寫題目，也不能提交。" >&2
  else echo "注意：這裡不是 Git 專案。評分照常保存，但不能重寫題目。" >&2; fi
fi
case "$suite" in
  *[!a-z0-9-]*|""|-*) native= ;;
  *) native="$root/benchmarks/$suite/cases/dev.yaml" ;;
esac
if { [ "$mode" = --check ] || [ "$mode" = --ready ]; } && [ -f "$native" ]; then
  if [ "$#" -gt 3 ] || { [ "$#" -eq 3 ] && [ "$mode" != --ready ]; }; then
    echo "用法：open.sh [suite [--check|--ready [題號]]]" >&2
    exit 1
  fi
  usable() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||a===22&&b>=20?0:1)' 2>/dev/null; }
  node=
  for candidate in "$(command -v node || true)" "${NVM_DIR:-$HOME/.nvm}"/versions/node/v*/bin/node; do
    if [ -x "$candidate" ] && usable "$candidate"; then node=$candidate; fi
  done
  if [ -z "$node" ]; then
    echo "找不到 Node.js 22.20 以上的版本。" >&2
    exit 1
  fi
  shift 2
  exec "$node" "$project/benchmarks/score-x/lib/readiness.mjs" "$root" "$suite" "$mode" "$@"
fi

echo "請依 dev/README.md 安裝固定版 bench-review，再由 .agents/skills/bench-review/scripts/open.sh 開啟網頁或轉換題組。" >&2
exit 1
