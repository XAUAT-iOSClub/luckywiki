#!/usr/bin/env sh
set -eu

echo "==> prisma generate"
pnpm prisma generate
echo "==> next build"
pnpm next build
