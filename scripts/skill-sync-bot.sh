#!/bin/sh
set -eu
umask 077

label=com.skill-x.skill-sync-bot
origin=https://github.com/wahengchang/skill-x.git
state="$HOME/Library/Application Support/skill-sync-bot"
checkout="$state/checkout"
logs="$HOME/Library/Logs/skill-sync-bot"
plist="$HOME/Library/LaunchAgents/$label.plist"
domain="gui/$(id -u)"
script_dir=$(cd -P -- "$(dirname -- "$0")" && pwd)

sync_skills() {
  mkdir -p "$state"
  lock="$state/sync.lock"
  if ! mkdir "$lock" 2>/dev/null; then
    printf 'Another sync holds %s. If interrupted, check that it has stopped before removing the empty directory.\n' "$lock" >&2
    return 1
  fi
  trap 'rmdir "$lock"' EXIT
  trap 'exit 1' HUP INT TERM
  export GIT_TERMINAL_PROMPT=0
  export DISABLE_TELEMETRY=1
  printf '%s Checking GitHub main\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  if [ ! -d "$checkout/.git" ]; then
    git -c core.hooksPath=/dev/null clone --no-checkout -- "$origin" "$checkout"
    git -C "$checkout" -c core.hooksPath=/dev/null checkout --detach refs/remotes/origin/main
  fi
  test "$(git -C "$checkout" config --get remote.origin.url)" = "$origin"
  if [ -n "$(git -C "$checkout" status --porcelain)" ]; then
    printf 'Deployment checkout contains local edits: %s\n' "$checkout" >&2
    return 1
  fi
  git -C "$checkout" fetch --quiet origin refs/heads/main:refs/remotes/origin/main
  revision=$(git -C "$checkout" rev-parse --verify 'refs/remotes/origin/main^{commit}')
  if [ -f "$state/deployed" ] && [ "$(cat "$state/deployed")" = "$revision" ]; then
    printf 'Already deployed %s\n' "$revision"
    return
  fi
  if [ -f "$state/deployed" ] && ! git -C "$checkout" merge-base --is-ancestor "$(cat "$state/deployed")" "$revision"; then
    printf 'GitHub main no longer descends from the last deployed commit. Inspect the history before re-enrolling.\n' >&2
    return 1
  fi
  git -C "$checkout" -c core.hooksPath=/dev/null checkout --quiet --detach "$revision"
  "$script_dir/install.sh" --deploy "$checkout/skills" "$@"
  printf '%s\n' "$revision" > "$state/deployed.new"
  mv -f "$state/deployed.new" "$state/deployed"
  printf 'Deployed %s\n' "$revision"
}

case "${1:-}" in
  --prepare)
    shift
    case "$#:${1:-}" in 0:|1:--adopt-legacy) ;; *) exit 2 ;; esac
    node -e 'const [a,b] = process.versions.node.split(".").map(Number); if (a < 22 || (a === 22 && b < 20)) { console.error("Node.js 22.20 or newer is required."); process.exit(1) }'
    command -v npx >/dev/null
    mkdir -p "$state/bin" "$logs"
    cp "$script_dir/skill-sync-bot.sh" "$script_dir/install.sh" "$state/bin/"
    "$state/bin/skill-sync-bot.sh" --sync "$@"
    ;;
  --enable)
    test "$#" -eq 1
    test -s "$state/deployed"
    test -x "$state/bin/skill-sync-bot.sh"
    mkdir -p "$(dirname "$plist")" "$logs"
    node - "$label" "$state/bin/skill-sync-bot.sh" "$(dirname "$(command -v node)")" "$logs" <<'JS' |
const [Label, script, nodeBin, logs] = process.argv.slice(2)
const overrides = ['XDG_STATE_HOME', 'XDG_CONFIG_HOME', 'CODEX_HOME']
console.log(JSON.stringify({
  Label,
  ProgramArguments: [script, '--sync'],
  EnvironmentVariables: {
    ...Object.fromEntries(overrides.filter((key) => process.env[key]).map((key) => [key, process.env[key]])),
    PATH: `${nodeBin}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
  },
  RunAtLoad: true,
  StartInterval: 600,
  StandardOutPath: `${logs}/run.log`,
  StandardErrorPath: `${logs}/errors.log`,
}))
JS
      /usr/bin/plutil -convert xml1 -o "$plist.new" -
    /usr/bin/plutil -lint "$plist.new"
    mv -f "$plist.new" "$plist"
    if ! launchctl print "$domain/$label" >/dev/null 2>&1; then
      launchctl bootstrap "$domain" "$plist"
    fi
    launchctl print "$domain/$label" >/dev/null
    printf 'Enabled %s\n' "$label"
    ;;
  --sync)
    shift
    case "$#:${1:-}" in 0:|1:--adopt-legacy) sync_skills "$@" ;; *) exit 2 ;; esac
    ;;
  *)
    printf 'Usage: %s --prepare [--adopt-legacy] | --enable | --sync\n' "$0" >&2
    exit 2
    ;;
esac
