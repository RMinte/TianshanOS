/* Inspect the whole candidate in both directions. Deletions, replacements and
 * cascading changes have to pass the same policy as explicit edits. */
static const char *op_text(const cJSON *row, const char *key)
{
    const char *v = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(row,key));
    return v ? v : "";
}

static const cJSON *op_find(const cJSON *root, const char *group,const char *id)
{
    const cJSON *row;
    cJSON_ArrayForEach(row,cJSON_GetObjectItemCaseSensitive(root,group))
        if (!strcmp(op_text(row,"id"),id)) return row;
    return NULL;
}

static bool op_ssh_action(const cJSON *a)
{
    const char *type=op_text(a,"type");
    // CLI actions may also dispatch shell or key commands.
    return !strcmp(type,"ssh") || !strcmp(type,"ssh_cmd") || !strcmp(type,"ssh_cmd_ref") ||
           !strcmp(type,"cli") || cJSON_HasObjectItem(a,"ssh_ref") || cJSON_HasObjectItem(a,"ssh");
}

static bool op_protected(const cJSON *root, const char *group,const cJSON *row)
{
    if (!row) return false;
    if (!strcmp(group,"sources"))
        return *op_text(row,"ssh_host_id") || *op_text(row,"ssh_command") || *op_text(row,"var_prefix");
    if (!strcmp(group,"actions")) return op_ssh_action(row);
    if (!strcmp(group,"rules")) {
        const cJSON *a;
        cJSON_ArrayForEach(a,cJSON_GetObjectItemCaseSensitive(row,"actions")) {
            const char *ref = op_text(a,"template_id");
            if (op_ssh_action(a)) return true;
            if (*ref) {
                const cJSON *tpl=op_find(root,"actions",ref);
                if (!tpl || op_ssh_action(tpl)) return true;
            }
        }
    }
    return false;
}

static bool op_changes(const cJSON *from, const cJSON *to)
{
    const char *groups[]={"actions","rules","sources"};
    for (unsigned i=0;i<3;i++) {
        const cJSON *row;
        cJSON_ArrayForEach(row,cJSON_GetObjectItemCaseSensitive(from,groups[i])) {
            if (!op_protected(from,groups[i],row)) continue;
            const cJSON *next=op_find(to,groups[i],op_text(row,"id"));
            if (!next || !cJSON_Compare(row,next,true)) return true;
        }
    }
    return false;
}

static bool op_changes_ssh(const cJSON *from, const cJSON *to)
{
    if (!from || !to) return true;
    return !cJSON_Compare(cJSON_GetObjectItemCaseSensitive(from,"hosts"),cJSON_GetObjectItemCaseSensitive(to,"hosts"),true) ||
           !cJSON_Compare(cJSON_GetObjectItemCaseSensitive(from,"commands"),cJSON_GetObjectItemCaseSensitive(to,"commands"),true) ||
           op_changes(from,to) || op_changes(to,from);
}

bool ts_auto_manual_blocked(const char *group,const char *id)
{
    if (!ts_maintenance_locked()) return false;
    if (!id) return true;
    const ts_auto_config_view_t *view=ts_auto_config_acquire();
    const cJSON *doc=ts_auto_config_json(view);
    const cJSON *row=op_find(doc,group,id);
    bool blocked=!row || op_protected(doc,group,row);
    ts_auto_config_release(view);
    return blocked;
}
