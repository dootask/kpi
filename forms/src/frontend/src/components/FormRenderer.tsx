import { useState } from 'react'
import {
  FileText,
  ImagePlus,
  Loader2,
  Paperclip,
  Star,
  Trash2,
} from 'lucide-react'
import { SignaturePad } from '@/components/SignaturePad'
import { AppSelect } from '@/components/ui/AppSelect'
import { useLocale } from '@/lib/i18n'
import type { FormField, UploadedFileRef } from '@/lib/types'
import {
  extractOtherOptionText,
  isFieldVisible,
  isOtherOptionValue,
  makeOtherOptionValue,
} from '@/lib/validation'

interface FormRendererProps {
  title: string
  description?: string
  fields: Array<FormField>
  allFields?: Array<FormField>
  answers: Record<string, unknown>
  optionUsage?: Record<string, Record<string, number>>
  onChange: (fieldId: string, value: unknown) => void
  onUploadFile?: (field: FormField, file: File) => Promise<UploadedFileRef>
  errors?: Record<string, string>
  disabled?: boolean
  showHeader?: boolean
  pageTitle?: string
  pageDescription?: string
  questionStartIndex?: number
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** 按题目顺序定位第一条未通过校验的题目并平滑滚动到视口中央、聚焦首个文本/选择控件 */
export function scrollToFirstErrorField(
  fields: Array<FormField>,
  errors: Record<string, string>,
): void {
  if (typeof document === 'undefined') return
  const first = fields.find((f) => Boolean(errors[f.id]))
  if (!first) return
  requestAnimationFrame(() => {
    const safeId =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(first.id)
        : first.id.replace(/"/g, '\\"')
    const card = document.querySelector<HTMLElement>(`[data-field-id="${safeId}"]`)
    if (!card) return
    card.scrollIntoView({ behavior: 'smooth', block: 'center' })
    const isMobileEnv =
      typeof window !== 'undefined' &&
      (Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
        window.innerWidth < 768)
    if (!isMobileEnv) {
      const focusable = card.querySelector<HTMLElement>(
        'input:not([type="file"]):not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not(:disabled), textarea:not(:disabled), select:not(:disabled), button[role="combobox"]:not(:disabled)',
      )
      if (focusable) {
        focusable.focus({ preventScroll: true })
      }
    }
  })
}

export function FormRenderer({
  title,
  description,
  fields,
  allFields,
  answers,
  optionUsage,
  onChange,
  onUploadFile,
  errors = {},
  disabled = false,
  showHeader = true,
  pageTitle,
  pageDescription,
  questionStartIndex = 0,
}: FormRendererProps) {
  const { t } = useLocale()
  const [uploadingFieldId, setUploadingFieldId] = useState<string | null>(null)
  const [uploadErrors, setUploadErrors] = useState<Record<string, string>>({})

  const lookupFields = allFields ?? fields
  const visibleFields = fields.filter(
    (f) => f.type !== 'page_break' && isFieldVisible(f, answers, lookupFields),
  )
  let questionNumber = questionStartIndex

  const handleFilePick = async (
    field: FormField,
    fileList: FileList | null,
  ) => {
    if (!fileList || fileList.length === 0 || !onUploadFile) return
    const existing = Array.isArray(answers[field.id])
      ? (answers[field.id] as Array<UploadedFileRef>)
      : []
    const max = field.type === 'image' ? (field.maxFiles ?? 5) : (field.maxFiles ?? 3)
    const remaining = Math.max(0, max - existing.length)
    if (remaining === 0) {
      setUploadErrors((prev) => ({
        ...prev,
        [field.id]: `最多上传 ${max} 个`,
      }))
      return
    }

    setUploadingFieldId(field.id)
    setUploadErrors((prev) => {
      const next = { ...prev }
      delete next[field.id]
      return next
    })

    const nextFiles = [...existing]
    try {
      const picked = Array.from(fileList).slice(0, remaining)
      for (const file of picked) {
        const uploaded = await onUploadFile(field, file)
        nextFiles.push(uploaded)
      }
      onChange(field.id, nextFiles)
    } catch (err) {
      setUploadErrors((prev) => ({
        ...prev,
        [field.id]: err instanceof Error ? err.message : '上传失败',
      }))
    } finally {
      setUploadingFieldId(null)
    }
  }

  return (
    <div className="space-y-4">
      {showHeader ? (
        <div className="rounded-2xl bg-block p-5 md:p-6">
          <div className="h-1.5 w-14 rounded-full bg-brand mb-4" />
          <h1 className="text-xl md:text-2xl font-semibold text-foreground leading-snug">
            {title || t('formTitlePlaceholder')}
          </h1>
          {description ? (
            <p className="mt-2 text-sm text-text-2 whitespace-pre-wrap leading-relaxed">
              {description}
            </p>
          ) : null}
        </div>
      ) : null}

      {pageTitle || pageDescription ? (
        <div className="rounded-2xl bg-block px-5 py-4 border-l-4 border-brand space-y-1">
          {pageTitle ? (
            <h2 className="text-base font-semibold text-foreground">
              {pageTitle}
            </h2>
          ) : null}
          {pageDescription ? (
            <p className="text-xs text-text-2 whitespace-pre-wrap leading-relaxed">
              {pageDescription}
            </p>
          ) : null}
        </div>
      ) : null}

      {visibleFields.length === 0 ? (
        <div className="rounded-2xl bg-block p-8 text-center text-sm text-text-3">
          {t('noFieldsYet')}
        </div>
      ) : (
        visibleFields.map((field) => {
          // 纯展示型分节标题块
          if (field.type === 'section') {
            return (
              <div
                key={field.id}
                className="rounded-2xl bg-block px-5 py-4 border-l-4 border-brand space-y-1"
              >
                <h2 className="text-base font-semibold text-foreground">
                  {field.title}
                </h2>
                {field.description ? (
                  <p className="text-xs text-text-2 whitespace-pre-wrap leading-relaxed">
                    {field.description}
                  </p>
                ) : null}
              </div>
            )
          }

          questionNumber += 1
          const qNum = questionNumber
          const val = answers[field.id]
          const err = errors[field.id] || uploadErrors[field.id]

          return (
            <div
              key={field.id}
              data-field-id={field.id}
              className={`rounded-2xl bg-block p-5 space-y-3 min-w-0 overflow-hidden transition-colors ${
                err ? 'ring-1 ring-danger/70' : ''
              }`}
            >
              <div>
                <div className="flex items-start gap-1.5 text-[15px] font-medium text-foreground">
                  <span className="text-text-3 text-xs font-mono mt-1">
                    {String(qNum).padStart(2, '0')}
                  </span>
                  <span className="flex-1">
                    {field.title}
                    {field.required ? (
                      <span className="ml-1 text-danger">*</span>
                    ) : null}
                  </span>
                </div>
                {field.description ? (
                  <p className="mt-1 pl-6 text-xs text-text-2 leading-relaxed">
                    {field.description}
                  </p>
                ) : null}
              </div>

              <div className="pl-0 md:pl-6 min-w-0">
                {field.type === 'text' ? (
                  <input
                    type="text"
                    className="fm-input"
                    disabled={disabled}
                    placeholder={field.placeholder || ''}
                    value={String(val ?? '')}
                    onChange={(e) => onChange(field.id, e.target.value)}
                  />
                ) : null}

                {field.type === 'textarea' ? (
                  <textarea
                    className="fm-textarea"
                    disabled={disabled}
                    placeholder={field.placeholder || ''}
                    value={String(val ?? '')}
                    onChange={(e) => onChange(field.id, e.target.value)}
                  />
                ) : null}

                {field.type === 'number' ? (
                  <input
                    type="number"
                    className="fm-input"
                    disabled={disabled}
                    placeholder={field.placeholder || '0'}
                    value={val === undefined || val === null ? '' : String(val)}
                    onChange={(e) => onChange(field.id, e.target.value)}
                  />
                ) : null}

                {field.type === 'date' ? (
                  <input
                    type="date"
                    className="fm-input"
                    disabled={disabled}
                    value={String(val ?? '')}
                    onChange={(e) => onChange(field.id, e.target.value)}
                  />
                ) : null}

                {field.type === 'datetime' ? (
                  <input
                    type="datetime-local"
                    className="fm-input"
                    disabled={disabled}
                    value={String(val ?? '')}
                    onChange={(e) => onChange(field.id, e.target.value)}
                  />
                ) : null}

                {field.type === 'email' ? (
                  <input
                    type="email"
                    className="fm-input"
                    disabled={disabled}
                    placeholder={field.placeholder || 'name@example.com'}
                    value={String(val ?? '')}
                    onChange={(e) => onChange(field.id, e.target.value)}
                  />
                ) : null}

                {field.type === 'phone' ? (
                  <input
                    type="tel"
                    className="fm-input"
                    disabled={disabled}
                    placeholder={field.placeholder || '138 0000 0000'}
                    value={String(val ?? '')}
                    onChange={(e) => onChange(field.id, e.target.value)}
                  />
                ) : null}

                {field.type === 'url' ? (
                  <input
                    type="url"
                    className="fm-input"
                    disabled={disabled}
                    placeholder={field.placeholder || 'https://example.com'}
                    value={String(val ?? '')}
                    onChange={(e) => onChange(field.id, e.target.value)}
                  />
                ) : null}

                {field.type === 'select' ? (
                  <AppSelect
                    value={String(val ?? '')}
                    disabled={disabled}
                    placeholder={`-- ${field.placeholder || '请选择'} --`}
                    onValueChange={(next) => onChange(field.id, next)}
                    options={[
                      { value: '', label: `-- ${field.placeholder || '请选择'} --` },
                      ...(field.options ?? []).map((opt) => {
                        const limit = field.optionQuotas?.[opt]
                        const used = optionUsage?.[field.id]?.[opt] ?? 0
                        const remaining =
                          typeof limit === 'number' && limit > 0
                            ? Math.max(0, limit - used)
                            : null
                        const isFull = remaining === 0 && val !== opt
                        const label =
                          remaining === null
                            ? opt
                            : remaining === 0
                              ? `${opt} (${t('quotaFull')})`
                              : `${opt} (${t('quotaRemaining', { n: remaining })})`
                        return { value: opt, label, disabled: isFull }
                      }),
                    ]}
                  />
                ) : null}

                {field.type === 'radio' ? (
                  <div className="space-y-2">
                    {(field.options ?? []).map((opt) => {
                      const checked = val === opt
                      const limit = field.optionQuotas?.[opt]
                      const used = optionUsage?.[field.id]?.[opt] ?? 0
                      const remaining =
                        typeof limit === 'number' && limit > 0
                          ? Math.max(0, limit - used)
                          : null
                      const isFull = remaining === 0 && !checked
                      return (
                        <label
                          key={opt}
                          className={`flex items-start justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-sm leading-5 transition-colors ${
                            isFull
                              ? 'bg-fill-subtle text-text-3 opacity-60 cursor-not-allowed'
                              : checked
                                ? 'bg-primary-soft text-primary-text font-medium cursor-pointer'
                                : 'bg-fill text-foreground fm-hover-fill cursor-pointer'
                          }`}
                        >
                          <span className="flex items-start gap-2.5 min-w-0">
                            <span className="inline-flex h-5 shrink-0 items-center">
                              <input
                                type="radio"
                                name={field.id}
                                disabled={disabled || isFull}
                                checked={checked}
                                onChange={() => onChange(field.id, opt)}
                                className="accent-brand h-4 w-4"
                              />
                            </span>
                            <span className="min-w-0 break-words">{opt}</span>
                          </span>
                          {remaining !== null ? (
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                remaining === 0
                                  ? 'bg-danger-soft text-danger-text'
                                  : 'bg-primary-soft text-primary-text'
                              }`}
                            >
                              {remaining === 0
                                ? t('quotaFull')
                                : t('quotaRemaining', { n: remaining })}
                            </span>
                          ) : null}
                        </label>
                      )
                    })}
                    {field.allowOther ? (
                      <div
                        className={`rounded-xl px-3.5 py-2.5 space-y-2 transition-colors ${
                          isOtherOptionValue(val)
                            ? 'bg-primary-soft text-primary-text'
                            : 'bg-fill text-foreground fm-hover-fill'
                        }`}
                      >
                        <label className="flex items-start gap-2.5 text-sm leading-5 cursor-pointer">
                          <span className="inline-flex h-5 shrink-0 items-center">
                            <input
                              type="radio"
                              name={field.id}
                              disabled={disabled}
                              checked={isOtherOptionValue(val)}
                              onChange={() => onChange(field.id, makeOtherOptionValue(''))}
                              className="accent-brand h-4 w-4"
                            />
                          </span>
                          <span className={isOtherOptionValue(val) ? 'font-medium' : ''}>
                            {t('otherOption')}
                          </span>
                        </label>
                        {isOtherOptionValue(val) ? (
                          <input
                            type="text"
                            className="fm-input bg-block"
                            disabled={disabled}
                            placeholder={t('otherPlaceholder')}
                            value={extractOtherOptionText(val)}
                            onChange={(e) =>
                              onChange(field.id, makeOtherOptionValue(e.target.value))
                            }
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {field.type === 'checkbox' ? (
                  <div className="space-y-2">
                    {(() => {
                      const arr = Array.isArray(val) ? val.map(String) : []
                      const otherEntry = arr.find((x) => isOtherOptionValue(x))
                      const hasOther = otherEntry !== undefined
                      return (
                        <>
                          {(field.options ?? []).map((opt) => {
                            const checked = arr.includes(opt)
                            const limit = field.optionQuotas?.[opt]
                            const used = optionUsage?.[field.id]?.[opt] ?? 0
                            const remaining =
                              typeof limit === 'number' && limit > 0
                                ? Math.max(0, limit - used)
                                : null
                            const isFull = remaining === 0 && !checked
                            return (
                              <label
                                key={opt}
                                className={`flex items-start justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-sm leading-5 transition-colors ${
                                  isFull
                                    ? 'bg-fill-subtle text-text-3 opacity-60 cursor-not-allowed'
                                    : checked
                                      ? 'bg-primary-soft text-primary-text font-medium cursor-pointer'
                                      : 'bg-fill text-foreground fm-hover-fill cursor-pointer'
                                }`}
                              >
                                <span className="flex items-start gap-2.5 min-w-0">
                                  <span className="inline-flex h-5 shrink-0 items-center">
                                    <input
                                      type="checkbox"
                                      disabled={disabled || isFull}
                                      checked={checked}
                                      onChange={() => {
                                        const next = checked
                                          ? arr.filter((x) => x !== opt)
                                          : [...arr, opt]
                                        onChange(field.id, next)
                                      }}
                                      className="accent-brand h-4 w-4"
                                    />
                                  </span>
                                  <span className="min-w-0 break-words">{opt}</span>
                                </span>
                                {remaining !== null ? (
                                  <span
                                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                      remaining === 0
                                        ? 'bg-danger-soft text-danger-text'
                                        : 'bg-primary-soft text-primary-text'
                                    }`}
                                  >
                                    {remaining === 0
                                      ? t('quotaFull')
                                      : t('quotaRemaining', { n: remaining })}
                                  </span>
                                ) : null}
                              </label>
                            )
                          })}
                          {field.allowOther ? (
                            <div
                              className={`rounded-xl px-3.5 py-2.5 space-y-2 transition-colors ${
                                hasOther
                                  ? 'bg-primary-soft text-primary-text'
                                  : 'bg-fill text-foreground fm-hover-fill'
                              }`}
                            >
                              <label className="flex items-start gap-2.5 text-sm leading-5 cursor-pointer">
                                <span className="inline-flex h-5 shrink-0 items-center">
                                  <input
                                    type="checkbox"
                                    disabled={disabled}
                                    checked={hasOther}
                                    onChange={() => {
                                      const next = hasOther
                                        ? arr.filter((x) => !isOtherOptionValue(x))
                                        : [...arr, makeOtherOptionValue('')]
                                      onChange(field.id, next)
                                    }}
                                    className="accent-brand h-4 w-4"
                                  />
                                </span>
                                <span className={hasOther ? 'font-medium' : ''}>
                                  {t('otherOption')}
                                </span>
                              </label>
                              {hasOther ? (
                                <input
                                  type="text"
                                  className="fm-input bg-block"
                                  disabled={disabled}
                                  placeholder={t('otherPlaceholder')}
                                  value={extractOtherOptionText(otherEntry)}
                                  onChange={(e) => {
                                    const next = arr.map((x) =>
                                      isOtherOptionValue(x)
                                        ? makeOtherOptionValue(e.target.value)
                                        : x,
                                    )
                                    onChange(field.id, next)
                                  }}
                                />
                              ) : null}
                            </div>
                          ) : null}
                        </>
                      )
                    })()}
                  </div>
                ) : null}

                {field.type === 'rating' ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {Array.from(
                      { length: field.ratingMax === 10 ? 10 : 5 },
                      (_, i) => i + 1,
                    ).map((score) => {
                      const current = Number(val ?? 0)
                      const active = score <= current
                      return (
                        <button
                          key={score}
                          type="button"
                          disabled={disabled}
                          onClick={() => onChange(field.id, score)}
                          className={`flex h-9 w-9 items-center justify-center rounded-xl text-sm font-medium transition-colors ${
                            active
                              ? 'bg-primary-soft text-primary-text'
                              : 'bg-fill text-text-3 fm-hover-fill'
                          }`}
                          aria-label={`${score}`}
                        >
                          {field.ratingMax === 10 ? (
                            <span>{score}</span>
                          ) : (
                            <Star
                              className="h-4.5 w-4.5"
                              fill={active ? 'currentColor' : 'none'}
                            />
                          )}
                        </button>
                      )
                    })}
                    {Number(val ?? 0) > 0 ? (
                      <span className="ml-2 text-xs font-medium text-primary-text">
                        {String(val)} / {field.ratingMax === 10 ? 10 : 5}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {field.type === 'consent' ? (
                  <label
                    className={`flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-sm leading-5 transition-colors cursor-pointer ${
                      val === true
                        ? 'bg-primary-soft text-primary-text font-medium'
                        : 'bg-fill text-foreground fm-hover-fill'
                    }`}
                  >
                    <span className="inline-flex h-5 shrink-0 items-center">
                      <input
                        type="checkbox"
                        disabled={disabled}
                        checked={val === true}
                        onChange={(e) => onChange(field.id, e.target.checked)}
                        className="accent-brand h-4 w-4"
                      />
                    </span>
                    <span className="min-w-0 break-words">
                      {field.consentText || field.title}
                    </span>
                  </label>
                ) : null}

                {field.type === 'signature' ? (
                  <SignaturePad
                    value={typeof val === 'string' ? val : ''}
                    disabled={disabled}
                    onChange={(dataUrl) => onChange(field.id, dataUrl)}
                  />
                ) : null}

                {field.type === 'image' ? (
                  <div className="space-y-2.5">
                    {(() => {
                      const files = Array.isArray(val)
                        ? (val as Array<UploadedFileRef>)
                        : []
                      const max = field.maxFiles ?? 5
                      const busy = uploadingFieldId === field.id
                      return (
                        <>
                          {files.length > 0 ? (
                            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                              {files.map((img) => (
                                <div
                                  key={img.id}
                                  className="relative group aspect-square overflow-hidden rounded-xl bg-fill"
                                >
                                  <img
                                    src={img.url}
                                    alt={img.name}
                                    className="h-full w-full object-cover"
                                  />
                                  {!disabled ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onChange(
                                          field.id,
                                          files.filter((x) => x.id !== img.id),
                                        )
                                      }
                                      className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white"
                                      aria-label="Remove image"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  ) : null}
                                </div>
                              ))}
                            </div>
                          ) : null}
                          {!disabled && files.length < max ? (
                            <label className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-xl md:rounded-lg bg-fill-button px-3.5 text-xs font-medium text-foreground fm-hover-fill cursor-pointer whitespace-nowrap">
                              {busy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <ImagePlus className="h-3.5 w-3.5 text-primary-text" />
                              )}
                              <span>
                                {busy ? t('uploading') : t('uploadImageBtn')} (
                                {files.length}/{max})
                              </span>
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/gif"
                                multiple
                                disabled={busy || !onUploadFile}
                                className="hidden"
                                onChange={(e) => {
                                  void handleFilePick(field, e.target.files)
                                  e.target.value = ''
                                }}
                              />
                            </label>
                          ) : null}
                        </>
                      )
                    })()}
                  </div>
                ) : null}

                {field.type === 'file' ? (
                  <div className="space-y-2.5">
                    {(() => {
                      const files = Array.isArray(val)
                        ? (val as Array<UploadedFileRef>)
                        : []
                      const max = field.maxFiles ?? 3
                      const busy = uploadingFieldId === field.id
                      return (
                        <>
                          {files.length > 0 ? (
                            <div className="space-y-1.5">
                              {files.map((f) => (
                                <div
                                  key={f.id}
                                  className="flex items-center justify-between gap-2 rounded-xl bg-fill px-3 py-2 text-xs"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <FileText className="h-4 w-4 text-primary-text shrink-0" />
                                    <span className="truncate font-medium">
                                      {f.name}
                                    </span>
                                    <span className="text-text-3 shrink-0">
                                      {formatBytes(f.size)}
                                    </span>
                                  </div>
                                  {!disabled ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onChange(
                                          field.id,
                                          files.filter((x) => x.id !== f.id),
                                        )
                                      }
                                      className="flex h-6 w-6 items-center justify-center rounded-lg text-text-3 hover:text-danger-text shrink-0"
                                      aria-label="Remove file"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  ) : null}
                                </div>
                              ))}
                            </div>
                          ) : null}
                          {!disabled && files.length < max ? (
                            <label className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-xl md:rounded-lg bg-fill-button px-3.5 text-xs font-medium text-foreground fm-hover-fill cursor-pointer whitespace-nowrap">
                              {busy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Paperclip className="h-3.5 w-3.5 text-primary-text" />
                              )}
                              <span>
                                {busy ? t('uploading') : t('uploadFileBtn')} (
                                {files.length}/{max})
                              </span>
                              <input
                                type="file"
                                multiple
                                disabled={busy || !onUploadFile}
                                className="hidden"
                                onChange={(e) => {
                                  void handleFilePick(field, e.target.files)
                                  e.target.value = ''
                                }}
                              />
                            </label>
                          ) : null}
                        </>
                      )
                    })()}
                  </div>
                ) : null}

                {err ? (
                  <p className="mt-2 text-xs text-danger-text">{err}</p>
                ) : null}
              </div>
            </div>
          )
        })
      )}
    </div>
  )
}
