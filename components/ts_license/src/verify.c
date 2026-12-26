#include "internal.h"
#include "ts_license_keys.h"
#include "ts_api_params.h"

static const char alphabet[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/* No padding, whitespace, or nonzero unused bits. */
static int decode(const char *p, uint8_t *out, size_t cap)
{
    unsigned acc = 0, bits = 0;
    size_t n = 0;
    for (; *p; ++p) {
        const char *digit = strchr(alphabet, *p);
        if (!digit) return -1;
        acc = (acc << 6) | (unsigned)(digit - alphabet);
        bits += 6;
        if (bits >= 8) {
            if (n == cap) return -1;
            bits -= 8;
            out[n++] = acc >> bits;
        }
    }
    return bits == 6 || (acc & ((1u << bits) - 1)) ? -1 : (int)n;
}

static bool verify_p1363(const uint8_t *point, const uint8_t *hash, const uint8_t *sig)
{
    psa_key_attributes_t attr = PSA_KEY_ATTRIBUTES_INIT;
    psa_set_key_type(&attr, PSA_KEY_TYPE_ECC_PUBLIC_KEY(PSA_ECC_FAMILY_SECP_R1));
    psa_set_key_bits(&attr, 256);
    psa_set_key_usage_flags(&attr, PSA_KEY_USAGE_VERIFY_HASH);
    psa_set_key_algorithm(&attr, PSA_ALG_ECDSA(PSA_ALG_SHA_256));
    psa_key_id_t key;
    if (psa_import_key(&attr, point, 65, &key) != PSA_SUCCESS) return false;
    /* PSA accepts the same fixed-width P1363 r || s signature. */
    bool ok = psa_verify_hash(key, PSA_ALG_ECDSA(PSA_ALG_SHA_256), hash, 32, sig, 64) == PSA_SUCCESS;
    psa_destroy_key(key);
    return ok;
}

static const char *open_envelope(cJSON *env, verified_t *v)
{
    const char *id = TEXT(env, "key_id"), *alg = TEXT(env, "alg");
    char *body = TEXT(env, "payload_b64");
    const char *sig = TEXT(env, "signature");
    if (cJSON_GetNumberValue(FIELD(env, "format_version")) != 1 || !alg || strcmp(alg, "ES256") ||
        !id || !*id || strlen(id) > 32 || strspn(id, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-") != strlen(id) ||
        !body || !*body || strlen(body) > 5462 || strspn(body, alphabet) != strlen(body) ||
        !sig || strspn(sig, alphabet) != strlen(sig)) return FORMAT;
    size_t i = 0;
    while (license_keys[i].id && strcmp(id, license_keys[i].id)) ++i;
    if (!license_keys[i].id || license_keys[i].revoked || strlen(sig) != 86) return SIGNATURE;
    uint8_t raw[64];
    if (decode(sig, raw, sizeof(raw)) != 64) return FORMAT;
    char prefix[64];
    int n = snprintf(prefix, sizeof(prefix), "tslic.v1\nES256\n%s\n", id);
    psa_hash_operation_t sha = PSA_HASH_OPERATION_INIT;
    bool ok = !psa_hash_setup(&sha, PSA_ALG_SHA_256) &&
        !psa_hash_update(&sha, (uint8_t *)prefix, n) &&
        !psa_hash_update(&sha, (uint8_t *)body, strlen(body)) &&
        !psa_hash_finish(&sha, v->hash, sizeof(v->hash), &(size_t){0});
    psa_hash_abort(&sha);
    if (!ok || !verify_p1363(license_keys[i].point, v->hash, raw)) return SIGNATURE;

    /* Decode in place only after authenticating the exact Base64url text. */
    n = decode(body, (uint8_t *)body, 4096);
    if (n <= 0 || !(v->payload = ts_api_params_parse_object(body, n))) return FORMAT;
    strcpy(v->key_id, id);
    v->test = license_keys[i].test;
    return NULL;
}

const char *license_verify(const char *file, verified_t *v)
{
    if (!file || strlen(file) > 8192) return FORMAT;
    cJSON *env = ts_api_params_parse_object(file, strlen(file));
    const char *err = env ? open_envelope(env, v) : FORMAT;
    cJSON_Delete(env);
    return err;
}
