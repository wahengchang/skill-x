#!/bin/sh
set -eu
cd -P -- "$(dirname -- "$0")/.."

for dir in .agents .agents/skills; do
  if [ -L "$dir" ]; then
    echo "Refusing to install through symlink: $dir" >&2
    exit 1
  fi
  mkdir -p "$dir"
done

stage=$(mktemp -d .agents/.setup-dev-skills.XXXXXXXX)
trap 'rm -rf "$stage"' EXIT
for name in promptfoo gepa; do
  cp -R "dev/skills/$name" "$stage/$name"
  mv "$stage/$name/SKILL.md.in" "$stage/$name/SKILL.md"

  dest=".agents/skills/$name"
  if [ -L "$dest" ] || { [ -e "$dest" ] && ! diff -qr "$stage/$name" "$dest" >/dev/null; }; then
    echo "Existing copy differs or is a symlink. Back it up and move it aside first: $dest" >&2
    exit 1
  fi
done

for name in promptfoo gepa; do
  dest=".agents/skills/$name"
  if [ ! -e "$dest" ]; then
    mv "$stage/$name" "$dest"
  fi
  echo "Ready: $dest"
done

if [ "${BENCHMARK_X_CHECKOUT+x}" = x ]; then
  sh scripts/install-bench-review.sh
fi
