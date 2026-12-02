#!/usr/bin/env sh
# Vercel build entry point.
#
# Production deployments apply pending Prisma migrations before building, so a
# migration that landed on main can never be "merged but never executed" again
# (see the ARCHIVED enum incident). Preview and local builds never touch the
# database; they build against whatever schema the environment already has.
set -eu

echo "==> VERCEL_ENV=${VERCEL_ENV:-local}"

if [ "${VERCEL_ENV:-}" = "production" ]; then
  if [ -z "${DATABASE_URL:-}" ]; then
    echo "error: DATABASE_URL is not set; refusing to deploy production without migrations" >&2
    exit 1
  fi
  echo "==> prisma migrate deploy"
  pnpm prisma migrate deploy
else
  echo "==> skipping prisma migrate deploy (only runs for VERCEL_ENV=production)"
fi

echo "==> next build"
pnpm next build
