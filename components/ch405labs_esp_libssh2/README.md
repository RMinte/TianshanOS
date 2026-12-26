# CH405Labs ESP LIBSSH2

Vendored C sources and public headers from libssh2/libssh2@7937bb7977df4e714b89462cd1209de1ed7a1576 (PR 2284, Mbed TLS 4 / PSA). Local change in src/mbedtls.c derives the ECDSA public blob from PEM for private-key-only authentication. License in libssh2/COPYING.

## Notes
Libssh needs to be used with pem keys, as the server only supports ed or pem.
You can convert ed keys to pem by ssh-keygen -p -m PEM -f ./id_rsa or generate
them directly using ssh-keygen -t rsa -b 4096 -m PEM and then openssl rsa -in id_rsa -outform pem > id_rsa.pem
or this ssh-keygen -f ~/.ssh/id_rsa.pub -e -m pem > ~/.ssh/id_rsa.pub.pem

Check out api guides for information, eg. https://github.com/espressif/esp-idf/blob/master/docs/en/api-guides/wifi.rst