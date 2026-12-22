#pragma once

#include "ts_i18n.h"

/* Private to ts_console. Only the read-only printers belong in the help table. */
int ts_console_print_help(const char *query);
void ts_help_usage(ts_language_t lang, const char *syntax);
void ts_help_line(ts_language_t lang, const char *option, const char *en, const char *zh);
void ts_help_examples(ts_language_t lang, const char *examples);

void ts_cmd_ssh_print_help(ts_language_t lang);
void ts_cmd_scp_print_help(ts_language_t lang);
void ts_cmd_sftp_print_help(ts_language_t lang);
void ts_cmd_ssh_keygen_print_help(ts_language_t lang);
void ts_cmd_ssh_copy_id_print_help(ts_language_t lang);
void ts_cmd_key_print_help(ts_language_t lang);
void ts_cmd_hosts_print_help(ts_language_t lang);
void ts_cmd_ls_print_help(ts_language_t lang);
void ts_cmd_cat_print_help(ts_language_t lang);
void ts_cmd_cd_print_help(ts_language_t lang);
void ts_cmd_pwd_print_help(ts_language_t lang);
void ts_cmd_mkdir_print_help(ts_language_t lang);
void ts_cmd_rm_print_help(ts_language_t lang);
void ts_cmd_cp_print_help(ts_language_t lang);
void ts_cmd_mv_print_help(ts_language_t lang);
void ts_cmd_hexdump_print_help(ts_language_t lang);
void ts_cmd_df_print_help(ts_language_t lang);
void ts_cmd_storage_print_help(ts_language_t lang);
void ts_cmd_ip_print_help(ts_language_t lang);
void ts_cmd_ifconfig_print_help(ts_language_t lang);
void ts_cmd_uptime_print_help(ts_language_t lang);
void ts_cmd_uname_print_help(ts_language_t lang);
void ts_cmd_system_print_help(ts_language_t lang);
void ts_cmd_service_print_help(ts_language_t lang);
void ts_cmd_config_print_help(ts_language_t lang);
void ts_cmd_net_print_help(ts_language_t lang);
void ts_cmd_wifi_print_help(ts_language_t lang);
void ts_cmd_dhcp_print_help(ts_language_t lang);
void ts_cmd_nat_print_help(ts_language_t lang);
void ts_cmd_ota_print_help(ts_language_t lang);
void ts_cmd_fan_print_help(ts_language_t lang);
void ts_cmd_temp_print_help(ts_language_t lang);
void ts_cmd_led_print_help(ts_language_t lang);
void ts_cmd_power_print_help(ts_language_t lang);
void ts_cmd_voltprot_print_help(ts_language_t lang);
void ts_cmd_gpio_print_help(ts_language_t lang);
void ts_cmd_device_print_help(ts_language_t lang);
void ts_cmd_monitor_print_help(ts_language_t lang);
void ts_cmd_auto_print_help(ts_language_t lang);
