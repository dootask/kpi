import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Dices, RefreshCw, X } from 'lucide-react'
import { AppSelect } from '#/components/ui/AppSelect'
import { StrengthBadge } from '#/components/VaultBadges'
import { createItemApi, updateItemApi } from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import { showToast } from '#/lib/dootask'
import { holdDrawerCapsule } from '#/lib/host-layout'
import { useLocale } from '#/lib/i18n'
import {
  evaluateClientPasswordStrength,
  generateClientPassword,
} from '#/lib/password-gen'
import { useAnimatedPresence } from '#/lib/use-animated-presence'
import type { CredentialMeta, CredentialType, VaultItem } from '#/lib/types'

interface Props {
  open: boolean
  vaults: Array<VaultItem>
  editing: CredentialMeta | null
  defaultVaultId?: string
  onClose: () => void
  onSaved: (item: CredentialMeta) => void
}

const CREDENTIAL_TYPES: Array<CredentialType> = [
  'login',
  'api_key',
  'server',
  'ssl_cert',
  'secure_note',
]

export function CredentialFormDrawer({
  open,
  vaults,
  editing,
  defaultVaultId,
  onClose,
  onSaved,
}: Props) {
  const { t } = useLocale()
  const { mounted, state: animState } = useAnimatedPresence(open, 200)
  const retainedEditingRef = useRef<CredentialMeta | null>(editing)
  if (open) {
    retainedEditingRef.current = editing
  }
  const displayEditing = open ? editing : retainedEditingRef.current
  const writableVaults = vaults.filter(
    (v) => v.myRole === 'editor' || v.myRole === 'admin',
  )

  const [vaultId, setVaultId] = useState('')
  const [type, setType] = useState<CredentialType>('login')
  const [title, setTitle] = useState('')
  const [username, setUsername] = useState('')
  const [url, setUrl] = useState('')
  const [host, setHost] = useState('')
  const [port, setPort] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [remindDays, setRemindDays] = useState(14)

  // Sensitive fields (never prefilled from list; left blank on edit = keep existing)
  const [password, setPassword] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [totpSecret, setTotpSecret] = useState('')
  const [privateKey, setPrivateKey] = useState('')
  const [certificate, setCertificate] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [notes, setNotes] = useState('')

  // Password generator state
  const [showGen, setShowGen] = useState(false)
  const [genLength, setGenLength] = useState(20)
  const [genUpper, setGenUpper] = useState(true)
  const [genLower, setGenLower] = useState(true)
  const [genNum, setGenNum] = useState(true)
  const [genSym, setGenSym] = useState(true)
  const [genPreview, setGenPreview] = useState('')

  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    if (editing) {
      setVaultId(editing.vaultId)
      setType(editing.type)
      setTitle(editing.title)
      setUsername(editing.username)
      setUrl(editing.url)
      setHost(editing.host)
      setPort(editing.port)
      setTagsText(editing.tags.join(', '))
      setExpiresAt(editing.expiresAt ?? '')
      setRemindDays(editing.remindDays || 14)
    } else {
      const initialVault =
        writableVaults.find((v) => v.id === defaultVaultId)?.id ??
        writableVaults[0]?.id ??
        ''
      setVaultId(initialVault)
      setType('login')
      setTitle('')
      setUsername('')
      setUrl('')
      setHost('')
      setPort('')
      setTagsText('')
      setExpiresAt('')
      setRemindDays(14)
    }
    setPassword('')
    setApiKey('')
    setTotpSecret('')
    setPrivateKey('')
    setCertificate('')
    setPassphrase('')
    setNotes('')
    setShowGen(false)
  }, [open, editing, defaultVaultId])

  useEffect(() => {
    if (mounted) return
    setTitle('')
    setUsername('')
    setUrl('')
    setHost('')
    setPort('')
    setTagsText('')
    setExpiresAt('')
    setPassword('')
    setApiKey('')
    setTotpSecret('')
    setPrivateKey('')
    setCertificate('')
    setPassphrase('')
    setNotes('')
    setShowGen(false)
  }, [mounted])

  useEffect(() => {
    if (!showGen) return
    setGenPreview(
      generateClientPassword({
        length: genLength,
        uppercase: genUpper,
        lowercase: genLower,
        numbers: genNum,
        symbols: genSym,
      }),
    )
  }, [showGen, genLength, genUpper, genLower, genNum, genSym])

  if (!mounted) return null

  function regenerate() {
    setGenPreview(
      generateClientPassword({
        length: genLength,
        uppercase: genUpper,
        lowercase: genLower,
        numbers: genNum,
        symbols: genSym,
      }),
    )
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!vaultId || !title.trim() || saving) return

    const tags = tagsText
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean)

    setSaving(true)
    try {
      if (editing) {
        const secretsPatch: Record<string, string> = {}
        if (password) secretsPatch.password = password
        if (apiKey) secretsPatch.apiKey = apiKey
        if (totpSecret.trim()) secretsPatch.totpSecret = totpSecret.trim()
        if (privateKey) secretsPatch.privateKey = privateKey
        if (certificate) secretsPatch.certificate = certificate
        if (passphrase) secretsPatch.passphrase = passphrase
        if (notes) secretsPatch.notes = notes

        const res = await updateItemApi(editing.id, {
          vaultId,
          type,
          title: title.trim(),
          username: username.trim(),
          url: url.trim(),
          host: host.trim(),
          port: port.trim(),
          tags,
          expiresAt: expiresAt.trim() || null,
          remindDays: Number(remindDays) || 14,
          ...(Object.keys(secretsPatch).length > 0
            ? { secrets: secretsPatch }
            : {}),
        })
        await showToast('success', t('itemUpdated'))
        onSaved(res.item)
      } else {
        const res = await createItemApi({
          vaultId,
          type,
          title: title.trim(),
          username: username.trim(),
          url: url.trim(),
          host: host.trim(),
          port: port.trim(),
          tags,
          expiresAt: expiresAt.trim() || null,
          remindDays: Number(remindDays) || 14,
          secrets: {
            ...(password ? { password } : {}),
            ...(apiKey ? { apiKey } : {}),
            ...(totpSecret.trim() ? { totpSecret: totpSecret.trim() } : {}),
            ...(privateKey ? { privateKey } : {}),
            ...(certificate ? { certificate } : {}),
            ...(passphrase ? { passphrase } : {}),
            ...(notes ? { notes } : {}),
          },
        })
        await showToast('success', t('itemCreated'))
        onSaved(res.item)
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const pwdStrength = evaluateClientPasswordStrength(password || apiKey)

  const drawerNode = (
    <div
      data-state={animState}
      className="vt-backdrop fixed inset-0 z-50 flex justify-end bg-[var(--mask)]"
    >
      <div className="flex-1" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className="vt-drawer-panel flex h-full w-full max-w-[540px] flex-col bg-[var(--block)] shadow-[var(--drawer-shadow)]"
      >
        <header className="vt-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text)] vt-hover-fill"
            aria-label="Close"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]">
            {displayEditing ? t('edit') : t('newCredential')}
          </h2>
        </header>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="block min-w-0 space-y-1">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldVault')}
                  </span>
                  <AppSelect
                    variant="field"
                    value={vaultId}
                    onValueChange={setVaultId}
                    options={writableVaults.map((v) => ({
                      value: v.id,
                      label: v.name,
                      dotColor: v.color,
                    }))}
                  />
                </div>

                <div className="block min-w-0 space-y-1">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldType')}
                  </span>
                  <AppSelect
                    variant="field"
                    value={type}
                    onValueChange={(v) => setType(v as CredentialType)}
                    options={CREDENTIAL_TYPES.map((ct) => ({
                      value: ct,
                      label: t(`type_${ct}`),
                    }))}
                  />
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-2)]">
                  {t('fieldTitle')} *
                </span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t('fieldTitlePlaceholder')}
                  className="vt-input"
                  required
                />
              </label>

              {(type === 'login' || type === 'server' || type === 'api_key') && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldUsername')}
                  </span>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="vt-input"
                  />
                </label>
              )}

              {(type === 'login' || type === 'api_key' || type === 'ssl_cert') && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldUrl')}
                  </span>
                  <input
                    type="text"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://..."
                    className="vt-input"
                  />
                </label>
              )}

              {(type === 'server' || type === 'ssl_cert') && (
                <div className="grid grid-cols-3 gap-2">
                  <label className="col-span-2 block space-y-1">
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {t('fieldHost')}
                    </span>
                    <input
                      type="text"
                      value={host}
                      onChange={(e) => setHost(e.target.value)}
                      placeholder="10.0.0.1 / db.internal"
                      className="vt-input"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {t('fieldPort')}
                    </span>
                    <input
                      type="text"
                      value={port}
                      onChange={(e) => setPort(e.target.value)}
                      placeholder="22 / 3306"
                      className="vt-input"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* 加密敏感字段 */}
            <div className="space-y-3 border-t border-[var(--separator)] pt-4">
              {displayEditing && (
                <p className="text-[11px] text-[var(--text-3)]">
                  {t('leaveBlankKeep')}
                </p>
              )}

              {(type === 'login' || type === 'server') && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {t('fieldPassword')}
                    </span>
                    <div className="flex items-center gap-2">
                      {password && <StrengthBadge strength={pwdStrength} />}
                      <button
                        type="button"
                        onClick={() => setShowGen((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]"
                      >
                        <Dices className="h-3 w-3" />
                        <span>{t('pwdGenBtn')}</span>
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={displayEditing ? '••••••••' : ''}
                    className="vt-input font-mono"
                    autoComplete="new-password"
                  />

                  {showGen && (
                    <div className="rounded-lg bg-[var(--block-2)] p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--text)]">
                          {t('pwdGenTitle')}
                        </span>
                        <StrengthBadge
                          strength={evaluateClientPasswordStrength(genPreview)}
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 min-w-0 truncate rounded-md bg-[var(--block)] px-2.5 py-1.5 font-mono text-xs text-[var(--text)]">
                          {genPreview}
                        </code>
                        <button
                          type="button"
                          onClick={regenerate}
                          className="inline-flex h-9 w-9 md:h-8 md:w-8 items-center justify-center rounded-md bg-[var(--fill)] text-[var(--text-2)] vt-hover-fill shrink-0"
                          title="Regenerate"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPassword(genPreview)
                            setShowGen(false)
                          }}
                          className="inline-flex h-9 md:h-8 items-center justify-center rounded-md bg-[var(--brand)] px-3 text-xs font-medium text-white vt-hover-primary whitespace-nowrap shrink-0"
                        >
                          {t('pwdGenApply')}
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-2)]">
                        <label className="flex items-center gap-2">
                          <span>
                            {t('pwdGenLength')}: {genLength}
                          </span>
                          <input
                            type="range"
                            min={8}
                            max={48}
                            value={genLength}
                            onChange={(e) => setGenLength(Number(e.target.value))}
                            className="w-24 accent-[var(--brand)]"
                          />
                        </label>
                        <label className="inline-flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={genUpper}
                            onChange={(e) => setGenUpper(e.target.checked)}
                            className="accent-[var(--brand)]"
                          />
                          {t('pwdGenUpper')}
                        </label>
                        <label className="inline-flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={genLower}
                            onChange={(e) => setGenLower(e.target.checked)}
                            className="accent-[var(--brand)]"
                          />
                          {t('pwdGenLower')}
                        </label>
                        <label className="inline-flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={genNum}
                            onChange={(e) => setGenNum(e.target.checked)}
                            className="accent-[var(--brand)]"
                          />
                          {t('pwdGenNum')}
                        </label>
                        <label className="inline-flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={genSym}
                            onChange={(e) => setGenSym(e.target.checked)}
                            className="accent-[var(--brand)]"
                          />
                          {t('pwdGenSym')}
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {(type === 'api_key' || type === 'ssl_cert') && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldApiKey')}
                  </span>
                  <input
                    type="text"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={displayEditing ? '••••••••' : ''}
                    className="vt-input font-mono"
                  />
                </label>
              )}

              {(type === 'login' || type === 'server' || type === 'api_key') && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldTotp')}
                  </span>
                  <input
                    type="text"
                    value={totpSecret}
                    onChange={(e) => setTotpSecret(e.target.value)}
                    placeholder={t('fieldTotpPlaceholder')}
                    className="vt-input font-mono"
                  />
                </label>
              )}

              {(type === 'server' || type === 'ssl_cert') && (
                <>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {t('fieldPrivateKey')}
                    </span>
                    <textarea
                      value={privateKey}
                      onChange={(e) => setPrivateKey(e.target.value)}
                      placeholder="-----BEGIN PRIVATE KEY-----"
                      className="vt-textarea font-mono"
                    />
                  </label>
                  {type === 'ssl_cert' && (
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-[var(--text-2)]">
                        {t('fieldCertificate')}
                      </span>
                      <textarea
                        value={certificate}
                        onChange={(e) => setCertificate(e.target.value)}
                        placeholder="-----BEGIN CERTIFICATE-----"
                        className="vt-textarea font-mono"
                      />
                    </label>
                  )}
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {t('fieldPassphrase')}
                    </span>
                    <input
                      type="text"
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      className="vt-input font-mono"
                    />
                  </label>
                </>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-2)]">
                  {t('fieldNotes')}
                </span>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="vt-textarea"
                />
              </label>
            </div>

            {/* 标签与到期轮换配置 */}
            <div className="space-y-3 border-t border-[var(--separator)] pt-4">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-2)]">
                  {t('fieldTags')}
                </span>
                <input
                  type="text"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="生产环境, 2FA, 核心密钥"
                  className="vt-input"
                />
              </label>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="block min-w-0 space-y-1">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldExpiresAt')}
                  </span>
                  <input
                    type="date"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="vt-input"
                  />
                </label>

                <label className="block min-w-0 space-y-1">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('fieldRemindDays')}
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={remindDays}
                    onChange={(e) => setRemindDays(Number(e.target.value))}
                    className="vt-input"
                  />
                </label>
              </div>
            </div>
          </div>

          <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill)] px-4 text-[13px] pointer-coarse:text-sm font-medium text-[var(--text)] vt-hover-fill whitespace-nowrap shrink-0"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={saving || !vaultId || !title.trim()}
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-[13px] pointer-coarse:text-sm font-medium text-white vt-hover-primary disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {saving
                ? displayEditing
                  ? t('saving')
                  : t('creating')
                : displayEditing
                  ? t('save')
                  : t('create')}
            </button>
          </footer>
        </form>
      </aside>
    </div>
  )

  return typeof document !== 'undefined'
    ? createPortal(drawerNode, document.body)
    : drawerNode
}
