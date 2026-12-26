/**
 * @file ts_scp.c
 * @brief SCP Client implementation using libssh2
 *
 * SCP（安全复制协议）实现，用于简单的单文件传输。
 * 如需目录操作或复杂文件管理，请使用 SFTP。
 * 
 * 传输缓冲区优先分配到 PSRAM
 */

#include "ts_maintenance.h"
#include "ts_storage.h"
#include "ts_stdio.h"
#include "ts_scp.h"
#include "ts_ssh_transport.h"
#include "ts_core.h"  /* TS_MALLOC_PSRAM */
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#include <libssh2.h>

#include <sys/stat.h>
#include <stdlib.h>
#include <stdio.h>

static const char *TAG = "ts_scp";

/* 传输缓冲区大小 */
#define SCP_BUFFER_SIZE    (4 * 1024)  /* 4KB */
#define SCP_MAX_FILE_SIZE  (10 * 1024 * 1024)  /* 10MB 默认最大 */

/* ============================================================================
 * 外部声明 - 来自 ts_ssh_client.c
 * ============================================================================ */

extern LIBSSH2_SESSION *ts_ssh_get_libssh2_session(ts_ssh_session_t session);

/* Only a completed transfer can finish a normal channel close. On failure
 * the session owns every pending request, including a half-open channel. */
static esp_err_t scp_finish(ts_ssh_session_t ssh, LIBSSH2_CHANNEL *channel, esp_err_t result)
{
    if (result == ESP_OK) {
        int rc;
        while ((rc = libssh2_channel_free(channel)) == LIBSSH2_ERROR_EAGAIN) {
            if (ts_ssh_wait_socket(ssh) < 0) break;
        }
        if (rc == 0) return ESP_OK;
        result = ts_ssh_operation_expired(ssh) ? ESP_ERR_TIMEOUT : ESP_FAIL;
    }
    ts_ssh_disconnect(ssh);
    return result;
}

/* ============================================================================
 * SCP 传输函数
 * ============================================================================ */

