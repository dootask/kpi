///|
/// Backup & Restore (ZIP archive containing manifest.json + crm.db + uploads/*,
/// plus full backwards compatibility with legacy standalone `.db` backups).

///|
const BACKUP_DB_ENTRY : String = "crm.db"

///|
const BACKUP_UPLOADS_PREFIX : String = "uploads/"

///|
fn is_all_digits(s : String) -> Bool {
  if s.length() == 0 {
    return false
  }
  for i in 0..<s.length() {
    if s[i] < '0' || s[i] > '9' {
      return false
    }
  }
  true
}

///|
/// Strictly match `^crm-\d{8}-\d{6}(-\d+)?\.(zip|db)$` to prevent path traversal.
pub fn is_valid_backup_name(name : String) -> Bool {
  let stem = if name.has_suffix(".zip") {
    name[:name.length() - 4].to_owned()
  } else if name.has_suffix(".db") {
    name[:name.length() - 3].to_owned()
  } else {
    return false
  }
  if !stem.has_prefix("crm-") {
    return false
  }
  let rest = stem[4:].to_owned()
  // Minimum: YYYYMMDD-HHMMSS (15 chars)
  if rest.length() < 15 {
    return false
  }
  let date_part = rest[:8].to_owned()
  if !is_all_digits(date_part) || rest[8] != '-' {
    return false
  }
  let time_part = rest[9:15].to_owned()
  if !is_all_digits(time_part) {
    return false
  }
  if rest.length() == 15 {
    return true
  }
  if rest[15] != '-' {
    return false
  }
  is_all_digits(rest[16:].to_owned())
}

///|
pub fn backup_dir(data_dir : String) -> String {
  "\{data_dir}/backups"
}

///|
pub async fn resolve_backup_path(
  data_dir : String,
  name : String,
) -> String? {
  if !is_valid_backup_name(name) {
    return None
  }
  let full = "\{backup_dir(data_dir)}/\{name}"
  let ex = @fs.exists(full) catch { _ => false }
  if !ex {
    return None
  }
  Some(full)
}

///|
pub async fn list_backups(data_dir : String) -> Array[BackupEntry] {
  let dir = backup_dir(data_dir)
  let ex = @fs.exists(dir) catch { _ => false }
  if !ex {
    return []
  }
  let names = @fs.readdir(dir) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to list backups directory: \{@debug.to_string(e)}",
      )
  }
  let entries : Array[BackupEntry] = []
  for name in names {
    if !is_valid_backup_name(name) {
      continue
    }
    let full = "\{dir}/\{name}"
    if stat_regular_file(full) is Some((size, mtime_sec)) {
      entries.push({
        name,
        size,
        created_at: @plugin_kit.format_iso_ms(mtime_sec * 1000L),
      })
    }
  }
  entries.sort_by(fn(a, b) { b.created_at.compare(a.created_at) })
  entries
}

///|
fn parent_dir(path : String) -> String {
  let mut p = path
  while p.length() > 1 && p[p.length() - 1] == '/' {
    p = p[:p.length() - 1].to_owned()
  }
  let mut last_slash = -1
  for i in 0..<p.length() {
    if p[i] == '/' {
      last_slash = i
    }
  }
  if last_slash <= 0 {
    "."
  } else {
    p[:last_slash].to_owned()
  }
}

///|
async fn clear_wal_shm(db_path : String) -> Unit {
  for suffix in ["-wal", "-shm"] {
    let f = "\{db_path}\{suffix}"
    let ex = @fs.exists(f) catch { _ => false }
    if ex {
      @fs.remove(f) catch { _ => () }
    }
  }
}

///|
/// Create a new `.zip` backup (consistent SQLite snapshot + all files in `uploads/` + `manifest.json`).
pub async fn create_backup(
  store : Store,
  data_dir : String,
  uploads_dir : String,
) -> BackupEntry {
  let dir = backup_dir(data_dir)
  @fs.mkdir(dir, permission=0o755, recursive=true, allow_exist=true) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to create backups directory: \{@debug.to_string(e)}",
      )
  }
  let ts = local_ts_suffix(@plugin_kit.now_sec())
  let mut name = "crm-\{ts}.zip"
  let mut target = "\{dir}/\{name}"
  if (@fs.exists(target) catch { _ => false }) {
    let mut i = 1
    while true {
      let cand = "crm-\{ts}-\{i}.zip"
      let cand_path = "\{dir}/\{cand}"
      if !(@fs.exists(cand_path) catch { _ => false }) {
        name = cand
        target = cand_path
        break
      }
      i += 1
    }
  }

  let tmp_db = "\{dir}/.tmp-\{name}.db"
  if (@fs.exists(tmp_db) catch { _ => false }) {
    @fs.remove(tmp_db) catch { _ => () }
  }
  store.backup_to(tmp_db)
  defer (@fs.remove(tmp_db) catch { _ => () })

  let db_data = @fs.read_file(tmp_db) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to read snapshot db: \{@debug.to_string(e)}",
      )
  }
  let upload_entries : Array[(String, Bytes)] = []
  if (@fs.exists(uploads_dir) catch { _ => false }) {
    let names = @fs.readdir(uploads_dir) catch { _ => [] }
    for fname in names {
      let fpath = "\{uploads_dir}/\{fname}"
      let kind = @fs.kind(fpath) catch { _ => continue }
      if kind != @fs.Regular {
        continue
      }
      let fdata = @fs.read_file(fpath) catch { _ => continue }
      upload_entries.push((fname, fdata.binary()))
    }
  }

  let manifest_obj : Map[String, Json] = Map([])
  manifest_obj["version"] = Json::number(1.0)
  manifest_obj["createdAt"] = Json::string(@plugin_kit.now_iso())
  manifest_obj["uploads"] = Json::number(upload_entries.length().to_double())
  let manifest_bytes = @utf8.encode(Json::object(manifest_obj).stringify())

  let entries : Array[ZipWriteEntry] = [
    { name: "manifest.json", data: manifest_bytes, compress: true },
    { name: BACKUP_DB_ENTRY, data: db_data.binary(), compress: true },
  ]
  for pair in upload_entries {
    let (fname, fbytes) = pair
    entries.push({
      name: "\{BACKUP_UPLOADS_PREFIX}\{fname}",
      data: fbytes,
      compress: false,
    })
  }
  let zip_bytes = build_zip(entries)

  @fs.write_file(target, zip_bytes) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to write backup archive: \{@debug.to_string(e)}",
      )
  }

  let (size, created_at) = match stat_regular_file(target) {
    Some((sz, mt)) => (sz, @plugin_kit.format_iso_ms(mt * 1000L))
    None => (zip_bytes.length().to_int64(), @plugin_kit.now_iso())
  }
  { name, size, created_at }
}

