#!/usr/bin/env bash
# Packs the plugin the way npm publishes it, checks the tarball, then installs it into a fresh app
# with the newest Better Auth it allows, type checks that app and signs in with it on Node.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

cd "$root/packages/plugin"
tarball="$work/$(npm pack --silent --pack-destination "$work" | tail -n 1)"
tar -tzf "$tarball" | sort

(cd "$root" && bunx publint --strict "$tarball" && bunx attw --profile esm-only "$tarball") &
lint=$!

mkdir "$work/app"
cp "$root"/scripts/package-app/* "$work/app/"
cd "$work/app"
npm install --silent --no-audit --no-fund "$tarball" better-auth typescript@7.1.2 @types/node@24
echo "Installed with $(npm ls better-auth --depth 0 --parseable --long | tail -n 1 | cut -d: -f2)"
npx tsc
node dist/app.js

wait "$lint"
