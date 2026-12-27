#!/bin/bash
set -eu
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
json=$(python3 tests/runtime/host_paths.py --cjson)
cc -Wno-deprecated-declarations -std=gnu11 -fsanitize=address,undefined -I"$json" -Itests/runtime/storage_stubs -Itests/runtime/rule_pack/stubs \
    -Icomponents/ts_core/ts_config/include tests/runtime/test_maintenance.c "$json/cJSON.c" -lm -o "$tmp/check"
"$tmp/check"

# Compile the production lock, USB driver and HTTP/WS response path together.
for src in components/ts_core/ts_config/src/ts_maintenance.c \
           components/ts_drivers/src/ts_usb_mux.c components/ts_webui/src/ts_web_security.c; do
    sed '/^#include/d' "$src" > "$tmp/$(basename "$src" .c).inc"
done
cc -Wno-deprecated-declarations -std=gnu11 -fsanitize=address,undefined -fno-sanitize-recover=all \
    -I"$tmp" -I"$json" -Itests/runtime/storage_stubs -Icomponents/ts_hal/include \
    -Icomponents/ts_core/ts_config/include -Icomponents/ts_drivers/include \
    tests/runtime/test_usb_lock.c "$json/cJSON.c" -lpthread -o "$tmp/usb"
"$tmp/usb"
