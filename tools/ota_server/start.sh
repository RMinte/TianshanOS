#!/bin/bash
# ./start.sh [构建目录] [ota_server.py 参数]
set -eu
script_dir="$(cd "$(dirname "$0")" && pwd)"
if [[ $# -gt 0 && $1 != -* ]]; then
    set -- --build-dir "$@"
fi
exec python3 "$script_dir/ota_server.py" "$@"
