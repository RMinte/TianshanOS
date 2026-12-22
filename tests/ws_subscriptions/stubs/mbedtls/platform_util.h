#pragma once
#include <string.h>

/* Host fixture. The adapter checks the bytes before releasing each key. */
static inline void mbedtls_platform_zeroize(void *ptr, size_t size)
{
    memset(ptr, 0, size);
}
