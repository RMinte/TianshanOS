/**
 * @file ts_console_builtin.c
 * @brief Built-in Console Commands
 * 
 * @author TianShanOS Team
 * @version 1.0.0
 * @date 2026-01-15
 */

#include "ts_console.h"
#include "ts_cmd_help.h"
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

/*===========================================================================*/
/*                          Command: help                                     */
/*===========================================================================*/

static ts_language_t help_language(void)
{
    const ts_console_exec_context_t *ctx = ts_console_current_context();
    if (ctx && ctx->remote) {
        if (ctx->lang == TS_CONSOLE_LANG_ZH_CN) return TS_LANG_ZH_CN;
        if (ctx->lang == TS_CONSOLE_LANG_EN) return TS_LANG_EN;
    }
    return ts_i18n_get_language();
}

void ts_help_usage(ts_language_t lang, const char *syntax)
{
    ts_console_printf("%s: %s\n", lang == TS_LANG_ZH_CN ? "用法" : "Usage", syntax);
}

void ts_help_line(ts_language_t lang, const char *option, const char *en, const char *zh)
{
    const char *text = lang == TS_LANG_ZH_CN ? zh : en;
    if (option) ts_console_printf("  %-28s %s\n", option, text);
    else ts_console_printf("%s\n", text);
}

void ts_help_examples(ts_language_t lang, const char *examples)
{
    ts_console_printf("%s\n%s\n", lang == TS_LANG_ZH_CN ? "示例" : "Examples", examples);
}

static void ts_cmd_ps_print_help(ts_language_t lang)
{
    ts_help_usage(lang, "ps");
    ts_help_line(lang, NULL, "List FreeRTOS tasks and stack space. Equivalent to tasks.", "列出 FreeRTOS 任务和栈空间，与 tasks 相同。");
}

static void ts_cmd_tasks_print_help(ts_language_t lang)
{
    ts_help_usage(lang, "tasks");
    ts_help_line(lang, NULL, "Show running tasks, priorities and stack space. Alias: ps", "显示任务、优先级和栈空间。别名为 ps。");
}

static void ts_cmd_free_print_help(ts_language_t lang)
{
    ts_help_usage(lang, "free");
    ts_help_line(lang, NULL, "Show internal memory and PSRAM usage in bytes, including the largest free block.", "按字节显示内部内存与 PSRAM 用量及最大空闲块。");
}

static void ts_cmd_clear_print_help(ts_language_t lang)
{
    ts_help_usage(lang, "clear");
    ts_help_line(lang, NULL, "Clear the terminal screen and move the cursor to the top.", "清空终端屏幕，将光标移到顶部。");
}

static void ts_cmd_echo_print_help(ts_language_t lang)
{
    ts_help_usage(lang, "echo [text...]");
    ts_help_line(lang, NULL, "Print arguments separated by spaces. Options are literal text.", "用空格分隔并输出参数，选项也按原文输出。");
    ts_help_examples(lang,
        "  echo \"hello world\"\n"
        "  echo --help");
}

static void ts_cmd_help_print_help(ts_language_t lang)
{
    ts_help_usage(lang, "help [command]");
    ts_help_line(lang, NULL, "List all commands by group or show the usage of one command.", "按分组列出所有命令，或查看指定命令的详细用法。");
    ts_help_examples(lang,
        "  help ssh\n"
        "  help echo");
}

static void ts_cmd_reboot_print_help(ts_language_t lang)
{
    ts_help_usage(lang, "reboot");
    ts_help_line(lang, NULL, "Restart the device immediately. This interrupts active connections.", "立即重启设备，当前连接将会中断。");
    ts_help_line(lang, NULL, "For a delayed restart use system --reboot --delay sec.", "如需延迟重启，请用 system --reboot --delay 秒数。");
}

static void ts_cmd_sysinfo_print_help(ts_language_t lang)
{
    ts_help_usage(lang, "sysinfo");
    ts_help_line(lang, NULL, "Show chip, uptime and memory information.", "查看芯片、运行时长和内存信息。");
}

static void ts_cmd_version_print_help(ts_language_t lang)
{
    ts_help_usage(lang, "version");
    ts_help_line(lang, NULL, "Show firmware, build and ESP-IDF versions.", "查看固件版本、构建信息和 ESP-IDF 版本。");
}

