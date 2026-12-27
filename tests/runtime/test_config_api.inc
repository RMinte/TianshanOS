/* Real registered object adapters and the shared API implementation, connected
 * to the production owner and real temporary configuration files. */
static void free_api(ts_api_result_t *result)
{ free(result->message);cJSON_Delete(result->data);*result=(ts_api_result_t){0}; }
static cJSON *api_params(const char *json)
{
    cJSON *params=cJSON_Parse(json);assert(params);
    assert(cJSON_AddStringToObject(params,"active_version",status().active_version));return params;
}
static void *versioned_trigger_thread(void *params)
{
    ts_api_result_t result={0};assert(api_automation_rules_trigger(params,&result)==ESP_OK&&result.code==TS_API_OK);
    free_api(&result);return NULL;
}
static void filter_api_roundtrip(void)
{
    cJSON *params=api_params("{\"id\":\"filter_precision\",\"name\":\"Filter\",\"type\":\"led\",\"async\":true,\"enabled\":false,\"led\":{\"device\":\"led_matrix\",\"ctrl_type\":\"filter\",\"filter\":\"wave\",\"filter_params\":{\"speed\":40,\"angle\":0,\"amplitude\":0,\"wavelength\":8}}}");
    ts_api_result_t result={0};
    assert(api_automation_actions_add(params,&result)==ESP_OK&&result.code==TS_API_OK);
    free_api(&result);cJSON_Delete(params);
    params=api_params("{\"id\":\"filter_precision\"}");
    assert(api_automation_actions_get(params,&result)==ESP_OK&&result.code==TS_API_OK);
    assert(cJSON_IsTrue(cJSON_GetObjectItem(result.data,"async"))&&cJSON_IsFalse(cJSON_GetObjectItem(result.data,"enabled")));
    const cJSON *filter=cJSON_GetObjectItem(cJSON_GetObjectItem(result.data,"led"),"filter_params");
    assert(cJSON_IsNumber(cJSON_GetObjectItem(filter,"angle"))&&cJSON_GetObjectItem(filter,"angle")->valuedouble==0);
    assert(cJSON_IsNumber(cJSON_GetObjectItem(filter,"amplitude"))&&cJSON_GetObjectItem(filter,"amplitude")->valuedouble==0);
    cJSON *roundtrip=cJSON_Duplicate(result.data,true),*bad=cJSON_Duplicate(result.data,true);assert(roundtrip&&bad);
    free_api(&result);cJSON_Delete(params);
    assert(cJSON_ReplaceItemInObject(cJSON_GetObjectItem(cJSON_GetObjectItem(bad,"led"),"filter_params"),"speed",cJSON_CreateNumber(0)));
    char before[33];strcpy(before,status().active_version);
    assert(api_automation_actions_update(bad,&result)==ESP_OK&&result.code==TS_API_ERR_INVALID_ARG&&!strcmp(before,status().active_version));
    free_api(&result);cJSON_Delete(bad);
    assert(api_automation_actions_update(roundtrip,&result)==ESP_OK&&result.code==TS_API_OK);
    free_api(&result);cJSON_Delete(roundtrip);
}
static void config_api_cases(void)
{
    lifecycle_seed();ts_api_result_t result={0};
    assert(write_object(TS_AUTO_CONFIG_COMMAND,"{\"id\":\"cmd\",\"host_id\":\"host\",\"name\":\"Background\",\"command\":\"true\",\"nohup\":true}",NULL,NULL)==ESP_OK);
    assert(api_automation_rules_list(NULL,&result)==ESP_OK&&result.code==TS_API_OK);
    const cJSON *listed_rule,*listed_rules=cJSON_GetObjectItem(result.data,"rules");bool linked=false;
    cJSON_ArrayForEach(listed_rule,listed_rules)if(!strcmp(cJSON_GetStringValue(cJSON_GetObjectItem(listed_rule,"id")),"auto"))
        linked=!strcmp(cJSON_GetStringValue(cJSON_GetArrayItem(cJSON_GetObjectItem(listed_rule,"ssh_commands"),0)),"cmd");
    assert(linked);free_api(&result);
    /* A long admitted action does not retain the configuration writer. */
    cJSON *trigger=api_params("{\"id\":\"manual\"}");pthread_t running;
    block_action=true;action_reached=action_released=false;
    assert(!pthread_create(&running,NULL,versioned_trigger_thread,trigger));
    pthread_mutex_lock(&execution_gate);while(!action_reached)pthread_cond_wait(&execution_changed,&execution_gate);pthread_mutex_unlock(&execution_gate);
    assert(write_object(TS_AUTO_CONFIG_VARIABLE,"{\"name\":\"edit_during_manual\",\"value_type\":2,\"value\":1}",NULL,NULL)==ESP_OK);
    pthread_mutex_lock(&execution_gate);action_released=true;pthread_cond_broadcast(&execution_changed);pthread_mutex_unlock(&execution_gate);
    assert(!pthread_join(running,NULL));block_action=false;cJSON_Delete(trigger);
    assert(api_automation_actions_list(NULL,&result)==ESP_OK&&result.code==TS_API_OK);
    assert(!strcmp(cJSON_GetObjectItem(result.data,"active_version")->valuestring,status().active_version));
    assert(cJSON_GetArraySize(cJSON_GetObjectItem(result.data,"templates"))==1);free_api(&result);
    /* Template tests have the same displayed-version boundary as manual rules. */
    unsigned before_templates=template_executions;
    cJSON *template_params=cJSON_Parse("{\"id\":\"action\"}");
    assert(api_automation_actions_execute(template_params,&result)==ESP_OK&&!strcmp(result.message,"configuration_version_required"));
    free_api(&result);
    assert(cJSON_AddStringToObject(template_params,"active_version","old-version"));
    assert(api_automation_actions_execute(template_params,&result)==ESP_OK&&!strcmp(result.message,"configuration_changed"));
    free_api(&result);
    assert(template_executions==before_templates);
    assert(cJSON_ReplaceItemInObjectCaseSensitive(template_params,"active_version",cJSON_CreateString(status().active_version)));
    assert(api_automation_actions_execute(template_params,&result)==ESP_OK&&result.code==TS_API_OK);
    assert(template_executions==before_templates+1);
    free_api(&result);
    template_execution_ret=ESP_ERR_TIMEOUT;template_outcome=(ts_action_result_t){.status=TS_ACTION_STATUS_TIMEOUT};
    strcpy(template_outcome.output,"executor deadline");
    assert(api_automation_actions_execute(template_params,&result)==ESP_OK&&!strcmp(result.message,"action_timeout"));
    assert(!strcmp(cJSON_GetObjectItem(result.data,"detail")->valuestring,"executor deadline"));free_api(&result);
    template_execution_ret=ESP_ERR_NOT_FOUND;template_outcome=(ts_action_result_t){.status=TS_ACTION_STATUS_FAILED,.reason="action_image_unavailable"};
    strcpy(template_outcome.output,"/sdcard/images/missing.png");
    assert(api_automation_actions_execute(template_params,&result)==ESP_OK&&!strcmp(result.message,"action_image_unavailable"));
    assert(!strcmp(cJSON_GetObjectItem(result.data,"detail")->valuestring,"/sdcard/images/missing.png"));free_api(&result);
    template_execution_ret=ESP_OK;template_outcome=(ts_action_result_t){.status=TS_ACTION_STATUS_SUCCESS};
    cJSON_Delete(template_params);
    filter_api_roundtrip();
    cJSON *params=api_params("{\"id\":\"cmd\",\"host_id\":\"host\",\"name\":\"Edited\",\"command\":\"run\",\"serviceMode\":true,\"nohup\":true,\"readyPattern\":\"ready\",\"readyTimeout\":65,\"readyInterval\":1500,\"timeout\":80,\"varName\":\"reply\"}");
    char stale[33];strcpy(stale,status().active_version);
    assert(api_ssh_commands_update(params,&result)==ESP_OK&&result.code==TS_API_OK&&cJSON_IsTrue(cJSON_GetObjectItem(result.data,"saved")));
    free_api(&result);
    assert(api_ssh_commands_add(params,&result)==ESP_OK&&result.code!=TS_API_OK&&!strcmp(result.message,"configuration_changed"));
    assert(cJSON_IsFalse(cJSON_GetObjectItem(result.data,"saved")));free_api(&result);cJSON_Delete(params);
    params=api_params("{\"id\":\"cmd\"}");
    assert(api_ssh_commands_get(params,&result)==ESP_OK&&result.code==TS_API_OK);
    assert(cJSON_IsTrue(cJSON_GetObjectItem(result.data,"serviceMode"))&&cJSON_GetObjectItem(result.data,"readyInterval")->valueint==1500);
    assert(!strcmp(cJSON_GetObjectItem(result.data,"varName")->valuestring,"reply"));free_api(&result);cJSON_Delete(params);

    /* The old service rule has neither UI flag in storage. Both are resolved by the document reader. */
    maintenance_locked=true;
    assert(api_automation_rules_list(NULL,&result)==ESP_OK&&result.code==TS_API_OK);
    listed_rules=cJSON_GetObjectItem(result.data,"rules");linked=false;
    cJSON_ArrayForEach(listed_rule,listed_rules)if(!strcmp(cJSON_GetStringValue(cJSON_GetObjectItem(listed_rule,"id")),"auto"))
        linked=cJSON_IsTrue(cJSON_GetObjectItem(listed_rule,"allow_manual_trigger"))&&
               cJSON_IsTrue(cJSON_GetObjectItem(listed_rule,"show_on_dashboard"));
    assert(linked);free_api(&result);
    ts_ssh_run_record_t model={.rule="auto",.command_id="cmd",.instance="abcd:123:456"};
    const ts_auto_config_view_t *models=ts_auto_config_acquire();
    const ts_auto_document_t *doc=ts_auto_config_definitions(models);
    model.host=doc->hosts[0];strcpy(model.config_version,status().active_version);
    assert(ts_auto_config_matches_revision(model.config_version,doc->revision));
    assert(!ts_auto_config_matches_revision(model.config_version,doc->revision+1));
    strcpy(model.command_object_id,doc->commands[0].object_id);
    ts_auto_config_release(models);
    assert(ts_rule_service_owner(&model));
    mode_reboot();
    assert(ts_auto_config_open(TS_AUTO_CONFIG_SD,NULL)==ESP_OK);
    assert(strcmp(status().active_version,model.config_version) && ts_rule_service_owner(&model));
    ts_ssh_command_config_t saved;
    assert(ts_ssh_commands_config_get("cmd",&saved)==ESP_OK);
    assert(saved.timeout_sec==80 && saved.ready_timeout_sec==65 && saved.ready_check_interval_ms==1500);
    strcpy(model.rule,"manual");assert(!ts_rule_service_owner(&model));
    strcpy(model.rule,"auto");model.command_object_id[0]=0;assert(!ts_rule_service_owner(&model));
    params=api_params("{\"id\":\"auto\"}");
    assert(api_automation_rules_trigger(params,&result)==ESP_OK&&result.code==TS_API_OK);
    free_api(&result);cJSON_Delete(params);maintenance_locked=false;

    /* Manual starts stay bound to the version displayed by the client. */
    params=api_params("{\"id\":\"missing_rule_for_version_check\"}");
    assert(api_automation_rules_trigger(params,&result)==ESP_OK&&result.code==TS_API_ERR_NOT_FOUND);free_api(&result);
    cJSON_DeleteItemFromObjectCaseSensitive(params,"active_version");
    assert(api_automation_rules_trigger(params,&result)==ESP_OK&&!strcmp(result.message,"configuration_version_required"));free_api(&result);
    cJSON_AddStringToObject(params,"active_version",stale);
    cJSON_ReplaceItemInObjectCaseSensitive(params,"id",cJSON_CreateString("manual"));
    assert(api_automation_rules_trigger(params,&result)==ESP_OK&&!strcmp(result.message,"configuration_changed"));free_api(&result);cJSON_Delete(params);

    /* Editing does not pre-register unrelated variables or save a legacy file. */
    params=api_params("{\"id\":\"new_source\",\"type\":\"automation_source\",\"source\":{\"id\":\"new_source\",\"type\":3,\"rest_url\":\"http://example.invalid/api\",\"rest_auth\":\"a\\tb\"}}");
    assert(api_automation_sources_add(params,&result)==ESP_OK&&result.code==TS_API_ERR_INVALID_ARG);free_api(&result);cJSON_Delete(params);
    params=api_params("{\"id\":\"new_source\",\"label\":\"Temperature\",\"type\":\"rest\",\"url\":\"http://example.invalid/api\",\"json_path\":\"temp\",\"Auth_Header\":\"a\\tb\"}");
    assert(api_automation_sources_add(params,&result)==ESP_OK&&result.code==TS_API_ERR_INVALID_ARG);free_api(&result);
    cJSON_SetValuestring(cJSON_GetObjectItem(params,"auth_header"),"  Bearer sample  ");
    assert(api_automation_sources_add(params,&result)==ESP_OK&&result.code==TS_API_OK);free_api(&result);cJSON_Delete(params);
    const char *bad_auth[] = {
        "{\"id\":\"new_source\",\"REST_AUTH\":\"a\\u007fb\"}",
        "{\"id\":\"new_source\",\"REST_AUTH\":42}",
        "{\"id\":\"new_source\",\"TYPE\":4,\"rest_auth\":\"a\\tb\"}",
        "{\"id\":\"new_source\",\"auth_header\":\"one\",\"Rest_Auth\":\"two\"}"
    };
    for (unsigned i = 0; i < sizeof(bad_auth) / sizeof(*bad_auth); ++i) {
        params = api_params(bad_auth[i]);
        assert(api_automation_sources_update(params, &result) == ESP_OK);
        assert(result.code == TS_API_ERR_INVALID_ARG && cJSON_IsFalse(cJSON_GetObjectItem(result.data, "saved")));
        assert(!strcmp(cJSON_GetObjectItem(params, "active_version")->valuestring, status().active_version));
        free_api(&result);
        cJSON_Delete(params);
    }
    ts_auto_source_t source;assert(ts_source_get_copy("new_source",&source)==ESP_OK&&source.enabled&&source.auto_discover);
    assert(!strcmp(source.rest.auth_header,"Bearer sample"));
    assert(source.poll_interval_ms==1000&&!strcmp(source.rest.url,"http://example.invalid/api")&&!strcmp(source.rest.method,"GET"));
    assert(source.mapping_count==1&&!strcmp(source.mappings[0].var_name,"new_source.temp"));
    params=api_params("{\"id\":\"new_source\",\"json_path\":\"voltage\",\"var_name\":\"new_source.voltage\"}");
    assert(api_automation_sources_add_mapping(params,&result)==ESP_OK&&result.code==TS_API_OK);free_api(&result);cJSON_Delete(params);
    assert(ts_source_get_copy("new_source",&source)==ESP_OK&&source.mapping_count==2);
    params=api_params("{\"id\":\"new_source\",\"index\":1}");
    assert(api_automation_sources_remove_mapping(params,&result)==ESP_OK&&result.code==TS_API_OK);free_api(&result);cJSON_Delete(params);
    assert(ts_source_get_copy("new_source",&source)==ESP_OK&&source.mapping_count==1);
    /* A real transport update must be visible through the saved-view API. */
    xSemaphoreTake(ts_source_runtime.mutex,portMAX_DELAY);
    for(int i=0;i<ts_source_runtime.count;++i)if(!strcmp(ts_source_runtime.sources[i].id,"new_source")){
        ts_source_runtime.sources[i].connected=true;ts_source_runtime.sources[i].last_update_ms=321;
    }
    xSemaphoreGive(ts_source_runtime.mutex);
    assert(api_automation_sources_list(NULL,&result)==ESP_OK&&result.code==TS_API_OK);
    const cJSON *shown=NULL,*entry;
    cJSON_ArrayForEach(entry,cJSON_GetObjectItemCaseSensitive(result.data,"sources"))
        if(!strcmp(cJSON_GetObjectItemCaseSensitive(entry,"id")->valuestring,"new_source")){shown=entry;break;}
    assert(shown&&cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(shown,"connected")));
    assert(cJSON_GetObjectItemCaseSensitive(shown,"last_update_ms")->valueint==321);free_api(&result);

    params=api_params("{\"name\":\"user_limit\",\"value\":7}");
    assert(api_automation_variables_set(params,&result)==ESP_OK&&result.code==TS_API_OK);free_api(&result);cJSON_Delete(params);
    const ts_auto_config_view_t *view=ts_auto_config_acquire();
    const cJSON *variables=cJSON_GetObjectItemCaseSensitive(ts_auto_config_json(view),"variables"),*row;bool found=false;
    cJSON_ArrayForEach(row,variables){
        if(strcmp(cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(row,"name")),"user_limit"))continue;
        found=true;assert(cJSON_GetObjectItemCaseSensitive(row,"value")->valueint==7);
    }
    assert(found);ts_auto_config_release(view);
    params=api_params("{\"name\":\"user_limit\",\"value\":99,\"create_only\":true}");
    strcpy(stale,status().active_version);assert(api_automation_variables_set(params,&result)==ESP_OK&&result.code==TS_API_OK);
    assert(cJSON_IsFalse(cJSON_GetObjectItem(result.data,"created"))&&cJSON_IsFalse(cJSON_GetObjectItem(result.data,"saved"))&&!strcmp(stale,status().active_version));
    free_api(&result);cJSON_Delete(params);

    params=api_params("{\"id\":\"action\",\"preview\":true}");strcpy(stale,status().active_version);
    assert(api_automation_actions_delete(params,&result)==ESP_OK&&result.code==TS_API_OK);
    const cJSON *impact=cJSON_GetObjectItem(result.data,"impact");assert(cJSON_GetArraySize(cJSON_GetObjectItem(impact,"rules"))==1);
    assert(!strcmp(stale,status().active_version)&&cJSON_IsFalse(cJSON_GetObjectItem(result.data,"saved")));
    free_api(&result);cJSON_Delete(params);
    params=api_params("{\"id\":\"action\"}");
    assert(api_automation_actions_delete(params,&result)==ESP_OK&&result.code!=TS_API_OK&&!strcmp(result.message,"references_exist"));free_api(&result);cJSON_Delete(params);
    /* Replace referenced actions in one commit, then hard-delete a rule. */
    params=api_params("{\"id\":\"replacement\",\"name\":\"Replacement\",\"type\":\"log\",\"log\":{\"message\":\"replacement\"}}");
    assert(api_automation_actions_add(params,&result)==ESP_OK&&result.code==TS_API_OK);free_api(&result);cJSON_Delete(params);
    params=api_params("{\"id\":\"action\",\"replacement_id\":\"replacement\"}");
    assert(api_automation_actions_delete(params,&result)==ESP_OK&&result.code==TS_API_OK);free_api(&result);cJSON_Delete(params);
    ts_auto_rule_t rule;assert(ts_rule_acquire("auto",&rule)==ESP_OK&&!strcmp(rule.actions[0].template_id,"replacement"));ts_rule_release(&rule);
    params=api_params("{\"id\":\"manual\"}");assert(api_automation_rules_delete(params,&result)==ESP_OK&&result.code==TS_API_OK);free_api(&result);cJSON_Delete(params);
    assert(ts_rule_acquire("manual",&rule)==ESP_ERR_NOT_FOUND);

    /* Forced deletion bypasses remote service admission and keeps disabled drafts. */
    lifecycle_seed();refuse_service=true;params=api_params("{\"id\":\"cmd\",\"force\":true}");
    assert(api_ssh_commands_remove(params,&result)==ESP_OK&&result.code==TS_API_OK&&cJSON_IsTrue(cJSON_GetObjectItem(result.data,"saved")));
    free_api(&result);cJSON_Delete(params);refuse_service=false;
    assert(ts_rule_acquire("auto",&rule)==ESP_OK&&!rule.enabled&&!rule.action_count);ts_rule_release(&rule);
    /* A malformed runtime collection remains visible for explicit force repair. */
    lifecycle_seed();view=ts_auto_config_acquire();cJSON *actions=cJSON_GetObjectItemCaseSensitive((cJSON*)ts_auto_config_json(view),"actions");
    cJSON_AddItemToArray(actions,cJSON_CreateString("unreadable reference"));ts_auto_config_release(view);
    params=api_params("{\"id\":\"cmd\",\"force\":true}");
    assert(api_ssh_commands_remove(params,&result)==ESP_OK&&result.code!=TS_API_OK&&!strcmp(result.message,"pause_required"));
    free_api(&result);cJSON_Delete(params);
    params=api_params("{\"id\":\"cmd\",\"force\":true,\"pause_automation\":true}");fail_prepare=true;
    assert(api_ssh_commands_remove(params,&result)==ESP_OK&&result.code==TS_API_OK&&cJSON_IsTrue(cJSON_GetObjectItem(result.data,"paused")));
    fail_prepare=false;free_api(&result);cJSON_Delete(params);
    assert(api_automation_actions_list(NULL,&result)==ESP_OK&&result.code==TS_API_OK&&cJSON_GetArraySize(cJSON_GetObjectItem(result.data,"templates"))>=1);
    free_api(&result);
    lifecycle_seed();
    puts("PASS configuration APIs: saved-view lists, aliases/defaults, versioned writes, persisted initial values, source mappings, preview/replace/hard delete, independent force and paused malformed collection");
}
static void lifecycle_crud_api_cases(void)
{
    lifecycle_seed();ts_api_result_t result={0};
    cJSON *params=api_params("{\"id\":\"cmd\",\"host_id\":\"host\",\"name\":\"Accidental duplicate\",\"command\":\"wrong\"}");
    assert(api_ssh_commands_add(params,&result)==ESP_OK&&result.code!=TS_API_OK&&!strcmp(result.message,"object_exists"));
    free_api(&result);cJSON_Delete(params);
    assert(write_object(TS_AUTO_CONFIG_SOURCE,"{\"id\":\"source\",\"type\":3,\"rest_url\":\"http://example.invalid/old\",\"rest_auth\":\"legacy\\tvalue\",\"auto_discover\":false,\"mappings\":[{\"path\":\"temperature\",\"var\":\"reading\"}]}",NULL,NULL)==ESP_OK);
    params=api_params("{\"id\":\"source\",\"type\":\"rest\",\"url\":\"http://example.invalid/new\"}");
    assert(api_automation_sources_add(params,&result)==ESP_OK&&result.code!=TS_API_OK&&!strcmp(result.message,"object_exists"));free_api(&result);cJSON_Delete(params);
    params=api_params("{\"id\":\"source\",\"rest_url\":\"http://example.invalid/new\",\"poll_interval_ms\":7000}");
    assert(api_automation_sources_update(params,&result)==ESP_OK&&result.code==TS_API_OK);free_api(&result);cJSON_Delete(params);
    ts_auto_source_t source;assert(ts_source_get_copy("source",&source)==ESP_OK);
    assert(!strcmp(source.rest.url,"http://example.invalid/new")&&source.poll_interval_ms==7000&&!source.auto_discover);
    assert(source.mapping_count==1&&!strcmp(source.mappings[0].var_name,"reading"));
    assert(!strcmp(source.rest.auth_header,"legacy\tvalue"));
    params=api_params("{\"id\":\"source\",\"type\":\"rest\",\"url\":\"http://example.invalid/alias\",\"method\":\"POST\",\"REST_AUTH\":\"  fixed  \"}");
    assert(api_automation_sources_update(params,&result)==ESP_OK&&result.code==TS_API_OK);free_api(&result);cJSON_Delete(params);
    assert(ts_source_get_copy("source",&source)==ESP_OK&&!strcmp(source.rest.url,"http://example.invalid/alias")&&!strcmp(source.rest.method,"POST"));
    assert(!strcmp(source.rest.auth_header,"fixed"));
    params=api_params("{\"id\":\"source\",\"label\":\"Changed label\"}");
    assert(api_automation_sources_update(params,&result)==ESP_OK&&result.code==TS_API_OK);free_api(&result);cJSON_Delete(params);
    assert(ts_source_get_copy("source",&source)==ESP_OK&&!strcmp(source.rest.method,"POST")&&source.mapping_count==1);
    params=api_params("{\"id\":\"source\",\"var_name\":\"reading\"}");
    assert(api_automation_sources_remove_mapping(params,&result)==ESP_OK&&result.code==TS_API_OK);free_api(&result);cJSON_Delete(params);
    assert(ts_source_get_copy("source",&source)==ESP_OK&&!source.mapping_count);
    params=api_params("{\"id\":\"host\",\"host\":\"192.0.2.123\"}");
    ts_ssh_host_config_t before,after;assert(ts_ssh_hosts_config_get("host",&before)==ESP_OK);
    assert(api_ssh_hosts_update(params,&result)==ESP_OK&&result.code==TS_API_OK);free_api(&result);cJSON_Delete(params);
    assert(ts_ssh_hosts_config_get("host",&after)==ESP_OK&&!strcmp(after.host,"192.0.2.123"));
    assert(!strcmp(before.username,after.username)&&!strcmp(before.keyid,after.keyid)&&before.port==after.port);
    params=api_params("{\"name\":\"saved_value\",\"value\":3}");
    assert(api_automation_variables_set(params,&result)==ESP_OK&&result.code==TS_API_OK);free_api(&result);cJSON_Delete(params);
    assert(write_object(TS_AUTO_CONFIG_RULE,"{\"id\":\"value_reader\",\"name\":\"Reader\",\"enabled\":true,\"conditions\":[{\"variable\":\"saved_value\",\"value\":3}],\"actions\":[{\"type\":\"log\",\"message\":\"read\"}]}",NULL,NULL)==ESP_OK);
    assert(write_object(TS_AUTO_CONFIG_SOURCE,"{\"id\":\"value_writer\",\"type\":3,\"enabled\":true,\"rest_url\":\"http://example.invalid\",\"mappings\":[{\"path\":\"value\",\"var\":\"saved_value\"}]}",NULL,NULL)==ESP_OK);
    params=api_params("{\"name\":\"saved_value\"}");
    assert(api_automation_variables_delete(params,&result)==ESP_OK&&result.code!=TS_API_OK&&!strcmp(result.message,"references_exist"));free_api(&result);cJSON_Delete(params);
    params=api_params("{\"name\":\"saved_value\",\"force\":true}");
    fail_install=true;assert(api_automation_variables_delete(params,&result)==ESP_OK&&result.code!=TS_API_OK);assert(ts_variable_exists("saved_value"));free_api(&result);fail_install=false;
    assert(api_automation_variables_delete(params,&result)==ESP_OK&&result.code==TS_API_OK);free_api(&result);cJSON_Delete(params);
    assert(!ts_variable_exists("saved_value"));
    assert(ts_auto_config_reload(NULL)==ESP_OK&&!ts_variable_exists("saved_value"));
    assert(ts_source_get_copy("value_writer",&source)==ESP_OK&&!source.enabled);
    ts_auto_rule_t reader;assert(ts_rule_acquire("value_reader",&reader)==ESP_OK&&!reader.enabled);ts_rule_release(&reader);
    params=api_params("{\"name\":\"system.temperature\",\"force\":true}");
    assert(api_automation_variables_delete(params,&result)==ESP_OK&&result.code!=TS_API_OK&&!strcmp(result.message,"not_found"));free_api(&result);cJSON_Delete(params);
    assert(ts_variable_exists("system.temperature"));
    lifecycle_seed();puts("PASS lifecycle APIs: explicit create/update, preserved source mappings and host credentials, variable force deletion, write failure and reload");
}

