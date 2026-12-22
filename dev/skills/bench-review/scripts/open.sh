#!/bin/sh
# 用法：open.sh <suite> [--check]
set -eu
suite=${1:?請指定 suite，例如 say-x}
mode=${2:-}
here=$(cd -P -- "$(dirname -- "$0")" && pwd)
root=$(git rev-parse --show-toplevel)

usable() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a===24&&b>=15?0:1)' 2>/dev/null; }
node=
for candidate in "$(command -v node || true)" "${NVM_DIR:-$HOME/.nvm}"/versions/node/v24.*/bin/node; do
  if [ -x "$candidate" ] && usable "$candidate"; then node=$candidate; fi
done
if [ -z "$node" ]; then
  echo "找不到 Node.js 24.15 以上的 24.x。" >&2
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
  tries=0
  until alive; do
    tries=$((tries + 1))
    if [ "$tries" -gt 40 ]; then echo "服務沒有啟動：" >&2; cat "$log" >&2; exit 1; fi
    sleep 0.25
  done
fi

url="$base/#$token"
if command -v orca >/dev/null 2>&1 && orca tab create --url "$url" --worktree "path:$root" --focus >/dev/null 2>&1; then
  echo "已在 Orca 開啟 ${suite}（${base}）"
else
  echo "請在瀏覽器開啟：$url"
fi
