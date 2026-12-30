#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <moonbit.h>
#include <openssl/crypto.h>
#include <openssl/evp.h>
#include <openssl/hmac.h>
#include <openssl/rand.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <unistd.h>

static moonbit_bytes_t make_mbt_bytes(const uint8_t *src, size_t len) {
  moonbit_bytes_t out = moonbit_make_bytes_raw((int32_t)len);
  if (len > 0 && src != NULL) {
    memcpy(out, src, len);
  }
  return out;
}

static int mkdir_p_parent(const char *filepath) {
  if (!filepath || !*filepath) return -1;
  size_t len = strlen(filepath);
  char *buf = (char *)malloc(len + 1);
  if (!buf) return -1;
  memcpy(buf, filepath, len + 1);

  char *slash = strrchr(buf, '/');
  if (!slash || slash == buf) {
    free(buf);
    return 0;
  }
  *slash = '\0';

  for (char *p = buf + 1; *p; p++) {
    if (*p == '/') {
      *p = '\0';
      if (mkdir(buf, 0755) != 0 && errno != EEXIST) {
        free(buf);
        return -1;
      }
      *p = '/';
    }
  }
  if (mkdir(buf, 0755) != 0 && errno != EEXIST) {
    free(buf);
    return -1;
  }
  free(buf);
  return 0;
}

/* CSPRNG via OpenSSL RAND_bytes */
moonbit_bytes_t vault_native_rand_bytes(int32_t len) {
  if (len <= 0 || len > (1024 * 1024)) {
    return make_mbt_bytes(NULL, 0);
  }
  moonbit_bytes_t out = moonbit_make_bytes_raw(len);
  if (RAND_bytes((unsigned char *)out, (int)len) != 1) {
    OPENSSL_cleanse(out, (size_t)len);
    return make_mbt_bytes(NULL, 0);
  }
  return out;
}

/*
 * AES-256-GCM encryption via OpenSSL EVP_aes_256_gcm().
 * Returns empty Bytes on error; on success returns:
 *   [0x01] || tag (16 bytes) || ciphertext (pt_len bytes)
 */
moonbit_bytes_t vault_native_aes_256_gcm_encrypt(
    moonbit_bytes_t key,
    int32_t key_len,
    moonbit_bytes_t iv,
    int32_t iv_len,
    moonbit_bytes_t aad,
    int32_t aad_len,
    moonbit_bytes_t plaintext,
    int32_t pt_len) {
  if (key_len != 32 || iv_len != 12 || aad_len < 0 || pt_len < 0) {
    return make_mbt_bytes(NULL, 0);
  }

  EVP_CIPHER_CTX *ctx = EVP_CIPHER_CTX_new();
  if (!ctx) {
    return make_mbt_bytes(NULL, 0);
  }

  uint8_t *ct_buf = NULL;
  if (pt_len > 0) {
    ct_buf = (uint8_t *)malloc((size_t)pt_len + 16);
    if (!ct_buf) {
      EVP_CIPHER_CTX_free(ctx);
      return make_mbt_bytes(NULL, 0);
    }
  }

  int ok = 0;
  int outlen = 0;
  int finlen = 0;
  int total_len = 0;
  uint8_t tag[16];
  memset(tag, 0, sizeof(tag));

  if (EVP_EncryptInit_ex(ctx, EVP_aes_256_gcm(), NULL, NULL, NULL) == 1 &&
      EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_SET_IVLEN, (int)iv_len, NULL) == 1 &&
      EVP_EncryptInit_ex(ctx, NULL, NULL, (const unsigned char *)key,
                         (const unsigned char *)iv) == 1) {
    int aad_ok = 1;
    if (aad_len > 0) {
      aad_ok = (EVP_EncryptUpdate(ctx, NULL, &outlen,
                                  (const unsigned char *)aad,
                                  (int)aad_len) == 1);
    }
    int pt_ok = 1;
    if (aad_ok && pt_len > 0) {
      pt_ok = (EVP_EncryptUpdate(ctx, ct_buf, &outlen,
                                 (const unsigned char *)plaintext,
                                 (int)pt_len) == 1);
      total_len = outlen;
    }
    if (aad_ok && pt_ok) {
      uint8_t dummy[16];
      uint8_t *fin_dst = ct_buf ? (ct_buf + total_len) : dummy;
      if (EVP_EncryptFinal_ex(ctx, fin_dst, &finlen) == 1) {
        total_len += finlen;
        if (EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_GET_TAG, 16, tag) == 1) {
          ok = 1;
        }
      }
    }
  }

  EVP_CIPHER_CTX_free(ctx);

  if (!ok) {
    if (ct_buf) {
      OPENSSL_cleanse(ct_buf, (size_t)pt_len + 16);
      free(ct_buf);
    }
    OPENSSL_cleanse(tag, sizeof(tag));
    return make_mbt_bytes(NULL, 0);
  }

  int32_t res_len = 1 + 16 + total_len;
  moonbit_bytes_t res = moonbit_make_bytes_raw(res_len);
  res[0] = 0x01;
  memcpy(res + 1, tag, 16);
  if (total_len > 0 && ct_buf) {
    memcpy(res + 17, ct_buf, (size_t)total_len);
  }

  if (ct_buf) {
    OPENSSL_cleanse(ct_buf, (size_t)pt_len + 16);
    free(ct_buf);
  }
  OPENSSL_cleanse(tag, sizeof(tag));
  return res;
}

