import { useEffect, useMemo, useState } from 'react'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  CalendarClock,
  Info,
  LayoutTemplate,
  Plus,
  Trash2,
  UserRound,
} from 'lucide-react'
import { api, ApiError, getNeedConfirm } from '#/lib/api'
import {
  alertError,
  confirm,
  pickUser,
  resolveUserProfiles,
  toastInfo,
  toastSuccess,
} from '#/lib/dootask'
import {
  centsToYuan,
  currentPeriod,
  describeLocalSchedule,
  formatMoney,
  localInputToISO,
  localTimeZoneLabel,
  utcToLocalInput,
  yuanToCents,
} from '#/lib/format'
import type { Payslip, SalaryTemplate } from '#/lib/types'
import { useT } from '#/lib/i18n'
import { SideDrawer, useFrozenValue } from '#/components/responsive-modal'
import { UserAvatar } from '#/components/ui/user-avatar'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '#/components/ui/form'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { Button } from '#/components/ui/button'
import { fieldBaseClass, fieldHeightClass } from '#/components/ui/controls'
import { Input } from '#/components/ui/input'
import { DateTimePicker, MonthPicker } from '#/components/ui/date-picker'
import { cn } from '#/lib/utils'

// 录入工资条表单的校验模型。金额在表单里以「元」字符串录入，提交前统一转「分」整数。
// 校验消息按当前语言取词，故 schema 在组件函数体内（useT 之后）构造；此处 buildFormSchema 仅供运行时与类型派生。
type TFn = (key: string, vars?: Record<string, string | number>) => string

function buildFormSchema(t: TFn) {
  const itemSchema = z.object({
    label: z.string().trim().min(1, t('form.zod.itemLabel')),
    amount: z
      .string()
      .trim()
      .min(1, t('form.zod.amountRequired'))
      .refine((v) => /^\d+(\.\d{1,2})?$/.test(v), t('form.zod.amountFormat')),
    type: z.enum(['earning', 'deduction']),
  })
  return z.object({
    employeeId: z
      .number({ message: t('form.zod.employee') })
      .int()
      .positive(t('form.zod.employee')),
    employeeName: z.string().optional(),
    period: z.string().regex(/^\d{4}-\d{2}$/, t('form.zod.period')),
    remark: z.string().optional(),
    scheduledAt: z.string().optional(), // 定时发放时间（datetime-local 本地值），仅「定时发放」时校验
    items: z.array(itemSchema).min(1, t('form.zod.itemsMin')),
  })
}

type FormValues = z.input<ReturnType<typeof buildFormSchema>>
// 提交意图：保存草稿 / 定时发放 / 正式发放（含「修改后重发」）。
type SubmitStatus = 'draft' | 'scheduled' | 'issued'

// 新建表单初始值：默认两行明细名按当前语言取词，故构造为函数（渲染时调用）。
function emptyValues(t: TFn): FormValues {
  return {
    employeeId: 0,
    employeeName: '',
    period: currentPeriod(),
    remark: '',
    scheduledAt: '',
    items: [
      { label: t('form.preset.baseSalary'), amount: '', type: 'earning' },
      { label: t('form.preset.incomeTax'), amount: '', type: 'deduction' },
    ],
  }
}

// 分 → 「元」输入框字符串。
function centsToInput(cents: number): string {
  return String(centsToYuan(cents))
}

// 编辑模式：把已存工资条回填为表单值（金额分→元）。
function payslipToValues(p: Payslip): FormValues {
  return {
    employeeId: p.userId,
    employeeName: p.employeeName || `用户#${p.userId}`,
    period: p.period,
    remark: p.remark ?? '',
    scheduledAt: utcToLocalInput(p.scheduledAt),
    items: p.items.map((it) => ({
      label: it.label,
      amount: centsToInput(it.amount),
      type: it.type,
    })),
  }
}

/**
 * 发放工资条弹层：桌面 Dialog / 移动 Drawer + react-hook-form + zod。
 * 支持：套用模板一键填充明细、编辑已存记录、保存草稿 / 正式发放（重发）。
 * 作为后续「新增/编辑」类表单的统一范式样板。
 */
