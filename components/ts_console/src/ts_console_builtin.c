/**
 * @file ts_console_builtin.c
 * @brief Built-in Console Commands
 * 
 * @author TianShanOS Team
 * @version 1.0.0
 * @date 2026-01-15
 */

#include "ts_console.h"
#include "argtable3/argtable3.h"
#include "ts_ota.h"
#include "ts_i18n.h"
#include "ts_log.h"
#include "esp_system.h"
#include "esp_chip_info.h"
#include "esp_flash.h"
#include "esp_heap_caps.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <string.h>
#include <stdio.h>

/* PSRAM 优先分配宏 */
#define TS_BUILTIN_MALLOC(size) ({ void *p = heap_caps_malloc((size), MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT); p ? p : malloc(size); })

#define TAG "console_builtin"

/*===========================================================================*/
/*                          Command: help                                     */
/*===========================================================================*/

/* The SDK also owns commands without a ts_console category. Keep their
 * display order independent of registration order. NULL names start a group.
 * Only dispatch handlers with an actual help branch (never execute reboot). */
static const struct {
    const char *name, *en, *zh;
    bool has_help;
} console_help[] = {
    {NULL, "Remote access and transfers", "远程与传输", false},
    {"ssh", "Open a shell, run a command or forward a port", "登录远端、执行命令或转发端口", true},
    {"scp", "Upload or download one file", "上传或下载单个文件", true},
    {"sftp", "List, transfer and manage remote files", "列出、传输和管理远端文件", true},
    {"ssh-keygen", "Generate a key pair", "生成密钥对", true},
    {"ssh-copy-id", "Install a public key on a host", "将公钥部署到远端主机", true},
    {"key", "Manage stored keys", "管理已存储的密钥", true},
    {"hosts", "Inspect host fingerprints and deployments", "查看主机指纹与部署记录", true},

    {NULL, "Files and utilities", "文件与常用", false},
    {"ls", "List files", "列出文件", true},
    {"cat", "Print a file", "显示文件内容", true},
    {"cd", "Change directory (cd path)", "切换目录（cd 路径）", false},
    {"pwd", "Show current directory", "显示当前目录", false},
    {"mkdir", "Create a directory", "创建目录", true},
    {"rm", "Remove files or directories", "删除文件或目录", true},
    {"cp", "Copy a file", "复制文件", true},
    {"mv", "Move or rename a file", "移动文件或改名", true},
    {"hexdump", "Show file bytes in hex", "以十六进制查看文件", true},
    {"ps", "List FreeRTOS tasks", "查看 FreeRTOS 任务", true},
    {"tasks", "List running tasks and stack space", "查看任务与栈空间", false},
    {"df", "Show disk space", "查看磁盘空间", true},
    {"storage", "Inspect and manage storage", "查看和管理存储设备", true},
    {"free", "Show available memory", "查看可用内存", false},
    {"ip", "Show addresses (ip addr show)", "查看网络地址（ip addr show）", true},
    {"ifconfig", "Show interface status", "查看网络接口状态", true},
    {"uptime", "Show time since boot", "查看启动后运行时长", true},
    {"uname", "Show firmware and chip information", "查看固件和芯片信息", true},
    {"clear", "Clear the terminal", "清屏", false},
    {"echo", "Print text (echo text)", "输出文字（echo 内容）", false},
    {"help", "Show commands or help <command>", "列出命令或输入 help <命令>", false},

    {NULL, "System and network", "系统与网络", false},
    {"system", "System controls (reboot / sysinfo / version)", "系统管理（reboot / sysinfo / version）", true},
    {"reboot", "Restart the device immediately", "立即重启设备", false},
    {"sysinfo", "Show chip and memory details", "查看芯片与内存信息", false},
    {"version", "Show firmware and SDK versions", "查看固件与 SDK 版本", false},
    {"service", "Manage services", "管理服务", true},
    {"config", "Manage configuration", "管理配置", true},
    {"net", "View or change network settings", "查看或修改网络配置", true},
    {"wifi", "Manage Wi-Fi", "管理 Wi-Fi", true},
    {"dhcp", "Manage the DHCP server", "管理 DHCP 服务", true},
    {"nat", "Manage the NAT gateway", "管理 NAT 网关", true},
    {"ota", "Update or roll back firmware", "更新或回滚固件", true},
    {"log", "Set log level (log -l level [-t tag])", "设置日志级别（log -l 级别 [-t 标签]）", false},
    {"lang", "Select console language (lang en or lang zh-cn)", "选择控制台语言（lang en 或 lang zh-cn）", false},

    {NULL, "Hardware and devices", "硬件与设备", false},
    {"fan", "Monitor and control fans", "监控和控制风扇", true},
    {"temp", "Configure temperature sources", "配置温度源", true},
    {"led", "Control lights and matrix display", "控制灯光与点阵显示", true},
    {"power", "Inspect power and voltage", "查看功耗和电压", true},
    {"voltprot", "Configure voltage protection", "配置电压保护", true},
    {"gpio", "Inspect or control GPIO pins", "查看或控制 GPIO 引脚", true},
    {"device", "Manage attached devices", "管理连接的设备", true},
    {"monitor", "Monitor compute devices", "监控算力设备", true},
    {"auto", "Manage automation rules", "管理自动化规则", true}
};

