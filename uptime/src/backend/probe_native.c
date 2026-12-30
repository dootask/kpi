#define _GNU_SOURCE
#include <arpa/inet.h>
#include <arpa/nameser.h>
#include <ctype.h>
#include <errno.h>
#include <fcntl.h>
#include <moonbit.h>
#include <netdb.h>
#include <netinet/in.h>
#include <openssl/asn1.h>
#include <openssl/bio.h>
#include <openssl/err.h>
#include <openssl/pem.h>
#include <openssl/ssl.h>
#include <openssl/x509.h>
#include <poll.h>
#include <pthread.h>
#include <resolv.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/types.h>
#include <time.h>
#include <unistd.h>

#define UPTIME_MAX_BODY_BYTES (256 * 1024)
#define UPTIME_MAX_HEADER_BYTES (64 * 1024)

static int64_t monotonic_ms(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (int64_t)ts.tv_sec * 1000LL + (int64_t)(ts.tv_nsec / 1000000LL);
}

static moonbit_bytes_t make_mbt_bytes(const char *src, size_t len) {
  moonbit_bytes_t out = moonbit_make_bytes_raw((int32_t)len);
  if (len > 0 && src != NULL) {
    memcpy(out, src, len);
  }
  return out;
}

typedef struct {
  char *data;
  size_t len;
  size_t cap;
} strbuf_t;

static void sb_init(strbuf_t *sb, size_t initial_cap) {
  sb->cap = initial_cap > 64 ? initial_cap : 64;
  sb->len = 0;
  sb->data = (char *)malloc(sb->cap);
  if (sb->data) {
    sb->data[0] = '\0';
  }
}

static void sb_free(strbuf_t *sb) {
  free(sb->data);
  sb->data = NULL;
  sb->len = 0;
  sb->cap = 0;
}

static void sb_reserve(strbuf_t *sb, size_t extra) {
  if (!sb->data) return;
  if (sb->len + extra + 1 <= sb->cap) return;
  size_t new_cap = sb->cap * 2;
  while (new_cap < sb->len + extra + 1) {
    new_cap *= 2;
  }
  char *next = (char *)realloc(sb->data, new_cap);
  if (!next) return;
  sb->data = next;
  sb->cap = new_cap;
}

static void sb_append_n(strbuf_t *sb, const char *s, size_t n) {
  if (!sb->data || !s || n == 0) return;
  sb_reserve(sb, n);
  if (sb->len + n + 1 > sb->cap) return;
  memcpy(sb->data + sb->len, s, n);
  sb->len += n;
  sb->data[sb->len] = '\0';
}

static void sb_append(strbuf_t *sb, const char *s) {
  if (s) sb_append_n(sb, s, strlen(s));
}

static void sb_append_json_str(strbuf_t *sb, const char *s, size_t len) {
  sb_append_n(sb, "\"", 1);
  if (s) {
    for (size_t i = 0; i < len; i++) {
      unsigned char c = (unsigned char)s[i];
      if (c == '"') {
        sb_append_n(sb, "\\\"", 2);
      } else if (c == '\\') {
        sb_append_n(sb, "\\\\", 2);
      } else if (c == '\b') {
        sb_append_n(sb, "\\b", 2);
      } else if (c == '\f') {
        sb_append_n(sb, "\\f", 2);
      } else if (c == '\n') {
        sb_append_n(sb, "\\n", 2);
      } else if (c == '\r') {
        sb_append_n(sb, "\\r", 2);
      } else if (c == '\t') {
        sb_append_n(sb, "\\t", 2);
      } else if (c < 0x20) {
        char esc[8];
        snprintf(esc, sizeof(esc), "\\u%04x", c);
        sb_append(sb, esc);
      } else {
        char ch = (char)c;
        sb_append_n(sb, &ch, 1);
      }
    }
  }
  sb_append_n(sb, "\"", 1);
}

static void sb_append_json_cstr(strbuf_t *sb, const char *s) {
  if (!s) {
    sb_append(sb, "\"\"");
  } else {
    sb_append_json_str(sb, s, strlen(s));
  }
}

/* ---------- SSRF IP validation on resolved sockaddr ---------- */

static bool is_always_blocked_ipv4_bytes(const uint8_t b[4]) {
  /* 169.254.0.0/16 link-local & cloud metadata (AWS/GCP/Azure) */
  if (b[0] == 169 && b[1] == 254) return true;
  /* 100.100.100.200 Alibaba Cloud metadata */
  if (b[0] == 100 && b[1] == 100 && b[2] == 100 && b[3] == 200) return true;
  /* 0.0.0.0/8 */
  if (b[0] == 0) return true;
  return false;
}

static bool is_private_ipv4_bytes(const uint8_t b[4]) {
  if (b[0] == 127) return true;                          /* 127.0.0.0/8 */
  if (b[0] == 10) return true;                           /* 10.0.0.0/8 */
  if (b[0] == 172 && b[1] >= 16 && b[1] <= 31) return true; /* 172.16.0.0/12 */
  if (b[0] == 192 && b[1] == 168) return true;           /* 192.168.0.0/16 */
  if (b[0] == 100 && b[1] >= 64 && b[1] <= 127) return true; /* CGNAT */
  return false;
}

