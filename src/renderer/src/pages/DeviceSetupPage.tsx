import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { RefreshCw, Route as RouteIcon } from 'lucide-react'
import { useApp } from '../lib/app-context'
import {
  SETUP_MANAGEMENT_PORTLET_ORDER,
  SETUP_PLACEHOLDER_CARDS,
  SETUP_TAB_CARD_LAYOUTS,
  SETUP_TAB_GROUPS,
  SETUP_TAB_PORTLET_ORDER
} from '../lib/deviceSetupGroups'
import { buildDeviceSetupScopes } from '../lib/deviceSetupScopes'
import { findWebUiPage } from '../lib/webuiConfig'
import {
  Button,
  EmptyState,
  Notice,
  PageHeader
} from '../components/ui'
import type { SetupCardData, SetupScope } from './DeviceSetupData'
import { invalidateSetupCardCache } from './DeviceSetupData'
import { DeviceSetupCard } from './DeviceSetupCards'
import { SetupEditDrawer } from './DeviceSetupEditor'
import {
  DeviceCertificatePanel,
  SetupInterfacesPanel,
  SetupOperationsPanel
} from './DeviceSetupPanels'
import { ServiceRouteDialog } from './DeviceSetupServiceRoute'
import './DeviceSetupPage.css'

/**
 * Native Device > Setup page. It keeps the WebUI tab/card structure and the
 * exact XML scopes, fields, validation and save semantics of the classic Setup
 * implementation, but every control is rendered through the native UI kit.
 */
