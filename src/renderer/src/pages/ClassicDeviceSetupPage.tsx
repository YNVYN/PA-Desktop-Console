import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { Route as RouteIcon } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { SETUP_MANAGEMENT_PORTLET_ORDER, SETUP_PLACEHOLDER_CARDS, SETUP_TAB_CARD_LAYOUTS, SETUP_TAB_GROUPS, SETUP_TAB_PORTLET_ORDER } from '../lib/deviceSetupGroups'
import { buildDeviceSetupScopes } from '../lib/deviceSetupScopes'
import { findWebUiPage } from '../lib/webuiConfig'
import { ClassicDeviceSetupInterfacesPanel } from './ClassicDeviceSetupInterfacesPanel'
import { ClassicDeviceOperationsPage } from './ClassicDeviceOperationsPage'
import { ClassicDeviceCertificatePanel } from './ClassicDeviceCertificatePanel'
import { ClassicSetupCard, invalidateSetupCardCache, type ClassicSetupCardData } from './ClassicDeviceSetupCards'
import { ClassicSetupEditDialog } from './ClassicDeviceSetupEditor'
import { ClassicServiceRouteDialog } from './ClassicServiceRouteDialog'
import { CwPageTabs } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceSetup.css'
import './ClassicServiceRoute.css'
import './ClassicDeviceSetupTabs.css'

export function ClassicDeviceSetupPage(): JSX.Element {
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
    const operations = { key: 'operations', title: 'Operations', titleZh: '操作', match: () => false, scopes: [] as typeof base[number]['scopes'] }
    const interfaces = { key: 'interfaces', title: 'Interfaces', titleZh: '接口', match: () => false, scopes: [] as typeof base[number]['scopes'] }
    const managementIndex = base.findIndex((group) => group.key === 'management')
    base.splice(managementIndex >= 0 ? managementIndex + 1 : 0, 0, operations)
    const servicesIndex = base.findIndex((group) => group.key === 'services')
    base.splice(servicesIndex >= 0 ? servicesIndex + 1 : base.length, 0, interfaces)
    if (!base.some((group) => group.key === 'dlp')) {
      base.push({ key: 'dlp', title: 'DLP', titleZh: 'DLP', match: () => false, scopes: [] as typeof base[number]['scopes'] })
    }
    return base
  }, [scopes])
  const [selectedGroup, setSelectedGroup] = useState('management')
  const [editingCard, setEditingCard] = useState<ClassicSetupCardData | null>(null)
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
    const portlets = new Map<string, { key: string; label: string; scopes: typeof visibleScopes; note?: string }>()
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

  if (!page || (!isInterfaces && !isOperations && tabPortlets.length === 0)) {
    return (
      <div className="cwui-page cwui-device-setup-page">
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Unable to map the Device Setup page to a configuration scope.' : '无法将 Device Setup 页面映射到配置作用域。'}
        </div>
      </div>
    )
  }

  return (
    <div className="cwui-page cwui-device-setup-page">
      <CwPageTabs
        items={groups.map((group) => ({ key: group.key, label: isEnglish ? group.title : group.titleZh }))}
        active={activeGroup?.key ?? selectedGroup}
        onChange={(key) => setSelectedGroup(key)}
      />
      {isInterfaces ? (
        <ClassicDeviceSetupInterfacesPanel refreshToken={refreshToken} />
      ) : isOperations ? (
        <ClassicDeviceOperationsPage />
      ) : (
        <div className="cwui-setup-dashboard" data-setup-group={activeGroup?.key ?? ''} data-columns={cardColumns.length}>
          {cardColumns.map((column, columnIndex) => (
            <div className="cwui-setup-dashboard-col" key={`setup-column-${columnIndex}`}>
              {column.map((portlet) => {
                const customCertificate = portlet.scopes.some((scope) => scope.custom === 'device-certificate')
                const isServiceFeatures = activeGroup?.key === 'services' && portlet.key === 'services-features'
                return (
                  <ClassicSetupCard
                    key={portlet.key}
                    card={portlet as ClassicSetupCardData}
                    isEnglish={isEnglish}
                    refreshToken={refreshToken}
                    onEdit={(card) => setEditingCard(card)}
                    customBody={
                      customCertificate
                        ? <ClassicDeviceCertificatePanel />
                        : isServiceFeatures
                          ? (
                            <button
                              type="button"
                              className="cwui-service-route-link"
                              onClick={() => setServiceRouteOpen(true)}
                            >
                              <RouteIcon size={14} aria-hidden="true" />
                              <span>{isEnglish ? 'Service Route Configuration' : '服务路由配置'}</span>
                            </button>
                          )
                          : undefined
                    }
                    hideGear={customCertificate || isServiceFeatures}
                  />
                )
              })}
            </div>
          ))}
        </div>
      )}
      {editingCard ? (
        <ClassicSetupEditDialog
          key={editingCard.key}
          card={editingCard}
          isEnglish={isEnglish}
          onClose={closeEditor}
        />
      ) : null}
      {serviceRouteOpen ? (
        <ClassicServiceRouteDialog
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
