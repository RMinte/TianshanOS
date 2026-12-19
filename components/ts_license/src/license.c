#include "internal.h"
#include <stdatomic.h>
#include <ctype.h>

static license_t *current;
static char binding[25];
#define VAULT_AGX "vault.agx.1"
#define VAULT_LPMU "vault.lpmu.1"
static atomic_bool tti, vault_agx, vault_lpmu;

static bool number(const cJSON *value, uint32_t *out)
{
    double n = cJSON_GetNumberValue(value);
    if (!(n >= 0 && n <= UINT32_MAX) || n != (uint32_t)n) return false;
    *out = (uint32_t)n;
    return true;
}

static bool valid_text(const char *s, size_t max)
{
    if (!s || !*s) return false;
    const unsigned char *p = (const unsigned char *)s;
    while (*p) {
        unsigned c = *p++;
        if (!max-- || c < 32 || c == 127) return false;
        if (c < 128) continue;
        if (c < 0xc2 || c > 0xf4 || (c == 0xe0 && *p < 0xa0) ||
            (c == 0xed && *p >= 0xa0) || (c == 0xf0 && *p < 0x90) ||
            (c == 0xf4 && *p >= 0x90)) return false;
        int n = c < 0xe0 ? 1 : c < 0xf0 ? 2 : 3;
        while (n--) if ((*p++ & 0xc0) != 0x80) return false;
    }
    return true;
}

static bool date_ok(const char *s, bool utc)
{
    const char *pattern = utc ? "####-##-##T##:##:##Z" : "####-##-##";
    if (!s || strlen(s) != strlen(pattern)) return false;
    for (int i = 0; pattern[i]; ++i)
        if (pattern[i] == '#' ? !isdigit((unsigned char)s[i]) : pattern[i] != s[i]) return false;
    int year = atoi(s), month = atoi(s+5), day = atoi(s+8);
    static const int days[] = {0,31,28,31,30,31,30,31,31,30,31,30,31};
    bool leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    return month >= 1 && month <= 12 && day && day <= days[month] + (month == 2 && leap) &&
        (!utc || (atoi(s+11) < 24 && atoi(s+14) < 60 && atoi(s+17) < 60));
}

static bool version(const char *s, uint32_t parts[3], bool os)
{
    if (!s) return false;
    for (int i = 0; i < 3; ++i) {
        if (!isdigit((unsigned char)*s) || (*s == '0' && isdigit((unsigned char)s[1]))) return false;
        uint64_t n = 0;
        do {
            n = n*10 + (*s++ - '0');
            if (n > UINT32_MAX) return false;
        } while (isdigit((unsigned char)*s));
        parts[i] = n;
        if (i < 2 && *s++ != '.') return false;
    }
    return !*s || (os && (*s == '+' || *s == '-') && s[1]);
}

static bool meets(const char *os, const char *minimum)
{
    uint32_t a[3], b[3];
    if (!version(os, a, true) || !version(minimum, b, false)) return false;
    for (int i = 0; i < 3; i++) if (a[i] != b[i]) return a[i] > b[i];
    return os[strcspn(os, "-+")] != '-';
}

static feature_t *find_feature(license_t *s, const char *id)
{
    for (int i = 0; i < s->count; ++i)
        if (!strcmp(id, s->features[i].id)) return &s->features[i];
    return NULL;
}

static bool feature_active(const feature_t *f)
{
    if (!f || !meets(license_version(), f->minimum)) return false;
    if (!strcmp(f->id, VAULT_AGX) || !strcmp(f->id, VAULT_LPMU))
        return meets(license_version(), "0.7.3");
    return true;
}

static void publish_vault(license_t *s)
{
    atomic_store(&vault_agx, feature_active(find_feature(s, VAULT_AGX)));
    atomic_store(&vault_lpmu, feature_active(find_feature(s, VAULT_LPMU)));
}

bool ts_license_is_vault_agx1_active(void) { return atomic_load(&vault_agx); }
bool ts_license_is_vault_lpmu1_active(void) { return atomic_load(&vault_lpmu); }

bool ts_license_init(void)
{
    if (current) return true;
    license_t *s = calloc(1, sizeof(*s));
    if (!s || !license_load(s, binding)) {
        free(s);
        return false;
    }
    current = s;
    atomic_store(&tti, feature_active(find_feature(s, "tti.1")));
    publish_vault(s);
    return true;
}

bool ts_license_is_tti1_active(void) { return atomic_load(&tti); }

