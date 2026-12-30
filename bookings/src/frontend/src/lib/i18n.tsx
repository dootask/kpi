import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'

export type Locale = 'zh' | 'en'

const ZH = {
  appTitle: '预约排期中心',
  tabBookings: '预约日程',
  tabEventTypes: '预约类型',
  tabAvailability: '可用时段',
  newEventType: '新建预约类型',
  newEventTypeShort: '新建',
  kpiToday: '今日待接待',
  kpiNext7: '未来 7 天',
  kpiMonth: '本月累计',
  kpiCancelRate: '取消率',
  statusUpcoming: '即将到来',
  statusCompleted: '已完成',
  statusCancelled: '已取消',
  statusAll: '全部',
  scopeAll: '全部预约',
  scopeMine: '我负责的',
  allEventTypes: '全部预约类型',
  searchPlaceholder: '搜索编号 / 访客 / 接待人',
  exportExcel: '导出 Excel',
  filter: '筛选',
  reset: '重置',
  emptyBookingsTitle: '暂无符合条件的预约',
  emptyBookingsDesc: '您可以复制预约类型链接分享给外部访客，或切换其他筛选条件。',
  emptyEventsTitle: '暂无预约类型',
  emptyEventsDesc: '创建对外预约类型后，可生成公开预约链接、二维码和官网 iframe 嵌入代码。',
  copied: '已复制到剪贴板',
  copyLink: '复制链接',
  shareEmbed: '分享与嵌入',
  edit: '编辑',
  delete: '删除',
  save: '保存',
  cancel: '取消',
  confirm: '确认',
  meetingOnline: '线上会议',
  meetingPhone: '电话沟通',
  meetingInPerson: '线下面谈',
  modeIndividual: '个人预约',
  modeRoundRobin: '团队轮询',
  minutesUnit: '分钟',
  shareTitle: '分享与嵌入网站（iframe）',
  shareTabLink: '链接与二维码',
  shareTabEmbed: '嵌入网站 (iframe)',
  shareLinkLabel: '免登录公开预约链接',
  embedConfigLabel: '嵌入网站（iframe）代码生成器',
  embedHideHeader: '隐藏顶部标题栏（hideHeader=1）',
  embedThemeLabel: '指定主题（同步写入 color-scheme）',
  embedThemeAuto: '跟随外部宿主',
  embedThemeLight: '浅色 (light)',
  embedThemeDark: '深色 (dark)',
  embedLangLabel: '指定语言',
  embedLangAuto: '跟随浏览器/默认',
  embedCodeLabel: '嵌入代码',
  copyCode: '复制代码',
  // Public booking page
  publicTitle: '在线预约',
  selectDate: '选择日期',
  selectTime: '选择时间段',
  noSlotsToday: '当日暂无可预约时段，请切换其他日期',
  loadingSlots: '正在拉取实时空闲时段…',
  yourInfo: '填写预约信息',
  guestName: '您的姓名',
  guestNamePlaceholder: '请输入姓名',
  guestContact: '邮箱或手机号',
  guestContactPlaceholder: '用于接收预约确认与日程通知',
  guestNotes: '补充备注（选填）',
  guestNotesPlaceholder: '可说明议题背景、参会人数或特殊需求',
  submitBooking: '确认提交预约',
  submitting: '正在提交…',
  bookingSuccessTitle: '预约已确认！',
  bookingSuccessDesc: '请保存下方预约编号与管理链接，您可随时凭此链接改期、取消或加入日历。',
  bookingCodeLabel: '预约编号',
  downloadIcs: '下载 .ics 加入日历',
  manageBookingLink: '查看 / 改期 / 取消预约',
  bookAnother: '再次预约',
  eventNotFoundTitle: '预约链接不存在或已暂停',
  eventNotFoundDesc: '请联系分享此链接的接待人员确认最新预约地址。',
  manageTitle: '预约详情与自助管理',
  manageNotFoundTitle: '预约凭证无效或已失效',
  manageNotFoundDesc: '请检查链接是否完整，或联系接待人核实预约编号。',
  rescheduleBtn: '改期',
  cancelBookingBtn: '取消预约',
  confirmReschedule: '确认改期',
  confirmCancelBooking: '确认取消预约',
  cancelReasonPlaceholder: '选填：取消原因（将同步通知接待人）',
  backToDetails: '返回详情',
  standaloneAuthHintTitle: '请在工作台中打开预约排期中心',
  standaloneAuthHintDesc: '内部管理台需要验证工作区身份令牌；外部访客预约请直接访问公开链接 /apps/bookings/b/<slug>。',
}

