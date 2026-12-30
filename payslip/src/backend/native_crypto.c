#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <moonbit.h>
#include <openssl/crypto.h>
#include <openssl/evp.h>
#include <openssl/rand.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <time.h>
#include <unistd.h>

static moonbit_bytes_t make_mbt_bytes(const uint8_t *src, size_t len) {
  moonbit_bytes_t out = moonbit_make_bytes_raw((int32_t)len);
  if (len > 0 && src != NULL) {
    memcpy(out, src, len);
  }
  return out;
}

/* CSPRNG via OpenSSL RAND_bytes */
moonbit_bytes_t payslip_native_rand_bytes(int32_t len) {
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
 * scrypt key derivation via OpenSSL EVP_PBE_scrypt.
 * Byte-for-byte identical to Node.js crypto.scryptSync(pw, salt, keylen)
 * when called with N=16384, r=8, p=1, maxmem=33554432 (32 MiB).
 */
moonbit_bytes_t payslip_native_scrypt(
    moonbit_bytes_t pass,
    int32_t pass_len,
    moonbit_bytes_t salt,
    int32_t salt_len,
    int64_t n,
    int64_t r,
    int64_t p,
    int64_t maxmem,
    int32_t keylen) {
  if (pass_len < 0 || salt_len < 0 || keylen <= 0 || keylen > 1024) {
    return make_mbt_bytes(NULL, 0);
  }
  if (n <= 0 || r <= 0 || p <= 0 || maxmem <= 0) {
    return make_mbt_bytes(NULL, 0);
  }
  const char *pass_ptr = pass_len > 0 ? (const char *)pass : "";
  const unsigned char *salt_ptr =
      salt_len > 0 ? (const unsigned char *)salt : (const unsigned char *)"";

  unsigned char *buf = (unsigned char *)malloc((size_t)keylen);
  if (!buf) {
    return make_mbt_bytes(NULL, 0);
  }
  int ok = EVP_PBE_scrypt(
      pass_ptr,
      (size_t)pass_len,
      salt_ptr,
      (size_t)salt_len,
      (uint64_t)n,
      (uint64_t)r,
      (uint64_t)p,
      (uint64_t)maxmem,
      buf,
      (size_t)keylen);
  if (ok != 1) {
    OPENSSL_cleanse(buf, (size_t)keylen);
    free(buf);
    return make_mbt_bytes(NULL, 0);
  }
  moonbit_bytes_t out = make_mbt_bytes(buf, (size_t)keylen);
  OPENSSL_cleanse(buf, (size_t)keylen);
  free(buf);
  return out;
}

/* Constant-time byte comparison via OpenSSL CRYPTO_memcmp */
int32_t payslip_native_memcmp(
    moonbit_bytes_t a,
    int32_t a_len,
    moonbit_bytes_t b,
    int32_t b_len) {
  if (a_len < 0 || b_len < 0 || a_len != b_len) {
    return 0;
  }
  if (a_len == 0) {
    return 1;
  }
  return CRYPTO_memcmp((const void *)a, (const void *)b, (size_t)a_len) == 0
             ? 1
             : 0;
}

/* File size in bytes, or -1 if missing/error */
int64_t payslip_native_file_size(moonbit_bytes_t path_cstr) {
  const char *path = (const char *)path_cstr;
  if (!path || !*path) return -1;
  struct stat st;
  if (stat(path, &st) != 0) return -1;
  return (int64_t)st.st_size;
}

/* File modification time in Unix milliseconds, or -1 if missing/error */
int64_t payslip_native_file_mtime_ms(moonbit_bytes_t path_cstr) {
  const char *path = (const char *)path_cstr;
  if (!path || !*path) return -1;
  struct stat st;
  if (stat(path, &st) != 0) return -1;
  return (int64_t)st.st_mtim.tv_sec * 1000LL +
         (int64_t)(st.st_mtim.tv_nsec / 1000000L);
}

/* Remove a file if present; returns 1 if removed or absent, 0 on error */
int32_t payslip_native_unlink(moonbit_bytes_t path_cstr) {
  const char *path = (const char *)path_cstr;
  if (!path || !*path) return 0;
  if (unlink(path) == 0 || errno == ENOENT) return 1;
  return 0;
}

/* Copy file from src to dst and fsync dst; returns 1 on success, 0 on failure */
int32_t payslip_native_copy_and_fsync(
    moonbit_bytes_t src_cstr,
    moonbit_bytes_t dst_cstr) {
  const char *src = (const char *)src_cstr;
  const char *dst = (const char *)dst_cstr;
  if (!src || !*src || !dst || !*dst) return 0;

  int in_fd = open(src, O_RDONLY);
  if (in_fd < 0) return 0;

  int out_fd = open(dst, O_WRONLY | O_CREAT | O_TRUNC, 0644);
  if (out_fd < 0) {
    close(in_fd);
    return 0;
  }

  uint8_t buf[65536];
  int ok = 1;
  while (1) {
    ssize_t n = read(in_fd, buf, sizeof(buf));
    if (n < 0) {
      if (errno == EINTR) continue;
      ok = 0;
      break;
    }
    if (n == 0) break;
    ssize_t off = 0;
    while (off < n) {
      ssize_t w = write(out_fd, buf + off, (size_t)(n - off));
      if (w < 0) {
        if (errno == EINTR) continue;
        ok = 0;
        break;
      }
      off += w;
    }
    if (!ok) break;
  }

  if (ok) {
    (void)fsync(out_fd);
  }
  close(out_fd);
  close(in_fd);
  return ok;
}

/* Format current local time (honoring TZ env var) as "YYYYMMDD-HHMMSS" */
moonbit_bytes_t payslip_native_local_ymdhms(void) {
  time_t now = time(NULL);
  struct tm tm_buf;
  if (!localtime_r(&now, &tm_buf)) {
    return make_mbt_bytes(NULL, 0);
  }
  char out[32];
  int n = snprintf(
      out,
      sizeof(out),
      "%04d%02d%02d-%02d%02d%02d",
      tm_buf.tm_year + 1900,
      tm_buf.tm_mon + 1,
      tm_buf.tm_mday,
      tm_buf.tm_hour,
      tm_buf.tm_min,
      tm_buf.tm_sec);
  if (n <= 0) return make_mbt_bytes(NULL, 0);
  return make_mbt_bytes((const uint8_t *)out, (size_t)n);
}

/* Return current local hour (0-23) honoring TZ env var */
int32_t payslip_native_local_hour(void) {
  time_t now = time(NULL);
  struct tm tm_buf;
  if (!localtime_r(&now, &tm_buf)) return -1;
  return (int32_t)tm_buf.tm_hour;
}

/* Return current local date string "YYYY-MM-DD" honoring TZ env var */
moonbit_bytes_t payslip_native_local_ymd(void) {
  time_t now = time(NULL);
  struct tm tm_buf;
  if (!localtime_r(&now, &tm_buf)) {
    return make_mbt_bytes(NULL, 0);
  }
  char out[16];
  int n = snprintf(
      out,
      sizeof(out),
      "%04d-%02d-%02d",
      tm_buf.tm_year + 1900,
      tm_buf.tm_mon + 1,
      tm_buf.tm_mday);
  if (n <= 0) return make_mbt_bytes(NULL, 0);
  return make_mbt_bytes((const uint8_t *)out, (size_t)n);
}
