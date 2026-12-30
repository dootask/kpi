import { useEffect, useState } from 'react'
import { api } from '#/lib/api'
import { hostedTools } from '#/lib/dootask'
import type { UserLite } from '#/lib/types'

const globalCache = new Map<number, UserLite>()
const inflight = new Set<number>()
const listeners = new Set<() => void>()

function notifyAll() {
  for (const fn of listeners) fn()
}

/** 写入/合并用户资料缓存（优先保留真实昵称与头像），触发已挂载组件刷新。 */
export function seedUsersCache(users: Array<UserLite>): void {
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

/** 读取当前已缓存的全部用户列表（供独立模式负责人选择器展示头像与姓名）。 */
export function getCachedUsers(): Array<UserLite> {
  return Array.from(globalCache.values()).sort((a, b) => a.userid - b.userid)
}

/**
 * 解析一批用户 ID（昵称、头像）。返回 id→用户 的查询函数。
 * 结果跨组件缓存；若后端返回缺头像且处于宿主环境，则自动通过宿主 SDK 补全头像。
 */
export function useUsers(ids: Array<number>) {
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
      .filter((n) => Number.isFinite(n) && n > 0 && !globalCache.has(n) && !inflight.has(n))
    if (want.length === 0) return

    for (const id of want) inflight.add(id)
    let cancelled = false

    ;(async () => {
      try {
        const list = await api<Array<UserLite>>(`/users?ids=${want.join(',')}`)
        if (!cancelled && Array.isArray(list)) {
          seedUsersCache(list)
        }
      } catch {
        /* 后端查询失败时继续尝试宿主补全 */
      }

      // 若仍在宿主环境且有用户缺少真实头像，尝试用宿主 SDK 补全头像与昵称
      const needAvatar = want.filter((id) => !globalCache.get(id)?.avatar)
      if (!cancelled && needAvatar.length > 0) {
        try {
          const tools = await hostedTools()
          if (tools && typeof tools.fetchUsers === 'function') {
            const profiles = await tools.fetchUsers(needAvatar)
            if (!cancelled && Array.isArray(profiles)) {
              seedUsersCache(
                profiles.map((p) => ({
                  userid: Number(p.userid),
                  nickname: p.nickname || `用户#${p.userid}`,
                  email: p.email,
                  avatar: p.userimg || undefined,
                })),
              )
            }
          }
        } catch {
          /* 忽略补全失败，使用首字母兜底头像 */
        }
      }
    })().finally(() => {
      for (const id of want) inflight.delete(id)
    })

    return () => {
      cancelled = true
    }
  }, [key])

  return (id: number): UserLite =>
    globalCache.get(id) ?? { userid: id, nickname: `用户#${id}` }
}
