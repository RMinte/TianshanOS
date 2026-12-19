#include <assert.h>
#include <stdlib.h>
#include <stdio.h>
#include "cJSON.h"
#include "ts_maintenance.h"

static bool locked;
bool ts_maintenance_locked(void){return locked;}
typedef cJSON ts_auto_config_view_t;
static cJSON *document;
static const cJSON *ts_auto_config_acquire(void){return document;}
static const cJSON *ts_auto_config_json(const cJSON *root){return root;}
static void ts_auto_config_release(const cJSON *view){assert(view==document);}
#define TS_AUTO_SRC_VARIABLE 4
#include "../../components/ts_automation/src/ts_maintenance_policy.inc"

int main(void)
{
    const char *deny[]={"ssh.exec","ssh.exec_stream","ssh.services.start","ssh.keygen","ssh.copyid","ssh.revoke",
        "ssh.hosts.update","ssh.commands.remove","key.exportPrivate","key.export","key.generate","key.delete",
        "hosts.remove","sftp.get","sftp.put","sftp.ls","automation.test.ssh","network.lpmu_access.start"};
    const char *allow[]={"fan.target_lease.set","fan.target_lease.status","fan.target_lease.release","fan.tti_horizon.set",
        "fan.status","temp.status","license.status","ssh.hosts.list","key.list","hosts.list","device.usb.status"};
    for (unsigned i=0;i<sizeof(deny)/sizeof(deny[0]);i++) assert(!ts_maintenance_blocks_api(deny[i]));
    locked=true;
    for (unsigned i=0;i<sizeof(deny)/sizeof(deny[0]);i++) assert(ts_maintenance_blocks_api(deny[i]));
    for (unsigned i=0;i<sizeof(allow)/sizeof(allow[0]);i++) assert(!ts_maintenance_blocks_api(allow[i]));
    document=cJSON_Parse("{\"commands\":[{\"id\":\"start\"}],\"hosts\":[],\"sources\":[{\"id\":\"watch\",\"var_prefix\":\"cmd.\"}],"
        "\"actions\":[{\"id\":\"launch\",\"type\":\"ssh_cmd_ref\",\"ssh_ref\":{\"cmd_id\":\"start\"}}],"
        "\"rules\":[{\"id\":\"model\",\"actions\":[{\"template_id\":\"launch\"}]},{\"id\":\"panel\",\"actions\":[{\"type\":\"led\"}]}]}");
    assert(document && ts_auto_manual_blocked("rules","model") && !ts_auto_manual_blocked("rules","panel"));
    cJSON *local=cJSON_Parse("{\"type\":\"cli\",\"cli\":{\"command\":\"led status\"}}");
    cJSON *remote=cJSON_Parse("{\"type\":\"cli\",\"cli\":{\"command\":\"  ssh --test\"}}");
    cJSON *variable=cJSON_Parse("{\"type\":4,\"var_name\":\"cmd.output\"}");
    assert(!op_ssh_action(local)&&op_ssh_action(remote)&&op_protected(document,"sources",variable));
    cJSON_Delete(local);cJSON_Delete(remote);cJSON_Delete(variable);
    cJSON *dependent=cJSON_Parse("{\"conditions\":{\"items\":[{\"variable\":\"watch.status\"}]}}");
    cJSON *unrelated=cJSON_Parse("{\"conditions\":[{\"variable\":\"watchdog.status\"}]}");
    cJSON *expanded=cJSON_Parse("{\"type\":\"log\",\"message\":\"${cmd.status}\"}");
    assert(op_protected(document,"rules",dependent) && !op_protected(document,"rules",unrelated));
    assert(op_protected(document,"actions",expanded));
    cJSON_Delete(dependent);cJSON_Delete(unrelated);cJSON_Delete(expanded);
    const char *groups[]={"commands","actions","rules","sources"};
    for(unsigned i=0;i<4;i++){
        cJSON *next=cJSON_Duplicate(document,true);
        assert(!op_changes_ssh(document,next));
        cJSON *rows=cJSON_GetObjectItem(next,groups[i]);
        cJSON_AddBoolToObject(cJSON_GetArrayItem(rows,0),"enabled",true);
        assert(op_changes_ssh(document,next));
        cJSON_DeleteItemFromArray(rows,0);
        assert(op_changes_ssh(document,next)&&op_changes_ssh(next,document));
        cJSON_Delete(next);
    }
    cJSON *next=cJSON_Duplicate(document,true);
    cJSON_DeleteItemFromArray(cJSON_GetObjectItem(next,"rules"),1);
    assert(!op_changes_ssh(document,next));
    cJSON_Delete(next);cJSON_Delete(document);
    puts("PASS maintenance access and SSH reference ownership");
}
