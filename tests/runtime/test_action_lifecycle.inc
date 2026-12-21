static void lifecycle_seed(void)
{
    cJSON *json=mode_seed();assert(ts_auto_config_install(TS_AUTO_CONFIG_SD,json,NULL)==ESP_OK);cJSON_Delete(json);
    assert(ts_auto_config_enable(true,NULL,NULL)==ESP_OK);
}
static void lock_during_pulse(void) {maintenance_locked=true;delay_hook=NULL;}

static void assert_locked_edit(ts_api_handler_t handler,const char *json)
{
    ts_auto_config_status_t before=status();
    cJSON *params=cJSON_Parse(json);
    assert(params && cJSON_AddStringToObject(params,"active_version",before.active_version));
    ts_api_result_t result={0};
    assert(handler(params,&result)==ESP_OK && result.code!=TS_API_OK);
    assert(!strcmp(result.message,"no_permission"));
    assert(cJSON_IsFalse(cJSON_GetObjectItem(result.data,"saved")));
    assert(!strcmp(before.active_version,status().active_version));
    ts_api_result_free(&result);cJSON_Delete(params);
}

static void maintenance_action_cases(void)
{
    lifecycle_seed();
    s_ctx->stats_mutex=xSemaphoreCreateMutex();
    maintenance_locked=true;
    for(unsigned i=0;i<2;++i){
        ts_auto_action_gpio_t pin={.pin=i?48:8};
        cJSON *params=cJSON_CreateObject();cJSON_AddNumberToObject(params,"pin",pin.pin);
        ts_api_result_t api={0};ts_action_result_t action={0};
        assert(api_automation_test_gpio(params,&api)==ESP_ERR_NOT_ALLOWED && api.code==TS_API_ERR_NO_PERMISSION);
        assert(ts_action_exec_gpio(&pin,&action)==ESP_ERR_NOT_ALLOWED && action.status==TS_ACTION_STATUS_FAILED);
        assert(!pin_configs && !pin_writes);
        ts_api_result_free(&api);cJSON_Delete(params);
    }
    const int invalid[]={-1,22,23,24,25,GPIO_NUM_MAX,63,64,255};
    for (unsigned n=0;n<sizeof(invalid)/sizeof(invalid[0]);++n) {
        assert(ts_gpio_drive_output(invalid[n],1,true)==ESP_ERR_INVALID_ARG);
        assert(ts_gpio_drive_output(invalid[n],0,false)==ESP_ERR_INVALID_ARG);
    }
    ts_auto_action_gpio_t legacy={.pin=255,.pulse_ms=10};
    ts_action_result_t rejected={0};
    assert(ts_action_exec_gpio(&legacy,&rejected)==ESP_ERR_INVALID_ARG);
    assert(rejected.status==TS_ACTION_STATUS_FAILED && !pin_configs && !pin_writes);
    assert(ts_gpio_drive_output(8,0,false)==ESP_ERR_NOT_ALLOWED);
    assert(ts_gpio_drive_output(48,1,true)==ESP_ERR_NOT_ALLOWED);
    assert(!pin_configs && !pin_writes);
    ts_action_result_t result={0};
    ts_auto_action_gpio_t pin={.pin=10};
    assert(ts_action_exec_gpio(&pin,&result)==ESP_OK && pin_writes==1);
    maintenance_locked=false;
    pin.pin=8;pin.pulse_ms=5;
    assert(ts_action_exec_gpio(&pin,&result)==ESP_ERR_NOT_ALLOWED && pin_writes==1);
    assert(ts_gpio_drive_output(48,1,true)==ESP_ERR_NOT_ALLOWED && pin_writes==1);
    pin.pin=10;delay_hook=lock_during_pulse;
    assert(ts_action_exec_gpio(&pin,&result)==ESP_OK && pin_writes==3);
    assert(maintenance_locked);
    maintenance_locked=false;
    vSemaphoreDelete(s_ctx->stats_mutex);s_ctx->stats_mutex=NULL;
    puts("PASS mux protection: test API, action, pulse lock transition, other GPIO and unlock");

    const char *saved="{\"id\":\"action\",\"name\":\"Saved\",\"type\":\"cli\",\"cli\":{\"command\":\"ssh --host host --user user --keyid fixture --test\"}}";
    const char *updated="{\"id\":\"action\",\"name\":\"Edited\",\"type\":\"cli\",\"cli\":{\"command\":\"ssh --host host --user user --keyid fixture --test\"}}";
    const char *local="{\"id\":\"local\",\"name\":\"Local\",\"type\":\"cli\",\"cli\":{\"command\":\"led status\"}}";
    const char *remote="{\"id\":\"local\",\"name\":\"Remote\",\"type\":\"cli\",\"cli\":{\"command\":\"  ssh --host host --user user --keyid fixture --test\"}}";
    const char *rule="{\"id\":\"auto\",\"name\":\"Saved rule\",\"enabled\":true,\"allow_manual_trigger\":true,"
        "\"conditions\":[{\"variable\":\"mode_value\",\"value\":1}],\"actions\":[{\"template_id\":\"action\"}]}";
    const char *inline_rule="{\"id\":\"inline\",\"name\":\"Inline\",\"enabled\":true,"
        "\"conditions\":[{\"variable\":\"mode_value\",\"value\":1}],\"actions\":[{\"type\":\"cli\",\"command\":\"ssh --host host --user user --keyid fixture --exec \\\"read status\\\"\"}]}";
    assert(write_object(TS_AUTO_CONFIG_ACTION,saved,NULL,NULL)==ESP_OK);
    assert(write_object(TS_AUTO_CONFIG_RULE,rule,NULL,NULL)==ESP_OK);
    maintenance_locked=true;
    ts_auto_config_error_t error={0};
    assert(write_object(TS_AUTO_CONFIG_ACTION,remote,NULL,&error)==ESP_ERR_NOT_ALLOWED && !strcmp(error.reason,"no_permission"));
    assert_locked_edit(api_automation_actions_add,remote);
    assert_locked_edit(api_automation_rules_add,inline_rule);
    assert_locked_edit(api_automation_rules_update,
        "{\"id\":\"manual\",\"name\":\"Manual\",\"manual_trigger\":true,\"allow_manual_trigger\":true,"
        "\"actions\":[{\"type\":\"cli\",\"command\":\"ssh --host host --user user --keyid fixture --test\"}]}");
    assert_locked_edit(api_automation_actions_add,local);
    assert_locked_edit(api_automation_variables_set,"{\"name\":\"manual\",\"value\":5}");
    assert_locked_edit(api_automation_sources_add,"{\"id\":\"demo\",\"type\":\"rest\"}");
    ts_auto_config_status_t prior=status();
    assert(ts_auto_config_enable(false,prior.active_version,&error)==ESP_ERR_NOT_ALLOWED);
    assert(ts_auto_config_delete(TS_AUTO_CONFIG_ACTION,"action",TS_AUTO_DELETE_FORCE,NULL,true,prior.active_version,NULL,&error)==ESP_ERR_NOT_ALLOWED);
    assert(ts_auto_config_backup(prior.active_version,&error)==ESP_ERR_NOT_ALLOWED);
    assert(ts_auto_config_reload(&error)==ESP_ERR_NOT_ALLOWED);
    assert(ts_auto_config_import(mode_seed(),prior.active_version,&error)==ESP_ERR_NOT_ALLOWED);
    assert(ts_auto_config_apply(TS_AUTO_RESTORE_INTERNAL,prior.active_version,NULL,&error)==ESP_ERR_NOT_ALLOWED);
    assert(!status().paused && !strcmp(prior.active_version,status().active_version));
    assert_locked_edit(api_automation_actions_update,remote);
    assert_locked_edit(api_automation_actions_update,updated);
    assert_locked_edit(api_automation_actions_update,
        "{\"id\":\"action\",\"name\":\"Replaced\",\"type\":\"cli\",\"cli\":{\"command\":\"led status\"}}");

    exercise_actions=true;
    bool fired=false;
    unsigned runs=scheduled_calls;
    assert(ts_rule_evaluate("auto",&fired)==ESP_OK && fired && scheduled_calls==runs+1);
    assert(ts_rule_trigger("auto")==ESP_OK && scheduled_calls==runs+2);
    maintenance_locked=false;
    assert(ts_rule_trigger("auto")==ESP_OK && scheduled_calls==runs+3);
    assert(write_object(TS_AUTO_CONFIG_ACTION,updated,NULL,NULL)==ESP_OK);
    assert(write_object(TS_AUTO_CONFIG_RULE,inline_rule,NULL,NULL)==ESP_OK);
    maintenance_locked=true;
    assert(ts_rule_evaluate("inline",&fired)==ESP_OK && fired && scheduled_calls==runs+4);
    maintenance_locked=false;exercise_actions=false;
    lifecycle_seed();
    puts("PASS saved CLI: automatic and allowed manual SSH, inline and template, locked create/edit and unlock");
}
static ts_auto_action_t frozen_rule(void)
{
    ts_auto_action_t action={0};ts_auto_rule_t rule;
    ts_ssh_binding_lock();assert(ts_rule_acquire("auto",&rule)==ESP_OK);
    assert(ts_action_snapshot(&rule.actions[0],&action)==ESP_OK);
    ts_action_snapshot_owner(&action,rule.id,rule.instance);ts_rule_release(&rule);ts_ssh_binding_unlock();
    return action;
}
static void cancelled_entry(ts_auto_action_t *action)
{
    ts_action_queue_entry_t entry={.action=*action};ts_action_result_t result={0};unsigned before=execution_io;
    assert(execute_entry(&entry,&result)==ESP_ERR_INVALID_STATE&&result.status==TS_ACTION_STATUS_CANCELLED&&execution_io==before);
    ts_action_snapshot_release(action);
}
static void delete_waiting_rule(void){assert(ts_rule_unregister("auto")==ESP_OK);}
static void replace_reply(void)
{
    assert(ts_auto_config_delete(TS_AUTO_CONFIG_VARIABLE,"reply.status",TS_AUTO_DELETE_NORMAL,NULL,false,NULL,NULL,NULL)==ESP_OK);
    assert(write_object(TS_AUTO_CONFIG_VARIABLE,"{\"name\":\"reply.status\",\"source_id\":\"user\",\"value_type\":4,\"value\":\"new\"}",NULL,NULL)==ESP_OK);
}
static void action_lifecycle_cases(void)
{
    lifecycle_seed();ts_auto_action_t action=frozen_rule();uint64_t epoch=action.runtime_epoch;
    assert(write_object(TS_AUTO_CONFIG_VARIABLE,"{\"name\":\"unrelated\",\"source_id\":\"user\",\"value_type\":2,\"value\":5}",NULL,NULL)==ESP_OK);
    assert(ts_action_snapshot_current(&action)&&epoch==ts_auto_config_execution_epoch());
    ts_action_queue_entry_t entry={.action=action};ts_action_result_t result={0};
    ts_action_snapshot_retain(&entry.action);ts_action_snapshot_release(&action); /* Queue owns a separate lease. */
    unsigned before=execution_io;assert(execute_entry(&entry,&result)==ESP_OK&&execution_io==before+1);ts_action_snapshot_release(&entry.action);
    action=frozen_rule();assert(ts_rule_unregister("auto")==ESP_OK);lifecycle_seed();cancelled_entry(&action);
    action=frozen_rule();ts_action_template_t template;assert(ts_action_template_get("action",&template)==ESP_OK);
    strcpy(template.name,"New template");assert(ts_action_template_update("action",&template)==ESP_OK);cancelled_entry(&action);
    lifecycle_seed();action=frozen_rule();ts_ssh_command_config_t command;assert(ts_ssh_commands_config_get("cmd",&command)==ESP_OK);
    strcpy(command.command,"changed");assert(ts_ssh_commands_config_add(&command,NULL,0)==ESP_OK);cancelled_entry(&action);
    lifecycle_seed();assert(ts_ssh_commands_config_get("cmd",&command)==ESP_OK);strcpy(command.var_name,"job");
    assert(ts_ssh_commands_config_add(&command,NULL,0)==ESP_OK&&ts_variable_set_string("job.status","ready")==ESP_OK);
    assert(write_object(TS_AUTO_CONFIG_VARIABLE,"{\"name\":\"other\",\"value_type\":2,\"value\":1}",NULL,NULL)==ESP_OK);
    ts_auto_value_t reply;assert(ts_variable_get("job.status",&reply)==ESP_OK&&!strcmp(reply.str_val,"ready"));
    action=frozen_rule();
    assert(write_object(TS_AUTO_CONFIG_HOST,"{\"id\":\"host\",\"host\":\"192.0.2.77\",\"username\":\"operator\"}",NULL,NULL)==ESP_OK);
    assert(ts_variable_get("job.status",&reply)==ESP_OK&&reply.type==TS_AUTO_VAL_STRING&&!reply.str_val[0]);cancelled_entry(&action);
    /* Even an identical replacement host is a new object, not the queued host. */
    ts_auto_document_t empty={.enabled=true};cJSON *json=ts_auto_document_encode(&empty);assert(json);
    assert(cJSON_AddItemToArray(cJSON_GetObjectItem(json,"hosts"),cJSON_Parse("{\"id\":\"host\",\"host\":\"192.0.2.1\",\"username\":\"operator\"}")));
    assert(ts_auto_config_install(TS_AUTO_CONFIG_SD,json,NULL)==ESP_OK);cJSON_Delete(json);
    ts_auto_action_t direct={.type=TS_AUTO_ACT_SSH_CMD};strcpy(direct.ssh.host_ref,"host");strcpy(direct.ssh.command,"true");
    ts_ssh_binding_lock();assert(ts_action_snapshot(&direct,&action)==ESP_OK);ts_ssh_binding_unlock();epoch=action.runtime_epoch;
    assert(ts_auto_config_delete(TS_AUTO_CONFIG_HOST,"host",TS_AUTO_DELETE_NORMAL,NULL,false,NULL,NULL,NULL)==ESP_OK);
    assert(write_object(TS_AUTO_CONFIG_HOST,"{\"id\":\"host\",\"host\":\"192.0.2.1\",\"username\":\"operator\"}",NULL,NULL)==ESP_OK);
    assert(epoch==ts_auto_config_execution_epoch());cancelled_entry(&action);
    /* A deletion during delay or repeat interval stops the next launch. */
    lifecycle_seed();action=frozen_rule();action.delay_ms=200;delay_hook=delete_waiting_rule;cancelled_entry(&action);
    lifecycle_seed();action=frozen_rule();action.repeat_mode=TS_AUTO_REPEAT_COUNT;action.repeat_count=3;action.repeat_interval_ms=10;
    delay_hook=delete_waiting_rule;before=execution_io;
    assert(execute_action_with_repeat(&action,NULL,NULL,NULL)==ESP_ERR_INVALID_STATE&&execution_io==before+1);ts_action_snapshot_release(&action);
    /* A completed CLI operation does not write its reply into a recreated variable. */
    lifecycle_seed();
    assert(write_object(TS_AUTO_CONFIG_VARIABLE,"{\"name\":\"reply.exit_code\",\"source_id\":\"user\",\"value_type\":2,\"value\":9}",NULL,NULL)==ESP_OK);
    assert(write_object(TS_AUTO_CONFIG_VARIABLE,"{\"name\":\"reply.status\",\"source_id\":\"user\",\"value_type\":4,\"value\":\"before\"}",NULL,NULL)==ESP_OK);
    assert(write_object(TS_AUTO_CONFIG_VARIABLE,"{\"name\":\"reply.output\",\"source_id\":\"user\",\"value_type\":4,\"value\":\"before\"}",NULL,NULL)==ESP_OK);
    direct=(ts_auto_action_t){.type=TS_AUTO_ACT_CLI};strcpy(direct.cli.var_name,"reply");strcpy(direct.cli.command,"mock operation");
    assert(ts_action_snapshot(&direct,&action)==ESP_OK);epoch=action.runtime_epoch;
    entry=(ts_action_queue_entry_t){.action=action};execution_hook=replace_reply;
    assert(execute_entry(&entry,&result)==ESP_OK&&result.status==TS_ACTION_STATUS_SUCCESS);execution_hook=NULL;
    assert(epoch==ts_auto_config_execution_epoch());ts_auto_value_t value;
    assert(ts_variable_get("reply.status",&value)==ESP_OK&&!strcmp(value.str_val,"new"));
    assert(ts_variable_get("reply.exit_code",&value)==ESP_OK&&value.int_val==9);ts_action_snapshot_release(&action);
    /* Changing sources resets source-owned values/identities while SDK values remain. */
    lifecycle_seed();action=frozen_rule();ts_auto_source_t source;assert(ts_source_get_copy("source",&source)==ESP_OK);
    uint64_t sdk=ts_variable_instance("system.temperature");assert(ts_variable_set_int("mode_value",42)==ESP_OK);
    ts_auto_variable_t observed={0};strcpy(observed.name,"source.observed");strcpy(observed.source_id,"source");observed.value.type=TS_AUTO_VAL_INT;observed.value.int_val=7;
    assert(ts_variable_register(&observed)==ESP_OK);json=mode_seed();assert(ts_auto_config_install(TS_AUTO_CONFIG_INTERNAL,json,NULL)==ESP_OK);cJSON_Delete(json);
    ts_auto_source_t next;assert(ts_source_get_copy("source",&next)==ESP_OK&&next.instance!=source.instance);
    assert(!ts_variable_exists("source.observed")&&ts_variable_instance("system.temperature")==sdk);
    assert(ts_variable_get("mode_value",&value)==ESP_OK&&value.int_val==1);cancelled_entry(&action);
    /* Pause-and-force does no new runtime allocation, but retires old ownership. */
    lifecycle_seed();action=frozen_rule();ts_auto_rule_t held;assert(ts_rule_acquire("auto",&held)==ESP_OK);
    fail_prepare=true;
    assert(ts_auto_config_delete(TS_AUTO_CONFIG_COMMAND,"cmd",TS_AUTO_DELETE_FORCE,NULL,true,NULL,NULL,NULL)==ESP_OK);
    assert(status().paused&&ts_rule_count()==0&&ts_source_count()==0&&!ts_variable_exists("mode_value"));
    assert(ts_variable_exists("system.temperature")&&!strcmp(held.id,"auto"));cancelled_entry(&action);ts_rule_release(&held);
    fail_prepare=false;lifecycle_seed();
    puts("PASS action lifecycle: current dependencies, queued/delayed/repeated cancellation, recreated IDs, late reply isolation, source reset and paused force cleanup");
}
