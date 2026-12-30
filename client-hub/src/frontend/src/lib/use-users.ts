import { useEffect, useState } from 'react'
import { fetchHostUsers, getCachedHostUser } from './dootask'
import type { UserLite } from './types'

const globalCache = new Map<number, UserLite>()
const inflight = new Set<number>()
const listeners = new Set<() => void>()

function notifyAll() {
  for (const fn of listeners) fn()
}

export function seedUsersCache(users: UserLite[]): void {
  let changed = false
  for (const u of users) {
    if (!u || !Number.isFinite(u.userid) || u.userid <= 0) continue
    const prev = globalCache.get(u.userid)
    const nextNickname =
      u.nickname && !/^用户#\d+$/.test(u.nickname)
        ? u.nickname
        : prev?.nickname || u.nickname || `用户#${u.userid}`
    const nextAvatar = u.avatar || prev?.avatar
    const nextEmail = u.email || prev?.email
    if (
      !prev ||
      prev.nickname !== nextNickname ||
      prev.avatar !== nextAvatar ||
      prev.email !== nextEmail
    ) {
      globalCache.set(u.userid, {
        userid: u.userid,
        nickname: nextNickname,
        email: nextEmail,
        avatar: nextAvatar,
      })
      changed = true
    }
  }
  if (changed) notifyAll()
}

export function getCachedUsers(): UserLite[] {
  const hostUser = getCachedHostUser()
  if (hostUser && hostUser.userid > 0 && !globalCache.has(hostUser.userid)) {
    globalCache.set(hostUser.userid, hostUser)
  }
  return Array.from(globalCache.values()).sort((a, b) => a.userid - b.userid)
}

export function useUsers(ids: number[]) {
  const [, force] = useState(0)
  const validIds = [...new Set(ids.filter((n) => Number.isFinite(n) && n > 0))]
    .sort((a, b) => a - b)
  const key = validIds.join(',')

  useEffect(() => {
    const onChange = () => force((n) => n + 1)
    listeners.add(onChange)
    return () => {
      listeners.delete(onChange)
    }
  }, [])

  useEffect(() => {
    const want = key
      .split(',')
      .map((s) => parseInt(s, 10))
      .filter(
        (n) =>
          Number.isFinite(n) &&
          n > 0 &&
          (!globalCache.has(n) || !globalCache.get(n)?.avatar) &&
          !inflight.has(n),
      )
    if (want.length === 0) return

    for (const id of want) inflight.add(id)
    let cancelled = false

    ;(async () => {
      const profiles = await fetchHostUsers(want)
      if (!cancelled && profiles.length > 0) {
        seedUsersCache(profiles)
      }
    })().finally(() => {
      for (const id of want) inflight.delete(id)
    })

    return () => {
      cancelled = true
    }
  }, [key])

  return (id: number, fallbackName?: string): UserLite => {
    const cached = globalCache.get(id)
    if (cached) {
      return {
        ...cached,
        nickname:
          cached.nickname && !/^用户#\d+$/.test(cached.nickname)
            ? cached.nickname
            : fallbackName || cached.nickname,
      }
    }
    return {
      userid: id,
      nickname: fallbackName || (id > 0 ? `用户#${id}` : '未指派'),
    }
  }
}
