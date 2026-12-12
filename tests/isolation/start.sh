#!/bin/sh
set -eu
export PATH=/usr/local/bin:/usr/bin:/bin

case "${1-}" in gate|baseline) ;; *) exit 64 ;; esac

rules=/app/tests/isolation/loopback.nft
timeout -k 1s 5s /usr/sbin/nft -f "$rules"
timeout -k 1s 5s /usr/sbin/nft list table inet myfiszki

exec env -i PATH="$PATH" HOME=/nonexistent TMPDIR=/scratch LC_ALL=C TZ=UTC \
  setpriv --reuid=65534 --regid=65534 --clear-groups \
  --inh-caps=-all --ambient-caps=-all --bounding-set=-all --no-new-privs \
  timeout -k 3s 120s node /app/tests/isolation/run.js "$1"