export function DeviceSetupPage(): JSX.Element {
  const { language, session, intent } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const page = useMemo(() => findWebUiPage('device/setup'), [])

  const scopes = useMemo(() => {
    if (!page) return []
    return buildDeviceSetupScopes({ pageScopes: page.scopes ?? [], isEnglish, vsys })
  }, [isEnglish, page, vsys])

  const groups = useMemo(() => {
    const base = SETUP_TAB_GROUPS
      .map((group) => ({
        ...group,
        scopes: scopes.filter((scope) => scope.groupKey === group.key && !scope.hidden)
      }))
      .filter((group) => group.scopes.length > 0)
    const operations = { key: 'operations', title: 'Operations', titleZh: '操作', match: () => false, scopes: [] as SetupScope[] }
    const interfaces = { key: 'interfaces', title: 'Interfaces', titleZh: '接口', match: () => false, scopes: [] as SetupScope[] }
    const managementIndex = base.findIndex((group) => group.key === 'management')
    base.splice(managementIndex >= 0 ? managementIndex + 1 : 0, 0, operations)
    const servicesIndex = base.findIndex((group) => group.key === 'services')
    base.splice(servicesIndex >= 0 ? servicesIndex + 1 : base.length, 0, interfaces)
    if (!base.some((group) => group.key === 'dlp')) {
      base.push({ key: 'dlp', title: 'DLP', titleZh: 'DLP', match: () => false, scopes: [] as SetupScope[] })
    }
    return base
  }, [scopes])

  const [selectedGroup, setSelectedGroup] = useState('management')
  const [editingCard, setEditingCard] = useState<SetupCardData | null>(null)
  const [refreshToken, setRefreshToken] = useState(0)
  const [serviceRouteOpen, setServiceRouteOpen] = useState(false)

  useEffect(() => {
    if (intent?.name !== 'snmp-setup') return
    const target = scopes.find((scope) => scope.schema.endsWith('snmp-setting'))
    if (!target) return
    setSelectedGroup('management')
    setEditingCard({
      key: target.portletKey ?? target.schema,
      label: target.portletLabel ?? target.displayLabel,
      scopes: [target]
    })
  }, [intent, scopes])

  useEffect(() => {
    if (groups.length > 0 && !groups.some((group) => group.key === selectedGroup)) {
      setSelectedGroup(groups[0].key)
    }
  }, [groups, selectedGroup])

  const activeGroup = groups.find((group) => group.key === selectedGroup) ?? groups[0]
  const visibleScopes = activeGroup?.scopes ?? []
  const isInterfaces = activeGroup?.key === 'interfaces'
  const isOperations = activeGroup?.key === 'operations'

  const tabPortlets = useMemo(() => {
    const portlets = new Map<string, SetupCardData>()
    for (const scope of visibleScopes) {
      const key = scope.portletKey ?? scope.schema
      const label = scope.portletLabel ?? scope.displayLabel
      const existing = portlets.get(key)
      if (existing) existing.scopes.push(scope)
      else portlets.set(key, { key, label, scopes: [scope] })
    }
    for (const card of SETUP_PLACEHOLDER_CARDS) {
      if (card.groupKey !== activeGroup?.key || portlets.has(card.key)) continue
      portlets.set(card.key, {
        key: card.key,
        label: isEnglish ? card.en : card.zh,
        scopes: [],
        note: isEnglish ? card.noteEn : card.noteZh
      })
    }
    const orderKeys = activeGroup?.key === 'management'
      ? SETUP_MANAGEMENT_PORTLET_ORDER
      : SETUP_TAB_PORTLET_ORDER[activeGroup?.key ?? ''] ?? []
    const order = new Map(orderKeys.map((key, index) => [key, index]))
    return [...portlets.values()].sort((left, right) => (order.get(left.key) ?? 999) - (order.get(right.key) ?? 999))
  }, [activeGroup?.key, isEnglish, visibleScopes])

  const cardColumns = useMemo(() => {
    const layout = SETUP_TAB_CARD_LAYOUTS[activeGroup?.key ?? ''] ?? { columns: 2 }
    const count = Math.max(1, layout.columns)
    const rows = layout.rows ?? Math.ceil(tabPortlets.length / count)
    return Array.from({ length: count }, (_, index) => tabPortlets.slice(index * rows, (index + 1) * rows))
      .filter((column) => column.length > 0)
  }, [activeGroup?.key, tabPortlets])

  const closeEditor = (): void => {
    setEditingCard(null)
    invalidateSetupCardCache()
    setRefreshToken((value) => value + 1)
  }

  const refreshCards = (): void => {
    invalidateSetupCardCache()
    setRefreshToken((value) => value + 1)
  }

  if (!page) {
    return (
      <div className="page device-setup-page">
        <PageHeader
          eyebrow={isEnglish ? 'Device' : '设备'}
          title={isEnglish ? 'Setup' : '设置'}
        />
        <Notice tone="danger">
          {isEnglish
            ? 'Unable to map the Device Setup page to a configuration scope.'
            : '无法将 Device Setup 页面映射到配置作用域。'}
        </Notice>
      </div>
    )
  }

  return (
    <div className="page device-setup-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device' : '设备'}
        title={isEnglish ? 'Setup' : '设置'}
        description={
          isEnglish
            ? 'Configure management, services, telemetry, Content-ID, WildFire, session, HSM, ACE and DLP settings. Changes are written to the candidate configuration.'
            : '配置管理、服务、遥测、内容识别、WildFire、会话、HSM、ACE 和 DLP 设置。修改将写入候选配置。'
        }
        actions={(
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} aria-hidden="true" />}
            onClick={refreshCards}
          >
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        )}
      />

      <div className="ds-tabs" role="tablist" aria-label={isEnglish ? 'Device Setup tabs' : '设备设置页签'}>
        {groups.map((group) => {
          const active = activeGroup?.key === group.key
          return (
            <Button
              key={group.key}
              role="tab"
              aria-selected={active}
              variant={active ? 'primary' : 'ghost'}
              size="sm"
              onClick={() => setSelectedGroup(group.key)}
            >
              {isEnglish ? group.title : group.titleZh}
            </Button>
          )
        })}
      </div>

      {isInterfaces ? (
        <SetupInterfacesPanel refreshToken={refreshToken} />
      ) : isOperations ? (
        <SetupOperationsPanel />
      ) : (
        <div
          className="ds-dashboard"
          data-setup-group={activeGroup?.key ?? ''}
          data-columns={cardColumns.length}
        >
          {cardColumns.length === 0 ? (
            <div className="panel ds-panel-empty">
              <EmptyState
                icon={<RouteIcon size={22} aria-hidden="true" />}
                title={isEnglish ? 'No mapped settings' : '没有映射的设置'}
                description={
                  isEnglish
                    ? 'No mapped configuration scope is available for this Device Setup tab.'
                    : '此设备设置页签没有映射的配置作用域。'
                }
              />
            </div>
          ) : (
            cardColumns.map((column, columnIndex) => (
              <div className="ds-dashboard-col" key={`setup-column-${columnIndex}`}>
                {column.map((portlet) => {
                  const customCertificate = portlet.scopes.some((scope) => scope.custom === 'device-certificate')
                  const isServiceFeatures = activeGroup?.key === 'services' && portlet.key === 'services-features'
                  return (
                    <DeviceSetupCard
                      key={portlet.key}
                      card={portlet}
                      isEnglish={isEnglish}
                      refreshToken={refreshToken}
                      onEdit={(card) => setEditingCard(card)}
                      hideGear={customCertificate || isServiceFeatures}
                      customBody={
                        customCertificate
                          ? <DeviceCertificatePanel />
                          : isServiceFeatures
                            ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                icon={<RouteIcon size={14} aria-hidden="true" />}
                                onClick={() => setServiceRouteOpen(true)}
                              >
                                {isEnglish ? 'Service Route Configuration' : '服务路由配置'}
                              </Button>
                            )
                            : undefined
                      }
                    />
                  )
                })}
              </div>
            ))
          )}
        </div>
      )}

      {editingCard ? (
        <SetupEditDrawer
          key={editingCard.key}
          card={editingCard}
          isEnglish={isEnglish}
          onClose={closeEditor}
        />
      ) : null}
      {serviceRouteOpen ? (
        <ServiceRouteDialog
          onClose={() => {
            setServiceRouteOpen(false)
            invalidateSetupCardCache()
            setRefreshToken((value) => value + 1)
          }}
        />
      ) : null}
    </div>
  )
}
