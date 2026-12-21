import type { JSX, ReactNode } from 'react'
import { useEffect, useState } from 'react'
import {
  Activity,
  AppWindow,
  Boxes,
  Braces,
  Cable,
  ChevronDown,
  ChevronRight,
  CloudUpload,
  ExternalLink,
  FileSearch,
  Globe,
  History,
  Layers3,
  LayoutDashboard,
  Map,
  Network,
  PanelsTopLeft,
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
  Wrench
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
import mark from '../assets/images/panw-mark.png'

interface NavItem {
  route: Route
  label: string
  icon: JSX.Element
  count?: number
  accent?: 'commit'
}

interface NavSubgroup {
  id: string
  title: string
  entries: NavEntry[]
}

type NavEntry = NavItem | NavSubgroup

interface NavGroup {
  id: string
  title: string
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
  ssh: 'SSH 终端',
  settings: 'PA Console 设置',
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
  logs: '日志查询'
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
    retryConnection,
    reconnectAttempt,
    enterWebUi,
    setUiStyle,
    lastSync
  } = useApp()

  const webUiNavGroups = getMappedWebUiNavigationGroups()
  const webUiIcon = (id: string): JSX.Element => {
    if (id.startsWith('policies')) return <ShieldCheck size={18} />
    if (id.startsWith('objects')) return <Boxes size={18} />
    if (id.startsWith('network')) return <Network size={18} />
    if (id.startsWith('device')) return <Server size={18} />
    return <Braces size={18} />
  }
  const mapWebUiNodes = (nodes: WebUiNavNode[], depth: number): NavEntry[] =>
    nodes.map((node): NavEntry => {
      if (node.route) {
        return {
          route: node.route,
          label: language === 'en' ? node.title : node.titleZh,
          icon: webUiIcon(node.id)
        }
      }
      return {
        id: `webui-sub-${node.id.replace(/[^a-zA-Z0-9]+/g, '-')}`,
        title: language === 'en' ? node.title : node.titleZh,
        entries: mapWebUiNodes(node.children, depth + 1)
      }
    })

  const groups: NavGroup[] = [
    {
      id: 'dashboard',
      title: '仪表盘',
      entries: [
        { route: 'dashboard', label: '设备概览', icon: <LayoutDashboard size={18} /> }
      ]
    },
    {
      id: 'monitor',
      title: '监视器',
      entries: [
        { route: 'acc', label: 'ACC', icon: <Activity size={18} /> },
        { route: 'logs', label: '日志查询', icon: <FileSearch size={18} /> }
      ]
    },
    ...webUiNavGroups.map((group): NavGroup => ({
      id: `webui-${group.id}`,
      title: language === 'en' ? group.title : group.titleZh,
      entries: mapWebUiNodes(group.nodes, 0)
    })),
    {
      id: 'tools',
      title: '工具',
      entries: [
        { route: 'ssh', label: 'SSH 终端', icon: <Terminal size={18} /> },
        { route: 'api', label: 'API 工作台', icon: <SquareTerminal size={18} /> },
        { route: 'apiTools', label: 'API 工具', icon: <Wrench size={18} /> }
      ]
    },
    {
      id: 'console',
      title: 'PA Console',
      entries: [
        {
          route: 'commit',
          label: '提交变更',
          icon: <CloudUpload size={18} />,
          count: pendingEdits.length,
          accent: 'commit'
        },
        { route: 'activity', label: '操作记录', icon: <History size={18} /> },
        { route: 'settings', label: 'PA Console 设置', icon: <Settings size={18} /> }
      ]
    }
  ]

  const isGroupCollapsed = (id: string): boolean =>
    collapsedGroups[id] ?? id.startsWith('webui-')

  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    try {
      const raw = window.localStorage.getItem('pa.nav.collapsed')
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
      const current = previous[id] ?? id.startsWith('webui-')
      const next = { ...previous, [id]: !current }
      try {
        window.localStorage.setItem('pa.nav.collapsed', JSON.stringify(next))
      } catch {
        // Navigation still works when storage is unavailable.
      }
      return next
    })
  }

  useEffect(() => {
    const activeIds: string[] = []
    const visit = (entries: NavEntry[], chain: string[]): void => {
      for (const entry of entries) {
        if ('route' in entry) {
          if (entry.route === route) activeIds.push(...chain)
        } else {
          visit(entry.entries, [...chain, entry.id])
        }
      }
    }
    for (const group of groups) visit(group.entries, [group.id])
    if (!activeIds.length) return
    setCollapsedGroups((previous) => {
      if (activeIds.every((id) => previous[id] === false)) return previous
      const next = { ...previous }
      for (const id of activeIds) next[id] = false
      try {
        window.localStorage.setItem('pa.nav.collapsed', JSON.stringify(next))
      } catch {
        // Ignore storage failures.
      }
      return next
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, webUiNavGroups.length])

  useEffect(() => {
    const webUiPage = findWebUiPageByRoute(route)
    const title = webUiPage
      ? language === 'en'
        ? webUiPage.title
        : webUiPage.titleZh
      : translateText(ROUTE_TITLES[route] ?? '')
    document.title = `PA Console · ${title}`
  }, [route, language])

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
    if ('route' in entry) return renderNavItem(entry)
    const collapsed = isGroupCollapsed(entry.id)
    return (
      <div
        className={`nav-subgroup nav-depth-${Math.min(depth, 4)} ${collapsed ? 'is-collapsed' : ''}`}
        key={entry.id}
      >
        <button
          type="button"
          className="nav-subgroup-title"
          aria-expanded={!collapsed}
          onClick={() => toggleGroup(entry.id)}
        >
          <span>{entry.title}</span>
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
          <img src={mark} alt="" className="brand-mark" />
          <div>
            <div className="brand-name">PA Console</div>
            <div className="brand-sub">PAN-OS desktop</div>
          </div>
        </div>

        <nav className="nav" aria-label="主导航">
          {groups.map((group) => {
            const groupCollapsed = isGroupCollapsed(group.id)
            return (
              <div className={`nav-group ${groupCollapsed ? 'is-collapsed' : ''}`} key={group.id}>
                <button
                  type="button"
                  className="nav-group-title"
                  aria-expanded={!groupCollapsed}
                  onClick={() => toggleGroup(group.id)}
                >
                  <span>{group.title}</span>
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
          <div className="device-mini">
            <div className="device-mini-icon">
              <Activity size={16} />
            </div>
            <div className="device-mini-text">
              <strong title={session.label}>{session.label}</strong>
              <span title={`${session.host}:${session.port}`}>
                {session.host}:{session.port}
              </span>
            </div>
          </div>
          <button type="button" className="sidebar-logout" onClick={() => void logout()}>
            <span>退出登录</span>
            <span className="logout-arrow">→</span>
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="topbar-device">
            <div className="topbar-device-mark">
              <ShieldCheck size={18} />
            </div>
            <div>
              <div className="topbar-device-name">{snapshot.info?.hostname || session.label}</div>
              <div className="topbar-device-meta">
                {session.host}
                {snapshot.info?.swVersion ? ` · PAN-OS ${snapshot.info.swVersion}` : ''}
              </div>
            </div>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="topbar-style-button"
              title="切换到经典风格"
              onClick={() => setUiStyle('panos')}
            >
              <PanelsTopLeft size={17} />
              <span>经典风格</span>
            </button>
            <button
              type="button"
              className="topbar-webui-button"
              title="打开原版 Web UI"
              onClick={() => void enterWebUi()}
            >
              <ExternalLink size={17} />
              <span>原版 Web UI</span>
            </button>
            <div
              className={`connection-pill ${offline ? 'is-offline' : connecting ? 'is-connecting' : 'is-online'}`}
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
              <span className="connection-time">{timeAgo(lastSync)}</span>
            </div>
            <button
              type="button"
              className="topbar-icon-button"
              title="刷新全部数据"
              aria-label="刷新全部数据"
              onClick={() => void refresh()}
              disabled={refreshing}
            >
              <RefreshCw size={18} className={refreshing ? 'spin' : ''} />
            </button>
            <button
              type="button"
              className="topbar-commit-button"
              onClick={() => navigate('commit')}
            >
              <CloudUpload size={17} />
              <span>提交</span>
              {pendingEdits.length > 0 ? (
                <span className="topbar-commit-count">{pendingEdits.length}</span>
              ) : null}
            </button>
          </div>
        </header>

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

        <main className="content-scroll">{children}</main>
      </div>
    </div>
  )
}