static int cmd_help(int argc, char **argv)
{
    bool zh = ts_i18n_get_language() == TS_LANG_ZH_CN;
    if (argc > 2) {
        ts_console_printf("%s\n", TS_STR(TS_STR_HELP_USE_CMD));
        return 1;
    }
    const char *query = argc == 2 ? argv[1] : NULL;
    if (query && (!strcmp(query,"--help") || !strcmp(query,"-h"))) query = "help";
    for (size_t i = 0; i < sizeof(console_help)/sizeof(console_help[0]); ++i) {
        const char *name = console_help[i].name;
        const char *text = zh ? console_help[i].zh : console_help[i].en;
        if (!name) {
            if (!query) ts_console_printf("\n[%s]\n", text);
            continue;
        }
        if (query && strcmp(query, name)) continue;
        if (query && console_help[i].has_help) {
            char line[TS_CONSOLE_MAX_CMD_NAME + 8];
            snprintf(line, sizeof(line), "%s --help", name);
            ts_cmd_result_t result = {0};
            return ts_console_exec(line, &result) == ESP_OK ? result.code : 1;
        }
        ts_console_printf("  %-13s %s\n", name, text);
        if (query) return 0;
    }
    if (query) {
        ts_console_printf(zh ? "未知命令 %s，请输入 help 查看列表。\n" :
                              "Unknown command %s. Type help to list commands.\n", query);
        return 1;
    }
    ts_console_printf("\n%s\n", TS_STR(TS_STR_HELP_USE_CMD));
    return 0;
}

/*===========================================================================*/
/*                          Command: version                                  */
/*===========================================================================*/

static int cmd_version(int argc, char **argv)
{
    ts_console_printf("\nTianShanOS\n");
    ts_console_printf("Version: %d.%d.%d\n", 
                      TS_CONSOLE_VERSION_MAJOR,
                      TS_CONSOLE_VERSION_MINOR, 
                      TS_CONSOLE_VERSION_PATCH);
    ts_console_printf("Build: %s %s\n", __DATE__, __TIME__);
    ts_console_printf("IDF: %s\n\n", esp_get_idf_version());
    
    return 0;
}

/*===========================================================================*/
/*                          Command: sysinfo                                  */
/*===========================================================================*/

