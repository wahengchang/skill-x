#!/bin/sh
set -eu
umask 077

origin=https://github.com/wahengchang/skill-x.git
state="$HOME/Library/Application Support/skill-x"
checkout="$state/source"
script_dir=$(cd -P -- "$(dirname -- "$0")" && pwd)
export GIT_TERMINAL_PROMPT=0 DISABLE_TELEMETRY=1

node_ready() {
  command -v npx >/dev/null &&
    node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || major === 22 && minor >= 20 ? 0 : 1)' 2>/dev/null
}

if ! node_ready; then
  for node_bin in "$HOME"/.nvm/versions/node/*/bin /opt/homebrew/bin /usr/local/bin; do
    test -x "$node_bin/node" && test -x "$node_bin/npx" || continue
    export PATH="$node_bin:$PATH"
    if node_ready; then break; fi
  done
  node_ready || { printf 'Node.js 22.20 or newer and npx are required.\n' >&2; exit 1; }
fi

case "${1:-}" in
  --head)
    ref=$(git ls-remote --exit-code "$origin" refs/heads/main)
    printf '%s\n' "$ref" | cut -f 1
    exit
    ;;
  --check|--run) exec node "$script_dir/sync.mjs" "$@" ;;
  --apply) shift ;;
  *) printf 'Usage: sync-host.sh --head | --check | --run [--adopt] | --apply <commit> [--adopt]\n' >&2; exit 2 ;;
esac

case "$#:${2:-}" in 1:|2:--adopt) ;; *) exit 2 ;; esac
case "$1" in *[!a-f0-9]*) exit 2 ;; esac
test "${#1}" = 40
revision=$1
shift

mkdir -p "$state"
guard="$state/checkout.lock"
mkdir "$guard" 2>/dev/null || { printf 'Another checkout update holds %s\n' "$guard" >&2; exit 1; }
trap 'rmdir "$guard"' EXIT
trap 'exit 1' HUP INT TERM

if ! test -d "$checkout/.git"; then
  git -c core.hooksPath=/dev/null clone -- "$origin" "$checkout"
else
  test "$(git -C "$checkout" config --get remote.origin.url)" = "$origin"
  test -z "$(git -C "$checkout" status --porcelain --untracked-files=all)"
fi

git -C "$checkout" -c core.hooksPath=/dev/null fetch --quiet origin '+refs/heads/main:refs/remotes/origin/main'
git -C "$checkout" merge-base --is-ancestor "$revision" refs/remotes/origin/main
git -C "$checkout" -c core.hooksPath=/dev/null checkout --quiet --detach "$revision"
"$script_dir/install.sh" --deploy "$checkout" "$revision" "$@"
