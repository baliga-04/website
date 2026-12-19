#!/usr/bin/env bash
# Branch khusus data saja: jangan pernah mengganti riwayat main.
set -euo pipefail
test "${GITHUB_REF:-}" = refs/heads/main
ref=refs/heads/data-siklon
owner='peta-cuaca-itera-siklon-v1'
payload="${1:?JSON wajib}"
python -c 'import json,sys; d=json.load(open(sys.argv[1])); assert d["version"]==1 and d["status"] in ("ok","partial","unavailable")' "$payload"
old="$(git ls-remote origin "$ref" | awk '{print $1}')"
if [[ -n "$old" ]]; then
  git fetch --no-tags origin "$ref"
  [[ "$(git rev-parse FETCH_HEAD)" == "$old" ]]
  [[ "$(git show "$old:.siklon-feed-owner")" == "$owner" ]]
fi
data_blob="$(git hash-object -w "$payload")"
owner_blob="$(printf '%s\n' "$owner" | git hash-object -w --stdin)"
tree="$(printf '100644 blob %s\t.siklon-feed-owner\n100644 blob %s\tsiklon.json\n' "$owner_blob" "$data_blob" | git mktree)"
new="$(printf 'Snapshot siklon %s UTC\n' "$(date -u +'%Y-%m-%d %H:%M')" |
  git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' commit-tree "$tree")"
git push --force-with-lease="$ref:$old" origin "$new:$ref"
