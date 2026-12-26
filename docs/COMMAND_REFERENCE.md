# 终端命令索引

RM-01 · 天山 OS 0.8.1　[文档中心](README.md)

用 `root` 登录天山 OS，打开「终端」。输入 `help` 查看可用命令，输入 `help fan` 查看风扇命令的用法。查看帮助不会改变风扇转速。切换网页语言后，重新输入 `help` 即可。

## 常用查询

先看提示符，确认当前连接的是哪台计算机。下面的命令用于管理端。登录远程主机后，`uptime` 显示的是远程主机的运行时间。

| 想查看什么 | 输入 |
| --- | --- |
| 管理端运行时间 | `uptime` |
| 网络接口和 IP 地址 | `ifconfig` |
| 剩余存储空间 | `df -h` |
| 自动化配置来源和应急副本状态 | `auto --config status` |

## 按用途查找

执行命令前，核对目标和参数。开启运维锁定后，`root` 的远程操作也会受限。

| 你要找的功能 | 命令与别名 | 查看源码 |
| --- | --- | --- |
| 自动化规则与配置 | `auto` | [auto](../components/ts_console/commands/ts_cmd_auto.c) |
| 系统配置 | `config` | [config](../components/ts_console/commands/ts_cmd_config.c) |
| 主机电源与设备控制 | `device` | [device](../components/ts_console/commands/ts_cmd_device.c) |
| DHCP 服务 | `dhcp` | [dhcp](../components/ts_console/commands/ts_cmd_dhcp.c) |
| 风扇状态与调速 | `fan` | [fan](../components/ts_console/commands/ts_cmd_fan.c) |
| 浏览、复制和管理文件 | `ls`、`cat`、`cd`、`pwd`、`mkdir`、`rm`、`cp`、`mv`、`hexdump` | [fs](../components/ts_console/commands/ts_cmd_fs.c) |
| 引脚状态与控制 | `gpio` | [gpio](../components/ts_console/commands/ts_cmd_gpio.c) |
| 主机指纹和公钥部署记录 | `hosts` | [hosts](../components/ts_console/commands/ts_cmd_hosts.c) |
| 已保存的密钥 | `key` | [key](../components/ts_console/commands/ts_cmd_key.c) |
| 灯光与点阵屏 | `led` | [led](../components/ts_console/commands/ts_cmd_led.c) |
| 主机监控 | `monitor` | [monitor](../components/ts_console/commands/ts_cmd_monitor.c) |
| 网络转发 | `nat` | [nat](../components/ts_console/commands/ts_cmd_nat.c) |
| 网络地址和接口状态 | `net`、`ip`、`ifconfig` | [net](../components/ts_console/commands/ts_cmd_net.c) |
| 固件升级与回滚 | `ota` | [ota](../components/ts_console/commands/ts_cmd_ota.c) |
| 功耗与电压 | `power` | [power](../components/ts_console/commands/ts_cmd_power.c) |
| 系统服务 | `service` | [service](../components/ts_console/commands/ts_cmd_service.c) |
| 远程文件传输 | `scp`、`sftp` | [sftp](../components/ts_console/commands/ts_cmd_sftp.c) |
| SSH 连接与密钥部署 | `ssh-keygen`、`ssh-copy-id`、`ssh` | [ssh](../components/ts_console/commands/ts_cmd_ssh.c) |
| 存储设备和剩余空间 | `storage`、`df` | [storage](../components/ts_console/commands/ts_cmd_storage.c) |
| 系统信息与运行时间 | `system`、`uptime`、`uname` | [system](../components/ts_console/commands/ts_cmd_system.c) |
| 温控源 | `temp` | [temp](../components/ts_console/commands/ts_cmd_temp.c) |
| 低电压保护 | `voltprot` | [voltprot](../components/ts_console/commands/ts_cmd_voltprot.c) |
| Wi-Fi 连接 | `wifi` | [wifi](../components/ts_console/commands/ts_cmd_wifi.c) |
| 帮助、版本、任务与终端操作 | `help`、`version`、`sysinfo`、`tasks`、`free`、`reboot`、`clear`、`echo`、`lang`、`log`、`ps` | [builtin](../components/ts_console/src/ts_console_builtin.c) |

[内置命令](../components/ts_console/src/ts_console_builtin.c) · [命令注册入口](../components/ts_console/commands/ts_cmd_register.c) · [查看历史资料](archive/legacy/COMMAND_REFERENCE.md)