static bool check_sockaddr_ssrf(const struct sockaddr *sa, bool allow_private,
                                char *ip_out, size_t ip_cap, char *err_out,
                                size_t err_cap) {
  if (sa->sa_family == AF_INET) {
    const struct sockaddr_in *sin = (const struct sockaddr_in *)sa;
    uint8_t b[4];
    memcpy(b, &sin->sin_addr, 4);
    inet_ntop(AF_INET, &sin->sin_addr, ip_out, (socklen_t)ip_cap);
    if (is_always_blocked_ipv4_bytes(b)) {
      snprintf(err_out, err_cap,
               "SSRF 安全策略拦截：目标解析到受限云元数据/链路本地地址 (%s)",
               ip_out);
      return false;
    }
    if (!allow_private && is_private_ipv4_bytes(b)) {
      snprintf(err_out, err_cap,
               "当前已禁用内网探测，目标解析到私网地址 (%s)", ip_out);
      return false;
    }
    return true;
  }
  if (sa->sa_family == AF_INET6) {
    const struct sockaddr_in6 *sin6 = (const struct sockaddr_in6 *)sa;
    const uint8_t *b = sin6->sin6_addr.s6_addr;
    inet_ntop(AF_INET6, &sin6->sin6_addr, ip_out, (socklen_t)ip_cap);

    /* IPv4-mapped IPv6 ::ffff:a.b.c.d */
    static const uint8_t v4_prefix[12] = {0, 0, 0, 0, 0, 0,
                                          0, 0, 0, 0, 0xff, 0xff};
    if (memcmp(b, v4_prefix, 12) == 0) {
      if (is_always_blocked_ipv4_bytes(b + 12)) {
        snprintf(err_out, err_cap,
                 "SSRF 安全策略拦截：目标解析到受限云元数据地址 (%s)", ip_out);
        return false;
      }
      if (!allow_private && is_private_ipv4_bytes(b + 12)) {
        snprintf(err_out, err_cap,
                 "当前已禁用内网探测，目标解析到私网地址 (%s)", ip_out);
        return false;
      }
      return true;
    }

    /* fe80::/10 link-local */
    if (b[0] == 0xfe && (b[1] & 0xc0) == 0x80) {
      snprintf(err_out, err_cap,
               "SSRF 安全策略拦截：禁止探测链路本地 IPv6 地址 (%s)", ip_out);
      return false;
    }
    /* AWS IMDSv2 fd00:ec2::/32 */
    if (b[0] == 0xfd && b[1] == 0x00 && b[2] == 0x0e && b[3] == 0xc2) {
      snprintf(err_out, err_cap,
               "SSRF 安全策略拦截：禁止探测云元数据 IPv6 地址 (%s)", ip_out);
      return false;
    }
    if (!allow_private) {
      /* :: or ::1 */
      bool all_zero = true;
      for (int i = 0; i < 15; i++) {
        if (b[i] != 0) {
          all_zero = false;
          break;
        }
      }
      if (all_zero && (b[15] == 0 || b[15] == 1)) {
        snprintf(err_out, err_cap,
                 "当前已禁用内网探测，禁止访问回环 IPv6 地址 (%s)", ip_out);
        return false;
      }
      /* fc00::/7 ULA */
      if ((b[0] & 0xfe) == 0xfc) {
        snprintf(err_out, err_cap,
                 "当前已禁用内网探测，禁止访问私网 IPv6 地址 (%s)", ip_out);
        return false;
      }
    }
    return true;
  }
  snprintf(err_out, err_cap, "不支持的网络地址族");
  return false;
}

static bool is_ip_literal(const char *host) {
  struct in_addr a4;
  struct in6_addr a6;
  if (inet_pton(AF_INET, host, &a4) == 1) return true;
  if (inet_pton(AF_INET6, host, &a6) == 1) return true;
  return false;
}

/* ---------- Non-blocking TCP connect with timeout ---------- */

static int connect_with_timeout(const char *host, int port, int timeout_ms,
                                bool allow_private, char *resolved_ip,
                                size_t ip_cap, bool *ssrf_blocked,
                                char *err_buf, size_t err_cap) {
  *ssrf_blocked = false;
  resolved_ip[0] = '\0';
  err_buf[0] = '\0';

  struct addrinfo hints;
  memset(&hints, 0, sizeof(hints));
  hints.ai_socktype = SOCK_STREAM;
  hints.ai_family = AF_UNSPEC;

  char port_str[16];
  snprintf(port_str, sizeof(port_str), "%d", port);

  struct addrinfo *res = NULL;
  int gai = getaddrinfo(host, port_str, &hints, &res);
  if (gai != 0 || !res) {
    snprintf(err_buf, err_cap, "DNS 解析失败：%s", gai_strerror(gai));
    return -1;
  }

  /* First verify EVERY resolved address against SSRF rules */
  for (struct addrinfo *p = res; p != NULL; p = p->ai_next) {
    char tmp_ip[INET6_ADDRSTRLEN] = {0};
    if (!check_sockaddr_ssrf(p->ai_addr, allow_private, tmp_ip, sizeof(tmp_ip),
                             err_buf, err_cap)) {
      *ssrf_blocked = true;
      freeaddrinfo(res);
      return -1;
    }
  }

  int64_t deadline = monotonic_ms() + timeout_ms;
  int connected_fd = -1;

  for (struct addrinfo *p = res; p != NULL; p = p->ai_next) {
    int64_t rem = deadline - monotonic_ms();
    if (rem <= 0) {
      snprintf(err_buf, err_cap, "连接超时（>%dms）", timeout_ms);
      break;
    }

    int fd = socket(p->ai_family, p->ai_socktype, p->ai_protocol);
    if (fd < 0) {
      snprintf(err_buf, err_cap, "创建 Socket 失败：%s", strerror(errno));
      continue;
    }

    int flags = fcntl(fd, F_GETFL, 0);
    if (flags >= 0) {
      fcntl(fd, F_SETFL, flags | O_NONBLOCK);
    }

    int rc = connect(fd, p->ai_addr, p->ai_addrlen);
    if (rc == 0) {
      connected_fd = fd;
      check_sockaddr_ssrf(p->ai_addr, allow_private, resolved_ip, ip_cap,
                          err_buf, err_cap);
      break;
    }

    if (errno == EINPROGRESS) {
      struct pollfd pfd;
      pfd.fd = fd;
      pfd.events = POLLOUT;
      pfd.revents = 0;
      int prc = poll(&pfd, 1, (int)rem);
      if (prc > 0) {
        int so_err = 0;
        socklen_t len = sizeof(so_err);
        if (getsockopt(fd, SOL_SOCKET, SO_ERROR, &so_err, &len) == 0 &&
            so_err == 0) {
          connected_fd = fd;
          check_sockaddr_ssrf(p->ai_addr, allow_private, resolved_ip, ip_cap,
                              err_buf, err_cap);
          break;
        } else {
          snprintf(err_buf, err_cap, "连接失败：%s",
                   strerror(so_err ? so_err : ECONNREFUSED));
        }
      } else if (prc == 0) {
        snprintf(err_buf, err_cap, "连接超时（>%dms）", timeout_ms);
      } else {
        snprintf(err_buf, err_cap, "连接等待失败：%s", strerror(errno));
      }
    } else {
      snprintf(err_buf, err_cap, "连接失败：%s", strerror(errno));
    }

    close(fd);
  }

  freeaddrinfo(res);
  return connected_fd;
}

/* ---------- OpenSSL X.509 Certificate Extraction ---------- */

typedef struct {
  bool valid;
  int64_t days_remaining;
  int64_t expires_epoch;
  char expires_iso[32];
  char issuer[256];
  char subject[256];
} cert_info_t;

