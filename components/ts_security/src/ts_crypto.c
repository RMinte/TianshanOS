/**
 * @file ts_crypto.c
 * @brief Cryptographic Utilities Implementation
 * 
 * 密钥和临时缓冲区优先分配到 PSRAM
 */

#include "ts_crypto.h"
#include "ts_core.h"  /* TS_MALLOC_PSRAM, TS_CALLOC_PSRAM */
#include "psa/crypto.h"
#include "mbedtls/base64.h"
#include "mbedtls/pk.h"
#include "mbedtls/asn1.h"
#include <string.h>
#include <stdio.h>
#include <stdlib.h>


esp_err_t ts_crypto_hash(ts_hash_algo_t algo, const void *data, size_t len,
                          void *hash, size_t hash_len)
{
    if (!data || !hash) return ESP_ERR_INVALID_ARG;
    
    switch (algo) {
        case TS_HASH_SHA256:
            if (hash_len < 32) return ESP_ERR_INVALID_SIZE;
            return psa_hash_compute(PSA_ALG_SHA_256, data, len, hash, 32, &(size_t){0}) == 0 ? ESP_OK : ESP_FAIL;
        case TS_HASH_SHA384:
            if (hash_len < 48) return ESP_ERR_INVALID_SIZE;
            return psa_hash_compute(PSA_ALG_SHA_384, data, len, hash, hash_len, &(size_t){0}) == 0 ? ESP_OK : ESP_FAIL;
        case TS_HASH_SHA512:
            if (hash_len < 64) return ESP_ERR_INVALID_SIZE;
            return psa_hash_compute(PSA_ALG_SHA_512, data, len, hash, hash_len, &(size_t){0}) == 0 ? ESP_OK : ESP_FAIL;
        default:
            return ESP_ERR_NOT_SUPPORTED;
    }
}

esp_err_t ts_crypto_base64_encode(const void *src, size_t src_len,
                                   char *dst, size_t *dst_len)
{
    if (!src || !dst || !dst_len) return ESP_ERR_INVALID_ARG;
    
    size_t olen;
    int ret = mbedtls_base64_encode((unsigned char *)dst, *dst_len, &olen, src, src_len);
    
    if (ret == 0) {
        *dst_len = olen;
        return ESP_OK;
    } else if (ret == MBEDTLS_ERR_BASE64_BUFFER_TOO_SMALL) {
        return ESP_ERR_INVALID_SIZE;
    }
    return ESP_FAIL;
}

esp_err_t ts_crypto_base64_decode(const char *src, size_t src_len,
                                   void *dst, size_t *dst_len)
{
    if (!src || !dst || !dst_len) return ESP_ERR_INVALID_ARG;
    
    size_t olen;
    int ret = mbedtls_base64_decode(dst, *dst_len, &olen, (const unsigned char *)src, src_len);
    
    if (ret == 0) {
        *dst_len = olen;
        return ESP_OK;
    } else if (ret == MBEDTLS_ERR_BASE64_BUFFER_TOO_SMALL) {
        return ESP_ERR_INVALID_SIZE;
    }
    return ESP_FAIL;
}

esp_err_t ts_crypto_hex_encode(const void *src, size_t src_len,
                                char *dst, size_t dst_len)
{
    if (!src || !dst) return ESP_ERR_INVALID_ARG;
    if (dst_len < src_len * 2 + 1) return ESP_ERR_INVALID_SIZE;
    
    const uint8_t *s = src;
    for (size_t i = 0; i < src_len; i++) {
        sprintf(dst + i * 2, "%02x", s[i]);
    }
    dst[src_len * 2] = '\0';
    return ESP_OK;
}

/*===========================================================================*/
/*                          RSA/EC Key Pair Implementation                    */
/*===========================================================================*/

struct ts_keypair_s {
    psa_key_id_t id;
    ts_crypto_key_type_t type;
};

