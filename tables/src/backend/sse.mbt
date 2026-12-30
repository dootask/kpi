///|
/// Per-table Server-Sent Events pub/sub hub.
pub struct SseHub {
  mut next_id : Int64
  channels : Map[String, Map[Int64, @aqueue.Queue[String]]]
}

///|
pub fn SseHub::new() -> SseHub {
  { next_id: 1L, channels: Map([]) }
}

///|
pub fn SseHub::subscribe(
  self : SseHub,
  table_id : String,
) -> (Int64, @aqueue.Queue[String]) {
  let sub_id = self.next_id
  self.next_id = sub_id + 1L
  let queue : @aqueue.Queue[String] = @aqueue.Queue(
    kind=@aqueue.DiscardOldest(64),
  )
  match self.channels.get(table_id) {
    Some(subs) => subs[sub_id] = queue
    None => {
      let subs : Map[Int64, @aqueue.Queue[String]] = Map([])
      subs[sub_id] = queue
      self.channels[table_id] = subs
    }
  }
  (sub_id, queue)
}

///|
pub fn SseHub::unsubscribe(
  self : SseHub,
  table_id : String,
  sub_id : Int64,
) -> Unit {
  if self.channels.get(table_id) is Some(subs) {
    if subs.get(sub_id) is Some(q) {
      q.close()
    }
    subs.remove(sub_id)
    if subs.is_empty() {
      self.channels.remove(table_id)
    }
  }
}

///|
pub fn SseHub::broadcast(
  self : SseHub,
  table_id : String,
  event_name : String,
  payload : Json,
) -> Unit {
  if self.channels.get(table_id) is Some(subs) {
    let frame = "event: \{event_name}\ndata: \{payload.stringify()}\n\n"
    for _, q in subs {
      let _ = q.try_put(frame) catch { _ => false }
    }
  }
}

///|
/// Stream SSE frames for `table_id` until client disconnects.
pub async fn SseHub::stream_table(
  self : SseHub,
  table_id : String,
  conn : @http.ServerConnection,
  keepalive_ms~ : Int32 = 25_000,
) -> Unit {
  let (sub_id, queue) = self.subscribe(table_id)
  defer self.unsubscribe(table_id, sub_id)

  let headers : Map[@http.CaseInsensitiveString, String] = Map([])
  headers[@http.CaseInsensitiveString("Content-Type")] = "text/event-stream; charset=utf-8"
  headers[@http.CaseInsensitiveString("Cache-Control")] = "no-cache, no-transform"
  headers[@http.CaseInsensitiveString("Connection")] = "keep-alive"
  headers[@http.CaseInsensitiveString("X-Accel-Buffering")] = "no"

  conn.send_response(200, "OK", extra_headers=headers)
  let init_obj : Map[String, Json] = Map([])
  init_obj["table_id"] = Json::string(table_id)
  let init_frame = "event: connected\ndata: \{Json::object(init_obj).stringify()}\n\n"
  conn.write(init_frame) catch { _ => return }
  conn.flush() catch { _ => return }

  while true {
    let next_msg : String? = @async.with_timeout_opt(keepalive_ms, () => {
      queue.get()
    }) catch {
      _ => return
    }
    match next_msg {
      Some(frame) => {
        conn.write(frame) catch { _ => return }
        conn.flush() catch { _ => return }
      }
      None => {
        conn.write(": keepalive\n\n") catch { _ => return }
        conn.flush() catch { _ => return }
      }
    }
  }
}
