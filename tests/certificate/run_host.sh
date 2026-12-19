#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
source tests/runtime/host_env.sh
: "${IDF_PATH:?Set IDF_PATH to ESP-IDF v5.5.2}"
src="$IDF_PATH/components/mbedtls/mbedtls"
if [[ -z "${CERT_MBEDTLS_BUILD:-}" ]]; then
    CERT_MBEDTLS_BUILD="$TS_TEST_BUILD_ROOT/mbed"
    cp -R "$src" "$CERT_MBEDTLS_BUILD"
    make -s -C "$CERT_MBEDTLS_BUILD/library" -j4 libmbedx509.a libmbedcrypto.a
fi
sed -n '/^#define CERT_LIMIT/,$p' components/ts_net/src/ts_https_server.c > "$TS_TEST_BUILD_ROOT/transport.inc"
cc -std=gnu11 -g -Wall -Wextra -Wno-unused-parameter -fsanitize=address,undefined \
    -I"$TS_TEST_BUILD_ROOT" -I"$src/include" tests/certificate/test_transport.c \
    "$CERT_MBEDTLS_BUILD/library/libmbedx509.a" "$CERT_MBEDTLS_BUILD/library/libmbedcrypto.a" -o "$TS_TEST_BUILD_ROOT/transport"
"$TS_TEST_BUILD_ROOT/transport"
bash tests/certificate/test_service_stop.sh --current-only
