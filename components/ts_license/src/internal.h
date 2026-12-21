#pragma once
#ifdef ESP_PLATFORM
#include "sdkconfig.h"
#endif
#include "ts_license.h"
#include <stdint.h>
#include <string.h>
#include <stdlib.h>
#include <stdio.h>
#include "mbedtls/sha256.h"

#define FIELD(o,k) cJSON_GetObjectItemCaseSensitive(o,k)
#define TEXT(o,k) cJSON_GetStringValue(FIELD(o,k))
#define FORMAT "TS_LIC_ERR_FORMAT"
#define STORAGE "TS_LIC_ERR_STORAGE"
#define SIGNATURE "TS_LIC_ERR_SIGNATURE"
#define STALE "TS_LIC_ERR_STALE_REVISION"
#define OWNED "TS_LIC_OK_ALREADY_OWNED"
#define MAX_FEATURES 32

typedef struct {
    char id[33], name[65], minimum[33], date[11];
} feature_t;

typedef struct {
    uint32_t revision;
    char model[129], sn[193], manufactured[11], date[11];
    uint8_t claim_hash[32];
    uint8_t count, test;
    char activated_on[11];
    feature_t features[MAX_FEATURES];
} license_t;

typedef struct {
    cJSON *payload;
    char key_id[33];
    uint8_t hash[32];
    bool test;
} verified_t;

const char *license_verify(const char *file, verified_t *verified);
bool license_load(license_t *state, char binding[25]);
bool license_save(const license_t *state);
const char *license_version(void);
void license_lock(void);
void license_unlock(void);
void license_notify(bool active);

typedef enum { READ_OK, MISSING, IO_ERROR } read_result_t;
bool license_platform_init(uint8_t uid[16], uint8_t mac[6]);
bool license_random(uint8_t out[8]);
read_result_t license_read(const char *key, void *out, size_t *len);
bool license_write(const char *key, const void *data, size_t len);
