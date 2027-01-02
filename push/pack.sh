#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/push"
npm install --omit=dev
rm -rf .pack function.zip
mkdir -p .pack/data
cp index.js notify.js validate.js storage.js package.json .pack/
cp "$ROOT/parser.js" .pack/parser.js
cp "$ROOT/data/klimovo-places.json" .pack/data/klimovo-places.json
cp -R node_modules .pack/node_modules
(cd .pack && zip -qr ../function.zip .)
rm -rf .pack
echo "Готово: $ROOT/push/function.zip"
