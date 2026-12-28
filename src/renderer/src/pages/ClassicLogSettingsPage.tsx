import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import { useApp } from '../lib/app-context'
import { findWebUiPage, schemaPathToSteps } from '../lib/webuiConfig'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import { CwPageTabs } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceMisc.css'

const PAGE_ID = 'device/log-settings'
type LogTab = 'system' | 'config' | 'userid' | 'hipmatch' | 'globalprotect' | 'iptag'
const TABS: Array<{ key: LogTab; en: string; zh: string; schema: string }> = [
  { key: 'system', en: 'System', zh: '系统', schema: 'shared.log-settings.system.match-list' },
  { key: 'config', en: 'Configuration', zh: '配置', schema: 'shared.log-settings.config.match-list' },
  { key: 'userid', en: 'User-ID', zh: '用户 ID', schema: 'shared.log-settings.userid.match-list' },
  { key: 'hipmatch', en: 'HIP Match', zh: 'HIP 匹配', schema: 'shared.log-settings.hipmatch.match-list' },
  { key: 'globalprotect', en: 'GlobalProtect', zh: 'GlobalProtect', schema: 'shared.log-settings.globalprotect.match-list' },
  { key: 'iptag', en: 'IP-Tag', zh: 'IP 标记', schema: 'shared.log-settings.iptag.match-list' }
]

export function ClassicLogSettingsPage(): JSX.Element {
  const { language } = useApp()
  const isEnglish = language === 'en'
  const [tab, setTab] = useState<LogTab>('system')
  const active = TABS.find((item) => item.key === tab) ?? TABS[0]
  const steps = useMemo(() => {
    const page = findWebUiPage(PAGE_ID)
    const scope = page?.scopes?.find((item) => item.schema === active.schema)
    return schemaPathToSteps(scope?.schema ?? active.schema, 'vsys1')
  }, [active.schema])
  return (
    <div className="cwui-page cwui-device-misc-page">
      <CwPageTabs items={TABS.map((item) => ({ key: item.key, label: isEnglish ? item.en : item.zh }))} active={tab} onChange={(key) => setTab(key as LogTab)} />
      {steps ? <WebUiScopeEditor key={active.key} pageId={`${PAGE_ID}:${active.key}`} scopeLabel={isEnglish ? active.en : active.zh} steps={steps} classic /> : null}
    </div>
  )
}
