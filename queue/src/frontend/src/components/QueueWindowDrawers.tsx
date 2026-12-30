import { useEffect, useState } from 'react'
import { Drawer } from '@/components/Drawer'
import { UserPickerField } from '@/components/UserPickerField'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { CSVImportResult, QueueItem, UserLite, WindowItem } from '@/lib/types'

export function QueueEditDrawer({
  open,
  onOpenChange,
  siteId,
  queue,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  siteId: string
  queue: QueueItem | null
  onSaved: () => void
}) {
  const { t } = useI18n()
  const snap = useFrozenSnapshot(queue, open)
  const isEdit = Boolean(snap)

  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [prefix, setPrefix] = useState('')
  const [desc, setDesc] = useState('')
  const [stopTime, setStopTime] = useState('17:30')
  const [maxWait, setMaxWait] = useState('100')
  const [prioEnabled, setPrioEnabled] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (queue) {
      setCode(queue.code)
      setName(queue.name)
      setPrefix(queue.prefix)
      setDesc(queue.description || '')
      setStopTime(queue.stop_issue_time || '17:30')
      setMaxWait(String(queue.max_waiting || 100))
      setPrioEnabled(queue.priority_enabled)
    } else {
      setCode('')
      setName('')
      setPrefix('')
      setDesc('')
      setStopTime('17:30')
      setMaxWait('100')
      setPrioEnabled(true)
    }
  }, [open, queue?.id])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !prefix.trim() || submitting) return
    setSubmitting(true)
    try {
      const body = {
        code: code.trim(),
        name: name.trim(),
        prefix: prefix.trim().toUpperCase(),
        description: desc.trim(),
        stop_issue_time: stopTime,
        max_waiting: Math.max(10, Number(maxWait) || 100),
        priority_enabled: prioEnabled,
      }
      if (queue) {
        await api.updateQueue(queue.id, body)
      } else {
        await api.createQueue(siteId, body)
      }
      void showToast('success', t('save'))
      onSaved()
      onOpenChange(false)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? t('queueDrawerEdit') : t('queueDrawerNew')}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] qd-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="queue-edit-form"
            disabled={!name.trim() || !prefix.trim() || submitting}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white qd-hover-primary disabled:opacity-50"
          >
            {submitting ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <form id="queue-edit-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('queueName')} *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="qd-input"
              required
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('queuePrefix')} *
            </label>
            <input
              type="text"
              maxLength={4}
              value={prefix}
              disabled={isEdit}
              onChange={(e) => setPrefix(e.target.value.toUpperCase())}
              placeholder="C"
              className="qd-input disabled:opacity-60"
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0 space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('queueStopTime')}
            </label>
            <input
              type="time"
              value={stopTime}
              onChange={(e) => setStopTime(e.target.value)}
              className="qd-input"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('queueMaxWait')}
            </label>
            <input
              type="number"
              min={5}
              value={maxWait}
              onChange={(e) => setMaxWait(e.target.value)}
              className="qd-input"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('queueDesc')}
          </label>
          <textarea
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            className="qd-textarea"
            rows={2}
          />
        </div>

        <label className="flex cursor-pointer items-start gap-2.5">
          <span className="flex h-5 items-center">
            <input
              type="checkbox"
              checked={prioEnabled}
              onChange={(e) => setPrioEnabled(e.target.checked)}
              className="size-4 accent-[var(--brand)]"
            />
          </span>
          <span className="text-xs leading-5 font-medium text-[var(--text)]">
            {t('queuePrioEnabled')}
          </span>
        </label>
      </form>
    </Drawer>
  )
}

export function WindowEditDrawer({
  open,
  onOpenChange,
  siteId,
  windowItem,
  queues,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  siteId: string
  windowItem: WindowItem | null
  queues: QueueItem[]
  onSaved: () => void
}) {
  const { t } = useI18n()
  const snap = useFrozenSnapshot(windowItem, open)
  const isEdit = Boolean(snap)

  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [zone, setZone] = useState('大厅东区')
  const [clerk, setClerk] = useState<UserLite | null>(null)
  const [skills, setSkills] = useState<string[]>([])
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (windowItem) {
      setCode(windowItem.code)
      setName(windowItem.name)
      setZone(windowItem.zone || '大厅东区')
      setClerk(
        windowItem.clerk_user_id > 0
          ? {
              userid: windowItem.clerk_user_id,
              nickname: windowItem.clerk_name || `#${windowItem.clerk_user_id}`,
              avatar: windowItem.clerk_avatar,
            }
          : null,
      )
      setSkills(windowItem.skill_queue_ids || [])
    } else {
      setCode('')
      setName('')
      setZone('大厅东区')
      setClerk(null)
      setSkills(queues[0] ? [queues[0].id] : [])
    }
  }, [open, windowItem?.id])

  const toggleSkill = (qid: string) => {
    setSkills((prev) =>
      prev.includes(qid) ? prev.filter((id) => id !== qid) : [...prev, qid],
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !code.trim() || submitting) return
    setSubmitting(true)
    try {
      const body = {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        zone: zone.trim(),
        skill_queue_ids: skills,
        clerk_user_id: clerk?.userid ?? 0,
        clerk_name: clerk?.nickname ?? '',
        clerk_avatar: clerk?.avatar ?? '',
      }
      if (windowItem) {
        await api.updateWindow(windowItem.id, body)
      } else {
        await api.createWindow(siteId, body)
      }
      void showToast('success', t('save'))
      onSaved()
      onOpenChange(false)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? t('windowDrawerEdit') : t('windowDrawerNew')}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] qd-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="window-edit-form"
            disabled={!name.trim() || !code.trim() || submitting}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white qd-hover-primary disabled:opacity-50"
          >
            {submitting ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <form id="window-edit-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('windowCode')} *
            </label>
            <input
              type="text"
              value={code}
              disabled={isEdit}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="W05"
              className="qd-input disabled:opacity-60"
              required
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('windowName')} *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="5号专窗"
              className="qd-input"
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('windowZone')}
            </label>
            <input
              type="text"
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              className="qd-input"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('windowClerk')}
            </label>
            <UserPickerField
              value={clerk}
              onChange={setClerk}
              placeholder={t('pickClerk')}
              title={t('pickClerk')}
            />
          </div>
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('windowSkills')}
          </label>
          <div className="space-y-2">
            {queues.map((q) => (
              <label key={q.id} className="flex cursor-pointer items-start gap-2.5">
                <span className="flex h-5 items-center">
                  <input
                    type="checkbox"
                    checked={skills.includes(q.id)}
                    onChange={() => toggleSkill(q.id)}
                    className="size-4 accent-[var(--brand)]"
                  />
                </span>
                <span className="text-xs leading-5 text-[var(--text)]">
                  [{q.prefix}] {q.name}
                </span>
              </label>
            ))}
          </div>
        </div>
      </form>
    </Drawer>
  )
}

