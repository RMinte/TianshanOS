#pragma once
#include <stdbool.h>
#include <stdint.h>
/* Fixtures without a card or an update worker. */
enum { TS_USE_NONE, TS_USE_SD, TS_USE_WWW, TS_WRITE_SD };
static inline bool ts_file_use_begin(const char *path, uint8_t *held) { (void)path; *held=0; return true; }
static inline void ts_file_use_end(uint8_t *held) { (void)held; }
#define ts_file_write_begin ts_file_use_begin
#define TS_FILE_GUARD(name) uint8_t name=0
