#!/usr/bin/env bash
# Een kleine AUv3 (alleen v3, met een eigen view) om de AUv3-vensters van de host te
# testen. Zonder Xcode: clang en een ad-hoc handtekening. Installeert in ~/Applications
# en meldt hem bij het systeem. Werkt alleen in een gewone GUI-sessie op de Mac.
#
#   plugins/ci/auv3/build.sh            bouwen en installeren
#   FORMAT=au cargo run -p ohmydaw-plugins --example proefrit -- "AUv3 Test"
#   plugins/ci/auv3/build.sh remove     weer weg
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
APP="$HOME/Applications/OMDTest.app"
EX="$APP/Contents/PlugIns/OMDGain.appex"
if [ "${1:-}" = remove ]; then
  pluginkit -r "$EX" 2>/dev/null || true
  rm -rf "$APP"
  exit 0
fi
OUT="$(mktemp -d)"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$EX/Contents/MacOS"
clang -fobjc-arc -mmacosx-version-min=12.0 -fapplication-extension -e _NSExtensionMain \
  -framework Foundation -framework AppKit -framework AudioToolbox -framework CoreAudioKit -framework AVFoundation \
  -o "$EX/Contents/MacOS/OMDGain" "$HERE/OMDGain.m"
printf 'int main(void){return 0;}\n' > "$OUT/app.c"
clang -mmacosx-version-min=12.0 -o "$APP/Contents/MacOS/OMDTest" "$OUT/app.c"
head='<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>'
common='<key>CFBundleVersion</key><string>1</string><key>CFBundleShortVersionString</key><string>1.0</string><key>LSMinimumSystemVersion</key><string>12.0</string>'
echo "$head<key>CFBundleIdentifier</key><string>com.ohmydaw.test.auv3host</string><key>CFBundleExecutable</key><string>OMDTest</string><key>CFBundleName</key><string>OMDTest</string><key>CFBundlePackageType</key><string>APPL</string>$common</dict></plist>" > "$APP/Contents/Info.plist"
echo "$head<key>CFBundleIdentifier</key><string>com.ohmydaw.test.auv3host.gain</string><key>CFBundleExecutable</key><string>OMDGain</string><key>CFBundleName</key><string>OMDGain</string><key>CFBundlePackageType</key><string>XPC!</string>$common
<key>NSExtension</key><dict><key>NSExtensionPointIdentifier</key><string>com.apple.AudioUnit-UI</string><key>NSExtensionPrincipalClass</key><string>OMDViewController</string>
<key>NSExtensionAttributes</key><dict><key>AudioComponents</key><array><dict><key>type</key><string>aufx</string><key>subtype</key><string>omdg</string><key>manufacturer</key><string>OMDx</string>
<key>name</key><string>OhMyDAW: AUv3 Test Gain</string><key>description</key><string>AUv3 test</string><key>version</key><integer>65536</integer><key>sandboxSafe</key><true/>
<key>tags</key><array><string>Effects</string></array></dict></array></dict></dict></dict></plist>" > "$EX/Contents/Info.plist"
echo "$head<key>com.apple.security.app-sandbox</key><true/></dict></plist>" > "$OUT/ent.plist"
codesign -f -s - --entitlements "$OUT/ent.plist" "$EX"
codesign -f -s - --entitlements "$OUT/ent.plist" "$APP"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP"
pluginkit -a "$EX"
open "$APP"
sleep 3
auval -a 2>/dev/null | grep -i omdg || echo "nog niet in de lijst: even wachten of opnieuw inloggen"
