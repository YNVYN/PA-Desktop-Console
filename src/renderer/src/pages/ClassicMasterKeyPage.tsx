import type { JSX } from 'react'
import { useMemo } from 'react'
import { useApp } from '../lib/app-context'
import { findWebUiPage, schemaPathToSteps } from '../lib/webuiConfig'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import './classic/cwui.css'
import './ClassicDeviceMisc.css'

const PAGE_ID = 'device/master-key'
const PATH = 'devices.entry.deviceconfig.setting.management.common-criteria.self-test-schedule'

export function ClassicMasterKeyPage(): JSX.Element {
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
      <div className="cwui-device-misc-note">
        {isEnglish
          ? 'Master Key runtime settings (HSM, lifetime, reminder and auto-renew) are not part of the mapped configuration scope. Scheduled self-tests are available below.'
          : '主密钥运行设置（HSM、有效期、提醒和自动续期）不在当前映射的配置作用域中；下方为计划自检配置。'}
      </div>
      {steps ? <WebUiScopeEditor pageId={PAGE_ID} scopeLabel={isEnglish ? 'Scheduled Self-Tests' : '计划自检'} steps={steps} classic /> : null}
    </div>
  )
}
