#!/usr/bin/env bash
# Prints the tag for the next production release (#338). Reads existing tag names on stdin.
# Releases use the calendar tags this repository already has: vYYYY.MM.DD (UTC), then
# vYYYY.MM.DD.2, .3, ... for further releases the same day.
#
#   git tag --list | scripts/next-release-tag.sh             # today, in UTC
#   git tag --list | scripts/next-release-tag.sh 2026.12.20
set -euo pipefail

day="${1:-$(date -u +%Y.%m.%d)}"
if ! [[ "$day" =~ ^[0-9]{4}\.[0-9]{2}\.[0-9]{2}$ ]]; then
  echo "usage: next-release-tag.sh [YYYY.MM.DD]  (tag names on stdin)" >&2
  exit 2
fi

base="v${day}"
tags="$(cat)"
if ! grep -qxF -- "$base" <<<"$tags"; then
  echo "$base"
  exit 0
fi
n=2
while grep -qxF -- "${base}.${n}" <<<"$tags"; do n=$((n + 1)); done
echo "${base}.${n}"
