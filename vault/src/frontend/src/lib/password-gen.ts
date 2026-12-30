import type { PasswordStrength } from '#/lib/types'

function randomIndex(max: number): number {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint32Array(1)
    crypto.getRandomValues(arr)
    return arr[0] % max
  }
  return Math.floor(Math.random() * max)
}

export function generateClientPassword(options: {
  length: number
  uppercase: boolean
  lowercase: boolean
  numbers: boolean
  symbols: boolean
}): string {
  const length = Math.max(8, Math.min(64, options.length))
  const pools: Array<string> = []
  if (options.uppercase) pools.push('ABCDEFGHJKLMNPQRSTUVWXYZ')
  if (options.lowercase) pools.push('abcdefghijkmnopqrstuvwxyz')
  if (options.numbers) pools.push('23456789')
  if (options.symbols) pools.push('!@#$%^&*()-_=+[]{}')
  if (pools.length === 0) {
    pools.push('abcdefghijkmnopqrstuvwxyz23456789')
  }

  const all = pools.join('')
  const chars: Array<string> = []
  for (const pool of pools) {
    if (chars.length < length) {
      chars.push(pool[randomIndex(pool.length)])
    }
  }
  while (chars.length < length) {
    chars.push(all[randomIndex(all.length)])
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1)
    const t = chars[i]
    chars[i] = chars[j]
    chars[j] = t
  }
  return chars.join('')
}

export function evaluateClientPasswordStrength(
  password?: string,
): PasswordStrength {
  if (!password || password.length === 0) return 'none'
  let score = 0
  if (password.length >= 8) score += 1
  if (password.length >= 12) score += 1
  if (password.length >= 16) score += 1
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1
  if (/\d/.test(password)) score += 1
  if (/[^a-zA-Z0-9]/.test(password)) score += 1
  if (password.length < 8 || score <= 2) return 'weak'
  if (score === 3) return 'fair'
  if (score === 4) return 'good'
  return 'strong'
}
