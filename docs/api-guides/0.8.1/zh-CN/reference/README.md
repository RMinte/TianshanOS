# 接口索引

[指南首页](../README.md) · [专用 HTTP 路径](../http.md) · [实时订阅](../websocket.md)

按任务选择分组，或用完整名称搜索。共 262 个注册名称，含兼容名称。专用 HTTP 表也列出登录和退出，统计时不重复相加。

- **设备与状态**　[账户和会话接口](auth.md) (7) · [控制器状态接口](system.md) (8) · [计算机与USB接口](device.md) (9) · [供电和保护接口](power.md) (13) · [温度接口](temp.md) (6)
- **温控、显示与监控**　[风扇接口](fan.md) (13) · [灯光与矩阵接口](led.md) (24) · [算力监控接口](monitor.md) (6) · [监控布局接口](ui.md) (2)
- **网络与时间**　[网络接口](network.md) (9) · [WiFi管理接口](wifi.md) (4) · [地址分配接口](dhcp.md) (4) · [网络转发接口](nat.md) (4) · [时间接口](time.md) (5) · [应用计算机网络配置接口](lpmu_access.md) (3)
- **存储、服务与授权**　[设备文件接口](storage.md) (11) · [控制器服务接口](service.md) (5) · [日志接口](log.md) (5) · [设备身份与授权](license.md) (3)
- **自动化与远程管理**　[自动化与受管服务接口](automation.md) (50) · [SSH连接与命令接口](ssh.md) (19) · [远端文件接口](sftp.md) (6) · [SSH密钥接口](key.md) (6) · [SSH主机指纹接口](hosts.md) (5)
- **配置与更新**　[普通与模块配置接口](config.md) (10) · [引脚维护接口](gpio.md) (4) · [升级与恢复接口](ota.md) (21)

**权限怎么读**　表中是最低要求。`config.get` 只有语言偏好公开，`ota.partitions` 登录后才能看到完整信息。`storage.sd.prepare` 格式化需要 ROOT。运维锁定、具体资源和功能授权可能增加条件。请打开接口名称查看详情。

