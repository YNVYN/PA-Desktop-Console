import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import { useApp } from '../lib/app-context'
import { schemaPathToSteps } from '../lib/webuiConfig'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import { CwPageTabs } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicNetworkRoutingProxy.css'

const PAGE_ID = 'network/routing/routing-profiles/filters'
const SCOPES = [
  { key: 'access-list', en: 'Access List', zh: '访问列表', schema: 'devices.entry.network.routing-profile.filters.access-list' },
  { key: 'prefix-list', en: 'Prefix List', zh: '前缀列表', schema: 'devices.entry.network.routing-profile.filters.prefix-list' },
  { key: 'as-path-access-list', en: 'As Path Access List', zh: 'AS 路径访问列表', schema: 'devices.entry.network.routing-profile.filters.as-path-access-list' },
  { key: 'community-list', en: 'Community List', zh: '团体列表', schema: 'devices.entry.network.routing-profile.filters.community-list' },
  { key: 'route-maps-bgp', en: 'Route Maps BGP', zh: 'BGP 路由映射', schema: 'devices.entry.network.routing-profile.filters.route-maps.bgp.bgp-entry' },
  { key: 'route-maps-redistribution', en: 'Route Maps Redistribution', zh: '重分发路由映射', schema: 'devices.entry.network.routing-profile.filters.route-maps.redistribution.redist-entry' }
]

/**
 * WebUI exposes routing filters as a set of list/detail views. The page is not
 * available in every PAN-OS navigation profile, but its scopes live under the
 * Routing Profile filters container. Keep one dedicated tab per WebUI filter
 * type and let each scope preserve its original validation/edit behavior.
 */
export function ClassicRoutingFiltersPage(): JSX.Element {
  const { language, offline, session } = useApp()
  const isEnglish = language === 'en'
  const [active, setActive] = useState(SCOPES[0].key)
  const scopes = useMemo(() => SCOPES.map((scope) => {
    const steps = schemaPathToSteps(scope.schema, (session.vsys ?? '').trim() || 'vsys1')
    return { ...scope, steps }
  }).filter((scope): scope is typeof scope & { steps: NonNullable<typeof scope.steps> } => Boolean(scope.steps)), [session.vsys])

  return (
    <div className="cwui-page cwui-network-scope-page cwui-routing-filters-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</div> : null}
      {scopes.length === 0 ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Unable to map routing filter scopes.' : '无法映射路由过滤作用域。'}
        </div>
      ) : (
        <>
          <CwPageTabs
            items={scopes.map((scope) => ({ key: scope.key, label: isEnglish ? scope.en : scope.zh }))}
            active={active}
            onChange={setActive}
          />
          <div className="cwui-network-scope-body">
            {scopes.filter((scope) => scope.key === active).map((scope) => (
              <WebUiScopeEditor
                key={`${PAGE_ID}:${scope.key}`}
                pageId={`${PAGE_ID}:${scope.key}`}
                scopeLabel={isEnglish ? scope.en : scope.zh}
                steps={scope.steps}
                classic
              />
            ))}
          </div>
        </>
      )}
    </div>
  )
}
