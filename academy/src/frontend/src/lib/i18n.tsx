import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'

export type Locale = 'zh' | 'en'

const dict = {
  zh: {
    appTitle: '企业培训与考试',
    tabCourses: '课程中心',
    tabExams: '考试与题库',
    tabInsights: '证书与看板',
    newCourse: '新建课程',
    newCourseShort: '新课程',
    newExam: '新建考试',
    newExamShort: '新考试',
    exportReport: '导出成绩表',
    exportShort: '导出',
    authRequiredTitle: '请在工作台内打开',
    authRequiredDesc:
      '企业培训与考试插件依赖工作区成员身份令牌进行安全鉴权，请从工作台应用入口打开。',
    // Courses
    required: '必修',
    elective: '选修',
    chaptersCount: '章节',
    estMinutes: '分钟',
    progress: '学习进度',
    overallCompletion: '全员完成率',
    startStudy: '进入学习',
    continueStudy: '继续学习',
    reviewCourse: '复习课程',
    linkedExam: '关联考核',
    examUnlocked: '已解锁考核',
    examLocked: '学完必修解锁',
    goExam: '前往考试',
    backToCourses: '返回课程列表',
    markComplete: '标记已学完',
    completed: '已学完',
    studyTime: '已学时长',
    courseware: '课件资料',
    uploadCourseware: '上传 PDF / 图片',
    download: '下载',
    assignPlan: '学习计划与催学',
    assignNow: '指派学习计划',
    remindIncomplete: '一键催学提醒',
    createFollowTask: '创建跟进任务',
    learnersProgress: '学员学习进度',
    addChapter: '新增章节',
    editCourse: '编辑课程',
    deleteCourse: '删除课程',
    // Exams sub-tabs
    subExamList: '考试中心',
    subWrongBook: '错题本',
    subGrading: '人工阅卷',
    subQuestionBank: '题库管理',
    startExam: '开始考试',
    resumeExam: '继续答题（恢复草稿）',
    retakeExam: '再次作答',
    viewResult: '查看结果',
    lockedByCourse: '需先学完关联课程',
    goStudyCourse: '先去学习',
    duration: '时长',
    passLine: '及格线',
    attemptsUsed: '已考次数',
    modeFixed: '固定组卷',
    modeRandom: '规则随机抽卷',
    policyImmediate: '交卷即看解析',
    policyAfterDeadline: '截止后统一公布',
    passed: '已通过',
    failed: '未通过',
    pendingReview: '待人工阅卷',
    inProgress: '答题中',
    // Workbench
    timeLeft: '剩余时间',
    tabSwitches: '切屏次数',
    draftSaved: '草稿已自动保存',
    savingDraft: '保存草稿中...',
    flagQuestion: '标记疑问',
    flagged: '已标记',
    submitExam: '提交试卷',
    submitting: '交卷中...',
    prevQuestion: '上一题',
    nextQuestion: '下一题',
    answerSheet: '答题卡',
    answered: '已答',
    unanswered: '未答',
    // Question types
    qSingle: '单选题',
    qMultiple: '多选题',
    qJudge: '判断题',
    qBlank: '填空题',
    qEssay: '简答题',
    diffEasy: '易',
    diffMedium: '中',
    diffHard: '难',
    partialHalf: '漏选得半分',
    partialAll: '全对得分',
    // Bank
    newQuestion: '新增题目',
    downloadTemplate: '下载导入模板',
    importExcel: '批量导入 .xlsx',
    exportExcel: '导出题库 .xlsx',
    searchPlaceholder: '搜索关键词...',
    allCategories: '全部分类',
    allTypes: '全部题型',
    allDifficulties: '全部难度',
    // Grading
    pendingGradingTitle: '待阅卷答卷',
    recentGradedTitle: '近期已阅卷',
    submitGrade: '提交评分并通知学员',
    referenceAnswer: '参考要点',
    studentAnswer: '学员作答',
    scoreInput: '得分',
    commentInput: '讲师评语（可选）',
    // Wrong book
    wrongCount: '错误次数',
    markMastered: '已掌握移除',
    wrongEmpty: '太棒了，当前没有待复习的错题',
    // Insights & Certs
    subMyCerts: '电子证书',
    subAnalytics: '成绩看板',
    viewCert: '查看 / 打印证书',
    copyVerifyLink: '复制验真链接',
    verifyOnline: '免登录验真',
    printCert: '打印 A4 证书',
    certValid: '有效证书',
    certRevoked: '已吊销',
    revokeCert: '吊销证书',
    restoreCert: '恢复有效',
    kpiPassRate: '考试通过率',
    kpiAvgScore: '平均得分率',
    kpiCertsIssued: '颁发证书数',
    kpiCourseCompletion: '平均完课率',
    scoreDistTitle: '分数段分布',
    topWrongTitle: '高频错题 Top 榜',
    examBreakdownTitle: '各场考试成绩统计',
    save: '保存',
    cancel: '取消',
    delete: '删除',
    confirm: '确认',
    loading: '加载中...',
    noData: '暂无数据',
  },
  en: {
    appTitle: 'Academy & Exams',
    tabCourses: 'Courses',
    tabExams: 'Exams & Bank',
    tabInsights: 'Certs & Analytics',
    newCourse: 'New Course',
    newCourseShort: 'Course',
    newExam: 'New Exam',
    newExamShort: 'Exam',
    exportReport: 'Export Report',
    exportShort: 'Export',
    authRequiredTitle: 'Open inside your workspace',
    authRequiredDesc:
      'Academy requires a workspace user app token for authentication. Please open it from your workspace.',
    required: 'Required',
    elective: 'Elective',
    chaptersCount: 'Chapters',
    estMinutes: 'min',
    progress: 'Progress',
    overallCompletion: 'Team Completion',
    startStudy: 'Start Learning',
    continueStudy: 'Continue',
    reviewCourse: 'Review',
    linkedExam: 'Linked Exam',
    examUnlocked: 'Exam Unlocked',
    examLocked: 'Finish required chapters',
    goExam: 'Take Exam',
    backToCourses: 'Back to Courses',
    markComplete: 'Mark Completed',
    completed: 'Completed',
    studyTime: 'Study Time',
    courseware: 'Courseware',
    uploadCourseware: 'Upload PDF / Image',
    download: 'Download',
    assignPlan: 'Assignments & Remind',
    assignNow: 'Assign Plan',
    remindIncomplete: 'Remind Learners',
    createFollowTask: 'Create Follow-up Task',
    learnersProgress: 'Learner Progress',
    addChapter: 'Add Chapter',
    editCourse: 'Edit Course',
    deleteCourse: 'Delete Course',
    subExamList: 'Exams',
    subWrongBook: 'Wrong Book',
    subGrading: 'Manual Grading',
    subQuestionBank: 'Question Bank',
    startExam: 'Start Exam',
    resumeExam: 'Resume Draft',
    retakeExam: 'Retake',
    viewResult: 'View Result',
    lockedByCourse: 'Complete linked course first',
    goStudyCourse: 'Study Course',
    duration: 'Duration',
    passLine: 'Pass Score',
    attemptsUsed: 'Attempts',
    modeFixed: 'Fixed Paper',
    modeRandom: 'Random Rules',
    policyImmediate: 'Immediate Review',
    policyAfterDeadline: 'After Deadline',
    passed: 'Passed',
    failed: 'Not Passed',
    pendingReview: 'Pending Review',
    inProgress: 'In Progress',
    timeLeft: 'Time Left',
    tabSwitches: 'Tab Switches',
    draftSaved: 'Draft auto-saved',
    savingDraft: 'Saving draft...',
    flagQuestion: 'Flag',
    flagged: 'Flagged',
    submitExam: 'Submit Exam',
    submitting: 'Submitting...',
    prevQuestion: 'Previous',
    nextQuestion: 'Next',
    answerSheet: 'Navigator',
    answered: 'Answered',
    unanswered: 'Unanswered',
    qSingle: 'Single Choice',
    qMultiple: 'Multiple Choice',
    qJudge: 'True / False',
    qBlank: 'Fill-in-Blank',
    qEssay: 'Essay',
    diffEasy: 'Easy',
    diffMedium: 'Medium',
    diffHard: 'Hard',
    partialHalf: 'Half Credit',
    partialAll: 'All-or-Nothing',
    newQuestion: 'New Question',
    downloadTemplate: 'Template .xlsx',
    importExcel: 'Import .xlsx',
    exportExcel: 'Export .xlsx',
    searchPlaceholder: 'Search...',
    allCategories: 'All Categories',
    allTypes: 'All Types',
    allDifficulties: 'All Levels',
    pendingGradingTitle: 'Pending Review',
    recentGradedTitle: 'Recently Graded',
    submitGrade: 'Save Grade & Notify',
    referenceAnswer: 'Reference Guide',
    studentAnswer: 'Examinee Answer',
    scoreInput: 'Score',
    commentInput: 'Instructor Feedback (optional)',
    wrongCount: 'Missed',
    markMastered: 'Mark Mastered',
    wrongEmpty: 'Great job! No active wrong questions.',
    subMyCerts: 'Certificates',
    subAnalytics: 'Analytics',
    viewCert: 'View / Print',
    copyVerifyLink: 'Copy Verify Link',
    verifyOnline: 'Verify Page',
    printCert: 'Print A4 Landscape',
    certValid: 'Valid',
    certRevoked: 'Revoked',
    revokeCert: 'Revoke',
    restoreCert: 'Restore',
    kpiPassRate: 'Pass Rate',
    kpiAvgScore: 'Avg Score',
    kpiCertsIssued: 'Certificates',
    kpiCourseCompletion: 'Course Rate',
    scoreDistTitle: 'Score Distribution',
    topWrongTitle: 'Top Missed Questions',
    examBreakdownTitle: 'Exam Performance',
    save: 'Save',
    cancel: 'Cancel',
    delete: 'Delete',
    confirm: 'Confirm',
    loading: 'Loading...',
    noData: 'No data yet',
  },
} as const

export type I18nKey = keyof (typeof dict)['zh']

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  return raw.trim().toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

let externalSetter: ((l: Locale) => void) | null = null

export function setAppLocale(locale: Locale): void {
  externalSetter?.(locale)
}

interface LocaleContextValue {
  locale: Locale
  setLocale: (l: Locale) => void
  t: (key: I18nKey) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  setLocale: () => {},
  t: (k) => dict.zh[k],
})

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(() => {
    if (typeof window === 'undefined') return 'zh'
    const qp = new URLSearchParams(window.location.search).get('lang')
    if (qp) return normalizeLocale(qp)
    return normalizeLocale(navigator.language)
  })

  useEffect(() => {
    externalSetter = setLocale
    return () => {
      if (externalSetter === setLocale) externalSetter = null
    }
  }, [])

  const t = (key: I18nKey) => dict[locale][key] ?? dict.zh[key]

  return (
    <LocaleContext.Provider value={{ locale, setLocale, t }}>
      {children}
    </LocaleContext.Provider>
  )
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext)
}
