#!/bin/sh
# 用法：open.sh <suite> [--check|--ready [題號]]
set -eu
suite=${1:-}
mode=${2:-}
if [ "$#" -gt 3 ] || { [ "$#" -eq 3 ] && [ "$mode" != --ready ]; }; then
  echo "用法：open.sh <suite> [--check|--ready [題號]]" >&2
  exit 1
fi
here=$(cd -P -- "$(dirname -- "$0")" && pwd)
root=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "請在 Git 專案內執行。" >&2; exit 1; }
usable() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||a===22&&b>=20?0:1)' 2>/dev/null; }
node=
for candidate in "$(command -v node || true)" "${NVM_DIR:-$HOME/.nvm}"/versions/node/v*/bin/node; do
  if [ -x "$candidate" ] && usable "$candidate"; then node=$candidate; fi
done
if [ -z "$node" ]; then
  echo "找不到 Node.js 22.20 以上的版本。" >&2
  exit 1
fi

if [ -z "$suite" ]; then
  found=$("$node" "$here/import.mjs" "$root")
  echo "請指定題組。現有題組：${found:-無}" >&2
  exit 1
fi
# 其他格式的題組會先轉換，之後開啟的是 <題組>-review。
suite=$("$node" "$here/import.mjs" "$root" "$suite" "$mode") || { echo "現有題組：$("$node" "$here/import.mjs" "$root")" >&2; exit 1; }

if [ "$mode" = --check ] || [ "$mode" = --ready ]; then
  shift 2
  exec "$node" "$here/server.mjs" "$root" "$suite" "$mode" "$@"
fi

# 狀態檔放在 git 目錄內，不會被提交，每個 worktree 各一份。
state=$(git rev-parse --path-format=absolute --git-path "bench-review-$suite.state")
log="$state.log"
alive() {
  [ -f "$state" ] || return 1
  base=$(sed -n 1p "$state"); token=$(sed -n 2p "$state")
  ping=$(curl -fsS -m 3 -X POST -H "Origin: $base" -H "X-Token: $token" "$base/api/ping" 2>/dev/null) || return 1
  version=$("$node" "$here/server.mjs" "$root" "$suite" --version) || exit 1
  case "$ping" in
    *"\"version\":\"$version\""*) return 0 ;;
    *) curl -fsS -m 3 -o /dev/null -X POST -H "Origin: $base" -H "X-Token: $token" "$base/api/stop" || exit 1
       tries=0
       while [ -f "$state" ]; do
         tries=$((tries + 1))
         if [ "$tries" -gt 40 ]; then echo "舊服務尚未停止" >&2; exit 1; fi
         sleep 0.1
       done
       return 1 ;;
  esac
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
