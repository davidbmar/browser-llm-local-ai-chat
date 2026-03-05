#!/usr/bin/env bash
# Build script for Rosalind AI Assistant desktop distribution.
# Downloads platform-specific Ollama binaries and runs electron-builder.
#
# Usage:
#   ./scripts/build-desktop.sh [mac|win|linux|all]
#
# Prerequisites:
#   npm install (installs electron + electron-builder)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
RESOURCES_DIR="$PROJECT_ROOT/resources/ollama"

OLLAMA_VERSION="0.17.5"
OLLAMA_BASE_URL="https://github.com/ollama/ollama/releases/download/v${OLLAMA_VERSION}"

# ── Download Ollama binaries ──────────────────────────────────────────────

download_ollama_darwin() {
  local dest_dir="$RESOURCES_DIR/darwin"
  local dest="$dest_dir/ollama"
  if [ -f "$dest" ] && [ "$(wc -c < "$dest")" -gt 1000 ]; then
    echo "  macOS binary already exists, skipping."
    return
  fi
  echo "  Downloading Ollama ${OLLAMA_VERSION} for macOS..."
  local tmpdir
  tmpdir=$(mktemp -d)
  curl -sL "${OLLAMA_BASE_URL}/ollama-darwin.tgz" -o "$tmpdir/ollama-darwin.tgz"
  # Archive contains ollama binary + .dylib/.so shared libraries at root
  tar -xzf "$tmpdir/ollama-darwin.tgz" -C "$dest_dir"
  chmod +x "$dest"
  rm -rf "$tmpdir"
  echo "  Done: $dest_dir/ ($(du -sh "$dest_dir" | cut -f1))"
}

download_ollama_win32() {
  local dest_dir="$RESOURCES_DIR/win32"
  local dest="$dest_dir/ollama.exe"
  if [ -f "$dest" ] && [ "$(wc -c < "$dest")" -gt 1000 ]; then
    echo "  Windows binary already exists, skipping."
    return
  fi
  echo "  Downloading Ollama ${OLLAMA_VERSION} for Windows..."
  local tmpdir
  tmpdir=$(mktemp -d)
  curl -sL "${OLLAMA_BASE_URL}/ollama-windows-amd64.zip" -o "$tmpdir/ollama-windows.zip"
  unzip -qo "$tmpdir/ollama-windows.zip" -d "$tmpdir"
  cp "$tmpdir/ollama.exe" "$dest" 2>/dev/null || cp "$tmpdir/bin/ollama.exe" "$dest" 2>/dev/null || {
    echo "  Warning: could not find ollama.exe in archive. Contents:"
    ls -R "$tmpdir"
    rm -rf "$tmpdir"
    return 1
  }
  rm -rf "$tmpdir"
  echo "  Done: $dest ($(du -h "$dest" | cut -f1))"
}

download_ollama_linux() {
  local dest_dir="$RESOURCES_DIR/linux"
  local dest="$dest_dir/ollama"
  if [ -f "$dest" ] && [ "$(wc -c < "$dest")" -gt 1000 ]; then
    echo "  Linux binary already exists, skipping."
    return
  fi
  echo "  Downloading Ollama ${OLLAMA_VERSION} for Linux..."
  local tmpdir
  tmpdir=$(mktemp -d)
  # Linux uses .tar.zst — need zstd to decompress
  if command -v zstd &>/dev/null; then
    curl -sL "${OLLAMA_BASE_URL}/ollama-linux-amd64.tar.zst" -o "$tmpdir/ollama-linux.tar.zst"
    zstd -d "$tmpdir/ollama-linux.tar.zst" -o "$tmpdir/ollama-linux.tar"
    tar -xf "$tmpdir/ollama-linux.tar" -C "$tmpdir"
    cp "$tmpdir/bin/ollama" "$dest"
    chmod +x "$dest"
  else
    echo "  Warning: zstd not found. Install with: brew install zstd"
    echo "  Skipping Linux binary download."
    rm -rf "$tmpdir"
    return 0
  fi
  rm -rf "$tmpdir"
  echo "  Done: $dest ($(du -h "$dest" | cut -f1))"
}

# ── Build ─────────────────────────────────────────────────────────────────

TARGET="${1:-all}"

echo "=== Rosalind AI Assistant — Desktop Build ==="
echo "Target: $TARGET"
echo ""

# Ensure npm dependencies are installed
if [ ! -d "$PROJECT_ROOT/node_modules" ]; then
  echo "Installing dependencies..."
  cd "$PROJECT_ROOT" && npm install
fi

echo "Downloading Ollama binaries..."

case "$TARGET" in
  mac)
    download_ollama_darwin
    echo ""
    echo "Building macOS app..."
    cd "$PROJECT_ROOT" && npx electron-builder --mac
    ;;
  win)
    download_ollama_win32
    echo ""
    echo "Building Windows app..."
    cd "$PROJECT_ROOT" && npx electron-builder --win
    ;;
  linux)
    download_ollama_linux
    echo ""
    echo "Building Linux app..."
    cd "$PROJECT_ROOT" && npx electron-builder --linux
    ;;
  all)
    download_ollama_darwin
    download_ollama_win32
    download_ollama_linux
    echo ""
    echo "Building all platforms..."
    cd "$PROJECT_ROOT" && npx electron-builder --mac --win --linux
    ;;
  *)
    echo "Unknown target: $TARGET"
    echo "Usage: $0 [mac|win|linux|all]"
    exit 1
    ;;
esac

echo ""
echo "=== Build complete! ==="
echo "Output in: $PROJECT_ROOT/dist/"
ls -lh "$PROJECT_ROOT/dist/"*.{dmg,exe,zip,AppImage,deb} 2>/dev/null || echo "(no installer files found)"
