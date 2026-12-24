#pragma once
#include <stdbool.h>
/* Host fixtures have no SDMMC bus and no competing card maintenance task. */
static inline bool ts_sd_use_begin(const char *path, bool *held) { (void)path; *held=false; return true; }
static inline void ts_sd_use_end(bool *held) { (void)held; }
#define TS_SD_GUARD(name) bool name=false
