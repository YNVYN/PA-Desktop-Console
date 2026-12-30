import { createContext, useContext } from 'react'
import type { DashboardPreferences } from './dashboardPreferences'
import { isClassicMonitorLogType, type ClassicMonitorLogType } from '@shared/classicLogs'
import type {
  Language,
  CommitRequest,
  CrudDatasetName,
  DatasetName,
  DatasetUpdatedEvent,
  PendingEdit,
  ProfileSummary,
  RefreshResult,
  SessionProfile,
  Snapshot,
  UpdateProfileRequest
} from '@shared/types'

export type WebUiRoute = `webui:${string}`
export type MonitorLogRoute = `monitor:${ClassicMonitorLogType}`

export type Route =
  | 'dashboard'
  | 'acc'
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
  | 'apiTools'
  | 'ssh'
  | 'settings'
  | 'quickActions'
  | 'applications'
  | 'applicationGroups'
  | 'externalLists'
  | 'zones'
  | 'ethernetInterfaces'
  | 'loopbackInterfaces'
  | 'tunnelInterfaces'
  | 'virtualRouters'
  | 'staticRoutes'
  | 'deviceSettings'
  | 'logs'
  | 'licenses'
  | MonitorLogRoute
  | WebUiRoute

export function monitorLogRoute(logType: ClassicMonitorLogType): MonitorLogRoute {
  return `monitor:${logType}`
}

export function monitorLogTypeFromRoute(route: Route): ClassicMonitorLogType | null {
  if (!route.startsWith('monitor:')) return null
  const logType = route.slice('monitor:'.length)
  return isClassicMonitorLogType(logType) ? logType : null
}

export type UiStyle = 'console' | 'panos'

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
  uiStyle: UiStyle
  defaultUiStyle: UiStyle
  setUiStyle: (style: UiStyle) => void
  setDefaultUiStyle: (style: UiStyle) => void
  dashboardPrefs: DashboardPreferences
  setDashboardPrefs: (preferences: DashboardPreferences) => void
  language: Language
  setLanguage: (language: Language) => void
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
  runCommit: (request?: CommitRequest) => Promise<void>
  revertCandidateConfig: () => Promise<void>
  notify: (message: string, tone?: ToastItem['tone']) => void
  confirm: (options: ConfirmOptions) => Promise<boolean>
  logout: (forget?: boolean) => Promise<void>
  profiles: ProfileSummary[]
  switchDevice: (profileId: string) => Promise<void>
  addDevice: () => Promise<void>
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
