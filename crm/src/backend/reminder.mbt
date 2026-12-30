///|
/// Daily follow-up due reminder job (09:00 container local time + manual admin trigger).

///|
#derive(Eq, @debug.Debug)
pub(all) struct ReminderResult {
  upcoming : Int32
  due : Int32
  skipped : Bool
}

///|
pub fn ReminderResult::to_json(self : ReminderResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["upcoming"] = Json::number(self.upcoming.to_double())
  obj["due"] = Json::number(self.due.to_double())
  obj["skipped"] = Json::boolean(self.skipped)
  Json::object(obj)
}

///|
pub async fn AppState::run_follow_reminder(self : AppState) -> ReminderResult {
  let enabled = self.store.is_notify_enabled()
  let bot_cfg = self.store.get_bot_config()
  let has_sender = self.send_msg_hook is Some(_) ||
    (bot_cfg.token is Some(t) && t != "")
  if !enabled || !has_sender {
    return { upcoming: 0, due: 0, skipped: true }
  }

  let mut upcoming : Int32 = 0
  let mut due : Int32 = 0

  let tomorrow = self.store.db_local_date(offset_days=1)
  let tomorrow_targets = self.store.list_due_follow_targets(tomorrow)
  for t in tomorrow_targets {
    let label = if t.entity_type == "customer" { "客户" } else { "商机" }
    let text = "⏰ 提醒：\{label}「\{t.name}」明天（\{tomorrow}）需要跟进"
    if self.send_task_message(Some(t.dialog_id), text) {
      upcoming += 1
    }
  }

  let today = self.store.db_local_date(offset_days=0)
  let today_targets = self.store.list_due_follow_targets(today)
  for t in today_targets {
    let label = if t.entity_type == "customer" { "客户" } else { "商机" }
    let text = "⚠️ 提醒：\{label}「\{t.name}」今天（\{today}）需要跟进"
    if self.send_task_message(Some(t.dialog_id), text) {
      due += 1
    }
  }

  { upcoming, due, skipped: false }
}

///|
/// Background scheduler mirroring Nitro's `0 9 * * *` scheduledTask (container local TZ).
pub async fn AppState::run_daily_reminder_scheduler(self : AppState) -> Unit {
  let mut last_run_date = ""
  let mut last_badge_date = ""
  @plugin_kit.run_periodic(
    30_000,
    async fn() {
      let (local_date, hm) = local_date_and_hm(@plugin_kit.now_sec())
      // Refresh overdue badges once a day after midnight when date('now') rolls over.
      if hm == "00:05" && last_badge_date != local_date {
        last_badge_date = local_date
        self.sync_all_overdue_badges()
      }
      if hm == "09:00" && last_run_date != local_date {
        last_run_date = local_date
        self.sync_all_overdue_badges()
        let res = self.run_follow_reminder() catch {
          e => {
            println(
              "[crm] follow-reminder failed: \{@plugin_kit.api_fail_message(@plugin_kit.to_api_fail(e))}",
            )
            return
          }
        }
        println("[crm] follow-reminder: \{res.to_json().stringify()}")
      }
    },
    label="crm:follow-reminder",
    run_immediately=false,
  )
}
