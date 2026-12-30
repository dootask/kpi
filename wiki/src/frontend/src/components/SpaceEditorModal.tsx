import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  BookOpen,
  Briefcase,
  Building2,
  Globe,
  Layers,
  LifeBuoy,
  ShieldCheck,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { UserAvatar } from '@/components/UserAvatar'
import { createSpace, fetchDepartments, updateSpace } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  fetchDooTaskUserProfiles,
  pickDooTaskUsers,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import type {
  AccessScope,
  DepartmentLite,
  UserLite,
  WikiSpace,
} from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface SpaceEditorModalProps {
  open: boolean
  editingSpace: WikiSpace | null
  onClose: () => void
  onSaved: (space: WikiSpace, isNew: boolean) => void
}

const ICON_OPTIONS = [
  {
    value: 'book-open',
    label: '知识手册',
    icon: <BookOpen className="w-3.5 h-3.5 text-[var(--primary-text)]" />,
  },
  {
    value: 'shield-check',
    label: '研发 SOP',
    icon: <ShieldCheck className="w-3.5 h-3.5 text-[var(--primary-text)]" />,
  },
  {
    value: 'sparkles',
    label: '产品中心',
    icon: <Sparkles className="w-3.5 h-3.5 text-[var(--primary-text)]" />,
  },
  {
    value: 'briefcase',
    label: '团队规章',
    icon: <Briefcase className="w-3.5 h-3.5 text-[var(--primary-text)]" />,
  },
  {
    value: 'life-buoy',
    label: '客户支持',
    icon: <LifeBuoy className="w-3.5 h-3.5 text-[var(--primary-text)]" />,
  },
]

