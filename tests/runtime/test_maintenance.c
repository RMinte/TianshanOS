#include <assert.h>
#include <stdlib.h>
#include <stdio.h>
#include "cJSON.h"
#include "ts_maintenance.h"
#include "../../components/ts_automation/src/ts_maintenance_policy.inc"

static bool locked;
bool ts_maintenance_locked(void){return locked;}

int main(void)
{
    assert(op_ssh_action("ssh-keygen") && op_ssh_action("ssh-copy-id"));
    assert(op_ssh_action("ssh") && op_ssh_action("scp") && op_ssh_action("sftp"));
    assert(!op_ssh_action("ssh-copy-id-extra") && !op_ssh_action("ps"));
    const char *deny[]={"service.start","service.stop","service.restart","config.module.reset",
        "ota.start_url","ota.upgrade_url","ota.start_file","ota.upgrade_file","ota.rollback",
        "ota.abort","ota.upload_abort","ota.www.abort","ota.www.start","ota.www.start_sdcard","ota.upload_begin","ota.upload_end","ota.validate",
        "ssh.exec","ssh.exec_stream","ssh.services.start","ssh.keygen","ssh.copyid","ssh.revoke",
        "ssh.hosts.update","ssh.commands.remove","key.exportPrivate","key.export","key.generate","key.delete",
        "hosts.remove","sftp.get","sftp.put","sftp.ls","automation.test.ssh","network.lpmu_access.start"};
    const char *allow[]={"fan.target_lease.set","fan.target_lease.status","fan.target_lease.release","fan.tti_horizon.set",
        "ssh.exec_status","ota.status","ota.progress","service.status","service.list","fan.status","temp.status","license.status","automation.services.status","automation.services.list","ssh.hosts.list","key.list","hosts.list","device.usb.status"};
    for (unsigned i=0;i<sizeof(deny)/sizeof(deny[0]);i++) assert(!ts_maintenance_blocks_api(deny[i]));
    locked=true;
    for (unsigned i=0;i<sizeof(deny)/sizeof(deny[0]);i++) assert(ts_maintenance_blocks_api(deny[i]));
    for (unsigned i=0;i<sizeof(allow)/sizeof(allow[0]);i++) assert(!ts_maintenance_blocks_api(allow[i]));
    puts("PASS maintenance: manual remote operations denied, local controls and cached reads retained");
}
