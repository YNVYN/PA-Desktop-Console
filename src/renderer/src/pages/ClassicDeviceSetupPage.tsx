import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { Pencil } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { SETUP_TAB_GROUPS, setupGroupKey } from '../lib/deviceSetupGroups'
import { findWebUiPage, schemaPathToSteps } from '../lib/webuiConfig'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import { ClassicInterfacesPage } from './ClassicInterfacesPage'
import { ClassicDeviceOperationsPage } from './ClassicDeviceOperationsPage'
import { CwPageTabs } from './classic/CwKit'
import './classic/cwui.css'

export function ClassicDeviceSetupPage(): JSX.Element {
  const { language, session } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const page = useMemo(() => findWebUiPage('device/setup'), [])
  const scopes = useMemo(() => {
    if (!page) return []
    return (page.scopes ?? []).flatMap((scope) => {
      const steps = schemaPathToSteps(scope.schema, vsys)
      if (!steps) return []
      return [{
        label: isEnglish ? scope.label : scope.labelZh || scope.label,
        schema: scope.schema,
        steps,
        groupKey: setupGroupKey(scope.label)
      }]
    })
  }, [isEnglish, page, vsys])
  const groups = useMemo(() => {
    const base = SETUP_TAB_GROUPS
      .map((group) => ({ ...group, scopes: scopes.filter((scope) => scope.groupKey === group.key) }))
      .filter((group) => group.scopes.length > 0)
    const operations = { key: 'operations', title: 'Operations', titleZh: '操作', match: () => false, scopes: [] as typeof base[number]['scopes'] }
    const interfaces = { key: 'interfaces', title: 'Interfaces', titleZh: '接口', match: () => false, scopes: [] as typeof base[number]['scopes'] }
    const managementIndex = base.findIndex((group) => group.key === 'management')
    base.splice(managementIndex >= 0 ? managementIndex + 1 : 0, 0, operations)
    const servicesIndex = base.findIndex((group) => group.key === 'services')
    base.splice(servicesIndex >= 0 ? servicesIndex + 1 : base.length, 0, interfaces)
    return base
  }, [scopes])
  const [selectedGroup, setSelectedGroup] = useState('management')
  const [selected, setSelected] = useState(0)

  useEffect(() => {
    if (groups.length > 0 && !groups.some((group) => group.key === selectedGroup)) {
      setSelectedGroup(groups[0].key)
      setSelected(0)
    }
  }, [groups, selectedGroup])

  const activeGroup = groups.find((group) => group.key === selectedGroup) ?? groups[0]
  const visibleScopes = activeGroup?.scopes ?? []
  const active = visibleScopes[Math.min(selected, Math.max(visibleScopes.length - 1, 0))]
  const isInterfaces = activeGroup?.key === 'interfaces'
  const isOperations = activeGroup?.key === 'operations'
  if (!page || (!active && !isInterfaces && !isOperations)) {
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
        onChange={(key) => { setSelectedGroup(key); setSelected(0) }}
      />
      {visibleScopes.length > 1 && activeGroup?.key === 'management' ? (
        <div className="cwui-setup-portal" role="tablist" aria-label={isEnglish ? 'Management sections' : '管理分区'}>
          {visibleScopes.map((scope, index) => (
            <button
              key={scope.schema}
              type="button"
              role="tab"
              aria-selected={selected === index}
              className={`cwui-setup-card ${selected === index ? 'is-active' : ''}`}
              onClick={() => setSelected(index)}
            >
              <span className="cwui-setup-card-title">{scope.label}</span>
              <span className="cwui-setup-card-action"><Pencil size={11} aria-hidden="true" />{isEnglish ? 'Edit' : '编辑'}</span>
            </button>
          ))}
        </div>
      ) : visibleScopes.length > 1 ? (
        <CwPageTabs
          items={visibleScopes.map((scope, index) => ({ key: String(index), label: scope.label }))}
          active={String(selected)}
          onChange={(key) => setSelected(Number(key))}
        />
      ) : null}
      {isInterfaces ? (
        <ClassicInterfacesPage />
      ) : isOperations ? (
        <ClassicDeviceOperationsPage />
      ) : active ? (
        <WebUiScopeEditor
          key={`${page.id}:${active.schema}`}
          pageId={`${page.id}:${active.schema}`}
          scopeLabel={active.label}
          steps={active.steps}
          classic
        />
      ) : null}
    </div>
  )
}
