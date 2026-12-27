# API index

[Guide](../README.md) · [Dedicated HTTP paths](../http.md) · [WebSocket](../websocket.md)

Pick a group or search for an exact name. The 262 registered names include aliases. Login and logout also appear in the dedicated HTTP table.

- **Device and readings**　[Accounts and sessions](auth.md) (7) · [Controller status](system.md) (8) · [Computers and USB](device.md) (9) · [Power and protection](power.md) (13) · [Temperature](temp.md) (6)
- **Cooling, display and monitoring**　[Fans](fan.md) (13) · [Lights and matrix](led.md) (24) · [Compute monitoring](monitor.md) (6) · [Monitoring layout](ui.md) (2)
- **Network and time**　[Network](network.md) (9) · [WiFi management](wifi.md) (4) · [Address allocation](dhcp.md) (4) · [Network forwarding](nat.md) (4) · [Time](time.md) (5) · [Application-computer network setup](lpmu_access.md) (3)
- **Storage, services and licensing**　[Device files](storage.md) (11) · [Controller services](service.md) (5) · [Logs](log.md) (5) · [Identity and licensing](license.md) (3)
- **Automation and remote management**　[Automation and managed services](automation.md) (50) · [SSH connections and commands](ssh.md) (19) · [Remote files](sftp.md) (6) · [SSH keys](key.md) (6) · [SSH fingerprints](hosts.md) (5)
- **Settings and updates**　[General and module configuration](config.md) (10) · [Pin maintenance](gpio.md) (4) · [Updates and recovery](ota.md) (21)

**Reading access levels**　These are minimums. Only the language preference is public for `config.get`. Full `ota.partitions` details require login. Formatting via `storage.sd.prepare` requires ROOT. Open an entry to check resource, lock and license requirements.

