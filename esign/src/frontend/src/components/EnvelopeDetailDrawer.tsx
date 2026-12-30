import { useState } from 'react'
import {
  Archive,
  Bell,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  KeyRound,
  Link2,
  PenTool,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Stamp,
  XCircle,
} from 'lucide-react'
import {
  decideSealGrant,
  downloadFile,
  reinviteEnvelope,
  remindEnvelope,
  sendDraftEnvelope,
  voidEnvelope,
} from '@/lib/api'
import {
  confirmAction,
  createFollowupTaskSafe,
  openUserCardSafe,
  showToast,
} from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { Drawer } from '@/components/Drawer'
import { ShareEmbedModal } from '@/components/ShareEmbedModal'
import type { Envelope, Recipient, UserContext } from '@/lib/types'

interface EnvelopeDetailDrawerProps {
  open: boolean
  envelope: Envelope | null
  currentUser: UserContext | null
  freshTokens?: Record<string, string>
  onClose: () => void
  onOpenSign: (env: Envelope, rec: Recipient) => void
  onUpdated: (env: Envelope) => void
}

export function EnvelopeDetailDrawer({
  open,
  envelope,
  currentUser,
  freshTokens = {},
  onClose,
  onOpenSign,
  onUpdated,
}: EnvelopeDetailDrawerProps) {
  const { t } = useI18n()
  const display = useFrozenSnapshot(envelope, open)
  const [busy, setBusy] = useState(false)
  const [shareState, setShareState] = useState<{
    open: boolean
    title: string
    url: string
    embedUrl: string
  }>({ open: false, title: '', url: '', embedUrl: '' })

  const originBase =
    typeof window !== 'undefined'
      ? `${window.location.origin}${import.meta.env.BASE_URL}`
      : '/apps/esign/'

  const myRecipient = display?.recipients?.find(
    (r) => currentUser && r.userId === currentUser.userId && r.roleType === 'signer',
  )
  const canISign =
    Boolean(myRecipient) &&
    myRecipient?.status === 'pending' &&
    (display?.status === 'sent' || display?.status === 'in_progress')
  const isSenderOrAdmin =
    Boolean(currentUser) &&
    (currentUser?.isAdmin || display?.senderUserId === currentUser?.userId)

  const handleSendDraft = async () => {
    if (!display) return
    setBusy(true)
    try {
      const updated = await sendDraftEnvelope(display.id)
      void showToast('success', '已发送给首轮签署人')
      onUpdated(updated)
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setBusy(false)
    }
  }

  const handleRemind = async () => {
    if (!display) return
    setBusy(true)
    try {
      const updated = await remindEnvelope(display.id)
      void showToast('success', '已向当前待签成员记录催签')
      onUpdated(updated)
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setBusy(false)
    }
  }

  const handleVoid = async () => {
    if (!display) return
    const ok = await confirmAction({
      title: '撤回签约信封',
      content: `${display.title}（${display.envelopeNo}）\n${t('voidReasonPrompt')}`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      const updated = await voidEnvelope(display.id, '发起人主动撤回')
      void showToast('success', '已撤回，全部外签链接已即时失效')
      onUpdated(updated)
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setBusy(false)
    }
  }

  const handleReinvite = async () => {
    if (!display) return
    setBusy(true)
    try {
      const updated = await reinviteEnvelope(display.id)
      void showToast('success', '已延长截止日期并刷新外签邀请链接')
      onUpdated(updated)
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setBusy(false)
    }
  }

  const handleCreateTask = async () => {
    if (!display) return
    const res = await createFollowupTaskSafe({
      name: `[电子签约跟进] ${display.envelopeNo} · ${display.title}`,
      lines: [
        `信封编号：${display.envelopeNo}`,
        `当前状态：${display.status}`,
        display.declineReason ? `拒签原因：${display.declineReason}` : '',
        `验证编号：${display.verifyCode}`,
        `来源页面：${originBase}`,
      ].filter(Boolean),
      owner: display.senderUserId > 0 ? [display.senderUserId] : undefined,
    })
    if (res) {
      void showToast('success', `已创建跟进任务 #${res.taskId}`)
    } else {
      void showToast('info', '请在工作台宿主环境内打开以预填创建任务')
    }
  }

  const handleDecideSeal = async (grantId: string, decision: 'approved' | 'rejected') => {
    if (!display) return
    const ok = await confirmAction({
      title: decision === 'approved' ? '批准按摘要用印' : '驳回用印申请',
      content: `目标文档：${display.title}\n原文 SHA-256：${display.sourceSha256.slice(0, 24)}…`,
      okType: decision === 'approved' ? 'primary' : 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await decideSealGrant(grantId, decision, decision === 'approved' ? '保管人核对摘要后授权' : '保管人驳回')
      void showToast('success', decision === 'approved' ? '已批准用印授权' : '已驳回用印申请')
      onUpdated(display)
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        title={display?.title ?? ''}
        subtitle={
          display
            ? `${display.envelopeNo} · 验证编号 ${display.verifyCode}`
            : undefined
        }
        widthClass="md:w-[640px]"
        footer={
          display && (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {display.status === 'completed' && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        downloadFile(
                          `/envelopes/${display.id}/pdf?kind=final&download=1`,
                          `${display.envelopeNo}-signed.pdf`,
                        )
                      }
                      className="es-btn-primary"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {t('downloadSigned')}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadFile(
                          `/envelopes/${display.id}/evidence.zip`,
                          `${display.envelopeNo}-evidence.zip`,
                        )
                      }
                      className="es-btn-secondary"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      {t('downloadZip')}
                    </button>
                  </>
                )}
                {display.certSha256 && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadFile(
                        `/envelopes/${display.id}/pdf?kind=cert&download=1`,
                        `${display.envelopeNo}-audit-certificate.pdf`,
                      )
                    }
                    className="es-btn-secondary"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    {t('downloadCert')}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                {canISign && myRecipient && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose()
                      onOpenSign(display, myRecipient)
                    }}
                    className="es-btn-primary"
                  >
                    <PenTool className="h-3.5 w-3.5" />
                    {t('signNow')}
                  </button>
                )}
                {display.status === 'draft' && isSenderOrAdmin && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSendDraft}
                    className="es-btn-primary"
                  >
                    <Send className="h-3.5 w-3.5" />
                    立即发送
                  </button>
                )}
                <button type="button" onClick={onClose} className="es-btn-secondary">
                  {t('close')}
                </button>
              </div>
            </div>
          )
        }
      >
        {display && (
          <div className="space-y-6">
            {/* Three-tier Honest Cryptographic Trust Banner (Completed) */}
            {display.status === 'completed' && display.trustSummary && (
              <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                  <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
                  防篡改与信任状态（三层诚实标注）
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium ${
                      display.trustSummary.digestMatch
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {display.trustSummary.digestMatch ? t('trustDigestOk') : t('trustDigestBad')}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium ${
                      display.trustSummary.orgSignatureValid
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                    }`}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {display.trustSummary.orgSignatureValid
                      ? t('trustOrgSigOk')
                      : t('trustOrgSigBad')}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2.5 py-1 font-medium text-[var(--warning-text)]">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    {t('trustCaUnknown')}
                  </span>
                </div>
                <div className="space-y-1 pt-1 font-mono text-[11px] text-[var(--text-3)] break-all">
                  <div>原文 SHA-256：{display.sourceSha256}</div>
                  {display.finalSha256 && <div>成品 SHA-256：{display.finalSha256}</div>}
                  {display.signingKeyId && <div>组织密钥标识：{display.signingKeyId} (Ed25519)</div>}
                </div>
              </div>
            )}

            {/* Decline / Void Reason Banner */}
            {(display.declineReason || display.voidReason) && (
              <div className="rounded-xl bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger-text)]">
                <div className="font-semibold">
                  {display.status === 'declined' ? '已拒签终止' : '已撤回作废'}
                </div>
                <div className="mt-1">{display.declineReason || display.voidReason}</div>
              </div>
            )}

            {/* Quick Sender Actions */}
            {isSenderOrAdmin && (
              <div className="flex flex-wrap items-center gap-2">
                {(display.status === 'sent' || display.status === 'in_progress') && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleRemind}
                      className="es-btn-secondary !text-xs"
                    >
                      <Bell className="h-3.5 w-3.5" />
                      {t('remind')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleReinvite}
                      className="es-btn-secondary !text-xs"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {t('reinvite')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleVoid}
                      className="es-btn-danger !text-xs"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {t('void')}
                    </button>
                  </>
                )}
                {display.status === 'expired' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleReinvite}
                    className="es-btn-primary !text-xs"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    延期并重发邀请
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCreateTask}
                  className="es-btn-secondary !text-xs"
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  {t('createTask')}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setShareState({
                      open: true,
                      title: '公开验真入口',
                      url: `${originBase}?verify=${encodeURIComponent(display.verifyCode)}`,
                      embedUrl: `${originBase}?verify=${encodeURIComponent(display.verifyCode)}`,
                    })
                  }
                  className="es-btn-secondary !text-xs"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  分享验真页
                </button>
              </div>
            )}

            {/* Recipients & Progress */}
            <div>
              <h3 className="mb-2.5 text-xs font-semibold text-[var(--text-2)]">
                签署人与流转顺序
              </h3>
              <div className="divide-y divide-[var(--separator)]">
                {(display.recipients ?? []).map((r) => {
                  const tok = r.inviteToken || freshTokens[r.id]
                  const extUrl = tok ? `${originBase}?sign=${encodeURIComponent(tok)}` : ''
                  return (
                    <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-2)]">
                            {r.roleType === 'cc' ? '抄送' : `步 ${r.stepOrder}`}
                          </span>
                          <button
                            type="button"
                            onClick={() => r.userId > 0 && openUserCardSafe(r.userId)}
                            className="truncate text-sm font-medium text-[var(--text)] hover:underline"
                          >
                            {r.name}
                          </button>
                          <span className="text-xs text-[var(--text-3)]">{r.roleLabel}</span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--text-3)]">
                          <span>
                            {r.authLevel === 'internal_host'
                              ? t('authInternal')
                              : r.authLevel === 'external_otp'
                                ? t('authOtp')
                                : t('authPasscode')}
                          </span>
                          {r.email && <span>{r.email}</span>}
                          {r.signedAt && <span>已签于 {r.signedAt.slice(0, 16).replace('T', ' ')}</span>}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {extUrl && (display.status === 'sent' || display.status === 'in_progress') && (
                          <button
                            type="button"
                            onClick={() =>
                              setShareState({
                                open: true,
                                title: `外签邀请：${r.name}`,
                                url: extUrl,
                                embedUrl: extUrl,
                              })
                            }
                            className="es-btn-secondary !h-7 !px-2.5 !text-xs"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                            {t('shareLink')}
                          </button>
                        )}
                        <StatusPill status={r.status} />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Seal Custodian Grants */}
            {(display.sealGrants?.length ?? 0) > 0 && (
              <div>
                <h3 className="mb-2.5 text-xs font-semibold text-[var(--text-2)]">
                  印章保管人按摘要授权记录
                </h3>
                <div className="space-y-2">
                  {display.sealGrants!.map((g) => (
                    <div
                      key={g.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                          <Stamp className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                          <span>{g.sealName}</span>
                          <span className="text-[var(--text-3)]">保管人：{g.custodianName}</span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[var(--text-3)]">
                          绑定原文摘要：{g.sourceSha256.slice(0, 20)}…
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
                              onClick={() => handleDecideSeal(g.id, 'approved')}
                              className="es-btn-primary !h-7 !px-2.5 !text-xs"
                            >
                              {t('approveSeal')}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDecideSeal(g.id, 'rejected')}
                              className="es-btn-danger !h-7 !px-2.5 !text-xs"
                            >
                              {t('rejectSeal')}
                            </button>
                          </>
                        ) : (
                          <StatusPill status={g.status} />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Hash-Chained Audit Timeline */}
            {(display.auditEvents?.length ?? 0) > 0 && (
              <div>
                <h3 className="mb-2.5 text-xs font-semibold text-[var(--text-2)]">
                  SHA-256 防篡改审计时间线
                </h3>
                <div className="space-y-2 border-l-2 border-[var(--separator)] pl-3.5">
                  {display.auditEvents!.map((ev) => (
                    <div key={ev.id} className="text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[var(--text)]">
                          #{ev.seq} {ev.action} · {ev.actorName}
                        </span>
                        <span className="tabular-nums text-[11px] text-[var(--text-3)]">
                          {ev.createdAt.slice(0, 19).replace('T', ' ')}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-[var(--text-3)]">
                        hash: {ev.entryHash.slice(0, 24)}…
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Drawer>

      <ShareEmbedModal
        open={shareState.open}
        title={shareState.title}
        url={shareState.url}
        embedUrl={shareState.embedUrl}
        onClose={() => setShareState((p) => ({ ...p, open: false }))}
      />
    </>
  )
}

export function StatusPill({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    draft: { label: '草稿', cls: 'bg-[var(--fill)] text-[var(--text-2)]' },
    waiting: { label: '待轮次', cls: 'bg-[var(--fill)] text-[var(--text-3)]' },
    pending: { label: '待签署', cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]' },
    sent: { label: '待签署', cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]' },
    in_progress: { label: '签署中', cls: 'bg-[var(--info-soft)] text-[var(--info-text)]' },
    synthesizing: { label: '合成中', cls: 'bg-[var(--info-soft)] text-[var(--info-text)]' },
    signed: { label: '已签署', cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    completed: { label: '已完成', cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    approved: { label: '已授权', cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    declined: { label: '已拒签', cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]' },
    rejected: { label: '已驳回', cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]' },
    voided: { label: '已撤回', cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]' },
    expired: { label: '已过期', cls: 'bg-[var(--fill)] text-[var(--text-3)]' },
  }
  const info = map[status] ?? { label: status, cls: 'bg-[var(--fill)] text-[var(--text-2)]' }
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${info.cls}`}>
      {info.label}
    </span>
  )
}
