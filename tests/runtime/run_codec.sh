#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
source tests/runtime/host_env.sh
cjson=$(python3 tests/runtime/host_paths.py --cjson)
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Library/Developer/CommandLineTools}"
build="$TS_TEST_BUILD_ROOT/codec"
mkdir -p "$build"
cc -std=c11 -g -fsanitize=address,undefined -Wno-deprecated-declarations -Itests/runtime/stubs -Itests/certificate/stubs -Icomponents/ts_automation/include -Icomponents/ts_security/include -I"$cjson" tests/runtime/test_codec.c components/ts_automation/src/ts_rule_codec.c components/ts_automation/src/ts_action_codec.c components/ts_automation/src/ts_action_filter.c "$cjson/cJSON.c" -lpthread -lm -o "$build/codec"
"$build/codec"