export function SpaceEditorModal({
  open,
  editingSpace,
  onClose,
  onSaved,
}: SpaceEditorModalProps) {
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [description, setDescription] = useState('')
  const [icon, setIcon] = useState('book-open')
  const [accessScope, setAccessScope] = useState<AccessScope>('all_write')
  const [allowedUsers, setAllowedUsers] = useState<Array<UserLite>>([])
  const [allowedDeptIds, setAllowedDeptIds] = useState<Array<number>>([])
  const [isPublic, setIsPublic] = useState(false)
  const [publicTitle, setPublicTitle] = useState('')
  const [publicSubtitle, setPublicSubtitle] = useState('')
  const [departments, setDepartments] = useState<Array<DepartmentLite>>([])
  const [saving, setSaving] = useState(false)

  const { mounted, state: animState } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const retainedSpaceRef = useRef<WikiSpace | null>(editingSpace)
  if (open) {
    retainedSpaceRef.current = editingSpace
  }
  const displayEditing = open ? editingSpace : retainedSpaceRef.current

  useEffect(() => {
    if (!open) return
    if (editingSpace) {
      setName(editingSpace.name)
      setSlug(editingSpace.slug)
      setDescription(editingSpace.description)
      setIcon(editingSpace.icon || 'book-open')
      setAccessScope(editingSpace.accessScope)
      setAllowedDeptIds(editingSpace.allowedDeptIds)
      setIsPublic(editingSpace.isPublic)
      setPublicTitle(editingSpace.publicTitle)
      setPublicSubtitle(editingSpace.publicSubtitle)
      if (editingSpace.allowedUserIds.length > 0) {
        void fetchDooTaskUserProfiles(editingSpace.allowedUserIds).then((m) => {
          setAllowedUsers(
            editingSpace.allowedUserIds.map((uid) => {
              const p = m.get(uid)
              return {
                userid: uid,
                nickname: p?.nickname || `用户#${uid}`,
                email: p?.email,
                avatar: p?.userimg,
              }
            }),
          )
        })
      } else {
        setAllowedUsers([])
      }
    } else {
      setName('')
      setSlug('')
      setDescription('')
      setIcon('book-open')
      setAccessScope('all_write')
      setAllowedUsers([])
      setAllowedDeptIds([])
      setIsPublic(false)
      setPublicTitle('')
      setPublicSubtitle('')
    }
    void fetchDepartments()
      .then((res) => setDepartments(res.departments))
      .catch(() => {})
  }, [open, editingSpace])

  if (!mounted) return null

  const handlePickUsers = async () => {
    const picked = await pickDooTaskUsers({
      selected: allowedUsers.map((u) => u.userid),
    })
    if (picked === 'cancelled') return
    if (picked) {
      setAllowedUsers(picked)
    } else if (picked === null) {
      await showToast('info', '请在工作台应用内使用选人组件添加授权成员')
    }
  }

  const toggleDept = (deptId: number) => {
    setAllowedDeptIds((prev) =>
      prev.includes(deptId)
        ? prev.filter((id) => id !== deptId)
        : [...prev, deptId],
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      await showToast('warning', '请填写知识空间名称')
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        slug: slug.trim(),
        description: description.trim(),
        icon,
        accessScope,
        allowedUserIds: allowedUsers.map((u) => u.userid),
        allowedDeptIds,
        isPublic,
        publicTitle: publicTitle.trim(),
        publicSubtitle: publicSubtitle.trim(),
      }
      if (editingSpace) {
        const res = await updateSpace(editingSpace.id, payload)
        await showToast('success', '知识空间已更新')
        onSaved(res.space, false)
      } else {
        const res = await createSpace(payload)
        await showToast('success', '知识空间创建成功')
        onSaved(res.space, true)
      }
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message || '保存空间失败')
    } finally {
      setSaving(false)
    }
  }

  const drawerNode = (
    <div
      data-state={animState}
      className="wiki-backdrop fixed inset-0 z-50 flex justify-end"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className="wiki-drawer-panel w-full max-w-[560px] h-full bg-[var(--block)] shadow-[var(--drawer-shadow)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="wiki-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[var(--fill)] flex items-center justify-center text-[var(--text)] wiki-hover-fill shrink-0"
            aria-label="关闭"
          >
            <ArrowLeft className="w-4 h-4 md:hidden" />
            <X className="hidden w-4 h-4 md:block" />
          </button>
          <Layers className="w-4 h-4 text-[var(--primary-text)] shrink-0" />
          <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold">
            {displayEditing ? '编辑知识空间' : '新建知识空间'}
          </h3>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                空间名称 *
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：产品帮助中心 / 研发 SOP"
                className="wiki-input"
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                自定义 URL 标识（slug）
              </label>
              <input
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="例如：help / eng-sop"
                className="wiki-input font-mono"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              空间简介
            </label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="简要说明本空间沉淀的知识主题与适用团队"
              className="wiki-input"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                空间图标
              </label>
              <AppSelect
                value={icon}
                onValueChange={setIcon}
                options={ICON_OPTIONS}
                aria-label="空间图标"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                内部访问范围
              </label>
              <AppSelect
                value={accessScope}
                onValueChange={(v) => setAccessScope(v as AccessScope)}
                options={[
                  { value: 'all_write', label: '全员可读写' },
                  { value: 'all_read', label: '全员只读（管理员可编辑）' },
                  { value: 'restricted', label: '指定成员与部门可见' },
                ]}
                aria-label="内部访问范围"
              />
            </div>
          </div>

          {accessScope === 'restricted' && (
            <div className="border-t border-[var(--separator)] pt-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text)]">
                  授权成员（{allowedUsers.length} 人）
                </span>
                <button
                  type="button"
                  onClick={handlePickUsers}
                  className="h-7 px-2.5 rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)] text-xs font-medium inline-flex items-center gap-1 hover:bg-[var(--primary-soft-hover)]"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>选择成员</span>
                </button>
              </div>
              {allowedUsers.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {allowedUsers.map((u) => (
                    <span
                      key={u.userid}
                      className="inline-flex items-center gap-1.5 py-0.5 pl-1 pr-2 rounded-full bg-[var(--fill)] text-xs whitespace-nowrap shrink-0"
                    >
                      <UserAvatar
                        userid={u.userid}
                        name={u.nickname}
                        avatar={u.avatar}
                        size={20}
                      />
                      <span>{u.nickname}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setAllowedUsers((prev) =>
                            prev.filter((x) => x.userid !== u.userid),
                          )
                        }
                        className="text-[var(--text-3)] hover:text-[var(--danger-text)]"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {departments.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[var(--text)] flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-[var(--text-3)]" />
                    <span>授权部门</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {departments.map((d) => {
                      const active = allowedDeptIds.includes(d.id)
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => toggleDept(d.id)}
                          className={`px-2.5 py-1 rounded-full text-xs transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] font-medium ring-1 ring-inset ring-[var(--brand)]'
                              : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)]'
                          }`}
                        >
                          {d.name}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Public Help Center Toggle */}
          <div className="border-t border-[var(--separator)] pt-4 space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-[var(--primary-text)]" />
                  <span>开启对外公开帮助中心（免登录访问）</span>
                </div>
                <p className="text-[11px] text-[var(--text-3)] mt-0.5">
                  开启后仅对外展示已发布文档，草稿、内部评论与维护人隐私严格隐藏。
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isPublic}
                onClick={() => setIsPublic((v) => !v)}
                className="wiki-switch"
              />
            </label>

            {isPublic && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <div className="space-y-1">
                  <label className="text-[11px] text-[var(--text-3)]">
                    对外站点主标题
                  </label>
                  <input
                    value={publicTitle}
                    onChange={(e) => setPublicTitle(e.target.value)}
                    placeholder={name || '产品帮助中心'}
                    className="wiki-input pointer-fine:text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-[var(--text-3)]">
                    对外站点副标题
                  </label>
                  <input
                    value={publicSubtitle}
                    onChange={(e) => setPublicSubtitle(e.target.value)}
                    placeholder="快速上手、功能说明与常见问题"
                    className="wiki-input pointer-fine:text-xs"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-4 md:px-5 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] border-t border-[var(--separator)] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-8 pointer-coarse:h-10 px-3.5 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] text-xs pointer-coarse:text-sm font-medium wiki-hover-fill whitespace-nowrap"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="h-8 pointer-coarse:h-10 px-4 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--brand)] text-white text-xs pointer-coarse:text-sm font-medium wiki-hover-primary disabled:opacity-60 whitespace-nowrap"
          >
            {saving ? '保存中...' : displayEditing ? '保存修改' : '创建空间'}
          </button>
        </div>
      </form>
    </div>
  )

  return typeof document !== 'undefined'
    ? createPortal(drawerNode, document.body)
    : drawerNode
}
