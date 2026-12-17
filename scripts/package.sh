#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
version=$(node -p 'require("./manifest.json").version')
target="dist/ctrl-tab-switcher-${version}.zip"
mkdir -p dist

# Build a fresh archive so removed files cannot linger from an earlier build.
scratch=$(mktemp -d 'dist/package.XXXXXX')
trap 'rm -rf "$scratch"' EXIT
zip -q -X "$scratch/extension.zip" manifest.json background.js content.js setup.html setup.js icons/*.png
unzip -tq "$scratch/extension.zip"
mv "$scratch/extension.zip" "$target"
echo "$target"