static void ts_cmd_log_print_help(ts_language_t lang)
{
    ts_help_usage(lang, "log [-l level] [-t tag]");
    ts_help_line(lang, NULL, "Without arguments, show the current log level.", "无参数时显示当前日志级别。");
    ts_help_line(lang, "-l, --level level", "Choose none, error, warn, info, debug or verbose", "可选 none、error、warn、info、debug、verbose");
    ts_help_line(lang, "-t, --tag tag", "Limit changes to a single tag", "仅修改指定标签的级别");
    ts_help_examples(lang,
        "  log -l info -t wifi");
}

static void ts_cmd_lang_print_help(ts_language_t lang)
{
    ts_help_usage(lang, "lang [-l | en | zh-cn | zh]");
    ts_help_line(lang, NULL, "Show the console language. Web help follows the WebUI language.", "查看控制台语言。网页终端帮助跟随网页语言。");
    ts_help_line(lang, "-l, --list", "List available languages", "列出可用语言");
    ts_help_line(lang, "en / zh-cn / zh", "Set the device default to English or Chinese", "将设备默认语言设为英文或中文");
    ts_help_examples(lang,
        "  lang -l\n"
        "  lang zh-cn");
}

/* Keep the bilingual display order independent of SDK registration order.
 * NULL names start a group.
 * Details never enter the command handlers. */
static const struct {
    const char *name, *en, *zh;
    void (*print)(ts_language_t lang);
} console_help[] = {
    {NULL, "Remote access and transfers", "远程与传输", NULL},
    {"ssh", "Open a shell, run a command or forward a port", "登录远端、执行命令或转发端口", ts_cmd_ssh_print_help},
    {"scp", "Upload or download one file", "上传或下载单个文件", ts_cmd_scp_print_help},
    {"sftp", "List, transfer and manage remote files", "列出、传输和管理远端文件", ts_cmd_sftp_print_help},
    {"ssh-keygen", "Generate a key pair", "生成密钥对", ts_cmd_ssh_keygen_print_help},
    {"ssh-copy-id", "Install a public key on a host", "将公钥部署到远端主机", ts_cmd_ssh_copy_id_print_help},
    {"key", "Manage stored keys", "管理已存储的密钥", ts_cmd_key_print_help},
    {"hosts", "Inspect host fingerprints and deployments", "查看主机指纹与部署记录", ts_cmd_hosts_print_help},

    {NULL, "Files and utilities", "文件与常用", NULL},
    {"ls", "List files", "列出文件", ts_cmd_ls_print_help},
    {"cat", "Print a file", "显示文件内容", ts_cmd_cat_print_help},
    {"cd", "Change directory (cd path)", "切换目录（cd 路径）", ts_cmd_cd_print_help},
    {"pwd", "Show current directory", "显示当前目录", ts_cmd_pwd_print_help},
    {"mkdir", "Create a directory", "创建目录", ts_cmd_mkdir_print_help},
    {"rm", "Remove files or directories", "删除文件或目录", ts_cmd_rm_print_help},
    {"cp", "Copy a file", "复制文件", ts_cmd_cp_print_help},
    {"mv", "Move or rename a file", "移动文件或改名", ts_cmd_mv_print_help},
    {"hexdump", "Show file bytes in hex", "以十六进制查看文件", ts_cmd_hexdump_print_help},
    {"ps", "List FreeRTOS tasks", "查看 FreeRTOS 任务", ts_cmd_ps_print_help},
    {"tasks", "List running tasks and stack space", "查看任务与栈空间", ts_cmd_tasks_print_help},
    {"df", "Show disk space", "查看磁盘空间", ts_cmd_df_print_help},
    {"storage", "Inspect and manage storage", "查看和管理存储设备", ts_cmd_storage_print_help},
    {"free", "Show available memory", "查看可用内存", ts_cmd_free_print_help},
    {"ip", "Show addresses (ip addr show)", "查看网络地址（ip addr show）", ts_cmd_ip_print_help},
    {"ifconfig", "Show interface status", "查看网络接口状态", ts_cmd_ifconfig_print_help},
    {"uptime", "Show time since boot", "查看启动后运行时长", ts_cmd_uptime_print_help},
    {"uname", "Show firmware and chip information", "查看固件和芯片信息", ts_cmd_uname_print_help},
    {"clear", "Clear the terminal", "清屏", ts_cmd_clear_print_help},
    {"echo", "Print text (echo text)", "输出文字（echo 内容）", ts_cmd_echo_print_help},
    {"help", "Show commands or help <command>", "列出命令或输入 help <命令>", ts_cmd_help_print_help},

    {NULL, "System and network", "系统与网络", NULL},
    {"system", "System controls (reboot / sysinfo / version)", "系统管理（reboot / sysinfo / version）", ts_cmd_system_print_help},
    {"reboot", "Restart the device immediately", "立即重启设备", ts_cmd_reboot_print_help},
    {"sysinfo", "Show chip and memory details", "查看芯片与内存信息", ts_cmd_sysinfo_print_help},
    {"version", "Show firmware and SDK versions", "查看固件与 SDK 版本", ts_cmd_version_print_help},
    {"service", "Manage services", "管理服务", ts_cmd_service_print_help},
    {"config", "Manage configuration", "管理配置", ts_cmd_config_print_help},
    {"net", "View or change network settings", "查看或修改网络配置", ts_cmd_net_print_help},
    {"wifi", "Manage Wi-Fi", "管理 Wi-Fi", ts_cmd_wifi_print_help},
    {"dhcp", "Manage the DHCP server", "管理 DHCP 服务", ts_cmd_dhcp_print_help},
    {"nat", "Manage the NAT gateway", "管理 NAT 网关", ts_cmd_nat_print_help},
    {"ota", "Update or roll back firmware", "更新或回滚固件", ts_cmd_ota_print_help},
    {"log", "Set log level (log -l level [-t tag])", "设置日志级别（log -l 级别 [-t 标签]）", ts_cmd_log_print_help},
    {"lang", "Set device language (lang en or lang zh-cn)", "设置设备默认语言（lang en 或 lang zh-cn）", ts_cmd_lang_print_help},

    {NULL, "Hardware and devices", "硬件与设备", NULL},
    {"fan", "Monitor and control fans", "监控和控制风扇", ts_cmd_fan_print_help},
    {"temp", "Configure temperature sources", "配置温度源", ts_cmd_temp_print_help},
    {"led", "Control lights and matrix display", "控制灯光与点阵显示", ts_cmd_led_print_help},
    {"power", "Inspect power and voltage", "查看功耗和电压", ts_cmd_power_print_help},
    {"voltprot", "Configure voltage protection", "配置电压保护", ts_cmd_voltprot_print_help},
    {"gpio", "Inspect or control GPIO pins", "查看或控制 GPIO 引脚", ts_cmd_gpio_print_help},
    {"device", "Manage attached devices", "管理连接的设备", ts_cmd_device_print_help},
    {"monitor", "Monitor compute devices", "监控算力设备", ts_cmd_monitor_print_help},
    {"auto", "Manage automation rules", "管理自动化规则", ts_cmd_auto_print_help}
};

