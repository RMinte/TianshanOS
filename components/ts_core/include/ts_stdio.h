#pragma once
#include <stdio.h>

/* Picolibc's fclose can lose the final buffered write error. Always close
 * the stream, even when the explicit flush fails. */
static inline int ts_fclose_write(FILE *file)
{
    int flushed = fflush(file);
    int closed = fclose(file);
    return flushed != 0 ? flushed : closed;
}
