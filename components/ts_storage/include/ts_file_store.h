#pragma once
#include "esp_err.h"
#include <stdbool.h>
#include <stddef.h>

/* Automation owns these fixed sibling paths on SD and internal SPIFFS. */
typedef struct {
    const char *current, *pending, *previous;
} ts_file_store_paths_t;
typedef esp_err_t (*ts_file_store_validate_t)(const char *path, void *context);

/* Recovery restores an old file instead of publishing an uncommitted pending
 * file. NOT_FINISHED preserves uncertain evidence. Filesystem power-loss
 * atomicity is not promised by this protocol. */
esp_err_t ts_file_store_recover(const ts_file_store_paths_t *paths, bool writing,
    ts_file_store_validate_t validate, void *context);
/* Fixed automation paths only. */
esp_err_t ts_file_store_replace(const ts_file_store_paths_t *paths,
    const void *bytes, size_t length,
    ts_file_store_validate_t validate, void *context);
