import type { JSX } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ApiKeyLoginRequest,
  CacheState,
  CommitProgressEvent,
  CommitRequest,
  CrudDatasetName,
  DatasetName,
  DatasetUpdatedEvent,
  Language,
  LoginRequest,
  PendingEdit,
  ProfileSummary,
  RefreshResult,
  SessionProfile,
  Snapshot,
  UpdateProfileRequest,
  WebUiStatus
} from '@shared/types'
import { AppContext, monitorLogTypeFromRoute, type AppContextValue, type CommitUiState, type ConfirmOptions, type Route, type RouteIntent, type ToastItem, type UiStyle } from './lib/app-context'
import { messageOf, unwrap, PaApiError } from './lib/api'
import {
  clearContentUpdateRun,
  getContentUpdateRunSnapshot
} from './lib/contentUpdateRun'
import appLogo from './assets/images/app-logo.png'
import { setActiveLanguage } from './lib/i18n'
import { AppShell } from './components/AppShell'
import { UpdateCenter } from './components/UpdateCenter'
import { PanosShell } from './components/PanosShell'
import { LoginScreen } from './components/LoginScreen'
import { ConfirmDialog, ToastViewport } from './components/Overlays'
import { DashboardPage } from './pages/DashboardPage'
import { AddressesPage } from './pages/AddressesPage'
import { AddressGroupsPage } from './pages/AddressGroupsPage'
import { ServicesPage } from './pages/ServicesPage'
import { ServiceGroupsPage } from './pages/ServiceGroupsPage'
import { TagsPage } from './pages/TagsPage'
import { SecurityPoliciesPage } from './pages/SecurityPoliciesPage'
import { NatPoliciesPage } from './pages/NatPoliciesPage'
import { CommitPage } from './pages/CommitPage'
import { ActivityPage } from './pages/ActivityPage'
import { SettingsPage } from './pages/SettingsPage'
import { ApiExplorerPage } from './pages/ApiExplorerPage'
import { ApiToolsPage } from './pages/ApiToolsPage'
import { SshPage } from './pages/SshPage'
import { ConfigSectionPage } from './pages/ConfigSectionPage'
import { DeviceSettingsPage } from './pages/DeviceSettingsPage'
import { LogsPage } from './pages/LogsPage'
import { ClassicLogsPage } from './pages/ClassicLogsPage'
import { WebUiConfigPage } from './pages/WebUiConfigPage'
import { ClassicWebUiConfigPage, isClassicWebUiPage } from './pages/ClassicWebUiConfigPage'
import { ClassicGenericWebUiPage } from './pages/ClassicGenericWebUiPage'
import { LicensesPage } from './pages/LicensesPage'
import { QuickActionsPage } from './pages/QuickActionsPage'
import { ClassicLicensesPage } from './pages/ClassicLicensesPage'
import { ClassicAddressesPage } from './pages/ClassicAddressesPage'
import { ClassicAddressGroupsPage } from './pages/ClassicAddressGroupsPage'
import { ClassicServiceGroupsPage } from './pages/ClassicServiceGroupsPage'
import { CwBulkImportProvider } from './pages/classic/CwBulkImportProvider'
import { findWebUiPage, isWebUiRoute, pageIdFromWebUiRoute } from './lib/webuiConfig'
import {
  loadDashboardPreferences,
  normalizeDashboardPreferences,
  saveDashboardPreferences,
  type DashboardPreferences
} from './lib/dashboardPreferences'
import { WebUiMode } from './components/WebUiMode'

function emptySnapshot(): Snapshot {
  return {
    addresses: [],
    addressGroups: [],
    services: [],
    serviceGroups: [],
    tags: [],
    securityRules: [],
    natRules: [],
    zones: [],
    interfaces: []
  }
}

function normalizedSnapshot(partial?: Partial<Snapshot>): Snapshot {
  return { ...emptySnapshot(), ...(partial ?? {}) }
}

function latestTimestamp(
  updatedAt: Partial<Record<DatasetName, string>>,
  fallback: string | null
): string | null {
  const times = Object.values(updatedAt).filter((value): value is string => Boolean(value))
  if (times.length === 0) return fallback
  return times.reduce((latest, item) => (item > latest ? item : latest), times[0])
}

function cacheHasData(cache: CacheState | null): boolean {
  if (!cache) return false
  return Boolean(cache.snapshot.info) || Object.keys(cache.updatedAt ?? {}).length > 0
}

