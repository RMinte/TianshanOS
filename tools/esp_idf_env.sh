# Sourced by the standard and recovery builders. Respect an activated SDK.
if [ -z "${IDF_PATH:-}" ]; then
    sdk_root="$HOME/esp/v5.5.7"
    if [ -d "$sdk_root/tools" ] && [ -z "${IDF_TOOLS_PATH:-}" ]; then
        export IDF_TOOLS_PATH="$sdk_root/tools"
    fi
    # A newer system Python can otherwise select a different 5.5 virtualenv.
    if [ "${IDF_TOOLS_PATH:-}" = "$sdk_root/tools" ] && [ -z "${IDF_PYTHON_ENV_PATH:-}" ]; then
        envs=("$sdk_root"/tools/python_env/idf5.5_py*_env)
        if [ "${#envs[@]}" -eq 1 ] && [ -x "${envs[0]}/bin/python" ]; then
            export IDF_PYTHON_ENV_PATH="${envs[0]}"
        fi
    fi
    source "$sdk_root/esp-idf/export.sh"
fi
if [ "$(idf.py --version)" != "ESP-IDF v5.5.7" ]; then
    echo "请先在新终端激活 ESP-IDF v5.5.7，参见 README.md" >&2
    exit 1
fi
