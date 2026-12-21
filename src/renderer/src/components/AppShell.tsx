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
  items: NavItem[]
}

type NavEntry = NavItem | NavSubgroup

interface NavGroup {
  id: string
  title: string
  entries: NavEntry[]
}

export const ROUTE_TITLES: Record<Route, string> = {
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
  logs: '日志查询',
  configSchema: '全部配置选项'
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
    {
      id: 'policies',
      title: '策略',
      entries: [
        {
          route: 'policies',
          label: '安全策略',
          icon: <ShieldCheck size={18} />,
          count: snapshot.securityRules.length
        },
        {
          route: 'nat',
          label: 'NAT 策略',
          icon: <Network size={18} />,
          count: snapshot.natRules.length
        }
      ]
    },
    {
      id: 'objects',
      title: '对象',
      entries: [
        {
          route: 'addresses',
          label: '地址',
          icon: <Map size={18} />,
          count: snapshot.addresses.length
        },
        {
          route: 'addressGroups',
          label: '地址组',
          icon: <Layers3 size={18} />,
          count: snapshot.addressGroups.length
        },
        {
          route: 'applications',
          label: '应用程序',
          icon: <AppWindow size={18} />
        },
        {
          route: 'applicationGroups',
          label: '应用程序组',
          icon: <Boxes size={18} />
        },
        {
          route: 'services',
          label: '服务',
          icon: <Server size={18} />,
          count: snapshot.services.length
        },
        {
          route: 'serviceGroups',
          label: '服务组',
          icon: <Boxes size={18} />,
          count: snapshot.serviceGroups.length
        },
        {
          route: 'tags',
          label: '标记',
          icon: <Tags size={18} />,
          count: snapshot.tags.length
        },
        {
          route: 'externalLists',
          label: '外部动态列表',
          icon: <Globe size={18} />
        }
      ]
    },
    {
      id: 'network',
      title: '网络',
      entries: [
        {
          id: 'network-interfaces',
          title: '接口',
          items: [
            {
              route: 'ethernetInterfaces',
              label: '以太网',
              icon: <Cable size={18} />
            },
            {
              route: 'loopbackInterfaces',
              label: '回环',
              icon: <RefreshCw size={18} />
            },
            {
              route: 'tunnelInterfaces',
              label: '隧道',
              icon: <Waypoints size={18} />
            }
          ]
        },
        {
          route: 'zones',
          label: '安全域',
          icon: <Network size={18} />
        },
        {
          id: 'network-routing',
          title: '路由',
          items: [
            {
              route: 'virtualRouters',
              label: '虚拟路由器',
              icon: <Router size={18} />
            },
            {
              route: 'staticRoutes',
              label: '静态路由',
              icon: <RouteIcon size={18} />
            }
          ]
        }
      ]
    },
    {
      id: 'device',
      title: '设备',
      entries: [
        {
          route: 'deviceSettings',
          label: '设备设置',
          icon: <Settings2 size={18} />
        }
      ]
    },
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
    },
    {
      id: 'all-config',
      title: '全部配置',
      entries: [
        {
          route: 'configSchema',
          label: '配置选项',
          icon: <Braces size={18} />
        }
      ]
    }
  ]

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
      const next = { ...previous }
      if (next[id]) delete next[id]
      else next[id] = true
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
    for (const group of groups) {
      for (const entry of group.entries) {
        if ('route' in entry) {
          if (entry.route === route) activeIds.push(group.id)
        } else if (entry.items.some((item) => item.route === route)) {
          activeIds.push(group.id, entry.id)
        }
      }
    }
    if (!activeIds.length) return
    setCollapsedGroups((previous) => {
      if (!activeIds.some((id) => previous[id])) return previous
      const next = { ...previous }
      for (const id of activeIds) delete next[id]
      try {
        window.localStorage.setItem('pa.nav.collapsed', JSON.stringify(next))
      } catch {
        // Ignore storage failures.
      }
      return next
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route])

  useEffect(() => {
    document.title = `PA Console · ${translateText(ROUTE_TITLES[route])}`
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
            const groupCollapsed = Boolean(collapsedGroups[group.id])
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
                    {group.entries.map((entry) => {
                      if ('route' in entry) return renderNavItem(entry)
                      const subgroup = entry
                      const subgroupCollapsed = Boolean(collapsedGroups[subgroup.id])
                      return (
                        <div
                          className={`nav-subgroup ${subgroupCollapsed ? 'is-collapsed' : ''}`}
                          key={subgroup.id}
                        >
                          <button
                            type="button"
                            className="nav-subgroup-title"
                            aria-expanded={!subgroupCollapsed}
                            onClick={() => toggleGroup(subgroup.id)}
                          >
                            <span>{subgroup.title}</span>
                            {subgroupCollapsed ? (
                              <ChevronRight size={11} />
                            ) : (
                              <ChevronDown size={11} />
                            )}
                          </button>
                          {!subgroupCollapsed ? (
                            <div className="nav-subgroup-body">
                              {subgroup.items.map((item) => renderNavItem(item))}
                            </div>
                          ) : null}
                        </div>
                      )
                    })}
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