esp_err_t ts_scp_send(ts_ssh_session_t ssh_session, const char *local_path,
                       const char *remote_path, int mode,
                       ts_scp_progress_cb_t progress_cb, void *user_data)
{
    if (ts_maintenance_locked()) return ESP_ERR_NOT_ALLOWED;
    if (!ssh_session || !local_path || !remote_path) {
        return ESP_ERR_INVALID_ARG;
    }
    
    /* 检查 SSH 会话状态 */
    if (ts_ssh_get_state(ssh_session) != TS_SSH_STATE_CONNECTED) {
        ESP_LOGE(TAG, "SSH session not connected");
        return ESP_ERR_INVALID_STATE;
    }
    
    LIBSSH2_SESSION *session = ts_ssh_get_libssh2_session(ssh_session);
    if (!session) {
        return ESP_ERR_INVALID_STATE;
    }
    
    esp_err_t ret = ESP_FAIL;
    LIBSSH2_CHANNEL *channel = NULL;
    FILE *local_file = NULL;
    uint8_t *buffer = NULL;
    
    /* 打开本地文件 */
    local_file = fopen(local_path, "rb");
    if (!local_file) {
        ESP_LOGE(TAG, "Failed to open local file: %s", local_path);
        return ESP_FAIL;
    }
    
    /* 获取文件大小 */
    fseek(local_file, 0, SEEK_END);
    size_t file_size = ftell(local_file);
    fseek(local_file, 0, SEEK_SET);
    
    ESP_LOGI(TAG, "SCP send: %s (%zu bytes) -> %s", local_path, file_size, remote_path);
    
    /* 默认权限 */
    if (mode == 0) {
        mode = 0644;
    }
    
    /* 启动 SCP 发送 */
    ts_ssh_operation_begin(ssh_session);
    while (1) {
        channel = libssh2_scp_send(session, remote_path, mode, file_size);
        if (channel) {
            break;
        }
        
        int err = libssh2_session_last_errno(session);
        if (err == LIBSSH2_ERROR_EAGAIN) {
            if (ts_ssh_wait_socket(ssh_session) < 0) { ret = ESP_ERR_TIMEOUT; goto cleanup; }
            continue;
        }
        
        char *errmsg;
        libssh2_session_last_error(session, &errmsg, NULL, 0);
        ESP_LOGE(TAG, "Failed to initiate SCP send: %s", errmsg);
        ret = ESP_FAIL;
        goto cleanup;
    }
    
    /* 分配传输缓冲区 */
    buffer = TS_MALLOC_PSRAM(SCP_BUFFER_SIZE);
    if (!buffer) {
        ret = ESP_ERR_NO_MEM;
        goto cleanup;
    }
    
    /* 传输数据 */
    size_t transferred = 0;
    while (transferred < file_size) {
        size_t to_read = (file_size - transferred > SCP_BUFFER_SIZE) ? 
                          SCP_BUFFER_SIZE : (file_size - transferred);
        
        size_t bytes_read = fread(buffer, 1, to_read, local_file);
        if (bytes_read == 0) {
            if (ferror(local_file)) {
                ESP_LOGE(TAG, "Local read error");
                ret = ESP_FAIL;
                goto cleanup;
            }
            break;
        }
        
        /* 写入 SCP 通道 */
        char *ptr = (char *)buffer;
        size_t remaining = bytes_read;
        
        while (remaining > 0) {
            if (ts_ssh_operation_expired(ssh_session)) { ret = ESP_ERR_TIMEOUT; goto cleanup; }
            ssize_t rc = libssh2_channel_write(channel, ptr, remaining);
            
            if (rc > 0) {
                ptr += rc;
                remaining -= rc;
                transferred += rc;
                ts_ssh_operation_begin(ssh_session);
            } else if (rc == LIBSSH2_ERROR_EAGAIN) {
                if (ts_ssh_wait_socket(ssh_session) < 0) { ret = ESP_ERR_TIMEOUT; goto cleanup; }
                continue;
            } else {
                ESP_LOGE(TAG, "SCP write error: %zd", rc);
                ret = ESP_FAIL;
                goto cleanup;
            }
        }
        
        if (progress_cb) {
            progress_cb(transferred, file_size, user_data);
        }
        
        taskYIELD();
    }
    
    /* 发送 EOF */
    while (1) {
        int rc = libssh2_channel_send_eof(channel);
        if (rc == 0) {
            break;
        } else if (rc == LIBSSH2_ERROR_EAGAIN) {
            if (ts_ssh_wait_socket(ssh_session) < 0) { ret = ESP_ERR_TIMEOUT; goto cleanup; }
            continue;
        } else {
            ESP_LOGW(TAG, "Failed to send EOF: %d", rc);
            goto cleanup;
        }
    }
    
    /* 等待 EOF 确认 */
    while (1) {
        int rc = libssh2_channel_wait_eof(channel);
        if (rc == 0) {
            break;
        } else if (rc == LIBSSH2_ERROR_EAGAIN) {
            if (ts_ssh_wait_socket(ssh_session) < 0) { ret = ESP_ERR_TIMEOUT; goto cleanup; }
            continue;
        } else {
            goto cleanup;
        }
    }
    
    ESP_LOGI(TAG, "SCP send complete: %zu bytes transferred", transferred);
    ret = ESP_OK;
    
cleanup:
    if (buffer) free(buffer);
    if (local_file) fclose(local_file);
    return scp_finish(ssh_session, channel, ret);
}

