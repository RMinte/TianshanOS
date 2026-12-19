# WebUI transport tests

Run `bash tests/certificate/run_host.sh` with `IDF_PATH` pointing to the matching ESP-IDF checkout. Set `CERT_MBEDTLS_BUILD` to reuse a host build of the matching Mbed TLS library.

The host harness exercises production certificate generation, key validation and transport changes. NVS, the listener, request identity and task scheduling are simulated. A second test covers service stop and restart behavior. No browser handshake, flash write or on-device performance measurement is implied.
