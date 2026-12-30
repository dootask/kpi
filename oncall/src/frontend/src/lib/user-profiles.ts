import { useEffect, useState } from 'react'
import { fetchDooTaskUsersSafe } from '@/lib/dootask'

export interface CachedUserProfile {
  userid: number
  nickname: string
  avatar: string
}

const profileCache = new Map<number, CachedUserProfile | null>()
const inflightIds = new Set<number>()
const pendingQueue = new Set<number>()
let flushTimer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

export function normalizeAvatarUrl(raw?: string | null): string {
  if (!raw) return ''
  let s = raw.trim()
  if (!s) return ''
  if (s.startsWith('{{RemoteURL}}/')) {
    s = s.slice('{{RemoteURL}}'.length)
  } else if (s.startsWith('{{RemoteURL}}')) {
    s = `/${s.slice('{{RemoteURL}}'.length)}`
  }
  return s
}

function notifyListeners() {
  for (const fn of listeners) {
    fn()
  }
}

export function seedUserProfiles(
  profiles: Array<{ userid: number; nickname?: string; avatar?: string }>,
): void {
  let changed = false
  for (const p of profiles) {
    const uid = Number(p.userid)
    if (!Number.isFinite(uid) || uid <= 0) continue
    const avatar = normalizeAvatarUrl(p.avatar)
    const nickname = (p.nickname || '').trim()
    const prev = profileCache.get(uid)
    if (avatar && (!prev || prev.avatar !== avatar || (nickname && prev.nickname !== nickname))) {
      profileCache.set(uid, {
        userid: uid,
        nickname: nickname || prev?.nickname || '',
        avatar,
      })
      changed = true
    }
  }
  if (changed) notifyListeners()
}

async function flushQueue(): Promise<void> {
  flushTimer = null
  const batch: Array<number> = []
  for (const id of pendingQueue) {
    pendingQueue.delete(id)
    if (!profileCache.has(id) && !inflightIds.has(id)) {
      batch.push(id)
      inflightIds.add(id)
    }
  }
  if (batch.length === 0) return

  try {
    const fetched = await fetchDooTaskUsersSafe(batch)
    if (fetched === null) {
      // Not hosted or fetch unavailable; cache null to avoid repeated calls
      for (const id of batch) {
        if (!profileCache.has(id)) profileCache.set(id, null)
      }
      return
    }
    const foundIds = new Set<number>()
    for (const u of fetched) {
      const uid = Number(u.userid)
      if (!Number.isFinite(uid) || uid <= 0) continue
      foundIds.add(uid)
      profileCache.set(uid, {
        userid: uid,
        nickname: (u.nickname || '').trim(),
        avatar: normalizeAvatarUrl(u.userimg),
      })
    }
    for (const id of batch) {
      if (!foundIds.has(id) && !profileCache.has(id)) {
        profileCache.set(id, null)
      }
    }
    notifyListeners()
  } finally {
    for (const id of batch) {
      inflightIds.delete(id)
    }
  }
}

export function requestUserProfiles(ids: Array<number>): void {
  let added = false
  for (const raw of ids) {
    const uid = Number(raw)
    if (!Number.isFinite(uid) || uid <= 0) continue
    if (profileCache.has(uid) || inflightIds.has(uid)) continue
    pendingQueue.add(uid)
    added = true
  }
  if (added && flushTimer === null) {
    flushTimer = setTimeout(() => {
      void flushQueue()
    }, 16)
  }
}

export function getCachedUserProfile(userid: number): CachedUserProfile | null {
  if (!userid || userid <= 0) return null
  return profileCache.get(userid) ?? null
}

export function useHydrateUsers(ids: Array<number>): void {
  const key = ids
    .filter((id) => Number.isFinite(id) && id > 0)
    .sort((a, b) => a - b)
    .join(',')

  useEffect(() => {
    if (!key) return
    requestUserProfiles(key.split(',').map(Number))
  }, [key])
}

export function useUserProfile(userid: number): CachedUserProfile | null {
  const [, setTick] = useState(0)

  useEffect(() => {
    if (!userid || userid <= 0) return
    const onUpdate = () => setTick((t) => t + 1)
    listeners.add(onUpdate)
    requestUserProfiles([userid])
    return () => {
      listeners.delete(onUpdate)
    }
  }, [userid])

  return getCachedUserProfile(userid)
}
