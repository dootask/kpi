import { useEffect, useRef, useState } from 'react'
import { AppSelect } from '@/components/ui/AppSelect'
import { AnimatedModal } from '@/components/ui/ModalShell'
import { useLocale } from '@/lib/i18n'
import type { TableSummary, TemplateInfo, Workbook } from '@/lib/types'

interface WorkbookModalProps {
  open: boolean
  workbook: Workbook | null
  templates: TemplateInfo[]
  onClose: () => void
  onSubmit: (payload: {
    name: string
    description?: string
    template_id?: string
  }) => Promise<void>
}

export function WorkbookModal({
  open,
  workbook,
  templates,
  onClose,
  onSubmit,
}: WorkbookModalProps) {
  const { locale, t } = useLocale()
  const lastIsEditRef = useRef(Boolean(workbook))
  if (open) {
    lastIsEditRef.current = Boolean(workbook)
  }
  const isEdit = open ? Boolean(workbook) : lastIsEditRef.current
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(workbook?.name ?? '')
    setDescription(workbook?.description ?? '')
    setTemplateId('')
  }, [open, workbook])

  const templateOptions = [
    { value: '', label: t('blankWorkbook') },
    ...templates.map((tpl) => ({
      value: tpl.id,
      label: locale === 'en' ? tpl.name_en || tpl.name : tpl.name,
    })),
  ]

  async function handleSave() {
    if (!name.trim() && !templateId) return
    setSaving(true)
    try {
      const selectedTpl = templates.find((tpl) => tpl.id === templateId)
      const finalName =
        name.trim() ||
        (selectedTpl
          ? locale === 'en'
            ? selectedTpl.name_en || selectedTpl.name
            : selectedTpl.name
          : '')
      await onSubmit({
        name: finalName,
        description: description.trim() || undefined,
        template_id: templateId || undefined,
      })
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <AnimatedModal
      open={open}
      onClose={onClose}
      title={isEdit ? t('editWorkbook') : t('newWorkbook')}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-full bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] md:h-8 md:text-[13px]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving || (!name.trim() && !templateId)}
            onClick={() => void handleSave()}
            className="h-10 rounded-full bg-[var(--brand)] px-4 text-sm font-medium text-white tb-hover-primary disabled:opacity-50 md:h-8 md:text-[13px]"
          >
            {saving ? t('saving') : isEdit ? t('save') : t('create')}
          </button>
        </>
      }
    >
      <div className="space-y-3.5">
        {!isEdit && templates.length > 0 && (
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('workbookFromTemplate')}
            </label>
            <AppSelect
              value={templateId}
              onValueChange={(v) => {
                setTemplateId(v)
                const tpl = templates.find((x) => x.id === v)
                if (tpl && !name.trim()) {
                  setName(locale === 'en' ? tpl.name_en || tpl.name : tpl.name)
                }
              }}
              options={templateOptions}
            />
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('workbookName')}
          </label>
          <input
            type="text"
            className="tb-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('workbookNamePlaceholder')}
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('workbookDesc')}
          </label>
          <textarea
            className="tb-textarea"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('workbookDescPlaceholder')}
          />
        </div>
      </div>
    </AnimatedModal>
  )
}

interface TableNameModalProps {
  open: boolean
  table: TableSummary | null
  onClose: () => void
  onSubmit: (name: string) => Promise<void>
}

export function TableNameModal({
  open,
  table,
  onClose,
  onSubmit,
}: TableNameModalProps) {
  const { t } = useLocale()
  const lastIsEditRef = useRef(Boolean(table))
  if (open) {
    lastIsEditRef.current = Boolean(table)
  }
  const isEdit = open ? Boolean(table) : lastIsEditRef.current
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(table?.name ?? '')
  }, [open, table])

  async function handleSave() {
    if (!name.trim()) return
    setSaving(true)
    try {
      await onSubmit(name.trim())
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <AnimatedModal
      open={open}
      onClose={onClose}
      title={isEdit ? t('editTable') : t('newTable')}
      maxWidthClass="max-w-md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-full bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] md:h-8 md:text-[13px]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving || !name.trim()}
            onClick={() => void handleSave()}
            className="h-10 rounded-full bg-[var(--brand)] px-4 text-sm font-medium text-white tb-hover-primary disabled:opacity-50 md:h-8 md:text-[13px]"
          >
            {saving ? t('saving') : isEdit ? t('save') : t('create')}
          </button>
        </>
      }
    >
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-[var(--text-2)]">
          {t('tableName')}
        </label>
        <input
          type="text"
          className="tb-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('tableNamePlaceholder')}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void handleSave()
          }}
        />
      </div>
    </AnimatedModal>
  )
}
