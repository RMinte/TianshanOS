#!/bin/bash
set -eu
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
json="${IDF_PATH:?}/components/json/cJSON"
cc -Wno-deprecated-declarations -std=gnu11 -fsanitize=address,undefined -I"$json" -Itests/runtime/storage_stubs -Itests/runtime/rule_pack/stubs \
    -Icomponents/ts_core/ts_config/include tests/runtime/test_maintenance.c "$json/cJSON.c" -lm -o "$tmp/check"
"$tmp/check"
