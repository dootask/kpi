export interface UserProfile {
  id: number
  nickname: string
  email?: string
  avatar?: string
  isAdmin: boolean
  isSystemAdmin: boolean
}

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface SpaceDTO {
  id: string
  name: string
  description: string
  color: string
  boardCount: number
  createdBy: number
  createdByName: string
  createdAt: string
  updatedAt: string
}

export interface PreviewShape {
  type: string
  x: number
  y: number
  width: number
  height: number
  strokeColor?: string
  backgroundColor?: string
}

export type AccessMode = 'all_edit' | 'readonly'
export type ShareMode = 'view' | 'comment' | 'edit'

export interface BoardSummaryDTO {
  id: string
  spaceId: string
  title: string
  description: string
  starred: boolean
  accessMode: AccessMode
  editorIds: number[]
  canEdit: boolean
  canManage: boolean
  shareEnabled: boolean
  shareToken: string
  shareMode: ShareMode
  shareHasPassword: boolean
  elementCount: number
  version: number
  onlineCount: number
  createdBy: number
  createdByName: string
  updatedBy: number
  updatedByName: string
  createdAt: string
  updatedAt: string
  deletedAt?: string
  deletedBy?: number
  deletedByName?: string
  previewShapes?: PreviewShape[]
}

export interface BoardDetailDTO extends BoardSummaryDTO {
  elements: unknown[]
  appState: Record<string, unknown>
  files: Record<string, unknown>
}

export interface PublicBoardDTO {
  id: string
  title: string
  description: string
  shareMode: ShareMode
  requiresPassword: boolean
  elements?: unknown[]
  appState?: Record<string, unknown>
  files?: Record<string, unknown>
  updatedAt?: string
}

export interface SnapshotDTO {
  id: string
  boardId: string
  label: string
  auto: boolean
  elementCount: number
  createdBy: number
  createdByName: string
  createdAt: string
}

export interface CommentDTO {
  id: string
  boardId: string
  userId: number
  userName: string
  userAvatar?: string
  content: string
  createdAt: string
}

export interface TemplateItemDTO {
  id: string
  key?: string
  name: string
  nameEn?: string
  description: string
  descriptionEn?: string
  category: string
  scope: 'builtin' | 'team' | 'personal'
  builtIn: boolean
  elementCount: number
  createdBy: number
  createdByName: string
  createdAt: string
  previewShapes?: PreviewShape[]
}

export type BoardTemplate =
  | 'blank'
  | 'architecture'
  | 'swimlane'
  | 'journey'
  | 'quadrant'
  | 'brainstorm'
  | 'wireframe'

export interface CollabPointer {
  x: number
  y: number
  button?: 'up' | 'down'
  tool?: 'pointer' | 'laser'
}

export interface RemoteCollaborator {
  clientId: string
  userId: number
  nickname: string
  avatar?: string
  color: string
  isGuest?: boolean
  canEdit?: boolean
  pointer?: CollabPointer
  selectedElementIds?: Record<string, boolean>
}