static void extract_x509_info(X509 *cert, int64_t now_epoch, cert_info_t *out) {
  memset(out, 0, sizeof(*out));
  if (!cert) return;

  const ASN1_TIME *not_after = X509_get0_notAfter(cert);
  if (not_after) {
    struct tm tm_utc;
    memset(&tm_utc, 0, sizeof(tm_utc));
    if (ASN1_TIME_to_tm(not_after, &tm_utc) == 1) {
      time_t exp = timegm(&tm_utc);
      if (exp != (time_t)-1) {
        out->valid = true;
        out->expires_epoch = (int64_t)exp;
        int64_t diff = out->expires_epoch - now_epoch;
        if (diff >= 0) {
          out->days_remaining = diff / 86400LL;
        } else {
          out->days_remaining = -((-diff + 86399LL) / 86400LL);
        }
        snprintf(out->expires_iso, sizeof(out->expires_iso),
                 "%04d-%02d-%02dT%02d:%02d:%02d.000Z", tm_utc.tm_year + 1900,
                 tm_utc.tm_mon + 1, tm_utc.tm_mday, tm_utc.tm_hour,
                 tm_utc.tm_min, tm_utc.tm_sec);
      }
    }
  }

  X509_NAME *issuer = X509_get_issuer_name(cert);
  if (issuer) {
    int n = X509_NAME_get_text_by_NID(issuer, NID_organizationName, out->issuer,
                                      (int)sizeof(out->issuer));
    if (n <= 0) {
      X509_NAME_get_text_by_NID(issuer, NID_commonName, out->issuer,
                                (int)sizeof(out->issuer));
    }
  }

  X509_NAME *subject = X509_get_subject_name(cert);
  if (subject) {
    int n = X509_NAME_get_text_by_NID(subject, NID_commonName, out->subject,
                                      (int)sizeof(out->subject));
    if (n <= 0) {
      X509_NAME_get_text_by_NID(subject, NID_organizationName, out->subject,
                                (int)sizeof(out->subject));
    }
  }
}

/* ---------- Non-blocking I/O helpers (plain TCP + OpenSSL) ---------- */

static int poll_fd_rw(int fd, short events, int64_t deadline) {
  int64_t rem = deadline - monotonic_ms();
  if (rem <= 0) return 0;
  struct pollfd pfd;
  pfd.fd = fd;
  pfd.events = events;
  pfd.revents = 0;
  return poll(&pfd, 1, (int)rem);
}

static bool ssl_handshake_timeout(SSL *ssl, int fd, int64_t deadline,
                                  char *err_buf, size_t err_cap) {
  while (true) {
    int rc = SSL_connect(ssl);
    if (rc == 1) return true;
    int ssl_err = SSL_get_error(ssl, rc);
    if (ssl_err == SSL_ERROR_WANT_READ) {
      int prc = poll_fd_rw(fd, POLLIN, deadline);
      if (prc <= 0) {
        snprintf(err_buf, err_cap,
                 prc == 0 ? "TLS 握手超时" : "TLS 握手等待读取失败");
        return false;
      }
    } else if (ssl_err == SSL_ERROR_WANT_WRITE) {
      int prc = poll_fd_rw(fd, POLLOUT, deadline);
      if (prc <= 0) {
        snprintf(err_buf, err_cap,
                 prc == 0 ? "TLS 握手超时" : "TLS 握手等待写入失败");
        return false;
      }
    } else {
      unsigned long e = ERR_get_error();
      if (e != 0) {
        char ossl_msg[192] = {0};
        ERR_error_string_n(e, ossl_msg, sizeof(ossl_msg));
        snprintf(err_buf, err_cap, "TLS 握手失败：%s", ossl_msg);
      } else {
        long vr = SSL_get_verify_result(ssl);
        if (vr != X509_V_OK) {
          snprintf(err_buf, err_cap, "TLS 证书校验失败：%s",
                   X509_verify_cert_error_string(vr));
        } else {
          snprintf(err_buf, err_cap, "TLS 握手失败 (code=%d)", ssl_err);
        }
      }
      return false;
    }
  }
}

static bool write_all_timeout(int fd, SSL *ssl, const char *buf, size_t len,
                              int64_t deadline, char *err_buf, size_t err_cap) {
  size_t off = 0;
  while (off < len) {
    if (ssl) {
      int n = SSL_write(ssl, buf + off, (int)(len - off));
      if (n > 0) {
        off += (size_t)n;
        continue;
      }
      int ssl_err = SSL_get_error(ssl, n);
      if (ssl_err == SSL_ERROR_WANT_WRITE || ssl_err == SSL_ERROR_WANT_READ) {
        short ev = (ssl_err == SSL_ERROR_WANT_READ) ? POLLIN : POLLOUT;
        int prc = poll_fd_rw(fd, ev, deadline);
        if (prc <= 0) {
          snprintf(err_buf, err_cap, "发送请求超时");
          return false;
        }
      } else {
        snprintf(err_buf, err_cap, "TLS 发送请求失败");
        return false;
      }
    } else {
      ssize_t n = send(fd, buf + off, len - off, MSG_NOSIGNAL);
      if (n > 0) {
        off += (size_t)n;
        continue;
      }
      if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR)) {
        int prc = poll_fd_rw(fd, POLLOUT, deadline);
        if (prc <= 0) {
          snprintf(err_buf, err_cap, "发送请求超时");
          return false;
        }
      } else {
        snprintf(err_buf, err_cap, "发送请求失败：%s", strerror(errno));
        return false;
      }
    }
  }
  return true;
}

static ssize_t read_some_timeout(int fd, SSL *ssl, char *buf, size_t cap,
                                 int64_t deadline, bool *timed_out,
                                 char *err_buf, size_t err_cap) {
  *timed_out = false;
  while (true) {
    if (ssl) {
      int n = SSL_read(ssl, buf, (int)cap);
      if (n > 0) return n;
      int ssl_err = SSL_get_error(ssl, n);
      if (ssl_err == SSL_ERROR_ZERO_RETURN) return 0;
      if (ssl_err == SSL_ERROR_WANT_READ || ssl_err == SSL_ERROR_WANT_WRITE) {
        short ev = (ssl_err == SSL_ERROR_WANT_WRITE) ? POLLOUT : POLLIN;
        int prc = poll_fd_rw(fd, ev, deadline);
        if (prc == 0) {
          *timed_out = true;
          return -1;
        }
        if (prc < 0) {
          snprintf(err_buf, err_cap, "TLS 读取失败");
          return -1;
        }
      } else {
        if (n == 0) return 0;
        snprintf(err_buf, err_cap, "TLS 读取响应失败");
        return -1;
      }
    } else {
      ssize_t n = recv(fd, buf, cap, 0);
      if (n >= 0) return n;
      if (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR) {
        int prc = poll_fd_rw(fd, POLLIN, deadline);
        if (prc == 0) {
          *timed_out = true;
          return -1;
        }
        if (prc < 0) {
          snprintf(err_buf, err_cap, "读取响应失败：%s", strerror(errno));
          return -1;
        }
      } else {
        snprintf(err_buf, err_cap, "读取响应失败：%s", strerror(errno));
        return -1;
      }
    }
  }
}