int ts_console_print_help(const char *query)
{
    const ts_language_t lang = help_language();
    const bool zh = lang == TS_LANG_ZH_CN;
    for (size_t i = 0; i < sizeof(console_help) / sizeof(console_help[0]); ++i) {
        const char *name = console_help[i].name;
        if (query) {
            if (!name || strcmp(query, name)) continue;
            console_help[i].print(lang);
            return 0;
        }
        const char *text = zh ? console_help[i].zh : console_help[i].en;
        if (name) ts_console_printf("  %-13s %s\n", name, text);
        else ts_console_printf("\n[%s]\n", text);
    }
    if (query) {
        ts_console_printf(zh ? "未知命令 %s，请输入 help 查看列表。\n" :
                              "Unknown command %s. Type help to list commands.\n", query);
        return 1;
    }
    ts_console_printf("\n%s\n", ts_i18n_get_lang(lang, TS_STR_HELP_USE_CMD));
    return 0;
}

static int cmd_help(int argc, char **argv)
{
    if (argc > 2) {
        ts_help_usage(help_language(), "help [command]");
        return 1;
    }
    const char *query = argc == 2 ? argv[1] : NULL;
    if (query && (!strcmp(query, "--help") || !strcmp(query, "-h"))) query = "help";
    return ts_console_print_help(query);
}

/*===========================================================================*/
/*                          Command: version                                  */
/*===========================================================================*/

