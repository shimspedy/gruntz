#!/bin/bash
# Uploads an archive's debug symbols (dSYMs) to Sentry, so native frames in crash and
# hang reports show function names instead of "<redacted>".
#
# The release archive is built with SENTRY_DISABLE_AUTO_UPLOAD=true (see
# docs/meta-install-measurement.md: an upload failure once hid a missing JS bundle),
# so nothing uploads symbols during the build. Run this once per archive, after it:
#
#   SENTRY_AUTH_TOKEN=... scripts/upload-sentry-symbols.sh path/to/Gruntz.xcarchive
#
# The token is an organization auth token from Sentry (Settings > Auth Tokens). It may
# also live in .env.local or .env.sentry-build-plugin, both git-ignored. It is passed to
# sentry-cli through the environment only, never on the command line.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ARCHIVE="${1:-}"

if [[ -z "$ARCHIVE" || ! -d "$ARCHIVE/dSYMs" ]]; then
  echo "usage: $0 <path to .xcarchive>   (no dSYMs folder found in '${ARCHIVE}')" >&2
  exit 2
fi

if [[ -z "${SENTRY_AUTH_TOKEN:-}" ]]; then
  for env_file in "$ROOT/.env.sentry-build-plugin" "$ROOT/.env.local"; do
    [[ -f "$env_file" ]] || continue
    line="$(grep -E '^SENTRY_AUTH_TOKEN=' "$env_file" | tail -n 1 || true)"
    if [[ -n "$line" ]]; then
      value="${line#SENTRY_AUTH_TOKEN=}"
      value="${value%\"}"; value="${value#\"}"
      value="${value%\'}"; value="${value#\'}"
      export SENTRY_AUTH_TOKEN="$value"
      break
    fi
  done
fi

if [[ -z "${SENTRY_AUTH_TOKEN:-}" ]]; then
  echo "SENTRY_AUTH_TOKEN is not set (environment, .env.sentry-build-plugin or .env.local)." >&2
  exit 1
fi

# Organization and project come from the file the Sentry Expo plugin generates.
export SENTRY_PROPERTIES="$ROOT/ios/sentry.properties"
if [[ ! -f "$SENTRY_PROPERTIES" ]]; then
  echo "Missing $SENTRY_PROPERTIES; run expo prebuild first." >&2
  exit 1
fi

CLI="$ROOT/node_modules/@sentry/cli/bin/sentry-cli"
if [[ ! -x "$CLI" ]]; then
  echo "sentry-cli not found at $CLI; run npm install." >&2
  exit 1
fi

"$CLI" debug-files upload "$ARCHIVE/dSYMs"
