#!/usr/bin/env bash
# Builds a zip of the extension for upload to the Chrome Web Store.
set -euo pipefail

cd "$(dirname "$0")"

version=$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' manifest.json | head -n 1)
out="dist/globalprotect-vpn-tab-closer-${version}.zip"

mkdir -p dist
rm -f "$out"
zip -r -X "$out" manifest.json icons/*.png src

echo "Built $out"
