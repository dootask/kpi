#define _GNU_SOURCE
#include <moonbit.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <zlib.h>

static moonbit_bytes_t make_mbt_bytes(const uint8_t *src, size_t len) {
  moonbit_bytes_t out = moonbit_make_bytes_raw((int32_t)len);
  if (len > 0 && src != NULL) {
    memcpy(out, src, len);
  }
  return out;
}

uint32_t crm_zlib_crc32(moonbit_bytes_t data, int32_t len) {
  if (data == NULL || len <= 0) {
    return (uint32_t)crc32(0L, Z_NULL, 0);
  }
  return (uint32_t)crc32(0L, (const Bytef *)data, (uInt)len);
}

/*
 * Raw DEFLATE compression (windowBits = -15) for ZIP entries.
 * Returns empty Bytes on error; on success returns [0x01] || compressed.
 */
moonbit_bytes_t crm_zlib_deflate_raw(
    moonbit_bytes_t src,
    int32_t src_len,
    int32_t level) {
  if (src_len < 0) {
    return make_mbt_bytes(NULL, 0);
  }
  z_stream strm;
  memset(&strm, 0, sizeof(strm));
  int lv = level;
  if (lv < 0 || lv > 9) {
    lv = 6;
  }
  if (deflateInit2(&strm, lv, Z_DEFLATED, -15, 8, Z_DEFAULT_STRATEGY) != Z_OK) {
    return make_mbt_bytes(NULL, 0);
  }

  size_t cap = (size_t)deflateBound(&strm, (uLong)src_len) + 64;
  uint8_t *buf = (uint8_t *)malloc(cap + 1);
  if (!buf) {
    deflateEnd(&strm);
    return make_mbt_bytes(NULL, 0);
  }
  buf[0] = 0x01;

  strm.next_in = (src_len > 0 && src != NULL) ? (Bytef *)src : Z_NULL;
  strm.avail_in = (uInt)src_len;
  strm.next_out = buf + 1;
  strm.avail_out = (uInt)cap;

  int rc = deflate(&strm, Z_FINISH);
  size_t produced = cap - (size_t)strm.avail_out;
  deflateEnd(&strm);

  if (rc != Z_STREAM_END) {
    free(buf);
    return make_mbt_bytes(NULL, 0);
  }

  moonbit_bytes_t out = make_mbt_bytes(buf, produced + 1);
  free(buf);
  return out;
}

/*
 * Raw INFLATE decompression (windowBits = -15) for ZIP entries.
 * Caps output size to max_out bytes to prevent zip bombs.
 * Returns empty Bytes on error; on success returns [0x01] || decompressed.
 */
moonbit_bytes_t crm_zlib_inflate_raw(
    moonbit_bytes_t src,
    int32_t src_len,
    int32_t max_out) {
  if (src_len < 0 || max_out <= 0) {
    return make_mbt_bytes(NULL, 0);
  }
  z_stream strm;
  memset(&strm, 0, sizeof(strm));
  if (inflateInit2(&strm, -15) != Z_OK) {
    return make_mbt_bytes(NULL, 0);
  }

  size_t limit = (size_t)max_out;
  size_t cap = (size_t)src_len * 2 + 1024;
  if (cap > limit) {
    cap = limit;
  }
  if (cap < 1024) {
    cap = 1024;
  }

  uint8_t *buf = (uint8_t *)malloc(cap + 1);
  if (!buf) {
    inflateEnd(&strm);
    return make_mbt_bytes(NULL, 0);
  }
  buf[0] = 0x01;

  strm.next_in = (src_len > 0 && src != NULL) ? (Bytef *)src : Z_NULL;
  strm.avail_in = (uInt)src_len;

  size_t total = 0;
  int rc = Z_OK;
  while (rc != Z_STREAM_END) {
    if (total == cap) {
      if (cap >= limit) {
        free(buf);
        inflateEnd(&strm);
        return make_mbt_bytes(NULL, 0);
      }
      size_t next_cap = cap * 2;
      if (next_cap > limit) {
        next_cap = limit;
      }
      uint8_t *nbuf = (uint8_t *)realloc(buf, next_cap + 1);
      if (!nbuf) {
        free(buf);
        inflateEnd(&strm);
        return make_mbt_bytes(NULL, 0);
      }
      buf = nbuf;
      cap = next_cap;
    }
    strm.next_out = buf + 1 + total;
    strm.avail_out = (uInt)(cap - total);
    rc = inflate(&strm, Z_NO_FLUSH);
    total = cap - (size_t)strm.avail_out;
    if (rc == Z_STREAM_END) {
      break;
    }
    if (rc != Z_OK && rc != Z_BUF_ERROR) {
      free(buf);
      inflateEnd(&strm);
      return make_mbt_bytes(NULL, 0);
    }
    if (rc == Z_BUF_ERROR && strm.avail_in == 0 && strm.avail_out > 0) {
      free(buf);
      inflateEnd(&strm);
      return make_mbt_bytes(NULL, 0);
    }
  }

  inflateEnd(&strm);
  moonbit_bytes_t out = make_mbt_bytes(buf, total + 1);
  free(buf);
  return out;
}

