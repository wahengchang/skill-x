#!/bin/sh
# 用法：open.sh <suite> [--check]
set -eu
suite=${1:-}
mode=${2:-}
here=$(cd -P -- "$(dirname -- "$0")" && pwd)
root=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "請在 Git 專案內執行。" >&2; exit 1; }
if [ -z "$suite" ] || [ ! -f "$root/benchmarks/$suite/cases/dev.yaml" ]; then
  if [ -n "$suite" ]; then echo "找不到題組：benchmarks/$suite/cases/dev.yaml" >&2; else echo "請指定題組。" >&2; fi
  found=
  for file in "$root"/benchmarks/*/cases/dev.yaml; do
    [ -f "$file" ] || continue
    file=${file%/cases/dev.yaml}; found="$found ${file##*/}"
  done
  echo "現有題組：${found:- 無}" >&2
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

if [ "$mode" = --check ]; then
  exec "$node" "$here/server.mjs" "$root" "$suite" --check
fi

# 狀態檔放在 git 目錄內，不會被提交，每個 worktree 各一份。
state=$(git rev-parse --path-format=absolute --git-path "bench-review-$suite.state")
log="$state.log"
alive() {
  [ -f "$state" ] || return 1
  base=$(sed -n 1p "$state"); token=$(sed -n 2p "$state")
  curl -fsS -m 3 -o /dev/null -X POST -H "Origin: $base" -H "X-Token: $token" "$base/api/ping" 2>/dev/null
}
if ! alive; then
  nohup "$node" "$here/server.mjs" "$root" "$suite" --serve "$state" >"$log" 2>&1 </dev/null &
  pid=$!
  tries=0
  until alive; do
    tries=$((tries + 1))
    if [ "$tries" -gt 40 ] || ! kill -0 "$pid" 2>/dev/null; then echo "服務沒有啟動：" >&2; cat "$log" >&2; exit 1; fi
    sleep 0.25
  done
fi

url="$base/#$token"
if command -v orca >/dev/null 2>&1 && orca tab create --url "$url" --worktree "path:$root" --focus >/dev/null 2>&1; then
  echo "已在 Orca 開啟 ${suite}（${base}）"
else
  echo "請在瀏覽器開啟：$url"
fi
