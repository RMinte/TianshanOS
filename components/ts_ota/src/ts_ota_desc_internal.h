#pragma once
#include "esp_app_desc.h"
#include "ts_fixed_field.h"
#include "ts_ota.h"

/* The boot partition view excludes IDF and secure version. */
static inline void copy_app_version(ts_ota_version_info_t *info, const esp_app_desc_t *desc, bool full)
{
    TS_COPY_FIXED_FIELD(info->version, desc->version);
    TS_COPY_FIXED_FIELD(info->project_name, desc->project_name);
    TS_COPY_FIXED_FIELD(info->compile_time, desc->time);
    TS_COPY_FIXED_FIELD(info->compile_date, desc->date);
    if (full) TS_COPY_FIXED_FIELD(info->idf_version, desc->idf_ver);
    else info->idf_version[0] = '\0';
    info->secure_version = full ? desc->secure_version : 0;
}
