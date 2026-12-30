import type { CSSProperties, JSX, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  AppWindow,
  Boxes,
  Braces,
  Cable,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsUp,
  CloudUpload,
  ExternalLink,
  FileSearch,
  FolderTree,
  Globe,
  History,
  Layers3,
  LayoutDashboard,
  LogOut,
  Map,
  Network,
  PanelsTopLeft,
  Plus,
  RefreshCw,
  Route as RouteIcon,
  Router,
  Server,
  Settings,
  Settings2,
  ShieldCheck,
  SquareTerminal,
  Tags,
  Terminal,
  Waypoints,
  WifiOff,
  Wrench,
  Zap
} from 'lucide-react'
import type { Route } from '../lib/app-context'
import { useApp } from '../lib/app-context'
import { timeAgo } from '../lib/format'
import { translateText } from '../lib/i18n'
import {
  findWebUiPageByRoute,
  getMappedWebUiNavigationGroups,
  type WebUiNavNode
} from '../lib/webuiConfig'
import { getNativeWebUiPageIcon } from '../lib/webuiPageIcons'
import appLogo from '../assets/images/app-logo.png'
import { NativeBulkImportProvider } from '../pages/NativeBulkImportProvider'

interface NavItem {
  route: Route
  label: string
  icon: JSX.Element
  count?: number
  accent?: 'commit'
}

interface NavAction {
  key: string
  label: string
  icon: JSX.Element
  onSelect: () => void
}

interface NavSubgroup {
  id: string
  title: string
  icon: JSX.Element
  entries: NavEntry[]
}

type NavEntry = NavItem | NavAction | NavSubgroup

function isNavItem(entry: NavEntry): entry is NavItem {
  return 'route' in entry
}

function isNavAction(entry: NavEntry): entry is NavAction {
  return 'onSelect' in entry
}

function isNavSubgroup(entry: NavEntry): entry is NavSubgroup {
  return 'entries' in entry
}

function findTrailInEntries(entries: NavEntry[], target: Route): NavEntry[] | null {
  for (const entry of entries) {
    if (isNavItem(entry)) {
      if (entry.route === target) return [entry]
      continue
    }
    if (isNavAction(entry)) continue
    const nested = findTrailInEntries(entry.entries, target)
    if (nested) return [entry, ...nested]
  }
  return null
}

function findNavTrail(
  groups: NavGroup[],
  target: Route
): { group: NavGroup; path: NavEntry[] } | null {
  for (const group of groups) {
    const path = findTrailInEntries(group.entries, target)
    if (path) return { group, path }
  }
  return null
}

interface NavGroup {
  id: string
  title: string
  icon: JSX.Element
  entries: NavEntry[]
}

export const ROUTE_TITLES: Partial<Record<Route, string>> = {
  dashboard: '设备概览',
  acc: 'ACC',
  policies: '安全策略',
  nat: 'NAT 策略',
  addresses: '地址',
  addressGroups: '地址组',
  services: '服务',
  serviceGroups: '服务组',
  tags: '标记',
  commit: '提交变更',
  activity: '操作记录',
  api: 'API 工作台',
  apiTools: 'API 工具',
  ssh: '终端',
  settings: 'PA Desktop Console 设置',
  quickActions: '快捷操作',
  applications: '应用程序',
  applicationGroups: '应用程序组',
  externalLists: '外部动态列表',
  zones: '安全域',
  ethernetInterfaces: '以太网接口',
  loopbackInterfaces: '回环接口',
  tunnelInterfaces: '隧道接口',
  virtualRouters: '虚拟路由器',
  staticRoutes: '静态路由',
  deviceSettings: '设备设置',
  logs: '日志查询',
  licenses: '许可证'
}

