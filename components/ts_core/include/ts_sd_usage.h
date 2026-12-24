#pragma once
#include <stdbool.h>

/* Count open SD users without holding a mutex during transfers. The
 * maintenance owner takes the mount gate before checking this count. */
bool ts_sd_use_begin(const char *path, bool *held);
void ts_sd_use_end(bool *held);

/* Scope cleanup only. The caller chooses the error path explicitly. */
#define TS_SD_GUARD(name) bool name __attribute__((cleanup(ts_sd_use_end))) = false