/* ---------- Exported FFI: TCP Probe ---------- */

/* ---------- Internal C helpers returning heap strbuf (shared by sync & async pthread jobs) ---------- */

static void run_probe_tcp_sb(const char *host, int32_t port, int32_t timeout_ms,
                             int32_t allow_private, strbuf_t *sb) {
  if (timeout_ms < 500) timeout_ms = 500;
  if (timeout_ms > 30000) timeout_ms = 30000;

  int64_t start = monotonic_ms();
  char ip[INET6_ADDRSTRLEN] = {0};
  char err[256] = {0};
  bool ssrf_blocked = false;

  int fd = connect_with_timeout(host, (int)port, (int)timeout_ms,
                                allow_private != 0, ip, sizeof(ip),
                                &ssrf_blocked, err, sizeof(err));
  int64_t latency = monotonic_ms() - start;
  if (latency < 1) latency = 1;

  bool ok = (fd >= 0);
  if (fd >= 0) close(fd);

  sb_init(sb, 256);
  char numbuf[64];
  sb_append(sb, "{\"ok\":");
  sb_append(sb, ok ? "true" : "false");
  sb_append(sb, ",\"latencyMs\":");
  snprintf(numbuf, sizeof(numbuf), "%lld", (long long)latency);
  sb_append(sb, numbuf);
  sb_append(sb, ",\"ip\":");
  sb_append_json_cstr(sb, ip);
  sb_append(sb, ",\"ssrfBlocked\":");
  sb_append(sb, ssrf_blocked ? "true" : "false");
  sb_append(sb, ",\"error\":");
  sb_append_json_cstr(sb, err);
  sb_append(sb, "}");
}

MOONBIT_FFI_EXPORT
moonbit_bytes_t uptime_native_probe_tcp(moonbit_bytes_t host_b, int32_t port,
                                        int32_t timeout_ms,
                                        int32_t allow_private) {
  strbuf_t sb;
  run_probe_tcp_sb((const char *)host_b, port, timeout_ms, allow_private, &sb);
  moonbit_bytes_t res = make_mbt_bytes(sb.data, sb.len);
  sb_free(&sb);
  return res;
}

/* ---------- Exported FFI: HTTP/HTTPS + OpenSSL TLS Cert Probe ---------- */

static const char *find_header_end(const char *buf, size_t len) {
  if (len < 4) return NULL;
  for (size_t i = 0; i + 3 < len; i++) {
    if (buf[i] == '\r' && buf[i + 1] == '\n' && buf[i + 2] == '\r' &&
        buf[i + 3] == '\n') {
      return buf + i + 4;
    }
  }
  return NULL;
}

static void extract_location_header(const char *hdr, size_t hdr_len,
                                    char *loc_out, size_t loc_cap) {
  loc_out[0] = '\0';
  const char *p = hdr;
  const char *end = hdr + hdr_len;
  while (p < end) {
    const char *line_end = p;
    while (line_end < end && *line_end != '\n') line_end++;
    size_t line_len = (size_t)(line_end - p);
    if (line_len > 0 && p[line_len - 1] == '\r') line_len--;
    if (line_len >= 9 && strncasecmp(p, "location:", 9) == 0) {
      const char *val = p + 9;
      const char *val_end = p + line_len;
      while (val < val_end && (*val == ' ' || *val == '\t')) val++;
      size_t vlen = (size_t)(val_end - val);
      if (vlen >= loc_cap) vlen = loc_cap - 1;
      memcpy(loc_out, val, vlen);
      loc_out[vlen] = '\0';
      return;
    }
    p = (line_end < end) ? (line_end + 1) : end;
  }
}

static int64_t extract_content_length_header(const char *hdr, size_t hdr_len) {
  const char *p = hdr;
  const char *end = hdr + hdr_len;
  while (p < end) {
    const char *line_end = p;
    while (line_end < end && *line_end != '\n') line_end++;
    size_t line_len = (size_t)(line_end - p);
    if (line_len > 0 && p[line_len - 1] == '\r') line_len--;
    if (line_len >= 15 && strncasecmp(p, "content-length:", 15) == 0) {
      const char *val = p + 15;
      while (val < p + line_len && (*val == ' ' || *val == '\t')) val++;
      return (int64_t)strtoll(val, NULL, 10);
    }
    p = (line_end < end) ? (line_end + 1) : end;
  }
  return -1;
}

static bool has_chunked_encoding_header(const char *hdr, size_t hdr_len) {
  const char *p = hdr;
  const char *end = hdr + hdr_len;
  while (p < end) {
    const char *line_end = p;
    while (line_end < end && *line_end != '\n') line_end++;
    size_t line_len = (size_t)(line_end - p);
    if (line_len > 0 && p[line_len - 1] == '\r') line_len--;
    if (line_len >= 18 && strncasecmp(p, "transfer-encoding:", 18) == 0) {
      const char *val = p + 18;
      size_t vlen = line_len - 18;
      for (size_t i = 0; i + 7 <= vlen; i++) {
        if (strncasecmp(val + i, "chunked", 7) == 0) return true;
      }
    }
    p = (line_end < end) ? (line_end + 1) : end;
  }
  return false;
}

static bool ends_with_chunked_eof(const char *buf, size_t len) {
  if (len >= 5 && memcmp(buf + len - 5, "0\r\n\r\n", 5) == 0) return true;
  return false;
}

