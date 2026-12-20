#pragma once
#include "esp_err.h"
#include <stdbool.h>
#include <stdint.h>
#include <string.h>

esp_err_t ts_maintenance_init(void);
bool ts_maintenance_locked(void);
uint32_t ts_maintenance_generation(void);
// Serialize USB routing and a maintenance transition, including its verification.
void ts_maintenance_enter(void);
void ts_maintenance_leave(void);
bool ts_maintenance_saved(void);
esp_err_t ts_maintenance_set(bool locked);
void ts_maintenance_on_unlock(void (*notify)(void));

/* RM01 dedicates both selectors to its USB driver, even when unlocked. */
#define TS_RM01_USB_SEL0 8
#define TS_RM01_USB_SEL1 48
static inline bool ts_rm01_usb_selector(int pin)
{
    return pin == TS_RM01_USB_SEL0 || pin == TS_RM01_USB_SEL1;
}

static inline bool ts_maintenance_blocks_api(const char *name)
{
    if (!ts_maintenance_locked()) return false;
    if (!strncmp(name,"ssh.",4))
        return strcmp(name,"ssh.hosts.list") && strcmp(name,"ssh.hosts.get") &&
               strcmp(name,"ssh.commands.list") && strcmp(name,"ssh.commands.get") &&
               strcmp(name,"ssh.exec_status") && strcmp(name,"ssh.cancel");
    if (!strncmp(name,"ota.",4))
        return strcmp(name,"ota.status") && strcmp(name,"ota.progress") &&
               strcmp(name,"ota.www.progress") && strcmp(name,"ota.version") &&
               strcmp(name,"ota.partitions") && strcmp(name,"ota.server.get") &&
               strcmp(name,"ota.test_connection");
    if (!strcmp(name,"service.start") || !strcmp(name,"service.stop") ||
        !strcmp(name,"service.restart") || !strcmp(name,"config.module.reset")) return true;
    if (!strncmp(name,"sftp.",5) || !strncmp(name,"scp.",4)) return true;
    if (!strncmp(name,"key.",4)) return strcmp(name,"key.list") && strcmp(name,"key.info");
    if (!strncmp(name,"hosts.",6)) return strcmp(name,"hosts.list") && strcmp(name,"hosts.info");
    return !strcmp(name,"automation.test.ssh") || !strcmp(name,"network.lpmu_access.start") ||
           !strcmp(name,"automation.config.apply") || !strcmp(name,"automation.reload");
}