esp_err_t ts_scp_recv(ts_ssh_session_t ssh_session, const char *remote_path,
                       const char *local_path, ts_scp_progress_cb_t progress_cb,
                       void *user_data)
{
    if (ts_maintenance_locked()) return ESP_ERR_NOT_ALLOWED;
    if (!ssh_session || !remote_path || !local_path) {
        return ESP_ERR_INVALID_ARG;
    }
    
    /* 检查 SSH 会话状态 */
    if (ts_ssh_get_state(ssh_session) != TS_SSH_STATE_CONNECTED) {
        ESP_LOGE(TAG, "SSH session not connected");
        return ESP_ERR_INVALID_STATE;
    }
    
    LIBSSH2_SESSION *session = ts_ssh_get_libssh2_session(ssh_session);
    if (!session) {
        return ESP_ERR_INVALID_STATE;
    }
    
    esp_err_t ret = ts_storage_check_write_path(local_path, false);
    if (ret != ESP_OK) return ret;
    LIBSSH2_CHANNEL *channel = NULL;
    FILE *local_file = NULL;
    uint8_t *buffer = NULL;
    libssh2_uint64_t transferred = 0;
    libssh2_struct_stat fileinfo;
    
    /* 启动 SCP 接收 */
    ts_ssh_operation_begin(ssh_session);
    while (1) {
        channel = libssh2_scp_recv2(session, remote_path, &fileinfo);
        if (channel) {
            break;
        }
        
        int err = libssh2_session_last_errno(session);
        if (err == LIBSSH2_ERROR_EAGAIN) {
            if (ts_ssh_wait_socket(ssh_session) < 0) { ret = ESP_ERR_TIMEOUT; goto cleanup; }
            continue;
        }
        
        char *errmsg;
        libssh2_session_last_error(session, &errmsg, NULL, 0);
        ESP_LOGE(TAG, "Failed to initiate SCP recv: %s", errmsg);
        ret = ESP_FAIL;
        goto cleanup;
    }
    
    libssh2_uint64_t file_size = fileinfo.st_size;
    ESP_LOGI(TAG, "SCP recv: %s (%llu bytes) -> %s", 
             remote_path, (unsigned long long)file_size, local_path);
    
    /* 打开本地文件 */
    ret = ts_storage_open_write(local_path, &local_file);
    if (ret != ESP_OK) goto cleanup;

    /* 分配传输缓冲区 */
    buffer = TS_MALLOC_PSRAM(SCP_BUFFER_SIZE);
    if (!buffer) {
        ret = ESP_ERR_NO_MEM;
        goto cleanup;
    }
    
    /* 接收数据 */
    while (transferred < file_size) {
        if (ts_ssh_operation_expired(ssh_session)) { ret = ESP_ERR_TIMEOUT; goto cleanup; }
        size_t to_recv = ((file_size - transferred) > SCP_BUFFER_SIZE) ?
                          SCP_BUFFER_SIZE : (size_t)(file_size - transferred);
        
        ssize_t rc = libssh2_channel_read(channel, (char *)buffer, to_recv);
        
        if (rc > 0) {
            size_t written = fwrite(buffer, 1, rc, local_file);
            if (written != (size_t)rc) {
                ESP_LOGE(TAG, "Local write error");
                ret = ESP_FAIL;
                goto cleanup;
            }
            
            transferred += rc;
            ts_ssh_operation_begin(ssh_session);

            if (progress_cb) {
                progress_cb(transferred, file_size, user_data);
            }
        } else if (rc == LIBSSH2_ERROR_EAGAIN) {
            if (ts_ssh_wait_socket(ssh_session) < 0) { ret = ESP_ERR_TIMEOUT; goto cleanup; }
            continue;
        } else if (rc == 0) {
            ESP_LOGE(TAG, "SCP recv ended early: %llu of %llu bytes",
                     (unsigned long long)transferred, (unsigned long long)file_size);
            ret = ESP_FAIL;
            goto cleanup;
        } else {
            ESP_LOGE(TAG, "SCP read error: %zd", rc);
            ret = ESP_FAIL;
            goto cleanup;
        }
        
        taskYIELD();
    }

    ret = ESP_OK;

cleanup:
    if (buffer) free(buffer);
    if (local_file && ts_fclose_write(local_file) != 0 && ret == ESP_OK) ret = ESP_FAIL;
    ret = scp_finish(ssh_session, channel, ret);
    if (ret == ESP_OK)
        ESP_LOGI(TAG, "SCP recv complete: %llu bytes transferred", (unsigned long long)transferred);
    return ret;
}