static void run_probe_http_sb(int32_t is_https, const char *host, int32_t port,
                              const char *path, const char *method,
                              const char *extra_headers, int32_t timeout_ms,
                              int32_t allow_private, int32_t need_body,
                              int32_t verify_tls, strbuf_t *out) {
  if (timeout_ms < 500) timeout_ms = 500;
  if (timeout_ms > 30000) timeout_ms = 30000;
  if (!path || path[0] == '\0') path = "/";
  if (!method || method[0] == '\0') method = "GET";

  int64_t start = monotonic_ms();
  int64_t deadline = start + timeout_ms;
  char ip[INET6_ADDRSTRLEN] = {0};
  char err[256] = {0};
  bool ssrf_blocked = false;
  cert_info_t cert_info;
  memset(&cert_info, 0, sizeof(cert_info));

  int status_code = 0;
  char location[1024] = {0};
  strbuf_t body_sb;
  sb_init(&body_sb, 256);

  int fd = connect_with_timeout(host, (int)port, (int)timeout_ms,
                                allow_private != 0, ip, sizeof(ip),
                                &ssrf_blocked, err, sizeof(err));

  SSL_CTX *ctx = NULL;
  SSL *ssl = NULL;
  bool ok = false;

  if (fd >= 0) {
    bool tls_ok = true;
    if (is_https != 0) {
      ctx = SSL_CTX_new(TLS_client_method());
      if (!ctx) {
        snprintf(err, sizeof(err), "初始化 OpenSSL SSL_CTX 失败");
        tls_ok = false;
      } else {
        SSL_CTX_set_default_verify_paths(ctx);
        if (verify_tls != 0) {
          SSL_CTX_set_verify(ctx, SSL_VERIFY_PEER, NULL);
        } else {
          SSL_CTX_set_verify(ctx, SSL_VERIFY_NONE, NULL);
        }
        ssl = SSL_new(ctx);
        if (!ssl) {
          snprintf(err, sizeof(err), "创建 OpenSSL SSL 对象失败");
          tls_ok = false;
        } else {
          SSL_set_fd(ssl, fd);
          if (!is_ip_literal(host)) {
            SSL_set_tlsext_host_name(ssl, host);
            if (verify_tls != 0) {
              SSL_set1_host(ssl, host);
            }
          }
          if (!ssl_handshake_timeout(ssl, fd, deadline, err, sizeof(err))) {
            tls_ok = false;
          } else {
            X509 *peer = SSL_get_peer_certificate(ssl);
            if (peer) {
              extract_x509_info(peer, (int64_t)time(NULL), &cert_info);
              X509_free(peer);
            }
          }
        }
      }
    }

    if (tls_ok) {
      strbuf_t req_sb;
      sb_init(&req_sb, 512);
      sb_append(&req_sb, method);
      sb_append(&req_sb, " ");
      sb_append(&req_sb, path);
      sb_append(&req_sb, " HTTP/1.1\r\nHost: ");
      bool is_v6 = strchr(host, ':') != NULL;
      if (is_v6) sb_append(&req_sb, "[");
      sb_append(&req_sb, host);
      if (is_v6) sb_append(&req_sb, "]");
      bool default_port =
          (is_https != 0 && port == 443) || (is_https == 0 && port == 80);
      if (!default_port) {
        char pbuf[16];
        snprintf(pbuf, sizeof(pbuf), ":%d", (int)port);
        sb_append(&req_sb, pbuf);
      }
      sb_append(&req_sb,
                "\r\nUser-Agent: Uptime-Prober/0.1.1\r\n"
                "Accept: */*\r\n"
                "Accept-Encoding: identity\r\n"
                "Connection: close\r\n");
      if (extra_headers && extra_headers[0] != '\0') {
        sb_append(&req_sb, extra_headers);
      }
      sb_append(&req_sb, "\r\n");

      if (write_all_timeout(fd, ssl, req_sb.data, req_sb.len, deadline, err,
                            sizeof(err))) {
        strbuf_t resp_sb;
        sb_init(&resp_sb, 4096);
        char chunk[4096];
        bool headers_parsed = false;
        size_t header_bytes = 0;
        int64_t content_length = -1;
        bool is_chunked = false;

        while (true) {
          bool timed_out = false;
          ssize_t n = read_some_timeout(fd, ssl, chunk, sizeof(chunk), deadline,
                                        &timed_out, err, sizeof(err));
          if (n > 0) {
            if (!headers_parsed) {
              sb_append_n(&resp_sb, chunk, (size_t)n);
              const char *hend = find_header_end(resp_sb.data, resp_sb.len);
              if (hend != NULL) {
                headers_parsed = true;
                header_bytes = (size_t)(hend - resp_sb.data);
                const char *sp = strchr(resp_sb.data, ' ');
                if (sp && sp < hend) {
                  status_code = atoi(sp + 1);
                }
                extract_location_header(resp_sb.data, header_bytes, location,
                                        sizeof(location));
                content_length =
                    extract_content_length_header(resp_sb.data, header_bytes);
                is_chunked =
                    has_chunked_encoding_header(resp_sb.data, header_bytes);
                size_t extra_body = resp_sb.len - header_bytes;
                if (need_body != 0 && extra_body > 0) {
                  size_t take = extra_body > UPTIME_MAX_BODY_BYTES
                                    ? UPTIME_MAX_BODY_BYTES
                                    : extra_body;
                  sb_append_n(&body_sb, hend, take);
                }
                if (need_body == 0 ||
                    strcasecmp(method, "HEAD") == 0 ||
                    (status_code >= 300 && status_code < 400 &&
                     location[0] != '\0') ||
                    (content_length >= 0 &&
                     (int64_t)body_sb.len >= content_length) ||
                    (is_chunked &&
                     ends_with_chunked_eof(body_sb.data, body_sb.len))) {
                  break;
                }
              } else if (resp_sb.len > UPTIME_MAX_HEADER_BYTES) {
                snprintf(err, sizeof(err), "HTTP 响应头过大");
                break;
              }
            } else {
              if (body_sb.len < UPTIME_MAX_BODY_BYTES) {
                size_t remain = UPTIME_MAX_BODY_BYTES - body_sb.len;
                size_t take = (size_t)n > remain ? remain : (size_t)n;
                sb_append_n(&body_sb, chunk, take);
              }
              if (body_sb.len >= UPTIME_MAX_BODY_BYTES ||
                  (content_length >= 0 &&
                   (int64_t)body_sb.len >= content_length) ||
                  (is_chunked &&
                   ends_with_chunked_eof(body_sb.data, body_sb.len))) {
                break;
              }
            }
          } else if (n == 0) {
            break;
          } else {
            if (timed_out) {
              if (headers_parsed && status_code > 0) {
                break;
              }
              snprintf(err, sizeof(err), "HTTP 请求超时（>%dms）",
                       (int)timeout_ms);
            }
            break;
          }
        }

        if (headers_parsed && status_code > 0) {
          ok = true;
        } else if (err[0] == '\0') {
          snprintf(err, sizeof(err), "未收到有效的 HTTP 响应");
        }
        sb_free(&resp_sb);
      }
      sb_free(&req_sb);
    }
  }

  if (ssl) {
    SSL_shutdown(ssl);
    SSL_free(ssl);
  }
  if (ctx) SSL_CTX_free(ctx);
  if (fd >= 0) close(fd);

  int64_t latency = monotonic_ms() - start;
  if (latency < 1) latency = 1;

  sb_init(out, 512 + body_sb.len);
  char numbuf[64];

  sb_append(out, "{\"ok\":");
  sb_append(out, ok ? "true" : "false");
  sb_append(out, ",\"latencyMs\":");
  snprintf(numbuf, sizeof(numbuf), "%lld", (long long)latency);
  sb_append(out, numbuf);
  sb_append(out, ",\"statusCode\":");
  if (status_code > 0) {
    snprintf(numbuf, sizeof(numbuf), "%d", status_code);
    sb_append(out, numbuf);
  } else {
    sb_append(out, "null");
  }
  sb_append(out, ",\"ip\":");
  sb_append_json_cstr(out, ip);
  sb_append(out, ",\"location\":");
  sb_append_json_cstr(out, location);
  sb_append(out, ",\"body\":");
  sb_append_json_str(out, body_sb.data, body_sb.len);
  sb_append(out, ",\"ssrfBlocked\":");
  sb_append(out, ssrf_blocked ? "true" : "false");
  sb_append(out, ",\"error\":");
  sb_append_json_cstr(out, err);

  if (cert_info.valid) {
    sb_append(out, ",\"sslDaysRemaining\":");
    snprintf(numbuf, sizeof(numbuf), "%lld",
             (long long)cert_info.days_remaining);
    sb_append(out, numbuf);
    sb_append(out, ",\"sslExpiresAt\":");
    sb_append_json_cstr(out, cert_info.expires_iso);
    sb_append(out, ",\"sslIssuer\":");
    if (cert_info.issuer[0] != '\0') {
      sb_append_json_cstr(out, cert_info.issuer);
    } else {
      sb_append(out, "null");
    }
    sb_append(out, ",\"sslSubject\":");
    if (cert_info.subject[0] != '\0') {
      sb_append_json_cstr(out, cert_info.subject);
    } else {
      sb_append(out, "null");
    }
  } else {
    sb_append(out,
              ",\"sslDaysRemaining\":null,\"sslExpiresAt\":null,"
              "\"sslIssuer\":null,\"sslSubject\":null");
  }
  sb_append(out, "}");
  sb_free(&body_sb);
}

