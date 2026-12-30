import test from 'node:test'
import assert from 'node:assert/strict'
import {
  InMemorySecretVault,
  resolveEnvironmentVariables,
  interpolateString,
  executeBrowserDirect,
  diffJsonStructure,
} from './secret-vault.ts'
import type { EnvSchema } from './types.ts'

const envDev: EnvSchema = {
  id: 'env_dev',
  envKey: 'dev',
  name: 'Dev',
  baseUrl: 'https://api-dev.orders.example.internal',
  isProduction: false,
  serverForwardEnabled: false,
  forwardTimeoutMs: 15000,
  variables: [
    { key: 'tenant_id', publicValue: 'ord-dev', isSecret: false },
    { key: 'api_token', publicValue: '', isSecret: true },
  ],
  description: '',
  version: 1,
  updatedBy: 0,
  updatedByName: 'System',
  createdAt: '',
  updatedAt: '',
}

const envProd: EnvSchema = {
  ...envDev,
  id: 'env_prod',
  envKey: 'prod',
  name: 'Prod',
  baseUrl: 'https://api.orders.example.internal',
  isProduction: true,
  variables: [
    { key: 'tenant_id', publicValue: 'ord-prod', isSecret: false },
    { key: 'api_token', publicValue: '', isSecret: true },
  ],
}

test('switching environments strictly isolates personal sensitive values', () => {
  const vault = new InMemorySecretVault()
  vault.set('env_dev', 'api_token', 'DEV_SECRET_TOKEN_111')
  vault.set('env_prod', 'api_token', 'PROD_SECRET_TOKEN_999')

  const devResolved = resolveEnvironmentVariables(envDev, vault)
  const prodResolved = resolveEnvironmentVariables(envProd, vault)

  assert.equal(devResolved.get('api_token')?.value, 'DEV_SECRET_TOKEN_111')
  assert.equal(devResolved.get('api_token')?.source, 'personal')

  assert.equal(prodResolved.get('api_token')?.value, 'PROD_SECRET_TOKEN_999')
  assert.equal(prodResolved.get('api_token')?.source, 'personal')

  // Switching to an environment with no personal secret set MUST NOT leak env_dev or env_prod token
  const envStaging: EnvSchema = { ...envDev, id: 'env_staging', envKey: 'staging' }
  const stgResolved = resolveEnvironmentVariables(envStaging, vault)
  assert.equal(stgResolved.get('api_token')?.value, '')
  assert.equal(stgResolved.get('api_token')?.source, 'missing')
})

test('variable inheritance priority: env public < personal local < ad-hoc override', () => {
  const vault = new InMemorySecretVault()
  vault.set('env_dev', 'tenant_id', 'personal-tenant')
  vault.set('env_dev', 'api_token', 'personal-secret')

  const withoutOverride = resolveEnvironmentVariables(envDev, vault)
  assert.equal(withoutOverride.get('tenant_id')?.value, 'personal-tenant')
  assert.equal(withoutOverride.get('tenant_id')?.source, 'personal')

  const withOverride = resolveEnvironmentVariables(envDev, vault, {
    tenant_id: 'override-tenant',
  })
  assert.equal(withOverride.get('tenant_id')?.value, 'override-tenant')
  assert.equal(withOverride.get('tenant_id')?.source, 'override')
  assert.equal(
    interpolateString('/orders?tenant={{tenant_id}}', withOverride),
    '/orders?tenant=override-tenant',
  )

  // Clearing all secrets wipes memory completely
  vault.clearAll()
  const afterClear = resolveEnvironmentVariables(envDev, vault)
  assert.equal(afterClear.get('api_token')?.source, 'missing')
  assert.equal(afterClear.get('tenant_id')?.value, 'ord-dev')
  assert.equal(afterClear.get('tenant_id')?.source, 'public')
})

test('AbortController cancellation stops write request and never auto-retries', async () => {
  let fetchCallCount = 0
  const ctrl = new AbortController()

  const mockFetch = ((_input: unknown, init?: RequestInit) => {
    fetchCallCount += 1
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const err = new Error('The operation was aborted')
        err.name = 'AbortError'
        reject(err)
      })
    })
  }) as typeof fetch

  const pending = executeBrowserDirect(
    {
      url: 'https://api-dev.orders.example.internal/orders',
      method: 'POST',
      headers: [{ key: 'Content-Type', value: 'application/json', enabled: true }],
      body: '{"sku":"A1"}',
      timeoutMs: 10000,
    },
    ctrl.signal,
    mockFetch,
  )

  setTimeout(() => ctrl.abort(), 15)
  const result = await pending

  assert.equal(result.outcome, 'cancelled')
  assert.equal(result.mode, 'browser_direct')
  assert.equal(fetchCallCount, 1, 'Write operation must NEVER be retried after cancellation')
})

test('CORS rejection explains restriction and never falls back to proxy', async () => {
  let calledUrl = ''
  const mockCorsFailFetch = ((input: unknown) => {
    calledUrl = String(input)
    return Promise.reject(new TypeError('Failed to fetch'))
  }) as typeof fetch

  const result = await executeBrowserDirect(
    {
      url: 'https://api-staging.orders.example.internal/orders/summary',
      method: 'GET',
      headers: [],
    },
    undefined,
    mockCorsFailFetch,
  )

  assert.equal(result.outcome, 'failed')
  assert.equal(result.isCorsBlocked, true)
  assert.equal(result.mode, 'browser_direct')
  assert.ok(calledUrl.startsWith('https://api-staging.orders.example.internal'))
  assert.ok(!calledUrl.includes('/api/forward'), 'Must never silently proxy on CORS error')
})

test('JSON structure diff detects missing, added, and type-mismatched fields', () => {
  const expected = JSON.stringify({ code: 0, data: { orderId: '1', amount: 100 } })
  const actual = JSON.stringify({ code: 0, data: { orderId: 123, extra: true } })
  const diff = diffJsonStructure(expected, actual)
  assert.equal(diff.valid, true)
  assert.ok(diff.items.some((i) => i.path === '$.data.orderId' && i.kind === 'type_mismatch'))
  assert.ok(diff.items.some((i) => i.path === '$.data.amount' && i.kind === 'missing'))
  assert.ok(diff.items.some((i) => i.path === '$.data.extra' && i.kind === 'added'))
})