static int cmd_sysinfo(int argc, char **argv)
{
    esp_chip_info_t chip_info;
    esp_chip_info(&chip_info);
    
    ts_console_printf("\nSystem Information\n");
    ts_console_printf("==================\n\n");
    
    /* Chip info */
    ts_console_printf("Chip Model:    ");
    switch (chip_info.model) {
        case CHIP_ESP32:   ts_console_printf("ESP32\n"); break;
        case CHIP_ESP32S2: ts_console_printf("ESP32-S2\n"); break;
        case CHIP_ESP32S3: ts_console_printf("ESP32-S3\n"); break;
        case CHIP_ESP32C3: ts_console_printf("ESP32-C3\n"); break;
        case CHIP_ESP32C2: ts_console_printf("ESP32-C2\n"); break;
        case CHIP_ESP32C6: ts_console_printf("ESP32-C6\n"); break;
        case CHIP_ESP32H2: ts_console_printf("ESP32-H2\n"); break;
        default:          ts_console_printf("Unknown\n"); break;
    }
    
    ts_console_printf("Cores:         %d\n", chip_info.cores);
    ts_console_printf("Revision:      %d.%d\n", 
                      chip_info.revision / 100, 
                      chip_info.revision % 100);
    
    /* Features */
    ts_console_printf("Features:     ");
    if (chip_info.features & CHIP_FEATURE_WIFI_BGN) ts_console_printf(" WiFi");
    if (chip_info.features & CHIP_FEATURE_BT) ts_console_printf(" BT");
    if (chip_info.features & CHIP_FEATURE_BLE) ts_console_printf(" BLE");
    if (chip_info.features & CHIP_FEATURE_EMB_FLASH) ts_console_printf(" Flash");
    if (chip_info.features & CHIP_FEATURE_EMB_PSRAM) ts_console_printf(" PSRAM");
    ts_console_printf("\n");
    
    /* Flash */
    uint32_t flash_size;
    if (esp_flash_get_size(NULL, &flash_size) == ESP_OK) {
        ts_console_printf("Flash Size:    %lu MB\n", flash_size / (1024 * 1024));
    }
    
    /* Memory */
    ts_console_printf("\nMemory Usage\n");
    ts_console_printf("------------\n");
    ts_console_printf("Free heap:     %lu bytes\n", esp_get_free_heap_size());
    ts_console_printf("Min free heap: %lu bytes\n", esp_get_minimum_free_heap_size());
    
    multi_heap_info_t heap_info;
    heap_caps_get_info(&heap_info, MALLOC_CAP_INTERNAL);
    ts_console_printf("Internal free: %u bytes\n", heap_info.total_free_bytes);
    
    heap_caps_get_info(&heap_info, MALLOC_CAP_SPIRAM);
    if (heap_info.total_free_bytes > 0) {
        ts_console_printf("PSRAM free:    %u bytes\n", heap_info.total_free_bytes);
    }
    
    /* Uptime */
    int64_t uptime = esp_timer_get_time() / 1000000;
    int hours = uptime / 3600;
    int mins = (uptime % 3600) / 60;
    int secs = uptime % 60;
    ts_console_printf("\nUptime:        %02d:%02d:%02d\n\n", hours, mins, secs);
    
    return 0;
}

/*===========================================================================*/
/*                          Command: tasks                                    */
/*===========================================================================*/

static int cmd_tasks(int argc, char **argv)
{
    ts_console_printf("\nTask List\n");
    ts_console_printf("=========\n\n");
    
#if configUSE_TRACE_FACILITY
    TaskStatus_t *task_array;
    UBaseType_t task_count = uxTaskGetNumberOfTasks();
    
    task_array = TS_BUILTIN_MALLOC(task_count * sizeof(TaskStatus_t));
    if (task_array == NULL) {
        ts_console_error("Failed to allocate memory\n");
        return 1;
    }
    
    uint32_t total_runtime;
    task_count = uxTaskGetSystemState(task_array, task_count, &total_runtime);
    
    ts_console_printf("%-16s %5s %5s %5s %10s\n", 
                      "Name", "Prio", "State", "Stack", "Core");
    ts_console_printf("------------------------------------------------\n");
    
    for (int i = 0; i < task_count; i++) {
        char state;
        switch (task_array[i].eCurrentState) {
            case eRunning:   state = 'X'; break;
            case eReady:     state = 'R'; break;
            case eBlocked:   state = 'B'; break;
            case eSuspended: state = 'S'; break;
            case eDeleted:   state = 'D'; break;
            default:         state = '?'; break;
        }
        
        ts_console_printf("%-16s %5d %5c %5lu\n",
                          task_array[i].pcTaskName,
                          task_array[i].uxCurrentPriority,
                          state,
                          task_array[i].usStackHighWaterMark);
    }
    
    free(task_array);
    ts_console_printf("\nTotal tasks: %d\n\n", task_count);
#else
    ts_console_printf("Task stats not available (enable configUSE_TRACE_FACILITY)\n\n");
#endif
    
    return 0;
}

/*===========================================================================*/
/*                          Command: free                                     */
/*===========================================================================*/

static int cmd_free(int argc, char **argv)
{
    ts_console_printf("\nMemory Information\n");
    ts_console_printf("==================\n\n");
    
    multi_heap_info_t info;
    
    /* Internal memory */
    heap_caps_get_info(&info, MALLOC_CAP_INTERNAL);
    ts_console_printf("Internal Memory:\n");
    ts_console_printf("  Total:          %u bytes\n", 
                      info.total_free_bytes + info.total_allocated_bytes);
    ts_console_printf("  Free:           %u bytes\n", info.total_free_bytes);
    ts_console_printf("  Allocated:      %u bytes\n", info.total_allocated_bytes);
    ts_console_printf("  Largest block:  %u bytes\n", info.largest_free_block);
    
    /* PSRAM */
    heap_caps_get_info(&info, MALLOC_CAP_SPIRAM);
    if (info.total_free_bytes > 0 || info.total_allocated_bytes > 0) {
        ts_console_printf("\nPSRAM:\n");
        ts_console_printf("  Total:          %u bytes\n", 
                          info.total_free_bytes + info.total_allocated_bytes);
        ts_console_printf("  Free:           %u bytes\n", info.total_free_bytes);
        ts_console_printf("  Allocated:      %u bytes\n", info.total_allocated_bytes);
        ts_console_printf("  Largest block:  %u bytes\n", info.largest_free_block);
    }
    
    ts_console_printf("\n");
    return 0;
}

