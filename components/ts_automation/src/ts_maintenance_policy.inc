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
    if (!strcmp(type,"cli")) {
        const char *cmd=op_text(cJSON_GetObjectItemCaseSensitive(a,"cli"),"command");
        if (!*cmd) cmd=op_text(a,"command");
        cmd+=strspn(cmd," \t");
        size_t n=strcspn(cmd," \t");
        // Dynamically selected commands cannot be classified before execution.
        if (!n || strcspn(cmd,"$\"'{}\\")<n || strpbrk(cmd,";|&\r\n")) return true;
        const char *restricted[]={"ssh","sftp","scp","key","hosts"};
        for (unsigned i=0;i<sizeof(restricted)/sizeof(*restricted);i++)
            if (n==strlen(restricted[i]) && !strncmp(cmd,restricted[i],n)) return true;
        return false;
    }
    return !strcmp(type,"ssh") || !strcmp(type,"ssh_cmd") || !strcmp(type,"ssh_cmd_ref") ||
           cJSON_HasObjectItem(a,"ssh_ref") || cJSON_HasObjectItem(a,"ssh");
}

static bool op_variable_source(const cJSON *row)
{
    const cJSON *kind=cJSON_GetObjectItemCaseSensitive(row,"type");
    return (cJSON_IsNumber(kind) && kind->valueint==TS_AUTO_SRC_VARIABLE) ||
           !strcmp(op_text(row,"type"),"variable") || *op_text(row,"ssh_host_id") ||
           *op_text(row,"ssh_command") || *op_text(row,"var_prefix");
}

static bool op_namespace(const char *name, size_t length, const char *prefix)
{
    size_t n=strlen(prefix);
    if (n && prefix[n-1]=='.') --n;
    return n && n<=length && !memcmp(name,prefix,n) && (length==n || name[n]=='.');
}

static bool op_ssh_variable(const cJSON *root, const char *name, size_t length)
{
    const cJSON *item;
    cJSON_ArrayForEach(item,cJSON_GetObjectItemCaseSensitive(root,"commands"))
        if (op_namespace(name,length,op_text(item,"var_name"))) return true;
    cJSON_ArrayForEach(item,cJSON_GetObjectItemCaseSensitive(root,"sources")) {
        if (!op_variable_source(item)) continue;
        if (op_namespace(name,length,op_text(item,"id")) ||
            op_namespace(name,length,op_text(item,"var_prefix")) ||
            op_namespace(name,length,op_text(item,"var_name"))) return true;
    }
    return false;
}

// Walk only structured configuration. Match complete variable namespaces in
// conditions, set-variable actions and string substitutions, never substrings.
static bool op_consumes_ssh(const cJSON *root,const cJSON *node)
{
    const cJSON *field;
    cJSON_ArrayForEach(field,node) {
        if (cJSON_IsObject(field) || cJSON_IsArray(field)) {
            if (op_consumes_ssh(root,field)) return true;
        } else if (cJSON_IsString(field)) {
            const char *text=field->valuestring;
            if (field->string && !strcmp(field->string,"variable") &&
                op_ssh_variable(root,text,strlen(text))) return true;
            for (const char *v=text;(v=strstr(v,"${"));) {
                const char *end=strchr(v+2,'}');
                if (!end) break;
                if (op_ssh_variable(root,v+2,(size_t)(end-v-2))) return true;
                v=end+1;
            }
        }
    }
    return false;
}

static bool op_protected(const cJSON *root, const char *group,const cJSON *row)
{
    if (!row) return false;
    if (!strcmp(group,"sources")) return op_variable_source(row);
    if (op_consumes_ssh(root,row)) return true;
    if (!strcmp(group,"actions")) return op_ssh_action(row);
    if (!strcmp(group,"rules")) {
        const cJSON *a;
        cJSON_ArrayForEach(a,cJSON_GetObjectItemCaseSensitive(row,"actions")) {
            const char *ref = op_text(a,"template_id");
            if (op_ssh_action(a)) return true;
            if (*ref) {
                const cJSON *tpl=op_find(root,"actions",ref);
                if (!tpl || op_ssh_action(tpl) || op_consumes_ssh(root,tpl)) return true;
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