MOONBIT_FFI_EXPORT
moonbit_bytes_t uptime_native_probe_http(
    int32_t is_https, moonbit_bytes_t host_b, int32_t port,
    moonbit_bytes_t path_b, moonbit_bytes_t method_b,
    moonbit_bytes_t extra_headers_b, int32_t timeout_ms, int32_t allow_private,
    int32_t need_body, int32_t verify_tls) {
  strbuf_t out;
  run_probe_http_sb(is_https, (const char *)host_b, port, (const char *)path_b,
                    (const char *)method_b, (const char *)extra_headers_b,
                    timeout_ms, allow_private, need_body, verify_tls, &out);
  moonbit_bytes_t res = make_mbt_bytes(out.data, out.len);
  sb_free(&out);
  return res;
}

/* ---------- Exported FFI: DNS Probe (A / AAAA / CNAME / TXT / MX) ---------- */

static int skip_dns_name(const unsigned char *buf, int len, int pos) {
  int jumps = 0;
  while (pos < len && jumps < 64) {
    unsigned char c = buf[pos];
    if (c == 0) return pos + 1;
    if ((c & 0xC0) == 0xC0) {
      if (pos + 2 > len) return -1;
      return pos + 2;
    }
    pos += 1 + (int)c;
    jumps++;
  }
  return -1;
}

static int parse_dns_rr_records(const unsigned char *ans, int ans_len,
                                int qtype, strbuf_t *arr_sb) {
  if (ans_len < 12) return 0;
  int qdcount = (ans[4] << 8) | ans[5];
  int ancount = (ans[6] << 8) | ans[7];
  int pos = 12;

  for (int i = 0; i < qdcount; i++) {
    pos = skip_dns_name(ans, ans_len, pos);
    if (pos < 0 || pos + 4 > ans_len) return 0;
    pos += 4; /* QTYPE + QCLASS */
  }

  int added = 0;
  for (int i = 0; i < ancount; i++) {
    pos = skip_dns_name(ans, ans_len, pos);
    if (pos < 0 || pos + 10 > ans_len) break;
    int rtype = (ans[pos] << 8) | ans[pos + 1];
    int rdlen = (ans[pos + 8] << 8) | ans[pos + 9];
    pos += 10;
    if (pos + rdlen > ans_len) break;

    const unsigned char *rdata = ans + pos;
    pos += rdlen;

    if (rtype != qtype) continue;

    char val[512] = {0};
    if (qtype == ns_t_cname) {
      if (dn_expand(ans, ans + ans_len, rdata, val, (int)sizeof(val)) >= 0) {
        if (added > 0) sb_append(arr_sb, ",");
        sb_append_json_cstr(arr_sb, val);
        added++;
      }
    } else if (qtype == ns_t_mx && rdlen >= 3) {
      int pref = (rdata[0] << 8) | rdata[1];
      char exch[384] = {0};
      if (dn_expand(ans, ans + ans_len, rdata + 2, exch, (int)sizeof(exch)) >= 0) {
        snprintf(val, sizeof(val), "%d %s", pref, exch);
        if (added > 0) sb_append(arr_sb, ",");
        sb_append_json_cstr(arr_sb, val);
        added++;
      }
    } else if (qtype == ns_t_txt && rdlen >= 1) {
      strbuf_t txt;
      sb_init(&txt, (size_t)rdlen + 16);
      int tpos = 0;
      while (tpos < rdlen) {
        int slen = rdata[tpos++];
        if (tpos + slen > rdlen) slen = rdlen - tpos;
        sb_append_n(&txt, (const char *)(rdata + tpos), (size_t)slen);
        tpos += slen;
      }
      if (added > 0) sb_append(arr_sb, ",");
      sb_append_json_str(arr_sb, txt.data, txt.len);
      sb_free(&txt);
      added++;
    }
  }
  return added;
}

