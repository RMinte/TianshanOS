#include <assert.h>
#include <stdlib.h>
#include <stdio.h>
#include "cJSON.h"
#include "ts_maintenance.h"

static bool locked;
bool ts_maintenance_locked(void){return locked;}

int main(void)
{
    const char *deny[]={"ssh.exec","ssh.exec_stream","ssh.services.start","ssh.keygen","ssh.copyid","ssh.revoke",
        "ssh.hosts.update","ssh.commands.remove","key.exportPrivate","key.export","key.generate","key.delete",
        "hosts.remove","sftp.get","sftp.put","sftp.ls","automation.test.ssh","network.lpmu_access.start"};
    const char *allow[]={"fan.target_lease.set","fan.target_lease.status","fan.target_lease.release","fan.tti_horizon.set",
        "fan.status","temp.status","license.status","automation.services.status","automation.services.list","ssh.hosts.list","key.list","hosts.list","device.usb.status"};
    for (unsigned i=0;i<sizeof(deny)/sizeof(deny[0]);i++) assert(!ts_maintenance_blocks_api(deny[i]));
    locked=true;
    for (unsigned i=0;i<sizeof(deny)/sizeof(deny[0]);i++) assert(ts_maintenance_blocks_api(deny[i]));
    for (unsigned i=0;i<sizeof(allow)/sizeof(allow[0]);i++) assert(!ts_maintenance_blocks_api(allow[i]));
    puts("PASS maintenance: manual remote operations denied, local controls and cached reads retained");
}
