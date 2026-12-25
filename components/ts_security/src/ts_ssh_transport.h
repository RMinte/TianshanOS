#pragma once

#include "ts_ssh_client.h"

void ts_ssh_operation_begin(ts_ssh_session_t session);
bool ts_ssh_operation_expired(ts_ssh_session_t session);
int ts_ssh_wait_socket(ts_ssh_session_t session);

#include "ts_ssh_hosts_config.h"
bool ts_ssh_prepare_watch(ts_ssh_session_t session, const ts_ssh_host_config_t *host,
                          ts_ssh_origin_t source, const char *key,
                          bool (*cancelled)(void *), void *context);