static void run_probe_dns_sb(const char *host, const char *rtype,
                             int32_t timeout_ms, strbuf_t *out) {
  (void)timeout_ms;
  if (!rtype || rtype[0] == '\0') rtype = "A";

  int64_t start = monotonic_ms();
  strbuf_t arr;
  sb_init(&arr, 256);
  sb_append(&arr, "[");
  char err[256] = {0};
  int count = 0;

  if (strcasecmp(rtype, "A") == 0 || strcasecmp(rtype, "AAAA") == 0) {
    struct addrinfo hints;
    memset(&hints, 0, sizeof(hints));
    hints.ai_family = (strcasecmp(rtype, "AAAA") == 0) ? AF_INET6 : AF_INET;
    hints.ai_socktype = SOCK_STREAM;
    struct addrinfo *res = NULL;
    int gai = getaddrinfo(host, NULL, &hints, &res);
    if (gai != 0 || !res) {
      snprintf(err, sizeof(err), "%s", gai_strerror(gai));
    } else {
      for (struct addrinfo *p = res; p != NULL; p = p->ai_next) {
        char ip[INET6_ADDRSTRLEN] = {0};
        if (p->ai_family == AF_INET) {
          inet_ntop(AF_INET, &((struct sockaddr_in *)p->ai_addr)->sin_addr, ip,
                    sizeof(ip));
        } else if (p->ai_family == AF_INET6) {
          inet_ntop(AF_INET6, &((struct sockaddr_in6 *)p->ai_addr)->sin6_addr,
                    ip, sizeof(ip));
        }
        if (ip[0] != '\0') {
          if (count > 0) sb_append(&arr, ",");
          sb_append_json_cstr(&arr, ip);
          count++;
        }
      }
      freeaddrinfo(res);
    }
  } else {
    int qtype = ns_t_a;
    if (strcasecmp(rtype, "CNAME") == 0)
      qtype = ns_t_cname;
    else if (strcasecmp(rtype, "TXT") == 0)
      qtype = ns_t_txt;
    else if (strcasecmp(rtype, "MX") == 0)
      qtype = ns_t_mx;

    struct __res_state statp;
    memset(&statp, 0, sizeof(statp));
    if (res_ninit(&statp) == 0) {
      statp.retrans = 2;
      statp.retry = 1;
      unsigned char ans[4096];
      int alen = res_nquery(&statp, host, ns_c_in, qtype, ans, sizeof(ans));
      if (alen > 0) {
        count = parse_dns_rr_records(ans, alen, qtype, &arr);
      } else {
        snprintf(err, sizeof(err), "DNS %s 查询无记录或失败", rtype);
      }
      res_nclose(&statp);
    } else {
      snprintf(err, sizeof(err), "初始化 DNS 解析器失败");
    }
  }

  sb_append(&arr, "]");
  int64_t latency = monotonic_ms() - start;
  if (latency < 1) latency = 1;

  sb_init(out, 256 + arr.len);
  char numbuf[64];
  sb_append(out, "{\"ok\":");
  sb_append(out, count > 0 ? "true" : "false");
  sb_append(out, ",\"latencyMs\":");
  snprintf(numbuf, sizeof(numbuf), "%lld", (long long)latency);
  sb_append(out, numbuf);
  sb_append(out, ",\"records\":");
  sb_append_n(out, arr.data, arr.len);
  sb_append(out, ",\"error\":");
  sb_append_json_cstr(out, err);
  sb_append(out, "}");
  sb_free(&arr);
}

MOONBIT_FFI_EXPORT
moonbit_bytes_t uptime_native_probe_dns(moonbit_bytes_t host_b,
                                        moonbit_bytes_t rtype_b,
                                        int32_t timeout_ms) {
  strbuf_t out;
  run_probe_dns_sb((const char *)host_b, (const char *)rtype_b, timeout_ms,
                   &out);
  moonbit_bytes_t res = make_mbt_bytes(out.data, out.len);
  sb_free(&out);
  return res;
}

/* ---------- Non-blocking Background Pthread Probe Jobs (keeps MoonBit event loop 100% responsive) ---------- */

typedef struct {
  pthread_mutex_t mu;
  int done;
  int kind; /* 1=http, 2=tcp, 3=dns */
  int32_t is_https;
  int32_t port;
  int32_t timeout_ms;
  int32_t allow_private;
  int32_t need_body;
  int32_t verify_tls;
  char *host;
  char *path;
  char *method;
  char *extra_headers;
  char *rtype;
  strbuf_t out;
} async_probe_job_t;

static void *async_probe_worker(void *arg) {
  async_probe_job_t *job = (async_probe_job_t *)arg;
  strbuf_t res;
  memset(&res, 0, sizeof(res));
  if (job->kind == 1) {
    run_probe_http_sb(job->is_https, job->host ? job->host : "", job->port,
                      job->path ? job->path : "/",
                      job->method ? job->method : "GET",
                      job->extra_headers ? job->extra_headers : "",
                      job->timeout_ms, job->allow_private, job->need_body,
                      job->verify_tls, &res);
  } else if (job->kind == 2) {
    run_probe_tcp_sb(job->host ? job->host : "", job->port, job->timeout_ms,
                     job->allow_private, &res);
  } else {
    run_probe_dns_sb(job->host ? job->host : "", job->rtype ? job->rtype : "A",
                     job->timeout_ms, &res);
  }
  free(job->host);
  free(job->path);
  free(job->method);
  free(job->extra_headers);
  free(job->rtype);
  job->host = job->path = job->method = job->extra_headers = job->rtype = NULL;

  pthread_mutex_lock(&job->mu);
  job->out = res;
  job->done = 1;
  pthread_mutex_unlock(&job->mu);
  return NULL;
}

static int64_t spawn_probe_job(async_probe_job_t *job) {
  pthread_mutex_init(&job->mu, NULL);
  pthread_t tid;
  pthread_attr_t attr;
  pthread_attr_init(&attr);
  pthread_attr_setdetachstate(&attr, PTHREAD_CREATE_DETACHED);
  if (pthread_create(&tid, &attr, async_probe_worker, job) != 0) {
    pthread_attr_destroy(&attr);
    /* Fallback to running inline if thread creation fails */
    async_probe_worker(job);
  } else {
    pthread_attr_destroy(&attr);
  }
  return (int64_t)(intptr_t)job;
}

MOONBIT_FFI_EXPORT
int64_t uptime_native_start_probe_http(
    int32_t is_https, moonbit_bytes_t host_b, int32_t port,
    moonbit_bytes_t path_b, moonbit_bytes_t method_b,
    moonbit_bytes_t extra_headers_b, int32_t timeout_ms, int32_t allow_private,
    int32_t need_body, int32_t verify_tls) {
  async_probe_job_t *job = (async_probe_job_t *)calloc(1, sizeof(*job));
  if (!job) return 0;
  job->kind = 1;
  job->is_https = is_https;
  job->port = port;
  job->timeout_ms = timeout_ms;
  job->allow_private = allow_private;
  job->need_body = need_body;
  job->verify_tls = verify_tls;
  job->host = strdup((const char *)host_b);
  job->path = strdup((const char *)path_b);
  job->method = strdup((const char *)method_b);
  job->extra_headers = strdup((const char *)extra_headers_b);
  return spawn_probe_job(job);
}