///|
/// Restore a `.zip` (DB + uploads) or legacy `.db` (DB only) backup.
/// Returns `false` if the backup does not exist or is invalid.
pub async fn restore_backup(
  store : Store,
  data_dir : String,
  uploads_dir : String,
  name : String,
) -> Bool {
  let src = match resolve_backup_path(data_dir, name) {
    Some(p) => p
    None => return false
  }
  if name.has_suffix(".db") {
    let raw = @fs.read_file(src) catch {
      e =>
        raise @plugin_kit.Internal(
          "Failed to read legacy backup: \{@debug.to_string(e)}",
        )
    }
    store.close()
    @fs.write_file(store.db_path, raw.binary()) catch {
      e => {
        store.reopen() catch { _ => () }
        raise @plugin_kit.Internal(
          "Failed to overwrite database: \{@debug.to_string(e)}",
        )
      }
    }
    clear_wal_shm(store.db_path)
    store.reopen()
    return true
  }

  // .zip archive restore
  let archive_data = @fs.read_file(src) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to read backup archive: \{@debug.to_string(e)}",
      )
  }
  let files = parse_zip(archive_data.binary())
  let db_bytes = match files.get(BACKUP_DB_ENTRY) {
    Some(b) => b
    None => return false
  }

  let ts = local_ts_suffix(@plugin_kit.now_sec())
  let parent = parent_dir(uploads_dir)
  @fs.mkdir(parent, permission=0o755, recursive=true, allow_exist=true) catch {
    _ => ()
  }
  let staging = "\{parent}/.uploads-restore-\{ts}"
  if (@fs.exists(staging) catch { _ => false }) {
    @fs.rmdir(staging, recursive=true) catch { _ => () }
  }
  @fs.mkdir(staging, permission=0o755, recursive=true, allow_exist=true) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to create restore staging dir: \{@debug.to_string(e)}",
      )
  }

  errdefer (@fs.rmdir(staging, recursive=true) catch { _ => () })
  for entry_path, buf in files {
    if !entry_path.has_prefix(BACKUP_UPLOADS_PREFIX) {
      continue
    }
    let fname = entry_path[BACKUP_UPLOADS_PREFIX.length():].to_owned()
    if fname == "" ||
      fname.contains("/") ||
      fname.contains("\\") ||
      fname == "." ||
      fname == ".." {
      continue
    }
    @fs.write_file("\{staging}/\{fname}", buf) catch {
      e =>
        raise @plugin_kit.Internal(
          "Failed to stage upload file '\{fname}': \{@debug.to_string(e)}",
        )
    }
  }

  // 1) Replace database
  store.close()
  @fs.write_file(store.db_path, db_bytes) catch {
    e => {
      store.reopen() catch { _ => () }
      raise @plugin_kit.Internal(
        "Failed to restore database: \{@debug.to_string(e)}",
      )
    }
  }
  clear_wal_shm(store.db_path)

  // 2) Atomically swap uploads dir (keeping old dir as uploads.bak-<ts>)
  if (@fs.exists(uploads_dir) catch { _ => false }) {
    let mut bak_path = "\{parent}/uploads.bak-\{ts}"
    if (@fs.exists(bak_path) catch { _ => false }) {
      let mut k = 1
      while (@fs.exists("\{bak_path}-\{k}") catch { _ => false }) {
        k += 1
      }
      bak_path = "\{bak_path}-\{k}"
    }
    let _ = rename_path(uploads_dir, bak_path)
  }
  if !rename_path(staging, uploads_dir) {
    @fs.rmdir(staging, recursive=true) catch { _ => () }
    store.reopen()
    raise @plugin_kit.Internal("Failed to move staged uploads into place")
  }

  store.reopen()
  true
}

///|
pub async fn delete_backup(data_dir : String, name : String) -> Bool {
  let full = match resolve_backup_path(data_dir, name) {
    Some(p) => p
    None => return false
  }
  @fs.remove(full) catch {
    e =>
      raise @plugin_kit.Internal(
        "Failed to delete backup: \{@debug.to_string(e)}",
      )
  }
  true
}
