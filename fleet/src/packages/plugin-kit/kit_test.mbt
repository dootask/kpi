///|
test "crypto: SHA-256 and SHA-1 FIPS 180-4 standard test vectors" {
  // SHA-256 vectors
  assert_eq(
    @plugin_kit.sha256_hex(@utf8.encode("")),
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  )
  assert_eq(
    @plugin_kit.sha256_hex(@utf8.encode("abc")),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  )
  assert_eq(
    @plugin_kit.sha256_hex(
      @utf8.encode("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
    ),
    "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
  )
  assert_eq(@plugin_kit.sha256(@utf8.encode("abc")).length(), 32)

  // SHA-1 vectors
  assert_eq(
    @plugin_kit.sha1_hex(@utf8.encode("")),
    "da39a3ee5e6b4b0d3255bfef95601890afd80709",
  )
  assert_eq(
    @plugin_kit.sha1_hex(@utf8.encode("abc")),
    "a9993e364706816aba3e25717850c26c9cd0d89d",
  )
  assert_eq(
    @plugin_kit.sha1_hex(
      @utf8.encode("The quick brown fox jumps over the lazy dog"),
    ),
    "2fd4e1c67a2d28fced849ee1bb76e7391b93eb12",
  )
  assert_eq(@plugin_kit.sha1(@utf8.encode("abc")).length(), 20)
}

///|
test "crypto: HMAC-SHA256 (RFC 4231) and HMAC-SHA1 (RFC 2202) vectors + constant-time eq" {
  // RFC 4231 Test Case 1: key = 20 x 0x0b, data = "Hi There"
  let key1 = Bytes::from_array(Array::make(20, b'\x0b'))
  assert_eq(
    @plugin_kit.hmac_sha256_hex(key1, @utf8.encode("Hi There")),
    "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7",
  )

  // RFC 4231 Test Case 2: key = "Jefe", data = "what do ya want for nothing?"
  assert_eq(
    @plugin_kit.hmac_sha256_hex(
      @utf8.encode("Jefe"),
      @utf8.encode("what do ya want for nothing?"),
    ),
    "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
  )

  // RFC 4231 Test Case 3: key = 20 x 0xaa, data = 50 x 0xdd
  let key3 = Bytes::from_array(Array::make(20, b'\xaa'))
  let data3 = Bytes::from_array(Array::make(50, b'\xdd'))
  assert_eq(
    @plugin_kit.hmac_sha256_hex(key3, data3),
    "773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe",
  )

  // RFC 4231 Test Case 6: key = 131 x 0xaa (> 64-byte block size!)
  let key6 = Bytes::from_array(Array::make(131, b'\xaa'))
  assert_eq(
    @plugin_kit.hmac_sha256_hex(
      key6,
      @utf8.encode("Test Using Larger Than Block-Size Key - Hash Key First"),
    ),
    "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54",
  )

  // RFC 2202 HMAC-SHA1 Test Case 1
  assert_eq(
    @plugin_kit.hmac_sha1_hex(key1, @utf8.encode("Hi There")),
    "b617318655057264e28bc0b6fb378c8ef146be00",
  )
  // RFC 2202 HMAC-SHA1 Test Case 2
  assert_eq(
    @plugin_kit.hmac_sha1_hex(
      @utf8.encode("Jefe"),
      @utf8.encode("what do ya want for nothing?"),
    ),
    "effcdf6ae5eb2fa2d27416d5f184df9c259a7c79",
  )
  // RFC 2202 HMAC-SHA1 Test Case 3
  assert_eq(
    @plugin_kit.hmac_sha1_hex(key3, data3),
    "125d7342b9ac11cd91a39af48aa17b4f63f175d3",
  )
  // RFC 2202 HMAC-SHA1 Test Case 6 (key = 80 x 0xaa > block size)
  let key6_sha1 = Bytes::from_array(Array::make(80, b'\xaa'))
  assert_eq(
    @plugin_kit.hmac_sha1_hex(
      key6_sha1,
      @utf8.encode("Test Using Larger Than Block-Size Key - Hash Key First"),
    ),
    "aa4ae5e15272d00e95705637ce8a3b55ed402112",
  )

  // Constant-time comparisons
  assert_true(
    @plugin_kit.constant_time_eq_bytes(@utf8.encode("secret"), @utf8.encode("secret")),
  )
  assert_false(
    @plugin_kit.constant_time_eq_bytes(@utf8.encode("secret"), @utf8.encode("secreT")),
  )
  assert_false(
    @plugin_kit.constant_time_eq_bytes(@utf8.encode("secret"), @utf8.encode("sec")),
  )
  assert_true(@plugin_kit.constant_time_eq_str("token123", "token123"))
  assert_false(@plugin_kit.constant_time_eq_str("token123", "token124"))
  assert_false(@plugin_kit.constant_time_eq_str("token123", "token"))
}

///|
test "crypto: Base32 decode and RFC 6238 / RFC 4226 TOTP test vectors" {
  // RFC 4648 Base32 vectors
  assert_eq(
    @utf8.decode(@plugin_kit.base32_decode("MZXW6YTBOI======").unwrap()),
    "foobar",
  )
  assert_eq(
    @utf8.decode(@plugin_kit.base32_decode("mzxw-6ytb oi").unwrap()),
    "foobar",
  )
  assert_true(@plugin_kit.base32_decode("INVALID!189") is None)

  // RFC 6238 Appendix B SHA-1 test vectors
  // Secret = "12345678901234567890" -> Base32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
  let secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
  assert_eq(
    @utf8.decode(@plugin_kit.base32_decode(secret).unwrap()),
    "12345678901234567890",
  )

  // 8-digit RFC 6238 Appendix B vectors
  assert_eq(@plugin_kit.totp_generate(secret, 59L, digits=8), Some("94287082"))
  assert_eq(
    @plugin_kit.totp_generate(secret, 1111111109L, digits=8),
    Some("07081804"),
  )
  assert_eq(
    @plugin_kit.totp_generate(secret, 1111111111L, digits=8),
    Some("14050471"),
  )
  assert_eq(
    @plugin_kit.totp_generate(secret, 1234567890L, digits=8),
    Some("89005924"),
  )
  assert_eq(
    @plugin_kit.totp_generate(secret, 2000000000L, digits=8),
    Some("69279037"),
  )
  assert_eq(
    @plugin_kit.totp_generate(secret, 20000000000L, digits=8),
    Some("65353130"),
  )

  // 6-digit RFC 4226 / RFC 6238 vectors (counter 0, 1, 2)
  assert_eq(@plugin_kit.totp_generate(secret, 0L), Some("755224"))
  assert_eq(@plugin_kit.totp_generate(secret, 30L), Some("287082"))
  assert_eq(@plugin_kit.totp_generate(secret, 60L), Some("359152"))

  // totp_verify with ±1 window
  assert_true(@plugin_kit.totp_verify(secret, "287082", 59L))
  assert_true(@plugin_kit.totp_verify(secret, "287082", 60L, window=1))
  assert_false(@plugin_kit.totp_verify(secret, "287082", 90L, window=1))
}

///|
test "crypto_net: SSRF URL checks for cloud metadata and private networks" {
  // Public URLs allowed
  assert_true(
    @plugin_kit.check_ssrf_url("https://api.github.com/repos", block_private=true)
      is Ok(_),
  )
  assert_true(
    @plugin_kit.check_ssrf_url("http://172.32.0.1/health", block_private=true)
      is Ok(_),
  )

  // Disallowed schemes
  assert_true(@plugin_kit.check_ssrf_url("file:///etc/passwd") is Err(_))
  assert_true(@plugin_kit.check_ssrf_url("gopher://127.0.0.1:6379/_INFO") is Err(_))
  assert_true(@plugin_kit.check_ssrf_url("ftp://example.com/a") is Err(_))
  assert_true(@plugin_kit.check_ssrf_url("javascript:alert(1)") is Err(_))

  // Cloud metadata ALWAYS blocked even when block_private=false
  let metadata_urls = [
    "http://169.254.169.254/latest/meta-data/",
    "http://169.254.170.2/v2/credentials",
    "http://100.100.100.200/latest/meta-data/",
    "http://metadata.google.internal/computeMetadata/v1/",
    "http://metadata.google.internal./computeMetadata/v1/",
    "http://[fd00:ec2::254]/latest/meta-data/",
    "http://[fd00:0ec2:0:0:0:0:0:0254]/",
    "http://[::ffff:169.254.169.254]/latest/meta-data/",
    "http://2852039166/latest/meta-data/",
    "http://0xa9fea9fe/latest/meta-data/",
  ]
  for u in metadata_urls {
    assert_true(@plugin_kit.check_ssrf_url(u, block_private=false) is Err(_))
    assert_true(@plugin_kit.check_ssrf_url(u, block_private=true) is Err(_))
  }

  // Private networks allowed when block_private=false, blocked when block_private=true
  let private_urls = [
    "http://localhost:8080/api",
    "http://sub.localhost/api",
    "http://127.0.0.1:3000/hook",
    "http://127.10.20.30/hook",
    "http://0.0.0.0:80/",
    "http://10.0.0.5/internal",
    "http://172.16.0.1/internal",
    "http://172.31.255.254/internal",
    "http://192.168.1.100/webhook",
    "http://169.254.10.20/linklocal",
    "http://[::1]:8080/",
    "http://[fc00::1]/ula",
    "http://[fd12:3456:789a::1]/ula",
    "http://[fe80::1%eth0]/ll",
    "http://[::ffff:127.0.0.1]/mapped",
    "http://[::ffff:10.0.0.1]/mapped",
  ]
  for u in private_urls {
    assert_true(@plugin_kit.check_ssrf_url(u, block_private=false) is Ok(_))
    assert_true(@plugin_kit.check_ssrf_url(u, block_private=true) is Err(_))
  }
}

///|
test "http_helpers: Base64, URL parsing, filename/CSV escaping, and ISO-8601 datetime" {
  // Base64 encode/decode round-trip (including binary bytes 0x00, 0xFF, 0xFB)
  let raw_bin = Bytes::from_array([
    b'\x00', b'\x01', b'\x02', b'\x7f', b'\x80', b'\xfb', b'\xfe', b'\xff',
  ])
  let b64 = @plugin_kit.base64_encode(raw_bin)
  assert_eq(@plugin_kit.base64_decode(b64), Some(raw_bin))
  let b64url = @plugin_kit.base64_encode_url(raw_bin)
  assert_false(b64url.contains("+"))
  assert_false(b64url.contains("/"))
  assert_false(b64url.contains("="))
  assert_eq(@plugin_kit.base64_decode(b64url), Some(raw_bin))
  assert_eq(@plugin_kit.base64_encode(@utf8.encode("Hello, MoonBit!")), "SGVsbG8sIE1vb25CaXQh")
  assert_eq(@plugin_kit.base64_encode(@utf8.encode("a")), "YQ==")
  assert_eq(@plugin_kit.base64_encode(@utf8.encode("ab")), "YWI=")
  assert_true(@plugin_kit.base64_decode("%%%invalid%%%") is None)

  // URL parse / encode / decode / segments
  let encoded = @plugin_kit.url_encode("hello world/中文?a=1")
  assert_eq(encoded, "hello%20world%2F%E4%B8%AD%E6%96%87%3Fa%3D1")
  assert_eq(@plugin_kit.url_decode(encoded), "hello world/中文?a=1")
  let (pathname, q) = @plugin_kit.parse_target(
    "/api/v1/items/a%20b?q=hello+world&tag=%E6%B5%8B%E8%AF%95&empty",
  )
  assert_eq(pathname, "/api/v1/items/a%20b")
  assert_eq(q.get("q"), Some("hello world"))
  assert_eq(q.get("tag"), Some("测试"))
  assert_eq(q.get("empty"), Some(""))
  assert_eq(@plugin_kit.split_path_segments(pathname), ["api", "v1", "items", "a b"])

  // sanitize_filename & csv_escape
  assert_eq(@plugin_kit.sanitize_filename("../evil/file\"name\r\n.txt"), "_evil_file_name__.txt")
  assert_eq(@plugin_kit.sanitize_filename("..."), "download")
  assert_eq(@plugin_kit.csv_escape("plain"), "plain")
  assert_eq(@plugin_kit.csv_escape("a,b"), "\"a,b\"")
  assert_eq(@plugin_kit.csv_escape("say \"hi\"\nnow"), "\"say \"\"hi\"\"\nnow\"")

  // ISO-8601 & UTC calendar datetime conversions
  assert_eq(@plugin_kit.format_iso_ms(0L), "1970-01-01T00:00:00.000Z")
  assert_eq(@plugin_kit.format_iso_sec(0L), "1970-01-01T00:00:00Z")
  assert_eq(@plugin_kit.format_date_utc(0L), "1970-01-01")
  assert_eq(@plugin_kit.format_time_utc(0L), "00:00")
  assert_eq(@plugin_kit.utc_weekday(0L), 4) // Thursday

  // Leap year 2024-02-29T23:59:59.987Z (Thursday = 4)
  let leap_ms = @plugin_kit.datetime_to_unix_ms(
    2024,
    2,
    29,
    hour=23,
    minute=59,
    second=59,
    millisecond=987,
  )
  assert_eq(@plugin_kit.format_iso_ms(leap_ms), "2024-02-29T23:59:59.987Z")
  assert_eq(@plugin_kit.format_date_utc(leap_ms), "2024-02-29")
  assert_eq(@plugin_kit.format_time_utc(leap_ms), "23:59")
  assert_eq(@plugin_kit.utc_weekday(leap_ms), 4)
  assert_eq(@plugin_kit.parse_iso_to_ms("2024-02-29T23:59:59.987Z"), Some(leap_ms))

  // 2026-12-25 is Friday (5)
  assert_eq(@plugin_kit.utc_weekday_from_ymd(2026, 12, 25), 5)
  let xmas_sec = @plugin_kit.datetime_to_unix_sec(2026, 12, 25, hour=14, minute=30, second=5)
  assert_eq(@plugin_kit.format_iso_sec(xmas_sec), "2026-12-25T14:30:05Z")
  assert_eq(@plugin_kit.parse_iso_to_sec("2026-12-25T22:30:05+08:00"), Some(xmas_sec))
  // Invalid leap day rejected
  assert_true(@plugin_kit.parse_iso_to_ms("2023-02-29T00:00:00Z") is None)
}

///|
test "upload_guard: multipart binary parsing and RFC 5987 UTF-8 filename" {
  let boundary = "----MoonBitBoundary7MA4YWxkTrZu0gW"
  let content_type = "multipart/form-data; boundary=\"\{boundary}\""
  let binary_png : Array[Byte] = [
    b'\x89', b'\x50', b'\x4E', b'\x47', b'\x0D', b'\x0A', b'\x1A', b'\x0A',
    b'\x00', b'\x00', b'\x00', b'\x0D', b'\xFF', b'\xFE', b'\x80', b'\x00',
  ]
  let body_arr : Array[Byte] = []
  let push_str = (s : String) => for b in @utf8.encode(s) { body_arr.push(b) }
  push_str("--\{boundary}\r\n")
  push_str("Content-Disposition: form-data; name=\"title\"\r\n\r\n")
  push_str("季度报告 2026")
  push_str("\r\n--\{boundary}\r\n")
  push_str(
    "Content-Disposition: form-data; name=\"file\"; filename=\"fallback.png\"; filename*=UTF-8''%E5%90%88%E5%90%8C.png\r\n",
  )
  push_str("Content-Type: image/png\r\n\r\n")
  for b in binary_png {
    body_arr.push(b)
  }
  push_str("\r\n--\{boundary}--\r\n")

  let parts = @plugin_kit.parse_multipart(content_type, Bytes::from_array(body_arr))
  assert_eq(parts.length(), 2)
  assert_eq(parts[0].name, "title")
  assert_eq(parts[0].filename, None)
  assert_eq(@utf8.decode(parts[0].data), "季度报告 2026")

  assert_eq(parts[1].name, "file")
  assert_eq(parts[1].filename, Some("合同.png"))
  assert_eq(parts[1].content_type, "image/png")
  assert_eq(parts[1].data, Bytes::from_array(binary_png))
}

///|
test "upload_guard: blocks dangerous extensions/MIME, disguised script PDF, and verifies magic bytes" {
  let valid_pdf = @utf8.encode("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n")
  let valid_png = Bytes::from_array([
    b'\x89', b'\x50', b'\x4E', b'\x47', b'\x0D', b'\x0A', b'\x1A', b'\x0A',
    b'\x00', b'\x00', b'\x00', b'\x0D',
  ])
  let valid_jpg = Bytes::from_array([b'\xFF', b'\xD8', b'\xFF', b'\xE0', b'\x00', b'\x10'])
  let valid_webp = b"RIFF\x24\x00\x00\x00WEBPVP8 "

  // Valid files pass whitelist + magic checks
  assert_true(
    @plugin_kit.validate_upload(
      "contract.pdf",
      "application/pdf",
      valid_pdf,
      allowed_exts=[".pdf", ".png"],
    )
      is Ok(_),
  )
  assert_true(
    @plugin_kit.validate_upload("logo.png", "image/png", valid_png, allowed_exts=["png"])
      is Ok(_),
  )
  assert_true(
    @plugin_kit.validate_upload("photo.jpg", "image/jpeg", valid_jpg, allowed_exts=[".jpg"])
      is Ok(_),
  )
  assert_true(
    @plugin_kit.validate_upload("banner.webp", "image/webp", valid_webp, allowed_exts=[".webp"])
      is Ok(_),
  )

  // Always-blocked dangerous extensions (even without whitelist)
  let dangerous_files = [
    "icon.svg", "page.html", "page.htm", "doc.xhtml", "app.js", "mod.mjs", "lib.cjs",
    "shell.php", "shell.phtml", "run.exe", "mod.dll", "init.sh", "run.bat",
    "run.cmd", "run.ps1", "index.jsp", "login.asp", "login.aspx",
  ]
  for name in dangerous_files {
    assert_true(
      @plugin_kit.validate_upload(name, "application/octet-stream", @utf8.encode("hello"))
        is Err(@plugin_kit.BadRequest("DANGEROUS_EXTENSION", _)),
    )
  }

  // Always-blocked dangerous MIME types
  assert_true(
    @plugin_kit.validate_upload("data.bin", "image/svg+xml", @utf8.encode("plain"))
      is Err(@plugin_kit.BadRequest("DANGEROUS_MIME", _)),
  )
  assert_true(
    @plugin_kit.validate_upload("data.bin", "text/html; charset=utf-8", @utf8.encode("plain"))
      is Err(@plugin_kit.BadRequest("DANGEROUS_MIME", _)),
  )
  assert_true(
    @plugin_kit.validate_upload("data.bin", "application/javascript", @utf8.encode("plain"))
      is Err(@plugin_kit.BadRequest("DANGEROUS_MIME", _)),
  )

  // Disguised SVG/HTML/JS/PHP inside a `.pdf` (even with %PDF- prefix!)
  let disguised_payloads = [
    "%PDF-1.4\n<svg onload=alert(1)>",
    "%PDF-1.4\n<SCRIPT>alert(1)</SCRIPT>",
    "<!DOCTYPE html><html><body>xss</body></html>",
    "%PDF-1.4\n<html><body>evil</body></html>",
    "%PDF-1.4\n<?php system($_GET['cmd']); ?>",
    "%PDF-1.4\njavascript:alert(1)",
  ]
  for p in disguised_payloads {
    assert_true(
      @plugin_kit.validate_upload(
        "invoice.pdf",
        "application/pdf",
        @utf8.encode(p),
        allowed_exts=[".pdf"],
      )
        is Err(@plugin_kit.BadRequest("DISGUISED_SCRIPT_CONTENT", _)),
    )
  }

  // Invalid magic bytes for .pdf / .png
  assert_true(
    @plugin_kit.validate_upload(
      "fake.pdf",
      "application/pdf",
      @utf8.encode("not actually a pdf"),
      allowed_exts=[".pdf"],
    )
      is Err(@plugin_kit.BadRequest("INVALID_FILE_MAGIC", _)),
  )
  assert_true(
    @plugin_kit.validate_upload(
      "fake.png",
      "image/png",
      @utf8.encode("not actually a png"),
      allowed_exts=[".png"],
    )
      is Err(@plugin_kit.BadRequest("INVALID_FILE_MAGIC", _)),
  )

  // Whitelist rejection & size limit
  assert_true(
    @plugin_kit.validate_upload("notes.txt", "text/plain", @utf8.encode("hi"), allowed_exts=[".pdf"])
      is Err(@plugin_kit.BadRequest("DISALLOWED_EXTENSION", _)),
  )
  assert_true(
    @plugin_kit.validate_upload("big.txt", "text/plain", @utf8.encode("1234567890"), max_bytes=5)
      is Err(@plugin_kit.PayloadTooLarge(_)),
  )
}

///|
async test "http_helpers: /dev/urandom random_hex, send_error status mapping, and body size guard" {
  // High-entropy random tokens from /dev/urandom
  let h1 = @plugin_kit.random_hex(16)
  let h2 = @plugin_kit.random_hex(16)
  assert_eq(h1.length(), 32)
  assert_eq(h2.length(), 32)
  assert_true(h1 != h2)
  let tok = @plugin_kit.generate_token()
  assert_eq(tok.length(), 32)
  assert_true(@plugin_kit.hex_to_bytes(tok) is Some(_))

  @async.with_task_group(group => {
    let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
    let port = srv.addr.port()

    group.spawn_bg(no_wait=true, () => {
      defer srv.close()
      srv.run_forever((req, body_reader, conn) => {
        let (path, _) = @plugin_kit.parse_target(req.path)
        try {
          match path {
            "/err/400" => raise @plugin_kit.BadRequest("INVALID_INPUT", "bad input")
            "/err/401" => raise @plugin_kit.Unauthorized("no token")
            "/err/403" => raise @plugin_kit.Forbidden("no access")
            "/err/404" => raise @plugin_kit.NotFound("missing item")
            "/err/409" => raise @plugin_kit.Conflict("VERSION_CONFLICT", "stale version")
            "/err/413" => raise @plugin_kit.PayloadTooLarge("too large")
            "/err/500" => raise @plugin_kit.Internal("boom")
            "/echo-json" => {
              let j = @plugin_kit.read_body_json(body_reader, 32)
              @plugin_kit.send_json(conn, 200, j)
            }
            _ => @plugin_kit.send_text(conn, 200, "ok")
          }
        } catch {
          err => @plugin_kit.send_error(conn, @plugin_kit.to_api_fail(err))
        }
      })
    })

    let base = "http://127.0.0.1:\{port}"
    let cases : Array[(String, Int32, String)] = [
      ("/err/400", 400, "INVALID_INPUT"),
      ("/err/401", 401, "UNAUTHORIZED"),
      ("/err/403", 403, "FORBIDDEN"),
      ("/err/404", 404, "NOT_FOUND"),
      ("/err/409", 409, "VERSION_CONFLICT"),
      ("/err/413", 413, "PAYLOAD_TOO_LARGE"),
      ("/err/500", 500, "INTERNAL_ERROR"),
    ]
    for c in cases {
      let (resp, body) = @http.get(base + c.0)
      assert_eq(resp.code, c.1)
      let txt = body.text()
      assert_true(txt.contains("\"code\":\"\{c.2}\""))
      assert_true(txt.contains("\"error\":\"\{c.2}\""))
      assert_true(txt.contains("\"message\":"))
    }

    // Body within limit succeeds
    let (r_ok, b_ok) = @http.post(base + "/echo-json", "{\"a\":1}")
    assert_eq(r_ok.code, 200)
    assert_eq(b_ok.text(), "{\"a\":1}")

    // Body exceeding 32 bytes returns 413 PayloadTooLarge
    let (r_big, b_big) = @http.post(
      base + "/echo-json",
      "{\"payload\":\"0123456789012345678901234567890123456789\"}",
    )
    assert_eq(r_big.code, 413)
    assert_true(b_big.text().contains("PAYLOAD_TOO_LARGE"))
  })
}

///|
async test "static_spa: prefix stripping, traversal 400, assets immutable/404, and SPA fallback" {
  // Unit checks for path traversal
  assert_true(@plugin_kit.is_safe_relative_path("/assets/app.js"))
  assert_false(@plugin_kit.is_safe_relative_path("/../etc/passwd"))
  assert_false(@plugin_kit.is_safe_relative_path("/assets/%2e%2e/secret"))
  assert_false(@plugin_kit.is_safe_relative_path("/foo\\bar"))
  assert_false(@plugin_kit.is_safe_relative_path("/foo%5cbar"))
  assert_false(@plugin_kit.is_safe_relative_path("/foo%00.png"))

  let tmp = @fs.tmpdir(prefix="kit_spa_")
  defer @fs.rmdir(tmp, recursive=true, allow_missing=true)
  @fs.mkdir("\{tmp}/assets", recursive=true)
  @fs.write_file("\{tmp}/index.html", "<!doctype html><h1>SPA</h1>")
  @fs.write_file("\{tmp}/assets/app-123.js", "console.log('ok')")

  @async.with_task_group(group => {
    let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
    let port = srv.addr.port()

    group.spawn_bg(no_wait=true, () => {
      defer srv.close()
      srv.run_forever((req, body_reader, conn) => {
        let _ = body_reader.read_all() catch { _ => @utf8.encode("") }
        let (path, _) = @plugin_kit.parse_target(req.path)
        @plugin_kit.serve_static(
          tmp,
          "/apps/demo/",
          path,
          req.meth == @http.Head,
          conn,
        )
      })
    })

    let base = "http://127.0.0.1:\{port}"

    // 1. Existing asset with /apps/demo/ prefix -> 200 + immutable cache
    let (r_asset, b_asset) = @http.get(base + "/apps/demo/assets/app-123.js")
    assert_eq(r_asset.code, 200)
    assert_eq(b_asset.text(), "console.log('ok')")
    assert_eq(
      r_asset.headers.get(@http.CaseInsensitiveString("Cache-Control")),
      Some("public, max-age=31536000, immutable"),
    )

    // 2. Missing asset MUST return 404 (never fall back to index.html)
    let (r_miss, _) = @http.get(base + "/apps/demo/assets/missing.js")
    assert_eq(r_miss.code, 404)
    let (r_miss2, _) = @http.get(base + "/assets/missing.css")
    assert_eq(r_miss2.code, 404)

    // 3. SPA route fallback returns index.html with no-cache
    let (r_spa, b_spa) = @http.get(base + "/apps/demo/orders/42")
    assert_eq(r_spa.code, 200)
    assert_eq(b_spa.text(), "<!doctype html><h1>SPA</h1>")
    assert_eq(
      r_spa.headers.get(@http.CaseInsensitiveString("Cache-Control")),
      Some("no-cache"),
    )

    // 4. Path traversal returns 400
    let (r_trav1, _) = @http.get(base + "/apps/demo/%2e%2e/etc/passwd")
    assert_eq(r_trav1.code, 400)
    let (r_trav2, _) = @http.get(base + "/foo%5cbar")
    assert_eq(r_trav2.code, 400)
  })
}

///|
async test "short_link: one-time consumption, 15MB guard, disk file, and inline CSP sandbox" {
  let store = @plugin_kit.ShortLinkStore::new(max_memory_bytes=16)

  // Oversized payload rejected with PayloadTooLarge
  let mut too_large = false
  try {
    let _ = store.create_bytes(
      "big.xlsx",
      @utf8.encode("01234567890123456789"),
    )
  } catch {
    @plugin_kit.PayloadTooLarge(_) => too_large = true
    _ => ()
  }
  assert_true(too_large)

  let store2 = @plugin_kit.ShortLinkStore::new()
  let xlsx_token = store2.create_base64(
    "报表.xlsx",
    @plugin_kit.base64_encode(@utf8.encode("XLSX_BYTES")),
    mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  )
  let pdf_token = store2.create_bytes(
    "contract.pdf",
    @utf8.encode("%PDF-1.7\n"),
    mime="application/pdf",
    inline=true,
  )
  let evil_inline_token = store2.create_bytes(
    "evil.html",
    @utf8.encode("<h1>hi</h1>"),
    mime="text/html",
    inline=true,
  )

  let tmp = @fs.tmpdir(prefix="kit_shortlink_")
  defer @fs.rmdir(tmp, recursive=true, allow_missing=true)
  let disk_path = "\{tmp}/resume.txt"
  @fs.write_file(disk_path, "DISK_FILE_CONTENT")
  let file_token = store2.create_file("resume.txt", disk_path, mime="text/plain")

  @async.with_task_group(group => {
    let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
    let port = srv.addr.port()

    group.spawn_bg(no_wait=true, () => {
      defer srv.close()
      srv.run_forever((req, body_reader, conn) => {
        let _ = body_reader.read_all() catch { _ => @utf8.encode("") }
        let segs = @plugin_kit.split_path_segments(req.path)
        if segs.length() == 2 && segs[0] == "dl" {
          store2.serve(segs[1], conn)
        } else {
          @plugin_kit.send_error(conn, @plugin_kit.NotFound("no route"))
        }
      })
    })

    let base = "http://127.0.0.1:\{port}"

    // 1. First download succeeds with nosniff + attachment; second returns 404!
    let (r1, b1) = @http.get(base + "/dl/" + xlsx_token)
    assert_eq(r1.code, 200)
    assert_eq(b1.text(), "XLSX_BYTES")
    assert_eq(
      r1.headers.get(@http.CaseInsensitiveString("X-Content-Type-Options")),
      Some("nosniff"),
    )
    assert_true(
      r1.headers
        .get(@http.CaseInsensitiveString("Content-Disposition"))
        .unwrap_or("")
        .has_prefix("attachment;"),
    )
    let (r1_again, _) = @http.get(base + "/dl/" + xlsx_token)
    assert_eq(r1_again.code, 404)

    // 2. Inline PDF gets inline disposition + sandbox CSP + nosniff
    let (r_pdf, b_pdf) = @http.get(base + "/dl/" + pdf_token)
    assert_eq(r_pdf.code, 200)
    assert_eq(b_pdf.text(), "%PDF-1.7\n")
    assert_eq(
      r_pdf.headers.get(@http.CaseInsensitiveString("X-Content-Type-Options")),
      Some("nosniff"),
    )
    assert_eq(
      r_pdf.headers.get(@http.CaseInsensitiveString("Content-Security-Policy")),
      Some("default-src 'none'; sandbox"),
    )
    assert_true(
      r_pdf.headers
        .get(@http.CaseInsensitiveString("Content-Disposition"))
        .unwrap_or("")
        .has_prefix("inline;"),
    )

    // 3. Inline request on text/html is downgraded to attachment without inline rendering
    let (r_evil, _) = @http.get(base + "/dl/" + evil_inline_token)
    assert_eq(r_evil.code, 200)
    assert_true(
      r_evil.headers
        .get(@http.CaseInsensitiveString("Content-Disposition"))
        .unwrap_or("")
        .has_prefix("attachment;"),
    )

    // 4. Disk file short link works once and deletes on consumption
    let (r_file, b_file) = @http.get(base + "/dl/" + file_token)
    assert_eq(r_file.code, 200)
    assert_eq(b_file.text(), "DISK_FILE_CONTENT")
    let (r_file2, _) = @http.get(base + "/dl/" + file_token)
    assert_eq(r_file2.code, 404)
  })
}

///|
async test "auth & dootask_ext: AuthStore cache, ServiceTokenManager, departments, users, tasks, bot card, run_periodic" {
  @async.with_task_group(group => {
    let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
    let port = srv.addr.port()
    let mut user_info_calls = 0
    let mut svc_token_calls = 0
    let bot_payloads : Array[String] = []

    group.spawn_bg(no_wait=true, () => {
      defer srv.close()
      srv.run_forever((req, body_reader, conn) => {
        let req_body = body_reader.read_all().text()
        let (path, _) = @plugin_kit.parse_target(req.path)
        let auth_hdr = req.headers
          .get(@http.CaseInsensitiveString("Authorization"))
          .unwrap_or("")
        let headers : Map[@http.CaseInsensitiveString, String] = Map([])
        headers[@http.CaseInsensitiveString("Content-Type")] = "application/json"

        let (status, resp_body) = if path == "/api/users/info" {
          user_info_calls += 1
          if auth_hdr == "Bearer dta_admin_tok" {
            (
              200,
              "{\"ret\":1,\"msg\":\"ok\",\"data\":{\"userid\":10,\"nickname\":\"Admin\",\"email\":\"a@dt.io\",\"userimg\":\"http://nginx/u/10.png\",\"identity\":[\"admin\"],\"department\":[1],\"profession\":\"\",\"tel\":\"\",\"bot\":0,\"created_at\":\"\",\"department_name\":\"Ops\"}}",
            )
          } else if auth_hdr == "Bearer dta_member_tok" {
            (
              200,
              "{\"ret\":1,\"msg\":\"ok\",\"data\":{\"userid\":88,\"nickname\":\"Bob\",\"email\":\"bob@dt.io\",\"userimg\":\"\",\"identity\":[\"member\"],\"department\":[2],\"profession\":\"\",\"tel\":\"\",\"bot\":0,\"created_at\":\"\",\"department_name\":\"Eng\"}}",
            )
          } else {
            (200, "{\"ret\":-1,\"msg\":\"invalid token\",\"data\":null}")
          }
        } else if path == "/api/apps/service_token" {
          svc_token_calls += 1
          (
            200,
            "{\"ret\":1,\"msg\":\"ok\",\"data\":{\"token\":\"dts_svc_token_\{svc_token_calls}\",\"expired_at\":\"2026-12-25 23:00:00\",\"expires_in\":7200}}",
          )
        } else if path == "/api/contacts/departments" {
          (
            200,
            "{\"ret\":1,\"msg\":\"ok\",\"data\":{\"departments\":[{\"id\":1,\"name\":\"HQ\",\"parent_id\":0,\"owner_userid\":10,\"level\":0,\"member_count\":5,\"total_count\":12,\"children\":[{\"id\":2,\"name\":\"Engineering\",\"parent_id\":1,\"owner_userid\":88,\"level\":1,\"member_count\":7,\"total_count\":7}]}]}}",
          )
        } else if path == "/api/users/search" {
          (
            200,
            "{\"ret\":1,\"msg\":\"ok\",\"data\":{\"data\":[{\"userid\":88,\"nickname\":\"Bob\",\"email\":\"bob@dt.io\",\"userimg\":\"http://nginx/u/88.png\",\"profession\":\"Engineer\",\"department\":[2],\"department_name\":\"Engineering\",\"bot\":0}]}}",
          )
        } else if path == "/api/project/task/add" {
          (
            200,
            "{\"ret\":1,\"msg\":\"ok\",\"data\":{\"id\":501,\"project_id\":12,\"name\":\"Ship MoonBit Kit\"}}",
          )
        } else if path == "/api/dialog/msg/sendbot" {
          bot_payloads.push(req_body)
          (200, "{\"ret\":1,\"msg\":\"ok\",\"data\":{\"id\":9001}}")
        } else {
          (404, "{\"ret\":0,\"msg\":\"not found\",\"data\":null}")
        }
        conn.send_response(status, @plugin_kit.status_reason(status), extra_headers=headers)
        conn.write(resp_body)
        conn.end_response()
      })
    })

    let base = "http://127.0.0.1:\{port}"

    // 1. AuthStore: missing token raises Unauthorized unless dev_bypass_auth=true
    let strict_auth = @plugin_kit.AuthStore::new(
      dootask_server=base,
      admin_user_ids=[88],
      dev_bypass_auth=false,
    )
    let mut missed_unauth = false
    try {
      let _ = strict_auth.authenticate(Map([]))
    } catch {
      @plugin_kit.Unauthorized(_) => missed_unauth = true
      _ => ()
    }
    assert_true(missed_unauth)

    // Dev bypass allows missing header
    let dev_auth = @plugin_kit.AuthStore::new(
      dootask_server=base,
      dev_bypass_auth=true,
    )
    let dev_user = dev_auth.authenticate(Map([]))
    assert_eq(dev_user.userid, 1)
    assert_true(dev_user.is_admin)

    // Valid token -> 60s cache hit + identity admin
    let hdr_admin : Map[@http.CaseInsensitiveString, String] = Map([])
    hdr_admin[@http.CaseInsensitiveString("Authorization")] = "Bearer dta_admin_tok"
    let u1 = strict_auth.authenticate(hdr_admin)
    assert_eq(u1.userid, 10)
    assert_eq(u1.email, "a@dt.io")
    assert_eq(u1.userimg, "/u/10.png")
    assert_true(u1.is_admin)
    let u2 = strict_auth.authenticate(hdr_admin)
    assert_eq(u2.userid, 10)
    assert_eq(user_info_calls, 1)

    // Custom admin_user_ids grants admin to userid 88
    let hdr_bob : Map[@http.CaseInsensitiveString, String] = Map([])
    hdr_bob[@http.CaseInsensitiveString("Authorization")] = "Bearer dta_member_tok"
    let bob = strict_auth.authenticate(hdr_bob)
    assert_eq(bob.userid, 88)
    assert_true(bob.is_admin)

    // Invalid token -> Unauthorized
    let hdr_bad : Map[@http.CaseInsensitiveString, String] = Map([])
    hdr_bad[@http.CaseInsensitiveString("Authorization")] = "Bearer dta_invalid"
    let mut bad_unauth = false
    try {
      let _ = strict_auth.authenticate(hdr_bad)
    } catch {
      @plugin_kit.Unauthorized(_) => bad_unauth = true
      _ => ()
    }
    assert_true(bad_unauth)

    // 2. ServiceTokenManager caches dts_ token
    let svc_mgr = @plugin_kit.ServiceTokenManager::new(
      dootask_server=base,
      appid="demo",
      secret="sec_xyz",
    )
    let t1 = svc_mgr.get_token()
    let t2 = svc_mgr.get_token()
    assert_eq(t1, "dts_svc_token_1")
    assert_eq(t2, "dts_svc_token_1")
    assert_eq(svc_token_calls, 1)
    let t3 = svc_mgr.get_token(force_refresh=true)
    assert_eq(t3, "dts_svc_token_2")
    assert_eq(svc_token_calls, 2)

    // 3. DooTask extended methods
    let client = svc_mgr.get_client()
    let depts = @plugin_kit.get_departments(client)
    assert_eq(depts.length(), 2)
    assert_eq(depts[0].id, 1)
    assert_eq(depts[0].name, "HQ")
    assert_eq(depts[1].id, 2)
    assert_eq(depts[1].parent_id, 1)
    assert_eq(depts[1].name, "Engineering")

    let users = @plugin_kit.search_users(client, keyword="Bob", departments=[2])
    assert_eq(users.length(), 1)
    assert_eq(users[0].userid, 88)
    assert_eq(users[0].userimg, "/u/88.png")

    let task = @plugin_kit.create_task(
      client,
      12,
      "Ship MoonBit Kit",
      content="All green",
      owner=[88],
    )
    assert_eq(task.id, 501)
    assert_eq(task.project_id, 12)

    let q_map : Map[String, String] = Map([])
    q_map["tab"] = "detail"
    q_map["id"] = "42"
    let _ = @plugin_kit.send_bot_card_link(
      client,
      99,
      "审批提醒",
      ["- 发起人：Bob"],
      "approvals",
      "查看详情",
      query=q_map,
      bot_name="Kit Bot",
    )
    assert_eq(bot_payloads.length(), 1)
    assert_true(bot_payloads[0].contains("open-micro-app"))
    assert_true(bot_payloads[0].contains("data-app-id=\\\"approvals\\\""))
    assert_true(bot_payloads[0].contains("查看详情"))

    // 4. run_periodic catches errors and keeps ticking
    let mut ticks = 0
    @plugin_kit.run_periodic(
      5,
      () => {
        ticks += 1
        if ticks == 1 {
          raise @plugin_kit.Internal("transient failure")
        }
      },
      label="test-job",
      run_immediately=true,
      max_iterations=3,
    )
    assert_eq(ticks, 3)
  })
}

///|
test "static_spa: accepts_encoding negotiation and q=0 handling" {
  assert_true(@plugin_kit.accepts_encoding("gzip, deflate, br", "br"))
  assert_true(@plugin_kit.accepts_encoding("gzip, deflate, br", "gzip"))
  assert_true(@plugin_kit.accepts_encoding("BR;q=1.0, GZIP;q=0.8", "br"))
  assert_false(@plugin_kit.accepts_encoding("gzip, br;q=0", "br"))
  assert_false(@plugin_kit.accepts_encoding("gzip;q=0.0, br;q=0.000", "gzip"))
  assert_false(@plugin_kit.accepts_encoding("deflate", "br"))
  assert_false(@plugin_kit.accepts_encoding("", "gzip"))
}

///|
async test "static_spa: serve_static_with_headers serves pre-compressed .br and .gz with Vary" {
  let tmp = @fs.tmpdir(prefix="kit_static_compress_")
  defer @fs.rmdir(tmp, recursive=true, allow_missing=true)
  @fs.mkdir("\{tmp}/assets", permission=0o755, recursive=true, allow_exist=true)
  @fs.write_file("\{tmp}/index.html", "<!doctype html><html><body>hi</body></html>")
  @fs.write_file("\{tmp}/assets/app-123.js", "console.log('raw-js-content');")
  @fs.write_file("\{tmp}/assets/app-123.js.br", "BROTLI_BYTES")
  @fs.write_file("\{tmp}/assets/app-123.js.gz", "GZIP_BYTES")
  @fs.write_file("\{tmp}/assets/only-raw.css", "body{color:red}")

  @async.with_task_group(group => {
    let srv = @http.Server(@socket.Addr::parse("127.0.0.1:0"))
    let port = srv.addr.port()

    group.spawn_bg(no_wait=true, () => {
      defer srv.close()
      srv.run_forever((req, body_reader, conn) => {
        let _ = body_reader.read_all() catch { _ => @utf8.encode("") }
        let (pathname, _) = @plugin_kit.parse_target(req.path)
        @plugin_kit.serve_static_with_headers(
          tmp,
          "/apps/demo/",
          pathname,
          req.meth == @http.Head,
          req.headers,
          conn,
        )
      })
    })

    let base = "http://127.0.0.1:\{port}"

    // 1. Prefer brotli when both gzip and br are accepted
    let h_br : Map[@http.CaseInsensitiveString, String] = Map([])
    h_br[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip, deflate, br"
    let (r_br, b_br) = @http.get(base + "/apps/demo/assets/app-123.js", headers=h_br)
    assert_eq(r_br.code, 200)
    assert_eq(b_br.text(), "BROTLI_BYTES")
    assert_eq(
      r_br.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      Some("br"),
    )
    assert_eq(
      r_br.headers.get(@http.CaseInsensitiveString("Vary")),
      Some("Accept-Encoding"),
    )
    assert_eq(
      r_br.headers.get(@http.CaseInsensitiveString("Content-Type")),
      Some("application/javascript; charset=utf-8"),
    )

    // 2. Fallback to gzip when only gzip is accepted
    let h_gz : Map[@http.CaseInsensitiveString, String] = Map([])
    h_gz[@http.CaseInsensitiveString("Accept-Encoding")] = "gzip, deflate"
    let (r_gz, b_gz) = @http.get(base + "/apps/demo/assets/app-123.js", headers=h_gz)
    assert_eq(r_gz.code, 200)
    assert_eq(b_gz.text(), "GZIP_BYTES")
    assert_eq(
      r_gz.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      Some("gzip"),
    )
    assert_eq(
      r_gz.headers.get(@http.CaseInsensitiveString("Vary")),
      Some("Accept-Encoding"),
    )

    // 3. Fallback to raw when Accept-Encoding omits both or pre-compressed file missing
    let h_none : Map[@http.CaseInsensitiveString, String] = Map([])
    h_none[@http.CaseInsensitiveString("Accept-Encoding")] = "identity"
    let (r_raw, b_raw) = @http.get(base + "/apps/demo/assets/app-123.js", headers=h_none)
    assert_eq(r_raw.code, 200)
    assert_eq(b_raw.text(), "console.log('raw-js-content');")
    assert_eq(
      r_raw.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      None,
    )

    let (r_css, b_css) = @http.get(base + "/apps/demo/assets/only-raw.css", headers=h_br)
    assert_eq(r_css.code, 200)
    assert_eq(b_css.text(), "body{color:red}")
    assert_eq(
      r_css.headers.get(@http.CaseInsensitiveString("Content-Encoding")),
      None,
    )
    assert_eq(
      r_css.headers.get(@http.CaseInsensitiveString("Vary")),
      Some("Accept-Encoding"),
    )
  })
}