static bool scp_write_buffer(ts_ssh_session_t ssh_session, LIBSSH2_CHANNEL *channel,
                             const char *data, size_t size)
{
    while (size > 0) {
        if (ts_ssh_operation_expired(ssh_session)) return false;
        ssize_t written = libssh2_channel_write(channel, data, size);
        if (written == LIBSSH2_ERROR_EAGAIN || written == 0) {
            if (ts_ssh_wait_socket(ssh_session) < 0) return false;
        } else if (written < 0) {
            ESP_LOGE(TAG, "SCP write error: %zd", written);
            return false;
        } else {
            data += written;
            size -= written;
        }
    }
    return true;
}

esp_err_t ts_scp_send_buffer(ts_ssh_session_t ssh_session, const uint8_t *buffer,
                              size_t size, const char *remote_path, int mode)
{
    if (ts_maintenance_locked()) return ESP_ERR_NOT_ALLOWED;
    if (!ssh_session || !buffer || !remote_path) {
        return ESP_ERR_INVALID_ARG;
    }
    
    /* 检查 SSH 会话状态 */
    if (ts_ssh_get_state(ssh_session) != TS_SSH_STATE_CONNECTED) {
        return ESP_ERR_INVALID_STATE;
    }
    
    LIBSSH2_SESSION *session = ts_ssh_get_libssh2_session(ssh_session);
    if (!session) {
        return ESP_ERR_INVALID_STATE;
    }
    
    esp_err_t ret = ESP_FAIL;
    LIBSSH2_CHANNEL *channel = NULL;
    
    if (mode == 0) {
        mode = 0644;
    }
    
    ESP_LOGI(TAG, "SCP send buffer: %zu bytes -> %s", size, remote_path);
    ts_ssh_operation_begin(ssh_session);
    
    /* 启动 SCP 发送 */
    while (!ts_ssh_operation_expired(ssh_session)) {
        channel = libssh2_scp_send(session, remote_path, mode, size);
        if (channel) {
            break;
        }
        
        int err = libssh2_session_last_errno(session);
        if (err == LIBSSH2_ERROR_EAGAIN) {
            if (ts_ssh_wait_socket(ssh_session) < 0) goto failed;
            continue;
        }
        
        char *errmsg;
        libssh2_session_last_error(session, &errmsg, NULL, 0);
        ESP_LOGE(TAG, "Failed to initiate SCP send: %s", errmsg);
        goto failed;
    }
    if (!channel) goto failed;
    
    // The SCP protocol uses a zero byte after the file and a zero reply from
    // the receiver before either side closes the SSH channel.
    if (!scp_write_buffer(ssh_session, channel, (const char *)buffer, size) ||
        !scp_write_buffer(ssh_session, channel, "", 1)) goto failed;
    char ack;
    ssize_t received;
    for (;;) {
        if (ts_ssh_operation_expired(ssh_session)) goto failed;
        received = libssh2_channel_read(channel, &ack, 1);
        if (received != LIBSSH2_ERROR_EAGAIN &&
            (received != 0 || libssh2_channel_eof(channel))) break;
        if (ts_ssh_wait_socket(ssh_session) < 0) goto failed;
    }
    if (received != 1 || ack != '\0') goto failed;
    
    /* 发送 EOF */
    int (*const finish[])(LIBSSH2_CHANNEL *) = {
        libssh2_channel_send_eof,
        libssh2_channel_wait_eof,
        libssh2_channel_close,
    };
    for (size_t i = 0; i < sizeof(finish) / sizeof(finish[0]); i++) {
        int rc;
        do {
            if (ts_ssh_operation_expired(ssh_session)) goto failed;
            rc = finish[i](channel);
            if (rc == LIBSSH2_ERROR_EAGAIN && ts_ssh_wait_socket(ssh_session) < 0) goto failed;
        } while (rc == LIBSSH2_ERROR_EAGAIN);
        if (rc != 0) goto failed;
    }

    int exit_status = libssh2_channel_get_exit_status(channel);
    if (libssh2_channel_free(channel) != 0 || exit_status != 0) goto failed;
    ESP_LOGI(TAG, "SCP send buffer complete");
    return ESP_OK;

failed:
    if (ts_ssh_operation_expired(ssh_session)) ret = ESP_ERR_TIMEOUT;
    // Close the transport as a unit when channel teardown cannot be trusted.
    ts_ssh_disconnect(ssh_session);
    return ret;
}

