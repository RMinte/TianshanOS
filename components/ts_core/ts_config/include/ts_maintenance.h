#pragma once
#include "esp_err.h"
#include <stdbool.h>
#include <string.h>

esp_err_t ts_maintenance_init(void);
bool ts_maintenance_locked(void);
esp_err_t ts_maintenance_set(bool locked);

static inline bool ts_maintenance_blocks_api(const char *name)
{
    if (!ts_maintenance_locked()) return false;
    if (!strncmp(name,"ssh.",4))
        return strcmp(name,"ssh.hosts.list") && strcmp(name,"ssh.hosts.get") &&
               strcmp(name,"ssh.commands.list") && strcmp(name,"ssh.commands.get") &&
               strcmp(name,"ssh.cancel");
    if (!strncmp(name,"sftp.",5) || !strncmp(name,"scp.",4)) return true;
    if (!strncmp(name,"key.",4)) return strcmp(name,"key.list") && strcmp(name,"key.info");
    if (!strncmp(name,"hosts.",6)) return strcmp(name,"hosts.list") && strcmp(name,"hosts.info");
    return !strcmp(name,"automation.test.ssh") || !strcmp(name,"network.lpmu_access.start") ||
           !strcmp(name,"automation.config.apply") || !strcmp(name,"automation.reload");
}
