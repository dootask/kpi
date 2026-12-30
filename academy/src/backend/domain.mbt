///|
/// Pure business domain logic for Academy:
/// - Grading engine (single, multiple with half/all partial credit, judge, blank, essay)
/// - Random paper generation & option shuffling using cryptographic randomness
/// - Anti-counterfeit certificate code generation & holder name privacy masking
/// - Spreadsheet formula injection & XSS sanitization

///|
pub fn round_score(v : Double) -> Double {
  let scaled = (v * 10.0 + 0.000001).to_int64()
  scaled.to_double() / 10.0
}

///|
/// Mask learner name for public certificate verification privacy isolation.
/// - 1 char: "*"
/// - 2 chars (e.g. "张三"): "张*"
/// - 3+ chars (e.g. "王小明"): "王*明"
/// - English names with space (e.g. "Alice Chen"): "A***n"
pub fn mask_holder_name(name : String) -> String {
  let trimmed = name.trim().to_owned()
  let chars : Array[Char] = []
  for ch in trimmed {
    chars.push(ch)
  }
  let n = chars.length()
  if n == 0 {
    return "***"
  }
  if n == 1 {
    return "*"
  }
  if n == 2 {
    let b = StringBuilder()
    b.write_char(chars[0])
    b.write_char('*')
    return b.to_string()
  }
  let b = StringBuilder()
  b.write_char(chars[0])
  let stars = if n - 2 > 3 { 3 } else { n - 2 }
  for _ in 0..<stars {
    b.write_char('*')
  }
  b.write_char(chars[n - 1])
  b.to_string()
}

///|
/// Generate anti-counterfeit certificate verification code `CERT-YYYY-XXXXXX`
/// using cryptographically secure random bytes.
pub async fn generate_cert_code(issued_at_ms : Int64) -> String noraise {
  let dt = @plugin_kit.unix_ms_to_datetime(issued_at_ms)
  let alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
  let raw = @plugin_kit.random_bytes(8)
  let b = StringBuilder()
  b.write_string("CERT-")
  b.write_string(dt.year.to_string())
  b.write_char('-')
  for i in 0..<6 {
    let byte_val = raw[i].to_int()
    let idx = byte_val % alphabet.length()
    b.write_char(alphabet[idx].to_int().unsafe_to_char())
  }
  b.to_string()
}

///|
/// Sanitize imported cell text against spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`)
/// and strip dangerous HTML/script payloads.
pub fn sanitize_import_text(raw : String) -> String raise @plugin_kit.ApiFail {
  let trimmed = raw.trim().to_owned()
  let lower = trimmed.to_lower()
  if lower.contains("<script") ||
    lower.contains("javascript:") ||
    lower.contains("onerror=") ||
    lower.contains("onload=") ||
    lower.contains("<svg") ||
    lower.contains("<iframe") {
    raise @plugin_kit.BadRequest(
      "XSS_CONTENT_BLOCKED",
      "检测到潜在脚本或危险 HTML 注入内容，已拦截导入",
    )
  }
  if trimmed.length() > 0 {
    let first = trimmed[0]
    if first == '=' || first == '+' || first == '@' || first == '\t' || first == '\r' {
      return "'" + trimmed
    }
    // Leading '-' could be negative number or formula; only neutralize if followed by formula-like chars
    if first == '-' && trimmed.length() > 1 {
      let second = trimmed[1]
      let is_digit = second >= '0' && second <= '9'
      if !is_digit {
        return "'" + trimmed
      }
    }
  }
  trimmed
}

///|
/// Normalize question type to one of the 5 supported types.
pub fn normalize_q_type(raw : String) -> String raise @plugin_kit.ApiFail {
  match raw.trim().to_owned().to_lower() {
    "single" | "单选" | "单选题" => "single"
    "multiple" | "多选" | "多选题" => "multiple"
    "judge" | "判断" | "判断题" => "judge"
    "blank" | "填空" | "填空题" => "blank"
    "essay" | "简答" | "简答题" => "essay"
    other =>
      raise @plugin_kit.BadRequest(
        "INVALID_QUESTION_TYPE",
        "不支持的题型: \{other}",
      )
  }
}

///|
pub fn normalize_difficulty(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "easy" | "易" | "简单" => "easy"
    "hard" | "难" | "困难" => "hard"
    _ => "medium"
  }
}

