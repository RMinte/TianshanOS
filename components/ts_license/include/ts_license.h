#pragma once
#include <stdbool.h>
#include "cJSON.h"

bool ts_license_init(void);
bool ts_license_is_tti1_active(void);
bool ts_license_is_vault_agx1_active(void);
bool ts_license_is_vault_lpmu1_active(void);
/* Caller owns the returned object. Preview performs the same checks without writing. */
cJSON *ts_license_status(void);
cJSON *ts_license_apply(const char *file, bool commit);
