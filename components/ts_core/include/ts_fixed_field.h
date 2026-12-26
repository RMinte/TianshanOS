#pragma once
#include <string.h>

/* Both arguments must be arrays. A field read from flash may have no terminator. */
#define TS_COPY_FIXED_FIELD(dst, src) ts_copy_fixed_field((dst), sizeof(dst), (src), sizeof(src))

static inline void ts_copy_fixed_field(char *dst, size_t dst_size, const char *src, size_t src_size)
{
    const size_t limit = src_size < dst_size - 1 ? src_size : dst_size - 1;
    const size_t n = strnlen(src, limit);
    memcpy(dst, src, n);
    dst[n] = '\0';
}