esp_err_t ts_scp_recv_buffer(ts_ssh_session_t ssh_session, const char *remote_path,
                              uint8_t **buffer, size_t *size, size_t max_size)
{
    if (ts_maintenance_locked()) return ESP_ERR_NOT_ALLOWED;
    if (!ssh_session || !remote_path || !buffer || !size) {
        return ESP_ERR_INVALID_ARG;
    }
    
    *buffer = NULL;
    *size = 0;
    
    /* 检查 SSH 会话状态 */
    if (ts_ssh_get_state(ssh_session) != TS_SSH_STATE_CONNECTED) {
        return ESP_ERR_INVALID_STATE;
    }
    
    LIBSSH2_SESSION *session = ts_ssh_get_libssh2_session(ssh_session);
    if (!session) {
        return ESP_ERR_INVALID_STATE;
    }
    
    if (max_size == 0) {
        max_size = SCP_MAX_FILE_SIZE;
    }
    
    esp_err_t ret = ESP_FAIL;
    LIBSSH2_CHANNEL *channel = NULL;
    uint8_t *buf = NULL;
    size_t received = 0;
    libssh2_struct_stat fileinfo;
    
    /* 启动 SCP 接收 */
    ts_ssh_operation_begin(ssh_session);
    while (1) {
        channel = libssh2_scp_recv2(session, remote_path, &fileinfo);
        if (channel) {
            break;
        }
        
        int err = libssh2_session_last_errno(session);
        if (err == LIBSSH2_ERROR_EAGAIN) {
            if (ts_ssh_wait_socket(ssh_session) < 0) { ret = ESP_ERR_TIMEOUT; goto cleanup; }
            continue;
        }
        
        char *errmsg;
        libssh2_session_last_error(session, &errmsg, NULL, 0);
        ESP_LOGE(TAG, "Failed to initiate SCP recv: %s", errmsg);
        ret = ESP_FAIL;
        goto cleanup;
    }
    
    libssh2_uint64_t file_size = fileinfo.st_size;
    
    if (file_size > max_size) {
        ESP_LOGE(TAG, "File too large: %llu > %zu", 
                 (unsigned long long)file_size, max_size);
        ret = ESP_ERR_INVALID_SIZE;
        goto cleanup;
    }
    
    ESP_LOGI(TAG, "SCP recv to buffer: %s (%llu bytes)", 
             remote_path, (unsigned long long)file_size);
    
    /* 分配缓冲区 */
    buf = TS_MALLOC_PSRAM((size_t)file_size);
    if (!buf) {
        ret = ESP_ERR_NO_MEM;
        goto cleanup;
    }
    
    /* 接收数据 */
    while (received < file_size) {
        if (ts_ssh_operation_expired(ssh_session)) { ret = ESP_ERR_TIMEOUT; goto cleanup; }
        ssize_t rc = libssh2_channel_read(channel, (char *)buf + received, 
                                          (size_t)(file_size - received));
        
        if (rc > 0) {
            received += rc;
            ts_ssh_operation_begin(ssh_session);
        } else if (rc == LIBSSH2_ERROR_EAGAIN) {
            if (ts_ssh_wait_socket(ssh_session) < 0) { ret = ESP_ERR_TIMEOUT; goto cleanup; }
            continue;
        } else {
            ESP_LOGE(TAG, "SCP read error: %zd", rc);
            ret = ESP_FAIL;
            goto cleanup;
        }
    }
    
    ret = ESP_OK;
    
cleanup:
    ret = scp_finish(ssh_session, channel, ret);
    if (ret == ESP_OK) {
        *buffer = buf;
        *size = received;
    } else {
        free(buf);
    }
    return ret;
}
