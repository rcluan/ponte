#!/bin/bash
# Generates icon.icns (macOS), icon.ico (Windows), and icon.png (Linux)
# from a single 1024×1024 source PNG.
#
# Requirements:
#   macOS  — sips + iconutil are built in. ImageMagick for ICO:
#              brew install imagemagick
#   Linux  — sudo apt install icnsutils imagemagick
#
# Usage:
#   bash apps/desktop/scripts/build-icons.sh path/to/icon-1024.png

set -e

SRC="${1:-}"
OUT="$(dirname "$0")/../build"

if [ -z "$SRC" ]; then
  echo "Usage: $0 path/to/icon-1024.png"
  exit 1
fi

if [ ! -f "$SRC" ]; then
  echo "File not found: $SRC"
  exit 1
fi

mkdir -p "$OUT"

echo "Generating icon.png (512×512, Linux)..."
if command -v magick &>/dev/null; then
  magick "$SRC" -resize 512x512 "$OUT/icon.png"
elif command -v convert &>/dev/null; then
  convert "$SRC" -resize 512x512 "$OUT/icon.png"
elif command -v sips &>/dev/null; then
  sips -z 512 512 "$SRC" --out "$OUT/icon.png"
else
  echo "No image tool found — copying source as icon.png"
  cp "$SRC" "$OUT/icon.png"
fi

echo "Generating icon.icns (macOS)..."
if command -v iconutil &>/dev/null; then
  # macOS native path
  ICONSET="$(mktemp -d)/icon.iconset"
  mkdir -p "$ICONSET"
  sips -z 16   16   "$SRC" --out "$ICONSET/icon_16x16.png"      >/dev/null
  sips -z 32   32   "$SRC" --out "$ICONSET/icon_16x16@2x.png"   >/dev/null
  sips -z 32   32   "$SRC" --out "$ICONSET/icon_32x32.png"       >/dev/null
  sips -z 64   64   "$SRC" --out "$ICONSET/icon_32x32@2x.png"   >/dev/null
  sips -z 128  128  "$SRC" --out "$ICONSET/icon_128x128.png"     >/dev/null
  sips -z 256  256  "$SRC" --out "$ICONSET/icon_128x128@2x.png" >/dev/null
  sips -z 256  256  "$SRC" --out "$ICONSET/icon_256x256.png"     >/dev/null
  sips -z 512  512  "$SRC" --out "$ICONSET/icon_256x256@2x.png" >/dev/null
  sips -z 512  512  "$SRC" --out "$ICONSET/icon_512x512.png"     >/dev/null
  sips -z 1024 1024 "$SRC" --out "$ICONSET/icon_512x512@2x.png" >/dev/null
  iconutil -c icns "$ICONSET" -o "$OUT/icon.icns"
  rm -rf "$(dirname "$ICONSET")"
elif command -v png2icns &>/dev/null; then
  # Linux path (icnsutils package)
  TMP="$(mktemp -d)"
  for size in 16 32 48 128 256 512; do
    convert "$SRC" -resize ${size}x${size} "$TMP/icon_${size}.png"
  done
  png2icns "$OUT/icon.icns" "$TMP"/icon_*.png
  rm -rf "$TMP"
else
  echo "WARNING: iconutil (macOS) or png2icns (Linux: apt install icnsutils) not found."
  echo "         icon.icns was not generated."
fi

echo "Generating icon.ico (Windows)..."
if command -v magick &>/dev/null; then
  magick "$SRC" -define icon:auto-resize=256,128,64,48,32,16 "$OUT/icon.ico"
elif command -v convert &>/dev/null; then
  convert "$SRC" -define icon:auto-resize=256,128,64,48,32,16 "$OUT/icon.ico"
else
  echo "WARNING: ImageMagick not found."
  echo "         On macOS: brew install imagemagick"
  echo "         On Linux: sudo apt install imagemagick"
  echo "         icon.ico was not generated."
fi

echo ""
echo "Done. Files in $OUT:"
ls -lh "$OUT"/icon.* 2>/dev/null || true