///|
pub fn normalize_partial_rule(raw : String) -> String {
  match raw.trim().to_owned().to_lower() {
    "all" | "strict" | "全对得分" => "all"
    _ => "half"
  }
}

///|
fn json_to_string_set(v : Json) -> Array[String] {
  let out : Array[String] = []
  fn push_unique(arr : Array[String], s : String) -> Unit {
    let norm = s.trim().to_owned().to_upper()
    if norm == "" {
      return
    }
    for existing in arr {
      if existing == norm {
        return
      }
    }
    arr.push(norm)
  }

  match v {
    Array(items) =>
      for item in items {
        match item {
          String(s) => push_unique(out, s)
          _ => ()
        }
      }
    String(s) =>
      for seg in s.split(",") {
        push_unique(out, seg.to_owned())
      }
    _ => ()
  }
  out.sort()
  out
}

///|
fn json_to_blank_answers(v : Json) -> Array[String] {
  let out : Array[String] = []
  match v {
    Array(items) =>
      for item in items {
        match item {
          String(s) => out.push(s.trim().to_owned())
          Number(n, ..) => out.push(n.to_string())
          _ => ()
        }
      }
    String(s) => {
      let t = s.trim().to_owned()
      if t != "" {
        for seg in t.split("|") {
          let part = seg.trim().to_owned()
          if part != "" {
            out.push(part)
          }
        }
      }
    }
    _ => ()
  }
  out
}

///|
fn normalize_judge_value(v : Json) -> String {
  match v {
    True => "T"
    False => "F"
    String(s) => {
      let u = s.trim().to_owned().to_upper()
      match u {
        "T" | "TRUE" | "A" | "YES" | "对" | "正确" => "T"
        "F" | "FALSE" | "B" | "NO" | "错" | "错误" => "F"
        _ => u
      }
    }
    _ => ""
  }
}

///|
fn normalize_single_value(v : Json) -> String {
  match v {
    String(s) => s.trim().to_owned().to_upper()
    Array(arr) =>
      if arr.length() > 0 {
        match arr[0] {
          String(s) => s.trim().to_owned().to_upper()
          _ => ""
        }
      } else {
        ""
      }
    _ => ""
  }
}