/*===========================================================================*/
/*                          Command: reboot                                   */
/*===========================================================================*/

static int cmd_reboot(int argc, char **argv)
{
    ts_console_printf("Rebooting...\n");
    vTaskDelay(pdMS_TO_TICKS(100));
    esp_restart();
    return 0;
}

/*===========================================================================*/
/*                          Command: clear                                    */
/*===========================================================================*/

static int cmd_clear(int argc, char **argv)
{
    /* ANSI escape code to clear screen */
    ts_console_printf("\033[2J\033[H");
    return 0;
}

/*===========================================================================*/
/*                          Command: echo                                     */
/*===========================================================================*/

static int cmd_echo(int argc, char **argv)
{
    for (int i = 1; i < argc; i++) {
        ts_console_printf("%s%s", argv[i], (i < argc - 1) ? " " : "");
    }
    ts_console_printf("\n");
    return 0;
}

/*===========================================================================*/
/*                          Command: lang                                     */
/*===========================================================================*/

static struct {
    struct arg_str *lang;
    struct arg_lit *list;
    struct arg_end *end;
} s_lang_args;

static int cmd_lang(int argc, char **argv)
{
    int nerrors = arg_parse(argc, argv, (void **)&s_lang_args);
    if (nerrors != 0) {
        arg_print_errors(stderr, s_lang_args.end, argv[0]);
        return 1;
    }
    
    /* List available languages */
    if (s_lang_args.list->count > 0) {
        ts_console_printf("\nAvailable languages:\n");
        ts_console_printf("  en     - %s\n", ts_i18n_get_language_name(TS_LANG_EN));
        ts_console_printf("  zh-cn  - %s\n", ts_i18n_get_language_name(TS_LANG_ZH_CN));
        ts_console_printf("\nCurrent: %s\n\n", ts_i18n_get_language_name(ts_i18n_get_language()));
        return 0;
    }
    
    /* Set language */
    if (s_lang_args.lang->count > 0) {
        const char *lang_str = s_lang_args.lang->sval[0];
        ts_language_t lang;
        
        if (strcmp(lang_str, "en") == 0) lang = TS_LANG_EN;
        else if (strcmp(lang_str, "zh-cn") == 0 || strcmp(lang_str, "zh") == 0) lang = TS_LANG_ZH_CN;
        else {
            ts_console_error("Unknown language: %s\n", lang_str);
            ts_console_printf("Use 'lang -l' to list available languages\n");
            return 1;
        }
        
        ts_i18n_set_language(lang);
        ts_console_success("Language set to: %s\n", ts_i18n_get_language_name(lang));
        ts_console_printf("%s\n", TS_STR(TS_STR_WELCOME));
    } else {
        /* Show current language */
        ts_console_printf("Current language: %s\n", ts_i18n_get_language_name(ts_i18n_get_language()));
        ts_console_printf("Use 'lang -l' to list available languages\n");
    }
    
    return 0;
}

/*===========================================================================*/
/*                          Command: log                                      */
/*===========================================================================*/

static struct {
    struct arg_str *level;
    struct arg_str *tag;
    struct arg_end *end;
} s_log_args;

