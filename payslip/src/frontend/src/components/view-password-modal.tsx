import { useEffect, useState } from 'react'
import { Info } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { alertError, confirm, toastSuccess } from '#/lib/dootask'
import { useT } from '#/lib/i18n'
import { ResponsiveModal } from '#/components/responsive-modal'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { Loading } from '#/components/ui/misc'
import { Alert, AlertDescription } from '#/components/ui/alert'

/**
 * 查看密码设置弹层（管理员）：设置/重置/清除「全局查看密码」。
 * 员工首次查看金额前需输入该密码校验通过。密码以哈希存储，这里只显示「是否已启用」。
 */
export function ViewPasswordModal({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useT()
  const [configured, setConfigured] = useState<boolean | null>(null)
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setPw('')
    setPw2('')
    setConfigured(null)
    api<{ configured: boolean }>('/view-password')
      .then((r) => setConfigured(r.configured))
      .catch(() => setConfigured(false))
  }, [open])

  async function save() {
    const a = pw.trim()
    if (a.length < 4) {
      await alertError({ title: t('viewpw.modal.tooShort') })
      return
    }
    if (a !== pw2.trim()) {
      await alertError({ title: t('viewpw.modal.mismatch') })
      return
    }
    if (configured) {
      const yes = await confirm({
        title: t('viewpw.modal.resetTitle'),
        content: t('viewpw.modal.resetContent'),
        confirmText: t('viewpw.modal.resetBtn'),
        destructive: true,
      })
      if (!yes) return
    }
    setSaving(true)
    try {
      const r = await api<{ configured: boolean }>('/view-password', {
        method: 'PUT',
        json: { password: a },
      })
      setConfigured(r.configured)
      await toastSuccess(configured ? t('viewpw.modal.resetDone') : t('viewpw.modal.enableDone'))
      onOpenChange(false)
    } catch (e) {
      await alertError({
        title: t('viewpw.modal.saveFailTitle'),
        content: e instanceof ApiError ? e.message : t('viewpw.retryLater'),
      })
    } finally {
      setSaving(false)
    }
  }

  async function disable() {
    const yes = await confirm({
      title: t('viewpw.modal.disableTitle'),
      content: t('viewpw.modal.disableContent'),
      confirmText: t('viewpw.modal.disableBtn'),
      destructive: true,
    })
    if (!yes) return
    setSaving(true)
    try {
      await api('/view-password', { method: 'PUT', json: { password: '' } })
      setConfigured(false)
      await toastSuccess(t('viewpw.modal.disableDone'))
      onOpenChange(false)
    } catch (e) {
      await alertError({
        title: t('viewpw.modal.opFailTitle'),
        content: e instanceof ApiError ? e.message : t('viewpw.retryLater'),
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title={t('viewpw.modal.title')}
      description={t('viewpw.modal.desc')}
    >
      {configured === null ? (
        <Loading />
      ) : (
        <div className="space-y-4">
          <Alert>
            <Info />
            <AlertDescription>
              {t('viewpw.modal.statusLabel')}
              {configured ? (
                <span className="font-medium text-foreground">{t('viewpw.modal.enabled')}</span>
              ) : (
                <span className="font-medium text-foreground">{t('viewpw.modal.disabled')}</span>
              )}
            </AlertDescription>
          </Alert>
          <div className="space-y-2">
            <Label htmlFor="vp-pw">
              {configured ? t('viewpw.modal.newPassword') : t('viewpw.modal.password')}
            </Label>
            <Input
              id="vp-pw"
              type="password"
              autoComplete="new-password"
              placeholder={t('viewpw.modal.minPlaceholder')}
              value={pw}
              onChange={(e) => setPw(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="vp-pw2">{t('viewpw.modal.confirmPassword')}</Label>
            <Input
              id="vp-pw2"
              type="password"
              autoComplete="new-password"
              placeholder={t('viewpw.modal.confirmPlaceholder')}
              value={pw2}
              onChange={(e) => setPw2(e.target.value)}
            />
          </div>
          <div className="flex justify-between gap-2 pt-1">
            {configured ? (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                onClick={disable}
                disabled={saving}
              >
                {t('viewpw.modal.disableBtn')}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={saving}
              >
                {t('common.cancel')}
              </Button>
              <Button type="button" onClick={save} disabled={saving}>
                {saving
                  ? t('common.saving')
                  : configured
                    ? t('viewpw.modal.resetBtn')
                    : t('viewpw.modal.enableBtn')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </ResponsiveModal>
  )
}
