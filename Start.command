#!/bin/bash
set -eu
cd "$(dirname "$0")"
export PATH="$PATH:$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin"
if ! command -v npm >/dev/null; then
  echo "Install Node.js 24 from https://nodejs.org and try again."
  exit 1
fi
if [ ! -x node_modules/.bin/vite ]; then
  npm ci --ignore-scripts
fi
npm run models
npm run build
exec node launch.js "$@"
