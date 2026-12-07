#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v xcodegen >/dev/null; then
  echo 'Install XcodeGen with brew install xcodegen, then run this script again.' >&2
  exit 1
fi
npm ci --no-audit --no-fund
npm run build
mkdir -p ios/Web
rsync -a --delete --exclude '*.zip' dist/ ios/Web/
xcodegen generate --spec ios/project.yml --project ios
