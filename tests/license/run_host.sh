#!/bin/bash
set -eu
cd "$(dirname "$0")/../.."
: "${IDF_PATH:?Set IDF_PATH to ESP-IDF v6.1.1}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
src="$IDF_PATH/components/mbedtls/mbedtls"
json=$(python3 tests/runtime/host_paths.py --cjson)
if [ -z "${MBEDTLS_DIR:-}" ]; then
    MBEDTLS_DIR=$(TS_TEST_BUILD_ROOT="$tmp" python3 tests/runtime/host_paths.py)
fi
for demo in 0 1; do
    cc -std=gnu11 -Wno-deprecated-declarations -Wall -Wextra -g -fsanitize=address,undefined \
        -DCONFIG_TS_LICENSE_ALLOW_TEST_KEYS=$demo \
        -Icomponents/ts_license/include -Icomponents/ts_license/src -Icomponents/ts_api/include \
        -Icomponents/ts_security/src -I"$json" -I"$src/include" -I"$src/tf-psa-crypto/include" -I"$src/tf-psa-crypto/drivers/builtin/include" \
        tests/license/test.c components/ts_license/src/verify.c "$json/cJSON.c" \
        "$MBEDTLS_DIR/library/libmbedcrypto.a" -lm -o "$tmp/test"
    "$tmp/test"
done
if [ -n "${LICENSE_HOST_OUT:-}" ]; then cp "$tmp/test" "$LICENSE_HOST_OUT"; fi

# Reuse the existing in-memory NVS and real startup path from the system migration suite.
sed -n '/^esp_err_t ts_services_prepare_config(void)/,/^}/p' main/ts_services.c > "$tmp/config_boot.inc"
sed -n '1,/^#include "config_boot.inc"/p' tests/runtime/test_system_migration.c > "$tmp/migration_fixture.inc"
cc -std=gnu11 -Wno-deprecated-declarations -g -fsanitize=address,undefined \
    -DCONFIG_TS_LICENSE_ALLOW_TEST_KEYS=1 -I"$tmp" -Itests/runtime \
    -Itests/runtime/led_persist_stubs -Itests/runtime/storage_stubs \
    -I"$IDF_PATH/components/nvs_flash/include" -Itests/runtime/rule_pack/stubs \
    -Icomponents/ts_core/ts_config/include \
    -Icomponents/ts_led/include \
    -Icomponents/ts_storage/include -Icomponents/ts_drivers/include \
    -Icomponents/ts_license/include -Icomponents/ts_license/src -Icomponents/ts_api/include \
    -Icomponents/ts_security/src -I"$json" -I"$src/include" -I"$src/tf-psa-crypto/include" -I"$src/tf-psa-crypto/drivers/builtin/include" \
    tests/license/boot.c components/ts_license/src/{store,verify}.c "$json/cJSON.c" \
    "$MBEDTLS_DIR/library/libmbedcrypto.a" -lm -o "$tmp/boot"
"$tmp/boot"
