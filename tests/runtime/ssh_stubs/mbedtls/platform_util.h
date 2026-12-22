#pragma once
#include <string.h>

static inline void mbedtls_platform_zeroize(void *ptr, size_t size)
{
    memset(ptr, 0, size);
}