esp_err_t ts_crypto_keypair_generate(ts_crypto_key_type_t type, ts_keypair_t *keypair)
{
    if (!keypair) return ESP_ERR_INVALID_ARG;
    
    struct ts_keypair_s *kp = TS_CALLOC_PSRAM(1, sizeof(struct ts_keypair_s));
    if (!kp) return ESP_ERR_NO_MEM;
    
    psa_key_attributes_t attr = PSA_KEY_ATTRIBUTES_INIT;
    psa_set_key_usage_flags(&attr, PSA_KEY_USAGE_EXPORT);
    switch (type) {
        case TS_CRYPTO_KEY_RSA_2048:
        case TS_CRYPTO_KEY_RSA_4096:
            psa_set_key_type(&attr, PSA_KEY_TYPE_RSA_KEY_PAIR);
            psa_set_key_bits(&attr, type == TS_CRYPTO_KEY_RSA_2048 ? 2048 : 4096);
            break;
        case TS_CRYPTO_KEY_EC_P256:
        case TS_CRYPTO_KEY_EC_P384:
            psa_set_key_type(&attr, PSA_KEY_TYPE_ECC_KEY_PAIR(PSA_ECC_FAMILY_SECP_R1));
            psa_set_key_bits(&attr, type == TS_CRYPTO_KEY_EC_P256 ? 256 : 384);
            break;
        default:
            free(kp);
            return ESP_ERR_NOT_SUPPORTED;
    }
    if (psa_generate_key(&attr, &kp->id) != PSA_SUCCESS) {
        free(kp);
        return ESP_FAIL;
    }
    kp->type = type;
    *keypair = kp;
    return ESP_OK;
}

void ts_crypto_keypair_free(ts_keypair_t keypair)
{
    if (!keypair) return;
    
    psa_destroy_key(keypair->id);
    free(keypair);
}

/**
 * @brief Write SSH-style uint32 in big-endian to buffer
 */
static size_t write_ssh_uint32(uint8_t *buf, uint32_t val)
{
    buf[0] = (val >> 24) & 0xFF;
    buf[1] = (val >> 16) & 0xFF;
    buf[2] = (val >> 8)  & 0xFF;
    buf[3] = val & 0xFF;
    return 4;
}

/**
 * @brief Write SSH-style string (length + data) to buffer
 */
static size_t write_ssh_string(uint8_t *buf, const uint8_t *data, size_t len)
{
    size_t pos = write_ssh_uint32(buf, (uint32_t)len);
    memcpy(buf + pos, data, len);
    return pos + len;
}

/**
 * @brief Write SSH-style mpint (big integer with leading zero if MSB is set)
 */
static size_t write_ssh_mpint(uint8_t *buf, const uint8_t *data, size_t len)
{
    /* Skip leading zeros except when all zeros */
    while (len > 1 && data[0] == 0) {
        data++;
        len--;
    }
    
    /* Add leading zero if MSB is set (negative in two's complement) */
    if (data[0] & 0x80) {
        size_t pos = write_ssh_uint32(buf, (uint32_t)(len + 1));
        buf[pos] = 0;
        memcpy(buf + pos + 1, data, len);
        return pos + 1 + len;
    } else {
        return write_ssh_string(buf, data, len);
    }
}

