#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
source tests/runtime/host_env.sh
: "${IDF_PATH:?Set IDF_PATH to ESP-IDF v6.1.1}"
src="$IDF_PATH/components/mbedtls/mbedtls"
if [[ -z "${CERT_MBEDTLS_BUILD:-}" ]]; then
    CERT_MBEDTLS_BUILD=$(python3 tests/runtime/host_paths.py)
fi
# A test-only UART verifier, independent of the production credential.
python3 -B - "$TS_TEST_BUILD_ROOT" <<'PYTHON'
import sys
from pathlib import Path
from tools.factory_maintenance import verifier
Path(sys.argv[1], "factory_verifier.h").write_text(verifier(b"x"*32, bytes(range(16))))
PYTHON
sed -n '/^static int unlock_local(void)/,/^}/p' components/ts_console/commands/ts_cmd_service.c > "$TS_TEST_BUILD_ROOT/unlock.inc"
cc -std=gnu11 -Wall -Wextra -fsanitize=address,undefined -I"$TS_TEST_BUILD_ROOT" -I"$src/include" -I"$src/tf-psa-crypto/include" -I"$src/tf-psa-crypto/drivers/builtin/include" \
    tests/certificate/test_local_unlock.c "$CERT_MBEDTLS_BUILD/library/libmbedcrypto.a" -o "$TS_TEST_BUILD_ROOT/local"
"$TS_TEST_BUILD_ROOT/local"
sed -n '/^#define CERT_LIMIT/,$p' components/ts_net/src/ts_https_server.c > "$TS_TEST_BUILD_ROOT/transport.inc"
for port in 80 8080; do
    cc -DCONFIG_TS_NET_HTTP_PORT="$port" -DCONFIG_MBEDTLS_SSL_PROTO_TLS1_2=1 -std=gnu11 -g -Wall -Wextra -Wno-unused-parameter -fsanitize=address,undefined \
        -I"$TS_TEST_BUILD_ROOT" -I"$src/include" -I"$src/tf-psa-crypto/include" -I"$src/tf-psa-crypto/drivers/builtin/include" tests/certificate/test_transport.c \
        "$CERT_MBEDTLS_BUILD/library/libmbedx509.a" "$CERT_MBEDTLS_BUILD/library/libmbedcrypto.a" -o "$TS_TEST_BUILD_ROOT/transport"
    "$TS_TEST_BUILD_ROOT/transport"
done
bash tests/certificate/test_service_stop.sh --current-only
