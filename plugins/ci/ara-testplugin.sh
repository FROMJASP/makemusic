#!/bin/sh
# ARATestPlugIn uit de Celemony ARA SDK (Apache 2.0) bouwen als CLAP, voor de ARA-proef (docs/ara.md).
# Zonder Xcode: de CMake-controle op Xcode gaat uit en de SDK van de command line tools wordt de sysroot.
# Uitkomst: $DIR/ARA_SDK/build/bin/Release/ARATestPlugIn.clap
# sh plugins/ci/ara-testplugin.sh [map]   (standaard target/ara)
set -e
DIR=${1:-target/ara}
mkdir -p "$DIR" && cd "$DIR"
[ -d ARA_SDK ] || git clone -q --depth 1 --recurse-submodules --shallow-submodules https://github.com/Celemony/ARA_SDK.git
cd ARA_SDK
[ -d clap ] || cmake -DCLAP_SDK_DIR="$PWD/clap" -P install_CLAP.cmake
sed -i.bak 's/limited to Xcode, add .-G Xcode.\./limited to Xcode (ignored)./; s/message(FATAL_ERROR "CMake support for Apple platforms is currently limited to Xcode/message(STATUS "CMake support for Apple platforms is currently limited to Xcode/' ARA_Examples/CMakeLists.txt
EXTRA=""
if [ "$(uname)" = Darwin ]; then
  SDK=$(ls -d /Library/Developer/CommandLineTools/SDKs/MacOSX1*.*.sdk 2>/dev/null | tail -1)
  [ -n "$SDK" ] && EXTRA="-DCMAKE_OSX_SYSROOT=$SDK"
  EXTRA="$EXTRA -DCMAKE_OSX_ARCHITECTURES=$(uname -m)"
fi
cmake -S ARA_Examples -B build -DARA_CLAP_SDK_DIR="$PWD/clap" -DCMAKE_BUILD_TYPE=Release $EXTRA >/dev/null
cmake --build build --target ARATestPlugInCLAP -j 6 >/dev/null
ls -d "$PWD"/build/bin/Release/ARATestPlugIn.clap 2>/dev/null || ls -d "$PWD"/build/bin/ARATestPlugIn.clap
