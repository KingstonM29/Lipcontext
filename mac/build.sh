#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
app=.build/Lipcontext.app
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" .build/cache
binary="$app/Contents/MacOS/Lipcontext"
# Avoid changing the Accessibility identity when nothing has changed.
stamp=$(shasum -a 256 mac/*.swift mac/Info.plist mac/build.sh | shasum -a 256)
if [ ! -x "$binary" ] || [ "$stamp" != "$(cat .build/native.sha 2>/dev/null || true)" ]; then
  swiftc -module-cache-path .build/cache -target "$(uname -m)-apple-macos14" mac/*.swift -o "$binary"
  cp mac/Info.plist "$app/Contents/Info.plist"
  echo "$stamp" > .build/native.sha
fi
mkdir -p "$app/Contents/Resources/web"
cp mac/AppIcon.icns "$app/Contents/Resources/AppIcon.icns"
rsync -a --delete dist/ "$app/Contents/Resources/web/"
codesign --force --sign - "$app"
codesign --verify "$app"
