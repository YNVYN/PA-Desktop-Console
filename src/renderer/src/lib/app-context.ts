import { createContext, useContext } from 'react'
import type {
  CrudDatasetName,
  DatasetName,
  DatasetUpdatedEvent,
  PendingEdit,
  RefreshResult,
  SessionProfile,
  Snapshot,
  UpdateProfileRequest
} from '@shared/types'

export type Route =
  | 'dashboard'
  | 'policies'
  | 'nat'
  | 'addresses'
  | 'addressGroups'
  | 'services'
  | 'serviceGroups'
  | 'tags'
  | 'commit'
  | 'activity'
  | 'api'
  | 'ssh'
  | 'settings'

export interface RouteIntent {
  action?: 'create' | 'edit' | 'refresh'
  name?: string
}

export interface ToastItem {
  id: string
  tone: 'success' | 'error' | 'info'
  message: string
}

export interface ConfirmOptions {
  title: string
  message: string
  details?: string[]
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}

export interface CommitUiState {
  status: 'idle' | 'starting' | 'queued' | 'running' | 'success' | 'error' | 'noop'
  jobId?: string
  progress: number
  message?: string
  details?: string[]
  warnings?: string[]
  startedAt?: string
  finishedAt?: string
  resultMessage?: string
}

export interface AppContextValue {
  appVersion: string
  session: SessionProfile
  snapshot: Snapshot
  updatedAt: Partial<Record<DatasetName, string>>
  lastSync: string | null
  offline: boolean
  connecting: boolean
  refreshing: boolean
  route: Route
  intent: RouteIntent | null
  navigate: (route: Route, intent?: RouteIntent | null) => void
  clearIntent: () => void
  refresh: (datasets?: DatasetName[]) => Promise<RefreshResult>
  retryConnection: () => Promise<void>
  reconnectAttempt: number
  enterWebUi: () => Promise<void>
  createRecord: (kind: CrudDatasetName, payload: unknown) => Promise<DatasetUpdatedEvent>
  updateRecord: (
    kind: CrudDatasetName,
    originalName: string,
    payload: unknown
  ) => Promise<DatasetUpdatedEvent>
  deleteRecord: (kind: CrudDatasetName, name: string) => Promise<DatasetUpdatedEvent>
  moveRule: (
    kind: 'securityRules' | 'natRules',
    name: string,
    where: 'before' | 'after' | 'top' | 'bottom',
    destination?: string
  ) => Promise<DatasetUpdatedEvent>
  pendingEdits: PendingEdit[]
  commitState: CommitUiState
  runCommit: (description: string) => Promise<void>
  notify: (message: string, tone?: ToastItem['tone']) => void
  confirm: (options: ConfirmOptions) => Promise<boolean>
  logout: (forget?: boolean) => Promise<void>
  updateSessionProfile: (profile: SessionProfile) => void
  updateProfileSettings: (patch: UpdateProfileRequest) => Promise<void>
  forgetKey: () => Promise<void>
  removeCurrentDevice: () => Promise<void>
  clearLocalCache: () => Promise<void>
  activitiesVersion: number
  bumpActivities: () => void
}

export const AppContext = createContext<AppContextValue | null>(null)

export function useApp(): AppContextValue {
  const context = useContext(AppContext)
  if (!context) throw new Error('useApp must be used inside AppContext.Provider')
  return context
}
