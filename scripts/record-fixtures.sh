#!/bin/sh
# Records the featured journeys and every upstream response they need, on the Fly machine in the US
# (lda.gov refuses requests from some regions). Writes web/public/featured/*.json and tests/fixtures/http/.
#   sh scripts/record-fixtures.sh
set -eu
APP=${APP:-lqy-poliscope}
T=${TMPDIR:-/tmp}
fly ssh console -a "$APP" -C "sh -c 'cd /app && rm -rf /tmp/rec /tmp/c /tmp/featured /tmp/rec.tgz && HTTP_RECORD_DIR=/tmp/rec CACHE_DIR=/tmp/c node dist/scripts/precompute.mjs --out /tmp/featured && tar czf /tmp/rec.tgz -C /tmp rec featured'"
rm -rf "$T/poliscope-rec" "$T/poliscope-rec.tgz"
fly ssh sftp get -a "$APP" /tmp/rec.tgz "$T/poliscope-rec.tgz"
rm -rf tests/fixtures/http
mkdir -p tests/fixtures/http web/public/featured
mkdir -p "$T/poliscope-rec"
tar xzf "$T/poliscope-rec.tgz" -C "$T/poliscope-rec"
cp "$T"/poliscope-rec/rec/* tests/fixtures/http/
cp "$T"/poliscope-rec/featured/*.json web/public/featured/
echo "Recorded $(ls tests/fixtures/http | wc -l) upstream responses"