## 账户和会话接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [auth.admin.reset_password](auth.md#authadminreset_password) | 恢复 admin 默认密码 | POST | ROOT |
| [auth.admin.set_password](auth.md#authadminset_password) | 由 root 设置 admin 密码 | POST | ROOT |
| [auth.change_password](auth.md#authchange_password) | 更改本账户密码 | POST | 正文 Token |
| [auth.login](auth.md#authlogin) | 登录并取得会话 | POST | 无需登录 |
| [auth.logout](auth.md#authlogout) | 退出当前会话 | POST | 会话 Token（请求头） |
| [auth.root.set_password](auth.md#authrootset_password) | 由 root 设置 root 密码 | POST | ROOT |
| [auth.status](auth.md#authstatus) | 检查一个 Token | POST | 正文 Token |

## 控制器状态接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [system.apis](system.md#systemapis) | 读取当前注册名称 | GET / POST | READ |
| [system.cpu](system.md#systemcpu) | 读取控制器 CPU 使用情况 | GET / POST | 无需登录 |
| [system.info](system.md#systeminfo) | 读取管理控制器信息 | GET / POST | 无需登录 |
| [system.log.level](system.md#systemloglevel) | 调整系统日志级别 | POST / PUT / DELETE | ADMIN |
| [system.memory](system.md#systemmemory) | 读取控制器内存 | GET / POST | 无需登录 |
| [system.memory_detail](system.md#systemmemory_detail) | 读取内存诊断明细 | GET / POST | ADMIN |
| [system.reboot](system.md#systemreboot) | 重启管理控制器 | POST / PUT / DELETE | ADMIN |
| [system.tasks](system.md#systemtasks) | 查看控制器任务 | GET / POST | ADMIN |

## 计算机与USB接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [device.fan.set](device.md#devicefanset) | 通过兼容入口设置风扇 | POST / PUT / DELETE | ADMIN |
| [device.fan.status](device.md#devicefanstatus) | 读取兼容风扇状态 | GET / POST | 无需登录 |
| [device.ping](device.md#deviceping) | 从控制器检查 IPv4 连通性（ICMP） | POST / PUT / DELETE | ADMIN |
| [device.power](device.md#devicepower) | 控制计算机电源 | POST / PUT / DELETE | ADMIN |
| [device.power.status](device.md#devicepowerstatus) | 读取电源轨状态 | GET / POST | 无需登录 |
| [device.reset](device.md#devicereset) | 复位计算机 | POST / PUT / DELETE | ADMIN |
| [device.status](device.md#devicestatus) | 读取一台计算机状态 | GET / POST | 无需登录 |
| [device.usb.set](device.md#deviceusbset) | 切换 USB 连接目标 | POST / PUT / DELETE | ADMIN |
| [device.usb.status](device.md#deviceusbstatus) | 读取 USB 连接目标 | GET / POST | 无需登录 |

## 供电和保护接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [power.chip](power.md#powerchip) | 读取电源芯片数据 | GET / POST | 无需登录 |
| [power.debug](power.md#powerdebug) | 开关供电调试 | POST / PUT / DELETE | ADMIN |
| [power.interval.set](power.md#powerintervalset) | 设置电压采样间隔 | POST / PUT / DELETE | ADMIN |
| [power.monitor.start](power.md#powermonitorstart) | 启动供电采样 | POST / PUT / DELETE | ADMIN |
| [power.monitor.stop](power.md#powermonitorstop) | 停止供电采样 | POST / PUT / DELETE | ADMIN |
| [power.protection.config](power.md#powerprotectionconfig) | 读取电压保护配置 | GET / POST | READ |
| [power.protection.set](power.md#powerprotectionset) | 配置电压保护 | POST / PUT / DELETE | ADMIN |
| [power.protection.status](power.md#powerprotectionstatus) | 读取保护运行状态 | GET / POST | 无需登录 |
| [power.stats](power.md#powerstats) | 读取采样统计 | GET / POST | READ |
| [power.stats.reset](power.md#powerstatsreset) | 清零供电统计 | POST / PUT / DELETE | ADMIN |
| [power.status](power.md#powerstatus) | 读取供电总览 | GET / POST | 无需登录 |
| [power.threshold.set](power.md#powerthresholdset) | 设置电压监测阈值 | POST / PUT / DELETE | ADMIN |
| [power.voltage](power.md#powervoltage) | 读取供电电压 | GET / POST | 无需登录 |

## 温度接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [temp.bind](temp.md#tempbind) | 绑定温度变量 | POST / PUT / DELETE | ADMIN |
| [temp.manual](temp.md#tempmanual) | 设置手动测试温度 | POST / PUT / DELETE | ADMIN |
| [temp.read](temp.md#tempread) | 读取当前温度 | GET / POST | READ |
| [temp.select](temp.md#tempselect) | 选择首选温度源 | POST / PUT / DELETE | ADMIN |
| [temp.sources](temp.md#tempsources) | 查看所有温度来源 | GET / POST | READ |
| [temp.status](temp.md#tempstatus) | 查看温度输入状态 | GET / POST | 无需登录 |

## 风扇接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [fan.config](fan.md#fanconfig) | 读取风扇配置 | GET / POST | READ |
| [fan.curve](fan.md#fancurve) | 设置温度调速曲线 | POST / PUT / DELETE | ADMIN |
| [fan.enable](fan.md#fanenable) | 启用或停用风扇 | POST / PUT / DELETE | ADMIN |
| [fan.import_config](fan.md#fanimport_config) | 导入一套完整调速曲线 | POST | ADMIN |
| [fan.limits](fan.md#fanlimits) | 设置风扇输出上下限 | POST / PUT / DELETE | ADMIN |
| [fan.mode](fan.md#fanmode) | 切换风扇控制模式 | POST / PUT / DELETE | ADMIN |
| [fan.save](fan.md#fansave) | 保存风扇配置 | POST / PUT / DELETE | ADMIN |
| [fan.set](fan.md#fanset) | 设置手动输出 | POST / PUT / DELETE | ADMIN |
| [fan.status](fan.md#fanstatus) | 读取风扇状态 | GET / POST | 无需登录 |
| [fan.target_lease.release](fan.md#fantarget_leaserelease) | 交还风扇控制权 | POST / PUT / DELETE | ADMIN |
| [fan.target_lease.set](fan.md#fantarget_leaseset) | 申请或续期外部风扇控制 | POST / PUT / DELETE | ADMIN |
| [fan.target_lease.status](fan.md#fantarget_leasestatus) | 检查外部温控的控制权 | GET / POST | READ |
| [fan.tti_horizon.set](fan.md#fantti_horizonset) | 提交 TTI 预测曲线供网页显示 | POST | ADMIN |

## 灯光与矩阵接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [led.boot.config](led.md#ledbootconfig) | 读取启动显示配置 | GET / POST | READ |
| [led.brightness](led.md#ledbrightness) | 查询或修改亮度 | POST / PUT / DELETE | ADMIN |
| [led.clear](led.md#ledclear) | 清空显示 | POST / PUT / DELETE | ADMIN |
| [led.color.hsv](led.md#ledcolorhsv) | 将 HSV 转换为 RGB | GET / POST | READ |
| [led.color.parse](led.md#ledcolorparse) | 解析颜色表示 | GET / POST | READ |
| [led.color_correction.export](led.md#ledcolor_correctionexport) | 保存颜色校正文件 | POST / PUT / DELETE | ADMIN |
| [led.color_correction.get](led.md#ledcolor_correctionget) | 读取颜色校正 | GET / POST | READ |
| [led.color_correction.import](led.md#ledcolor_correctionimport) | 从文件导入颜色校正 | POST / PUT / DELETE | ADMIN |
| [led.color_correction.reset](led.md#ledcolor_correctionreset) | 恢复默认颜色校正 | POST / PUT / DELETE | ADMIN |
| [led.color_correction.set](led.md#ledcolor_correctionset) | 修改颜色校正 | POST / PUT / DELETE | ADMIN |
| [led.effect.list](led.md#ledeffectlist) | 列出动画名称 | GET / POST | READ |
| [led.effect.start](led.md#ledeffectstart) | 启动灯光动画 | POST / PUT / DELETE | ADMIN |
| [led.effect.stop](led.md#ledeffectstop) | 停止灯光动画 | POST / PUT / DELETE | ADMIN |
| [led.fill](led.md#ledfill) | 设置整灯颜色 | POST / PUT / DELETE | ADMIN |
| [led.filter.list](led.md#ledfilterlist) | 列出显示滤镜 | GET / POST | READ |
| [led.filter.start](led.md#ledfilterstart) | 应用显示滤镜 | POST / PUT / DELETE | ADMIN |
| [led.filter.stop](led.md#ledfilterstop) | 停止显示滤镜 | POST / PUT / DELETE | ADMIN |
| [led.image](led.md#ledimage) | 在矩阵上显示图片 | POST / PUT / DELETE | ADMIN |
| [led.list](led.md#ledlist) | 列出灯光和矩阵设备 | GET / POST | 无需登录 |
| [led.qrcode](led.md#ledqrcode) | 显示二维码 | POST / PUT / DELETE | ADMIN |
| [led.save](led.md#ledsave) | 把当前显示保存为启动配置 | POST / PUT / DELETE | ADMIN |
| [led.set](led.md#ledset) | 设置灯光像素范围 | POST / PUT / DELETE | ADMIN |
| [led.text](led.md#ledtext) | 显示矩阵文字 | POST / PUT / DELETE | ADMIN |
| [led.text.stop](led.md#ledtextstop) | 停止滚动文字 | POST / PUT / DELETE | ADMIN |

## 算力监控接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [monitor.config](monitor.md#monitorconfig) | 读取算力监控配置 | GET / POST | READ |
| [monitor.data](monitor.md#monitordata) | 读取算力主机最新遥测 | GET / POST | READ |
| [monitor.set_server](monitor.md#monitorset_server) | 配置算力监控地址 | POST / PUT / DELETE | ADMIN |
| [monitor.start](monitor.md#monitorstart) | 启动算力监控 | POST / PUT / DELETE | ADMIN |
| [monitor.status](monitor.md#monitorstatus) | 读取算力监控连接状态 | GET / POST | READ |
| [monitor.stop](monitor.md#monitorstop) | 停止算力监控 | POST / PUT / DELETE | ADMIN |

## 监控布局接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [ui.widgets.get](ui.md#uiwidgetsget) | 读取监控组件布局 | GET / POST | READ |
| [ui.widgets.set](ui.md#uiwidgetsset) | 保存监控组件布局 | POST / PUT / DELETE | ADMIN |

## 网络接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [network.eth.status](network.md#networkethstatus) | 读取以太网状态 | GET / POST | 无需登录 |
| [network.hostname](network.md#networkhostname) | 查询或修改设备主机名 | POST / PUT / DELETE | ADMIN |
| [network.status](network.md#networkstatus) | 读取网络总览 | GET / POST | 无需登录 |
| [network.wifi.ap.config](network.md#networkwifiapconfig) | 配置设备无线热点 | POST / PUT / DELETE | ADMIN |
| [network.wifi.ap.stations](network.md#networkwifiapstations) | 读取热点关联终端 | GET / POST | READ |
| [network.wifi.connect](network.md#networkwificonnect) | 连接无线网络 | POST / PUT / DELETE | ADMIN |
| [network.wifi.disconnect](network.md#networkwifidisconnect) | 断开无线接入 | POST / PUT / DELETE | ADMIN |
| [network.wifi.mode](network.md#networkwifimode) | 查询或切换 WiFi 模式 | POST / PUT / DELETE | ADMIN |
| [network.wifi.scan](network.md#networkwifiscan) | 扫描附近无线网络 | POST / PUT / DELETE | ADMIN |

## WiFi管理接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [wifi.connect](wifi.md#wificonnect) | 连接无线网络 | POST / PUT / DELETE | ADMIN |
| [wifi.disconnect](wifi.md#wifidisconnect) | 断开无线接入 | POST / PUT / DELETE | ADMIN |
| [wifi.scan](wifi.md#wifiscan) | 扫描附近无线网络 | POST / PUT / DELETE | ADMIN |
| [wifi.status](wifi.md#wifistatus) | 读取 WiFi 管理状态 | GET / POST | 无需登录 |

## 地址分配接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [dhcp.clients](dhcp.md#dhcpclients) | 读取 DHCP 租约 | GET / POST | READ |
| [dhcp.start](dhcp.md#dhcpstart) | 启动 DHCP 服务 | POST / PUT / DELETE | ADMIN |
| [dhcp.status](dhcp.md#dhcpstatus) | 读取 DHCP 状态 | GET / POST | READ |
| [dhcp.stop](dhcp.md#dhcpstop) | 停止 DHCP 服务 | POST / PUT / DELETE | ADMIN |

## 网络转发接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [nat.disable](nat.md#natdisable) | 关闭 NAT 网关 | POST / PUT / DELETE | ADMIN |
| [nat.enable](nat.md#natenable) | 启用 NAT 网关 | POST / PUT / DELETE | ADMIN |
| [nat.save](nat.md#natsave) | 保存 NAT 配置 | POST / PUT / DELETE | ADMIN |
| [nat.status](nat.md#natstatus) | 读取网关状态 | GET / POST | READ |

## 时间接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [time.force_sync](time.md#timeforce_sync) | 请求重新同步时间 | POST / PUT / DELETE | ADMIN |
| [time.info](time.md#timeinfo) | 读取时间与同步状态 | GET / POST | 无需登录 |
| [time.set_ntp](time.md#timeset_ntp) | 配置 NTP 服务端 | POST / PUT / DELETE | ADMIN |
| [time.set_timezone](time.md#timeset_timezone) | 设置显示时区 | POST / PUT / DELETE | ADMIN |
| [time.sync](time.md#timesync) | 设置设备时间 | POST / PUT / DELETE | ADMIN |

## 应用计算机网络配置接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [network.lpmu_access.log](lpmu_access.md#networklpmu_accesslog) | 分段读取网络配置日志 | GET / POST | ADMIN |
| [network.lpmu_access.start](lpmu_access.md#networklpmu_accessstart) | 启动应用计算机网络接入配置 | POST / PUT / DELETE | ADMIN |
| [network.lpmu_access.status](lpmu_access.md#networklpmu_accessstatus) | 查询网络配置任务 | GET / POST | ADMIN |

## 设备文件接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [storage.delete](storage.md#storagedelete) | 删除文件或目录 | POST / PUT / DELETE | ADMIN |
| [storage.info](storage.md#storageinfo) | 读取文件信息 | GET / POST | ADMIN |
| [storage.list](storage.md#storagelist) | 列出目录 | GET / POST | ADMIN |
| [storage.mkdir](storage.md#storagemkdir) | 建立目录 | POST / PUT / DELETE | ADMIN |
| [storage.mount](storage.md#storagemount) | 挂载 SD 卡 | POST / PUT / DELETE | ADMIN |
| [storage.read](storage.md#storageread) | 读取小文本或 JSON 文件 | GET / POST | ADMIN |
| [storage.rename](storage.md#storagerename) | 移动或重命名文件 | POST / PUT / DELETE | ADMIN |
| [storage.sd.inspect](storage.md#storagesdinspect) | 查看卡和最近一次准备操作 | GET / POST | ADMIN |
| [storage.sd.prepare](storage.md#storagesdprepare) | 补齐目录或格式化 SD 卡 | POST | ADMIN |
| [storage.status](storage.md#storagestatus) | 读取存储挂载状态 | GET / POST | 无需登录 |
| [storage.unmount](storage.md#storageunmount) | 卸载 SD 卡 | POST / PUT / DELETE | ADMIN |

## 控制器服务接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [service.list](service.md#servicelist) | 列出控制器内部服务 | GET / POST | 无需登录 |
| [service.restart](service.md#servicerestart) | 重启控制器内部服务 | POST / PUT / DELETE | ROOT |
| [service.start](service.md#servicestart) | 启动控制器内部服务 | POST / PUT / DELETE | ROOT |
| [service.status](service.md#servicestatus) | 读取一个内部服务状态 | GET / POST | 无需登录 |
| [service.stop](service.md#servicestop) | 停止控制器内部服务 | POST / PUT / DELETE | ROOT |

## 日志接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [log.capture](log.md#logcapture) | 控制系统日志捕获 | POST / PUT / DELETE | ADMIN |
| [log.clear](log.md#logclear) | 清空日志缓冲 | POST / PUT / DELETE | ADMIN |
| [log.list](log.md#loglist) | 查询系统日志 | GET / POST | ADMIN |
| [log.setLevel](log.md#logsetlevel) | 设置日志输出级别 | POST / PUT / DELETE | ADMIN |
| [log.stats](log.md#logstats) | 读取日志缓冲统计 | GET / POST | ADMIN |

## 设备身份与授权

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [license.import](license.md#licenseimport) | 导入已核对的授权文件 | POST | ADMIN |
| [license.preview](license.md#licensepreview) | 预览授权文件 | POST | ADMIN |
| [license.status](license.md#licensestatus) | 查看整机激活和功能授权 | GET / POST | ADMIN |

## 自动化与受管服务接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [automation.action.stats](automation.md#automationactionstats) | 读取动作执行统计 | GET / POST | READ |
| [automation.action.stats.reset](automation.md#automationactionstatsreset) | 清零动作统计 | POST / PUT / DELETE | ADMIN |
| [automation.actions.add](automation.md#automationactionsadd) | 新建动作模板 | POST / PUT / DELETE | ROOT |
| [automation.actions.delete](automation.md#automationactionsdelete) | 预览或删除动作模板 | POST / PUT / DELETE | ROOT |
| [automation.actions.execute](automation.md#automationactionsexecute) | 执行一个动作模板 | POST / PUT / DELETE | ADMIN |
| [automation.actions.get](automation.md#automationactionsget) | 读取动作模板 | GET / POST | READ |
| [automation.actions.list](automation.md#automationactionslist) | 列出动作模板 | GET / POST | READ |
| [automation.actions.update](automation.md#automationactionsupdate) | 修改动作模板 | POST / PUT / DELETE | ROOT |
| [automation.config.apply](automation.md#automationconfigapply) | 应用已确认的配置切换 | POST | ROOT |
| [automation.config.backup](automation.md#automationconfigbackup) | 保存内部应急备份 | POST / PUT / DELETE | ROOT |
| [automation.config.enable](automation.md#automationconfigenable) | 启用或暂停当前配置 | POST / PUT / DELETE | ROOT |
| [automation.config.preview](automation.md#automationconfigpreview) | 预览配置来源切换或恢复 | POST | ROOT |
| [automation.config.refresh](automation.md#automationconfigrefresh) | 重新检查配置存储 | POST / PUT / DELETE | ROOT |
| [automation.config.status](automation.md#automationconfigstatus) | 读取配置来源与备份状态 | GET / POST | READ |
| [automation.pause](automation.md#automationpause) | 暂停自动化引擎 | POST / PUT / DELETE | ADMIN |
| [automation.proxy.fetch](automation.md#automationproxyfetch) | 由设备获取 HTTP 数据 | POST | READ |
| [automation.proxy.socketio_test](automation.md#automationproxysocketio_test) | 测试外部 Socket.IO 事件 | POST | ROOT |
| [automation.proxy.websocket_test](automation.md#automationproxywebsocket_test) | 测试外部 WebSocket 数据 | POST | ROOT |
| [automation.reload](automation.md#automationreload) | 重新加载自动化配置 | POST / PUT / DELETE | ROOT |
| [automation.resume](automation.md#automationresume) | 恢复自动化引擎 | POST / PUT / DELETE | ADMIN |
| [automation.rules.add](automation.md#automationrulesadd) | 新建自动化规则 | POST / PUT / DELETE | ROOT |
| [automation.rules.delete](automation.md#automationrulesdelete) | 预览或删除规则 | POST / PUT / DELETE | ROOT |
| [automation.rules.disable](automation.md#automationrulesdisable) | 禁用一条规则 | POST / PUT / DELETE | ADMIN |
| [automation.rules.enable](automation.md#automationrulesenable) | 启用一条规则 | POST / PUT / DELETE | ADMIN |
| [automation.rules.get](automation.md#automationrulesget) | 读取一条规则 | GET / POST | READ |
| [automation.rules.list](automation.md#automationruleslist) | 列出自动化规则 | GET / POST | READ |
| [automation.rules.trigger](automation.md#automationrulestrigger) | 手动触发一条规则 | POST / PUT / DELETE | ADMIN |
| [automation.rules.update](automation.md#automationrulesupdate) | 修改自动化规则 | POST / PUT / DELETE | ROOT |
| [automation.services.list](automation.md#automationserviceslist) | 列出受管远端服务记录 | GET / POST | READ |
| [automation.services.status](automation.md#automationservicesstatus) | 核验受管远端服务 | GET / POST | READ |
| [automation.services.stop](automation.md#automationservicesstop) | 停止受管远端服务 | POST / PUT / DELETE | ADMIN |
| [automation.sources.add](automation.md#automationsourcesadd) | 新建数据源 | POST / PUT / DELETE | ROOT |
| [automation.sources.add_mapping](automation.md#automationsourcesadd_mapping) | 添加数据字段映射 | POST / PUT / DELETE | ROOT |
| [automation.sources.delete](automation.md#automationsourcesdelete) | 预览或删除数据源 | POST / PUT / DELETE | ROOT |
| [automation.sources.disable](automation.md#automationsourcesdisable) | 停用数据源 | POST / PUT / DELETE | ADMIN |
| [automation.sources.enable](automation.md#automationsourcesenable) | 启用数据源 | POST / PUT / DELETE | ADMIN |
| [automation.sources.list](automation.md#automationsourceslist) | 列出数据源 | GET / POST | READ |
| [automation.sources.remove_mapping](automation.md#automationsourcesremove_mapping) | 删除数据字段映射 | POST / PUT / DELETE | ROOT |
| [automation.sources.update](automation.md#automationsourcesupdate) | 修改数据源 | POST / PUT / DELETE | ROOT |
| [automation.start](automation.md#automationstart) | 启动自动化引擎 | POST / PUT / DELETE | ADMIN |
| [automation.status](automation.md#automationstatus) | 读取自动化运行概况 | GET / POST | READ |
| [automation.stop](automation.md#automationstop) | 停止自动化引擎 | POST / PUT / DELETE | ADMIN |
| [automation.test.device](automation.md#automationtestdevice) | 立即测试设备控制 | POST / PUT / DELETE | ADMIN |
| [automation.test.gpio](automation.md#automationtestgpio) | 立即测试引脚动作 | POST / PUT / DELETE | ADMIN |
| [automation.test.led](automation.md#automationtestled) | 立即测试 LED 动作 | POST / PUT / DELETE | ADMIN |
| [automation.test.ssh](automation.md#automationtestssh) | 立即测试已配置主机命令 | POST | ROOT |
| [automation.variables.delete](automation.md#automationvariablesdelete) | 删除保存的用户变量 | POST / PUT / DELETE | ROOT |
| [automation.variables.get](automation.md#automationvariablesget) | 读取一个变量 | GET / POST | READ |
| [automation.variables.list](automation.md#automationvariableslist) | 列出变量 | GET / POST | READ |
| [automation.variables.set](automation.md#automationvariablesset) | 新建或修改用户变量 | POST / PUT / DELETE | ROOT |

## SSH连接与命令接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [ssh.cancel](ssh.md#sshcancel) | 请求取消自己的流式执行 | POST / PUT / DELETE | ROOT |
| [ssh.commands.add](ssh.md#sshcommandsadd) | 新建SSH命令 | POST / PUT / DELETE | ROOT |
| [ssh.commands.get](ssh.md#sshcommandsget) | 读取SSH命令 | GET / POST | READ |
| [ssh.commands.list](ssh.md#sshcommandslist) | 列出SSH命令 | GET / POST | READ |
| [ssh.commands.remove](ssh.md#sshcommandsremove) | 预览或删除SSH命令 | POST / PUT / DELETE | ROOT |
| [ssh.commands.update](ssh.md#sshcommandsupdate) | 修改SSH命令 | POST / PUT / DELETE | ROOT |
| [ssh.copyid](ssh.md#sshcopyid) | 向远端安装公钥 | POST / PUT / DELETE | ADMIN |
| [ssh.exec](ssh.md#sshexec) | 执行并等待一条远端命令 | POST / PUT / DELETE | ROOT |
| [ssh.exec_status](ssh.md#sshexec_status) | 查询自己的流式执行结果 | GET / POST | ROOT |
| [ssh.exec_stream](ssh.md#sshexec_stream) | 启动流式远端命令 | POST / PUT / DELETE | ROOT |
| [ssh.hosts.add](ssh.md#sshhostsadd) | 新建SSH主机 | POST / PUT / DELETE | ADMIN |
| [ssh.hosts.get](ssh.md#sshhostsget) | 读取SSH主机 | GET / POST | READ |
| [ssh.hosts.list](ssh.md#sshhostslist) | 列出SSH主机 | GET / POST | READ |
| [ssh.hosts.remove](ssh.md#sshhostsremove) | 预览或删除SSH主机 | POST / PUT / DELETE | ADMIN |
| [ssh.hosts.update](ssh.md#sshhostsupdate) | 修改SSH主机 | POST / PUT / DELETE | ADMIN |
| [ssh.keygen](ssh.md#sshkeygen) | 兼容 SSH 密钥生成 | POST / PUT / DELETE | ADMIN |
| [ssh.revoke](ssh.md#sshrevoke) | 撤销远端公钥 | POST / PUT / DELETE | ADMIN |
| [ssh.services.start](ssh.md#sshservicesstart) | 启动已保存的受管服务 | POST / PUT / DELETE | ADMIN |
| [ssh.test](ssh.md#sshtest) | 测试远端 SSH 连接 | POST / PUT / DELETE | ADMIN |

## 远端文件接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [sftp.get](sftp.md#sftpget) | 下载远端文件到设备 | POST / PUT / DELETE | ADMIN |
| [sftp.ls](sftp.md#sftpls) | 列出远端目录 | POST / PUT / DELETE | ADMIN |
| [sftp.mkdir](sftp.md#sftpmkdir) | 建立远端目录 | POST / PUT / DELETE | ADMIN |
| [sftp.put](sftp.md#sftpput) | 上传设备文件到远端 | POST / PUT / DELETE | ADMIN |
| [sftp.rm](sftp.md#sftprm) | 删除远端文件 | POST / PUT / DELETE | ADMIN |
| [sftp.stat](sftp.md#sftpstat) | 读取远端文件属性 | POST / PUT / DELETE | ADMIN |

## SSH密钥接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [key.delete](key.md#keydelete) | 检查引用或删除密钥 | POST / PUT / DELETE | ADMIN |
| [key.export](key.md#keyexport) | 读取 SSH 公钥 | GET / POST | READ |
| [key.exportPrivate](key.md#keyexportprivate) | 导出可导出的 SSH 私钥 | POST / PUT / DELETE | ADMIN |
| [key.generate](key.md#keygenerate) | 生成 SSH 密钥 | POST / PUT / DELETE | ADMIN |
| [key.info](key.md#keyinfo) | 查看密钥元信息 | GET / POST | READ |
| [key.list](key.md#keylist) | 列出可见密钥 | GET / POST | READ |

## SSH主机指纹接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [hosts.clear](hosts.md#hostsclear) | 清空已记住的主机指纹 | POST / PUT / DELETE | ADMIN |
| [hosts.info](hosts.md#hostsinfo) | 查看主机指纹 | GET / POST | READ |
| [hosts.list](hosts.md#hostslist) | 列出已记住的主机指纹 | GET / POST | READ |
| [hosts.remove](hosts.md#hostsremove) | 删除一条指纹记录 | POST / PUT / DELETE | ADMIN |
| [hosts.update](hosts.md#hostsupdate) | 移除旧指纹，准备重新验证主机 | POST / PUT / DELETE | ADMIN |

## 普通与模块配置接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [config.delete](config.md#configdelete) | 删除一个配置键 | POST / PUT / DELETE | ADMIN |
| [config.get](config.md#configget) | 读取一个配置值 | GET / POST | 无需登录 |
| [config.list](config.md#configlist) | 读取配置键统计 | GET / POST | ADMIN |
| [config.module.list](config.md#configmodulelist) | 读取模块配置索引 | GET / POST | READ |
| [config.module.reset](config.md#configmodulereset) | 恢复模块默认配置 | POST / PUT / DELETE | ADMIN |
| [config.module.save](config.md#configmodulesave) | 保存模块配置 | POST / PUT / DELETE | ADMIN |
| [config.module.set](config.md#configmoduleset) | 修改模块中的配置键 | POST / PUT / DELETE | ADMIN |
| [config.module.show](config.md#configmoduleshow) | 读取模块配置 | GET / POST | READ |
| [config.save](config.md#configsave) | 保存普通配置 | POST / PUT / DELETE | ADMIN |
| [config.set](config.md#configset) | 设置一个配置值 | POST / PUT / DELETE | ADMIN |

## 引脚维护接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [gpio.info](gpio.md#gpioinfo) | 读取一个引脚状态 | GET / POST | READ |
| [gpio.list](gpio.md#gpiolist) | 列出可操作引脚 | GET / POST | READ |
| [gpio.set](gpio.md#gpioset) | 设置引脚电平 | POST / PUT / DELETE | ADMIN |
| [gpio.toggle](gpio.md#gpiotoggle) | 翻转引脚电平 | POST / PUT / DELETE | ADMIN |

## 升级与恢复接口

| 接口 | 用途 | HTTP | 最低权限 |
| --- | --- | --- | --- |
| [ota.abort](ota.md#otaabort) | 请求取消固件升级 | POST / PUT / DELETE | ADMIN |
| [ota.partitions](ota.md#otapartitions) | 读取升级分区 | GET / POST | 无需登录 |
| [ota.progress](ota.md#otaprogress) | 读取固件升级进度 | GET / POST | READ |
| [ota.rollback](ota.md#otarollback) | 回滚至另一固件 | POST / PUT / DELETE | ADMIN |
| [ota.server.get](ota.md#otaserverget) | 读取升级服务器配置 | GET / POST | READ |
| [ota.server.set](ota.md#otaserverset) | 配置升级服务器 | POST / PUT / DELETE | ADMIN |
| [ota.start_file](ota.md#otastart_file) | 从SD卡启动固件升级 | POST / PUT / DELETE | ADMIN |
| [ota.start_url](ota.md#otastart_url) | 从服务器启动固件升级 | POST / PUT / DELETE | ADMIN |
| [ota.status](ota.md#otastatus) | 读取固件升级总览 | GET / POST | READ |
| [ota.test_connection](ota.md#otatest_connection) | 测试升级文件连接 | POST / PUT / DELETE | ADMIN |
| [ota.upgrade_file](ota.md#otaupgrade_file) | 从SD卡启动固件升级 | POST / PUT / DELETE | ADMIN |
| [ota.upgrade_url](ota.md#otaupgrade_url) | 从服务器启动固件升级 | POST / PUT / DELETE | ADMIN |
| [ota.upload_abort](ota.md#otaupload_abort) | 中止固件上传控制 | POST / PUT / DELETE | ADMIN |
| [ota.upload_begin](ota.md#otaupload_begin) | 开始固件上传控制 | POST / PUT / DELETE | ADMIN |
| [ota.upload_end](ota.md#otaupload_end) | 结束固件上传控制 | POST / PUT / DELETE | ADMIN |
| [ota.validate](ota.md#otavalidate) | 确认当前固件 | POST / PUT / DELETE | ADMIN |
| [ota.version](ota.md#otaversion) | 读取固件版本 | GET / POST | 无需登录 |
| [ota.www.abort](ota.md#otawwwabort) | 请求取消网页资源升级 | POST / PUT / DELETE | ADMIN |
| [ota.www.progress](ota.md#otawwwprogress) | 读取网页资源升级进度 | GET / POST | READ |
| [ota.www.start](ota.md#otawwwstart) | 从服务器启动网页资源升级 | POST / PUT / DELETE | ADMIN |
| [ota.www.start_sdcard](ota.md#otawwwstart_sdcard) | 从SD卡启动网页资源升级 | POST / PUT / DELETE | ADMIN |
