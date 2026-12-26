# CH405Labs ESP LIBSSH2

Vendored C sources and public headers from libssh2/libssh2@7937bb7977df4e714b89462cd1209de1ed7a1576 (PR 2284, Mbed TLS 4 / PSA). License in libssh2/COPYING.

Local changes derive ECDSA public keys from private PEM files and let the owning task abort interrupted SSH and SCP transfers without waiting for a remote close. ESP-IDF owns PSA initialization and shutdown.