esp_err_t ts_crypto_keypair_export_openssh(ts_keypair_t keypair, char *openssh, size_t *openssh_len, const char *comment)
{
    if (!keypair || !openssh || !openssh_len) return ESP_ERR_INVALID_ARG;
    
    /* PSA exports RSA as PKCS#1 DER and EC as an uncompressed point. */
    uint8_t *blob = TS_MALLOC_PSRAM(4096);
    if (!blob) return ESP_ERR_NO_MEM;
    uint8_t *pub = blob + 2048;
    size_t len, pos = 0;
    if (psa_export_public_key(keypair->id, pub, 2048, &len) != PSA_SUCCESS) {
        free(blob);
        return ESP_FAIL;
    }
    const char *key_type_str;
    if (keypair->type == TS_CRYPTO_KEY_RSA_2048 || keypair->type == TS_CRYPTO_KEY_RSA_4096) {
        key_type_str = "ssh-rsa";
        const uint8_t *end = pub + len;
        size_t n_len, e_len;
        if (mbedtls_asn1_get_tag(&pub, end, &len, MBEDTLS_ASN1_CONSTRUCTED | MBEDTLS_ASN1_SEQUENCE) ||
            mbedtls_asn1_get_tag(&pub, end, &n_len, MBEDTLS_ASN1_INTEGER) || !n_len) {
            free(blob);
            return ESP_FAIL;
        }
        const uint8_t *n = pub;
        pub += n_len;
        if (mbedtls_asn1_get_tag(&pub, end, &e_len, MBEDTLS_ASN1_INTEGER) || !e_len) {
            free(blob);
            return ESP_FAIL;
        }
        pos += write_ssh_string(blob, (const uint8_t *)key_type_str, strlen(key_type_str));
        pos += write_ssh_mpint(blob + pos, pub, e_len);
        pos += write_ssh_mpint(blob + pos, n, n_len);
    } else {
        bool p256 = keypair->type == TS_CRYPTO_KEY_EC_P256;
        key_type_str = p256 ? "ecdsa-sha2-nistp256" : "ecdsa-sha2-nistp384";
        const char *curve = p256 ? "nistp256" : "nistp384";
        pos += write_ssh_string(blob, (const uint8_t *)key_type_str, strlen(key_type_str));
        pos += write_ssh_string(blob + pos, (const uint8_t *)curve, strlen(curve));
        pos += write_ssh_string(blob + pos, pub, len);
    }
    size_t blob_len = pos;

    /* Base64 encode the blob */
    size_t b64_len = ((blob_len + 2) / 3) * 4 + 1;
    char *b64 = TS_MALLOC_PSRAM(b64_len);
    if (!b64) {
        free(blob);
        return ESP_ERR_NO_MEM;
    }
    
    size_t actual_b64_len;
    int ret = mbedtls_base64_encode((unsigned char *)b64, b64_len, &actual_b64_len, blob, blob_len);
    free(blob);
    
    if (ret != 0) {
        free(b64);
        return ESP_FAIL;
    }
    
    /* Build final OpenSSH format: <type> <base64> [comment] */
    size_t type_len = strlen(key_type_str);
    size_t comment_len = comment ? strlen(comment) : 0;
    size_t total_len = type_len + 1 + actual_b64_len + (comment_len > 0 ? 1 + comment_len : 0) + 2;
    
    if (*openssh_len < total_len) {
        free(b64);
        *openssh_len = total_len;
        return ESP_ERR_INVALID_SIZE;
    }
    
    pos = 0;
    memcpy(openssh + pos, key_type_str, type_len);
    pos += type_len;
    openssh[pos++] = ' ';
    memcpy(openssh + pos, b64, actual_b64_len);
    pos += actual_b64_len;
    
    if (comment_len > 0) {
        openssh[pos++] = ' ';
        memcpy(openssh + pos, comment, comment_len);
        pos += comment_len;
    }
    
    openssh[pos++] = '\n';
    openssh[pos] = '\0';
    *openssh_len = pos + 1;
    
    free(b64);
    return ESP_OK;
}

esp_err_t ts_crypto_keypair_export_private(ts_keypair_t keypair, char *pem, size_t *pem_len)
{
    if (!keypair || !pem || !pem_len) return ESP_ERR_INVALID_ARG;
    
    mbedtls_pk_context pk;
    mbedtls_pk_init(&pk);
    int ret = mbedtls_pk_copy_from_psa(keypair->id, &pk);
    if (!ret) ret = mbedtls_pk_write_key_pem(&pk, (unsigned char *)pem, *pem_len);
    mbedtls_pk_free(&pk);
    if (ret != 0) {
        return ESP_FAIL;
    }
    
    *pem_len = strlen(pem) + 1;
    return ESP_OK;
}

/*===========================================================================*/
/*                          Random Number Generation                          */
/*===========================================================================*/

esp_err_t ts_crypto_random(void *buf, size_t len)
{
    if (!buf || len == 0) return ESP_ERR_INVALID_ARG;
    
    int ret = psa_generate_random(buf, len);
    return ret == 0 ? ESP_OK : ESP_FAIL;
}
