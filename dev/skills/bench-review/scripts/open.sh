#!/bin/sh
# 用法：open.sh [suite [--check|--ready [題號]]]，不指定題組就開啟列表頁
#       open.sh --pairs <批次目錄> [--check]，兩份答案盲選
set -eu
pairs=
if [ "${1:-}" = --pairs ]; then
  if [ "$#" -lt 2 ] || [ "$#" -gt 3 ] || { [ "$#" -eq 3 ] && [ "$3" != --check ]; }; then
    echo "用法：open.sh --pairs <批次目錄> [--check]" >&2
    exit 1
  fi
  if [ ! -f "$2/batch.json" ]; then echo "找不到 $2/batch.json" >&2; exit 1; fi
  pairs=$(cd -P -- "$2" && pwd)
  mode=${3:-}
  suite=
else
  suite=${1:-}
  mode=${2:-}
fi
if [ -z "$pairs" ] && { [ "$#" -gt 3 ] || { [ "$#" -eq 3 ] && [ "$mode" != --ready ]; }; }; then
  echo "用法：open.sh [suite [--check|--ready [題號]]]" >&2
  exit 1
fi
here=$(cd -P -- "$(dirname -- "$0")" && pwd)
# git 只用來放重寫前的備份。讀不到時仍可評分，專案位置改由往上找 benchmarks/ 決定。
if root=$(git rev-parse --show-toplevel 2>/dev/null); then
  backups=$(git rev-parse --path-format=absolute --git-path bench-review)
elif [ -n "$pairs" ]; then
  root=$pairs
else
  backups=
  root=$(pwd -P)
  while [ "$root" != / ] && [ ! -d "$root/benchmarks" ]; do root=$(dirname -- "$root"); done
  if [ "$root" = / ]; then echo "找不到 benchmarks/，請在專案內執行。" >&2; exit 1; fi
  if [ -e "$root/.git" ]; then echo "注意：讀不到這個專案的 git 資料，可能是磁碟沒有接上或沒有權限。評分照常保存，但暫時不能重寫題目，也不能提交。" >&2
  else echo "注意：這裡不是 Git 專案。評分照常保存，但不能重寫題目。" >&2; fi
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

if [ -n "$pairs" ]; then
  if [ "$mode" = --check ]; then exec "$node" "$here/pairs.mjs" "$pairs" --check; fi
  version=$("$node" "$here/pairs.mjs" "$pairs" --version) || exit 1
  if git -C "$pairs" rev-parse --git-dir >/dev/null 2>&1 && ! git -C "$pairs" check-ignore -q "$pairs/votes/x"; then
    echo "注意：Git 沒有忽略 $pairs/votes/，提交時請不要加入這些票。" >&2
  fi
else
# 其他格式的題組會先轉換，之後開啟的是 <題組>-review。
[ -z "$suite" ] || suite=$("$node" "$here/import.mjs" "$root" "$suite" "$mode") || { echo "現有題組：$("$node" "$here/import.mjs" "$root")" >&2; exit 1; }

if [ "$mode" = --check ] || [ "$mode" = --ready ]; then
  shift 2
  exec "$node" "$here/server.mjs" "$root" "$suite" "$mode" "$@"
fi

version=$("$node" "$here/server.mjs" "$root" "$suite" --version "$backups") || exit 1
fi
# 每個專案（worktree）一個服務，盲選則每個批次一個。狀態檔含本次密碼，放在只有自己能讀的目錄，不依賴 git。
states="$HOME/.cache/bench-review"
mkdir -p "$states" && chmod 700 "$states"
place=${pairs:-$root}
state="$states/${pairs:+pairs-}$(basename -- "$place")-$(printf %s "$place" | cksum | cut -d ' ' -f 1).state"
log="$state.log"
alive() {
  [ -f "$state" ] || return 1
  base=$(sed -n 1p "$state"); token=$(sed -n 2p "$state")
  ping=$(curl -fsS -m 3 -X POST -H "Origin: $base" -H "X-Token: $token" "$base/api/ping" 2>/dev/null) || return 1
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
  if [ -n "$pairs" ]; then set -- "$here/pairs.mjs" "$pairs" --serve "$state"
  else set -- "$here/server.mjs" "$root" "" --serve "$backups" "$state"; fi
  nohup "$node" "$@" >"$log" 2>&1 </dev/null &
  pid=$!
  tries=0
  until alive; do
    tries=$((tries + 1))
    if [ "$tries" -gt 40 ] || ! kill -0 "$pid" 2>/dev/null; then echo "服務沒有啟動：" >&2; cat "$log" >&2; exit 1; fi
    sleep 0.25
  done
fi

url="$base/#$token${suite:+/$suite}"
if command -v orca >/dev/null 2>&1 && orca tab create --url "$url" --worktree "path:$root" --focus >/dev/null 2>&1; then
  name=${pairs:+盲選}
  name=${name:-${suite:-列表}}
  echo "已在 Orca 開啟 ${name}（${base}）"
else
  echo "請在瀏覽器開啟：$url"
fi