///|
/// Grade a single paper question against the examinee's answer.
/// Supports all 5 question types:
/// - `single`: exact match
/// - `multiple`: exact match -> full score; subset with no wrong selections -> half score if rule == "half", else 0
/// - `judge`: normalized T/F match
/// - `blank`: case-insensitive trimmed match against any accepted answer variant (separated by `|` or JSON array)
/// - `essay`: flagged `needs_manual = true` with 0 awarded until instructor grades
pub fn grade_paper_question(
  q : PaperQuestion,
  user_answer : Json?,
) -> QuestionGradeResult {
  let max_score = q.score
  if q.q_type == "essay" {
    return {
      awarded: 0.0,
      max_score,
      correct: false,
      partial: false,
      needs_manual: true,
      comment: "",
    }
  }
  let ans = match user_answer {
    Some(v) => v
    None =>
      return {
        awarded: 0.0,
        max_score,
        correct: false,
        partial: false,
        needs_manual: false,
        comment: "",
      }
  }

  match q.q_type {
    "single" => {
      let expected = normalize_single_value(q.correct_answer)
      let got = normalize_single_value(ans)
      let ok = expected != "" && expected == got
      {
        awarded: if ok { max_score } else { 0.0 },
        max_score,
        correct: ok,
        partial: false,
        needs_manual: false,
        comment: "",
      }
    }
    "judge" => {
      let expected = normalize_judge_value(q.correct_answer)
      let got = normalize_judge_value(ans)
      let ok = expected != "" && expected == got
      {
        awarded: if ok { max_score } else { 0.0 },
        max_score,
        correct: ok,
        partial: false,
        needs_manual: false,
        comment: "",
      }
    }
    "multiple" => {
      let expected = json_to_string_set(q.correct_answer)
      let got = json_to_string_set(ans)
      if expected.is_empty() || got.is_empty() {
        return {
          awarded: 0.0,
          max_score,
          correct: false,
          partial: false,
          needs_manual: false,
          comment: "",
        }
      }
      // Check if every chosen option is in expected
      let mut all_valid = true
      for g in got {
        let mut found = false
        for e in expected {
          if g == e {
            found = true
            break
          }
        }
        if !found {
          all_valid = false
          break
        }
      }
      if !all_valid {
        return {
          awarded: 0.0,
          max_score,
          correct: false,
          partial: false,
          needs_manual: false,
          comment: "",
        }
      }
      if got.length() == expected.length() {
        return {
          awarded: max_score,
          max_score,
          correct: true,
          partial: false,
          needs_manual: false,
          comment: "",
        }
      }
      // Subset selected (missed some, no wrong options)
      if q.partial_credit_rule == "half" {
        return {
          awarded: round_score(max_score / 2.0),
          max_score,
          correct: false,
          partial: true,
          needs_manual: false,
          comment: "",
        }
      }
      {
        awarded: 0.0,
        max_score,
        correct: false,
        partial: false,
        needs_manual: false,
        comment: "",
      }
    }
    "blank" => {
      let expected_list = json_to_blank_answers(q.correct_answer)
      let got_str = match ans {
        String(s) => s.trim().to_owned().to_lower()
        Array(arr) =>
          if arr.length() > 0 {
            match arr[0] {
              String(s) => s.trim().to_owned().to_lower()
              _ => ""
            }
          } else {
            ""
          }
        _ => ""
      }
      if got_str == "" || expected_list.is_empty() {
        return {
          awarded: 0.0,
          max_score,
          correct: false,
          partial: false,
          needs_manual: false,
          comment: "",
        }
      }
      let mut matched = false
      for cand in expected_list {
        if cand.to_lower() == got_str {
          matched = true
          break
        }
      }
      {
        awarded: if matched { max_score } else { 0.0 },
        max_score,
        correct: matched,
        partial: false,
        needs_manual: false,
        comment: "",
      }
    }
    _ =>
      {
        awarded: 0.0,
        max_score,
        correct: false,
        partial: false,
        needs_manual: false,
        comment: "",
      }
  }
}

///|
/// Grade an entire attempt's objective questions and determine whether manual review is required.
/// Returns `(grading_map, objective_score, has_essay)`.
pub fn grade_attempt_objective(
  paper : Array[PaperQuestion],
  answers : Map[String, Json],
) -> (Map[String, QuestionGradeResult], Double, Bool) {
  let grading : Map[String, QuestionGradeResult] = Map([])
  let mut obj_score = 0.0
  let mut has_essay = false
  for q in paper {
    let res = grade_paper_question(q, answers.get(q.question_id))
    if res.needs_manual {
      has_essay = true
    } else {
      obj_score += res.awarded
    }
    grading[q.question_id] = res
  }
  (grading, round_score(obj_score), has_essay)
}

///|
/// Cryptographic Fisher-Yates shuffle of an array using OS random bytes.
pub async fn[T] crypto_shuffle(items : Array[T]) -> Array[T] noraise {
  let out : Array[T] = []
  for item in items {
    out.push(item)
  }
  let n = out.length()
  if n <= 1 {
    return out
  }
  let rand = @plugin_kit.random_bytes(n * 2)
  let mut i = n - 1
  while i > 0 {
    let b0 = rand[i * 2].to_int()
    let b1 = rand[i * 2 + 1].to_int()
    let r = ((b0 << 8) | b1) % (i + 1)
    let tmp = out[i]
    out[i] = out[r]
    out[r] = tmp
    i -= 1
  }
  out
}

///|
/// Shuffle options for single/multiple choice questions and remap option keys A/B/C/D...
/// AND remap `correct_answer` accordingly so grading remains exact!
pub async fn shuffle_question_options(q : PaperQuestion) -> PaperQuestion noraise {
  if (q.q_type != "single" && q.q_type != "multiple") || q.options.length() <= 1 {
    return q
  }
  let shuffled = crypto_shuffle(q.options)
  let key_letters = ["A", "B", "C", "D", "E", "F", "G", "H"]
  let old_to_new : Map[String, String] = Map([])
  let remapped_opts : Array[QuestionOption] = []
  for i in 0..<shuffled.length() {
    let new_key = if i < key_letters.length() {
      key_letters[i]
    } else {
      "O\{i + 1}"
    }
    old_to_new[shuffled[i].key.to_upper()] = new_key
    remapped_opts.push({ key: new_key, text: shuffled[i].text })
  }
  let new_answer = match q.q_type {
    "single" => {
      let old_k = normalize_single_value(q.correct_answer)
      Json::string(old_to_new.get(old_k).unwrap_or(old_k))
    }
    "multiple" => {
      let old_keys = json_to_string_set(q.correct_answer)
      let mapped : Array[String] = []
      for ok in old_keys {
        mapped.push(old_to_new.get(ok).unwrap_or(ok))
      }
      mapped.sort()
      Json::array(mapped.map(k => Json::string(k)))
    }
    _ => q.correct_answer
  }
  { ..q, options: remapped_opts, correct_answer: new_answer }
}

