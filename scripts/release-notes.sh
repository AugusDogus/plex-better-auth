#!/usr/bin/env bash
# Prints the CHANGELOG.md notes for the plugin's current version, and fails if there are none.
set -euo pipefail

cd "$(dirname "$0")/.."
version="$(node -p 'require("./packages/plugin/package.json").version')"
notes="$(awk -v heading="## $version" 'index($0, "## ") == 1 { on = index($0 " ", heading " ") == 1; next } on' CHANGELOG.md)"

if [ -z "${notes//[[:space:]]/}" ]; then
  echo "CHANGELOG.md has no notes under '## $version'. Add them and commit before releasing." >&2
  exit 1
fi
printf '%s\n' "$notes"
