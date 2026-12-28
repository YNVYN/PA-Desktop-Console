import type { JSX } from 'react'
import { useMemo } from 'react'
import { useApp } from '../lib/app-context'
import { findWebUiPage, schemaPathToSteps } from '../lib/webuiConfig'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import './classic/cwui.css'
import './ClassicDeviceMisc.css'

const PAGE_ID = 'device/vm-info-source'
const PATH = 'devices.entry.vsys.entry.vm-info-source'

export function ClassicVmInfoSourcePage(): JSX.Element {
  const { language, session } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo(() => {
    const page = findWebUiPage(PAGE_ID)
    const scope = page?.scopes?.find((item) => item.schema === PATH)
    return schemaPathToSteps(scope?.schema ?? PATH, vsys)
  }, [vsys])
  return (
    <div className="cwui-page cwui-device-misc-page">
      {steps ? <WebUiScopeEditor pageId={PAGE_ID} scopeLabel={isEnglish ? 'VM Information Sources' : 'VM 信息源'} steps={steps} classic /> : null}
    </div>
  )
}
