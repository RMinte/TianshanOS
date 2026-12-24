#pragma once
#include <stdbool.h>
#include <stdint.h>

/* One byte per open file, including handles transferred to a worker. */
enum { TS_USE_NONE, TS_USE_SD, TS_USE_WWW, TS_WRITE_SD };
bool ts_file_use_begin(const char *path, uint8_t *held);
bool ts_file_write_begin(const char *path, uint8_t *held);
void ts_file_use_end(uint8_t *held);
#define TS_FILE_GUARD(name) uint8_t name __attribute__((cleanup(ts_file_use_end))) = TS_USE_NONE

bool ts_www_begin_update(void);
void ts_www_end_update(void);
