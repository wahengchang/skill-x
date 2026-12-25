#!/bin/sh
# 把 bench-review 安裝到使用者目錄，讓其他專案也能使用。
# 用法：install-bench-review.sh [--replace]
set -eu
cd -P -- "$(dirname -- "$0")/.."

if [ "${BENCHMARK_X_CHECKOUT+x}" = x ]; then
  exec node scripts/benchmark-x.mjs "$@"
fi

dest="$HOME/.agents/skills/bench-review"
link="$HOME/.claude/skills/bench-review"
case "${1:-}" in ''|--replace) ;; *) echo "用法：$0 [--replace]" >&2; exit 2 ;; esac

if [ -L "$dest" ]; then echo "已停止：$dest 是連結，請先確認它的來源。" >&2; exit 1; fi
if [ -L "$link" ]; then
  if [ "$(readlink "$link")" != "$dest" ]; then echo "已停止：$link 指向別處。" >&2; exit 1; fi
elif [ -e "$link" ]; then echo "已停止：$link 已有另一份同名 skill。" >&2; exit 1
fi

mkdir -p "$HOME/.agents/skills" "$HOME/.claude/skills"
stage=$(mktemp -d "$HOME/.agents/.bench-review.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
cp -R dev/skills/bench-review "$stage/new"
mv "$stage/new/SKILL.md.in" "$stage/new/SKILL.md"

if [ -e "$dest" ] && ! diff -qr "$stage/new" "$dest" >"$stage/diff"; then
  if [ "${1:-}" != --replace ]; then
    sed "s|$stage/new|新版|g" "$stage/diff" >&2
    echo "已停止：現有副本與新版不同。確認可以覆蓋後，加上 --replace 再執行。" >&2
    exit 1
  fi
  mv "$dest" "$stage/old"
fi
[ -e "$dest" ] || mv "$stage/new" "$dest"
[ -L "$link" ] || ln -s "$dest" "$link"
echo "已安裝：$dest"
