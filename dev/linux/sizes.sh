#!/usr/bin/env bash
# Biggest parts of a built Linux archive, and the packages in it: bash dev/linux/sizes.sh <tar.gz>
set -euo pipefail
T=$(mktemp -d /tmp/tenuvah-sizes.XXXXXX); trap 'rm -rf "$T"' EXIT
tar -xzf "$1" -C "$T"
cd "$T"/*/
SP=resources/runtime/lib/python3.13/site-packages
echo "-- site-packages"; du -sm "$SP"/* | sort -rn | head -14
echo "-- biggest files"; find . -type f -size +5M -printf '%s %p\n' | sort -rn | head -8 | awk '{printf "%6.1f MB %s\n", $1/1048576, $2}'
echo "-- import check"; resources/runtime/bin/python3 -I -c 'import numpy, scipy, sympy, mpmath, pint; print("imports ok", numpy.__version__, scipy.__version__, sympy.__version__, mpmath.__version__, pint.__version__)'
