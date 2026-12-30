import type { JSX, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import type { Language } from '@shared/types'
import {
  AppWindow,
  Boxes,
  Cable,
  Check,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  ExternalLink,
  FileText,
  Globe,
  History,
  Languages,
  Layers3,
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
  Braces,
  Tags,
  Terminal,
  Waypoints,
  WifiOff,
  Wrench,
  Zap
} from 'lucide-react'
import type { Route } from '../lib/app-context'
import { monitorLogTypeFromRoute, useApp } from '../lib/app-context'
import { PolicyOptimizerPanel } from './PolicyOptimizerPanel'
import { isSupportedPanosVersion } from '../lib/panosVersion'
import { timeAgo } from '../lib/format'
import { translateText } from '../lib/i18n'
import { ROUTE_TITLES } from './AppShell'
import { findWebUiPageByRoute, getMappedWebUiNavigationGroups, type WebUiNavNode } from '../lib/webuiConfig'
import {
  getMonitorLogMenuIconUrl,
  getMonitorLogsGroupIconUrl,
  getWebUiMenuIconUrl
} from '../lib/webuiPageIcons'
import { CLASSIC_MONITOR_LOG_MENU, classicLogMenuEntry } from '@shared/classicLogs'
import appLogo from '../assets/images/app-logo.png'

interface SidebarItem {
  route: Route
  zh: string
  en: string
  icon: JSX.Element
  group?: { id: string; zh: string; en: string }
}

interface ClassicSection {
  key: string
  label: string
  routes: Route[]
  defaultRoute: Route
  items?: SidebarItem[]
}

const TOOL_ROUTES: Route[] = ['quickActions', 'api', 'apiTools', 'ssh', 'commit', 'activity', 'settings']

interface PanosToolItem {
  key: string
  route?: Route
  zh: string
  en: string
  icon: JSX.Element
  onSelect?: () => void
}

export function PanosShell({ children }: { children: ReactNode }): JSX.Element {
  const {
    language,
    setLanguage,
    appVersion,
    session,
    snapshot,
    route,
    navigate,
    refresh,
    refreshing,
    offline,
    connecting,
    lastSync,
    pendingEdits,
    retryConnection,
    reconnectAttempt,
    enterWebUi,
    setUiStyle,
    profiles,
    switchDevice,
    addDevice,
    logout
  } = useApp()
  const [toolsOpen, setToolsOpen] = useState(false)
  const toolsRef = useRef<HTMLDivElement>(null)
  const [deviceMenuOpen, setDeviceMenuOpen] = useState(false)
  const [switchingProfileId, setSwitchingProfileId] = useState<string | null>(null)
  const deviceRef = useRef<HTMLDivElement>(null)
  const [langOpen, setLangOpen] = useState(false)
  const [langDraft, setLangDraft] = useState<Language>(language)
  const [collapsedSidebarGroups, setCollapsedSidebarGroups] = useState<Record<string, boolean>>({})

  const pick = (zh: string, en: string): string => (language === 'en' ? en : zh)
  const hostname = snapshot.info?.hostname || session.label || 'PA Desktop Console'

  useEffect(() => {
    const webUiPage = findWebUiPageByRoute(route)
    const monitorLogType = monitorLogTypeFromRoute(route)
    const monitorEntry = monitorLogType ? classicLogMenuEntry(monitorLogType) : null
    const title = monitorEntry
      ? language === 'en'
        ? monitorEntry.en
        : monitorEntry.zh
      : webUiPage
      ? language === 'en'
        ? webUiPage.title
        : webUiPage.titleZh
      : translateText(ROUTE_TITLES[route] ?? '')
    document.title = `PA Desktop Console · ${title}`
  }, [route, language])

  useEffect(() => {
    setToolsOpen(false)
    setDeviceMenuOpen(false)
  }, [route])

  useEffect(() => {
    if (!toolsOpen && !langOpen && !deviceMenuOpen) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setToolsOpen(false)
        setLangOpen(false)
        setDeviceMenuOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toolsOpen, langOpen, deviceMenuOpen])

  useEffect(() => {
    if (!toolsOpen) return
    const onPointerDown = (event: PointerEvent): void => {
      if (!toolsRef.current?.contains(event.target as Node)) setToolsOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [toolsOpen])

  useEffect(() => {
    if (!deviceMenuOpen) return
    const onPointerDown = (event: PointerEvent): void => {
      if (!deviceRef.current?.contains(event.target as Node)) setDeviceMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [deviceMenuOpen])

  const webUiGroups = getMappedWebUiNavigationGroups()
  const webUiClassicIcon = (id: string): JSX.Element => {
    const iconUrl = getWebUiMenuIconUrl(id)
    if (iconUrl) return <img src={iconUrl} alt="" className="panos-sidebar-webui-icon" />
    if (id.startsWith('policies')) return <ShieldCheck size={15} />
    if (id.startsWith('objects')) return <Boxes size={15} />
    if (id.startsWith('network')) return <Network size={15} />
    if (id.startsWith('device')) return <Server size={15} />
    return <Braces size={15} />
  }
  const flattenWebUiClassic = (nodes: WebUiNavNode[]): SidebarItem[] => {
    const out: SidebarItem[] = []
    for (const node of nodes) {
      if (node.route) {
        out.push({
          route: node.route,
          zh: node.titleZh,
          en: node.title,
          icon: webUiClassicIcon(node.id)
        })
      }
      if (node.children.length > 0) out.push(...flattenWebUiClassic(node.children))
    }
    return out
  }
  const webUiSections: ClassicSection[] = webUiGroups
    .map((group): ClassicSection | null => {
      const items = flattenWebUiClassic(group.nodes)
      if (group.id === 'device') {
        items.push({
          route: 'licenses',
          zh: '许可证',
          en: 'Licenses',
          icon: webUiClassicIcon('device/licenses')
        })
      }
      if (items.length === 0) return null
      return {
        key: group.id,
        label: group.title.toUpperCase(),
        routes: items.map((item) => item.route),
        defaultRoute: items[0].route,
        items
      }
    })
    .filter((section): section is ClassicSection => section !== null)

  const monitorLogItems: SidebarItem[] = CLASSIC_MONITOR_LOG_MENU.map((entry) => {
    const iconUrl = getMonitorLogMenuIconUrl(entry.icon)
    return {
      route: `monitor:${entry.logType}`,
      zh: entry.zh,
      en: entry.en,
      icon: iconUrl ? (
        <img src={iconUrl} alt="" className="panos-sidebar-monitor-icon" />
      ) : (
        <FileText size={14} />
      ),
      group: { id: 'logs', zh: '日志', en: 'Logs' }
    }
  })

  const sections: ClassicSection[] = [
    { key: 'dashboard', label: 'DASHBOARD', routes: ['dashboard'], defaultRoute: 'dashboard' },
    { key: 'acc', label: 'ACC', routes: ['acc'], defaultRoute: 'acc' },
    {
      key: 'monitor',
      label: 'MONITOR',
      routes: ['logs', ...monitorLogItems.map((item) => item.route)],
      defaultRoute: 'monitor:traffic',
      items: monitorLogItems
    },
    ...webUiSections
  ]

  const toolItems: PanosToolItem[] = [
    { key: 'quickActions', route: 'quickActions', zh: '快捷操作', en: 'Quick Actions', icon: <Zap size={15} /> },
    { key: 'ssh', route: 'ssh', zh: '终端', en: 'Terminal', icon: <Terminal size={15} /> },
    {
      key: 'original-webui',
      zh: '原版 Web UI',
      en: 'Original Web UI',
      icon: <ExternalLink size={15} />,
      onSelect: () => void enterWebUi()
    },
    { key: 'api', route: 'api', zh: 'API 工作台', en: 'API Workbench', icon: <SquareTerminal size={15} /> },
    { key: 'apiTools', route: 'apiTools', zh: 'API 工具', en: 'API Tools', icon: <Wrench size={15} /> },
    { key: 'commit', route: 'commit', zh: '提交变更', en: 'Commit Changes', icon: <CloudUpload size={15} /> },
    { key: 'activity', route: 'activity', zh: '操作记录', en: 'Operation History', icon: <History size={15} /> },
    { key: 'settings', route: 'settings', zh: 'PA Desktop Console 设置', en: 'PA Desktop Console Settings', icon: <Settings size={15} /> }
  ]

  const activeSection = sections.find((section) => section.routes.includes(route))
  const activeItems = activeSection?.items ?? []
  const toolsActive = TOOL_ROUTES.includes(route)
  const sidebarGroups = activeItems.reduce<
    Array<{ group?: SidebarItem['group']; items: SidebarItem[] }>
  >((groups, item) => {
    const last = groups[groups.length - 1]
    if (last && last.group?.id === item.group?.id) {
      last.items.push(item)
      return groups
    }
    groups.push({ group: item.group, items: [item] })
    return groups
  }, [])
  const monitorLogsGroupIcon = getMonitorLogsGroupIconUrl()

  const openLanguage = (): void => {
    setLangDraft(language)
    setLangOpen(true)
  }

  const applyLanguage = (): void => {
    setLanguage(langDraft)
    setLangOpen(false)
  }

  return (
    <div className="panos-shell">
      <header className="panos-header">
        <div className="panos-brand" title={`PA Desktop Console · ${session.host}`}>
          <img src={appLogo} alt="" className="panos-brand-mark" />
          <div className="panos-brand-text">
            <strong>{hostname}</strong>
            <span>PDC · PA Desktop Console</span>
          </div>
        </div>

        <nav
          className="panos-nav"
          aria-label={pick('经典风格主导航', 'Classic style main navigation')}
        >
          {sections.map((section) => {
            const active = Boolean(activeSection && activeSection.key === section.key)
            return (
              <button
                key={section.key}
                type="button"
                className={`panos-nav-link ${active ? 'is-active' : ''}`}
                onClick={() => navigate(section.defaultRoute)}
                aria-current={active ? 'page' : undefined}
              >
                {section.label}
              </button>
            )
          })}
        </nav>

        <div className="panos-header-actions">
          <button
            type="button"
            className="panos-commit-button"
            onClick={() => navigate('commit')}
            title={pick('提交候选配置', 'Commit candidate configuration')}
          >
            <CloudUpload size={15} />
            <span>{pick('提交', 'Commit')}</span>
            {pendingEdits.length > 0 ? (
              <span className="panos-commit-count">{pendingEdits.length > 999 ? '999+' : pendingEdits.length}</span>
            ) : null}
          </button>
          <button
            type="button"
            className="panos-icon-button"
            title={pick('刷新全部数据', 'Refresh all data')}
            aria-label={pick('刷新全部数据', 'Refresh all data')}
            onClick={() => void refresh()}
            disabled={refreshing}
          >
            <RefreshCw size={16} className={refreshing ? 'spin' : ''} />
          </button>
          <div className="panos-tools" ref={toolsRef}>
            <button
              type="button"
              className={`panos-icon-button ${toolsActive ? 'is-active' : ''}`}
              title={pick('PA Desktop Console 工具', 'PA Desktop Console Tools')}
              aria-label={pick('PA Desktop Console 工具', 'PA Desktop Console Tools')}
              aria-haspopup="menu"
              aria-expanded={toolsOpen}
              onClick={() => setToolsOpen((open) => !open)}
            >
              <Wrench size={16} />
            </button>
            {toolsOpen ? (
              <div className="panos-tools-dropdown" role="menu">
                {toolItems.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    role="menuitem"
                    className={`panos-tools-item ${item.route && route === item.route ? 'is-active' : ''}`}
                    onClick={() => {
                      setToolsOpen(false)
                      if (item.onSelect) item.onSelect()
                      else if (item.route) navigate(item.route)
                    }}
                  >
                    <span className="panos-tools-icon">{item.icon}</span>
                    <span>{pick(item.zh, item.en)}</span>
                    {item.route === 'commit' && pendingEdits.length > 0 ? (
                      <span className="panos-tools-count">{pendingEdits.length}</span>
                    ) : null}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <div className="panos-subbar">
        <div className="panos-subbar-left">
          <div
            className={`panos-conn ${offline ? 'is-offline' : connecting ? 'is-connecting' : 'is-online'}`}
            title={
              offline
                ? pick('当前显示本地缓存，设备不可达', 'Showing local cache; the device is unreachable')
                : connecting
                  ? pick('正在验证与设备的连接', 'Verifying the device connection')
                  : `${pick('上次同步：', 'Last sync: ')}${timeAgo(lastSync)}`
            }
          >
            <span className="panos-conn-dot" />
            <span>{offline ? pick('离线', 'Offline') : connecting ? pick('连接中', 'Connecting') : pick('已连接', 'Connected')}</span>
          </div>
          <span className="panos-subbar-sep" />
          <div className="panos-device-switcher" ref={deviceRef}>
            <button
              type="button"
              className={`panos-device-chip panos-device-switch ${deviceMenuOpen ? 'is-open' : ''}`}
              title={pick('切换其他防火墙', 'Switch to another firewall')}
              aria-haspopup="menu"
              aria-expanded={deviceMenuOpen}
              onClick={() => setDeviceMenuOpen((open) => !open)}
            >
              <Server size={13} />
              <strong>{hostname}</strong>
              <small>{session.host}</small>
              <ChevronUp size={13} className={`device-switch-chevron ${deviceMenuOpen ? 'is-open' : ''}`} />
            </button>
            {deviceMenuOpen ? (
              <div className="device-menu" role="menu" aria-label={pick('设备切换', 'Device switch')}>
                <div className="device-menu-heading">
                  <span>{pick('已保存设备', 'Saved devices')}</span>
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
                              : pick('未保存 API 密钥，需重新登录', 'No saved API key; sign in again')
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
                          <span className="device-menu-tag">{pick('当前', 'Current')}</span>
                        ) : !profile.hasSavedKey ? (
                          <span className="device-menu-tag is-warning">{pick('需密钥', 'Key needed')}</span>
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
                    <span>{pick('添加设备', 'Add device')}</span>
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
                    <span>{pick('退出登录', 'Log out')}</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
          <span className="panos-os-chip" title={!isSupportedPanosVersion(snapshot.info?.swVersion) ? pick('当前 PAN-OS 版本不在 10.1 / 11.1 / 12.1 / 12.2 支持范围内', 'Current PAN-OS release is outside the supported 10.1 / 11.1 / 12.1 / 12.2 range') : undefined}>
            {snapshot.info?.model || 'PAN-OS'}
            {snapshot.info?.swVersion ? ` · PAN-OS ${snapshot.info.swVersion}` : ''}
            {` · PA Desktop Console v${appVersion}`}
          </span>
        </div>
        <div className="panos-subbar-right">
          <button
            type="button"
            className="panos-style-switch"
            title={pick(
              "返回 PA Desktop Console 原生样式",
              'Return to PA Desktop Console native style (same API data)'
            )}
            onClick={() => setUiStyle('console')}
          >
            <PanelsTopLeft size={14} />
            <span>{pick('PA Desktop Console 风格', 'PA Desktop Console Style')}</span>
          </button>        </div>
      </div>

      {offline ? (
        <div className="offline-banner panos-offline-banner" role="status">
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
          <button type="button" onClick={() => void retryConnection()} disabled={connecting}>
            {connecting ? '重连中...' : '立即重试'}
          </button>
        </div>
      ) : null}

      <div className="panos-workspace">
        {activeItems.length > 0 ? (
          <aside
            className="panos-sidebar"
            aria-label={pick('经典风格分区导航', 'Classic style section navigation')}
          >
            <div className="panos-sidebar-nav">
              {sidebarGroups.map((group, groupIndex) => {
                const groupId = group.group?.id
                const collapsed = Boolean(groupId && collapsedSidebarGroups[groupId])
                return (
                  <div
                    className="panos-sidebar-group-block"
                    key={groupId ?? `group-${groupIndex}`}
                  >
                    {group.group ? (
                      <button
                        type="button"
                        className="panos-sidebar-group"
                        aria-label={pick(group.group.zh, group.group.en)}
                        aria-expanded={!collapsed}
                        onClick={() =>
                          setCollapsedSidebarGroups((current) => ({
                            ...current,
                            [group.group!.id]: !current[group.group!.id]
                          }))
                        }
                      >
                        <span className="panos-sidebar-group-icon">
                          {group.group.id === 'logs' && monitorLogsGroupIcon ? (
                            <img src={monitorLogsGroupIcon} alt="" />
                          ) : null}
                        </span>
                        <span className="panos-sidebar-group-label">
                          {pick(group.group.zh, group.group.en)}
                        </span>
                        <ChevronDown
                          size={12}
                          className={`panos-sidebar-group-chevron ${collapsed ? 'is-collapsed' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                    ) : null}
                    {collapsed
                      ? null
                      : group.items.map((item) => (
                          <button
                            key={item.route}
                            type="button"
                            className={`panos-sidebar-item ${item.group ? 'is-child' : ''} ${
                              route === item.route ? 'is-active' : ''
                            }`}
                            onClick={() => navigate(item.route)}
                            aria-current={route === item.route ? 'page' : undefined}
                          >
                            <span className="panos-sidebar-icon">{item.icon}</span>
                            <span>{pick(item.zh, item.en)}</span>
                          </button>
                        ))}
                  </div>
                )
              })}
            </div>
            <PolicyOptimizerPanel route={route} />
          </aside>
        ) : null}
        <main className="panos-content">{children}</main>
      </div>

      <footer className="panos-footer">
        <div className="panos-footer-left">
          <span className="panos-footer-admin">{session.username || 'admin'}</span>
          <span className="panos-footer-divider">|</span>
          <button type="button" className="panos-footer-link" onClick={() => void logout()}>
            {pick('注销', 'Logout')}
          </button>
          <span className="panos-footer-divider">|</span>
          <span>
            {pick('上次同步', 'Last sync')}: {timeAgo(lastSync)}
          </span>
        </div>
        <div className="panos-footer-right">
          <button
            type="button"
            className="panos-footer-link"
            onClick={() => navigate('commit')}
            title={pick('打开提交与任务页面', 'Open commit and tasks')}
          >
            {pick('任务', 'Tasks')}
            {pendingEdits.length > 0 ? ` (${pendingEdits.length})` : ''}
          </button>
          <span className="panos-footer-divider">|</span>
          <button type="button" className="panos-footer-link" onClick={openLanguage}>
            {pick('语言', 'Language')}
          </button>
          <span className="panos-footer-divider">|</span>
          <span className="panos-footer-brand">
            <img src={appLogo} alt="" className="panos-footer-logo" />
            <span>PA Desktop Console</span>
          </span>
        </div>
      </footer>

      {langOpen ? (
        <div
          className="panos-language-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setLangOpen(false)
          }}
        >
          <div
            className="panos-language-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="panos-language-title"
          >
            <div className="panos-language-head">
              <span id="panos-language-title">{pick('语言首选项', 'Language Preference')}</span>
              <span className="panos-language-help" aria-hidden="true">
                ?
              </span>
            </div>
            <div className="panos-language-body">
              <div className="panos-language-note">
                {pick(
                  '更新语言偏好后界面会立即更新。',
                  'The interface updates immediately after changing the language preference.'
                )}
              </div>
              <div className="panos-language-row">
                <span className="panos-language-label">{pick('语言', 'Language')}</span>
                <div className="panos-language-select-wrap">
                  <Languages size={15} />
                  <select
                    value={langDraft}
                    onChange={(event) => setLangDraft(event.target.value === 'en' ? 'en' : 'zh-CN')}
                    aria-label={pick('语言', 'Language')}
                  >
                    <option value="en">English</option>
                    <option value="zh-CN">简体中文</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="panos-language-footer">
              <button type="button" className="panos-language-ok" onClick={applyLanguage}>
                {pick('确定', 'OK')}
              </button>
              <button
                type="button"
                className="panos-language-cancel"
                onClick={() => setLangOpen(false)}
              >
                {pick('取消', 'Cancel')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
