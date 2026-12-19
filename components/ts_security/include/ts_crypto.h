/**
 * @file ts_crypto.h
 * @brief Cryptographic Utilities
 */

#pragma once

#include "esp_err.h"
#include <stdint.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

/** Hash algorithms */
typedef enum {
    TS_HASH_SHA256,
    TS_HASH_SHA384,
    TS_HASH_SHA512
} ts_hash_algo_t;

/**
 * @brief Compute hash
 */
esp_err_t ts_crypto_hash(ts_hash_algo_t algo, const void *data, size_t len,
                          void *hash, size_t hash_len);

/**
 * @brief Base64 encode
 */
esp_err_t ts_crypto_base64_encode(const void *src, size_t src_len,
                                   char *dst, size_t *dst_len);

/**
 * @brief Base64 decode
 */
esp_err_t ts_crypto_base64_decode(const char *src, size_t src_len,
                                   void *dst, size_t *dst_len);

/**
 * @brief Hex encode
 */
esp_err_t ts_crypto_hex_encode(const void *src, size_t src_len,
                                char *dst, size_t dst_len);

/*===========================================================================*/
/*                          RSA/EC Key Pair                                   */
/*===========================================================================*/

/** Crypto key types (for key pair operations) */
typedef enum {
    TS_CRYPTO_KEY_RSA_2048,
    TS_CRYPTO_KEY_RSA_4096,
    TS_CRYPTO_KEY_EC_P256,
    TS_CRYPTO_KEY_EC_P384
} ts_crypto_key_type_t;

/** Key pair handle */
typedef struct ts_keypair_s *ts_keypair_t;

/**
 * @brief Generate a key pair
 * 
 * @param type Key type (RSA or EC)
 * @param keypair Output keypair handle
 * @return ESP_OK on success
 */
esp_err_t ts_crypto_keypair_generate(ts_crypto_key_type_t type, ts_keypair_t *keypair);

/**
 * @brief Free a key pair
 */
void ts_crypto_keypair_free(ts_keypair_t keypair);

/**
 * @brief Export public key in OpenSSH format (ssh-rsa, ecdsa-sha2-nistp256, etc.)
 * 
 * @param keypair Keypair handle
 * @param openssh Output buffer for OpenSSH format public key
 * @param openssh_len Input: buffer size; Output: actual length
 * @param comment Optional comment appended to the key (can be NULL)
 * @return ESP_OK on success
 */
esp_err_t ts_crypto_keypair_export_openssh(ts_keypair_t keypair, char *openssh, size_t *openssh_len, const char *comment);

/**
 * @brief Export private key in PEM format
 */
esp_err_t ts_crypto_keypair_export_private(ts_keypair_t keypair, char *pem, size_t *pem_len);

/*===========================================================================*/
/*                          Random Number Generation                          */
/*===========================================================================*/

/**
 * @brief Generate cryptographically secure random bytes
 * 
 * @param buf Output buffer
 * @param len Number of random bytes to generate
 * @return ESP_OK on success
 */
esp_err_t ts_crypto_random(void *buf, size_t len);

#ifdef __cplusplus
}
#endif
