#!/bin/bash
# Builds BedrockSeen.jar with any JDK 17+. Compiles against stubs/ (see stubs/README.md), which stay out of the jar.
# Install: copy BedrockSeen.jar into the Minecraft server's plugins/ and restart.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf build && mkdir -p build/stubs build/classes
javac --release 17 -d build/stubs $(find stubs -name '*.java')
javac --release 17 -cp build/stubs -d build/classes $(find src -name '*.java')
cp plugin.yml build/classes/
jar --create --file BedrockSeen.jar -C build/classes .
rm -rf build
echo "built $(pwd)/BedrockSeen.jar"