/*
 * Format local timestamp as YYYYMMDD-HHMMSS respecting TZ env var.
 */
moonbit_bytes_t crm_local_ts_suffix(int64_t unix_sec) {
  time_t t = (time_t)unix_sec;
  struct tm lt;
  tzset();
  if (localtime_r(&t, &lt) == NULL) {
    return make_mbt_bytes((const uint8_t *)"19700101-000000", 15);
  }
  char tmp[32];
  int n = snprintf(
      tmp,
      sizeof(tmp),
      "%04d%02d%02d-%02d%02d%02d",
      lt.tm_year + 1900,
      lt.tm_mon + 1,
      lt.tm_mday,
      lt.tm_hour,
      lt.tm_min,
      lt.tm_sec);
  if (n < 0) n = 0;
  return make_mbt_bytes((const uint8_t *)tmp, (size_t)n);
}

/*
 * Format local date+time as "YYYY-MM-DD HH:MM" respecting TZ env var.
 */
moonbit_bytes_t crm_local_hm_date(int64_t unix_sec) {
  time_t t = (time_t)unix_sec;
  struct tm lt;
  tzset();
  if (localtime_r(&t, &lt) == NULL) {
    return make_mbt_bytes((const uint8_t *)"1970-01-01 00:00", 16);
  }
  char tmp[32];
  int n = snprintf(
      tmp,
      sizeof(tmp),
      "%04d-%02d-%02d %02d:%02d",
      lt.tm_year + 1900,
      lt.tm_mon + 1,
      lt.tm_mday,
      lt.tm_hour,
      lt.tm_min);
  if (n < 0) n = 0;
  return make_mbt_bytes((const uint8_t *)tmp, (size_t)n);
}

/*
 * Stat regular file: returns 16 bytes (LE int64 size + LE int64 mtime_sec),
 * or empty Bytes if missing / not a regular file.
 */
moonbit_bytes_t crm_stat_info(moonbit_bytes_t path_cstr) {
  if (path_cstr == NULL) {
    return make_mbt_bytes(NULL, 0);
  }
  struct stat st;
  if (stat((const char *)path_cstr, &st) != 0 || !S_ISREG(st.st_mode)) {
    return make_mbt_bytes(NULL, 0);
  }
  uint8_t buf[16];
  uint64_t sz = (uint64_t)st.st_size;
  uint64_t mt = (uint64_t)st.st_mtime;
  for (int i = 0; i < 8; i++) {
    buf[i] = (uint8_t)((sz >> (i * 8)) & 0xFFU);
    buf[8 + i] = (uint8_t)((mt >> (i * 8)) & 0xFFU);
  }
  return make_mbt_bytes(buf, 16);
}

int32_t crm_rename_path(moonbit_bytes_t old_cstr, moonbit_bytes_t new_cstr) {
  if (old_cstr == NULL || new_cstr == NULL) {
    return -1;
  }
  return rename((const char *)old_cstr, (const char *)new_cstr) == 0 ? 0 : -1;
}
