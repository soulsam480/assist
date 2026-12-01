#!/usr/bin/env bash
set -euo pipefail

REPO="Cactus-Compute/cactus"
REV="1a028f5a3972b67dd8d8752f882113d475e7ec4c"
DIR="src/vendor/cactus"

mkdir -p "$DIR"

curl -fsSL \
  "https://huggingface.co/api/models/$REPO/tree/$REV/releases/4.0.0/wasm" \
  | jq -r '.[].path' \
  | while read -r path; do
      filename="${path##*/}"

      echo "Downloading $filename..."

      curl -fL \
        "https://huggingface.co/$REPO/resolve/$REV/$path?download=true" \
        -o "$DIR/$filename"
    done

echo "Cactus WASM runtime vendored in $DIR"
