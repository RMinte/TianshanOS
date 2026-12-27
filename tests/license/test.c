/* Use the firmware implementation. Only board I/O, version and lock are simulated. */
#include <assert.h>
#include "store.c"
#include "license.c"

static struct {
    uint8_t bytes[sizeof(record_t)];
    size_t len;
} flash[3];
static int writes, notifications;
static uint8_t uid[16], mac[6];
static const char *os = "0.7.2+host";
static bool bad_read, fail_write;

static int index_of(const char *key)
{
    if (!strcmp(key, "bind_id")) return 2;
    assert(!strcmp(key, "slot_0") || !strcmp(key, "slot_1"));
    return key[5] - '0';
}

bool license_platform_init(uint8_t u[16], uint8_t m[6])
{
    memcpy(u, uid, 16);
    memcpy(m, mac, 6);
    return true;
}

bool license_random(uint8_t out[8])
{
    memcpy(out, "\xa1\xb2\xc3\xd4\xe5\xf6\x07\x18", 8);
    return true;
}

const char *license_version(void) { return os; }
void license_lock(void) {}
void license_unlock(void) {}
void license_notify(bool value) { assert(value == ts_license_is_tti1_active()); ++notifications; }

read_result_t license_read(const char *key, void *out, size_t *n)
{
    int i = index_of(key);
    if (!flash[i].len) return MISSING;
    if (*n < flash[i].len || (bad_read && i < 2)) return IO_ERROR;
    *n = flash[i].len;
    memcpy(out, flash[i].bytes, *n);
    return READ_OK;
}

bool license_write(const char *key, const void *data, size_t n)
{
    int i = index_of(key);
    if (fail_write) return false;
    assert(n <= sizeof(flash[i].bytes));
    memcpy(flash[i].bytes, data, n);
    flash[i].len = n;
    ++writes;
    return true;
}

static bool boot(bool reset)
{
    if (reset) {
        memset(flash, 0, sizeof(flash));
        writes = notifications = 0;
    }
    free(current);
    current = NULL;
    atomic_store(&tti, false);
    atomic_store(&vault_agx, false);
    atomic_store(&vault_lpmu, false);
    return ts_license_init();
}

static char *sample(const char *name)
{
    static char buf[8194];
    char path[128];
    snprintf(path, sizeof(path), "tests/license/vectors/%s.tslic", name);
    FILE *fp = fopen(path, "rb");
    assert(fp);
    buf[fread(buf, 1, sizeof(buf)-1, fp)] = 0;
    fclose(fp);
    return buf;
}

static void check(const char *name, bool commit, const char *code)
{
    int before = writes;
    cJSON *o = ts_license_apply(sample(name), commit);
    const char *got = TEXT(o, "result");
    if (strcmp(got, code)) fprintf(stderr, "%s: %s expected %s\n", name, got, code);
    assert(!strcmp(got, code));
    if (!commit || !strcmp(code, OWNED)) assert(before == writes);
    cJSON_Delete(o);
}

/* Optional line protocol for the local browser fixture. */
static void serve(void)
{
    char line[65536];
    while (fgets(line, sizeof(line), stdin)) {
        cJSON *q = cJSON_Parse(line);
        const char *file = TEXT(q, "file");
        cJSON *o = file ? ts_license_apply(file, cJSON_IsTrue(FIELD(q, "commit"))) : ts_license_status();
        char *s = cJSON_PrintUnformatted(o);
        puts(s);
        fflush(stdout);
        free(s);
        cJSON_Delete(q);
        cJSON_Delete(o);
    }
}