static int cmd_log(int argc, char **argv)
{
    int nerrors = arg_parse(argc, argv, (void **)&s_log_args);
    if (nerrors != 0) {
        arg_print_errors(stderr, s_log_args.end, argv[0]);
        return 1;
    }
    
    if (s_log_args.level->count > 0) {
        const char *level_str = s_log_args.level->sval[0];
        ts_log_level_t level;
        
        if (strcmp(level_str, "none") == 0) level = TS_LOG_NONE;
        else if (strcmp(level_str, "error") == 0) level = TS_LOG_ERROR;
        else if (strcmp(level_str, "warn") == 0) level = TS_LOG_WARN;
        else if (strcmp(level_str, "info") == 0) level = TS_LOG_INFO;
        else if (strcmp(level_str, "debug") == 0) level = TS_LOG_DEBUG;
        else if (strcmp(level_str, "verbose") == 0) level = TS_LOG_VERBOSE;
        else {
            ts_console_error("Invalid log level: %s\n", level_str);
            return 1;
        }
        
        if (s_log_args.tag->count > 0) {
            ts_log_set_tag_level(s_log_args.tag->sval[0], level);
            ts_console_success("Set log level for '%s' to %s\n", 
                               s_log_args.tag->sval[0], level_str);
        } else {
            ts_log_set_level(level);
            ts_console_success("Set global log level to %s\n", level_str);
        }
    } else {
        ts_console_printf("Current log level: %d\n", ts_log_get_level());
    }
    
    return 0;
}

/*===========================================================================*/
/*                      Register Built-in Commands                            */
/*===========================================================================*/

esp_err_t ts_console_register_builtin_cmds(void)
{
    /* Initialize lang command arguments */
    s_lang_args.lang = arg_str0(NULL, NULL, "<language>", "Language code (en/zh-cn)");
    s_lang_args.list = arg_lit0("l", "list", "List available languages");
    s_lang_args.end = arg_end(2);
    
    /* Initialize log command arguments */
    s_log_args.level = arg_str0("l", "level", "<level>", "Log level (none/error/warn/info/debug/verbose)");
    s_log_args.tag = arg_str0("t", "tag", "<tag>", "Tag to set level for");
    s_log_args.end = arg_end(2);
    
    static const ts_console_cmd_t builtin_cmds[] = {
        {
            .command = "help",
            .help = "Show available commands",
            .hint = NULL,
            .category = TS_CMD_CAT_SYSTEM,
            .func = cmd_help,
            .argtable = NULL
        },
        {
            .command = "version",
            .help = "Show version information",
            .hint = NULL,
            .category = TS_CMD_CAT_SYSTEM,
            .func = cmd_version,
            .argtable = NULL
        },
        {
            .command = "sysinfo",
            .help = "Show system information",
            .hint = NULL,
            .category = TS_CMD_CAT_SYSTEM,
            .func = cmd_sysinfo,
            .argtable = NULL
        },
        {
            .command = "tasks",
            .help = "List running tasks",
            .hint = NULL,
            .category = TS_CMD_CAT_DEBUG,
            .func = cmd_tasks,
            .argtable = NULL
        },
        {
            .command = "free",
            .help = "Show memory usage",
            .hint = NULL,
            .category = TS_CMD_CAT_DEBUG,
            .func = cmd_free,
            .argtable = NULL
        },
        {
            .command = "reboot",
            .help = "Reboot the system",
            .hint = NULL,
            .category = TS_CMD_CAT_SYSTEM,
            .func = cmd_reboot,
            .argtable = NULL
        },
        {
            .command = "clear",
            .help = "Clear the screen",
            .hint = NULL,
            .category = TS_CMD_CAT_SYSTEM,
            .func = cmd_clear,
            .argtable = NULL
        },
        {
            .command = "echo",
            .help = "Echo text",
            .hint = "<text>",
            .category = TS_CMD_CAT_SYSTEM,
            .func = cmd_echo,
            .argtable = NULL
        },
        {
            .command = "lang",
            .help = "Get/set display language",
            .hint = NULL,
            .category = TS_CMD_CAT_SYSTEM,
            .func = cmd_lang,
            .argtable = &s_lang_args
        },
        {
            .command = "log",
            .help = "Get/set log level",
            .hint = NULL,
            .category = TS_CMD_CAT_DEBUG,
            .func = cmd_log,
            .argtable = &s_log_args
        }
    };
    
    return ts_console_register_cmds(builtin_cmds, 
                                     sizeof(builtin_cmds) / sizeof(builtin_cmds[0]));
}

static int cmd_ps(int argc, char **argv)
{
    if (argc == 1) return cmd_tasks(argc, argv);
    ts_console_printf("ps   List FreeRTOS tasks.\n");
    return argc == 2 && !strcmp(argv[1],"--help") ? 0 : 1;
}

esp_err_t ts_cmd_task_alias_register(void)
{
    const ts_console_cmd_t cmd = {.command="ps", .help="List tasks",
        .category=TS_CMD_CAT_DEBUG, .func=cmd_ps};
    return ts_console_register_cmd(&cmd);
}