/*
 * AES-256-GCM decryption via OpenSSL EVP_aes_256_gcm().
 * Returns empty Bytes on authentication/format failure; on success returns:
 *   [0x01] || plaintext (ct_len bytes)
 */
moonbit_bytes_t vault_native_aes_256_gcm_decrypt(
    moonbit_bytes_t key,
    int32_t key_len,
    moonbit_bytes_t iv,
    int32_t iv_len,
    moonbit_bytes_t aad,
    int32_t aad_len,
    moonbit_bytes_t tag,
    int32_t tag_len,
    moonbit_bytes_t ciphertext,
    int32_t ct_len) {
  if (key_len != 32 || iv_len != 12 || tag_len != 16 || aad_len < 0 || ct_len < 0) {
    return make_mbt_bytes(NULL, 0);
  }

  EVP_CIPHER_CTX *ctx = EVP_CIPHER_CTX_new();
  if (!ctx) {
    return make_mbt_bytes(NULL, 0);
  }

  uint8_t *pt_buf = NULL;
  if (ct_len > 0) {
    pt_buf = (uint8_t *)malloc((size_t)ct_len + 16);
    if (!pt_buf) {
      EVP_CIPHER_CTX_free(ctx);
      return make_mbt_bytes(NULL, 0);
    }
  }

  uint8_t tag_copy[16];
  memcpy(tag_copy, tag, 16);

  int ok = 0;
  int outlen = 0;
  int finlen = 0;
  int total_len = 0;

  if (EVP_DecryptInit_ex(ctx, EVP_aes_256_gcm(), NULL, NULL, NULL) == 1 &&
      EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_SET_IVLEN, (int)iv_len, NULL) == 1 &&
      EVP_DecryptInit_ex(ctx, NULL, NULL, (const unsigned char *)key,
                         (const unsigned char *)iv) == 1) {
    int aad_ok = 1;
    if (aad_len > 0) {
      aad_ok = (EVP_DecryptUpdate(ctx, NULL, &outlen,
                                  (const unsigned char *)aad,
                                  (int)aad_len) == 1);
    }
    int ct_ok = 1;
    if (aad_ok && ct_len > 0) {
      ct_ok = (EVP_DecryptUpdate(ctx, pt_buf, &outlen,
                                 (const unsigned char *)ciphertext,
                                 (int)ct_len) == 1);
      total_len = outlen;
    }
    if (aad_ok && ct_ok &&
        EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_SET_TAG, 16, tag_copy) == 1) {
      uint8_t dummy[16];
      uint8_t *fin_dst = pt_buf ? (pt_buf + total_len) : dummy;
      if (EVP_DecryptFinal_ex(ctx, fin_dst, &finlen) > 0) {
        total_len += finlen;
        ok = 1;
      }
    }
  }

  EVP_CIPHER_CTX_free(ctx);
  OPENSSL_cleanse(tag_copy, sizeof(tag_copy));

  if (!ok) {
    if (pt_buf) {
      OPENSSL_cleanse(pt_buf, (size_t)ct_len + 16);
      free(pt_buf);
    }
    return make_mbt_bytes(NULL, 0);
  }

  int32_t res_len = 1 + total_len;
  moonbit_bytes_t res = moonbit_make_bytes_raw(res_len);
  res[0] = 0x01;
  if (total_len > 0 && pt_buf) {
    memcpy(res + 1, pt_buf, (size_t)total_len);
  }

  if (pt_buf) {
    OPENSSL_cleanse(pt_buf, (size_t)ct_len + 16);
    free(pt_buf);
  }
  return res;
}