export function AppShell({ children }: { children: ReactNode }): JSX.Element {
  const {
    language,
    session,
    snapshot,
    route,
    navigate,
    refresh,
    refreshing,
    offline,
    connecting,
    pendingEdits,
    logout,
    profiles,
    switchDevice,
    addDevice,
    retryConnection,
    reconnectAttempt,
    enterWebUi,
    setUiStyle,
    lastSync
  } = useApp()

  const webUiNavGroups = getMappedWebUiNavigationGroups()
  const groupIconFor = (id: string): JSX.Element => {
    if (id === 'policies') return <ShieldCheck size={16} />
    if (id === 'objects') return <Boxes size={16} />
    if (id === 'network') return <Network size={16} />
    if (id === 'device') return <Server size={16} />
    return <FolderTree size={16} />
  }
  const subgroupIconFor = (node: WebUiNavNode): JSX.Element => {
    if (node.id === 'objects/security-profiles') return <ShieldCheck size={18} />
    if (node.id === 'objects/custom-objects') return <Boxes size={18} />
    if (node.id.startsWith('objects/global-protect')) return <Globe size={18} />
    if (node.id.startsWith('objects/decryption')) return <ShieldCheck size={18} />
    if (node.id.startsWith('objects/sdwan')) return <Waypoints size={18} />
    if (node.id === 'network/routing') return <RouteIcon size={18} />
    if (node.id === 'network/routing/routing-profiles') return <Router size={18} />
    if (node.id.startsWith('network/global-protect')) return <Globe size={18} />
    if (node.id === 'network/network-profiles') return <Layers3 size={18} />
    if (node.id.startsWith('device/iot-security')) return <Network size={18} />
    if (node.id.startsWith('device/certificate-management')) return <ShieldCheck size={18} />
    if (node.id.startsWith('device/server-profile')) return <Server size={18} />
    if (node.id.startsWith('device/local-user-database')) return <Settings2 size={18} />
    return <FolderTree size={18} />
  }
  const mapWebUiNodes = (nodes: WebUiNavNode[]): NavEntry[] =>
    nodes.map((node): NavEntry => {
      if (node.route) {
        const PageIcon = getNativeWebUiPageIcon(node.id)
        return {
          route: node.route,
          label: language === 'en' ? node.title : node.titleZh,
          icon: <PageIcon size={18} />
        }
      }
      return {
        id: `webui-sub-${node.id.replace(/[^a-zA-Z0-9]+/g, '-')}`,
        title: language === 'en' ? node.title : node.titleZh,
        icon: subgroupIconFor(node),
        entries: mapWebUiNodes(node.children)
      }
    })

  const groups: NavGroup[] = [
    {
      id: 'dashboard',
      title: '仪表盘',
      icon: <LayoutDashboard size={16} />,
      entries: [
        { route: 'dashboard', label: '设备概览', icon: <LayoutDashboard size={18} /> }
      ]
    },
    {
      id: 'monitor',
      title: '监视器',
      icon: <Activity size={16} />,
      entries: [
        { route: 'acc', label: 'ACC', icon: <Activity size={18} /> },
        { route: 'logs', label: '日志查询', icon: <FileSearch size={18} /> }
      ]
    },
    ...webUiNavGroups.map((group): NavGroup => ({
      id: `webui-${group.id}`,
      title: language === 'en' ? group.title : group.titleZh,
      icon: groupIconFor(group.id),
      entries: group.id === 'device'
        ? [
            ...mapWebUiNodes(group.nodes),
            {
              route: 'licenses',
              label: language === 'en' ? 'Licenses' : '许可证',
              icon: <ShieldCheck size={18} />
            }
          ]
        : mapWebUiNodes(group.nodes)
    })),
    {
      id: 'tools',
      title: '工具',
      icon: <Wrench size={16} />,
      entries: [
        {
          route: 'quickActions',
          label: language === 'en' ? 'Quick Actions' : '快捷操作',
          icon: <Zap size={18} />
        },
        { route: 'ssh', label: '终端', icon: <Terminal size={18} /> },
        {
          key: 'original-webui',
          label: '原版 Web UI',
          icon: <ExternalLink size={18} />,
          onSelect: () => void enterWebUi()
        },
        { route: 'api', label: 'API 工作台', icon: <SquareTerminal size={18} /> },
        { route: 'apiTools', label: 'API 工具', icon: <Wrench size={18} /> }
      ]
    },
    {
      id: 'console',
      title: 'PA Desktop Console',
      icon: <Settings2 size={16} />,
      entries: [
        {
          route: 'commit',
          label: '提交变更',
          icon: <CloudUpload size={18} />,
          count: pendingEdits.length,
          accent: 'commit'
        },
        { route: 'activity', label: '操作记录', icon: <History size={18} /> },
        { route: 'settings', label: 'PA Desktop Console 设置', icon: <Settings size={18} /> }
      ]
    }
  ]

  const isGroupCollapsed = (id: string): boolean => collapsedGroups[id] ?? true

  const [deviceMenuOpen, setDeviceMenuOpen] = useState(false)
  const [switchingProfileId, setSwitchingProfileId] = useState<string | null>(null)
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    try {
      const raw = window.localStorage.getItem('pa.nav.collapsed.v3')
      const parsed = raw ? (JSON.parse(raw) as unknown) : null
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, boolean>)
        : {}
    } catch {
      return {}
    }
  })

  const toggleGroup = (id: string): void => {
    setCollapsedGroups((previous) => {
      const current = previous[id] ?? true
      const next = { ...previous, [id]: !current }
      try {
        window.localStorage.setItem('pa.nav.collapsed.v3', JSON.stringify(next))
      } catch {
        // Navigation still works when storage is unavailable.
      }
      return next
    })
  }

  const collapseAllGroups = (): void => {
    const ids = new Set<string>()
    const collect = (entries: NavEntry[]): void => {
      for (const entry of entries) {
        if (!isNavSubgroup(entry)) continue
        ids.add(entry.id)
        collect(entry.entries)
      }
    }
    for (const group of groups) {
      ids.add(group.id)
      collect(group.entries)
    }
    const next: Record<string, boolean> = {}
    for (const id of ids) next[id] = true
    setCollapsedGroups(next)
    try {
      window.localStorage.setItem('pa.nav.collapsed.v3', JSON.stringify(next))
    } catch {
      // Navigation still works when storage is unavailable.
    }
  }

  useEffect(() => {
    const webUiPage = findWebUiPageByRoute(route)
    const title = webUiPage
      ? language === 'en'
        ? webUiPage.title
        : webUiPage.titleZh
      : translateText(ROUTE_TITLES[route] ?? '')
    document.title = `PA Desktop Console · ${title}`
  }, [route, language])

  const [routeHistory, setRouteHistory] = useState<Route[]>([])
  const previousRouteRef = useRef<Route>(route)
  const skipHistoryRef = useRef(false)

  useEffect(() => {
    if (skipHistoryRef.current) {
      skipHistoryRef.current = false
      previousRouteRef.current = route
      return
    }
    if (previousRouteRef.current !== route) {
      const previous = previousRouteRef.current
      setRouteHistory((items) => [...items, previous].slice(-25))
      previousRouteRef.current = route
    }
  }, [route])

  const goBack = (): void => {
    const previous = routeHistory[routeHistory.length - 1]
    if (previous === undefined) return
    skipHistoryRef.current = true
    setRouteHistory((items) => items.slice(0, -1))
    navigate(previous)
  }

  useEffect(() => {
    const trail = findNavTrail(groups, route)
    if (!trail) return
    const ids = [
      trail.group.id,
      ...trail.path.filter(isNavSubgroup).map((entry) => entry.id)
    ]
    setCollapsedGroups((previous) => {
      let changed = false
      const next = { ...previous }
      for (const id of ids) {
        if (next[id] !== false) {
          next[id] = false
          changed = true
        }
      }
      if (!changed) return previous
      try {
        window.localStorage.setItem('pa.nav.collapsed.v3', JSON.stringify(next))
      } catch {
        // Navigation still works when storage is unavailable.
      }
      return next
    })
  }, [route, language])

  const navTrail = findNavTrail(groups, route)
  const activeAncestorIds = new Set<string>()
  if (navTrail) {
    activeAncestorIds.add(navTrail.group.id)
    for (const entry of navTrail.path) {
      if (isNavSubgroup(entry)) activeAncestorIds.add(entry.id)
    }
  }
  const breadcrumbEntries: Array<{
    key: string
    kind: 'group' | 'subgroup' | 'page'
    label: string
    icon: JSX.Element
  }> = []
  if (navTrail) {
    breadcrumbEntries.push({
      key: `group-${navTrail.group.id}`,
      kind: 'group',
      label: navTrail.group.title,
      icon: navTrail.group.icon
    })
    for (const entry of navTrail.path) {
      if (isNavItem(entry)) {
        breadcrumbEntries.push({
          key: `page-${entry.route}`,
          kind: 'page',
          label: entry.label,
          icon: entry.icon
        })
      } else if (isNavSubgroup(entry)) {
        breadcrumbEntries.push({
          key: `subgroup-${entry.id}`,
          kind: 'subgroup',
          label: entry.title,
          icon: entry.icon
        })
      }
    }
  }

  const renderNavItem = (item: NavItem): JSX.Element => {
    const active = route === item.route
    return (
      <button
        type="button"
        key={item.route}
        className={`nav-item ${active ? 'is-active' : ''}`}
        onClick={() => navigate(item.route)}
        aria-current={active ? 'page' : undefined}
      >
        <span className="nav-icon">{item.icon}</span>
        <span className="nav-label">{item.label}</span>
        {typeof item.count === 'number' && item.count > 0 ? (
          <span className={`nav-count ${item.accent === 'commit' ? 'nav-count-pending' : ''}`}>
            {item.count > 999 ? '999+' : item.count}
          </span>
        ) : null}
      </button>
    )
  }

  const renderEntry = (entry: NavEntry, depth: number): JSX.Element => {
    if (isNavItem(entry)) return renderNavItem(entry)
    if (isNavAction(entry)) {
      return (
        <button
          type="button"
          key={entry.key}
          className="nav-item"
          onClick={entry.onSelect}
        >
          <span className="nav-icon">{entry.icon}</span>
          <span className="nav-label">{entry.label}</span>
        </button>
      )
    }
    const collapsed = isGroupCollapsed(entry.id)
    return (
      <div
        className={`nav-subgroup nav-depth-${Math.min(depth, 4)} ${collapsed ? 'is-collapsed' : ''}`}
        key={entry.id}
        style={{ '--nav-depth': depth } as CSSProperties}
      >
        <button
          type="button"
          className={`nav-subgroup-title ${activeAncestorIds.has(entry.id) ? 'is-active-path' : ''}`}
          aria-expanded={!collapsed}
          onClick={() => toggleGroup(entry.id)}
        >
          <span className="nav-subgroup-title-main">
            <span className="nav-icon" aria-hidden="true">{entry.icon}</span>
            <span className="nav-subgroup-label">{entry.title}</span>
          </span>
          {collapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
        </button>
        {!collapsed ? (
          <div className="nav-subgroup-body">
            {entry.entries.map((child) => renderEntry(child, depth + 1))}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <img src={appLogo} alt="" className="brand-logo" />
          <div className="brand-copy">
            <div className="brand-name">PDC</div>
            <div className="brand-sub">PA Desktop Console</div>
          </div>
          <button
            type="button"
            className="sidebar-collapse-all"
            title="一键收起全部菜单"
            aria-label="一键收起全部菜单"
            onClick={collapseAllGroups}
          >
            <ChevronsUp size={13} />
            <span>收起</span>
          </button>
        </div>

        <nav className="nav" aria-label="主导航">
          {groups.map((group) => {
            const groupCollapsed = isGroupCollapsed(group.id)
            return (
              <div className={`nav-group ${groupCollapsed ? 'is-collapsed' : ''}`} key={group.id}>
                <button
                  type="button"
                  className={`nav-group-title ${activeAncestorIds.has(group.id) ? 'is-active-path' : ''}`}
                  aria-expanded={!groupCollapsed}
                  onClick={() => toggleGroup(group.id)}
                >
                  <span className="nav-group-title-main">
                    <span className="nav-group-title-icon" aria-hidden="true">{group.icon}</span>
                    <span>{group.title}</span>
                  </span>
                  {groupCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                </button>
                {!groupCollapsed ? (
                  <div className="nav-group-body">
                    {group.entries.map((entry) => renderEntry(entry, 0))}
                  </div>
                ) : null}
              </div>
            )
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-quickbar">
            <button
              type="button"
              className="sidebar-mode-button"
              title="切换到经典风格"
              onClick={() => setUiStyle('panos')}
            >
              <PanelsTopLeft size={15} />
              <span>经典风格</span>
            </button>
            <button
              type="button"
              className="sidebar-icon-button"
              title="刷新全部数据"
              aria-label="刷新全部数据"
              onClick={() => void refresh()}
              disabled={refreshing}
            >
              <RefreshCw size={15} className={refreshing ? 'spin' : ''} />
            </button>
          </div>
          <div
            className={`sidebar-connection ${offline ? 'is-offline' : connecting ? 'is-connecting' : 'is-online'}`}
            title={
              offline
                ? '当前显示本地缓存，设备不可达'
                : connecting
                  ? '正在验证与设备的连接'
                  : `上次同步：${timeAgo(lastSync)}`
            }
          >
            <span className="connection-dot" />
            <span>{offline ? '离线' : connecting ? '连接中' : '已连接'}</span>
            <span className="sidebar-connection-time">{lastSync ? timeAgo(lastSync) : ''}</span>
          </div>
          {deviceMenuOpen ? (
            <button
              type="button"
              className="device-menu-backdrop"
              aria-label="关闭设备菜单"
              onClick={() => setDeviceMenuOpen(false)}
            />
          ) : null}
          <div className="device-switcher">
            <button
              type="button"
              className={`device-mini device-switch-button ${deviceMenuOpen ? 'is-open' : ''}`}
              title="切换设备"
              aria-haspopup="menu"
              aria-expanded={deviceMenuOpen}
              onClick={() => setDeviceMenuOpen((open) => !open)}
            >
              <span className="device-mini-icon">
                <Server size={16} />
              </span>
              <span className="device-mini-text">
                <strong title={session.label}>{session.label}</strong>
                <span title={`${session.host}:${session.port}`}>
                  {session.host}:{session.port}
                </span>
              </span>
              <ChevronUp size={14} className={`device-switch-chevron ${deviceMenuOpen ? 'is-open' : ''}`} />
            </button>
            {deviceMenuOpen ? (
              <div className="device-menu" role="menu" aria-label="设备切换">
                <div className="device-menu-heading">
                  <span>已保存设备</span>
                  <span>{profiles.length}</span>
                </div>
                <div className="device-menu-list">
                  {(profiles.some((profile) => profile.id === session.id)
                    ? profiles
                    : [session, ...profiles]
                  ).map((profile) => {
                    const current = profile.id === session.id
                    const canSwitch = profile.hasSavedKey || current
                    const switching = switchingProfileId === profile.id
                    return (
                      <button
                        key={profile.id}
                        type="button"
                        role="menuitem"
                        className={`device-menu-item ${current ? 'is-current' : ''}`}
                        disabled={!canSwitch || switchingProfileId !== null}
                        aria-current={current ? 'true' : undefined}
                        title={
                          profile.hasSavedKey
                            ? `${profile.host}:${profile.port}`
                            : current
                              ? `${profile.host}:${profile.port}`
                              : '未保存 API 密钥，需重新登录'
                        }
                        onClick={() => {
                          if (current) {
                            setDeviceMenuOpen(false)
                            return
                          }
                          if (!canSwitch || switchingProfileId !== null) return
                          setSwitchingProfileId(profile.id)
                          void switchDevice(profile.id).finally(() => {
                            setSwitchingProfileId(null)
                            setDeviceMenuOpen(false)
                          })
                        }}
                      >
                        <span className="device-menu-item-icon">
                          {switching ? (
                            <RefreshCw size={14} className="spin" />
                          ) : current ? (
                            <Check size={14} />
                          ) : (
                            <Server size={14} />
                          )}
                        </span>
                        <span className="device-menu-item-copy">
                          <strong>{profile.label}</strong>
                          <span>
                            {profile.host}:{profile.port}
                            {profile.username ? ` · ${profile.username}` : ''}
                          </span>
                        </span>
                        {current ? (
                          <span className="device-menu-tag">当前</span>
                        ) : !profile.hasSavedKey ? (
                          <span className="device-menu-tag is-warning">需密钥</span>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
                <div className="device-menu-actions">
                  <button
                    type="button"
                    role="menuitem"
                    className="device-menu-action"
                    onClick={() => {
                      setDeviceMenuOpen(false)
                      void addDevice()
                    }}
                  >
                    <Plus size={14} />
                    <span>添加设备</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="device-menu-action"
                    onClick={() => {
                      setDeviceMenuOpen(false)
                      void logout()
                    }}
                  >
                    <LogOut size={14} />
                    <span>退出登录</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </aside>

      <div className="app-main">
        {offline ? (
          <div className="offline-banner" role="status">
            <div>
              <WifiOff size={16} />
              <span>
                无法连接设备，当前显示上次同步的本地缓存。
                {connecting
                  ? '正在尝试重新连接...'
                  : reconnectAttempt > 0
                    ? `自动重试中（第 ${reconnectAttempt} 次）`
                    : '将自动重连'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void retryConnection()}
              disabled={connecting}
            >
              {connecting ? '重连中...' : '立即重试'}
            </button>
          </div>
        ) : null}

        <main className="content-scroll">
          {breadcrumbEntries.length > 0 || routeHistory.length > 0 ? (
            <nav className="nav-context" aria-label="当前菜单位置">
              {routeHistory.length > 0 ? (
                <button
                  type="button"
                  className="nav-back-button"
                  onClick={goBack}
                  title="返回上一页"
                >
                  <ChevronLeft size={15} />
                  <span>返回</span>
                </button>
              ) : null}
              <div className="nav-breadcrumbs">
                {breadcrumbEntries.map((crumb, index) => {
                  const current = index === breadcrumbEntries.length - 1
                  return (
                    <span
                      className={`nav-breadcrumb nav-breadcrumb-${crumb.kind} ${current ? 'is-current' : ''}`}
                      key={crumb.key}
                    >
                      {index > 0 ? (
                        <ChevronRight size={12} className="nav-breadcrumb-sep" aria-hidden="true" />
                      ) : null}
                      <span className="nav-breadcrumb-icon" aria-hidden="true">{crumb.icon}</span>
                      <span className="nav-breadcrumb-label">{crumb.label}</span>
                    </span>
                  )
                })}
              </div>
            </nav>
          ) : null}
          <NativeBulkImportProvider>{children}</NativeBulkImportProvider>
        </main>
      </div>
    </div>
  )
}