///|
/// Assemble an exam paper for an attempt:
/// - `fixed` mode: picks questions from `exam.question_refs`
/// - `random` mode: draws matching questions per `exam.random_rules` using cryptographic shuffle (deduplicated)
/// - Applies `exam.partial_credit_rule` override and option shuffling when `exam.shuffle_options == true`.
pub async fn assemble_exam_paper(
  exam : ExamRecord,
  all_questions : Array[QuestionItem],
) -> Array[PaperQuestion] raise @plugin_kit.ApiFail {
  let by_id : Map[String, QuestionItem] = Map([])
  for q in all_questions {
    by_id[q.id] = q
  }

  let raw_paper : Array[PaperQuestion] = []

  if exam.mode == "random" {
    let picked : Map[String, Bool] = Map([])
    for rule in exam.random_rules {
      let candidates : Array[QuestionItem] = []
      for q in all_questions {
        if picked.contains(q.id) {
          continue
        }
        if rule.category != "" && q.category != rule.category {
          continue
        }
        if rule.q_type != "" && q.q_type != rule.q_type {
          continue
        }
        if rule.difficulty != "" && q.difficulty != rule.difficulty {
          continue
        }
        candidates.push(q)
      }
      let shuffled = crypto_shuffle(candidates)
      let take = if rule.count < shuffled.length() {
        rule.count
      } else {
        shuffled.length()
      }
      for i in 0..<take {
        let q = shuffled[i]
        picked[q.id] = true
        raw_paper.push({
          question_id: q.id,
          q_type: q.q_type,
          category: q.category,
          difficulty: q.difficulty,
          stem: q.stem,
          options: q.options,
          correct_answer: q.answer,
          explanation: q.explanation,
          score: rule.score_per_question,
          partial_credit_rule: exam.partial_credit_rule,
        })
      }
    }
  } else {
    for r in exam.question_refs {
      match by_id.get(r.question_id) {
        Some(q) =>
          raw_paper.push({
            question_id: q.id,
            q_type: q.q_type,
            category: q.category,
            difficulty: q.difficulty,
            stem: q.stem,
            options: q.options,
            correct_answer: q.answer,
            explanation: q.explanation,
            score: r.score,
            partial_credit_rule: exam.partial_credit_rule,
          })
        None => ()
      }
    }
  }

  if raw_paper.is_empty() {
    raise @plugin_kit.BadRequest(
      "EMPTY_EXAM_PAPER",
      "当前试卷配置未匹配到任何有效题目，请联系管理员检查题库与抽卷规则",
    )
  }

  if !exam.shuffle_options {
    return raw_paper
  }
  let final_paper : Array[PaperQuestion] = []
  for pq in raw_paper {
    final_paper.push(shuffle_question_options(pq))
  }
  final_paper
}

///|
/// Determine whether answers & scores should be revealed to a user for a given attempt & exam.
/// Returns `(reveal_answers, reveal_score)`.
pub fn evaluate_reveal_policy(
  exam : ExamRecord,
  attempt : AttemptRecord,
  is_admin : Bool,
  now_ms : Int64,
) -> (Bool, Bool) {
  if is_admin {
    if attempt.status == "in_progress" {
      return (false, false)
    }
    return (true, true)
  }
  if attempt.status == "in_progress" {
    return (false, false)
  }
  if exam.answer_policy == "after_deadline" {
    match exam.end_at {
      Some(end_ts) if now_ms < end_ts => return (false, false)
      _ => ()
    }
  }
  (true, true)
}
