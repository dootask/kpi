import { useState } from 'react'
import { Building2, FlaskConical, Plus, ShieldCheck, Sliders, Trash2 } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { RightDrawer } from '@/components/RightDrawer'
import { StatusBadge } from '@/components/StatusBadge'
import { api, formatMoney, parseMoneyToCents } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Account, AuditLog, MappingTemplate, Rule } from '@/lib/types'

interface AccountsRulesTabProps {
  accounts: Account[]
  rules: Rule[]
  templates: MappingTemplate[]
  auditLogs: AuditLog[]
  canManage: boolean
  canReconcile: boolean
  canImport: boolean
  onRefresh: () => Promise<void>
}

export function AccountsRulesTab({
  accounts,
  rules,
  templates,
  auditLogs,
  canManage,
  canReconcile,
  canImport,
  onRefresh,
}: AccountsRulesTabProps) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)

  // Add Account Drawer
  const [accOpen, setAccOpen] = useState(false)
  const [entityName, setEntityName] = useState('')
  const [accName, setAccName] = useState('')
  const [bankName, setBankName] = useState('')
  const [accNo, setAccNo] = useState('')
  const [accType, setAccType] = useState('bank')
  const [currency, setCurrency] = useState('CNY')
  const [openingBal, setOpeningBal] = useState('0.00')

  // Add Rule Drawer
  const [ruleOpen, setRuleOpen] = useState(false)
  const [ruleName, setRuleName] = useState('')
  const [ruleType, setRuleType] = useState<'alias' | 'fee_extract' | 'ignore_noise' | 'internal_transfer' | 'date_window'>('alias')
  const [ruleField, setRuleField] = useState<'counterparty' | 'memo' | 'bank_tx_no' | 'account'>('counterparty')
  const [rulePattern, setRulePattern] = useState('')
  const [ruleTarget, setRuleTarget] = useState('')
  const [ruleWindow, setRuleWindow] = useState('14')

  // Rule Dry-Run Drawer
  const [testOpen, setTestOpen] = useState(false)
  const [testCP, setTestCP] = useState('宏达商贸(支付宝)')
  const [testMemo, setTestMemo] = useState('订单ORD-202612-1001渠道实收(已扣手续费3.00)')
  const [testTxNo, setTestTxNo] = useState('ALI202612100001')
  const [testResult, setTestResult] = useState<{
    normalized_counterparty: string
    normalized_memo: string
    extracted_ref: string
    matched_rules: Array<{ rule_id: string; rule_name: string; rule_type: string; target_value: string }>
  } | null>(null)

  // Manual Open Item Drawer
  const [itemOpen, setItemOpen] = useState(false)
  const [itemDocNo, setItemDocNo] = useState('')
  const [itemOrderNo, setItemOrderNo] = useState('')
  const [itemType, setItemType] = useState('receivable')
  const [itemCP, setItemCP] = useState('')
  const [itemDate, setItemDate] = useState(new Date().toISOString().slice(0, 10))
  const [itemCurrency, setItemCurrency] = useState('CNY')
  const [itemAmount, setItemAmount] = useState('')
  const [itemMemo, setItemMemo] = useState('')

  const handleCreateAccount = async () => {
    if (!entityName.trim() || !accName.trim()) {
      void showToast('warning', 'Entity name and account name are required')
      return
    }
    setBusy(true)
    try {
      await api.createAccount({
        entity_name: entityName.trim(),
        name: accName.trim(),
        bank_name: bankName.trim(),
        account_no: accNo.trim(),
        account_type: accType,
        currency,
        opening_balance_cents: parseMoneyToCents(openingBal, currency) ?? 0,
      })
      setAccOpen(false)
      setEntityName('')
      setAccName('')
      setBankName('')
      setAccNo('')
      void showToast('success', 'Account added')
      await onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  const handleCreateRule = async () => {
    if (!ruleName.trim() || !rulePattern.trim()) {
      void showToast('warning', 'Rule name and pattern are required')
      return
    }
    setBusy(true)
    try {
      await api.createRule({
        name: ruleName.trim(),
        rule_type: ruleType,
        match_field: ruleField,
        pattern: rulePattern.trim(),
        target_value: ruleTarget.trim(),
        date_window_days: Math.max(1, Number(ruleWindow) || 14),
      })
      setRuleOpen(false)
      setRuleName('')
      setRulePattern('')
      setRuleTarget('')
      void showToast('success', 'Rule added')
      await onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  const handleToggleRule = async (r: Rule) => {
    try {
      await api.updateRule(r.id, { enabled: !r.enabled })
      await onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Update failed')
    }
  }

  const handleDeleteRule = async (r: Rule) => {
    const ok = await confirmAction({
      title: 'Delete Rule',
      message: `Delete matching rule "${r.name}"?`,
      danger: true,
    })
    if (!ok) return
    try {
      await api.deleteRule(r.id)
      void showToast('success', 'Rule deleted')
      await onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Delete failed')
    }
  }

  const handleDryRun = async () => {
    setBusy(true)
    try {
      const res = await api.testRules({
        counterparty: testCP,
        memo: testMemo,
        bank_tx_no: testTxNo,
      })
      setTestResult(res)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Test failed')
    } finally {
      setBusy(false)
    }
  }

  const handleCreateOpenItem = async () => {
    const cents = parseMoneyToCents(itemAmount, itemCurrency)
    if (!itemDocNo.trim() || !cents || cents <= 0) {
      void showToast('warning', 'Doc No and positive amount are required')
      return
    }
    setBusy(true)
    try {
      await api.createOpenItem({
        entity_name: accounts[0]?.entity_name || '',
        item_type: itemType,
        doc_no: itemDocNo.trim(),
        order_no: itemOrderNo.trim(),
        counterparty: itemCP.trim(),
        tx_date: itemDate,
        due_date: itemDate,
        direction: itemType === 'receivable' ? 'in' : 'out',
        amount_cents: cents,
        currency: itemCurrency,
        memo: itemMemo.trim(),
      })
      setItemOpen(false)
      setItemDocNo('')
      setItemOrderNo('')
      setItemCP('')
      setItemAmount('')
      setItemMemo('')
      void showToast('success', 'Open item created')
      await onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Accounts Section */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
            <Building2 className="h-3.5 w-3.5" />
            <span>{t.accountsTab.accountsTitle} ({accounts.length})</span>
          </div>
          <div className="flex items-center gap-2">
            {canImport ? (
              <button
                type="button"
                onClick={() => setItemOpen(true)}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] rc-pill-hover"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t.accountsTab.addOpenItem}</span>
              </button>
            ) : null}
            {canManage ? (
              <button
                type="button"
                onClick={() => setAccOpen(true)}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t.accountsTab.addAccount}</span>
              </button>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {accounts.map((acc) => (
            <div key={acc.id} className="rc-card-hover rounded-2xl bg-[var(--block)] p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-[var(--text)]">
                    {acc.name}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                    {acc.entity_name} · {acc.bank_name}
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--primary-text)]">
                  {acc.currency}
                </span>
              </div>
              <div className="mt-3 flex items-end justify-between text-xs">
                <span className="font-mono text-[var(--text-3)] tabular-nums">
                  {acc.account_no_masked}
                </span>
                <div className="text-right">
                  <div className="text-[11px] text-[var(--text-3)]">Opening</div>
                  <div className="font-semibold tabular-nums text-[var(--text)]">
                    {formatMoney(acc.opening_balance_cents, acc.currency)}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Rules Section */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
            <Sliders className="h-3.5 w-3.5" />
            <span>{t.accountsTab.rulesTitle} ({rules.length})</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTestOpen(true)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] rc-pill-hover"
            >
              <FlaskConical className="h-3.5 w-3.5" />
              <span>{t.accountsTab.dryRunRule}</span>
            </button>
            {canReconcile ? (
              <button
                type="button"
                onClick={() => setRuleOpen(true)}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t.accountsTab.addRule}</span>
              </button>
            ) : null}
          </div>
        </div>

        <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-2xl bg-[var(--block)]">
          {rules.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[var(--text)]">{r.name}</span>
                  <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-2)]">
                    {r.rule_type}
                  </span>
                  <span className="text-[var(--text-3)] tabular-nums">P{r.priority}</span>
                </div>
                <div className="mt-0.5 truncate text-[var(--text-3)]">
                  {r.match_field}: &ldquo;{r.pattern}&rdquo; → &ldquo;{r.target_value || `${r.date_window_days}d`}&rdquo;
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {canReconcile ? (
                  <button
                    type="button"
                    onClick={() => handleToggleRule(r)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                      r.enabled
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--fill)] text-[var(--text-3)]'
                    }`}
                  >
                    {r.enabled ? 'ON' : 'OFF'}
                  </button>
                ) : null}
                {canManage ? (
                  <button
                    type="button"
                    onClick={() => handleDeleteRule(r)}
                    aria-label="Delete rule"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Templates & Audit Trail */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-2.5">
          <div className="px-1 text-xs font-semibold text-[var(--text-2)]">
            {t.accountsTab.templatesTitle} ({templates.length})
          </div>
          <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-2xl bg-[var(--block)]">
            {templates.map((tpl) => (
              <div key={tpl.id} className="flex items-center justify-between gap-2 px-4 py-3 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--text)]">{tpl.name}</div>
                  <div className="mt-0.5 text-[var(--text-3)]">
                    {tpl.source_type} · {tpl.amount_mode} · skip {tpl.skip_rows} rows
                  </div>
                </div>
                <StatusBadge status={tpl.is_system ? 'reconciled' : 'open'} />
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 px-1 text-xs font-semibold text-[var(--text-2)]">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{t.accountsTab.auditTitle} ({auditLogs.length})</span>
          </div>
          <div className="max-h-72 divide-y divide-[var(--separator)] overflow-y-auto rounded-2xl bg-[var(--block)]">
            {auditLogs.map((log) => (
              <div key={log.id} className="px-4 py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--text)]">{log.action}</span>
                  <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                    {log.created_at.slice(0, 19).replace('T', ' ')}
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[var(--text-3)]">
                  {log.user_name} · {log.entity_type}/{log.entity_id} {log.reason ? `· ${log.reason}` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Add Account Drawer */}
      <RightDrawer
        open={accOpen}
        onClose={() => setAccOpen(false)}
        title={t.accountsTab.addAccount}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAccOpen(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-sm font-medium text-[var(--text)]"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleCreateAccount}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-sm font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              {t.common.save}
            </button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.accountsTab.entityName} *
            </label>
            <input value={entityName} onChange={(e) => setEntityName(e.target.value)} className="rc-input" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.accountsTab.accountName} *
            </label>
            <input value={accName} onChange={(e) => setAccName(e.target.value)} className="rc-input" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.accountsTab.bankName}
            </label>
            <input value={bankName} onChange={(e) => setBankName(e.target.value)} className="rc-input" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.accountsTab.accountNo}
            </label>
            <input value={accNo} onChange={(e) => setAccNo(e.target.value)} className="rc-input tabular-nums" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Type</label>
              <AppSelect
                value={accType}
                onValueChange={setAccType}
                options={[
                  { value: 'bank', label: 'Bank' },
                  { value: 'payment', label: 'Payment Platform' },
                  { value: 'cash', label: 'Cash' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t.common.currency}
              </label>
              <AppSelect
                value={currency}
                onValueChange={setCurrency}
                options={[
                  { value: 'CNY', label: 'CNY' },
                  { value: 'USD', label: 'USD' },
                  { value: 'HKD', label: 'HKD' },
                  { value: 'EUR', label: 'EUR' },
                  { value: 'JPY', label: 'JPY' },
                ]}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              Opening Balance
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={openingBal}
              onChange={(e) => setOpeningBal(e.target.value)}
              className="rc-input tabular-nums"
            />
          </div>
        </div>
      </RightDrawer>

      {/* Add Rule Drawer */}
      <RightDrawer
        open={ruleOpen}
        onClose={() => setRuleOpen(false)}
        title={t.accountsTab.addRule}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRuleOpen(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-sm font-medium text-[var(--text)]"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleCreateRule}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-sm font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              {t.common.save}
            </button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Name *</label>
            <input value={ruleName} onChange={(e) => setRuleName(e.target.value)} className="rc-input" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Rule Type</label>
              <AppSelect
                value={ruleType}
                onValueChange={(v) => setRuleType(v as typeof ruleType)}
                options={[
                  { value: 'alias', label: 'Counterparty Alias' },
                  { value: 'fee_extract', label: 'Fee Extraction' },
                  { value: 'ignore_noise', label: 'Strip Noise' },
                  { value: 'internal_transfer', label: 'Internal Transfer' },
                  { value: 'date_window', label: 'Date Window' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Field</label>
              <AppSelect
                value={ruleField}
                onValueChange={(v) => setRuleField(v as typeof ruleField)}
                options={[
                  { value: 'counterparty', label: 'Counterparty' },
                  { value: 'memo', label: 'Memo' },
                  { value: 'bank_tx_no', label: 'Bank Tx No' },
                ]}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Pattern *</label>
            <input value={rulePattern} onChange={(e) => setRulePattern(e.target.value)} className="rc-input" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Target Value</label>
            <input value={ruleTarget} onChange={(e) => setRuleTarget(e.target.value)} className="rc-input" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Date Window (days)</label>
            <input type="number" min={1} max={90} value={ruleWindow} onChange={(e) => setRuleWindow(e.target.value)} className="rc-input tabular-nums" />
          </div>
        </div>
      </RightDrawer>

      {/* Rule Dry-Run Drawer */}
      <RightDrawer
        open={testOpen}
        onClose={() => setTestOpen(false)}
        title={t.accountsTab.dryRunRule}
        footer={
          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy}
              onClick={handleDryRun}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-sm font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              <FlaskConical className="h-3.5 w-3.5" />
              <span>Run Test</span>
            </button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.common.counterparty}
            </label>
            <input value={testCP} onChange={(e) => setTestCP(e.target.value)} className="rc-input" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.common.memo}
            </label>
            <textarea rows={2} value={testMemo} onChange={(e) => setTestMemo(e.target.value)} className="rc-textarea" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Bank Tx No</label>
            <input value={testTxNo} onChange={(e) => setTestTxNo(e.target.value)} className="rc-input" />
          </div>

          {testResult ? (
            <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
              <div>
                <span className="text-[var(--text-3)]">Normalized Counterparty: </span>
                <strong className="text-[var(--text)]">{testResult.normalized_counterparty}</strong>
              </div>
              <div>
                <span className="text-[var(--text-3)]">Extracted Ref: </span>
                <strong className="text-[var(--primary-text)]">{testResult.extracted_ref || '—'}</strong>
              </div>
              <div>
                <span className="text-[var(--text-3)]">Matched Rules ({testResult.matched_rules?.length || 0}):</span>
                <ul className="mt-1 space-y-1">
                  {(testResult.matched_rules || []).map((m) => (
                    <li key={m.rule_id} className="text-[var(--text-2)]">
                      • {m.rule_name} ({m.rule_type})
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
        </div>
      </RightDrawer>

      {/* Manual Open Item Drawer */}
      <RightDrawer
        open={itemOpen}
        onClose={() => setItemOpen(false)}
        title={t.accountsTab.addOpenItem}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setItemOpen(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-sm font-medium text-[var(--text)]"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleCreateOpenItem}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-sm font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              {t.common.save}
            </button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Doc No *</label>
              <input value={itemDocNo} onChange={(e) => setItemDocNo(e.target.value)} placeholder="INV-202612-099" className="rc-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Order No</label>
              <input value={itemOrderNo} onChange={(e) => setItemOrderNo(e.target.value)} placeholder="ORD-202612-..." className="rc-input" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Type</label>
              <AppSelect
                value={itemType}
                onValueChange={setItemType}
                options={[
                  { value: 'receivable', label: 'Receivable (In)' },
                  { value: 'payable', label: 'Payable (Out)' },
                  { value: 'refund', label: 'Refund (Out)' },
                  { value: 'expense', label: 'Expense (Out)' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{t.common.currency}</label>
              <AppSelect
                value={itemCurrency}
                onValueChange={setItemCurrency}
                options={[
                  { value: 'CNY', label: 'CNY' },
                  { value: 'USD', label: 'USD' },
                  { value: 'HKD', label: 'HKD' },
                  { value: 'EUR', label: 'EUR' },
                ]}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{t.common.counterparty}</label>
            <input value={itemCP} onChange={(e) => setItemCP(e.target.value)} className="rc-input" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{t.common.date}</label>
              <input type="date" value={itemDate} onChange={(e) => setItemDate(e.target.value)} className="rc-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{t.common.amount} *</label>
              <input type="text" inputMode="decimal" value={itemAmount} onChange={(e) => setItemAmount(e.target.value)} placeholder="1000.00" className="rc-input tabular-nums" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{t.common.memo}</label>
            <input value={itemMemo} onChange={(e) => setItemMemo(e.target.value)} className="rc-input" />
          </div>
        </div>
      </RightDrawer>
    </div>
  )
}
