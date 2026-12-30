import type { Dict } from './index'

// 数据备份/还原界面（components/backup.tsx）。
export const backup: Dict = {
  'backup.title': { zh: '数据备份', en: 'Data backup' },
  'backup.description': {
    zh: '备份整库（含手写签名、异议、审计与设置）。每天自动备份一次并保留最近 7 份。',
    en: 'Back up the entire database (including handwritten signatures, disputes, audit logs and settings). Automatically backed up once a day, keeping the latest 7 copies.',
  },
  'backup.volumeHint': {
    zh: '备份存于服务器数据卷内，请定期「下载」到本地——卷损坏时才能据此恢复。',
    en: 'Backups are stored on the server data volume. Please "download" them locally regularly—they are your only recovery option if the volume is damaged.',
  },
  'backup.create': { zh: '立即备份', en: 'Back up now' },
  'backup.creating': { zh: '备份中…', en: 'Backing up…' },
  'backup.restore': { zh: '还原', en: 'Restore' },

  'backup.loadFailed': { zh: '加载失败', en: 'Failed to load' },
  'backup.retryLater': { zh: '请稍后重试', en: 'Please try again later' },

  'backup.created': { zh: '备份已生成', en: 'Backup created' },
  'backup.createFailed': { zh: '备份失败', en: 'Backup failed' },

  'backup.downloadFailed': { zh: '下载失败', en: 'Download failed' },

  'backup.restoreConfirmTitle': { zh: '用此备份还原？', en: 'Restore from this backup?' },
  'backup.restoreConfirmContent': {
    zh: '将用「{name}」覆盖当前数据库，现有工资条 / 签名 / 异议 / 设置会被整体替换为该备份时间点的状态，且不可恢复。确定继续？',
    en: 'This will overwrite the current database with "{name}". Existing payslips / signatures / disputes / settings will be entirely replaced with the state at that backup point, and this cannot be undone. Continue?',
  },
  'backup.restored': {
    zh: '已还原，请刷新页面查看还原后的数据',
    en: 'Restored. Please refresh the page to see the restored data.',
  },
  'backup.restoreFailed': { zh: '还原失败', en: 'Restore failed' },

  'backup.deleteConfirmTitle': { zh: '删除备份？', en: 'Delete backup?' },
  'backup.deleteConfirmContent': {
    zh: '确定删除备份「{name}」？此操作不可恢复。',
    en: 'Delete backup "{name}"? This action cannot be undone.',
  },
  'backup.deleted': { zh: '备份已删除', en: 'Backup deleted' },
  'backup.deleteFailed': { zh: '删除失败', en: 'Delete failed' },

  'backup.empty': { zh: '暂无备份', en: 'No backups yet' },
  'backup.emptyHint': {
    zh: '点击「立即备份」生成第一份，或等每日自动备份。',
    en: 'Click "Back up now" to create the first one, or wait for the daily automatic backup.',
  },
}