/* Reproduce the three review findings through the real API, owner, runtime
 * publication and temporary configuration files, not a hand-built response. */
static void reference_origin_api_cases(void)
{
    for(int scenario=0;scenario<4;++scenario) {
        lifecycle_seed();ts_auto_config_error_t error={0};
        bool replace=scenario==2,cycle=scenario==1||scenario==3,shared=scenario==3;
        if(cycle) {
            assert(write_object(TS_AUTO_CONFIG_SOURCE,"{\"id\":\"input\",\"type\":3,\"enabled\":true,\"rest_url\":\"http://example.invalid\",\"auto_discover\":false,\"mappings\":[{\"path\":\"status\",\"var\":\"model.status\"}]}",NULL,&error)==ESP_OK);
            if(shared)assert(write_object(TS_AUTO_CONFIG_SOURCE,"{\"id\":\"other_input\",\"type\":3,\"enabled\":true,\"rest_url\":\"http://example.invalid/other\",\"auto_discover\":false,\"mappings\":[{\"path\":\"status\",\"var\":\"model.status\"}]}",NULL,&error)==ESP_OK);
        } else {
            assert(write_object(TS_AUTO_CONFIG_VARIABLE,replace?"{\"name\":\"model.status\",\"value_type\":4,\"value\":\"ready\"}":"{\"name\":\"model.output\",\"value_type\":4,\"value\":\"text\"}",NULL,&error)==ESP_OK);
            if(replace)assert(write_object(TS_AUTO_CONFIG_VARIABLE,"{\"name\":\"x\",\"value_type\":4,\"value\":\"ready\"}",NULL,&error)==ESP_OK);
        }
        assert(write_object(TS_AUTO_CONFIG_SOURCE,"{\"id\":\"mirror\",\"type\":4,\"enabled\":true,\"var_prefix\":\"model.\"}",NULL,&error)==ESP_OK);
        if(cycle)assert(write_object(TS_AUTO_CONFIG_SOURCE,"{\"id\":\"model\",\"type\":4,\"enabled\":true,\"var_prefix\":\"mirror.\"}",NULL,&error)==ESP_OK);
        if(replace)assert(write_object(TS_AUTO_CONFIG_SOURCE,"{\"id\":\"single\",\"type\":4,\"enabled\":true,\"var_name\":\"model.status\"}",NULL,&error)==ESP_OK);
        const char *variable=scenario==0?"mirror.output":"mirror.status";
        char raw[512];snprintf(raw,sizeof(raw),"{\"id\":\"reader\",\"name\":\"Reader\",\"enabled\":true,\"conditions\":[{\"variable\":\"%s\",\"value\":\"ready\"}],\"actions\":[{\"type\":\"log\",\"message\":\"read\"}]}",variable);
        assert(write_object(TS_AUTO_CONFIG_RULE,raw,NULL,&error)==ESP_OK);
        if(replace)assert(write_object(TS_AUTO_CONFIG_RULE,"{\"id\":\"direct\",\"name\":\"Direct reader\",\"enabled\":true,\"conditions\":[{\"variable\":\"model.status\",\"value\":\"ready\"}],\"actions\":[{\"type\":\"log\",\"message\":\"${model.status}\"}]}",NULL,&error)==ESP_OK);
        ts_auto_source_t source;ts_auto_value_t value;
        if(cycle)assert(ts_variable_set_string("model.status","ready")==ESP_OK);
        assert(ts_source_get_copy("mirror",&source)==ESP_OK&&read_variable_source(&source,&value)==ESP_OK);
        ts_api_result_t result={0};cJSON *params=api_params(cycle?"{\"id\":\"input\",\"preview\":true}":replace?"{\"name\":\"model.status\",\"preview\":true}":"{\"name\":\"model.output\",\"preview\":true}");
        assert(ts_api_auto_delete(cycle?TS_AUTO_CONFIG_SOURCE:TS_AUTO_CONFIG_VARIABLE,params,&result)==ESP_OK&&result.code==TS_API_OK);
        cJSON *impact=cJSON_GetObjectItem(result.data,"impact");
        assert(cJSON_GetArraySize(cJSON_GetObjectItem(impact,"sources"))==(shared?0:cycle||replace?2:1));
        assert(cJSON_GetArraySize(cJSON_GetObjectItem(impact,"rules"))==(shared?0:replace?2:1));
        free_api(&result);cJSON_Delete(params);
        params=api_params(cycle?"{\"id\":\"input\",\"force\":true}":replace?"{\"name\":\"model.status\",\"replacement_id\":\"x\"}":"{\"name\":\"model.output\",\"force\":true}");
        assert(ts_api_auto_delete(cycle?TS_AUTO_CONFIG_SOURCE:TS_AUTO_CONFIG_VARIABLE,params,&result)==ESP_OK&&result.code==TS_API_OK);
        free_api(&result);cJSON_Delete(params);
        assert(ts_source_get_copy("mirror",&source)==ESP_OK&&source.enabled==shared&&!strcmp(source.variable.var_prefix,"model."));
        ts_auto_rule_t reader;assert(ts_rule_acquire("reader",&reader)==ESP_OK&&reader.enabled==shared);ts_rule_release(&reader);
        if(!shared){assert(ts_variable_get(variable,&value)==ESP_OK&&!value.str_val[0]);}
        if(replace) {
            assert(!ts_variable_exists("model.status")&&ts_variable_exists("x"));
            assert(ts_source_get_copy("single",&source)==ESP_OK&&source.enabled&&!strcmp(source.variable.var_name,"x"));
            assert(ts_rule_acquire("direct",&reader)==ESP_OK&&reader.enabled&&!strcmp(reader.conditions.conditions[0].variable,"x")&&!strcmp(reader.actions[0].log.message,"${x}"));ts_rule_release(&reader);
        }
        assert(ts_auto_config_reload(NULL)==ESP_OK);
        assert(ts_source_get_copy("mirror",&source)==ESP_OK&&source.enabled==shared);
        assert(ts_rule_acquire("reader",&reader)==ESP_OK&&reader.enabled==shared);ts_rule_release(&reader);
    }
    lifecycle_seed();
    puts("PASS review scenarios: short variable replacement, output reader closure, rooted cycles, independent surviving roots and persisted results");
}
