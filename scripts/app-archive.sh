#!/usr/bin/env bash
# The built page as one archive for an app to carry: what dist/ holds, without what only its web host has a use
# for (its headers, its 404 page, the page a sign-in comes back to). The same dist/ always makes the same bytes
# (names in order, no clock, no owner).
#   bash scripts/app-archive.sh [folder to write to]
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-.}"
name=mapper-app.tar.gz
test -f dist/index.html
(cd dist && LC_ALL=C ls -A | grep -vxE '_headers|_redirects|404\.html|signin') |
  tar -C dist --sort=name --mtime='UTC 2000-01-01' --owner=0 --group=0 --numeric-owner --mode='u=rwX,go=rX' --format=ustar -cf - -T - |
  gzip -9n > "$out/$name"
(cd "$out" && sha256sum --text "$name" > "$name.sha256" && cat "$name.sha256")
