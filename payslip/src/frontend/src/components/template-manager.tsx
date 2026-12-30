import { useEffect, useState } from 'react'
import { useFieldArray, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { alertError, confirm, toastSuccess } from '#/lib/dootask'
import { t as tt, useT } from '#/lib/i18n'
import { centsToYuan, yuanToCents } from '#/lib/format'
import type { SalaryTemplate } from '#/lib/types'
import { SideDrawer } from '#/components/responsive-modal'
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
import { Input } from '#/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { EmptyState, Loading } from '#/components/ui/misc'

// 模板表单校验：金额（元）可空 → null 表示套用时由录入人手填。
// 消息在渲染时取词（组件内构造），此处工厂供组件调用。
function buildFormSchema() {
  const itemSchema = z.object({
    label: z.string().trim().min(1, tt('template.errLabelRequired')),
    amount: z
      .string()
      .trim()
      .refine(
        (v) => v === '' || /^\d+(\.\d{1,2})?$/.test(v),
        tt('template.errAmountFormat'),
      ),
    type: z.enum(['earning', 'deduction']),
  })
  return z.object({
    name: z.string().trim().min(1, tt('template.errNameRequired')),
    items: z.array(itemSchema).min(1, tt('template.errItemsMin')),
  })
}

type FormValues = z.input<ReturnType<typeof buildFormSchema>>

const emptyValues = (): FormValues => ({
  name: '',
  items: [
    { label: tt('template.defaultBaseSalary'), amount: '', type: 'earning' },
    { label: tt('template.defaultIncomeTax'), amount: '', type: 'deduction' },
  ],
})

/** 工资项模板管理弹层：列表 ↔ 编辑两态切换（避免弹层嵌套）。 */
export function TemplateManagerModal({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useT()
  const [list, setList] = useState<Array<SalaryTemplate> | null>(null)
  // null = 列表态；undefined = 新建；SalaryTemplate = 编辑该模板。
  const [editing, setEditing] = useState<SalaryTemplate | null | undefined>(
    null,
  )

  const [savingEditor, setSavingEditor] = useState(false)

  async function load() {
    try {
      setList(await api<Array<SalaryTemplate>>('/salary-templates'))
    } catch (e) {
      setList([])
      await alertError({
        title: t('template.loadFailed'),
        content: e instanceof ApiError ? e.message : t('template.retryLater'),
      })
    }
  }

  useEffect(() => {
    if (!open) return
    setEditing(null)
    void load()
     
  }, [open])

  async function handleDelete(tpl: SalaryTemplate) {
    const yes = await confirm({
      title: t('template.deleteTitle'),
      content: t('template.deleteConfirm', { name: tpl.name }),
      confirmText: t('common.delete'),
      destructive: true,
    })
    if (!yes) return
    try {
      await api(`/salary-templates/${tpl.id}`, { method: 'DELETE' })
      await toastSuccess(t('template.deleted'))
      void load()
    } catch (e) {
      await alertError({
        title: t('template.deleteFailed'),
        content: e instanceof ApiError ? e.message : t('template.retryLater'),
      })
    }
  }

  const inEditor = editing !== null

  return (
    <SideDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        inEditor
          ? editing
            ? t('template.editTitle')
            : t('template.createTitle')
          : t('template.modalTitle')
      }
      description={
        inEditor ? t('template.editorDesc') : t('template.modalDesc')
      }
      className="sm:max-w-[580px]"
      footer={
        inEditor ? (
          <div className="flex w-full items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditing(null)}
              disabled={savingEditor}
            >
              <ArrowLeft className="size-4" /> {tt('common.back')}
            </Button>
            <Button
              type="submit"
              form="ps-template-editor-form"
              disabled={savingEditor}
            >
              {savingEditor ? tt('common.saving') : tt('common.save')}
            </Button>
          </div>
        ) : (
          <Button size="sm" onClick={() => setEditing(undefined)}>
            <Plus className="size-4" /> {t('template.add')}
          </Button>
        )
      }
    >
      {inEditor ? (
        <TemplateEditor
          template={editing}
          onSubmittingChange={setSavingEditor}
          onSaved={() => {
            setEditing(null)
            void load()
          }}
        />
      ) : list === null ? (
        <Loading />
      ) : list.length === 0 ? (
        <EmptyState
          title={t('template.empty')}
          hint={t('template.emptyHint')}
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('template.colName')}</TableHead>
              <TableHead>{t('template.colItems')}</TableHead>
              <TableHead className="text-right">
                {t('template.colActions')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((tpl) => (
              <TableRow key={tpl.id}>
                <TableCell className="font-medium">{tpl.name}</TableCell>
                <TableCell className="text-text-2 tabular-nums">
                  {t('template.itemCount', { n: tpl.items.length })}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={tt('common.edit')}
                      onClick={() => setEditing(tpl)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={tt('common.delete')}
                      onClick={() => handleDelete(tpl)}
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </SideDrawer>
  )
}

function TemplateEditor({
  template,
  onSubmittingChange,
  onSaved,
}: {
  template?: SalaryTemplate
  onSubmittingChange: (submitting: boolean) => void
  onSaved: () => void
}) {
  const { t } = useT()
  const form = useForm<FormValues>({
    resolver: zodResolver(buildFormSchema()),
    defaultValues: template
      ? {
          name: template.name,
          items: template.items.map((it) => ({
            label: it.label,
            amount:
              it.defaultAmount != null ? String(centsToYuan(it.defaultAmount)) : '',
            type: it.type,
          })),
        }
      : emptyValues(),
    mode: 'onSubmit',
  })
  const { control, handleSubmit, formState } = form
  const { fields, append, remove } = useFieldArray({ control, name: 'items' })

  useEffect(() => {
    onSubmittingChange(formState.isSubmitting)
    return () => onSubmittingChange(false)
  }, [formState.isSubmitting, onSubmittingChange])

  const onSubmit = handleSubmit(async (values) => {
    const payload = {
      name: values.name.trim(),
      items: values.items.map((it) => ({
        label: it.label.trim(),
        type: it.type,
        defaultAmount: it.amount.trim() === '' ? null : yuanToCents(it.amount),
      })),
    }
    try {
      if (template) {
        await api(`/salary-templates/${template.id}`, {
          method: 'PUT',
          json: payload,
        })
      } else {
        await api('/salary-templates', { method: 'POST', json: payload })
      }
      await toastSuccess(t('template.saved'))
      onSaved()
    } catch (e) {
      await alertError({
        title: t('template.saveFailed'),
        content: e instanceof ApiError ? e.message : t('template.retryLater'),
      })
    }
  })

  return (
    <Form {...form}>
      <form id="ps-template-editor-form" onSubmit={onSubmit} className="space-y-4">
        <FormField
          control={control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('template.nameLabel')}</FormLabel>
              <FormControl>
                <Input placeholder={t('template.namePlaceholder')} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="space-y-2">
          <p className="text-sm leading-none font-medium select-none">
            {t('template.itemsLabel')}{' '}
            <span className="text-muted-foreground font-normal">
              {t('template.itemsAmountHint')}
            </span>
          </p>
          {fields.map((f, i) => (
            <div key={f.id} className="flex items-start gap-2">
              <FormField
                control={control}
                name={`items.${i}.label`}
                render={({ field }) => (
                  <FormItem className="flex-1">
                    <FormControl>
                      <Input
                        placeholder={t('template.itemLabelPlaceholder')}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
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
                        className="text-right tabular-nums"
                        placeholder={t('template.amountPlaceholder')}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={control}
                name={`items.${i}.type`}
                render={({ field }) => (
                  <FormItem className="w-24 shrink-0">
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="earning">
                          {t('template.typeEarning')}
                        </SelectItem>
                        <SelectItem value="deduction">
                          {t('template.typeDeduction')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="mt-0.5"
                disabled={fields.length <= 1}
                onClick={() => remove(i)}
                aria-label={t('template.removeItemAria')}
              >
                <Trash2 className="size-4 text-muted-foreground" />
              </Button>
            </div>
          ))}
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
            <Plus className="size-4" /> {t('template.addItem')}
          </Button>
        </div>
      </form>
    </Form>
  )
}
