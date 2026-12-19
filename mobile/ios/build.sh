#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
test -s ../../web/dist/mobile.html || { echo 'Run npm --prefix web run build first.'; exit 1; }
dir=Assets.xcassets/AppIcon.appiconset
mkdir -p "$dir"
echo '{"info":{"author":"xcode","version":1}}' > Assets.xcassets/Contents.json
echo '{"images":[{"filename":"Forge.png","idiom":"universal","platform":"ios","size":"1024x1024"}],"info":{"author":"xcode","version":1}}' > "$dir/Contents.json"
sips -z 1024 1024 ../../web/public/icon-512.png --out "$dir/Forge.png"
xcodegen generate
xcodebuild -project Forge.xcodeproj -scheme Forge -sdk iphonesimulator -derivedDataPath "$PWD/build" CODE_SIGNING_ALLOWED=NO build
