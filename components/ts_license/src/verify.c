#include "internal.h"
#include "ts_license_keys.h"
#include "ts_api_params.h"
#include "mbedtls/ecdsa.h"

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
    mbedtls_ecp_group g;
    mbedtls_ecp_point q;
    mbedtls_mpi r, s;
    mbedtls_ecp_group_init(&g);
    mbedtls_ecp_point_init(&q);
    mbedtls_mpi_init(&r);
    mbedtls_mpi_init(&s);
    bool ok = !mbedtls_ecp_group_load(&g, MBEDTLS_ECP_DP_SECP256R1) &&
        !mbedtls_ecp_point_read_binary(&g, &q, point, 65) &&
        !mbedtls_mpi_read_binary(&r, sig, 32) && !mbedtls_mpi_read_binary(&s, sig + 32, 32) &&
        mbedtls_mpi_cmp_int(&r, 1) >= 0 && mbedtls_mpi_cmp_mpi(&r, &g.N) < 0 &&
        mbedtls_mpi_cmp_int(&s, 1) >= 0 && mbedtls_mpi_cmp_mpi(&s, &g.N) < 0 &&
        !mbedtls_ecdsa_verify(&g, hash, 32, &q, &r, &s);
    mbedtls_mpi_free(&s);
    mbedtls_mpi_free(&r);
    mbedtls_ecp_point_free(&q);
    mbedtls_ecp_group_free(&g);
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
    mbedtls_sha256_context sha;
    mbedtls_sha256_init(&sha);
    bool ok = !mbedtls_sha256_starts(&sha, 0) &&
        !mbedtls_sha256_update(&sha, (uint8_t *)prefix, n) &&
        !mbedtls_sha256_update(&sha, (uint8_t *)body, strlen(body)) &&
        !mbedtls_sha256_finish(&sha, v->hash);
    mbedtls_sha256_free(&sha);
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
