#include "ts_rule_engine.h"
#include "ts_rule_codec.h"
#include "ts_automation_config.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>

static const cJSON *find_rule(const cJSON *root, const char *id)
{
    const cJSON *rules = cJSON_GetObjectItemCaseSensitive(root, "rules"), *row;
    cJSON_ArrayForEach(row, rules) {
        const cJSON *name = cJSON_GetObjectItemCaseSensitive(row, "id");
        if (cJSON_IsString(name) && !strcmp(name->valuestring, id)) return row;
    }
    return NULL;
}

static uint32_t revision(const cJSON *row)
{
    const cJSON *value = cJSON_GetObjectItemCaseSensitive(row, "revision");
    return cJSON_IsNumber(value) && value->valuedouble > 0 && value->valuedouble <= UINT32_MAX &&
        trunc(value->valuedouble) == value->valuedouble ? value->valuedouble : 0;
}

esp_err_t ts_rule_definition_get(const char *id,ts_auto_rule_t *out)
{
    if(!id||!out)return ESP_ERR_INVALID_ARG;
    memset(out,0,sizeof(*out));
    const ts_auto_config_view_t *view=ts_auto_config_acquire();
    const cJSON *row=find_rule(ts_auto_config_json(view),id);
    esp_err_t ret=row?ts_rule_decode(row,out):ESP_ERR_NOT_FOUND;
    ts_auto_config_release(view);return ret;
}

bool ts_rule_edit_begin(void)
{
    ts_auto_config_status_t status;
    ts_auto_config_status(&status);
    return ts_auto_config_edit_begin(status.active_version, NULL) == ESP_OK;
}
void ts_rule_edit_end(void) { ts_auto_config_edit_end(); }

esp_err_t ts_rule_commit(const ts_auto_rule_t *input, const char *id, uint32_t expected,
                         ts_rule_commit_result_t *result)
{
    ts_rule_commit_result_t local = {0};
    if (!result) result = &local;
    *result = (ts_rule_commit_result_t){.error_code="invalid_argument"};
    if (!id || !ts_rule_id_valid(id) || (input && strcmp(input->id, id))) return ESP_ERR_INVALID_ARG;
    if (!ts_rule_edit_begin()) { result->error_code="configuration_unavailable";return ESP_ERR_INVALID_STATE; }
    const ts_auto_config_view_t *view = ts_auto_config_acquire();
    const cJSON *old = find_rule(ts_auto_config_json(view), id);
    uint32_t current = revision(old);
    ts_auto_config_release(view);
    ts_auto_config_error_t error = {0};
    esp_err_t ret;
    if (expected != current || (old && !current)) {
        error.reason = "revision_conflict";ret = ESP_ERR_INVALID_STATE;
    } else if (input) {
        cJSON *json = ts_rule_encode(input);
        ret = json ? ts_auto_config_set(TS_AUTO_CONFIG_RULE, json, NULL, &error) : ESP_ERR_NO_MEM;
        cJSON_Delete(json);
    } else ret = ts_auto_config_delete(TS_AUTO_CONFIG_RULE, id, TS_AUTO_DELETE_NORMAL, NULL, false, NULL, NULL, &error);
    result->applied = result->durable = ret == ESP_OK ? 1 : ret == ESP_ERR_NOT_FINISHED ? -1 : 0;
    result->revision = ret == ESP_OK && input ? current + 1 : current;
    result->error_code = ret == ESP_OK ? "ok" : error.reason ? error.reason : ret == ESP_ERR_NO_MEM ? "out_of_memory" : "configuration_write_failed";
    if (error.collection && !strcmp(error.collection,"rules"))
        snprintf(result->missing_template_id,sizeof(result->missing_template_id),"%s",error.dependency);
    ts_rule_edit_end();
    return ret;
}

esp_err_t ts_rule_register(const ts_auto_rule_t *rule)
{
    return rule ? ts_rule_commit(rule, rule->id, 0, NULL) : ESP_ERR_INVALID_ARG;
}
esp_err_t ts_rule_unregister(const char *id)
{
    return ts_auto_config_delete(TS_AUTO_CONFIG_RULE, id, TS_AUTO_DELETE_NORMAL, NULL, false, NULL, NULL, NULL);
}

static esp_err_t set_enabled(const char *id, bool enabled)
{
    if (!id || !ts_rule_edit_begin()) return ESP_ERR_INVALID_STATE;
    const ts_auto_config_view_t *view = ts_auto_config_acquire();
    const cJSON *row = find_rule(ts_auto_config_json(view), id);
    cJSON *copy = row ? cJSON_Duplicate(row, true) : NULL;
    bool exists = row != NULL;
    ts_auto_config_release(view);
    esp_err_t ret = !exists ? ESP_ERR_NOT_FOUND : !copy ? ESP_ERR_NO_MEM : ESP_OK;
    if (ret == ESP_OK) {
        cJSON *value = cJSON_CreateBool(enabled);
        bool ok = value && (cJSON_HasObjectItem(copy,"enabled") ? cJSON_ReplaceItemInObjectCaseSensitive(copy,"enabled",value) :
                                                                   cJSON_AddItemToObject(copy,"enabled",value));
        if (!ok) { cJSON_Delete(value);ret=ESP_ERR_NO_MEM; }
        else ret = ts_auto_config_set(TS_AUTO_CONFIG_RULE, copy, NULL, NULL);
    }
    cJSON_Delete(copy);ts_rule_edit_end();return ret;
}
esp_err_t ts_rule_enable(const char *id) { return set_enabled(id,true); }
esp_err_t ts_rule_disable(const char *id) { return set_enabled(id,false); }

void ts_auto_config_rule_status(const ts_auto_config_view_t *view,const ts_auto_config_status_t *status,const char *id,cJSON *out)
{
    const char *fields[]={"saved_exists","saved_revision","active_revision","runtime_active","restart_required","readonly",
                          "pending_change","saved_source","saved_generation","package_digest","active_version"};
    for(unsigned i=0;i<sizeof(fields)/sizeof(fields[0]);++i)cJSON_DeleteItemFromObjectCaseSensitive(out,fields[i]);
    const cJSON *root=ts_auto_config_json(view), *row=find_rule(root,id);
    const cJSON *package=cJSON_GetObjectItemCaseSensitive(row,"_package");
    cJSON_AddBoolToObject(out,"saved_exists",row!=NULL);
    cJSON_AddNumberToObject(out,"saved_revision",revision(row));
    cJSON_AddNumberToObject(out,"active_revision",revision(row));
    cJSON_AddBoolToObject(out,"runtime_active",row && !status->error.reason && ts_auto_config_definitions(view)!=NULL);
    cJSON_AddStringToObject(out,"saved_source",status->source==TS_AUTO_CONFIG_SD?"sd":"internal");
    const cJSON *generation=cJSON_GetObjectItemCaseSensitive(root,"revision");
    cJSON_AddNumberToObject(out,"saved_generation",cJSON_IsNumber(generation)?generation->valuedouble:0);
    const cJSON *digest=cJSON_GetObjectItemCaseSensitive(package,"package");
    if(cJSON_IsString(digest))cJSON_AddStringToObject(out,"package_digest",digest->valuestring);
    else cJSON_AddNullToObject(out,"package_digest");
    cJSON_AddStringToObject(out,"active_version",status->active_version);
}