static int cmd_version(int argc, char **argv)
{
    if (argc == 2 && !strcmp(argv[1], "--help")) return ts_console_print_help("version");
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
    if (argc == 2 && !strcmp(argv[1], "--help")) return ts_console_print_help("sysinfo");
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
    if (argc == 2 && !strcmp(argv[1], "--help")) return ts_console_print_help("tasks");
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
    if (argc == 2 && !strcmp(argv[1], "--help")) return ts_console_print_help("free");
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
    if (argc == 2 && !strcmp(argv[1], "--help")) return ts_console_print_help("reboot");
    if (argc != 1) {
        ts_help_usage(help_language(), "reboot");
        return 1;
    }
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
    if (argc == 2 && !strcmp(argv[1], "--help")) return ts_console_print_help("clear");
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
    if (argc == 2 && !strcmp(argv[1], "--help")) return ts_console_print_help("lang");
    if (arg_parse(argc, argv, (void **)&s_lang_args) != 0) {
        ts_help_usage(help_language(), "lang [-l | en | zh-cn | zh]");
        return 1;
    }

    const ts_console_exec_context_t *ctx = ts_console_current_context();
    const bool web = ctx && ctx->remote && ctx->lang != TS_CONSOLE_LANG_DEFAULT;
    if (s_lang_args.list->count) {
        ts_console_printf("%s\n", web && help_language() == TS_LANG_ZH_CN ? "可用语言" : "Available languages");
        ts_console_printf("  en     - %s\n", ts_i18n_get_language_name(TS_LANG_EN));
        ts_console_printf("  zh-cn  - %s\n", ts_i18n_get_language_name(TS_LANG_ZH_CN));
    } else if (s_lang_args.lang->count) {
        const char *code = s_lang_args.lang->sval[0];
        ts_language_t lang;
        if (!strcmp(code, "en")) lang = TS_LANG_EN;
        else if (!strcmp(code, "zh-cn") || !strcmp(code, "zh")) lang = TS_LANG_ZH_CN;
        else {
            ts_console_error(help_language() == TS_LANG_ZH_CN ?
                             "未知语言，请用 lang -l 查看可用语言。\n" :
                             "Unknown language. Use lang -l to list languages.\n");
            return 1;
        }
        ts_i18n_set_language(lang);
        if (!web) {
            ts_console_success("Language set to: %s\n", ts_i18n_get_language_name(lang));
            ts_console_printf("%s\n", TS_STR(TS_STR_WELCOME));
            return 0;
        }
    }

    const ts_language_t current = help_language();
    if (!web) {
        ts_console_printf("Current language: %s\n", ts_i18n_get_language_name(current));
        if (!s_lang_args.list->count) ts_console_printf("Use 'lang -l' to list available languages\n");
        return 0;
    }
    const bool zh = current == TS_LANG_ZH_CN;
    ts_console_printf(zh ? "当前网页语言: %s\n" : "WebUI language: %s\n",
                      ts_i18n_get_language_name(current));
    ts_console_printf(zh ? "设备默认语言: %s\n" : "Device default: %s\n",
                      ts_i18n_get_language_name(ts_i18n_get_language()));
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
    if (argc == 2 && !strcmp(argv[1], "--help")) return ts_console_print_help("log");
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
            .func = cmd_help,
            .argtable = NULL
        },
        {
            .command = "version",
            .help = "Show version information",
            .hint = NULL,
            .func = cmd_version,
            .argtable = NULL
        },
        {
            .command = "sysinfo",
            .help = "Show system information",
            .hint = NULL,
            .func = cmd_sysinfo,
            .argtable = NULL
        },
        {
            .command = "tasks",
            .help = "List running tasks",
            .hint = NULL,
            .func = cmd_tasks,
            .argtable = NULL
        },
        {
            .command = "free",
            .help = "Show memory usage",
            .hint = NULL,
            .func = cmd_free,
            .argtable = NULL
        },
        {
            .command = "reboot",
            .help = "Reboot the system",
            .hint = NULL,
            .func = cmd_reboot,
            .argtable = NULL
        },
        {
            .command = "clear",
            .help = "Clear the screen",
            .hint = NULL,
            .func = cmd_clear,
            .argtable = NULL
        },
        {
            .command = "echo",
            .help = "Echo text",
            .hint = "<text>",
            .func = cmd_echo,
            .argtable = NULL
        },
        {
            .command = "lang",
            .help = "Get/set display language",
            .hint = NULL,
            .func = cmd_lang,
            .argtable = &s_lang_args
        },
        {
            .command = "log",
            .help = "Get/set log level",
            .hint = NULL,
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
    int result = ts_console_print_help(argv[0]);
    return argc == 2 && !strcmp(argv[1], "--help") ? result : 1;
}

esp_err_t ts_cmd_task_alias_register(void)
{
    const ts_console_cmd_t cmd = {.command="ps", .help="List tasks",
        .func=cmd_ps};
    return ts_console_register_cmd(&cmd);
}
