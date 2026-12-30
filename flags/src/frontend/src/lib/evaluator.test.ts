import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  detectCycle,
  evaluateFlag,
  FlagsSnapshotClient,
  type EnvironmentSnapshot,
  type SubjectContext,
} from './evaluator.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const goldenPath = path.resolve(__dirname, '../../../shared/golden_cases.json')

interface GoldenFile {
  version: string
  now: string
  snapshot: EnvironmentSnapshot
  cases: Array<{
    name: string
    flagKey: string
    subject: SubjectContext
    expected: {
      variantKey: string
      value: unknown
      reason: string
      matchedRuleId?: string
      failedPrereq?: string
      bucket?: number
      variantBucket?: number
    }
  }>
}

const golden: GoldenFile = JSON.parse(fs.readFileSync(goldenPath, 'utf-8'))

test('TS Evaluator matches 100% of shared golden_cases.json', async (t) => {
  for (const tc of golden.cases) {
    await t.test(tc.name, () => {
      const res = evaluateFlag(golden.snapshot, tc.flagKey, tc.subject, golden.now)
      assert.equal(res.variantKey, tc.expected.variantKey)
      assert.deepEqual(res.value, tc.expected.value)
      assert.equal(res.reason, tc.expected.reason)
      if (tc.expected.matchedRuleId) {
        assert.equal(res.matchedRuleId, tc.expected.matchedRuleId)
      }
      if (tc.expected.failedPrereq) {
        assert.equal(res.failedPrereq, tc.expected.failedPrereq)
      }
      if (tc.expected.bucket !== undefined) {
        assert.equal(res.bucket, tc.expected.bucket)
      }
      if (tc.expected.variantBucket !== undefined) {
        assert.equal(res.variantBucket, tc.expected.variantBucket)
      }
    })
  }
})

test('TS Evaluator preserves 100% of 5% matched subjects when expanding to 20%', () => {
  const makeSnap = (pct: number): EnvironmentSnapshot => ({
    envKey: 'prod',
    version: 1,
    generatedAt: golden.now,
    segments: {},
    flags: {
      checkout_new_ui: {
        key: 'checkout_new_ui',
        type: 'boolean',
        enabled: true,
        killSwitch: false,
        defaultVariant: 'false',
        offVariant: 'false',
        variants: [
          { key: 'true', value: true },
          { key: 'false', value: false },
        ],
        rules: [
          {
            id: 'r1',
            name: 'Rollout',
            enabled: true,
            percentage: pct,
            serveVariant: 'true',
          },
        ],
        revision: 1,
        status: 'active',
      },
    },
  })

  const snap5 = makeSnap(5)
  const snap20 = makeSnap(20)
  let count5 = 0
  let count20 = 0
  for (let i = 0; i < 2000; i++) {
    const subj: SubjectContext = {
      subjectKey: `order-user-${String(i).padStart(4, '0')}`,
    }
    const r5 = evaluateFlag(snap5, 'checkout_new_ui', subj, golden.now)
    const r20 = evaluateFlag(snap20, 'checkout_new_ui', subj, golden.now)
    if (r5.variantKey === 'true') {
      count5++
      assert.equal(r20.variantKey, 'true', `${subj.subjectKey} dropped at 20%!`)
    }
    if (r20.variantKey === 'true') count20++
  }
  assert.ok(count5 > 0 && count20 > count5)
})

test('TS detectCycle catches 2-node and 3-node cycles', () => {
  assert.ok(detectCycle({ a: ['b'], b: ['a'] }) !== null)
  assert.ok(detectCycle({ a: ['b'], b: ['c'], c: ['a'] }) !== null)
  assert.equal(detectCycle({ a: ['b'], b: ['c'], c: [] }), null)
})

test('TS FlagsSnapshotClient falls back to default after 5-minute offline hard expiry', () => {
  let now = Date.parse('2026-12-29T10:00:00Z')
  const client = new FlagsSnapshotClient({
    hardExpiryMs: 5 * 60 * 1000,
    nowFn: () => now,
  })

  client.applySnapshot(
    {
      envKey: 'prod',
      version: 1,
      generatedAt: '2026-12-29T10:00:00Z',
      segments: {},
      flags: {
        checkout_new_ui: {
          key: 'checkout_new_ui',
          type: 'boolean',
          enabled: true,
          killSwitch: false,
          defaultVariant: 'false',
          offVariant: 'false',
          variants: [
            { key: 'true', value: true },
            { key: 'false', value: false },
          ],
          rules: [{ id: 'r1', name: 'All on', enabled: true, serveVariant: 'true' }],
          revision: 1,
          status: 'active',
        },
      },
    },
    '"v1-abc"',
  )

  // Within window -> rule_match (true)
  now += 4 * 60 * 1000
  const okRes = client.evaluate('checkout_new_ui', { subjectKey: 'u1' }, false)
  assert.equal(okRes.value, true)
  assert.equal(okRes.reason, 'rule_match')

  // Past 5 min offline -> offline_hard_expired (default false)
  now += 2 * 60 * 1000
  const expRes = client.evaluate('checkout_new_ui', { subjectKey: 'u1' }, false)
  assert.equal(expRes.value, false)
  assert.equal(expRes.reason, 'offline_hard_expired')
})
