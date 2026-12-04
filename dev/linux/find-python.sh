#!/usr/bin/env bash
# List python-build-standalone CPython 3.13 x86_64 Linux "install_only_stripped" assets in recent releases
# (name, size, URL, sha256): pick one for PY_TGZ/PY_URL/PY_SHA in build-linux.sh.
set -euo pipefail
curl -fsSL 'https://api.github.com/repos/astral-sh/python-build-standalone/releases?per_page=6' -o /tmp/pbs.json
python3 - <<'EOF'
import json
for rel in json.load(open('/tmp/pbs.json')):
    for a in rel['assets']:
        n = a['name']
        if n.startswith('cpython-3.13.') and n.endswith('x86_64-unknown-linux-gnu-install_only_stripped.tar.gz'):
            print(n, a['size'], a['browser_download_url'], a.get('digest'))
EOF
rm -f /tmp/pbs.json
