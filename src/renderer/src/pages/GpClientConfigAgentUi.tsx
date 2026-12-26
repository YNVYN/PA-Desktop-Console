import type { JSX } from 'react'
import './GpClientConfigGateways.css'

export interface GpClientConfigAgentUiPatch {
  agentUiPasscode?: string
  agentUiPasscodeClear?: boolean
  agentUiUninstallPassword?: string
  agentUiUninstallPasswordClear?: boolean
  agentUiOverrideTimeout?: string
  agentUiMaxOverrides?: string
  agentUiWelcomePage?: string
}

interface GpClientConfigAgentUiProps extends GpClientConfigAgentUiPatch {
  agentUiPasscodeSet: boolean
  agentUiUninstallPasswordSet: boolean
  welcomePageOptions: string[]
  isEnglish: boolean
  onChange: (patch: GpClientConfigAgentUiPatch) => void
  onClose?: () => void
}

export function GpClientConfigAgentUi(props: GpClientConfigAgentUiProps): JSX.Element {
  const {
    agentUiPasscode = '',
    agentUiPasscodeClear = false,
    agentUiPasscodeSet,
    agentUiUninstallPassword = '',
    agentUiUninstallPasswordClear = false,
    agentUiUninstallPasswordSet,
    agentUiOverrideTimeout = '',
    agentUiMaxOverrides = '',
    agentUiWelcomePage = '',
    welcomePageOptions,
    isEnglish,
    onChange,
    onClose
  } = props
  const t = (label: string): string => (isEnglish ? label : ({
    'Agent UI': 'Agent 界面',
    'New Agent Override Passcode': '新的 Agent 覆盖密码',
    'Clear Existing Override Passcode': '清除现有覆盖密码',
    'New Uninstall Password': '新的卸载密码',
    'Clear Existing Uninstall Password': '清除现有卸载密码',
    'Agent User Override Timeout (minutes)': 'Agent 用户覆盖时长（分钟）',
    'Max Agent User Overrides': '最大 Agent 用户覆盖次数',
    'Close': '关闭',
    'Welcome Page': '欢迎页',
    'Leave blank to keep the existing encrypted value.': '留空表示保留当前加密值。',

  } as Record<string, string>)[label] ?? label)
  return (
    <div className="gpcfg-editor" role="group" aria-label={t('Agent UI')}>
      <div className="gpcfg-heading">
        <strong>{t('Agent UI')}</strong>
        {onClose ? <button type="button" className="gpcfg-btn" onClick={onClose}>{t('Close')}</button> : null}
      </div>
      <div className="gpui-grid">
        <div className="gpui-field">
          <label>{t('New Agent Override Passcode')}</label>
          <input className="gpcfg-input" type="password" autoComplete="off" value={agentUiPasscode} disabled={agentUiPasscodeClear} placeholder={agentUiPasscodeSet ? (isEnglish ? 'Set (encrypted); leave blank to keep' : '已设置（加密）；留空保持不变') : (isEnglish ? '6–64 characters' : '6–64 个字符')} aria-label={t('New Agent Override Passcode')} onChange={(event) => onChange({ agentUiPasscode: event.target.value })} />
          {agentUiPasscodeSet ? <label className="gpui-check"><input type="checkbox" checked={agentUiPasscodeClear} onChange={(event) => onChange({ agentUiPasscodeClear: event.target.checked })} /><span>{t('Clear Existing Override Passcode')}</span></label> : null}
        </div>
        <div className="gpui-field">
          <label>{t('New Uninstall Password')}</label>
          <input className="gpcfg-input" type="password" autoComplete="off" value={agentUiUninstallPassword} disabled={agentUiUninstallPasswordClear} placeholder={agentUiUninstallPasswordSet ? (isEnglish ? 'Set (encrypted); leave blank to keep' : '已设置（加密）；留空保持不变') : (isEnglish ? '6–32 characters' : '6–32 个字符')} aria-label={t('New Uninstall Password')} onChange={(event) => onChange({ agentUiUninstallPassword: event.target.value })} />
          {agentUiUninstallPasswordSet ? <label className="gpui-check"><input type="checkbox" checked={agentUiUninstallPasswordClear} onChange={(event) => onChange({ agentUiUninstallPasswordClear: event.target.checked })} /><span>{t('Clear Existing Uninstall Password')}</span></label> : null}
        </div>
        <div className="gpui-field">
          <label>{t('Agent User Override Timeout (minutes)')}</label>
          <input className="gpcfg-input" type="number" min={0} value={agentUiOverrideTimeout} placeholder="0" aria-label={t('Agent User Override Timeout (minutes)')} onChange={(event) => onChange({ agentUiOverrideTimeout: event.target.value })} />
        </div>
        <div className="gpui-field">
          <label>{t('Max Agent User Overrides')}</label>
          <input className="gpcfg-input" type="number" min={0} value={agentUiMaxOverrides} placeholder="0" aria-label={t('Max Agent User Overrides')} onChange={(event) => onChange({ agentUiMaxOverrides: event.target.value })} />
        </div>
        <div className="gpui-field gpui-wide">
          <label>{t('Welcome Page')}</label>
          <select className="gpcfg-input" value={agentUiWelcomePage} aria-label={t('Welcome Page')} onChange={(event) => onChange({ agentUiWelcomePage: event.target.value })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {welcomePageOptions.map((page) => <option key={page} value={page}>{page}</option>)}
            {agentUiWelcomePage && !welcomePageOptions.includes(agentUiWelcomePage) ? <option value={agentUiWelcomePage}>{agentUiWelcomePage}</option> : null}
          </select>
          <span className="gpcfg-hint">{t('Welcome page is an optional path shown to users at agent login.')}</span>
        </div>
      </div>
      <div className="gpcfg-hint">{t('Leave blank to keep the existing encrypted value.')}</div>
    </div>
  )
}
