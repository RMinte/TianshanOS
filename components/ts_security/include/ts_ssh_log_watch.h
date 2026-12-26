/**
 * @file ts_ssh_log_watch.h
 * @brief SSH Service Log Watcher
 *
 * 监测 nohup SSH 命令的日志文件，检测服务就绪状态。
 * 
 * 工作原理：
 * 1. nohup 命令执行后，启动后台 FreeRTOS 任务
 * 2. 定期通过 SSH 使用 grep 搜索日志文件中的模式
 * 3. 匹配 ready_pattern → 设置 ${var_name}.status = "ready"
 * 4. 匹配 fail_pattern → 设置 ${var_name}.status = "failed"
 * 5. 超时未匹配 → 设置 ${var_name}.status = "timeout"
 * 6. 任务自动停止，避免资源浪费
 * 
 * 使用场景：
 * - 启动远程服务后等待服务就绪（如 "Application startup complete."）
 * - WebUI 规则引擎根据 status 变量判断下一步动作
 * - 快捷按钮显示服务状态（启动中/就绪/超时/失败）
 *
 * @author TianShanOS Team
 * @version 1.1.0
 */

#ifndef TS_SSH_LOG_WATCH_H
#define TS_SSH_LOG_WATCH_H

#include "esp_err.h"
#include "ts_ssh_client.h"
#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/*===========================================================================*/
/*                              Types                                         */
/*===========================================================================*/

/**
 * @brief 日志监测配置
 */
typedef struct {
    ts_ssh_origin_t source;
    uint32_t run_generation;
    char run_id[32];                 /**< Independent persisted run identity */
    char ready_pattern[128];         /**< 就绪匹配模式 */
    char fail_pattern[128];          /**< 失败匹配模式（可选） */
    uint16_t timeout_sec;            /**< 超时时间（秒） */
    uint16_t check_interval_ms;      /**< 检测间隔（毫秒） */
} ts_ssh_log_watch_config_t;

esp_err_t ts_ssh_log_watch_init(void);
/* Offer the verified launch session and its borrowed key as a pair.
 * Both pointers are cleared on transfer. Otherwise caller retains both. */
esp_err_t ts_ssh_log_watch_start_with_session(const ts_ssh_log_watch_config_t *cfg,
                                              ts_ssh_session_t *session, char **key);
esp_err_t ts_ssh_log_watch_cancel_run(const char *run_id);

#ifdef __cplusplus
}
#endif

#endif // TS_SSH_LOG_WATCH_H
