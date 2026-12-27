#include "internal.h"
#include <stddef.h>

static uint8_t board_key[32], active;
static uint32_t generation;
static const char *const slots[] = {"slot_0", "slot_1"};

static uint16_t crc16(const uint8_t *p, size_t len)
{
    uint16_t crc = 0xffff;
    while (len--) {
        crc ^= *p++ << 8;
        for (int j = 0; j < 8; j++)
            crc = (crc << 1) ^ ((crc & 0x8000) ? 0x1021 : 0);
    }
    return crc;
}

static bool binding_id(const uint8_t uid[16], char out[25])
{
    static const char alphabet[] = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    uint8_t raw[32];
    bool all_zero = true, all_ff = true;
    for (int i = 0; i < 16; ++i) {
        all_zero &= uid[i] == 0;
        all_ff &= uid[i] == 255;
    }
    bool hardware = !all_zero && !all_ff;
    if (hardware) {
        static const char domain[] = "rminte.tianshan.device_binding.v1";
        uint8_t input[sizeof(domain)-1 + 16];
        memcpy(input, domain, sizeof(domain)-1);
        memcpy(input + sizeof(domain)-1, uid, 16);
        if (psa_hash_compute(PSA_ALG_SHA_256, input, sizeof(input), raw, 32, &(size_t){0})) return false;
    } else {
        size_t n = 8;
        read_result_t r = license_read("bind_id", raw, &n);
        if (r == MISSING) {
            uint8_t check[8];
            n = 8;
            if (!license_random(raw) || !license_write("bind_id", raw, 8) ||
                license_read("bind_id", check, &n) != READ_OK || n != 8 || memcmp(raw, check, 8)) return false;
        } else if (r != READ_OK || n != 8) return false;
    }
    uint16_t crc = crc16(raw, 8);
    raw[8] = crc >> 8;
    raw[9] = crc;
    strcpy(out, hardware ? "TSD1" : "TSR1");
    int pos = 4;
    for (int i = 0; i < 16; i++) {
        if (!(i % 4)) out[pos++] = '-';
        int byte = i * 5 / 8;
        unsigned pair = raw[byte] << 8;
        if (byte < 9) pair |= raw[byte+1];
        out[pos++] = alphabet[(pair >> (11 - i * 5 % 8)) & 31];
    }
    out[pos] = 0;
    return true;
}

/* gen occupies the former v1 word, covered by both CRC and board seal. */
typedef struct {
    uint8_t seal[32];
    uint32_t crc, gen;
    char binding[25];
    license_t state;
} record_t;
static char local_binding[25];

static size_t record_size(const license_t *s)
{
    return offsetof(record_t, state.features) + s->count * sizeof(feature_t);
}

static uint32_t crc32(const void *data, size_t n)
{
    const uint8_t *p = data;
    uint32_t c = UINT32_MAX;
    while (n--) {
        c ^= *p++;
        for (int i = 0; i < 8; ++i) c = (c >> 1) ^ ((c & 1) ? 0xedb88320u : 0);
    }
    return ~c;
}

static bool seal(const record_t *r, size_t n, uint8_t out[32])
{
    psa_key_attributes_t attr = PSA_KEY_ATTRIBUTES_INIT;
    psa_set_key_type(&attr, PSA_KEY_TYPE_HMAC);
    psa_set_key_usage_flags(&attr, PSA_KEY_USAGE_SIGN_MESSAGE);
    psa_set_key_algorithm(&attr, PSA_ALG_HMAC(PSA_ALG_SHA_256));
    psa_key_id_t key;
    if (psa_import_key(&attr, board_key, sizeof(board_key), &key) != PSA_SUCCESS) return false;
    size_t len;
    bool ok = psa_mac_compute(key, PSA_ALG_HMAC(PSA_ALG_SHA_256), (const uint8_t *)&r->crc,
                              n - sizeof(r->seal), out, 32, &len) == PSA_SUCCESS;
    psa_destroy_key(key);
    return ok;
}

static bool valid(const record_t *r, size_t n)
{
    uint8_t tag[32];
    // Older sealed records put the feature list directly after count and test.
    return n >= offsetof(record_t, state.activated_on) && r->gen != 0 &&
        r->state.count <= MAX_FEATURES &&
        (n == record_size(&r->state) || n + sizeof(r->state.activated_on) == record_size(&r->state)) &&
        !memcmp(local_binding, r->binding, 25) &&
        r->crc == crc32(&r->gen, n - offsetof(record_t, gen)) &&
        seal(r, n, tag) && !memcmp(tag, r->seal, 32);
}

bool license_load(license_t *s, char binding[25])
{
    static const char domain[] = "rminte.tianshan.board_seal.v1";
    uint8_t input[sizeof(domain)-1 + 6 + 16];
    memcpy(input, domain, sizeof(domain)-1);
    uint8_t *mac = input + sizeof(domain)-1, *uid = mac + 6;
    if (!license_platform_init(uid, mac) || !binding_id(uid, binding) ||
        psa_hash_compute(PSA_ALG_SHA_256, input, sizeof(input), board_key, 32, &(size_t){0})) return false;
    memcpy(local_binding, binding, 25);
    record_t *r = calloc(1, sizeof(*r));
    if (!r) return false;
    generation = 0;
    active = 0;
    uint32_t selected = 0;
    bool empty = true;
    for (uint8_t i = 0; i < 2; ++i) {
        size_t n = sizeof(*r);
        read_result_t rc = license_read(slots[i], r, &n);
        if (rc == MISSING) continue;
        empty = false;
        if (rc != READ_OK || !valid(r, n)) continue;
        if (r->gen > generation) {
            generation = r->gen;
            if (!selected) active = i;
        }
#if !CONFIG_TS_LICENSE_ALLOW_TEST_KEYS
        if (r->state.test) continue;
#endif
        if (r->gen > selected) {
            selected = r->gen;
            active = i;
            memset(s, 0, sizeof(*s));
            const size_t features = r->state.count * sizeof(feature_t);
            memcpy(s, &r->state, n - offsetof(record_t, state) - features);
            memcpy(s->features, (const uint8_t *)r + n - features, features);
        }
    }
    free(r);
    // Only revision 1 still carries the original registration issue date.
    if (s->revision == 1)
        memcpy(s->activated_on, s->date, sizeof(s->activated_on));
    /* A valid test-only store is empty to production, not a storage failure. */
    return empty || generation != 0;
}

bool license_save(const license_t *s)
{
    if (generation == UINT32_MAX) return false;
    record_t *r = calloc(1, sizeof(*r));
    if (!r) return false;
    r->gen = generation + 1;
    memcpy(r->binding, local_binding, 25);
    r->state = *s;
    size_t n = record_size(s);
    r->crc = crc32(&r->gen, n - offsetof(record_t, gen));
    uint8_t next = active ^ 1, expected[32] = {0};
    bool ok = seal(r, n, expected);
    memcpy(r->seal, expected, 32);
    if (ok && license_write(slots[next], r, n)) {
        memset(r, 0, sizeof(*r));
        size_t got = sizeof(*r);
        ok = license_read(slots[next], r, &got) == READ_OK && got == n &&
             valid(r, got) && !memcmp(r->seal, expected, 32);
        if (ok) {
            active = next;
            generation = r->gen;
        }
    } else ok = false;
    free(r);
    return ok;
}
