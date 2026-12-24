"""Use production SD admission and cleanup against a host mutex, no card driver."""
from pathlib import Path
from test_console_lifecycle import body

driver = Path('components/ts_storage/src/ts_storage_sd.c')
admission = Path('components/ts_core/include/ts_sd_usage.h').read_text().replace('#pragma once', '') + r'''
#include <pthread.h>
#include <string.h>
static pthread_mutex_t sd_gate_fixture = PTHREAD_MUTEX_INITIALIZER;
static void *s_card = (void*)1;
static _Atomic unsigned s_users;
static _Atomic bool s_maintenance;
static bool ts_storage_sd_try_lock(void) { return !pthread_mutex_trylock(&sd_gate_fixture); }
static void ts_storage_sd_unlock(void) { pthread_mutex_unlock(&sd_gate_fixture); }
''' + body(driver, 'ts_sd_use_begin') + body(driver, 'ts_sd_use_end')
