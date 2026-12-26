/* Real config preparation + license init share the migration suite's NVS. */
#include "migration_fixture.inc"
#include "license.c"

static nvs_handle_t handle;
static bool hardware;
static unsigned random_calls;

bool license_platform_init(uint8_t uid[16], uint8_t mac[6])
{
    memset(mac, 0x12, 6);
    for (int i = 0; i < 16; ++i) uid[i] = hardware ? i + 1 : 0;
    return nvs_open_from_partition("keys_nvs", "ts_lic", NVS_READWRITE, &handle) == ESP_OK;
}

bool license_random(uint8_t out[8]) { memset(out, ++random_calls, 8); return true; }
const char *license_version(void) { return "0.7.2"; }
void license_lock(void) {}
void license_unlock(void) {}
void license_notify(bool active) { assert(active); }

read_result_t license_read(const char *key, void *out, size_t *n)
{
    esp_err_t rc = nvs_get_blob(handle, key, out, n);
    return rc == ESP_OK ? READ_OK : rc == ESP_ERR_NVS_NOT_FOUND ? MISSING : IO_ERROR;
}

bool license_write(const char *key, const void *data, size_t n)
{
    return nvs_set_blob(handle, key, data, n) == ESP_OK && nvs_commit(handle) == ESP_OK;
}

static void reboot(void)
{
    free(current);
    current = NULL;
    atomic_store(&tti, false);
    assert(ts_services_prepare_config() == ESP_OK);
    assert(ts_license_init());
}

static void import_sample(const char *name)
{
    char file[8193];
    FILE *fp = fopen(name, "r");
    assert(fp);
    file[fread(file, 1, sizeof(file)-1, fp)] = 0;
    fclose(fp);
    cJSON *reply = ts_license_apply(file, true);
    assert(!strncmp(TEXT(reply, "result"), "TS_LIC_OK", 9));
    cJSON_Delete(reply);
}

int main(void)
{ assert(psa_crypto_init() == PSA_SUCCESS);
    for (int mode = 0; mode <= 1; ++mode) {
        fixture();
        hardware = mode;
        reboot();
        char original[25];
        memcpy(original, binding, sizeof(original));
        import_sample(hardware ? "tests/license/vectors/1.tslic" : "tests/license/vectors/claim.tslic");
        if (hardware) import_sample("tests/license/vectors/2.tslic");
        /* Re-run first migration with populated slots, then normal startup cleanup. */
        system_record("ts_cfg_state", "system_v")->live = false;
        system_record("ts_cfg_state", "system_base_v")->live = false;
        for (int i = 0; i < 3; ++i) {
            reboot();
            assert(!strcmp(original, binding) && ts_license_is_tti1_active());
            assert(current->revision == (hardware ? 2 : 1));
            assert(find("keys_nvs", "ts_lic", "slot_1"));
            assert(find("keys_nvs", "ts_lic", hardware ? "slot_0" : "bind_id"));
            assert(!system_record("ts_lic", "slot_0") && !system_record("ts_lic", "slot_1"));
            assert(!system_record("ts_lic", "bind_id"));
        }
        assert(random_calls == 1);
        printf("PASS %.4s config migration + repeated startup + license init\n", binding);
    }
    free(current);
    for (size_t i = 0; i < record_count; ++i) free(records[i].data);
    return 0;
}