export function PayslipFormModal({
  open,
  onOpenChange,
  onSaved,
  payslip,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => void
  payslip?: Payslip | null
}) {
  const { t } = useT()
  // 关闭退场期间冻结「编辑/新建」态，避免标题和按钮文案在 200ms 退场过渡中跳变。
  const editing = useFrozenValue(!!payslip, open)
  const formSchema = useMemo(() => buildFormSchema(t), [t])
  const EMPTY_VALUES = useMemo(() => emptyValues(t), [t])
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: EMPTY_VALUES,
    mode: 'onSubmit',
  })
  const { control, handleSubmit, reset, watch, setValue, setError, formState } =
    form
  const { fields, append, remove, replace } = useFieldArray({
    control,
    name: 'items',
  })

  const [templates, setTemplates] = useState<Array<SalaryTemplate>>([])
  const [submitting, setSubmitting] = useState<SubmitStatus | null>(null)
  const [employeeAvatar, setEmployeeAvatar] = useState<string | undefined>(
    undefined,
  )

  // 打开时：按编辑/新增初始化表单，并拉取模板供套用；编辑时同步解析员工头像。
  useEffect(() => {
    if (!open) return
    reset(payslip ? payslipToValues(payslip) : EMPTY_VALUES)
    setEmployeeAvatar(undefined)
    let cancelled = false
    if (payslip?.userId) {
      resolveUserProfiles([payslip.userId])
        .then((profiles) => {
          if (cancelled) return
          const p = profiles[payslip.userId]
          if (p?.avatar) setEmployeeAvatar(p.avatar)
          if (p?.nickname && !payslip.employeeName) {
            setValue('employeeName', p.nickname)
          }
        })
        .catch(() => undefined)
    }
    api<Array<SalaryTemplate>>('/salary-templates')
      .then((list) => {
        if (!cancelled) setTemplates(list)
      })
      .catch(() => {
        /* 模板拉取失败不阻塞发放 */
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, payslip])

  // 用 useWatch 订阅明细数组：watch('items') 在 useFieldArray 场景下对嵌套字段（金额/类型）
  // 改动不会可靠触发重渲染，导致底部合计预览不联动；useWatch 会随每次输入实时更新。
  const items = useWatch({ control, name: 'items' })
  const employeeId = watch('employeeId')
  const employeeName = watch('employeeName')

  // 实时合计（分），仅展示用；提交时后端会按同样口径重算。
  const totals = useMemo(() => {
    let gross = 0
    let deduction = 0
    for (const it of items ?? []) {
      const cents = /^\d+(\.\d{1,2})?$/.test((it.amount ?? '').trim())
        ? yuanToCents(it.amount)
        : 0
      if (it.type === 'earning') gross += cents
      else deduction += cents
    }
    return { gross, deduction, net: gross - deduction }
  }, [items])

  function applyTemplate(id: string) {
    const tpl = templates.find((t) => String(t.id) === id)
    if (!tpl) return
    replace(
      tpl.items.map((it) => ({
        label: it.label,
        amount: it.defaultAmount != null ? centsToInput(it.defaultAmount) : '',
        type: it.type,
      })),
    )
  }

  async function choose() {
    const currentId = watch('employeeId')
    const res = await pickUser(currentId ? [currentId] : [])
    if (res.status === 'picked') {
      const id = res.ids[0]
      setValue('employeeId', id, { shouldValidate: true })
      // 先占位，再解析真实昵称与头像回填（selectUsers 只返回 userid）。
      setValue('employeeName', `用户#${id}`)
      setEmployeeAvatar(undefined)
      const profiles = await resolveUserProfiles([id])
      const p = profiles[id]
      setValue('employeeName', p?.nickname ?? `用户#${id}`)
      setEmployeeAvatar(p?.avatar)
    } else if (res.status === 'standalone') {
      await toastInfo(t('form.standalone.prompt'))
    }
  }

  function close() {
    // 关闭时不立即 reset，避免退场过渡期间表单瞬间清空与高度塌缩；下次 open=true 时由 useEffect 重新初始化。
    onOpenChange(false)
  }

  const submitWith = (status: SubmitStatus) =>
    handleSubmit(async (values) => {
      // 定时发放：校验并把本地时间转 ISO（UTC）提交。
      let scheduledIso: string | null = null
      if (status === 'scheduled') {
        scheduledIso = localInputToISO(values.scheduledAt ?? '')
        if (!scheduledIso || new Date(scheduledIso).getTime() <= Date.now()) {
          setError('scheduledAt', {
            message: t('form.schedule.tooEarly'),
          })
          return
        }
      }
      const cleanItems = values.items.map((it) => ({
        label: it.label.trim(),
        amount: yuanToCents(it.amount),
        type: it.type,
      }))
      let gross = 0
      let deduction = 0
      for (const it of cleanItems) {
        if (it.type === 'earning') gross += it.amount
        else deduction += it.amount
      }
      const postOnce = (confirmFlag: boolean) =>
        api('/payslips', {
          method: 'POST',
          json: {
            userId: values.employeeId,
            period: values.period,
            gross,
            deduction,
            items: cleanItems,
            remark: values.remark ?? '',
            status,
            scheduledAt: scheduledIso,
            confirm: confirmFlag,
          },
        })
      setSubmitting(status)
      try {
        try {
          await postOnce(false)
        } catch (e) {
          // 成本超阈值 → 服务端要求二次确认；管理员确认后带 confirm=true 重试（知情超发，服务端写审计）。
          const nc = getNeedConfirm(e)
          if (!nc) throw e
          const yes = await confirm({ title: t('form.cost.title'), content: nc.error })
          if (!yes) return
          await postOnce(true)
        }
        await toastSuccess(
          status === 'draft'
            ? t('form.toast.draftSaved')
            : status === 'scheduled'
              ? t('form.toast.scheduled')
              : t('form.toast.issued'),
        )
        close()
        onSaved()
      } catch (e) {
        await alertError({
          title: t('form.error.saveTitle'),
          content: e instanceof ApiError ? e.message : t('form.error.retry'),
        })
      } finally {
        setSubmitting(null)
      }
    })

  const busy = submitting !== null
  const hasSchedule = Boolean((watch('scheduledAt') ?? '').trim())

  const footer = (
    <div className="flex w-full flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl bg-[var(--fill)] px-3.5 py-2 text-xs tabular-nums sm:text-sm">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-text-2">
            {t('form.totals.gross')}{' '}
            <b className="font-semibold text-foreground">
              {formatMoney(totals.gross)}
            </b>
          </span>
          <span className="text-text-2">
            {t('form.totals.deduction')}{' '}
            <b className="font-semibold text-foreground">
              {formatMoney(totals.deduction)}
            </b>
          </span>
        </div>
        <span className="font-semibold text-primary-text">
          {t('form.totals.net')} {formatMoney(totals.net)}
        </span>
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={close}
          disabled={busy}
        >
          {t('common.cancel')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={submitWith('draft')}
          disabled={busy}
        >
          {submitting === 'draft'
            ? t('form.action.savingDraft')
            : t('form.action.saveDraft')}
        </Button>
        {/* 填了定时时间 → 只显示「定时发放」；未填 → 只显示「发放」。 */}
        {hasSchedule ? (
          <Button
            type="button"
            onClick={submitWith('scheduled')}
            disabled={busy}
          >
            <CalendarClock className="size-4" />
            {submitting === 'scheduled'
              ? t('form.action.scheduling')
              : t('form.action.schedule')}
          </Button>
        ) : (
          <Button
            type="button"
            onClick={submitWith('issued')}
            disabled={busy}
          >
            {submitting === 'issued'
              ? t('form.action.issuing')
              : editing
                ? t('form.action.reissue')
                : t('form.action.issue')}
          </Button>
        )}
      </div>
    </div>
  )

  return (
    <SideDrawer
      open={open}
      onOpenChange={(v) => (v ? onOpenChange(true) : close())}
      title={editing ? t('form.title.edit') : t('form.title.create')}
      description={editing ? t('form.desc.edit') : t('form.desc.create')}
      className="sm:max-w-[580px]"
      footer={footer}
    >
      <Form {...form}>
        <form className="space-y-4" onSubmit={(e) => e.preventDefault()}>
          {/* B1：明确本插件不代算个税/社保，金额需自行算好后录入。 */}
          <p className="flex items-start gap-2 rounded-xl bg-[var(--fill)] px-3.5 py-2.5 text-xs leading-relaxed text-text-2">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {t('form.disclaimer.prefix')}
              <b className="font-medium text-foreground">
                {t('form.disclaimer.bold')}
              </b>
              {t('form.disclaimer.suffix')}
            </span>
          </p>
          <div className="grid items-start grid-cols-2 gap-4 max-sm:grid-cols-1">
            <FormField
              control={control}
              name="employeeId"
              render={() => (
                <FormItem>
                  <FormLabel>{t('common.employee')}</FormLabel>
                  <FormControl>
                    <button
                      type="button"
                      className={cn(
                        fieldBaseClass,
                        fieldHeightClass,
                        'flex w-full items-center justify-start text-left',
                        employeeId > 0
                          ? 'gap-1.5 pl-[10px] pr-3'
                          : 'gap-2 px-3 text-text-4',
                      )}
                      onClick={choose}
                    >
                      {employeeId > 0 ? (
                        <UserAvatar
                          userId={employeeId}
                          name={employeeName || `用户#${employeeId}`}
                          avatar={employeeAvatar}
                          size="picker"
                        />
                      ) : (
                        <UserRound className="size-4 shrink-0 text-text-3" />
                      )}
                      <span className="min-w-0 truncate">
                        {employeeName || t('form.field.choose')}
                      </span>
                    </button>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={control}
              name="period"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('form.field.period')}</FormLabel>
                  <FormControl>
                    <MonthPicker
                      value={field.value}
                      onChange={field.onChange}
                      className="w-full"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <FormLabelStatic>{t('form.items.title')}</FormLabelStatic>
              {templates.length > 0 && (
                <Select onValueChange={applyTemplate}>
                  <SelectTrigger
                    size="sm"
                    className="w-auto gap-1 text-muted-foreground"
                  >
                    <LayoutTemplate className="size-4" />
                    <SelectValue placeholder={t('form.items.applyTemplate')} />
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map((t) => (
                      <SelectItem key={t.id} value={String(t.id)}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            {fields.map((f, i) => {
              // 该行错误统一收到整行下方一行展示，避免插在单列输入框下把四列挤得上下错位。
              const rowErr = formState.errors.items?.[i]
              const rowErrMsg =
                rowErr?.label?.message || rowErr?.amount?.message || ''
              return (
                <div key={f.id} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <FormField
                      control={control}
                      name={`items.${i}.label`}
                      render={({ field }) => (
                        <FormItem className="flex-1">
                          <FormControl>
                            <Input
                              placeholder={t('form.items.labelPlaceholder')}
                              {...field}
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={control}
                      name={`items.${i}.amount`}
                      render={({ field }) => (
                        <FormItem className="w-24 shrink-0">
                          <FormControl>
                            <Input
                              inputMode="decimal"
                              placeholder={t('form.items.amountPlaceholder')}
                              className="text-right tabular-nums"
                              {...field}
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={control}
                      name={`items.${i}.type`}
                      render={({ field }) => (
                        <FormItem className="w-24 shrink-0">
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                          >
                            <FormControl>
                              <SelectTrigger className="w-full">
                                <SelectValue />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="earning">{t('form.items.earning')}</SelectItem>
                              <SelectItem value="deduction">{t('form.items.deduction')}</SelectItem>
                            </SelectContent>
                          </Select>
                        </FormItem>
                      )}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={fields.length <= 1}
                      onClick={() => remove(i)}
                      aria-label={t('form.items.delete')}
                    >
                      <Trash2 className="size-4 text-muted-foreground" />
                    </Button>
                  </div>
                  {rowErrMsg && (
                    <p className="text-sm text-destructive">{rowErrMsg}</p>
                  )}
                </div>
              )
            })}
            {typeof formState.errors.items?.message === 'string' && (
              <p className="text-sm text-destructive">
                {formState.errors.items.message}
              </p>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => append({ label: '', amount: '', type: 'earning' })}
            >
              <Plus className="size-4" /> {t('form.items.add')}
            </Button>
          </div>

          <FormField
            control={control}
            name="remark"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('form.field.remark')}</FormLabel>
                <FormControl>
                  <Input {...field} />
                </FormControl>
              </FormItem>
            )}
          />

          <FormField
            control={control}
            name="scheduledAt"
            render={({ field }) => {
              const echo = describeLocalSchedule(field.value ?? '')
              return (
                <FormItem>
                  <FormLabel className="flex items-center gap-1.5">
                    <CalendarClock className="size-4 text-muted-foreground" />
                    {t('form.schedule.label')}
                    {(field.value ?? '').trim() && (
                      <button
                        type="button"
                        className="ml-auto text-xs font-normal text-muted-foreground underline hover:text-foreground"
                        onClick={() => field.onChange('')}
                      >
                        {t('common.cancel')}
                      </button>
                    )}
                  </FormLabel>
                  <FormControl>
                    <DateTimePicker
                      value={field.value}
                      onChange={field.onChange}
                    />
                  </FormControl>
                  <p className="text-xs text-muted-foreground">
                    {t('form.schedule.tz', { tz: localTimeZoneLabel() })}
                  </p>
                  {echo && (
                    <p className="text-xs text-muted-foreground">
                      {t('form.schedule.echoPrefix')}
                      <b className="text-foreground">{echo}</b>
                      {t('form.schedule.echoSuffix')}
                    </p>
                  )}
                  <FormMessage />
                </FormItem>
              )
            }}
          />
        </form>
      </Form>
    </SideDrawer>
  )
}

// 明细区整体标题：不绑定单个字段，故用普通 Label 风格。
function FormLabelStatic({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-sm leading-none font-medium select-none">{children}</p>
  )
}