const SAMPLE_CSV = `kind,code,name,prefix_or_zone,stop_or_skills,max_waiting,priority_enabled
queue,Q-TAX,税务专窗,T,17:00,60,true
window,W05,5号税务综合窗,大厅西区,T|B,,`

export function CSVImportDrawer({
  open,
  onOpenChange,
  siteId,
  onImported,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  siteId: string
  onImported: () => void
}) {
  const { t } = useI18n()
  const [csvText, setCsvText] = useState('')
  const [preview, setPreview] = useState<CSVImportResult | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setPreview(null)
    }
  }, [open])

  const runImport = async (dryRun: boolean) => {
    if (!csvText.trim() || busy) return
    setBusy(true)
    try {
      const res = await api.importConfigCSV(siteId, csvText, dryRun)
      setPreview(res)
      if (!dryRun) {
        void showToast(
          'success',
          t('csvImportDone', { ins: res.insert_count, upd: res.update_count }),
        )
        onImported()
        onOpenChange(false)
      }
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('csvDrawerTitle')}
      description={t('csvDrawerDesc')}
      sizeClassName="md:max-w-[600px]"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] qd-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={() => runImport(true)}
            disabled={!csvText.trim() || busy}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] qd-hover-fill disabled:opacity-50"
          >
            {t('csvPreviewBtn')}
          </button>
          <button
            type="button"
            onClick={() => runImport(false)}
            disabled={!preview || preview.error_count > 0 || busy}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white qd-hover-primary disabled:opacity-50"
          >
            {t('csvCommitBtn')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-[var(--text-2)]">
            kind,code,name,prefix_or_zone,stop_or_skills,max_waiting,priority_enabled
          </span>
          <button
            type="button"
            onClick={() => setCsvText(SAMPLE_CSV)}
            className="shrink-0 rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-medium text-[var(--primary-text)]"
          >
            {t('csvLoadSample')}
          </button>
        </div>

        <textarea
          value={csvText}
          onChange={(e) => {
            setCsvText(e.target.value)
            setPreview(null)
          }}
          rows={7}
          className="qd-textarea font-mono text-xs"
          placeholder={SAMPLE_CSV}
        />

        {preview && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-1 font-medium text-[var(--primary-text)]">
                {t('csvInserted', { n: preview.insert_count })}
              </span>
              <span className="rounded-full bg-[var(--info-soft)] px-2.5 py-1 font-medium text-[var(--info-text)]">
                {t('csvUpdated', { n: preview.update_count })}
              </span>
              <span className="rounded-full bg-[var(--warning-soft)] px-2.5 py-1 font-medium text-[var(--warning-text)]">
                {t('csvSkipped', { n: preview.skip_count })}
              </span>
              <span className="rounded-full bg-[var(--danger-soft)] px-2.5 py-1 font-medium text-[var(--danger-text)]">
                {t('csvErrors', { n: preview.error_count })}
              </span>
            </div>

            <div className="overflow-x-auto rounded-xl bg-[var(--block-2)]">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                    <th className="py-2 pl-3 pr-2 whitespace-nowrap">#</th>
                    <th className="py-2 px-2 whitespace-nowrap">Kind</th>
                    <th className="py-2 px-2 whitespace-nowrap">Code</th>
                    <th className="py-2 px-2 whitespace-nowrap">Name</th>
                    <th className="py-2 pl-2 pr-3 whitespace-nowrap">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r) => (
                    <tr key={`${r.row}-${r.code}`} className="border-b border-[var(--separator)] last:border-0">
                      <td className="py-2 pl-3 pr-2 tabular-nums text-[var(--text-3)]">{r.row}</td>
                      <td className="py-2 px-2">{r.kind}</td>
                      <td className="py-2 px-2 font-mono">{r.code}</td>
                      <td className="py-2 px-2">{r.name}</td>
                      <td className="py-2 pl-2 pr-3">
                        <span
                          className={
                            r.action === 'error'
                              ? 'text-[var(--danger-text)]'
                              : r.action === 'insert'
                                ? 'text-[var(--primary-text)]'
                                : 'text-[var(--text-2)]'
                          }
                        >
                          {r.action}
                          {r.error ? ` · ${r.error}` : ''}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Drawer>
  )
}