static const char *identity(license_t *s, cJSON *id, bool claim)
{
    const char *op = TEXT(id, "operation"), *model = TEXT(id, "model_no"), *sn = TEXT(id, "sn");
    uint32_t rev, expected = 0;
    cJSON *exp = FIELD(id, "expected_revision"), *date = FIELD(id, "manufactured_on");
    if (!cJSON_IsObject(id) || !op || !valid_text(model, 32) || !valid_text(sn, 48) ||
        !number(FIELD(id, "revision"), &rev) || !rev || (exp && !number(exp, &expected))) return FORMAT;
    bool reg = !strcmp(op, "register");
    if ((!reg && strcmp(op, "correct")) || (claim && (!reg || rev != 1))) return FORMAT;
    const char *made = reg ? "" : s->manufactured;
    if (date && !cJSON_IsNull(date)) {
        made = cJSON_GetStringValue(date);
        if (!made || ((reg || *made) && !date_ok(made, false))) return FORMAT;
    }
    if (rev == s->revision && (!reg || rev == 1) && !strcmp(model, s->model) &&
        !strcmp(sn, s->sn) && !strcmp(made, s->manufactured)) return NULL;
    if ((exp && expected != s->revision) || reg != (s->revision == 0) ||
        s->revision == UINT32_MAX || rev != s->revision + 1) return STALE;
    strcpy(s->model, model);
    strcpy(s->sn, sn);
    if (made != s->manufactured) strcpy(s->manufactured, made);
    s->revision = rev;
    return NULL;
}

static bool feature_id(const char *id)
{
    if (!id || *id < 'a' || *id > 'z' || strlen(id) > 32 || !strchr(id, '.')) return false;
    for (; *id; ++id) {
        if (*id == '.') {
            if (!id[1] || id[1] == '.') return false;
        } else if (!(*id >= 'a' && *id <= 'z') && !isdigit((unsigned char)*id) && *id != '_') return false;
    }
    return true;
}

static const char *merge(license_t *s, verified_t *v, bool *pending)
{
    cJSON *p = v->payload, *id = FIELD(p, "identity"), *list = FIELD(p, "features");
    const char *issue = TEXT(p, "issue_id"), *issued = TEXT(p, "issued_at"), *mode = TEXT(p, "binding_mode");
    if (!issue || !*issue || strlen(issue) > 48 || !date_ok(issued, true) || (!id && !list) ||
        (list && (!cJSON_IsArray(list) || !list->child || cJSON_GetArraySize(list) > MAX_FEATURES))) return FORMAT;
    for (; *issue; ++issue) if (*issue < 32 || *issue > 126) return FORMAT;
    bool claim = mode && !strcmp(mode, "claim_once");
    cJSON *target = FIELD(p, "device_binding");
    if (claim) {
        if (!id || (target && !cJSON_IsNull(target))) return FORMAT;
        if (s->revision) return s->revision == 1 && !memcmp(s->claim_hash, v->hash, 32)
            ? OWNED : "TS_LIC_ERR_ALREADY_REGISTERED";
        memcpy(s->claim_hash, v->hash, 32);
    } else {
        if ((FIELD(p, "binding_mode") && (!mode || strcmp(mode, "bound"))) || !cJSON_IsString(target)) return FORMAT;
        if (strcmp(binding, target->valuestring)) return "TS_LIC_ERR_DEVICE_MISMATCH";
    }
    if (id) {
        const char *err = identity(s, id, claim);
        if (err) return err;
        if (s->revision != current->revision) memcpy(s->date, issued, 10);
    }
    cJSON *item;
    cJSON_ArrayForEach(item, list) {
        const char *key = TEXT(item, "id"), *name = TEXT(item, "name");
        const char *minimum = TEXT(item, "min_os_version"), *kind = TEXT(item, "license");
        uint32_t parts[3];
        if (!feature_id(key) || !valid_text(name, 64) || strlen(name) > 64 ||
            !version(minimum, parts, false) || !kind || strcmp(kind, "permanent")) return FORMAT;
        feature_t *f = find_feature(s, key);
        if (f && meets(minimum, f->minimum)) continue;
        if (!f) {
            if (s->count == MAX_FEATURES) return FORMAT;
            f = &s->features[s->count++];
            strcpy(f->id, key);
        }
        strcpy(f->name, name);
        strcpy(f->minimum, minimum);
        memcpy(f->date, issued, 10);
    }
    if (!memcmp(s, current, sizeof(*s))) return OWNED;
    cJSON_ArrayForEach(item, list) {
        feature_t *f = find_feature(s, TEXT(item, "id"));
        if (!feature_active(f)) *pending = true;
    }
    s->test |= v->test;
    return NULL;
}

