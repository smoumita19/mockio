#!/usr/bin/env bash
# One-time setup: builds whisper.cpp locally (CPU only) and downloads an English model.
# Everything lands in ./tools (git-ignored). Free and offline after setup.
set -euo pipefail
cd "$(dirname "$0")/.."
TAG="${WHISPER_TAG:-v1.7.6}"
MODEL="${WHISPER_MODEL_NAME:-base.en}"
mkdir -p tools
if [ ! -d tools/whisper.cpp ]; then
  git clone --depth 1 --branch "$TAG" https://github.com/ggml-org/whisper.cpp.git tools/whisper.cpp
fi
cd tools/whisper.cpp
cmake -B build -DCMAKE_BUILD_TYPE=Release -DGGML_METAL=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF -DBUILD_SHARED_LIBS=OFF >/dev/null
cmake --build build --config Release -j 4 --target whisper-cli
if [ ! -f "models/ggml-$MODEL.bin" ]; then
  bash models/download-ggml-model.sh "$MODEL"
fi
echo "Whisper ready: $(pwd)/build/bin/whisper-cli with models/ggml-$MODEL.bin"
