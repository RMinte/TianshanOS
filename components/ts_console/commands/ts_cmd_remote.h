#pragma once

#include "cJSON.h"
#include <stdbool.h>
#include <stdint.h>
#include <string.h>

/* Check the original argv before parsing any operation or its values. */
static inline bool remote_help_only(int argc, char **argv)
{
    return argc == 2 && (!strcmp(argv[1], "--help") || !strcmp(argv[1], "-h"));
}

/* These API calls are synchronous. Borrow the caller's password until
 * cJSON_Delete instead of leaving a second plaintext allocation to free. */
static inline bool remote_add_password(cJSON *params, const char *password)
{
    cJSON *value = cJSON_CreateStringReference(password);
    if (!value) return false;
    if (cJSON_AddItemToObject(params, "password", value)) return true;
    cJSON_Delete(value);
    return false;
}

/* Split only the target token in the command's private argv. */
static inline bool remote_target(char *word, char **user, char **host)
{
    char *at = strchr(word, '@');
    if (!at || at == word || !at[1] || strchr(at + 1, '@') || strpbrk(word, " \t\r\n")) return false;
    *at = '\0';
    *user = word;
    *host = at + 1;
    return true;
}

static inline int remote_port(const char *value)
{
    unsigned port = 0;
    for (; *value; ++value) {
        if (*value < '0' || *value > '9') return 0;
        port = port * 10 + (*value - '0');
        if (port > UINT16_MAX) return 0;
    }
    return (int)port;
}

static inline bool remote_password(char *secret, size_t capacity)
{
    esp_err_t err = ts_console_read_secret("Password: ", secret, capacity, 30000);
    if (err == ESP_OK) return true;
    if (err == ESP_ERR_INVALID_STATE)
        ts_console_printf("Credentials required. Use a key or --password. Only the local UART can prompt.\n");
    else if (err == ESP_ERR_TIMEOUT) ts_console_printf("Password prompt timed out.\n");
    else if (err == ESP_ERR_INVALID_SIZE) ts_console_printf("Password too long.\n");
    else ts_console_printf("Password entry cancelled.\n");
    return false;
}