/* HMAC-SHA512 via OpenSSL EVP_sha512 (for RFC 6238 TOTP SHA512 URIs) */
moonbit_bytes_t vault_native_hmac_sha512(
    moonbit_bytes_t key,
    int32_t key_len,
    moonbit_bytes_t msg,
    int32_t msg_len) {
  if (key_len < 0 || msg_len < 0) {
    return make_mbt_bytes(NULL, 0);
  }
  unsigned char md[EVP_MAX_MD_SIZE];
  unsigned int md_len = 0;
  if (!HMAC(EVP_sha512(), (const void *)key, (int)key_len,
            (const unsigned char *)msg, (size_t)msg_len, md, &md_len)) {
    return make_mbt_bytes(NULL, 0);
  }
  moonbit_bytes_t out = make_mbt_bytes(md, (size_t)md_len);
  OPENSSL_cleanse(md, sizeof(md));
  return out;
}

/* Read small file (e.g. .master.key) synchronously; returns empty Bytes if missing/error */
moonbit_bytes_t vault_native_read_file(moonbit_bytes_t path_cstr) {
  const char *path = (const char *)path_cstr;
  if (!path || !*path) return make_mbt_bytes(NULL, 0);

  int fd = open(path, O_RDONLY);
  if (fd < 0) return make_mbt_bytes(NULL, 0);

  struct stat st;
  if (fstat(fd, &st) != 0 || st.st_size <= 0 || st.st_size > 65536) {
    close(fd);
    return make_mbt_bytes(NULL, 0);
  }

  size_t size = (size_t)st.st_size;
  uint8_t *buf = (uint8_t *)malloc(size);
  if (!buf) {
    close(fd);
    return make_mbt_bytes(NULL, 0);
  }

  size_t total = 0;
  while (total < size) {
    ssize_t n = read(fd, buf + total, size - total);
    if (n <= 0) break;
    total += (size_t)n;
  }
  close(fd);

  moonbit_bytes_t out = make_mbt_bytes(buf, total);
  OPENSSL_cleanse(buf, size);
  free(buf);
  return out;
}

/* Write file with 0600 permissions (creating parent dirs); returns 1 on success, 0 on failure */
int32_t vault_native_write_file_0600(
    moonbit_bytes_t path_cstr,
    moonbit_bytes_t content,
    int32_t content_len) {
  const char *path = (const char *)path_cstr;
  if (!path || !*path || content_len < 0) return 0;

  if (mkdir_p_parent(path) != 0) {
    return 0;
  }

  int fd = open(path, O_WRONLY | O_CREAT | O_TRUNC, 0600);
  if (fd < 0) return 0;

  int32_t ok = 1;
  size_t written = 0;
  size_t total = (size_t)content_len;
  while (written < total) {
    ssize_t n = write(fd, ((const uint8_t *)content) + written, total - written);
    if (n <= 0) {
      ok = 0;
      break;
    }
    written += (size_t)n;
  }

  (void)fchmod(fd, 0600);
  close(fd);
  return ok;
}
