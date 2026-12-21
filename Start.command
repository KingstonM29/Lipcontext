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
if [ "${1:-}" = "--flare" ]; then bash tools/setup-flare.sh; fi
npm run models
npm run build
if [ "$(uname -s)" = Darwin ] && [ "${1:-}" != "--browser" ]; then
  bash mac/build.sh
  if [ "${1:-}" = "--check" ]; then
    exec .build/Lipcontext.app/Contents/MacOS/Lipcontext --check
  fi
  # Install it so it opens from Applications, Spotlight or the Dock.
  rsync -a --delete .build/Lipcontext.app /Applications/
  exec open /Applications/Lipcontext.app
fi
exec node launch.js "$@"