int main(int argc, char **argv)
{ assert(psa_crypto_init() == PSA_SUCCESS);
    for (int i = 0; i < 16; ++i) uid[i] = i+1;
    assert(boot(true) && !strcmp(binding, "TSD1-1ADK-VX6G-NQX3-SZ3B") && writes == 0);
    if (argc == 2 && !strcmp(argv[1], "--serve")) { serve(); return 0; }
#if !CONFIG_TS_LICENSE_ALLOW_TEST_KEYS
    check("1", true, SIGNATURE);
    assert(!writes && !ts_license_is_tti1_active());
    current->test = 1;
    current->revision = 1;
    current->count = 1;
    strcpy(current->features[0].id, "tti.1");
    strcpy(current->features[0].minimum, "0.7.2");
    assert(license_save(current) && license_save(current));
    assert(boot(false) && !ts_license_is_tti1_active() && writes == 2);
    cJSON *status = ts_license_status();
    assert(!strcmp(TEXT(status, "device_binding"), "TSD1-1ADK-VX6G-NQX3-SZ3B"));
    assert(!strcmp(TEXT(FIELD(status, "identity"), "status"), "unregistered"));
    assert(!current->count && !current->test && generation == 2);
    cJSON_Delete(status);
    check("1", true, SIGNATURE);
    /* Simulate storage of a non-test grant. No production signing key is available. */
    current->revision = 1;
    strcpy(current->sn, "replacement");
    assert(license_save(current) && boot(false) && generation == 3);
    assert(!current->test && !strcmp(current->sn, "replacement"));
    for (int order=0;order<2;order++) {
        assert(boot(true));
        os="0.7.2+host";
        const char *ids[]={"tti.1", order?"vault.lpmu.1":"vault.agx.1", order?"vault.agx.1":"vault.lpmu.1"};
        for (int i=0;i<3;i++) {
            char json[400];
            snprintf(json,sizeof(json),"{\"issue_id\":\"test\",\"issued_at\":\"2026-12-19T00:00:00Z\","
                "\"device_binding\":\"%s\",\"features\":[{\"id\":\"%s\",\"name\":\"test\","
                "\"license\":\"permanent\",\"min_os_version\":\"%s\"}]}",binding,ids[i],i==2?"0.7.3":"0.7.2");
            verified_t v={.payload=cJSON_Parse(json)};
            bool pending=false;
            license_t next=*current;
            assert(!merge(&next,&v,&pending) && pending==(i==1));
            *current=next;
            assert(!strcmp(merge(&next,&v,&pending),OWNED));
            cJSON_Delete(v.payload);
            assert(license_save(current) && boot(false) && ts_license_is_tti1_active());
            status=ts_license_status();
            cJSON *rows=FIELD(status,"features");
            assert(cJSON_GetArraySize(rows)==i+1);
            assert(!strcmp(TEXT(cJSON_GetArrayItem(rows,i),"state"),pending?"pending_os_upgrade":"active"));
            cJSON_Delete(status);
            if (i==1) {
                assert(!ts_license_is_vault_agx1_active() && !ts_license_is_vault_lpmu1_active());
                os="0.7.3+host";
                assert(boot(false));
                assert(ts_license_is_vault_agx1_active()==!order && ts_license_is_vault_lpmu1_active()==order);
            }
        }
        status=ts_license_status();
        assert(cJSON_IsTrue(FIELD(status,"vault_agx_active")) && cJSON_IsTrue(FIELD(status,"vault_lpmu_active")));
        cJSON_Delete(status);
    }
    puts("PASS both independent vault import orders, OS floor, duplicate, TTI and reboot");
    puts("PASS DEMO ignored on boot; binding retained, non-test replacement persists");
#else
    assert(crc16((uint8_t *)"123456789", 9) == 0x29b1);
    assert(meets("0.10.0", "0.9.0") && !meets("0.7.2-rc1+build", "0.7.2"));
    assert(meets("0.7.2+build-1", "0.7.2") && !meets("0.7.2", "0.7.2.0"));
    assert(!meets("0.7.2", "0.7.x") && !meets("0.7.2", "0.07.2"));
    puts("PASS CRC, TSD1 and SemVer");
    const char *hashes[] = {
        "ddf8a5e0006ddec0d82162297836d664c7069b25874f46f9ceb7fec45257b51f",
        "2756f71c21f4febfc4b8d3207ab3b2e013f41b9d9864fa5b1c6f65ab42aca009",
        "01d2cc0a114ea2072d014988867d4ffe84c7a26a507deebe1d2fdb8212327d36"
    };
    for (int i = 0; i < 3; i++) {
        verified_t v = {0};
        char name[] = {(char)('1'+i), 0}, hex[65];
        assert(!license_verify(sample(name), &v));
        for (int j = 0; j < 32; ++j) snprintf(hex + j*2, 3, "%02x", v.hash[j]);
        assert(!strcmp(hex, hashes[i]));
        cJSON_Delete(v.payload);
    }
    verified_t v = {0};
    char *bad = sample("1");
    *strstr(bad, "eyJ") = 'x';
    assert(!strcmp(license_verify(bad, &v), SIGNATURE) && !v.payload);
    *strstr(sample("1"), "eyJ") = '=';
    assert(!strcmp(license_verify(bad, &v), FORMAT));
    memset(bad, ' ', 8193);
    bad[8193] = 0;
    assert(!strcmp(license_verify(bad, &v), FORMAT));
    char *signature = strstr(sample("1"), "LKTV");
    assert(signature);
    memset(signature, 'A', 86);
    assert(!strcmp(license_verify(bad, &v), SIGNATURE));
    *strstr(sample("1"), "DEMO-KEY-01") = 'X';
    assert(!strcmp(license_verify(bad, &v), SIGNATURE));
    check("invalid", true, FORMAT);
    check("1", false, "TS_LIC_OK_PENDING_UPGRADE");
    assert(!writes && !ts_license_is_tti1_active());
    assert(!current->activated_on[0]);
    fail_write = true;
    check("1", true, STORAGE);
    fail_write = false;
    assert(!current->activated_on[0]);
    check("1", true, "TS_LIC_OK_PENDING_UPGRADE");
    assert(!strcmp(current->activated_on, "2026-12-18"));
    assert(writes == 1 && notifications == 1 && ts_license_is_tti1_active() && current->count == 2);
    check("1", true, OWNED);
    check("correct3", true, STALE);
    check("2", true, "TS_LIC_OK");
    check("2", true, OWNED);
    assert(boot(false) && current->revision == 2 && !strcmp(current->sn, "RM01-000088"));
    check("1", true, STALE);
    check("3", true, "TS_LIC_OK");
    check("3", true, OWNED);
    assert(current->count == 3 && notifications == 1 && writes == 3);
    check("correct3", true, "TS_LIC_OK");
    assert(!strcmp(current->manufactured, "2026-12-01"));
    check("clear4", true, "TS_LIC_OK");
    assert(!*current->manufactured);
    cJSON *preview = ts_license_apply(sample("relax"), false);
    assert(!strcmp(TEXT(FIELD(preview, "changes"), "tti.2"), "relax"));
    cJSON_Delete(preview);
    check("relax", true, "TS_LIC_OK");
    check("relax", true, OWNED);
    assert(!strcmp(find_feature(current, "tti.2")->minimum, "0.7.2"));
    assert(boot(false));
    cJSON *registered = ts_license_status();
    assert(!strcmp(TEXT(FIELD(registered, "identity"), "activated_on"), "2026-12-18"));
    assert(!strcmp(TEXT(cJSON_GetArrayItem(FIELD(registered, "features"), 0), "issued_at"), "2026-12-18"));
    cJSON_Delete(registered);
    puts("PASS original registration issue date survives corrections, grants and reboot");
    puts("PASS three signed vectors, tamper, preview, strict revision, date, merge, zero-write retries");
    assert(boot(true));
    check("1", true, "TS_LIC_OK_PENDING_UPGRADE");
    // A pre-upgrade identity has no activation field. Its correction is issued later.
    current->activated_on[0] = 0;
    strcpy(current->date, "2026-11-07");
    assert(license_save(current) && boot(false));
    assert(!strcmp(current->activated_on, "2026-11-07"));
    check("2", true, "TS_LIC_OK");
    assert(boot(false) && !strcmp(current->date, "2026-12-18"));
    assert(!strcmp(current->activated_on, "2026-11-07"));
    current->activated_on[0] = 0;
    assert(license_save(current) && boot(false) && !current->activated_on[0]);
    puts("PASS legacy registration date recovered only before identity correction");
    memset(uid, 0, 16);
    assert(boot(true) && !strcmp(binding, "TSR1-M6SC-7N75-YR3H-HKTM") && writes == 1);
    memset(uid, 255, 16);
    assert(boot(false) && writes == 1);
    check("1", true, "TS_LIC_ERR_DEVICE_MISMATCH");
    check("claim", true, "TS_LIC_OK");
    assert(boot(false) && current->revision == 1);
    assert(!strcmp(current->activated_on, "2026-12-18"));
    check("claim", true, OWNED);
    check("claim2", true, "TS_LIC_ERR_ALREADY_REGISTERED");
    assert(writes == 2);
    mac[0]++;
    assert(!boot(false) && !ts_license_is_tti1_active());
    puts("PASS TSR1, mismatch, claim once, duplicate and board seal");
    for (int i = 0; i < 16; ++i) uid[i] = i+1;
    os = "0.7.2-rc1";
    assert(boot(true));
    check("1", true, "TS_LIC_OK_PENDING_UPGRADE");
    assert(!ts_license_is_tti1_active() && notifications == 0);
    os = "0.7.2";
    assert(boot(false) && ts_license_is_tti1_active() && generation == 1);
    fail_write = true;
    check("2", true, STORAGE);
    fail_write = false;
    assert(boot(false) && current->revision == 1);
    bad_read = true;
    check("2", true, STORAGE);
    assert(current->revision == 1 && generation == 1);
    bad_read = false;
    /* A complete sealed write survives even when immediate readback failed. */
    assert(boot(false) && current->revision == 2 && generation == 2);
    check("2", true, OWNED);
    check("3", true, "TS_LIC_OK");
    assert(boot(false) && current->count == 3 && generation == 3);
    flash[active].bytes[offsetof(record_t, gen)] ^= 1;
    assert(boot(false) && current->count == 2 && generation == 2);
    check("3", true, "TS_LIC_OK");
    flash[active].bytes[0] ^= 1;
    assert(boot(false) && generation == 2 && current->count == 2);
    assert(notifications == 0);
    printf("PASS OTA, TTI transitions, generation, failed write/readback, CRC and HMAC fallback; state=%zu max_record=%zu\n",
           sizeof(license_t), sizeof(record_t));
#endif
    free(current);
    return 0;
}