static cJSON *result(const char *code)
{
    cJSON *o = cJSON_CreateObject();
    cJSON_AddStringToObject(o, "result", code);
    return o;
}

static cJSON *status_json(void)
{
    cJSON *o = result("TS_LIC_OK");
    cJSON_AddStringToObject(o, "device_binding", binding);
    cJSON_AddStringToObject(o, "os_version", license_version());
    cJSON_AddBoolToObject(o, "test", current->test);
    cJSON_AddBoolToObject(o, "vault_agx_active", feature_active(find_feature(current, VAULT_AGX)));
    cJSON_AddBoolToObject(o, "vault_lpmu_active", feature_active(find_feature(current, VAULT_LPMU)));
    cJSON *id = cJSON_AddObjectToObject(o, "identity");
    cJSON_AddStringToObject(id, "status", current->revision ? "registered" : "unregistered");
    cJSON_AddNumberToObject(id, "revision", current->revision);
    if (current->revision) {
        cJSON_AddStringToObject(id, "model_no", current->model);
        cJSON_AddStringToObject(id, "sn", current->sn);
        cJSON_AddStringToObject(id, "issued_at", current->date);
        if (*current->activated_on) cJSON_AddStringToObject(id, "activated_on", current->activated_on);
        if (*current->manufactured) cJSON_AddStringToObject(id, "manufactured_on", current->manufactured);
    }
    cJSON *features = cJSON_AddArrayToObject(o, "features");
    for (int i = 0; i < current->count; ++i) {
        feature_t *f = &current->features[i];
        cJSON *row = cJSON_CreateObject();
        cJSON_AddItemToArray(features, row);
        cJSON_AddStringToObject(row, "id", f->id);
        cJSON_AddStringToObject(row, "name", f->name);
        cJSON_AddStringToObject(row, "issued_at", f->date);
        cJSON_AddStringToObject(row, "license", "permanent");
        cJSON_AddStringToObject(row, "min_os_version", f->minimum);
        bool active = feature_active(f);
        cJSON_AddStringToObject(row, "state", active ? "active" : "pending_os_upgrade");
    }
    return o;
}

cJSON *ts_license_status(void)
{
    if (!current) return result(STORAGE);
    license_lock();
    cJSON *o = status_json();
    license_unlock();
    return o;
}

cJSON *ts_license_apply(const char *file, bool commit)
{
    if (!current) return result(STORAGE);
    verified_t v = {0};
    const char *code = license_verify(file, &v);
    if (code) return result(code);

    license_lock();
    license_t *next = malloc(sizeof(*next));
    bool pending = false, notify = false, licensed = false;
    if (next) {
        *next = *current;
        code = merge(next, &v, &pending);
    } else code = STORAGE;
    if (!code && commit) {
        if (current->revision == 0 && next->revision == 1)
            memcpy(next->activated_on, next->date, sizeof(next->activated_on));
        if (!license_save(next)) code = STORAGE;
        else {
            *current = *next;
            licensed = feature_active(find_feature(current, "tti.1"));
            publish_vault(current);
            notify = atomic_exchange(&tti, licensed) != licensed;
        }
    }
    cJSON *o = result(code ? code : pending ? "TS_LIC_OK_PENDING_UPGRADE" : "TS_LIC_OK");
    if (!commit && (!code || !strcmp(code, OWNED))) {
        cJSON_AddBoolToObject(o, "test", v.test);
        cJSON_AddStringToObject(o, "key_id", v.key_id);
        cJSON_AddItemToObject(o, "payload", v.payload);
        v.payload = NULL;
        cJSON_AddNumberToObject(o, "current_revision", current->revision);
        cJSON_AddStringToObject(o, "current_sn", current->sn);
        cJSON *changes = cJSON_AddObjectToObject(o, "changes");
        for (int i = 0; i < next->count; ++i) {
            const feature_t *f = &next->features[i];
            const feature_t *old = find_feature(current, f->id);
            if (!old) cJSON_AddStringToObject(changes, f->id, "add");
            else if (strcmp(old->minimum, f->minimum)) cJSON_AddStringToObject(changes, f->id, "relax");
        }
    }
    free(next);
    license_unlock();
    cJSON_Delete(v.payload);
    if (notify) license_notify(licensed);
    return o;
}
