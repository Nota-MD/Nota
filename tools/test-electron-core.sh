#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

npm run build:core
npx vite build --config e2e/electron-core/vite.config.ts
cd e2e/electron-core
if [ ! -x node_modules/.bin/electron ]; then
  npm install --no-audit --no-fund
fi
npm test
npm run package:linux-x64
npm run test:packaged
