///|
pub const APP_VERSION : String = "0.1.0"

///|
pub const DEFAULT_BOT_NAME : String = "企业培训助手"

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  version : String
  admin_user_ids : Array[Int32]
  skip_seed : Bool
  dev_bypass_auth : Bool
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AuthUser {
  userid : Int32
  nickname : String
  email : String
  avatar : String
  is_admin : Bool
  token : String
}

///|
pub fn AuthUser::to_json(self : AuthUser) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  if self.email != "" {
    obj["email"] = Json::string(self.email)
  }
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  obj["isAdmin"] = Json::boolean(self.is_admin)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct BotConfig {
  userid : Int32?
  token : String?
  name : String
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct CourseAttachment {
  id : String
  course_id : String
  chapter_id : String
  filename : String
  ext : String
  mime : String
  size : Int32
  stored_path : String
  uploaded_by : Int32
  created_at : Int64
}

///|
pub fn CourseAttachment::to_json(self : CourseAttachment) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["courseId"] = Json::string(self.course_id)
  obj["chapterId"] = Json::string(self.chapter_id)
  obj["filename"] = Json::string(self.filename)
  obj["ext"] = Json::string(self.ext)
  obj["mime"] = Json::string(self.mime)
  obj["size"] = Json::number(self.size.to_double())
  obj["uploadedBy"] = Json::number(self.uploaded_by.to_double())
  obj["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct CourseChapter {
  id : String
  course_id : String
  title : String
  content_md : String
  sort_order : Int32
  duration_minutes : Int32
  required : Bool
  created_at : Int64
  updated_at : Int64
  mut completed : Bool
  mut study_seconds : Int32
  mut completed_at : Int64?
  mut attachments : Array[CourseAttachment]
}

///|
pub fn CourseChapter::to_json(self : CourseChapter) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["courseId"] = Json::string(self.course_id)
  obj["title"] = Json::string(self.title)
  obj["contentMd"] = Json::string(self.content_md)
  obj["sortOrder"] = Json::number(self.sort_order.to_double())
  obj["durationMinutes"] = Json::number(self.duration_minutes.to_double())
  obj["required"] = Json::boolean(self.required)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  obj["completed"] = Json::boolean(self.completed)
  obj["studySeconds"] = Json::number(self.study_seconds.to_double())
  obj["completedAt"] = match self.completed_at {
    Some(ts) => Json::number(ts.to_double())
    None => Json::null()
  }
  obj["attachments"] = Json::array(self.attachments.map(a => a.to_json()))
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct TargetRef {
  id : Int32
  name : String
}

///|
pub fn TargetRef::to_json(self : TargetRef) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct CourseAssignment {
  id : String
  course_id : String
  target_type : String // "all" | "department" | "users"
  target_ids : Array[Int32]
  target_names : Array[TargetRef]
  due_at : Int64?
  assigned_by : Int32
  assigned_by_name : String
  created_at : Int64
}

///|
pub fn CourseAssignment::to_json(self : CourseAssignment) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["courseId"] = Json::string(self.course_id)
  obj["targetType"] = Json::string(self.target_type)
  obj["targetIds"] = Json::array(
    self.target_ids.map(id => Json::number(id.to_double())),
  )
  obj["targetNames"] = Json::array(self.target_names.map(t => t.to_json()))
  obj["dueAt"] = match self.due_at {
    Some(ts) => Json::number(ts.to_double())
    None => Json::null()
  }
  obj["assignedBy"] = Json::number(self.assigned_by.to_double())
  obj["assignedByName"] = Json::string(self.assigned_by_name)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct LearnerCourseStatus {
  user_id : Int32
  user_name : String
  completed_chapters : Int32
  required_completed : Int32
  total_chapters : Int32
  required_chapters : Int32
  percent : Int32
  study_seconds : Int32
  completed : Bool
  last_study_at : Int64?
}

///|
pub fn LearnerCourseStatus::to_json(self : LearnerCourseStatus) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["completedChapters"] = Json::number(self.completed_chapters.to_double())
  obj["requiredCompleted"] = Json::number(self.required_completed.to_double())
  obj["totalChapters"] = Json::number(self.total_chapters.to_double())
  obj["requiredChapters"] = Json::number(self.required_chapters.to_double())
  obj["percent"] = Json::number(self.percent.to_double())
  obj["studySeconds"] = Json::number(self.study_seconds.to_double())
  obj["completed"] = Json::boolean(self.completed)
  obj["lastStudyAt"] = match self.last_study_at {
    Some(ts) => Json::number(ts.to_double())
    None => Json::null()
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct CourseSummary {
  id : String
  title : String
  description : String
  category : String
  cover_color : String
  cover_icon : String
  required : Bool
  estimated_minutes : Int32
  linked_exam_id : String
  linked_exam_title : String
  status : String
  created_by : Int32
  created_by_name : String
  created_at : Int64
  updated_at : Int64
  total_chapters : Int32
  required_chapters : Int32
  my_completed_chapters : Int32
  my_completed_required : Int32
  my_percent : Int32
  my_study_seconds : Int32
  exam_unlocked : Bool
  learner_count : Int32
  completed_learner_count : Int32
  overall_completion_rate : Int32
  assignments : Array[CourseAssignment]
}

///|
pub fn CourseSummary::to_json(self : CourseSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["category"] = Json::string(self.category)
  obj["coverColor"] = Json::string(self.cover_color)
  obj["coverIcon"] = Json::string(self.cover_icon)
  obj["required"] = Json::boolean(self.required)
  obj["estimatedMinutes"] = Json::number(self.estimated_minutes.to_double())
  obj["linkedExamId"] = Json::string(self.linked_exam_id)
  obj["linkedExamTitle"] = Json::string(self.linked_exam_title)
  obj["status"] = Json::string(self.status)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  obj["totalChapters"] = Json::number(self.total_chapters.to_double())
  obj["requiredChapters"] = Json::number(self.required_chapters.to_double())
  obj["myCompletedChapters"] = Json::number(
    self.my_completed_chapters.to_double(),
  )
  obj["myCompletedRequired"] = Json::number(
    self.my_completed_required.to_double(),
  )
  obj["myPercent"] = Json::number(self.my_percent.to_double())
  obj["myStudySeconds"] = Json::number(self.my_study_seconds.to_double())
  obj["examUnlocked"] = Json::boolean(self.exam_unlocked)
  obj["learnerCount"] = Json::number(self.learner_count.to_double())
  obj["completedLearnerCount"] = Json::number(
    self.completed_learner_count.to_double(),
  )
  obj["overallCompletionRate"] = Json::number(
    self.overall_completion_rate.to_double(),
  )
  obj["assignments"] = Json::array(self.assignments.map(a => a.to_json()))
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct QuestionOption {
  key : String
  text : String
}

///|
pub fn QuestionOption::to_json(self : QuestionOption) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["key"] = Json::string(self.key)
  obj["text"] = Json::string(self.text)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct QuestionItem {
  id : String
  q_type : String // "single" | "multiple" | "judge" | "blank" | "essay"
  category : String
  difficulty : String // "easy" | "medium" | "hard"
  stem : String
  options : Array[QuestionOption]
  answer : Json // String for single/judge/essay, Array[String] for multiple/blank
  explanation : String
  default_score : Double
  partial_credit_rule : String // "half" | "all"
  created_by : Int32
  created_at : Int64
  updated_at : Int64
}

///|
pub fn QuestionItem::to_json(self : QuestionItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["qType"] = Json::string(self.q_type)
  obj["category"] = Json::string(self.category)
  obj["difficulty"] = Json::string(self.difficulty)
  obj["stem"] = Json::string(self.stem)
  obj["options"] = Json::array(self.options.map(o => o.to_json()))
  obj["answer"] = self.answer
  obj["explanation"] = Json::string(self.explanation)
  obj["defaultScore"] = Json::number(self.default_score)
  obj["partialCreditRule"] = Json::string(self.partial_credit_rule)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct FixedQuestionRef {
  question_id : String
  score : Double
}

///|
pub fn FixedQuestionRef::to_json(self : FixedQuestionRef) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["questionId"] = Json::string(self.question_id)
  obj["score"] = Json::number(self.score)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct RandomRule {
  category : String // "" means any
  q_type : String // "" means any
  difficulty : String // "" means any
  count : Int32
  score_per_question : Double
}

///|
pub fn RandomRule::to_json(self : RandomRule) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["category"] = Json::string(self.category)
  obj["qType"] = Json::string(self.q_type)
  obj["difficulty"] = Json::string(self.difficulty)
  obj["count"] = Json::number(self.count.to_double())
  obj["scorePerQuestion"] = Json::number(self.score_per_question)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct ExamRecord {
  id : String
  title : String
  description : String
  category : String
  mode : String // "fixed" | "random"
  question_refs : Array[FixedQuestionRef]
  random_rules : Array[RandomRule]
  shuffle_options : Bool
  duration_minutes : Int32
  pass_score : Double
  total_score : Double
  max_attempts : Int32
  max_tab_switches : Int32
  force_submit_on_switch : Bool
  answer_policy : String // "immediate" | "after_deadline"
  start_at : Int64?
  end_at : Int64?
  linked_course_id : String
  partial_credit_rule : String // "half" | "all"
  cert_enabled : Bool
  cert_title : String
  status : String // "published" | "draft" | "closed"
  created_by : Int32
  created_by_name : String
  created_at : Int64
  updated_at : Int64
}

///|
pub fn ExamRecord::to_json(self : ExamRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["title"] = Json::string(self.title)
  obj["description"] = Json::string(self.description)
  obj["category"] = Json::string(self.category)
  obj["mode"] = Json::string(self.mode)
  obj["questionRefs"] = Json::array(self.question_refs.map(r => r.to_json()))
  obj["randomRules"] = Json::array(self.random_rules.map(r => r.to_json()))
  obj["shuffleOptions"] = Json::boolean(self.shuffle_options)
  obj["durationMinutes"] = Json::number(self.duration_minutes.to_double())
  obj["passScore"] = Json::number(self.pass_score)
  obj["totalScore"] = Json::number(self.total_score)
  obj["maxAttempts"] = Json::number(self.max_attempts.to_double())
  obj["maxTabSwitches"] = Json::number(self.max_tab_switches.to_double())
  obj["forceSubmitOnSwitch"] = Json::boolean(self.force_submit_on_switch)
  obj["answerPolicy"] = Json::string(self.answer_policy)
  obj["startAt"] = match self.start_at {
    Some(ts) => Json::number(ts.to_double())
    None => Json::null()
  }
  obj["endAt"] = match self.end_at {
    Some(ts) => Json::number(ts.to_double())
    None => Json::null()
  }
  obj["linkedCourseId"] = Json::string(self.linked_course_id)
  obj["partialCreditRule"] = Json::string(self.partial_credit_rule)
  obj["certEnabled"] = Json::boolean(self.cert_enabled)
  obj["certTitle"] = Json::string(self.cert_title)
  obj["status"] = Json::string(self.status)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdByName"] = Json::string(self.created_by_name)
  obj["createdAt"] = Json::number(self.created_at.to_double())
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PaperQuestion {
  question_id : String
  q_type : String
  category : String
  difficulty : String
  stem : String
  options : Array[QuestionOption]
  correct_answer : Json
  explanation : String
  score : Double
  partial_credit_rule : String
}

///|
pub fn PaperQuestion::to_json(
  self : PaperQuestion,
  reveal_answer~ : Bool = true,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["questionId"] = Json::string(self.question_id)
  obj["qType"] = Json::string(self.q_type)
  obj["category"] = Json::string(self.category)
  obj["difficulty"] = Json::string(self.difficulty)
  obj["stem"] = Json::string(self.stem)
  obj["options"] = Json::array(self.options.map(o => o.to_json()))
  obj["score"] = Json::number(self.score)
  obj["partialCreditRule"] = Json::string(self.partial_credit_rule)
  if reveal_answer {
    obj["correctAnswer"] = self.correct_answer
    obj["explanation"] = Json::string(self.explanation)
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct QuestionGradeResult {
  awarded : Double
  max_score : Double
  correct : Bool
  partial : Bool
  needs_manual : Bool
  comment : String
}

///|
pub fn QuestionGradeResult::to_json(self : QuestionGradeResult) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["awarded"] = Json::number(self.awarded)
  obj["maxScore"] = Json::number(self.max_score)
  obj["correct"] = Json::boolean(self.correct)
  obj["partial"] = Json::boolean(self.partial)
  obj["needsManual"] = Json::boolean(self.needs_manual)
  obj["comment"] = Json::string(self.comment)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AttemptRecord {
  id : String
  exam_id : String
  exam_title : String
  user_id : Int32
  user_name : String
  status : String // "in_progress" | "pending_review" | "graded"
  paper : Array[PaperQuestion]
  answers : Map[String, Json]
  flags : Array[String]
  grading : Map[String, QuestionGradeResult]
  objective_score : Double
  subjective_score : Double
  total_score : Double
  max_score : Double
  passed : Bool
  tab_switches : Int32
  force_submitted : Bool
  started_at : Int64
  deadline_at : Int64
  submitted_at : Int64?
  graded_at : Int64?
  graded_by : Int32
  graded_by_name : String
  updated_at : Int64
  mut cert_code : String
}

///|
pub fn AttemptRecord::to_json(
  self : AttemptRecord,
  reveal_answers~ : Bool = true,
  reveal_score~ : Bool = true,
) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["examId"] = Json::string(self.exam_id)
  obj["examTitle"] = Json::string(self.exam_title)
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["userName"] = Json::string(self.user_name)
  obj["status"] = Json::string(self.status)
  obj["paper"] = Json::array(
    self.paper.map(q => q.to_json(reveal_answer=reveal_answers)),
  )
  obj["answers"] = Json::object(self.answers)
  obj["flags"] = Json::array(self.flags.map(f => Json::string(f)))
  let grading_map : Map[String, Json] = Map([])
  if reveal_answers {
    for k, v in self.grading {
      grading_map[k] = v.to_json()
    }
  }
  obj["grading"] = Json::object(grading_map)
  obj["answersRevealed"] = Json::boolean(reveal_answers)
  if reveal_score {
    obj["objectiveScore"] = Json::number(self.objective_score)
    obj["subjectiveScore"] = Json::number(self.subjective_score)
    obj["totalScore"] = Json::number(self.total_score)
    obj["passed"] = Json::boolean(self.passed)
  } else {
    obj["objectiveScore"] = Json::null()
    obj["subjectiveScore"] = Json::null()
    obj["totalScore"] = Json::null()
    obj["passed"] = Json::null()
  }
  obj["maxScore"] = Json::number(self.max_score)
  obj["tabSwitches"] = Json::number(self.tab_switches.to_double())
  obj["forceSubmitted"] = Json::boolean(self.force_submitted)
  obj["startedAt"] = Json::number(self.started_at.to_double())
  obj["deadlineAt"] = Json::number(self.deadline_at.to_double())
  obj["submittedAt"] = match self.submitted_at {
    Some(ts) => Json::number(ts.to_double())
    None => Json::null()
  }
  obj["gradedAt"] = match self.graded_at {
    Some(ts) => Json::number(ts.to_double())
    None => Json::null()
  }
  obj["gradedBy"] = Json::number(self.graded_by.to_double())
  obj["gradedByName"] = Json::string(self.graded_by_name)
  obj["updatedAt"] = Json::number(self.updated_at.to_double())
  obj["certCode"] = Json::string(self.cert_code)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct WrongQuestionRecord {
  user_id : Int32
  question_id : String
  category : String
  q_type : String
  difficulty : String
  stem : String
  options : Array[QuestionOption]
  correct_answer : Json
  last_user_answer : Json
  explanation : String
  wrong_count : Int32
  mastered : Bool
  last_wrong_at : Int64
}

///|
pub fn WrongQuestionRecord::to_json(self : WrongQuestionRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["questionId"] = Json::string(self.question_id)
  obj["category"] = Json::string(self.category)
  obj["qType"] = Json::string(self.q_type)
  obj["difficulty"] = Json::string(self.difficulty)
  obj["stem"] = Json::string(self.stem)
  obj["options"] = Json::array(self.options.map(o => o.to_json()))
  obj["correctAnswer"] = self.correct_answer
  obj["lastUserAnswer"] = self.last_user_answer
  obj["explanation"] = Json::string(self.explanation)
  obj["wrongCount"] = Json::number(self.wrong_count.to_double())
  obj["mastered"] = Json::boolean(self.mastered)
  obj["lastWrongAt"] = Json::number(self.last_wrong_at.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct CertificateRecord {
  id : String
  cert_code : String
  exam_id : String
  exam_title : String
  course_id : String
  course_title : String
  attempt_id : String
  user_id : Int32
  holder_name : String
  cert_title : String
  score : Double
  max_score : Double
  status : String // "valid" | "revoked"
  issued_at : Int64
}

///|
pub fn CertificateRecord::to_json(self : CertificateRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["certCode"] = Json::string(self.cert_code)
  obj["examId"] = Json::string(self.exam_id)
  obj["examTitle"] = Json::string(self.exam_title)
  obj["courseId"] = Json::string(self.course_id)
  obj["courseTitle"] = Json::string(self.course_title)
  obj["attemptId"] = Json::string(self.attempt_id)
  obj["userId"] = Json::number(self.user_id.to_double())
  obj["holderName"] = Json::string(self.holder_name)
  obj["certTitle"] = Json::string(self.cert_title)
  obj["score"] = Json::number(self.score)
  obj["maxScore"] = Json::number(self.max_score)
  obj["status"] = Json::string(self.status)
  obj["issuedAt"] = Json::number(self.issued_at.to_double())
  obj["issuedDate"] = Json::string(@plugin_kit.format_date_utc(self.issued_at))
  Json::object(obj)
}

///|
/// Privacy-isolated public verification payload (no userId, email, full name, or score leaked).
pub fn CertificateRecord::to_public_json(self : CertificateRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["certCode"] = Json::string(self.cert_code)
  obj["maskedHolderName"] = Json::string(mask_holder_name(self.holder_name))
  obj["certTitle"] = Json::string(self.cert_title)
  obj["examTitle"] = Json::string(self.exam_title)
  obj["courseTitle"] = Json::string(self.course_title)
  obj["issuedDate"] = Json::string(@plugin_kit.format_date_utc(self.issued_at))
  obj["status"] = Json::string(self.status)
  obj["valid"] = Json::boolean(self.status == "valid")
  Json::object(obj)
}

///|
/// JSON extraction helpers.
pub fn json_str(m : Map[String, Json], key : String, def : String) -> String {
  match m.get(key) {
    Some(String(s)) => s
    Some(Number(n, ..)) => n.to_string()
    _ => def
  }
}

///|
pub fn json_opt_str(m : Map[String, Json], key : String) -> String? {
  match m.get(key) {
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" { None } else { Some(t) }
    }
    _ => None
  }
}

///|
pub fn json_int(m : Map[String, Json], key : String, def : Int32) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) => @string.parse_int(s.trim().to_owned()) catch { _ => def }
    _ => def
  }
}

///|
pub fn json_int64_opt(m : Map[String, Json], key : String) -> Int64? {
  match m.get(key) {
    Some(Number(n, ..)) =>
      if n > 0.0 {
        Some(n.to_int64())
      } else {
        None
      }
    Some(String(s)) => {
      let t = s.trim().to_owned()
      if t == "" {
        None
      } else {
        match @plugin_kit.parse_iso_to_ms(t) {
          Some(ms) => Some(ms)
          None => {
            let v = @string.parse_int64(t) catch { _ => return None }
            if v > 0L { Some(v) } else { None }
          }
        }
      }
    }
    _ => None
  }
}

///|
pub fn json_double(m : Map[String, Json], key : String, def : Double) -> Double {
  match m.get(key) {
    Some(Number(n, ..)) => n
    Some(String(s)) =>
      @string.parse_double(s.trim().to_owned()) catch { _ => def }
    _ => def
  }
}

///|
pub fn json_bool(m : Map[String, Json], key : String, def : Bool) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String(s)) => {
      let l = s.trim().to_owned().to_lower()
      if l == "true" || l == "1" || l == "yes" {
        true
      } else if l == "false" || l == "0" || l == "no" {
        false
      } else {
        def
      }
    }
    _ => def
  }
}

///|
pub fn json_int_array(m : Map[String, Json], key : String) -> Array[Int32] {
  let out : Array[Int32] = []
  match m.get(key) {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          Number(n, ..) => {
            let v = n.to_int()
            if v > 0 {
              out.push(v)
            }
          }
          String(s) => {
            let v = @string.parse_int(s.trim().to_owned()) catch { _ => 0 }
            if v > 0 {
              out.push(v)
            }
          }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn json_str_array(m : Map[String, Json], key : String) -> Array[String] {
  let out : Array[String] = []
  match m.get(key) {
    Some(Array(arr)) =>
      for item in arr {
        match item {
          String(s) => {
            let t = s.trim().to_owned()
            if t != "" {
              out.push(t)
            }
          }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_options_json(raw : String) -> Array[QuestionOption] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_options_from_json(parsed)
}

///|
pub fn parse_options_from_json(j : Json) -> Array[QuestionOption] {
  let out : Array[QuestionOption] = []
  match j {
    Array(arr) =>
      for item in arr {
        if item is Object(m) {
          let key = json_str(m, "key", "").trim().to_owned().to_upper()
          let text = json_str(m, "text", "").trim().to_owned()
          if key != "" && text != "" {
            out.push({ key, text })
          }
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_fixed_refs_json(raw : String) -> Array[FixedQuestionRef] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_fixed_refs_from_json(parsed)
}

///|
pub fn parse_fixed_refs_from_json(j : Json) -> Array[FixedQuestionRef] {
  let out : Array[FixedQuestionRef] = []
  match j {
    Array(arr) =>
      for item in arr {
        match item {
          Object(m) => {
            let qid = json_str(m, "questionId", "").trim().to_owned()
            let score = json_double(m, "score", 10.0)
            if qid != "" {
              out.push({ question_id: qid, score: if score > 0.0 { score } else { 10.0 } })
            }
          }
          String(qid) => {
            let t = qid.trim().to_owned()
            if t != "" {
              out.push({ question_id: t, score: 10.0 })
            }
          }
          _ => ()
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_random_rules_json(raw : String) -> Array[RandomRule] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_random_rules_from_json(parsed)
}

///|
pub fn parse_random_rules_from_json(j : Json) -> Array[RandomRule] {
  let out : Array[RandomRule] = []
  match j {
    Array(arr) =>
      for item in arr {
        if item is Object(m) {
          let count = json_int(m, "count", 0)
          if count > 0 {
            let score = json_double(m, "scorePerQuestion", 10.0)
            out.push({
              category: json_str(m, "category", "").trim().to_owned(),
              q_type: json_str(m, "qType", "").trim().to_owned(),
              difficulty: json_str(m, "difficulty", "").trim().to_owned(),
              count,
              score_per_question: if score > 0.0 { score } else { 10.0 },
            })
          }
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_target_refs_json(raw : String) -> Array[TargetRef] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_target_refs_from_json(parsed)
}

///|
pub fn parse_target_refs_from_json(j : Json) -> Array[TargetRef] {
  let out : Array[TargetRef] = []
  match j {
    Array(arr) =>
      for item in arr {
        if item is Object(m) {
          let id = json_int(m, "id", 0)
          let name = json_str(m, "name", "").trim().to_owned()
          if id > 0 {
            out.push({ id, name: if name == "" { "#\{id}" } else { name } })
          }
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_paper_json(raw : String) -> Array[PaperQuestion] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  let out : Array[PaperQuestion] = []
  match parsed {
    Array(arr) =>
      for item in arr {
        if item is Object(m) {
          out.push({
            question_id: json_str(m, "questionId", ""),
            q_type: json_str(m, "qType", "single"),
            category: json_str(m, "category", ""),
            difficulty: json_str(m, "difficulty", "medium"),
            stem: json_str(m, "stem", ""),
            options: match m.get("options") {
              Some(opts) => parse_options_from_json(opts)
              None => []
            },
            correct_answer: m.get("correctAnswer").unwrap_or(Json::string("")),
            explanation: json_str(m, "explanation", ""),
            score: json_double(m, "score", 10.0),
            partial_credit_rule: json_str(m, "partialCreditRule", "half"),
          })
        }
      }
    _ => ()
  }
  out
}

///|
pub fn parse_grading_json(raw : String) -> Map[String, QuestionGradeResult] {
  let parsed = @json.parse(raw) catch { _ => return Map([]) }
  let out : Map[String, QuestionGradeResult] = Map([])
  match parsed {
    Object(m) =>
      for k, v in m {
        if v is Object(gm) {
          out[k] = {
            awarded: json_double(gm, "awarded", 0.0),
            max_score: json_double(gm, "maxScore", 0.0),
            correct: json_bool(gm, "correct", false),
            partial: json_bool(gm, "partial", false),
            needs_manual: json_bool(gm, "needsManual", false),
            comment: json_str(gm, "comment", ""),
          }
        }
      }
    _ => ()
  }
  out
}

///|
pub(all) struct UnifiedSearchCourseRow {
  id : String
  title : String
  description : String
  category : String
  required : Bool
  estimated_minutes : Int32
  linked_exam_id : String
  linked_exam_title : String
  status : String
  created_by_name : String
  updated_at : Int64
  chapter_titles : String
  chapter_count : Int32
}

///|
pub(all) struct UnifiedSearchExamRow {
  id : String
  title : String
  description : String
  category : String
  mode : String
  duration_minutes : Int32
  pass_score : Double
  total_score : Double
  linked_course_id : String
  linked_course_title : String
  cert_enabled : Bool
  cert_title : String
  status : String
  created_by_name : String
  updated_at : Int64
}