MOONBIT_FFI_EXPORT
int64_t uptime_native_start_probe_tcp(moonbit_bytes_t host_b, int32_t port,
                                      int32_t timeout_ms,
                                      int32_t allow_private) {
  async_probe_job_t *job = (async_probe_job_t *)calloc(1, sizeof(*job));
  if (!job) return 0;
  job->kind = 2;
  job->port = port;
  job->timeout_ms = timeout_ms;
  job->allow_private = allow_private;
  job->host = strdup((const char *)host_b);
  return spawn_probe_job(job);
}

MOONBIT_FFI_EXPORT
int64_t uptime_native_start_probe_dns(moonbit_bytes_t host_b,
                                      moonbit_bytes_t rtype_b,
                                      int32_t timeout_ms) {
  async_probe_job_t *job = (async_probe_job_t *)calloc(1, sizeof(*job));
  if (!job) return 0;
  job->kind = 3;
  job->timeout_ms = timeout_ms;
  job->host = strdup((const char *)host_b);
  job->rtype = strdup((const char *)rtype_b);
  return spawn_probe_job(job);
}

MOONBIT_FFI_EXPORT
int32_t uptime_native_probe_is_done(int64_t handle) {
  if (handle == 0) return 1;
  async_probe_job_t *job = (async_probe_job_t *)(intptr_t)handle;
  pthread_mutex_lock(&job->mu);
  int done = job->done;
  pthread_mutex_unlock(&job->mu);
  return done ? 1 : 0;
}

MOONBIT_FFI_EXPORT
moonbit_bytes_t uptime_native_probe_take_result(int64_t handle) {
  if (handle == 0) return make_mbt_bytes("{}", 2);
  async_probe_job_t *job = (async_probe_job_t *)(intptr_t)handle;
  pthread_mutex_lock(&job->mu);
  strbuf_t out = job->out;
  memset(&job->out, 0, sizeof(job->out));
  pthread_mutex_unlock(&job->mu);
  pthread_mutex_destroy(&job->mu);
  free(job);
  moonbit_bytes_t res = make_mbt_bytes(out.data, out.len);
  sb_free(&out);
  return res;
}

/* ---------- Exported FFI: OpenSSL X.509 PEM Certificate Parser (unit testable offline) ---------- */

MOONBIT_FFI_EXPORT
moonbit_bytes_t uptime_native_parse_x509_pem(moonbit_bytes_t pem_b,
                                             int64_t now_epoch_sec) {
  const char *pem = (const char *)pem_b;
  if (now_epoch_sec <= 0) {
    now_epoch_sec = (int64_t)time(NULL);
  }
  cert_info_t info;
  memset(&info, 0, sizeof(info));
  char err[192] = {0};

  BIO *bio = BIO_new_mem_buf(pem, -1);
  if (!bio) {
    snprintf(err, sizeof(err), "BIO_new_mem_buf failed");
  } else {
    X509 *cert = PEM_read_bio_X509(bio, NULL, NULL, NULL);
    if (!cert) {
      snprintf(err, sizeof(err), "Invalid X.509 PEM certificate");
    } else {
      extract_x509_info(cert, now_epoch_sec, &info);
      X509_free(cert);
    }
    BIO_free(bio);
  }

  strbuf_t out;
  sb_init(&out, 320);
  char numbuf[64];
  sb_append(&out, "{\"ok\":");
  sb_append(&out, info.valid ? "true" : "false");
  if (info.valid) {
    sb_append(&out, ",\"sslDaysRemaining\":");
    snprintf(numbuf, sizeof(numbuf), "%lld", (long long)info.days_remaining);
    sb_append(&out, numbuf);
    sb_append(&out, ",\"sslExpiresAt\":");
    sb_append_json_cstr(&out, info.expires_iso);
    sb_append(&out, ",\"sslIssuer\":");
    if (info.issuer[0] != '\0') {
      sb_append_json_cstr(&out, info.issuer);
    } else {
      sb_append(&out, "null");
    }
    sb_append(&out, ",\"sslSubject\":");
    if (info.subject[0] != '\0') {
      sb_append_json_cstr(&out, info.subject);
    } else {
      sb_append(&out, "null");
    }
  } else {
    sb_append(&out,
              ",\"sslDaysRemaining\":null,\"sslExpiresAt\":null,"
              "\"sslIssuer\":null,\"sslSubject\":null");
  }
  sb_append(&out, ",\"error\":");
  sb_append_json_cstr(&out, err);
  sb_append(&out, "}");

  moonbit_bytes_t res = make_mbt_bytes(out.data, out.len);
  sb_free(&out);
  return res;
}

/* ---------- Exported FFI: OpenSSL Self-Signed PEM Generator for Offline Tests ---------- */

MOONBIT_FFI_EXPORT
moonbit_bytes_t uptime_native_generate_test_cert_pem(
    moonbit_bytes_t cn_b, moonbit_bytes_t org_b, int32_t valid_days) {
  const char *cn = (const char *)cn_b;
  const char *org = (const char *)org_b;
  if (!cn || cn[0] == '\0') cn = "test.local";
  if (!org || org[0] == '\0') org = "Uptime Test CA";

  EVP_PKEY *pkey = EVP_RSA_gen(2048);
  X509 *x509 = X509_new();
  if (!pkey || !x509) {
    if (pkey) EVP_PKEY_free(pkey);
    if (x509) X509_free(x509);
    return make_mbt_bytes("", 0);
  }

  X509_set_version(x509, 2);
  ASN1_INTEGER_set(X509_get_serialNumber(x509), 1);
  X509_gmtime_adj(X509_getm_notBefore(x509), -3600L);
  X509_gmtime_adj(X509_getm_notAfter(x509), (long)valid_days * 86400L);
  X509_set_pubkey(x509, pkey);

  X509_NAME *name = X509_get_subject_name(x509);
  X509_NAME_add_entry_by_txt(name, "O", MBSTRING_ASC,
                             (const unsigned char *)org, -1, -1, 0);
  X509_NAME_add_entry_by_txt(name, "CN", MBSTRING_ASC,
                             (const unsigned char *)cn, -1, -1, 0);
  X509_set_issuer_name(x509, name);
  X509_sign(x509, pkey, EVP_sha256());

  BIO *bio = BIO_new(BIO_s_mem());
  PEM_write_bio_X509(bio, x509);
  BUF_MEM *bptr = NULL;
  BIO_get_mem_ptr(bio, &bptr);
  moonbit_bytes_t res = make_mbt_bytes(bptr ? bptr->data : "",
                                       bptr ? bptr->length : 0);

  BIO_free(bio);
  X509_free(x509);
  EVP_PKEY_free(pkey);
  return res;
}
