///|
pub const APP_VERSION : String = "0.1.3"

///|
pub const DEFAULT_BOT_NAME : String = "招聘助手"

///|
pub const MAX_RESUME_BYTES : Int = 10 * 1024 * 1024

///|
pub(all) struct AppConfig {
  db_path : String
  uploads_dir : String
  static_dir : String
  dootask_server : String
  app_id : String
  app_secret : String
  admin_user_ids : Array[Int32]
  skip_seed : Bool
  dev_bypass_auth : Bool
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct UserLite {
  userid : Int32
  nickname : String
  email : String
  avatar : String
}

///|
pub fn UserLite::to_json(self : UserLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = Json::number(self.userid.to_double())
  obj["nickname"] = Json::string(self.nickname)
  if self.email != "" {
    obj["email"] = Json::string(self.email)
  }
  if self.avatar != "" {
    obj["avatar"] = Json::string(self.avatar)
  }
  Json::object(obj)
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
pub(all) struct DepartmentLite {
  id : Int32
  name : String
  parent_id : Int32
  level : Int32
}

///|
pub fn DepartmentLite::to_json(self : DepartmentLite) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::number(self.id.to_double())
  obj["name"] = Json::string(self.name)
  obj["parentId"] = Json::number(self.parent_id.to_double())
  obj["level"] = Json::number(self.level.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct JobStats {
  total_candidates : Int32
  new_count : Int32
  active_count : Int32
  offer_count : Int32
  hired_count : Int32
  rejected_count : Int32
}

///|
pub fn empty_job_stats() -> JobStats {
  {
    total_candidates: 0,
    new_count: 0,
    active_count: 0,
    offer_count: 0,
    hired_count: 0,
    rejected_count: 0,
  }
}

///|
pub fn JobStats::to_json(self : JobStats) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["totalCandidates"] = Json::number(self.total_candidates.to_double())
  obj["newCount"] = Json::number(self.new_count.to_double())
  obj["activeCount"] = Json::number(self.active_count.to_double())
  obj["offerCount"] = Json::number(self.offer_count.to_double())
  obj["hiredCount"] = Json::number(self.hired_count.to_double())
  obj["rejectedCount"] = Json::number(self.rejected_count.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct Job {
  id : String
  slug : String
  title : String
  department_id : Int32?
  department_name : String
  location : String
  salary_range : String
  employment_type : String
  headcount : Int32
  description_md : String
  owner_id : Int32
  owner_name : String
  owner_avatar : String
  interviewer_ids : Array[Int32]
  interviewers : Array[UserLite]
  status : String
  public_enabled : Bool
  created_by : Int32
  created_at : String
  updated_at : String
  stats : JobStats
}

///|
pub fn Job::to_json(self : Job) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["slug"] = Json::string(self.slug)
  obj["title"] = Json::string(self.title)
  obj["departmentId"] = match self.department_id {
    Some(d) => Json::number(d.to_double())
    None => Json::null()
  }
  obj["departmentName"] = Json::string(self.department_name)
  obj["location"] = Json::string(self.location)
  obj["salaryRange"] = Json::string(self.salary_range)
  obj["employmentType"] = Json::string(self.employment_type)
  obj["headcount"] = Json::number(self.headcount.to_double())
  obj["descriptionMd"] = Json::string(self.description_md)
  obj["ownerId"] = Json::number(self.owner_id.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["ownerAvatar"] = Json::string(self.owner_avatar)
  obj["interviewerIds"] = Json::array(
    self.interviewer_ids.map(n => Json::number(n.to_double())),
  )
  obj["interviewers"] = Json::array(self.interviewers.map(u => u.to_json()))
  obj["status"] = Json::string(self.status)
  obj["publicEnabled"] = Json::boolean(self.public_enabled)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["stats"] = self.stats.to_json()
  Json::object(obj)
}

///|
/// Minimal sanitized public job summary (never exposes ownerId, interviewers, createdBy, or internal id).
#derive(Eq, @debug.Debug)
pub(all) struct PublicJobSummary {
  slug : String
  title : String
  department_name : String
  location : String
  salary_range : String
  employment_type : String
  headcount : Int32
  summary : String
  updated_at : String
}

///|
pub fn PublicJobSummary::to_json(self : PublicJobSummary) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["slug"] = Json::string(self.slug)
  obj["title"] = Json::string(self.title)
  obj["departmentName"] = Json::string(self.department_name)
  obj["location"] = Json::string(self.location)
  obj["salaryRange"] = Json::string(self.salary_range)
  obj["employmentType"] = Json::string(self.employment_type)
  obj["headcount"] = Json::number(self.headcount.to_double())
  obj["summary"] = Json::string(self.summary)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct PublicJobDetail {
  slug : String
  title : String
  department_name : String
  location : String
  salary_range : String
  employment_type : String
  headcount : Int32
  summary : String
  description_md : String
  updated_at : String
}

///|
pub fn PublicJobDetail::to_json(self : PublicJobDetail) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["slug"] = Json::string(self.slug)
  obj["title"] = Json::string(self.title)
  obj["departmentName"] = Json::string(self.department_name)
  obj["location"] = Json::string(self.location)
  obj["salaryRange"] = Json::string(self.salary_range)
  obj["employmentType"] = Json::string(self.employment_type)
  obj["headcount"] = Json::number(self.headcount.to_double())
  obj["summary"] = Json::string(self.summary)
  obj["descriptionMd"] = Json::string(self.description_md)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct InterviewRecord {
  id : String
  candidate_id : String
  job_id : String
  round_name : String
  scheduled_at : String
  location_or_link : String
  interviewer_ids : Array[Int32]
  interviewers : Array[UserLite]
  status : String
  notes : String
  created_by : Int32
  created_at : String
  updated_at : String
}

///|
pub fn InterviewRecord::to_json(self : InterviewRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["candidateId"] = Json::string(self.candidate_id)
  obj["jobId"] = Json::string(self.job_id)
  obj["roundName"] = Json::string(self.round_name)
  obj["scheduledAt"] = Json::string(self.scheduled_at)
  obj["locationOrLink"] = Json::string(self.location_or_link)
  obj["interviewerIds"] = Json::array(
    self.interviewer_ids.map(n => Json::number(n.to_double())),
  )
  obj["interviewers"] = Json::array(self.interviewers.map(u => u.to_json()))
  obj["status"] = Json::string(self.status)
  obj["notes"] = Json::string(self.notes)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct EvaluationRecord {
  id : String
  interview_id : String?
  candidate_id : String
  reviewer_id : Int32
  reviewer_name : String
  reviewer_avatar : String
  score_skill : Int32
  score_communication : Int32
  score_culture : Int32
  avg_score : Double
  recommendation : String
  comment : String
  created_at : String
  updated_at : String
}

///|
pub fn EvaluationRecord::to_json(self : EvaluationRecord) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["interviewId"] = match self.interview_id {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["candidateId"] = Json::string(self.candidate_id)
  obj["reviewerId"] = Json::number(self.reviewer_id.to_double())
  obj["reviewerName"] = Json::string(self.reviewer_name)
  obj["reviewerAvatar"] = Json::string(self.reviewer_avatar)
  obj["scoreSkill"] = Json::number(self.score_skill.to_double())
  obj["scoreCommunication"] = Json::number(self.score_communication.to_double())
  obj["scoreCulture"] = Json::number(self.score_culture.to_double())
  obj["avgScore"] = Json::number(self.avg_score)
  obj["recommendation"] = Json::string(self.recommendation)
  obj["comment"] = Json::string(self.comment)
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct Candidate {
  id : String
  application_code : String
  job_id : String
  job_title : String
  job_department_name : String
  name : String
  phone : String
  email : String
  expected_salary : String
  source : String
  intro : String
  stage : String
  reject_reason : String
  has_resume : Bool
  resume_file_id : String?
  resume_file_name : String
  resume_file_size : Int32
  resume_mime_type : String
  owner_id : Int32
  owner_name : String
  owner_avatar : String
  notes : String
  created_by : Int32
  created_at : String
  updated_at : String
  interview_count : Int32
  next_interview_at : String?
  evaluation_count : Int32
  avg_score : Double?
  latest_recommendation : String?
  interviews : Array[InterviewRecord]?
  evaluations : Array[EvaluationRecord]?
}

///|
pub fn Candidate::to_json(self : Candidate) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["id"] = Json::string(self.id)
  obj["applicationCode"] = Json::string(self.application_code)
  obj["jobId"] = Json::string(self.job_id)
  obj["jobTitle"] = Json::string(self.job_title)
  obj["jobDepartmentName"] = Json::string(self.job_department_name)
  obj["name"] = Json::string(self.name)
  obj["phone"] = Json::string(self.phone)
  obj["email"] = Json::string(self.email)
  obj["expectedSalary"] = Json::string(self.expected_salary)
  obj["source"] = Json::string(self.source)
  obj["intro"] = Json::string(self.intro)
  obj["stage"] = Json::string(self.stage)
  obj["rejectReason"] = Json::string(self.reject_reason)
  obj["hasResume"] = Json::boolean(self.has_resume)
  obj["resumeFileId"] = match self.resume_file_id {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["resumeFileName"] = Json::string(self.resume_file_name)
  obj["resumeFileSize"] = Json::number(self.resume_file_size.to_double())
  obj["resumeMimeType"] = Json::string(self.resume_mime_type)
  obj["ownerId"] = Json::number(self.owner_id.to_double())
  obj["ownerName"] = Json::string(self.owner_name)
  obj["ownerAvatar"] = Json::string(self.owner_avatar)
  obj["notes"] = Json::string(self.notes)
  obj["createdBy"] = Json::number(self.created_by.to_double())
  obj["createdAt"] = Json::string(self.created_at)
  obj["updatedAt"] = Json::string(self.updated_at)
  obj["interviewCount"] = Json::number(self.interview_count.to_double())
  obj["nextInterviewAt"] = match self.next_interview_at {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  obj["evaluationCount"] = Json::number(self.evaluation_count.to_double())
  obj["avgScore"] = match self.avg_score {
    Some(v) => Json::number(v)
    None => Json::null()
  }
  obj["latestRecommendation"] = match self.latest_recommendation {
    Some(s) => Json::string(s)
    None => Json::null()
  }
  if self.interviews is Some(ivs) {
    obj["interviews"] = Json::array(ivs.map(i => i.to_json()))
  }
  if self.evaluations is Some(evs) {
    obj["evaluations"] = Json::array(evs.map(e => e.to_json()))
  }
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct CandidateDetailAccess {
  candidate : Candidate
  job_owner_id : Int32
  job_interviewer_ids : Array[Int32]
  interview_interviewer_ids : Array[Int32]
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct StageCountMap {
  mut new_count : Int32
  mut screening : Int32
  mut interview_1 : Int32
  mut interview_2 : Int32
  mut offer : Int32
  mut hired : Int32
  mut rejected : Int32
}

///|
pub fn empty_stage_counts() -> StageCountMap {
  {
    new_count: 0,
    screening: 0,
    interview_1: 0,
    interview_2: 0,
    offer: 0,
    hired: 0,
    rejected: 0,
  }
}

///|
pub fn StageCountMap::inc(self : StageCountMap, stage : String) -> Unit {
  match stage {
    "new" => self.new_count += 1
    "screening" => self.screening += 1
    "interview_1" => self.interview_1 += 1
    "interview_2" => self.interview_2 += 1
    "offer" => self.offer += 1
    "hired" => self.hired += 1
    "rejected" => self.rejected += 1
    _ => ()
  }
}

///|
pub fn StageCountMap::get_stage(self : StageCountMap, stage : String) -> Int32 {
  match stage {
    "new" => self.new_count
    "screening" => self.screening
    "interview_1" => self.interview_1
    "interview_2" => self.interview_2
    "offer" => self.offer
    "hired" => self.hired
    "rejected" => self.rejected
    _ => 0
  }
}

///|
pub fn StageCountMap::to_json(self : StageCountMap) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["new"] = Json::number(self.new_count.to_double())
  obj["screening"] = Json::number(self.screening.to_double())
  obj["interview_1"] = Json::number(self.interview_1.to_double())
  obj["interview_2"] = Json::number(self.interview_2.to_double())
  obj["offer"] = Json::number(self.offer.to_double())
  obj["hired"] = Json::number(self.hired.to_double())
  obj["rejected"] = Json::number(self.rejected.to_double())
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AnalyticsKpi {
  open_jobs : Int32
  total_headcount : Int32
  active_candidates : Int32
  new_candidates : Int32
  interviews_this_week : Int32
  offer_count : Int32
  hired_count : Int32
  total_candidates : Int32
  offer_conversion_rate : Double
}

///|
pub fn AnalyticsKpi::to_json(self : AnalyticsKpi) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["openJobs"] = Json::number(self.open_jobs.to_double())
  obj["totalHeadcount"] = Json::number(self.total_headcount.to_double())
  obj["activeCandidates"] = Json::number(self.active_candidates.to_double())
  obj["newCandidates"] = Json::number(self.new_candidates.to_double())
  obj["interviewsThisWeek"] = Json::number(self.interviews_this_week.to_double())
  obj["offerCount"] = Json::number(self.offer_count.to_double())
  obj["hiredCount"] = Json::number(self.hired_count.to_double())
  obj["totalCandidates"] = Json::number(self.total_candidates.to_double())
  obj["offerConversionRate"] = Json::number(self.offer_conversion_rate)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct FunnelStep {
  stage : String
  count : Int32
  reached_count : Int32
  conversion_rate : Double
}

///|
pub fn FunnelStep::to_json(self : FunnelStep) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["stage"] = Json::string(self.stage)
  obj["count"] = Json::number(self.count.to_double())
  obj["reachedCount"] = Json::number(self.reached_count.to_double())
  obj["conversionRate"] = Json::number(self.conversion_rate)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct JobProgressRow {
  job_id : String
  slug : String
  title : String
  department_name : String
  location : String
  salary_range : String
  status : String
  headcount : Int32
  total_candidates : Int32
  new_count : Int32
  screening_count : Int32
  interview1_count : Int32
  interview2_count : Int32
  offer_count : Int32
  hired_count : Int32
  rejected_count : Int32
  hc_completion_rate : Double
  offer_conversion_rate : Double
}

///|
pub fn JobProgressRow::to_json(self : JobProgressRow) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["jobId"] = Json::string(self.job_id)
  obj["slug"] = Json::string(self.slug)
  obj["title"] = Json::string(self.title)
  obj["departmentName"] = Json::string(self.department_name)
  obj["location"] = Json::string(self.location)
  obj["salaryRange"] = Json::string(self.salary_range)
  obj["status"] = Json::string(self.status)
  obj["headcount"] = Json::number(self.headcount.to_double())
  obj["totalCandidates"] = Json::number(self.total_candidates.to_double())
  obj["newCount"] = Json::number(self.new_count.to_double())
  obj["screeningCount"] = Json::number(self.screening_count.to_double())
  obj["interview1Count"] = Json::number(self.interview1_count.to_double())
  obj["interview2Count"] = Json::number(self.interview2_count.to_double())
  obj["offerCount"] = Json::number(self.offer_count.to_double())
  obj["hiredCount"] = Json::number(self.hired_count.to_double())
  obj["rejectedCount"] = Json::number(self.rejected_count.to_double())
  obj["hcCompletionRate"] = Json::number(self.hc_completion_rate)
  obj["offerConversionRate"] = Json::number(self.offer_conversion_rate)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct SourceDistributionItem {
  source : String
  count : Int32
  percentage : Double
}

///|
pub fn SourceDistributionItem::to_json(self : SourceDistributionItem) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["source"] = Json::string(self.source)
  obj["count"] = Json::number(self.count.to_double())
  obj["percentage"] = Json::number(self.percentage)
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct AnalyticsResponse {
  kpi : AnalyticsKpi
  funnel : Array[FunnelStep]
  rejected_count : Int32
  job_progress : Array[JobProgressRow]
  source_distribution : Array[SourceDistributionItem]
}

///|
pub fn AnalyticsResponse::to_json(self : AnalyticsResponse) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["kpi"] = self.kpi.to_json()
  obj["funnel"] = Json::array(self.funnel.map(f => f.to_json()))
  obj["rejectedCount"] = Json::number(self.rejected_count.to_double())
  obj["jobProgress"] = Json::array(self.job_progress.map(r => r.to_json()))
  obj["sourceDistribution"] = Json::array(
    self.source_distribution.map(s => s.to_json()),
  )
  Json::object(obj)
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct UploadedFileRecord {
  id : String
  candidate_id : String?
  original_name : String
  stored_name : String
  mime_type : String
  size : Int32
  created_at : String
}

///|
#derive(Eq, @debug.Debug)
pub(all) struct BotConfig {
  userid : Int32?
  token : String?
  name : String
}

///|
pub fn BotConfig::to_json(self : BotConfig) -> Json {
  let obj : Map[String, Json] = Map([])
  obj["userid"] = match self.userid {
    Some(id) => Json::number(id.to_double())
    None => Json::null()
  }
  obj["token"] = match self.token {
    Some(t) => Json::string(t)
    None => Json::null()
  }
  obj["name"] = Json::string(self.name)
  Json::object(obj)
}

// ---- JSON extraction helpers ----

///|
pub fn json_str(
  m : Map[String, Json],
  key : String,
  default_val : String,
) -> String {
  match m.get(key) {
    Some(String(s)) => s
    _ => default_val
  }
}

///|
pub fn json_opt_str(m : Map[String, Json], key : String) -> String? {
  match m.get(key) {
    Some(String(s)) => Some(s)
    _ => None
  }
}

///|
pub fn json_int(
  m : Map[String, Json],
  key : String,
  default_val : Int32,
) -> Int32 {
  match m.get(key) {
    Some(Number(n, ..)) => n.to_int()
    Some(String(s)) =>
      @string.parse_int(s.trim().to_owned()) catch {
        _ => default_val
      }
    _ => default_val
  }
}

///|
pub fn json_opt_int(m : Map[String, Json], key : String) -> Int32? {
  match m.get(key) {
    Some(Number(n, ..)) => Some(n.to_int())
    Some(String(s)) => {
      let trimmed = s.trim().to_owned()
      if trimmed == "" {
        None
      } else {
        Some(@string.parse_int(trimmed)) catch {
          _ => None
        }
      }
    }
    _ => None
  }
}

///|
pub fn json_bool(
  m : Map[String, Json],
  key : String,
  default_val : Bool,
) -> Bool {
  match m.get(key) {
    Some(True) => true
    Some(False) => false
    Some(Number(n, ..)) => n != 0.0
    Some(String("true")) | Some(String("1")) => true
    Some(String("false")) | Some(String("0")) => false
    _ => default_val
  }
}

///|
pub fn json_opt_bool(m : Map[String, Json], key : String) -> Bool? {
  match m.get(key) {
    Some(True) => Some(true)
    Some(False) => Some(false)
    _ => None
  }
}

///|
pub fn parse_int_array_json(raw : String) -> Array[Int32] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  match parsed {
    Array(items) => {
      let out : Array[Int32] = []
      for item in items {
        match item {
          Number(n, ..) => {
            let v = n.to_int()
            if v > 0 {
              out.push(v)
            }
          }
          _ => ()
        }
      }
      out
    }
    _ => []
  }
}

///|
pub fn parse_user_lite_array_json(raw : String) -> Array[UserLite] {
  let parsed = @json.parse(raw) catch { _ => return [] }
  parse_user_lite_from_json(parsed)
}

///|
pub fn parse_user_lite_from_json(j : Json) -> Array[UserLite] {
  match j {
    Array(items) => {
      let out : Array[UserLite] = []
      let seen : Map[Int32, Bool] = Map([])
      for item in items {
        match item {
          Object(m) => {
            let uid = json_int(m, "userid", 0)
            if uid > 0 && !seen.contains(uid) {
              seen[uid] = true
              let nick = json_str(m, "nickname", "").trim().to_owned()
              out.push({
                userid: uid,
                nickname: if nick == "" { "用户#\{uid}" } else { nick },
                email: json_str(m, "email", ""),
                avatar: json_str(m, "avatar", ""),
              })
            }
          }
          _ => ()
        }
      }
      out
    }
    _ => []
  }
}

// ---- Enum validators & labels ----

///|
pub fn is_valid_employment_type(s : String) -> Bool {
  match s {
    "full_time" | "intern" | "part_time" | "contractor" => true
    _ => false
  }
}

///|
pub fn is_valid_job_status(s : String) -> Bool {
  match s {
    "open" | "paused" | "closed" => true
    _ => false
  }
}

///|
pub fn is_valid_stage(s : String) -> Bool {
  match s {
    "new"
    | "screening"
    | "interview_1"
    | "interview_2"
    | "offer"
    | "hired"
    | "rejected" => true
    _ => false
  }
}

///|
pub fn is_valid_source(s : String) -> Bool {
  match s {
    "portal" | "referral" | "direct" | "agency" | "campus" => true
    _ => false
  }
}

///|
pub fn is_valid_interview_status(s : String) -> Bool {
  match s {
    "scheduled" | "completed" | "cancelled" => true
    _ => false
  }
}

///|
pub fn is_valid_recommendation(s : String) -> Bool {
  match s {
    "strong_yes" | "recommend" | "undecided" | "no" => true
    _ => false
  }
}

///|
pub fn stage_label_zh(stage : String) -> String {
  match stage {
    "new" => "新投递"
    "screening" => "初筛通过"
    "interview_1" => "一面"
    "interview_2" => "复试"
    "offer" => "Offer"
    "hired" => "已入职"
    "rejected" => "淘汰归档"
    _ => stage
  }
}

///|
pub fn stage_label_en(stage : String) -> String {
  match stage {
    "new" => "New"
    "screening" => "Screening"
    "interview_1" => "Interview 1"
    "interview_2" => "Interview 2"
    "offer" => "Offer"
    "hired" => "Hired"
    "rejected" => "Rejected"
    _ => stage
  }
}

///|
pub fn stage_tone(stage : String) -> String {
  match stage {
    "new" | "screening" => "info"
    "interview_1" | "interview_2" => "warning"
    "offer" | "hired" => "success"
    "rejected" => "danger"
    _ => "muted"
  }
}

///|
pub fn source_label_zh(source : String) -> String {
  match source {
    "portal" => "公开门户"
    "referral" => "内部推荐"
    "direct" => "主动寻访"
    "agency" => "猎头渠道"
    "campus" => "校园招聘"
    _ => source
  }
}

///|
pub fn source_label_en(source : String) -> String {
  match source {
    "portal" => "Career Portal"
    "referral" => "Referral"
    "direct" => "Direct"
    "agency" => "Agency"
    "campus" => "Campus"
    _ => source
  }
}

///|
pub fn job_status_label_zh(status : String) -> String {
  match status {
    "open" => "招聘中"
    "paused" => "已暂停"
    "closed" => "已关闭"
    _ => status
  }
}

///|
pub fn job_status_label_en(status : String) -> String {
  match status {
    "open" => "Open"
    "paused" => "Paused"
    "closed" => "Closed"
    _ => status
  }
}

///|
pub fn job_status_tone(status : String) -> String {
  match status {
    "open" => "success"
    "paused" => "warning"
    "closed" => "muted"
    _ => "muted"
  }
}

///|
pub fn employment_type_label_zh(emp : String) -> String {
  match emp {
    "full_time" => "全职"
    "intern" => "实习"
    "part_time" => "兼职"
    "contractor" => "外包"
    _ => emp
  }
}

///|
pub fn employment_type_label_en(emp : String) -> String {
  match emp {
    "full_time" => "Full-time"
    "intern" => "Intern"
    "part_time" => "Part-time"
    "contractor" => "Contractor"
    _ => emp
  }
}

///|
pub fn recommendation_label_zh(rec : String) -> String {
  match rec {
    "strong_yes" => "强烈推荐"
    "recommend" => "推荐"
    "undecided" => "待定"
    "no" => "不推荐"
    _ => rec
  }
}

///|
pub fn is_valid_email(email : String) -> Bool {
  let s = email.trim().to_owned()
  if s == "" || s.contains(" ") || s.contains("\t") || s.contains("\n") {
    return false
  }
  match s.find("@") {
    None => false
    Some(at) => {
      if at <= 0 || at >= s.length() - 3 {
        return false
      }
      let domain = s[at + 1:].to_owned()
      if domain.contains("@") {
        return false
      }
      match domain.find(".") {
        Some(dot) => dot > 0 && dot < domain.length() - 1
        None => false
      }
    }
  }
}

///|
pub fn is_valid_file_id(id : String) -> Bool {
  if !id.has_prefix("upl_") || id.length() < 10 || id.length() > 48 {
    return false
  }
  for i in 4..<id.length() {
    let c = id[i].to_int()
    let ok = (c >= 'a'.to_int() && c <= 'z'.to_int()) ||
      (c >= 'A'.to_int() && c <= 'Z'.to_int()) ||
      (c >= '0'.to_int() && c <= '9'.to_int()) ||
      c == '_'.to_int() ||
      c == '-'.to_int()
    if !ok {
      return false
    }
  }
  true
}

// ---- Permissions ----

///|
pub fn can_manage_job(user : AuthUser, job : Job) -> Bool {
  if user.is_admin {
    return true
  }
  job.owner_id == user.userid || job.created_by == user.userid
}

///|
pub fn array_contains_i32(arr : Array[Int32], target : Int32) -> Bool {
  for v in arr {
    if v == target {
      return true
    }
  }
  false
}

///|
pub fn can_access_candidate(
  user : AuthUser,
  candidate_owner_id : Int32,
  candidate_created_by : Int32,
  job_owner_id : Int32,
  job_interviewer_ids : Array[Int32],
  interview_interviewer_ids : Array[Int32],
) -> Bool {
  if user.is_admin {
    return true
  }
  if candidate_owner_id == user.userid ||
    candidate_created_by == user.userid ||
    job_owner_id == user.userid {
    return true
  }
  if array_contains_i32(job_interviewer_ids, user.userid) {
    return true
  }
  array_contains_i32(interview_interviewer_ids, user.userid)
}

// ---- Domain utilities ----

///|
pub fn sanitize_slug(raw : String) -> String {
  let lower = raw.trim().to_owned().to_lower()
  let buf = StringBuilder()
  let mut last_dash = true
  let mut count = 0
  for ch in lower {
    if count >= 60 {
      break
    }
    let code = ch.to_int()
    let is_alnum = (code >= 'a'.to_int() && code <= 'z'.to_int()) ||
      (code >= '0'.to_int() && code <= '9'.to_int())
    if is_alnum {
      buf.write_char(ch)
      last_dash = false
      count += 1
    } else if !last_dash {
      buf.write_char('-')
      last_dash = true
      count += 1
    }
  }
  let mut s = buf.to_string()
  while s.length() > 0 && s[s.length() - 1] == '-' {
    s = s[:s.length() - 1].to_owned()
  }
  s
}

///|
pub fn slugify_title(title : String, fallback_suffix : String) -> String {
  let s = sanitize_slug(title)
  if s.length() >= 3 {
    if s.length() > 40 {
      let mut cut = s[:40].to_owned()
      while cut.length() > 0 && cut[cut.length() - 1] == '-' {
        cut = cut[:cut.length() - 1].to_owned()
      }
      if cut.length() >= 3 {
        return cut
      }
    } else {
      return s
    }
  }
  "job-\{fallback_suffix.to_lower()}"
}

///|
pub fn summarize_markdown(md : String, max_len~ : Int = 120) -> String {
  let buf = StringBuilder()
  let mut last_space = true
  let mut char_count = 0
  let mut truncated = false
  for ch in md {
    let skip = ch == '#' ||
      ch == '>' ||
      ch == '*' ||
      ch == '_' ||
      ch == '`' ||
      ch == '~' ||
      ch == '|' ||
      ch == '-' ||
      ch == '[' ||
      ch == ']'
    let is_ws = ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t'
    if skip || is_ws {
      if !last_space {
        if char_count >= max_len {
          truncated = true
          break
        }
        buf.write_char(' ')
        char_count += 1
        last_space = true
      }
    } else {
      if char_count >= max_len {
        truncated = true
        break
      }
      buf.write_char(ch)
      char_count += 1
      last_space = false
    }
  }
  let s = buf.to_string().trim().to_owned()
  if truncated {
    "\{s}…"
  } else {
    s
  }
}

///|
pub fn round1(val : Double) -> Double {
  (val * 10.0).round() / 10.0
}

///|
pub fn compute_avg_score(
  skill : Int32,
  comm : Int32,
  culture : Int32,
) -> Double {
  round1((skill + comm + culture).to_double() / 3.0)
}

///|
fn pad2(n : Int32) -> String {
  if n < 10 {
    "0\{n}"
  } else {
    n.to_string()
  }
}

///|
fn pad4(n : Int32) -> String {
  if n < 10 {
    "000\{n}"
  } else if n < 100 {
    "00\{n}"
  } else if n < 1000 {
    "0\{n}"
  } else {
    n.to_string()
  }
}

///|
fn pad10(n : Int32) -> String {
  let s = n.to_string()
  let buf = StringBuilder()
  for _ in 0..<(10 - s.length()) {
    buf.write_char('0')
  }
  buf.write_string(s)
  buf.to_string()
}

///|
pub fn format_iso_offset_days(
  base_ms : Int64,
  days : Int32,
  hour~ : Int32 = 10,
  minute~ : Int32 = 0,
) -> String {
  // Use UTC+8 (Asia/Shanghai) wall day anchor, then convert to UTC ISO
  let sh_ms = base_ms + 8L * 3_600_000L + days.to_int64() * 86_400_000L
  let dt = @plugin_kit.unix_ms_to_datetime(sh_ms)
  let local_ms = @plugin_kit.datetime_to_unix_ms(
    dt.year,
    dt.month,
    dt.day,
    hour~,
    minute~,
  )
  @plugin_kit.format_iso_ms(local_ms - 8L * 3_600_000L)
}

///|
pub fn format_local_datetime_offset_days(
  base_ms : Int64,
  days : Int32,
  hour~ : Int32 = 14,
  minute~ : Int32 = 30,
) -> String {
  let sh_ms = base_ms + 8L * 3_600_000L + days.to_int64() * 86_400_000L
  let dt = @plugin_kit.unix_ms_to_datetime(sh_ms)
  "\{dt.year}-\{pad2(dt.month)}-\{pad2(dt.day)} \{pad2(hour)}:\{pad2(minute)}"
}

///|
fn parse_datetime_to_utc_ms(raw : String) -> Int64? {
  let trimmed = raw.trim().to_owned()
  if trimmed.length() < 10 {
    return None
  }
  match @plugin_kit.parse_iso_to_ms(trimmed) {
    Some(ms) => Some(ms)
    None => {
      // Handle "YYYY-MM-DD HH:MM" or "YYYY-MM-DDTHH:MM" (assume Asia/Shanghai +08:00)
      let y = @string.parse_int(trimmed[:4].to_owned()) catch { _ => return None }
      let mo = @string.parse_int(trimmed[5:7].to_owned()) catch {
        _ => return None
      }
      let d = @string.parse_int(trimmed[8:10].to_owned()) catch {
        _ => return None
      }
      let mut hh : Int32 = 0
      let mut mm : Int32 = 0
      if trimmed.length() >= 16 {
        hh = @string.parse_int(trimmed[11:13].to_owned()) catch { _ => 0 }
        mm = @string.parse_int(trimmed[14:16].to_owned()) catch { _ => 0 }
      }
      let ms = @plugin_kit.datetime_to_unix_ms(y, mo, d, hour=hh, minute=mm)
      Some(ms - 8L * 3_600_000L)
    }
  }
}

///|
pub fn is_date_in_current_week(
  dt_str : String,
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> Bool {
  let target_ms = match parse_datetime_to_utc_ms(dt_str) {
    Some(ms) => ms
    None => return false
  }
  let sh_now = now_ms + 8L * 3_600_000L
  let dt = @plugin_kit.unix_ms_to_datetime(sh_now)
  // weekday: 0=Sun, 1=Mon .. 6=Sat
  let diff_to_monday = if dt.weekday == 0 { -6 } else { 1 - dt.weekday }
  let start_sh = @plugin_kit.datetime_to_unix_ms(dt.year, dt.month, dt.day) +
    diff_to_monday.to_int64() * 86_400_000L
  let start_utc = start_sh - 8L * 3_600_000L
  let end_utc = start_utc + 7L * 86_400_000L
  target_ms >= start_utc && target_ms < end_utc
}

///|
pub fn compute_analytics_data(
  jobs : Array[Job],
  candidates : Array[Candidate],
  scheduled_interview_times : Array[String],
  now_ms~ : Int64 = @plugin_kit.now_ms(),
) -> AnalyticsResponse {
  let mut open_jobs : Int32 = 0
  let mut total_headcount : Int32 = 0
  for j in jobs {
    if j.status == "open" {
      open_jobs += 1
      let hc = if j.headcount < 1 { 1 } else { j.headcount }
      total_headcount += hc
    }
  }

  let stage_counts = empty_stage_counts()
  let source_counts : Map[String, Int32] = Map([])
  let all_sources = ["portal", "referral", "direct", "agency", "campus"]
  for s in all_sources {
    source_counts[s] = 0
  }

  for c in candidates {
    stage_counts.inc(c.stage)
    let cur = source_counts.get(c.source).unwrap_or(0)
    source_counts[c.source] = cur + 1
  }

  let total_candidates : Int32 = candidates.length()
  let offer_and_hired = stage_counts.offer + stage_counts.hired
  let active_candidates = total_candidates -
    stage_counts.rejected -
    stage_counts.hired

  let mut interviews_this_week : Int32 = 0
  for dt in scheduled_interview_times {
    if is_date_in_current_week(dt, now_ms~) {
      interviews_this_week += 1
    }
  }

  let offer_conversion_rate = if total_candidates > 0 {
    round1(offer_and_hired.to_double() * 100.0 / total_candidates.to_double())
  } else {
    0.0
  }

  let kpi : AnalyticsKpi = {
    open_jobs,
    total_headcount,
    active_candidates,
    new_candidates: stage_counts.new_count,
    interviews_this_week,
    offer_count: stage_counts.offer,
    hired_count: stage_counts.hired,
    total_candidates,
    offer_conversion_rate,
  }

  let active_stages = [
    "new", "screening", "interview_1", "interview_2", "offer", "hired",
  ]
  let funnel : Array[FunnelStep] = []
  for idx in 0..<active_stages.length() {
    let stage = active_stages[idx]
    let mut reached : Int32 = 0
    if idx == 0 {
      reached = total_candidates
    } else {
      for j in idx..<active_stages.length() {
        reached += stage_counts.get_stage(active_stages[j])
      }
    }
    let rate = if total_candidates > 0 {
      round1(reached.to_double() * 100.0 / total_candidates.to_double())
    } else {
      0.0
    }
    funnel.push({
      stage,
      count: stage_counts.get_stage(stage),
      reached_count: reached,
      conversion_rate: rate,
    })
  }

  let by_job : Map[String, Array[Candidate]] = Map([])
  for c in candidates {
    match by_job.get(c.job_id) {
      Some(arr) => arr.push(c)
      None => by_job[c.job_id] = [c]
    }
  }

  let job_progress : Array[JobProgressRow] = []
  for job in jobs {
    let list = by_job.get(job.id).unwrap_or([])
    let cnt = empty_stage_counts()
    for c in list {
      cnt.inc(c.stage)
    }
    let total : Int32 = list.length()
    let hc = if job.headcount < 1 { 1 } else { job.headcount }
    let raw_hc_rate = round1(
      cnt.hired.to_double() * 100.0 / hc.to_double(),
    )
    let hc_completion_rate = if raw_hc_rate > 100.0 {
      100.0
    } else {
      raw_hc_rate
    }
    let job_offer_conv = if total > 0 {
      round1(
        (cnt.offer + cnt.hired).to_double() * 100.0 / total.to_double(),
      )
    } else {
      0.0
    }
    job_progress.push({
      job_id: job.id,
      slug: job.slug,
      title: job.title,
      department_name: job.department_name,
      location: job.location,
      salary_range: job.salary_range,
      status: job.status,
      headcount: hc,
      total_candidates: total,
      new_count: cnt.new_count,
      screening_count: cnt.screening,
      interview1_count: cnt.interview_1,
      interview2_count: cnt.interview_2,
      offer_count: cnt.offer,
      hired_count: cnt.hired,
      rejected_count: cnt.rejected,
      hc_completion_rate,
      offer_conversion_rate: job_offer_conv,
    })
  }

  let source_distribution : Array[SourceDistributionItem] = []
  for s in all_sources {
    let cnt = source_counts.get(s).unwrap_or(0)
    let pct = if total_candidates > 0 {
      round1(cnt.to_double() * 100.0 / total_candidates.to_double())
    } else {
      0.0
    }
    source_distribution.push({ source: s, count: cnt, percentage: pct })
  }
  source_distribution.sort_by((a, b) => b.count.compare(a.count))

  {
    kpi,
    funnel,
    rejected_count: stage_counts.rejected,
    job_progress,
    source_distribution,
  }
}

///|
pub fn build_candidates_csv(candidates : Array[Candidate]) -> String {
  let headers = [
    "投递编号", "姓名", "应聘职位", "所属部门", "当前阶段", "投递来源",
    "手机号", "邮箱", "期望薪资", "招聘负责人", "面试次数", "平均评分",
    "最新结论", "投递时间",
  ]
  let lines : Array[String] = [
    headers.map(@plugin_kit.csv_escape).join(","),
  ]
  for c in candidates {
    let avg_s = match c.avg_score {
      Some(v) => v.to_string()
      None => ""
    }
    let rec_s = match c.latest_recommendation {
      Some(r) => recommendation_label_zh(r)
      None => ""
    }
    let created = if c.created_at.length() >= 16 {
      c.created_at[:16].to_owned().replace(old="T", new=" ")
    } else {
      c.created_at
    }
    let row = [
      c.application_code,
      c.name,
      c.job_title,
      c.job_department_name,
      stage_label_zh(c.stage),
      source_label_zh(c.source),
      c.phone,
      c.email,
      c.expected_salary,
      c.owner_name,
      c.interview_count.to_string(),
      avg_s,
      rec_s,
      created,
    ]
    lines.push(row.map(@plugin_kit.csv_escape).join(","))
  }
  "\uFEFF" + lines.join("\r\n")
}

///|
/// Build a minimal valid PDF byte buffer (used for seeded demo resumes).
pub fn build_sample_pdf_bytes(title : String, subtitle : String) -> Bytes {
  let clean = (s : String) => {
    let b = StringBuilder()
    for ch in s {
      if ch != '(' && ch != ')' && ch != '\\' {
        b.write_char(ch)
      }
    }
    b.to_string()
  }
  let safe_title = clean(title)
  let safe_sub = clean(subtitle)
  let content_stream = "BT\n/F1 18 Tf\n54 740 Td\n(\{safe_title}) Tj\n0 -28 Td\n/F1 12 Tf\n(\{safe_sub}) Tj\n0 -24 Td\n(Verified Resume PDF hosted securely via Recruiting 60s signed URL.) Tj\nET\n"
  let stream_len = @utf8.encode(content_stream).length()
  let objs = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Length \{stream_len} >>\nstream\n\{content_stream}endstream\nendobj\n",
  ]
  let mut pdf = "%PDF-1.4\n"
  let offsets : Array[Int32] = [0]
  for o in objs {
    offsets.push(@utf8.encode(pdf).length())
    pdf = pdf + o
  }
  let xref_pos = @utf8.encode(pdf).length()
  let size = objs.length() + 1
  pdf = pdf + "xref\n0 \{size}\n"
  pdf = pdf + "0000000000 65535 f \n"
  for i in 1..<offsets.length() {
    pdf = pdf + "\{pad10(offsets[i])} 00000 n \n"
  }
  pdf = pdf +
    "trailer\n<< /Size \{size} /Root 1 0 R >>\nstartxref\n\{xref_pos}\n%%EOF\n"
  @utf8.encode(pdf)
}

///|
pub fn resolve_canonical_resume_mime(ext : String) -> String {
  match ext.to_lower() {
    ".pdf" => "application/pdf"
    ".doc" => "application/msword"
    ".docx" =>
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    _ => "application/octet-stream"
  }
}
