import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import { useApp } from '../lib/app-context'
import { schemaPathToSteps } from '../lib/webuiConfig'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import { CwPageTabs } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicNetworkRoutingProxy.css'

const PAGE_ID = 'network/secure-web-gateway'
const SCOPES = [
  { key: 'enablement', en: 'Enablement', zh: '启用', schema: 'devices.entry.network.secure-web-gateway.enablement' },
  { key: 'explicit', en: 'Explicit Proxy', zh: '显式代理', schema: 'devices.entry.network.secure-web-gateway.explicit-web-gateway' },
  { key: 'transparent', en: 'Transparent Proxy', zh: '透明代理', schema: 'devices.entry.network.secure-web-gateway.transparent-web-gateway' },
  { key: 'service', en: 'Palo Alto Networks Service Proxy', zh: 'Palo Alto Networks 服务代理', schema: 'devices.entry.network.secure-web-gateway.paloalto-networks-service-gateway' }
]

/**
 * The Proxy page is a set of subviews. Enablement controls which proxy mode is
 * used; explicit/transparent/service views retain their own WebUI scopes.
 */
export function ClassicSecureWebGatewayPage(): JSX.Element {
  const { language, offline, session } = useApp()
  const isEnglish = language === 'en'
  const [active, setActive] = useState(SCOPES[0].key)
  const scopes = useMemo(() => SCOPES.map((scope) => {
    const steps = schemaPathToSteps(scope.schema, (session.vsys ?? '').trim() || 'vsys1')
    return { ...scope, steps }
  }).filter((scope): scope is typeof scope & { steps: NonNullable<typeof scope.steps> } => Boolean(scope.steps)), [session.vsys])

  return (
    <div className="cwui-page cwui-network-scope-page cwui-secure-web-gateway-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</div> : null}
      {scopes.length === 0 ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Unable to map proxy scopes.' : '无法映射代理作用域。'}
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