const EN: typeof ZH = {
  appTitle: 'Bookings',
  tabBookings: 'Schedule',
  tabEventTypes: 'Event Types',
  tabAvailability: 'Availability',
  newEventType: 'New Event Type',
  newEventTypeShort: 'New',
  kpiToday: 'Today Pending',
  kpiNext7: 'Next 7 Days',
  kpiMonth: 'This Month',
  kpiCancelRate: 'Cancel Rate',
  statusUpcoming: 'Upcoming',
  statusCompleted: 'Completed',
  statusCancelled: 'Cancelled',
  statusAll: 'All',
  scopeAll: 'All Bookings',
  scopeMine: 'Assigned to Me',
  allEventTypes: 'All Event Types',
  searchPlaceholder: 'Search code / guest / host',
  exportExcel: 'Export Excel',
  filter: 'Filter',
  reset: 'Reset',
  emptyBookingsTitle: 'No bookings found',
  emptyBookingsDesc: 'Share an event type link with guests or adjust your filters.',
  emptyEventsTitle: 'No event types yet',
  emptyEventsDesc: 'Create an event type to generate public booking links, QR codes, and iframe embeds.',
  copied: 'Copied to clipboard',
  copyLink: 'Copy Link',
  shareEmbed: 'Share & Embed',
  edit: 'Edit',
  delete: 'Delete',
  save: 'Save',
  cancel: 'Cancel',
  confirm: 'Confirm',
  meetingOnline: 'Online Meeting',
  meetingPhone: 'Phone Call',
  meetingInPerson: 'In-Person',
  modeIndividual: 'Individual',
  modeRoundRobin: 'Round-Robin',
  minutesUnit: 'min',
  shareTitle: 'Share & Website Embed (iframe)',
  shareTabLink: 'Link & QR Code',
  shareTabEmbed: 'Embed (iframe)',
  shareLinkLabel: 'Public Booking Link (No Login Required)',
  embedConfigLabel: 'Iframe Embed Code Generator',
  embedHideHeader: 'Hide Header (hideHeader=1)',
  embedThemeLabel: 'Theme (syncs color-scheme)',
  embedThemeAuto: 'Follow Host',
  embedThemeLight: 'Light',
  embedThemeDark: 'Dark',
  embedLangLabel: 'Language',
  embedLangAuto: 'Auto',
  embedCodeLabel: 'Embed Code',
  copyCode: 'Copy Code',
  publicTitle: 'Book a Meeting',
  selectDate: 'Select Date',
  selectTime: 'Select Time Slot',
  noSlotsToday: 'No available slots on this date. Please pick another date.',
  loadingSlots: 'Checking live availability…',
  yourInfo: 'Your Details',
  guestName: 'Your Name',
  guestNamePlaceholder: 'Enter your name',
  guestContact: 'Email or Phone',
  guestContactPlaceholder: 'For booking confirmation & calendar details',
  guestNotes: 'Notes (Optional)',
  guestNotesPlaceholder: 'Share topics or background ahead of the meeting',
  submitBooking: 'Confirm Booking',
  submitting: 'Submitting…',
  bookingSuccessTitle: 'Booking Confirmed!',
  bookingSuccessDesc: 'Save your booking code and management link to reschedule, cancel, or add to your calendar.',
  bookingCodeLabel: 'Booking Code',
  downloadIcs: 'Add to Calendar (.ics)',
  manageBookingLink: 'Manage / Reschedule / Cancel',
  bookAnother: 'Book Another Slot',
  eventNotFoundTitle: 'Booking Link Not Found',
  eventNotFoundDesc: 'This booking type does not exist or is currently paused.',
  manageTitle: 'Manage Booking',
  manageNotFoundTitle: 'Invalid Management Link',
  manageNotFoundDesc: 'Please verify your booking link or contact the host.',
  rescheduleBtn: 'Reschedule',
  cancelBookingBtn: 'Cancel Booking',
  confirmReschedule: 'Confirm New Time',
  confirmCancelBooking: 'Confirm Cancellation',
  cancelReasonPlaceholder: 'Optional: reason for cancellation',
  backToDetails: 'Back to Details',
  standaloneAuthHintTitle: 'Please open Bookings inside your workspace',
  standaloneAuthHintDesc: 'Internal management requires workspace authentication. Guests can book directly via /apps/bookings/b/<slug>.',
}

export type Translations = typeof ZH

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  return raw.trim().toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

const listeners = new Set<(locale: Locale) => void>()
let currentLocale: Locale = 'zh'

export function setAppLocale(locale: Locale): void {
  if (currentLocale === locale) return
  currentLocale = locale
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN'
  }
  for (const fn of listeners) fn(locale)
}

interface I18nValue {
  locale: Locale
  t: Translations
}

const I18nContext = createContext<I18nValue>({ locale: 'zh', t: ZH })

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const qp = new URLSearchParams(window.location.search).get('lang')
      if (qp) {
        const next = normalizeLocale(qp)
        setAppLocale(next)
        setLocale(next)
      }
    }
    const sub = (next: Locale) => setLocale(next)
    listeners.add(sub)
    return () => {
      listeners.delete(sub)
    }
  }, [])

  return (
    <I18nContext.Provider value={{ locale, t: locale === 'en' ? EN : ZH }}>
      {children}
    </I18nContext.Provider>
  )
}

export function useI18n(): I18nValue {
  return useContext(I18nContext)
}