## Accounts and sessions

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [auth.admin.reset_password](auth.md#authadminreset_password) | Restore the admin default password | POST | ROOT |
| [auth.admin.set_password](auth.md#authadminset_password) | Root sets admin password | POST | ROOT |
| [auth.change_password](auth.md#authchange_password) | Change password | POST | Body token |
| [auth.login](auth.md#authlogin) | User login | POST | Public |
| [auth.logout](auth.md#authlogout) | User logout | POST | Session token (header) |
| [auth.root.set_password](auth.md#authrootset_password) | Root sets root password | POST | ROOT |
| [auth.status](auth.md#authstatus) | Check auth status | POST | Body token |

## Controller status

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [system.apis](system.md#systemapis) | List all registered APIs | GET / POST | READ |
| [system.cpu](system.md#systemcpu) | Get CPU core statistics | GET / POST | Public |
| [system.info](system.md#systeminfo) | Get system information | GET / POST | Public |
| [system.log.level](system.md#systemloglevel) | Get/set log level | POST / PUT / DELETE | ADMIN |
| [system.memory](system.md#systemmemory) | Get memory information | GET / POST | Public |
| [system.memory_detail](system.md#systemmemory_detail) | Get detailed memory analysis | GET / POST | ADMIN |
| [system.reboot](system.md#systemreboot) | Reboot the system | POST / PUT / DELETE | ADMIN |
| [system.tasks](system.md#systemtasks) | Get task list | GET / POST | ADMIN |

## Computers and USB

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [device.fan.set](device.md#devicefanset) | Set fan mode and duty | POST / PUT / DELETE | ADMIN |
| [device.fan.status](device.md#devicefanstatus) | Get fan status | GET / POST | Public |
| [device.ping](device.md#deviceping) | Check IPv4 reachability (ICMP) | POST / PUT / DELETE | ADMIN |
| [device.power](device.md#devicepower) | Control device power (on/off/force_off) | POST / PUT / DELETE | ADMIN |
| [device.power.status](device.md#devicepowerstatus) | Get power measurements | GET / POST | Public |
| [device.reset](device.md#devicereset) | Reset device | POST / PUT / DELETE | ADMIN |
| [device.status](device.md#devicestatus) | Get device power status | GET / POST | Public |
| [device.usb.set](device.md#deviceusbset) | Set USB MUX target | POST / PUT / DELETE | ADMIN |
| [device.usb.status](device.md#deviceusbstatus) | Get USB MUX status | GET / POST | Public |

## Power and protection

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [power.chip](power.md#powerchip) | Get power chip data | GET / POST | Public |
| [power.debug](power.md#powerdebug) | Set debug mode | POST / PUT / DELETE | ADMIN |
| [power.interval.set](power.md#powerintervalset) | Set sampling interval | POST / PUT / DELETE | ADMIN |
| [power.monitor.start](power.md#powermonitorstart) | Start power monitoring | POST / PUT / DELETE | ADMIN |
| [power.monitor.stop](power.md#powermonitorstop) | Stop power monitoring | POST / PUT / DELETE | ADMIN |
| [power.protection.config](power.md#powerprotectionconfig) | Get voltage protection configuration | GET / POST | READ |
| [power.protection.set](power.md#powerprotectionset) | Configure voltage protection | POST / PUT / DELETE | ADMIN |
| [power.protection.status](power.md#powerprotectionstatus) | Get voltage protection status | GET / POST | Public |
| [power.stats](power.md#powerstats) | Get monitoring statistics | GET / POST | READ |
| [power.stats.reset](power.md#powerstatsreset) | Reset monitoring statistics | POST / PUT / DELETE | ADMIN |
| [power.status](power.md#powerstatus) | Get power monitoring status | GET / POST | Public |
| [power.threshold.set](power.md#powerthresholdset) | Set voltage thresholds | POST / PUT / DELETE | ADMIN |
| [power.voltage](power.md#powervoltage) | Read current voltage | GET / POST | Public |

## Temperature

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [temp.bind](temp.md#tempbind) | Bind/unbind temperature to a system variable | POST / PUT / DELETE | ADMIN |
| [temp.manual](temp.md#tempmanual) | Set/get manual temperature mode | POST / PUT / DELETE | ADMIN |
| [temp.read](temp.md#tempread) | Read current temperature | GET / POST | READ |
| [temp.select](temp.md#tempselect) | Set/get preferred temperature source | POST / PUT / DELETE | ADMIN |
| [temp.sources](temp.md#tempsources) | Get all temperature sources info | GET / POST | READ |
| [temp.status](temp.md#tempstatus) | Get temperature system status | GET / POST | Public |

## Fans

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [fan.config](fan.md#fanconfig) | Get fan configuration including curve | GET / POST | READ |
| [fan.curve](fan.md#fancurve) | Set temperature curve for fan | POST / PUT / DELETE | ADMIN |
| [fan.enable](fan.md#fanenable) | Enable or disable a fan | POST / PUT / DELETE | ADMIN |
| [fan.import_config](fan.md#fanimport_config) | Apply a complete fan curve | POST | ADMIN |
| [fan.limits](fan.md#fanlimits) | Set duty cycle limits (min/max) | POST / PUT / DELETE | ADMIN |
| [fan.mode](fan.md#fanmode) | Set fan operating mode | POST / PUT / DELETE | ADMIN |
| [fan.save](fan.md#fansave) | Save fan configuration to NVS | POST / PUT / DELETE | ADMIN |
| [fan.set](fan.md#fanset) | Set fan speed (manual mode) | POST / PUT / DELETE | ADMIN |
| [fan.status](fan.md#fanstatus) | Get fan status | GET / POST | Public |
| [fan.target_lease.release](fan.md#fantarget_leaserelease) | Return control to the device | POST / PUT / DELETE | ADMIN |
| [fan.target_lease.set](fan.md#fantarget_leaseset) | Request or renew temporary control | POST / PUT / DELETE | ADMIN |
| [fan.target_lease.status](fan.md#fantarget_leasestatus) | Check who controls the fan | GET / POST | READ |
| [fan.tti_horizon.set](fan.md#fantti_horizonset) | Send a forecast for display | POST | ADMIN |

## Lights and matrix

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [led.boot.config](led.md#ledbootconfig) | Get LED boot configuration | GET / POST | READ |
| [led.brightness](led.md#ledbrightness) | Get/set device brightness | POST / PUT / DELETE | ADMIN |
| [led.clear](led.md#ledclear) | Clear all LEDs on device | POST / PUT / DELETE | ADMIN |
| [led.color.hsv](led.md#ledcolorhsv) | Convert HSV to RGB | GET / POST | READ |
| [led.color.parse](led.md#ledcolorparse) | Parse color string to RGB | GET / POST | READ |
| [led.color_correction.export](led.md#ledcolor_correctionexport) | Export color correction config to SD card | POST / PUT / DELETE | ADMIN |
| [led.color_correction.get](led.md#ledcolor_correctionget) | Get color correction configuration | GET / POST | READ |
| [led.color_correction.import](led.md#ledcolor_correctionimport) | Import color correction config from SD card | POST / PUT / DELETE | ADMIN |
| [led.color_correction.reset](led.md#ledcolor_correctionreset) | Reset color correction to defaults | POST / PUT / DELETE | ADMIN |
| [led.color_correction.set](led.md#ledcolor_correctionset) | Set color correction configuration | POST / PUT / DELETE | ADMIN |
| [led.effect.list](led.md#ledeffectlist) | List available effects | GET / POST | READ |
| [led.effect.start](led.md#ledeffectstart) | Start effect on device | POST / PUT / DELETE | ADMIN |
| [led.effect.stop](led.md#ledeffectstop) | Stop effect on device | POST / PUT / DELETE | ADMIN |
| [led.fill](led.md#ledfill) | Fill all LEDs with color | POST / PUT / DELETE | ADMIN |
| [led.filter.list](led.md#ledfilterlist) | List available post-processing filters | GET / POST | READ |
| [led.filter.start](led.md#ledfilterstart) | Apply post-processing filter | POST / PUT / DELETE | ADMIN |
| [led.filter.stop](led.md#ledfilterstop) | Stop post-processing filter | POST / PUT / DELETE | ADMIN |
| [led.image](led.md#ledimage) | Display image on matrix | POST / PUT / DELETE | ADMIN |
| [led.list](led.md#ledlist) | List LED devices | GET / POST | Public |
| [led.qrcode](led.md#ledqrcode) | Generate and display QR code | POST / PUT / DELETE | ADMIN |
| [led.save](led.md#ledsave) | Save current state as boot configuration | POST / PUT / DELETE | ADMIN |
| [led.set](led.md#ledset) | Set an LED pixel range | POST / PUT / DELETE | ADMIN |
| [led.text](led.md#ledtext) | Display text on matrix | POST / PUT / DELETE | ADMIN |
| [led.text.stop](led.md#ledtextstop) | Stop text overlay | POST / PUT / DELETE | ADMIN |

## Compute monitoring

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [monitor.config](monitor.md#monitorconfig) | Get Compute monitor configuration | GET / POST | READ |
| [monitor.data](monitor.md#monitordata) | Get latest Compute telemetry data | GET / POST | READ |
| [monitor.set_server](monitor.md#monitorset_server) | Set compute monitoring server IP and port | POST / PUT / DELETE | ADMIN |
| [monitor.start](monitor.md#monitorstart) | Start Compute monitoring | POST / PUT / DELETE | ADMIN |
| [monitor.status](monitor.md#monitorstatus) | Get Compute monitor status | GET / POST | READ |
| [monitor.stop](monitor.md#monitorstop) | Stop Compute monitoring | POST / PUT / DELETE | ADMIN |

## Monitoring layout

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [ui.widgets.get](ui.md#uiwidgetsget) | Get data widgets configuration | GET / POST | READ |
| [ui.widgets.set](ui.md#uiwidgetsset) | Save data widgets configuration | POST / PUT / DELETE | ADMIN |

## Network

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [network.eth.status](network.md#networkethstatus) | Get Ethernet status | GET / POST | Public |
| [network.hostname](network.md#networkhostname) | Get/set hostname | POST / PUT / DELETE | ADMIN |
| [network.status](network.md#networkstatus) | Get overall network status | GET / POST | Public |
| [network.wifi.ap.config](network.md#networkwifiapconfig) | Configure WiFi AP | POST / PUT / DELETE | ADMIN |
| [network.wifi.ap.stations](network.md#networkwifiapstations) | Get connected AP stations | GET / POST | READ |
| [network.wifi.connect](network.md#networkwificonnect) | Connect to WiFi network | POST / PUT / DELETE | ADMIN |
| [network.wifi.disconnect](network.md#networkwifidisconnect) | Disconnect from WiFi | POST / PUT / DELETE | ADMIN |
| [network.wifi.mode](network.md#networkwifimode) | Get/set WiFi mode | POST / PUT / DELETE | ADMIN |
| [network.wifi.scan](network.md#networkwifiscan) | Scan for WiFi networks | POST / PUT / DELETE | ADMIN |

## WiFi management

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [wifi.connect](wifi.md#wificonnect) | Connect to WiFi network | POST / PUT / DELETE | ADMIN |
| [wifi.disconnect](wifi.md#wifidisconnect) | Disconnect from WiFi | POST / PUT / DELETE | ADMIN |
| [wifi.scan](wifi.md#wifiscan) | Scan for WiFi networks | POST / PUT / DELETE | ADMIN |
| [wifi.status](wifi.md#wifistatus) | Get WiFi status | GET / POST | Public |

## Address allocation

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [dhcp.clients](dhcp.md#dhcpclients) | List DHCP clients | GET / POST | READ |
| [dhcp.start](dhcp.md#dhcpstart) | Start DHCP server | POST / PUT / DELETE | ADMIN |
| [dhcp.status](dhcp.md#dhcpstatus) | Get DHCP server status | GET / POST | READ |
| [dhcp.stop](dhcp.md#dhcpstop) | Stop DHCP server | POST / PUT / DELETE | ADMIN |

## Network forwarding

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [nat.disable](nat.md#natdisable) | Disable NAT gateway | POST / PUT / DELETE | ADMIN |
| [nat.enable](nat.md#natenable) | Enable NAT gateway | POST / PUT / DELETE | ADMIN |
| [nat.save](nat.md#natsave) | Save NAT configuration | POST / PUT / DELETE | ADMIN |
| [nat.status](nat.md#natstatus) | Get NAT gateway status | GET / POST | READ |

## Time

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [time.force_sync](time.md#timeforce_sync) | Force NTP sync | POST / PUT / DELETE | ADMIN |
| [time.info](time.md#timeinfo) | Get time sync info | GET / POST | Public |
| [time.set_ntp](time.md#timeset_ntp) | Set NTP server | POST / PUT / DELETE | ADMIN |
| [time.set_timezone](time.md#timeset_timezone) | Set timezone | POST / PUT / DELETE | ADMIN |
| [time.sync](time.md#timesync) | Sync time from browser | POST / PUT / DELETE | ADMIN |

## Application-computer network setup

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [network.lpmu_access.log](lpmu_access.md#networklpmu_accesslog) | Get the execution log for an application computer network access run | GET / POST | ADMIN |
| [network.lpmu_access.start](lpmu_access.md#networklpmu_accessstart) | Start application computer upstream-network access setup | POST / PUT / DELETE | ADMIN |
| [network.lpmu_access.status](lpmu_access.md#networklpmu_accessstatus) | Get application computer upstream-network access setup status | GET / POST | ADMIN |

## Device files

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [storage.delete](storage.md#storagedelete) | Delete file or directory | POST / PUT / DELETE | ADMIN |
| [storage.info](storage.md#storageinfo) | Get file info | GET / POST | ADMIN |
| [storage.list](storage.md#storagelist) | List directory contents | GET / POST | ADMIN |
| [storage.mkdir](storage.md#storagemkdir) | Create directory | POST / PUT / DELETE | ADMIN |
| [storage.mount](storage.md#storagemount) | Mount SD card | POST / PUT / DELETE | ADMIN |
| [storage.read](storage.md#storageread) | Read file content | GET / POST | ADMIN |
| [storage.rename](storage.md#storagerename) | Rename/move file | POST / PUT / DELETE | ADMIN |
| [storage.sd.inspect](storage.md#storagesdinspect) | Inspect the card and its latest operation | GET / POST | ADMIN |
| [storage.sd.prepare](storage.md#storagesdprepare) | Add missing folders or format an SD card | POST | ADMIN |
| [storage.status](storage.md#storagestatus) | Get storage status | GET / POST | Public |
| [storage.unmount](storage.md#storageunmount) | Unmount SD card | POST / PUT / DELETE | ADMIN |

## Controller services

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [service.list](service.md#servicelist) | List all services | GET / POST | Public |
| [service.restart](service.md#servicerestart) | Restart a service | POST / PUT / DELETE | ROOT |
| [service.start](service.md#servicestart) | Start a service | POST / PUT / DELETE | ROOT |
| [service.status](service.md#servicestatus) | Get service status | GET / POST | Public |
| [service.stop](service.md#servicestop) | Stop a service | POST / PUT / DELETE | ROOT |

## Logs

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [log.capture](log.md#logcapture) | Enable/disable ESP_LOG capture | POST / PUT / DELETE | ADMIN |
| [log.clear](log.md#logclear) | Clear log buffer | POST / PUT / DELETE | ADMIN |
| [log.list](log.md#loglist) | Get log entries with filtering | GET / POST | ADMIN |
| [log.setLevel](log.md#logsetlevel) | Set log level | POST / PUT / DELETE | ADMIN |
| [log.stats](log.md#logstats) | Get log system statistics | GET / POST | ADMIN |

## Identity and licensing

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [license.import](license.md#licenseimport) | Install a reviewed license | POST | ADMIN |
| [license.preview](license.md#licensepreview) | Preview a license | POST | ADMIN |
| [license.status](license.md#licensestatus) | Check activation and feature licenses | GET / POST | ADMIN |

## Automation and managed services

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [automation.action.stats](automation.md#automationactionstats) | Get action execution statistics | GET / POST | READ |
| [automation.action.stats.reset](automation.md#automationactionstatsreset) | Reset action statistics | POST / PUT / DELETE | ADMIN |
| [automation.actions.add](automation.md#automationactionsadd) | Create a new action template | POST / PUT / DELETE | ROOT |
| [automation.actions.delete](automation.md#automationactionsdelete) | Delete an action template | POST / PUT / DELETE | ROOT |
| [automation.actions.execute](automation.md#automationactionsexecute) | Execute an action template | POST / PUT / DELETE | ADMIN |
| [automation.actions.get](automation.md#automationactionsget) | Get action template by ID | GET / POST | READ |
| [automation.actions.list](automation.md#automationactionslist) | List all action templates | GET / POST | READ |
| [automation.actions.update](automation.md#automationactionsupdate) | Update an existing action template | POST / PUT / DELETE | ROOT |
| [automation.config.apply](automation.md#automationconfigapply) | Apply the confirmed restore or source choice | POST | ROOT |
| [automation.config.backup](automation.md#automationconfigbackup) | Save the complete emergency configuration | POST / PUT / DELETE | ROOT |
| [automation.config.enable](automation.md#automationconfigenable) | Explicitly enable or pause the current configuration | POST / PUT / DELETE | ROOT |
| [automation.config.preview](automation.md#automationconfigpreview) | Preview a configuration restore or source choice | POST | ROOT |
| [automation.config.refresh](automation.md#automationconfigrefresh) | Check SD card once without changing the user choice | POST / PUT / DELETE | ROOT |
| [automation.config.status](automation.md#automationconfigstatus) | Current automation storage and backup status | GET / POST | READ |
| [automation.pause](automation.md#automationpause) | Pause automation engine | POST / PUT / DELETE | ADMIN |
| [automation.proxy.fetch](automation.md#automationproxyfetch) | Proxy fetch from external REST API | POST | READ |
| [automation.proxy.socketio_test](automation.md#automationproxysocketio_test) | Test Socket.IO connection (v4 protocol) | POST | ROOT |
| [automation.proxy.websocket_test](automation.md#automationproxywebsocket_test) | Test WebSocket connection | POST | ROOT |
| [automation.reload](automation.md#automationreload) | Reload configuration | POST / PUT / DELETE | ROOT |
| [automation.resume](automation.md#automationresume) | Resume automation engine | POST / PUT / DELETE | ADMIN |
| [automation.rules.add](automation.md#automationrulesadd) | Add a new rule | POST / PUT / DELETE | ROOT |
| [automation.rules.delete](automation.md#automationrulesdelete) | Delete a rule | POST / PUT / DELETE | ROOT |
| [automation.rules.disable](automation.md#automationrulesdisable) | Disable a rule | POST / PUT / DELETE | ADMIN |
| [automation.rules.enable](automation.md#automationrulesenable) | Enable a rule | POST / PUT / DELETE | ADMIN |
| [automation.rules.get](automation.md#automationrulesget) | Get rule details by ID | GET / POST | READ |
| [automation.rules.list](automation.md#automationruleslist) | List all rules | GET / POST | READ |
| [automation.rules.trigger](automation.md#automationrulestrigger) | Manually trigger a rule | POST / PUT / DELETE | ADMIN |
| [automation.rules.update](automation.md#automationrulesupdate) | Update rule with expected revision | POST / PUT / DELETE | ROOT |
| [automation.services.list](automation.md#automationserviceslist) | List independent remote service controls | GET / POST | READ |
| [automation.services.status](automation.md#automationservicesstatus) | Confirm managed remote process state | GET / POST | READ |
| [automation.services.stop](automation.md#automationservicesstop) | Stop verified managed remote process | POST / PUT / DELETE | ADMIN |
| [automation.sources.add](automation.md#automationsourcesadd) | Add a new data source | POST / PUT / DELETE | ROOT |
| [automation.sources.add_mapping](automation.md#automationsourcesadd_mapping) | Add a field mapping to an existing data source | POST / PUT / DELETE | ROOT |
| [automation.sources.delete](automation.md#automationsourcesdelete) | Delete a data source | POST / PUT / DELETE | ROOT |
| [automation.sources.disable](automation.md#automationsourcesdisable) | Disable a data source | POST / PUT / DELETE | ADMIN |
| [automation.sources.enable](automation.md#automationsourcesenable) | Enable a data source | POST / PUT / DELETE | ADMIN |
| [automation.sources.list](automation.md#automationsourceslist) | List all data sources | GET / POST | READ |
| [automation.sources.remove_mapping](automation.md#automationsourcesremove_mapping) | Remove a field mapping from a data source | POST / PUT / DELETE | ROOT |
| [automation.sources.update](automation.md#automationsourcesupdate) | Update an existing data source | POST / PUT / DELETE | ROOT |
| [automation.start](automation.md#automationstart) | Start automation engine | POST / PUT / DELETE | ADMIN |
| [automation.status](automation.md#automationstatus) | Get automation engine status | GET / POST | READ |
| [automation.stop](automation.md#automationstop) | Stop automation engine | POST / PUT / DELETE | ADMIN |
| [automation.test.device](automation.md#automationtestdevice) | Test device control action | POST / PUT / DELETE | ADMIN |
| [automation.test.gpio](automation.md#automationtestgpio) | Test GPIO action | POST / PUT / DELETE | ADMIN |
| [automation.test.led](automation.md#automationtestled) | Test LED action | POST / PUT / DELETE | ADMIN |
| [automation.test.ssh](automation.md#automationtestssh) | Test SSH command execution | POST | ROOT |
| [automation.variables.delete](automation.md#automationvariablesdelete) | Delete a saved user variable | POST / PUT / DELETE | ROOT |
| [automation.variables.get](automation.md#automationvariablesget) | Get variable value | GET / POST | READ |
| [automation.variables.list](automation.md#automationvariableslist) | List all variables | GET / POST | READ |
| [automation.variables.set](automation.md#automationvariablesset) | Set variable value | POST / PUT / DELETE | ROOT |

## SSH connections and commands

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [ssh.cancel](ssh.md#sshcancel) | Cancel running SSH exec session | POST / PUT / DELETE | ROOT |
| [ssh.commands.add](ssh.md#sshcommandsadd) | Add a new SSH command | POST / PUT / DELETE | ROOT |
| [ssh.commands.get](ssh.md#sshcommandsget) | Get SSH command configuration by ID | GET / POST | READ |
| [ssh.commands.list](ssh.md#sshcommandslist) | List all SSH command configurations | GET / POST | READ |
| [ssh.commands.remove](ssh.md#sshcommandsremove) | Remove SSH command configuration | POST / PUT / DELETE | ROOT |
| [ssh.commands.update](ssh.md#sshcommandsupdate) | Update an existing SSH command | POST / PUT / DELETE | ROOT |
| [ssh.copyid](ssh.md#sshcopyid) | Deploy public key to remote server | POST / PUT / DELETE | ADMIN |
| [ssh.exec](ssh.md#sshexec) | Execute remote command via SSH | POST / PUT / DELETE | ROOT |
| [ssh.exec_status](ssh.md#sshexec_status) | Read owned current or latest SSH result | GET / POST | ROOT |
| [ssh.exec_stream](ssh.md#sshexec_stream) | Execute remote command with streaming output via WebSocket | POST / PUT / DELETE | ROOT |
| [ssh.hosts.add](ssh.md#sshhostsadd) | Add SSH host configuration | POST / PUT / DELETE | ADMIN |
| [ssh.hosts.get](ssh.md#sshhostsget) | Get SSH host configuration by ID | GET / POST | READ |
| [ssh.hosts.list](ssh.md#sshhostslist) | List all SSH host configurations | GET / POST | READ |
| [ssh.hosts.remove](ssh.md#sshhostsremove) | Remove SSH host configuration | POST / PUT / DELETE | ADMIN |
| [ssh.hosts.update](ssh.md#sshhostsupdate) | Update an existing SSH host | POST / PUT / DELETE | ADMIN |
| [ssh.keygen](ssh.md#sshkeygen) | Generate SSH key pair | POST / PUT / DELETE | ADMIN |
| [ssh.revoke](ssh.md#sshrevoke) | Revoke (remove) deployed public key from remote server | POST / PUT / DELETE | ADMIN |
| [ssh.services.start](ssh.md#sshservicesstart) | Start a stored managed service | POST / PUT / DELETE | ADMIN |
| [ssh.test](ssh.md#sshtest) | Test SSH connection | POST / PUT / DELETE | ADMIN |

## Remote files

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [sftp.get](sftp.md#sftpget) | Download file via SFTP | POST / PUT / DELETE | ADMIN |
| [sftp.ls](sftp.md#sftpls) | List remote directory via SFTP | POST / PUT / DELETE | ADMIN |
| [sftp.mkdir](sftp.md#sftpmkdir) | Create remote directory via SFTP | POST / PUT / DELETE | ADMIN |
| [sftp.put](sftp.md#sftpput) | Upload file via SFTP | POST / PUT / DELETE | ADMIN |
| [sftp.rm](sftp.md#sftprm) | Delete remote file via SFTP | POST / PUT / DELETE | ADMIN |
| [sftp.stat](sftp.md#sftpstat) | Get remote file information via SFTP | POST / PUT / DELETE | ADMIN |

## SSH keys

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [key.delete](key.md#keydelete) | Delete a key | POST / PUT / DELETE | ADMIN |
| [key.export](key.md#keyexport) | Export public key | GET / POST | READ |
| [key.exportPrivate](key.md#keyexportprivate) | Export private key (only for exportable keys) | POST / PUT / DELETE | ADMIN |
| [key.generate](key.md#keygenerate) | Generate a new key | POST / PUT / DELETE | ADMIN |
| [key.info](key.md#keyinfo) | Get key info | GET / POST | READ |
| [key.list](key.md#keylist) | List all stored keys | GET / POST | READ |

## SSH fingerprints

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [hosts.clear](hosts.md#hostsclear) | Clear all known hosts | POST / PUT / DELETE | ADMIN |
| [hosts.info](hosts.md#hostsinfo) | Get known host info | GET / POST | READ |
| [hosts.list](hosts.md#hostslist) | List all known SSH hosts | GET / POST | READ |
| [hosts.remove](hosts.md#hostsremove) | Remove a known host | POST / PUT / DELETE | ADMIN |
| [hosts.update](hosts.md#hostsupdate) | Remove the old fingerprint before verifying the host again | POST / PUT / DELETE | ADMIN |

## General and module configuration

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [config.delete](config.md#configdelete) | Delete configuration value | POST / PUT / DELETE | ADMIN |
| [config.get](config.md#configget) | Get configuration value | GET / POST | Public |
| [config.list](config.md#configlist) | List configuration keys | GET / POST | ADMIN |
| [config.module.list](config.md#configmodulelist) | List all config modules | GET / POST | READ |
| [config.module.reset](config.md#configmodulereset) | Reset module configuration | POST / PUT / DELETE | ADMIN |
| [config.module.save](config.md#configmodulesave) | Save module configuration to NVS | POST / PUT / DELETE | ADMIN |
| [config.module.set](config.md#configmoduleset) | Set module configuration | POST / PUT / DELETE | ADMIN |
| [config.module.show](config.md#configmoduleshow) | Show module configuration | GET / POST | READ |
| [config.save](config.md#configsave) | Save configuration to storage | POST / PUT / DELETE | ADMIN |
| [config.set](config.md#configset) | Set configuration value | POST / PUT / DELETE | ADMIN |

## Pin maintenance

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [gpio.info](gpio.md#gpioinfo) | Get GPIO pin info | GET / POST | READ |
| [gpio.list](gpio.md#gpiolist) | List all controllable GPIO pins | GET / POST | READ |
| [gpio.set](gpio.md#gpioset) | Set GPIO level | POST / PUT / DELETE | ADMIN |
| [gpio.toggle](gpio.md#gpiotoggle) | Toggle GPIO level | POST / PUT / DELETE | ADMIN |

## Updates and recovery

| API | Purpose | HTTP | Access |
| --- | --- | --- | --- |
| [ota.abort](ota.md#otaabort) | Request firmware update cancellation | POST / PUT / DELETE | ADMIN |
| [ota.partitions](ota.md#otapartitions) | Inspect update partitions | GET / POST | Public |
| [ota.progress](ota.md#otaprogress) | Read firmware update progress | GET / POST | READ |
| [ota.rollback](ota.md#otarollback) | Roll back firmware | POST / PUT / DELETE | ADMIN |
| [ota.server.get](ota.md#otaserverget) | Read update-server configuration | GET / POST | READ |
| [ota.server.set](ota.md#otaserverset) | Set update-server configuration | POST / PUT / DELETE | ADMIN |
| [ota.start_file](ota.md#otastart_file) | Start firmware update from SD | POST / PUT / DELETE | ADMIN |
| [ota.start_url](ota.md#otastart_url) | Start firmware update from a URL | POST / PUT / DELETE | ADMIN |
| [ota.status](ota.md#otastatus) | Read firmware update status | GET / POST | READ |
| [ota.test_connection](ota.md#otatest_connection) | Probe an update URL | POST / PUT / DELETE | ADMIN |
| [ota.upgrade_file](ota.md#otaupgrade_file) | Compatibility alias for ota.start_file | POST / PUT / DELETE | ADMIN |
| [ota.upgrade_url](ota.md#otaupgrade_url) | Compatibility alias for ota.start_url | POST / PUT / DELETE | ADMIN |
| [ota.upload_abort](ota.md#otaupload_abort) | Abort firmware upload control | POST / PUT / DELETE | ADMIN |
| [ota.upload_begin](ota.md#otaupload_begin) | Begin firmware upload control | POST / PUT / DELETE | ADMIN |
| [ota.upload_end](ota.md#otaupload_end) | Finish firmware upload control | POST / PUT / DELETE | ADMIN |
| [ota.validate](ota.md#otavalidate) | Confirm healthy running firmware | POST / PUT / DELETE | ADMIN |
| [ota.version](ota.md#otaversion) | Read firmware version | GET / POST | Public |
| [ota.www.abort](ota.md#otawwwabort) | Request WWW update cancellation | POST / PUT / DELETE | ADMIN |
| [ota.www.progress](ota.md#otawwwprogress) | Read WWW update progress | GET / POST | READ |
| [ota.www.start](ota.md#otawwwstart) | Start WWW update from a URL | POST / PUT / DELETE | ADMIN |
| [ota.www.start_sdcard](ota.md#otawwwstart_sdcard) | Start WWW update from SD | POST / PUT / DELETE | ADMIN |