function SplashScreen(): JSX.Element {
  return (
    <div className="splash-screen">
      <div className="splash-pattern" aria-hidden="true" />
      <div className="splash-content">
        <img src={appLogo} alt="" className="splash-app-logo" />
        <div className="splash-name">PA Desktop Console</div>
        <div className="splash-subtitle">正在加载设备配置...</div>
      </div>
    </div>
  )
}

const NETWORK_ERROR_CODES = new Set(['NETWORK', 'TLS', 'TIMEOUT', 'OFFLINE'])

function readStartupUiStyle(): UiStyle {
  try {
    const storedDefault = window.localStorage.getItem('pa.defaultUiStyle')
    if (storedDefault === 'panos' || storedDefault === 'console') return storedDefault
    return window.localStorage.getItem('pa.uiStyle') === 'panos' ? 'panos' : 'console'
  } catch {
    return 'console'
  }
}

export function App(): JSX.Element {
  const [booting, setBooting] = useState(true)
  const [appVersion, setAppVersion] = useState('0.0.2')
  const [profiles, setProfiles] = useState<ProfileSummary[]>([])
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null)
  const [authError, setAuthError] = useState('')
  const [session, setSession] = useState<SessionProfile | null>(null)
  const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot)
  const [updatedAt, setUpdatedAt] = useState<Partial<Record<DatasetName, string>>>({})
  const [pendingEdits, setPendingEdits] = useState<PendingEdit[]>([])
  const [lastSync, setLastSync] = useState<string | null>(null)
  const [offline, setOffline] = useState(false)
  const [reconnectAttempt, setReconnectAttempt] = useState(0)
  const [uiMode, setUiMode] = useState<'native' | 'webui'>('native')
  const [defaultUiStyle, setDefaultUiStyleState] = useState<UiStyle>(() => readStartupUiStyle())
  const [uiStyle, setUiStyleState] = useState<UiStyle>(() => readStartupUiStyle())
  const [dashboardPrefs, setDashboardPrefsState] = useState<DashboardPreferences>(() => loadDashboardPreferences())
  const [webUiStatus, setWebUiStatus] = useState<WebUiStatus>({ state: 'hidden' })
  const [language, setLanguageState] = useState<Language>(() => {
    try {
      return window.localStorage.getItem('pa.language') === 'en' ? 'en' : 'zh-CN'
    } catch {
      return 'zh-CN'
    }
  })
  const [connecting, setConnecting] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [route, setRoute] = useState<Route>('dashboard')
  const [intent, setIntent] = useState<RouteIntent | null>(null)
  const [activitiesVersion, setActivitiesVersion] = useState(0)
  const [commitState, setCommitState] = useState<CommitUiState>({ status: 'idle', progress: 0 })
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [confirmOptions, setConfirmOptions] = useState<ConfirmOptions | null>(null)
  const confirmResolver = useRef<((value: boolean) => void) | null>(null)
  const commitRunningRef = useRef(false)
  const bootedRef = useRef(false)

  const refreshRef = useRef<() => Promise<RefreshResult>>(async () => ({
    updated: [],
    errors: [],
    durationMs: 0
  }))

  const notify = useCallback((message: string, tone: ToastItem['tone'] = 'info'): void => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    setToasts((current) => [...current, { id, tone, message }])
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id))
    }, 4800)
  }, [])

  const dismissToast = useCallback((id: string): void => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
  }, [])

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    if (confirmResolver.current) {
      confirmResolver.current(false)
      confirmResolver.current = null
    }
    return new Promise<boolean>((resolve) => {
      confirmResolver.current = resolve
      setConfirmOptions(options)
    })
  }, [])

  const resolveConfirm = useCallback((value: boolean): void => {
    const resolver = confirmResolver.current
    confirmResolver.current = null
    setConfirmOptions(null)
    resolver?.(value)
  }, [])

  const applyCache = useCallback((cache: CacheState | null): void => {
    setSnapshot(normalizedSnapshot(cache?.snapshot))
    setUpdatedAt(cache?.updatedAt ?? {})
    setPendingEdits(cache?.pendingEdits ?? [])
    setLastSync(latestTimestamp(cache?.updatedAt ?? {}, cache?.savedAt ?? null))
  }, [])

  const applyEvent = useCallback((event: DatasetUpdatedEvent): void => {
    setSnapshot((current) => {
      if (event.dataset === 'info') {
        return { ...current, info: event.data as Snapshot['info'] }
      }
      return { ...current, [event.dataset]: event.data } as Snapshot
    })
    setUpdatedAt((current) => ({ ...current, [event.dataset]: event.updatedAt }))
    setLastSync((current) => (current && current > event.updatedAt ? current : event.updatedAt))
  }, [])

  const syncCacheMeta = useCallback(async (): Promise<void> => {
    try {
      const cache = await unwrap(window.pa.getCache())
      if (!cache) return
      setPendingEdits(cache.pendingEdits)
      setUpdatedAt(cache.updatedAt)
      setLastSync(latestTimestamp(cache.updatedAt, cache.savedAt))
    } catch {
      // Meta refresh is best-effort; the mutation itself already succeeded.
    }
  }, [])

  const bumpActivities = useCallback((): void => {
    setActivitiesVersion((value) => value + 1)
  }, [])

  const rememberProfile = useCallback((profile: SessionProfile): void => {
    setSession(profile)
    setActiveProfileId(profile.id)
    setProfiles((current) => {
      const exists = current.some((item) => item.id === profile.id)
      if (!exists) return [profile, ...current]
      return current.map((item) => (item.id === profile.id ? { ...item, ...profile } : item))
    })
  }, [])

  const refresh = useCallback(
    async (datasets?: DatasetName[]): Promise<RefreshResult> => {
      setRefreshing(true)
      let result: RefreshResult
      try {
        result = await unwrap(window.pa.refresh(datasets))
      } catch (error) {
        const code = error instanceof PaApiError ? error.code : 'UNKNOWN'
        result = {
          updated: [],
          errors: [{ dataset: 'info', code, message: messageOf(error) }],
          durationMs: 0
        }
      } finally {
        setRefreshing(false)
      }

      if (result.updated.length > 0) {
        setOffline(false)
        setLastSync(new Date().toISOString())
      } else if (result.errors.some((error) => NETWORK_ERROR_CODES.has(error.code))) {
        setOffline(true)
      }

      const authFailure = result.errors.find((error) => error.code === 'AUTH')
      if (authFailure) {
        notify(`API 认证失败：${authFailure.message}`, 'error')
      }
      return result
    },
    [notify]
  )

  refreshRef.current = refresh

  const goToLogin = useCallback(
    async (
      message: string,
      knownProfiles?: ProfileSummary[],
      preferNewConnection = false
    ): Promise<void> => {
      let nextProfiles = knownProfiles
      if (!nextProfiles) {
        try {
          const result = await window.pa.logout(false)
          if (result.ok) nextProfiles = result.data.profiles
        } catch {
          // Ignore; the main process may already have discarded the session.
        }
      }
      if (nextProfiles) setProfiles(nextProfiles)
      if (preferNewConnection) setActiveProfileId(null)
      setSession(null)
      applyCache(null)
      setOffline(false)
      setConnecting(false)
      setUiMode('native')
      setWebUiStatus({ state: 'hidden' })
      setAuthError(message)
      setCommitState({ status: 'idle', progress: 0 })
      setRoute('dashboard')
      setIntent(null)
      commitRunningRef.current = false
    },
    [applyCache]
  )

  const autoConnect = useCallback(
    async (hasCache: boolean): Promise<void> => {
      setConnecting(true)
      setAuthError('')
      try {
        const result = await unwrap(window.pa.connect())
        rememberProfile(result.profile)
        applyCache(result.cache)
        setOffline(false)
        setAuthError('')
        void refreshRef.current()
      } catch (error) {
        const code = error instanceof PaApiError ? error.code : ''
        if (code === 'AUTH' || code === 'TLS' || !hasCache) {
          await goToLogin(messageOf(error))
        } else {
          setOffline(true)
          notify('无法连接设备，已切换为离线模式，显示本地缓存', 'info')
        }
      } finally {
        setConnecting(false)
      }
    },
    [rememberProfile, applyCache, goToLogin, notify]
  )

  useEffect(() => {
    if (bootedRef.current) return
    bootedRef.current = true
    const boot = async (): Promise<void> => {
      try {
        const result = await unwrap(window.pa.bootstrap())
        setAppVersion(result.appVersion)
        setProfiles(result.profiles)
        setActiveProfileId(result.activeProfileId)
        if (result.session) {
          setSession(result.session)
          applyCache(result.cache)
          setBooting(false)
          if (result.autoConnecting) {
            void autoConnect(cacheHasData(result.cache))
          }
        } else {
          setBooting(false)
        }
      } catch (error) {
        setAuthError(messageOf(error))
        setBooting(false)
      }
    }
    void boot()
  }, [applyCache, autoConnect])

  useEffect(() => {
    window.pa.onDataUpdated((event) => {
      applyEvent(event)
    })
  }, [applyEvent])

  useEffect(() => {
    window.pa.onPendingEditsUpdated((edits) => {
      setPendingEdits(edits)
    })
  }, [])

  useEffect(() => {
    window.pa.onWebUiStatus((status) => {
      setWebUiStatus(status)
    })
  }, [])

  useEffect(() => {
    window.pa.onWebUiCredentialsUpdated((profile) => {
      rememberProfile(profile)
    })
  }, [rememberProfile])

  useEffect(() => {
    window.pa.onCommitProgress((event: CommitProgressEvent) => {
      setCommitState((current) => ({
        ...current,
        status: event.stage,
        jobId: event.jobId ?? current.jobId,
        progress: event.progress ?? current.progress,
        message: event.message ?? current.message,
        details: event.details ?? current.details,
        warnings: event.warnings ?? current.warnings,
        finishedAt:
          event.stage === 'success' || event.stage === 'error' || event.stage === 'noop'
            ? new Date().toISOString()
            : current.finishedAt
      }))
    })
  }, [])

  const handleLogin = useCallback(
    async (request: LoginRequest): Promise<void> => {
      const result = await unwrap(window.pa.login(request))
      rememberProfile(result.profile)
      applyCache(result.cache)
      setOffline(false)
      setAuthError('')
      setCommitState({ status: 'idle', progress: 0 })
      setRoute('dashboard')
      setIntent(null)
      if (request.rememberKey !== false && !result.keyStored) {
        notify("无法安全保存 API 密钥；本次会话结束后需重新登录。", 'info')
      }
      void refreshRef.current()
    },
    [rememberProfile, applyCache, notify]
  )

  const handleLoginWithApiKey = useCallback(
    async (request: ApiKeyLoginRequest): Promise<void> => {
      const result = await unwrap(window.pa.loginWithApiKey(request))
      rememberProfile(result.profile)
      applyCache(result.cache)
      setOffline(false)
      setAuthError('')
      setUiMode('native')
      setCommitState({ status: 'idle', progress: 0 })
      setRoute('dashboard')
      setIntent(null)
      if (request.rememberKey !== false && !result.keyStored) {
        notify("无法安全保存 API 密钥；本次会话结束后需重新输入。", 'info')
      }
      void refreshRef.current()
    },
    [rememberProfile, applyCache, notify]
  )

  const handleConnectSaved = useCallback(
    async (profileId: string): Promise<void> => {
      try {
        const result = await unwrap(window.pa.connect(profileId))
        rememberProfile(result.profile)
        applyCache(result.cache)
        setOffline(false)
        setAuthError('')
        setCommitState({ status: 'idle', progress: 0 })
        setRoute('dashboard')
        setIntent(null)
        void refreshRef.current()
      } catch (error) {
        if (error instanceof PaApiError && error.code === 'AUTH') {
          try {
            const result = await window.pa.logout(false)
            if (result.ok) setProfiles(result.data.profiles)
          } catch {
            // Ignore; the login form still shows the original error.
          }
        }
        throw error
      }
    },
    [rememberProfile, applyCache]
  )

  const switchDevice = useCallback(
    async (profileId: string): Promise<void> => {
      if (!profileId || profileId === session?.id) return
      if (commitRunningRef.current) {
        notify('提交任务正在进行，请等待完成后再切换设备', 'error')
        return
      }
      if (getContentUpdateRunSnapshot().running) {
        notify(
          language === 'en'
            ? 'A content library update is running. Wait for it to finish before switching devices.'
            : '内容库更新正在进行，请等待完成后再切换设备',
          'error'
        )
        return
      }
      try {
        const result = await unwrap(window.pa.connect(profileId))
        rememberProfile(result.profile)
        applyCache(result.cache)
        clearContentUpdateRun()
        setOffline(false)
        setConnecting(false)
        setReconnectAttempt(0)
        setAuthError('')
        setCommitState({ status: 'idle', progress: 0 })
        setWebUiStatus({ state: 'hidden' })
        setUiMode('native')
        try {
          await window.pa.hideWebUi()
        } catch {
          // Hidden Web UI is best-effort while leaving that mode.
        }
        setRoute('dashboard')
        setIntent(null)
        void refreshRef.current()
      } catch (error) {
        if (error instanceof PaApiError && error.code === 'AUTH') {
          await goToLogin(messageOf(error))
          return
        }
        notify(messageOf(error), 'error')
      }
    },
    [applyCache, goToLogin, language, notify, rememberProfile, session?.id]
  )

  const addDevice = useCallback(async (): Promise<void> => {
    if (commitRunningRef.current) {
      notify('提交任务正在进行，请等待完成后再添加设备', 'error')
      return
    }
    if (getContentUpdateRunSnapshot().running) {
      notify(
        language === 'en'
          ? 'A content library update is running. Wait for it to finish before adding a device.'
          : '内容库更新正在进行，请等待完成后再添加设备',
        'error'
      )
      return
    }
    clearContentUpdateRun()
    await goToLogin('', undefined, true)
  }, [goToLogin, language, notify])

  const revertCandidateConfig = useCallback(async (): Promise<void> => {
    try {
      const result = await unwrap(window.pa.revertCandidateConfig())
      const cacheResult = await window.pa.getCache()
      applyCache(cacheResult.ok ? cacheResult.data : null)
      setCommitState({ status: 'idle', progress: 0 })
      await refreshRef.current()
      notify(
        result.clearedEdits > 0
          ? `已恢复到运行配置，清除 ${result.clearedEdits} 条本地待提交记录`
          : '已恢复到运行配置',
        'success'
      )
    } catch (error) {
      notify(messageOf(error), 'error')
      throw error
    }
  }, [applyCache, notify])

  const retryConnection = useCallback(
    async (): Promise<void> => {
      if (!session) return
      setConnecting(true)
      try {
        // The active client and its API key are still in main-process memory,
        // even when the user chose not to persist the key. Reuse that session
        // instead of requiring connectSaved (which only works with saved keys).
        const result = await refresh()
        const onlyAuthFailure =
          result.errors.length > 0 &&
          result.updated.length === 0 &&
          result.errors.some((error) => error.code === 'AUTH')
        if (onlyAuthFailure) {
          await goToLogin('API 密钥认证失败，请重新登录')
        }
      } finally {
        setConnecting(false)
      }
    },
    [session, refresh, goToLogin]
  )

  useEffect(() => {
    if (!session || !offline || connecting || uiMode !== 'native') return
    const delays = [5000, 10000, 20000, 30000, 60000]
    const delay = delays[Math.min(reconnectAttempt, delays.length - 1)]
    const timer = window.setTimeout(() => {
      setReconnectAttempt((value) => value + 1)
      void retryConnection()
    }, delay)
    return () => window.clearTimeout(timer)
  }, [session, offline, connecting, uiMode, reconnectAttempt, retryConnection])

  useEffect(() => {
    if (!offline) setReconnectAttempt(0)
  }, [offline, session?.id])

  useEffect(() => {
    const onOnline = (): void => {
      if (session && offline && !connecting && uiMode === 'native') {
        setReconnectAttempt((value) => value + 1)
        void retryConnection()
      }
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [session, offline, connecting, uiMode, retryConnection])

  const enterWebUi = useCallback(async (): Promise<void> => {
    if (!session) return
    try {
      if (window.localStorage.getItem('pa.webui.notice') !== '2') {
        const ok = await confirm({
          title: '切换到原版 Web UI',
          message: "内嵌设备 Web UI，与设备版本一致。",
          details: [
            "覆盖设备当前版本的全部 Web UI 页面。",
            "会话过期时，请在页面内用管理员账号登录；已保存的账号密码会自动填充。",
            "Web UI 会话与缓存按设备保存在本机，后续打开会更快。",
            "性能受原 Web UI 影响；慢链路建议使用原生界面。"
          ],
          confirmLabel: '切换并打开 Web UI'
        })
        if (!ok) return
        window.localStorage.setItem('pa.webui.notice', '2')
      }
      setWebUiStatus({ state: 'loading' })
      await unwrap(window.pa.showWebUi())
      setUiMode('webui')
    } catch (error) {
      setWebUiStatus({ state: 'hidden' })
      notify(messageOf(error), 'error')
    }
  }, [session, confirm, notify])

  const leaveWebUi = useCallback(async (): Promise<void> => {
    try {
      await unwrap(window.pa.hideWebUi())
    } catch {
      // Hide is best-effort; the native layout can still be restored.
    } finally {
      setUiMode('native')
    }
  }, [])

  const reloadWebUi = useCallback(async (): Promise<void> => {
    try {
      await unwrap(window.pa.reloadWebUi())
    } catch (error) {
      notify(messageOf(error), 'error')
    }
  }, [notify])

  const logout = useCallback(
    async (forget = false): Promise<void> => {
      if (commitRunningRef.current) {
        notify('提交任务正在进行，请等待完成后再退出登录', 'error')
        return
      }
      if (getContentUpdateRunSnapshot().running) {
        notify(
          language === 'en'
            ? 'A content library update is running. Wait for it to finish before logging out.'
            : '内容库更新正在进行，请等待完成后再退出登录',
          'error'
        )
        return
      }
      try {
        const result = await unwrap(window.pa.logout(forget))
        clearContentUpdateRun()
        setProfiles(result.profiles)
        setSession(null)
        applyCache(null)
        setOffline(false)
        setConnecting(false)
        setUiMode('native')
        setWebUiStatus({ state: 'hidden' })
        setAuthError('')
        setCommitState({ status: 'idle', progress: 0 })
        setRoute('dashboard')
        setIntent(null)
      } catch (error) {
        notify(messageOf(error), 'error')
      }
    },
    [applyCache, language, notify]
  )

  const updateSessionProfile = useCallback((profile: SessionProfile): void => {
    rememberProfile(profile)
  }, [rememberProfile])

  const updateProfileSettings = useCallback(
    async (patch: UpdateProfileRequest): Promise<void> => {
      const profile = await unwrap(window.pa.updateProfile(patch))
      rememberProfile(profile)
      const cache = await unwrap(window.pa.getCache())
      if (cache) applyCache(cache)
    },
    [rememberProfile, applyCache]
  )

  const forgetKey = useCallback(async (): Promise<void> => {
    if (!session) return
    const profile = await unwrap(window.pa.forgetKey())
    rememberProfile(profile)
  }, [rememberProfile, session])

  const removeCurrentDevice = useCallback(async (): Promise<void> => {
    const id = session?.id
    if (!id) return
    if (getContentUpdateRunSnapshot().running) {
      notify(
        language === 'en'
          ? 'A content library update is running. Wait for it to finish before removing this device.'
          : '内容库更新正在进行，请等待完成后再移除该设备',
        'error'
      )
      return
    }
    const result = await unwrap(window.pa.removeProfile(id))
    clearContentUpdateRun()
    setProfiles(result.profiles)
    setSession(null)
    applyCache(null)
    setOffline(false)
    setUiMode('native')
    setWebUiStatus({ state: 'hidden' })
    setAuthError('')
    setActiveProfileId(null)
    setRoute('dashboard')
    setIntent(null)
    setCommitState({ status: 'idle', progress: 0 })
  }, [session?.id, applyCache, language, notify])

  const clearLocalCache = useCallback(async (): Promise<void> => {
    const cache = await unwrap(window.pa.clearCache())
    applyCache(cache)
  }, [applyCache])

  const createRecord = useCallback(
    async (kind: CrudDatasetName, payload: unknown): Promise<DatasetUpdatedEvent> => {
      const event = await unwrap(window.pa.createRecord(kind, payload))
      applyEvent(event)
      await syncCacheMeta()
      bumpActivities()
      return event
    },
    [applyEvent, syncCacheMeta, bumpActivities]
  )

  const updateRecord = useCallback(
    async (kind: CrudDatasetName, originalName: string, payload: unknown): Promise<DatasetUpdatedEvent> => {
      const event = await unwrap(window.pa.updateRecord(kind, originalName, payload))
      applyEvent(event)
      await syncCacheMeta()
      bumpActivities()
      return event
    },
    [applyEvent, syncCacheMeta, bumpActivities]
  )

  const deleteRecord = useCallback(
    async (kind: CrudDatasetName, name: string): Promise<DatasetUpdatedEvent> => {
      const event = await unwrap(window.pa.deleteRecord(kind, name))
      applyEvent(event)
      await syncCacheMeta()
      bumpActivities()
      return event
    },
    [applyEvent, syncCacheMeta, bumpActivities]
  )

  const moveRule = useCallback(
    async (
      kind: 'securityRules' | 'natRules',
      name: string,
      where: 'before' | 'after' | 'top' | 'bottom',
      destination?: string
    ): Promise<DatasetUpdatedEvent> => {
      const event = await unwrap(window.pa.moveRule(kind, name, where, destination))
      applyEvent(event)
      await syncCacheMeta()
      bumpActivities()
      return event
    },
    [applyEvent, syncCacheMeta, bumpActivities]
  )

  const runCommit = useCallback(
    async (request?: CommitRequest): Promise<void> => {
      if (commitRunningRef.current) return
      commitRunningRef.current = true
      setCommitState({
        status: 'starting',
        progress: 0,
        message: '正在准备提交任务...',
        details: [],
        warnings: [],
        startedAt: new Date().toISOString()
      })
      try {
        const result = await unwrap(window.pa.commit(request))
        const status = result.message === '没有需要提交的更改' ? 'noop' : 'success'
        setCommitState((current) => ({
          ...current,
          status,
          jobId: result.jobId ?? current.jobId,
          progress: result.progress,
          message: result.message,
          resultMessage: result.message,
          details: result.details,
          warnings: result.warnings,
          finishedAt: new Date().toISOString()
        }))
        notify(result.message, status === 'noop' ? 'info' : 'success')
      } catch (error) {
        const details = error instanceof PaApiError ? error.details : undefined
        setCommitState((current) => ({
          ...current,
          status: 'error',
          message: messageOf(error),
          resultMessage: undefined,
          details: details ?? current.details,
          finishedAt: new Date().toISOString()
        }))
        notify(messageOf(error), 'error')
      } finally {
        commitRunningRef.current = false
        await syncCacheMeta()
        bumpActivities()
      }
    },
    [notify, syncCacheMeta, bumpActivities]
  )

  const navigate = useCallback((next: Route, nextIntent?: RouteIntent | null): void => {
    setRoute(next)
    setIntent(nextIntent ?? null)
  }, [])

  const clearIntent = useCallback((): void => {
    setIntent(null)
  }, [])

  const setUiStyle = useCallback((style: UiStyle): void => {
    setUiStyleState(style)
    try {
      window.localStorage.setItem('pa.uiStyle', style)
    } catch {
      // Local storage is optional; the style still applies for this session.
    }
  }, [])

  const setDefaultUiStyle = useCallback((style: UiStyle): void => {
    setDefaultUiStyleState(style)
    try {
      window.localStorage.setItem('pa.defaultUiStyle', style)
    } catch {
      // The preference still applies until the next launch in this session.
    }
  }, [])

  const setDashboardPrefs = useCallback((preferences: DashboardPreferences): void => {
    const normalized = normalizeDashboardPreferences(preferences)
    setDashboardPrefsState(normalized)
    saveDashboardPreferences(normalized)
  }, [])

  // Keep the JSX localization layer in sync before any UI is created this render.
  setActiveLanguage(language)

  useEffect(() => {
    document.body.dataset.uiStyle = uiStyle
  }, [uiStyle])

  useEffect(() => {
    document.documentElement.lang = language === 'en' ? 'en' : 'zh-CN'
    try {
      window.localStorage.setItem('pa.language', language)
    } catch {
      // Persisting the language is optional.
    }
  }, [language])

  const setLanguage = useCallback((next: Language): void => {
    setLanguageState(next === 'en' ? 'en' : 'zh-CN')
  }, [])

  if (booting) {
    return (
      <>
        <SplashScreen />
        <ToastViewport toasts={toasts} onDismiss={dismissToast} />
      </>
    )
  }

  if (!session) {
    return (
      <>
        <LoginScreen
          profiles={profiles}
          initialProfileId={activeProfileId}
          initialError={authError || undefined}
          onLogin={handleLogin}
          onLoginWithApiKey={handleLoginWithApiKey}
          onConnectSaved={handleConnectSaved}
          language={language}
          onLanguageChange={setLanguage}
        />
        <ToastViewport toasts={toasts} onDismiss={dismissToast} />
        <ConfirmDialog options={confirmOptions} onResolve={resolveConfirm} />
      </>
    )
  }

  if (uiMode === 'webui') {
    return (
      <>
        <WebUiMode
          session={session}
          status={webUiStatus}
          onBack={() => void leaveWebUi()}
          onReload={() => void reloadWebUi()}
        />
        <ToastViewport toasts={toasts} onDismiss={dismissToast} />
      </>
    )
  }

  const renderRoute = (): JSX.Element => {
    if (isWebUiRoute(route)) {
      return <WebUiConfigPage key={route} pageId={pageIdFromWebUiRoute(route)} />
    }
    const nativeMonitorLogType = monitorLogTypeFromRoute(route)
    if (nativeMonitorLogType) {
      return <LogsPage key={route} initialLogType={nativeMonitorLogType} />
    }
    switch (route) {
      case 'dashboard':
        return <DashboardPage />
      case 'acc':
        return <ApiToolsPage variant="acc" initialTab="reports" />
      case 'policies':
        return <SecurityPoliciesPage />
      case 'nat':
        return <NatPoliciesPage />
      case 'addresses':
        return <AddressesPage />
      case 'addressGroups':
        return <AddressGroupsPage />
      case 'services':
        return <ServicesPage />
      case 'serviceGroups':
        return <ServiceGroupsPage />
      case 'tags':
        return <TagsPage />
      case 'commit':
        return <CommitPage />
      case 'activity':
        return <ActivityPage />
      case 'api':
        return <ApiExplorerPage />
      case 'apiTools':
        return <ApiToolsPage />
      case 'ssh':
        return <SshPage />
      case 'settings':
        return <SettingsPage />
      case 'quickActions':
        return <QuickActionsPage />
      case 'applications':
        return <ConfigSectionPage key="applications" sectionId="applications" />
      case 'applicationGroups':
        return <ConfigSectionPage key="applicationGroups" sectionId="applicationGroups" />
      case 'externalLists':
        return <ConfigSectionPage key="externalLists" sectionId="externalLists" />
      case 'zones':
        return <ConfigSectionPage key="zones" sectionId="zones" />
      case 'ethernetInterfaces':
        return <ConfigSectionPage key="ethernetInterfaces" sectionId="ethernetInterfaces" />
      case 'loopbackInterfaces':
        return <ConfigSectionPage key="loopbackInterfaces" sectionId="loopbackInterfaces" />
      case 'tunnelInterfaces':
        return <ConfigSectionPage key="tunnelInterfaces" sectionId="tunnelInterfaces" />
      case 'virtualRouters':
        return <ConfigSectionPage key="virtualRouters" sectionId="virtualRouters" />
      case 'staticRoutes':
        return <ConfigSectionPage key="staticRoutes" sectionId="staticRoutes" />
      case 'deviceSettings':
        return <DeviceSettingsPage />
      case 'logs':
        return <LogsPage />
      case 'licenses':
        return <LicensesPage />
    }
    return <DashboardPage />
  }

  const renderClassicRoute = (): JSX.Element => {
    const monitorLogType = monitorLogTypeFromRoute(route)
    if (monitorLogType) {
      return <ClassicLogsPage key={route} logType={monitorLogType} />
    }
    if (route === 'addresses') {
      return <ClassicAddressesPage />
    }
    if (route === 'addressGroups') {
      return <ClassicAddressGroupsPage />
    }
    if (route === 'serviceGroups') {
      return <ClassicServiceGroupsPage />
    }
    if (route === 'licenses') {
      return <ClassicLicensesPage />
    }
    if (isWebUiRoute(route)) {
      const pageId = pageIdFromWebUiRoute(route)
      if (isClassicWebUiPage(pageId)) {
        return <ClassicWebUiConfigPage key={route} pageId={pageId} />
      }
      const page = findWebUiPage(pageId)
      if (page?.handling === 'config' && page.scopes && page.scopes.length > 0) {
        return <ClassicGenericWebUiPage key={route} pageId={pageId} />
      }
    }
    return renderRoute()
  }

  const contextValue: AppContextValue = {
    appVersion,
    session,
    snapshot,
    updatedAt,
    lastSync,
    offline,
    connecting,
    refreshing,
    route,
    uiStyle,
    defaultUiStyle,
    setUiStyle,
    setDefaultUiStyle,
    dashboardPrefs,
    setDashboardPrefs,
    language,
    setLanguage,
    intent,
    navigate,
    clearIntent,
    refresh,
    retryConnection,
    reconnectAttempt,
    enterWebUi,
    createRecord,
    updateRecord,
    deleteRecord,
    moveRule,
    pendingEdits,
    commitState,
    runCommit,
    revertCandidateConfig,
    notify,
    confirm,
    logout,
    profiles,
    switchDevice,
    addDevice,
    updateSessionProfile,
    updateProfileSettings,
    forgetKey,
    removeCurrentDevice,
    clearLocalCache,
    activitiesVersion,
    bumpActivities
  }

  return (
    <AppContext.Provider value={contextValue}>
      {uiStyle === 'panos' ? (
        <PanosShell>
          <CwBulkImportProvider>{renderClassicRoute()}</CwBulkImportProvider>
        </PanosShell>
      ) : (
        <AppShell>{renderRoute()}</AppShell>
      )}
      <UpdateCenter />
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
      <ConfirmDialog options={confirmOptions} onResolve={resolveConfirm} />
    </AppContext.Provider>
  )
}
