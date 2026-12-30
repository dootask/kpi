import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldAlert,
  Stamp,
  Upload,
  UserPlus,
} from 'lucide-react'
import {
  createSeal,
  decideSealGrant,
  listPublicKeys,
  listSealGrants,
  listSeals,
  rotateSigningKey,
  toggleSigningKey,
} from '@/lib/api'
import { confirmAction, pickUsersSafe, showToast } from '@/lib/dootask'
import { Drawer } from '@/components/Drawer'
import type { Seal, SealGrant, SigningKeyInfo, UserContext } from '@/lib/types'

interface SealsAndKeysDrawerProps {
  open: boolean
  currentUser: UserContext | null
  onClose: () => void
  onChanged: () => void
}

export function SealsAndKeysDrawer({
  open,
  currentUser,
  onClose,
  onChanged,
}: SealsAndKeysDrawerProps) {
  const [tab, setTab] = useState<'keys' | 'seals' | 'grants'>('keys')
  const [keys, setKeys] = useState<SigningKeyInfo[]>([])
  const [seals, setSeals] = useState<Seal[]>([])
  const [grants, setGrants] = useState<SealGrant[]>([])
  const [busy, setBusy] = useState(false)

  // New seal form
  const [sealName, setSealName] = useState('')
  const [custodianId, setCustodianId] = useState(currentUser?.userId ?? 0)
  const [custodianName, setCustodianName] = useState(currentUser?.nickname ?? '')
  const [sealImage, setSealImage] = useState('')

  const refresh = async () => {
    try {
      const [pk, sList, gList] = await Promise.all([
        listPublicKeys(),
        listSeals().catch(() => []),
        listSealGrants().catch(() => []),
      ])
      setKeys(pk.keys)
      setSeals(sList)
      setGrants(gList)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!open) return
    setCustodianId(currentUser?.userId ?? 0)
    setCustodianName(currentUser?.nickname ?? '')
    void refresh()
  }, [open, currentUser?.userId])

  const handleRotate = async () => {
    const ok = await confirmAction({
      title: '轮换组织 Ed25519 签名密钥',
      content: '轮换后新完结的信封将使用新密钥签名，历史已轮换公钥将保留用于旧文件验真。确认继续？',
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      await rotateSigningKey()
      void showToast('success', '已生成并激活新的组织 Ed25519 签名密钥')
      await refresh()
      onChanged()
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setBusy(false)
    }
  }

  const handleToggleKey = async (k: SigningKeyInfo) => {
    const nextEnabled = !k.enabled
    const ok = await confirmAction({
      title: nextEnabled ? '启用签名密钥' : '停用签名密钥',
      content: nextEnabled
        ? `确认启用密钥 ${k.keyId} 用于后续完结合成？`
        : `停用后若无其他活跃密钥，所有签约完结合成将被严格拒绝直至重新启用。确认停用 ${k.keyId}？`,
      okType: nextEnabled ? 'primary' : 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await toggleSigningKey(k.keyId, nextEnabled)
      void showToast('success', nextEnabled ? '密钥已启用' : '密钥已停用')
      await refresh()
      onChanged()
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setBusy(false)
    }
  }

  const handleSealUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const img = new Image()
        img.onload = () => {
          const c = document.createElement('canvas')
          const sz = Math.min(480, Math.max(img.width, img.height) || 300)
          c.width = img.width ? Math.min(480, img.width) : sz
          c.height = img.height ? Math.round((c.width / img.width) * img.height) : sz
          const ctx = c.getContext('2d')
          if (ctx) {
            ctx.drawImage(img, 0, 0, c.width, c.height)
            setSealImage(c.toDataURL('image/png'))
          }
        }
        img.src = reader.result
      }
    }
    reader.readAsDataURL(file)
  }

  const handleCreateSeal = async () => {
    if (!sealName.trim() || !sealImage) {
      void showToast('warning', '请输入印章名称并上传透明 PNG 章图')
      return
    }
    setBusy(true)
    try {
      await createSeal({
        name: sealName.trim(),
        custodianUserId: custodianId || currentUser?.userId || 0,
        custodianName: custodianName || currentUser?.nickname || '',
        imageDataUrl: sealImage,
      })
      setSealName('')
      setSealImage('')
      void showToast('success', '电子印章已登记，仅可经保管人按文件摘要授权使用')
      await refresh()
      onChanged()
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="组织密钥与电子印章治理"
      subtitle="Ed25519 验真公钥公布、印章保管人登记与按摘要授权审批"
      widthClass="md:w-[620px]"
    >
      <div className="space-y-5">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          {[
            { id: 'keys', label: '组织签名密钥' },
            { id: 'seals', label: '电子印章库' },
            { id: 'grants', label: `用印审批 (${grants.filter((g) => g.status === 'pending').length})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                tab === item.id
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={tab === item.id ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'keys' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
              <div className="space-y-0.5">
                <div className="font-semibold text-[var(--text)]">Ed25519 组织分离签名密钥</div>
                <div className="text-[var(--text-3)]">
                  用于对每份完结成品清单生成离线可验真的分离签名；不依赖外部付费 CA。
                </div>
              </div>
              {currentUser?.isAdmin && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRotate}
                  className="es-btn-primary !text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  轮换/新建密钥
                </button>
              )}
            </div>

            {keys.length === 0 ? (
              <div className="flex items-center gap-2 rounded-xl bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger-text)]">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                当前未配置任何组织签名密钥，完结合成将被严格拒绝。
              </div>
            ) : (
              <div className="space-y-3">
                {keys.map((k) => (
                  <div
                    key={k.id}
                    className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <KeyRound className="h-4 w-4 text-[var(--primary-text)]" />
                        <span className="font-mono font-semibold text-[var(--text)]">{k.keyId}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            k.enabled && k.status === 'active'
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : k.status === 'rotated'
                                ? 'bg-[var(--fill)] text-[var(--text-2)]'
                                : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          }`}
                        >
                          {k.enabled && k.status === 'active'
                            ? '当前活跃'
                            : k.status === 'rotated'
                              ? '已轮换（验真有效）'
                              : '已停用'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard.writeText(k.publicKeyPem)
                            void showToast('success', '已复制 PEM 公钥')
                          }}
                          className="es-btn-secondary !h-7 !px-2 !text-xs"
                        >
                          <Copy className="h-3 w-3" />
                          复制公钥
                        </button>
                        {currentUser?.isAdmin && k.status !== 'rotated' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleKey(k)}
                            className={
                              k.enabled
                                ? 'es-btn-danger !h-7 !px-2.5 !text-xs'
                                : 'es-btn-primary !h-7 !px-2.5 !text-xs'
                            }
                          >
                            {k.enabled ? '停用' : '启用'}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="font-mono text-[11px] text-[var(--text-3)] break-all">
                      SHA-256 指纹：{k.fingerprint}
                    </div>
                    <pre className="overflow-x-auto rounded-lg bg-[var(--block)] p-2.5 font-mono text-[10px] text-[var(--text-2)]">
                      {k.publicKeyPem.trim()}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'seals' && (
          <div className="space-y-4">
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
              <div className="text-xs font-semibold text-[var(--text)]">登记新印章（章图隔离存管，禁直接下载）</div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  value={sealName}
                  onChange={(e) => setSealName(e.target.value)}
                  placeholder="印章名称（如：合同专用章）"
                  className="es-input"
                />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await pickUsersSafe({ max: 1, title: '选择印章保管人' })
                      if (res.status === 'picked' && res.users[0]) {
                        setCustodianId(res.users[0].userid)
                        setCustodianName(res.users[0].nickname)
                      }
                    }}
                    className="es-btn-secondary shrink-0 !text-xs"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    保管人
                  </button>
                  <input
                    value={custodianName}
                    onChange={(e) => setCustodianName(e.target.value)}
                    placeholder="保管人姓名"
                    className="es-input"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="es-btn-secondary cursor-pointer !text-xs">
                  <Upload className="h-3.5 w-3.5" />
                  {sealImage ? '已选择 PNG 章图（点击更换）' : '上传透明 PNG 印章图'}
                  <input type="file" accept="image/png" className="hidden" onChange={handleSealUpload} />
                </label>
                <button
                  type="button"
                  disabled={busy || !sealName.trim() || !sealImage}
                  onClick={handleCreateSeal}
                  className="es-btn-primary !text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  登记印章
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {seals.length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--text-3)]">尚未登记企业印章</p>
              ) : (
                seals.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                        <Stamp className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                        {s.name}
                      </div>
                      <div className="mt-0.5 text-[var(--text-3)]">
                        保管人：{s.custodianName} · 图摘要 {s.imageSha256.slice(0, 14)}…
                      </div>
                    </div>
                    <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] text-[var(--primary-text)]">
                      受控隔离
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'grants' && (
          <div className="space-y-2.5">
            {grants.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--text-3)]">暂无用印授权申请</p>
            ) : (
              grants.map((g) => (
                <div
                  key={g.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text)]">
                      {g.sealName} → {g.envelopeTitle || g.envelopeNo}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[var(--text-3)]">
                      原文摘要：{g.sourceSha256.slice(0, 24)}… · 申请人：{g.recipientName || '-'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {g.status === 'pending' &&
                    currentUser &&
                    (currentUser.isAdmin || currentUser.userId === g.custodianUserId) ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            await decideSealGrant(g.id, 'approved', '保管人核验文件摘要批准用印')
                            void showToast('success', '已批准按摘要用印')
                            await refresh()
                            onChanged()
                          }}
                          className="es-btn-primary !h-7 !px-2.5 !text-xs"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          批准
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            await decideSealGrant(g.id, 'rejected', '保管人驳回')
                            void showToast('info', '已驳回')
                            await refresh()
                            onChanged()
                          }}
                          className="es-btn-danger !h-7 !px-2.5 !text-xs"
                        >
                          驳回
                        </button>
                      </>
                    ) : (
                      <span className="rounded-full bg-[var(--fill)] px-2.5 py-0.5 text-[11px] text-[var(--text-2)]">
                        {g.status}
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </Drawer>
  )
}
