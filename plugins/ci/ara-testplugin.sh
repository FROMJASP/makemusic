#!/bin/sh
# ARATestPlugIn uit de Celemony ARA SDK (Apache 2.0) bouwen als CLAP en VST3, voor de ARA-proef (docs/ara.md).
# Zonder Xcode: de CMake-controle op Xcode gaat uit, de SDK van de command line tools wordt de sysroot, en de
# VST3-SDK krijgt een Xcode-versie opgegeven. Niets wordt in ~/Library geïnstalleerd (ARA_SETUP_DEBUGGING=OFF).
# Uitkomst: $DIR/ARA_SDK/build/bin/Release/ARATestPlugIn.clap en .vst3
# sh plugins/ci/ara-testplugin.sh [map]   (standaard target/ara)
set -e
DIR=${1:-target/ara}
mkdir -p "$DIR" && cd "$DIR"
[ -d ARA_SDK ] || git clone -q --depth 1 --recurse-submodules --shallow-submodules https://github.com/Celemony/ARA_SDK.git
cd ARA_SDK
[ -d clap ] || cmake -DCLAP_SDK_DIR="$PWD/clap" -P install_CLAP.cmake
[ -d vst3sdk ] || cmake -DVST3_SDK_DIR="$PWD/vst3sdk" -P install_vst3sdk.cmake
AU=""
if [ "$(uname)" = Darwin ]; then
  [ -d AudioUnitSDK ] || cmake -DAUDIO_UNIT_SDK_DIR="$PWD/AudioUnitSDK" -P install_AudioUnitSDK.cmake
  AU="-DARA_AUDIO_UNIT_SDK_DIR=$PWD/AudioUnitSDK"
fi
sed -i.bak 's/limited to Xcode, add .-G Xcode.\./limited to Xcode (ignored)./; s/message(FATAL_ERROR "CMake support for Apple platforms is currently limited to Xcode/message(STATUS "CMake support for Apple platforms is currently limited to Xcode/' ARA_Examples/CMakeLists.txt
EXTRA=""
if [ "$(uname)" = Darwin ]; then
  SDK=$(ls -d /Library/Developer/CommandLineTools/SDKs/MacOSX1*.*.sdk 2>/dev/null | tail -1)
  [ -n "$SDK" ] && EXTRA="-DCMAKE_OSX_SYSROOT=$SDK -DXCODE_VERSION=15" && export SDKROOT="$SDK" XCODE_VERSION=15
  EXTRA="$EXTRA -DCMAKE_OSX_ARCHITECTURES=$(uname -m)"
fi
cmake -S ARA_Examples -B build -DARA_CLAP_SDK_DIR="$PWD/clap" -DARA_VST3_SDK_DIR="$PWD/vst3sdk" -DARA_SETUP_DEBUGGING=OFF -DCMAKE_BUILD_TYPE=Release $AU $EXTRA >/dev/null
cmake --build build --target ARATestPlugInCLAP ARATestPlugInVST3 -j 6 >/dev/null
[ -n "$AU" ] && cmake --build build --target ARATestPlugInAudioUnit -j 6 >/dev/null
# De AU (.component) laadt een proef via OHMYDAW_AU_REGISTER (zie plugins/examples/ara_bridge.rs).
for EXT in clap vst3 $([ -n "$AU" ] && echo component); do
  OUT=$(ls -d "$PWD"/build/bin/Release/ARATestPlugIn.$EXT 2>/dev/null || ls -d "$PWD"/build/bin/ARATestPlugIn.$EXT) || continue
  # Zonder Xcode blijven de Xcode-variabelen in Info.plist staan; dan vindt geen host het programma in de bundel.
  if [ -f "$OUT/Contents/Info.plist" ]; then
    sed -i.bak -e "s/\$(EXECUTABLE_NAME)/ARATestPlugIn/; s/\$(PRODUCT_NAME)/ARATestPlugIn/; s/\$(PRODUCT_BUNDLE_IDENTIFIER)/org.ara-audio.examples.testplugin.$EXT/" \
      -e 's/$(PRODUCT_BUNDLE_PACKAGE_TYPE)/BNDL/; s/$(DEVELOPMENT_LANGUAGE)/en/; s/$(MACOSX_DEPLOYMENT_TARGET)/10.13/' "$OUT/Contents/Info.plist"
    rm -f "$OUT/Contents/Info.plist.bak"
  fi
  echo "$OUT"
done
