"""Production file admission counters, with a host mutex in place of FreeRTOS."""
from pathlib import Path
from test_console_lifecycle import body

driver = Path('components/ts_storage/src/ts_storage_sd.c')
source = driver.read_text()
admission = Path('components/ts_core/include/ts_file_usage.h').read_text().replace('#pragma once', '') + r'''
#include <pthread.h>
#include <string.h>
#include <stdatomic.h>
static pthread_mutex_t sd_gate_fixture = PTHREAD_MUTEX_INITIALIZER;
static void *s_card=(void*)1;
static bool ts_storage_sd_mounted(void){return s_card!=NULL;}
static bool ts_storage_sd_try_lock(void) { return !pthread_mutex_trylock(&sd_gate_fixture); }
static void ts_storage_sd_unlock(void) { pthread_mutex_unlock(&sd_gate_fixture); }
''' + source[source.index('static _Atomic int s_users'):source.index('bool ts_storage_sd_try_lock(void)')]
admission += body(driver,'ts_file_write_begin')
