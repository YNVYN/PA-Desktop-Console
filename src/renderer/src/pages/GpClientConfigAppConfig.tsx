import type { JSX } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { GpClientConfigAppConfigRow } from './gpShared'
import './GpClientConfigGateways.css'

export interface GpClientConfigAppConfigPatch {
  gpAppConfigs?: GpClientConfigAppConfigRow[]
}

interface GpClientConfigAppConfigProps extends GpClientConfigAppConfigPatch {
  isEnglish: boolean
  onChange: (patch: GpClientConfigAppConfigPatch) => void
  onClose?: () => void
}

export function GpClientConfigAppConfig(props: GpClientConfigAppConfigProps): JSX.Element {
  const { gpAppConfigs = [], isEnglish, onChange, onClose } = props
  const t = (label: string): string => (isEnglish ? label : ({
    'GP App Config': 'GP 应用配置',
    'Add Config Entry': '添加配置条目',
    'Config Name': '配置名称',
    'Values': '值',
    'Close': '关闭',
    'App config entries are arbitrary key/value pairs read from and written to gp-app-config.': '应用配置条目是 gp-app-config 中的任意键值对。',
    'Multiple values are comma-separated; other app config fields are preserved.': '多个值用逗号分隔；应用配置的其他字段原样保留。'
  } as Record<string, string>)[label] ?? label)
  const update = (index: number, patch: Partial<GpClientConfigAppConfigRow>): void => {
    onChange({ gpAppConfigs: gpAppConfigs.map((row, i) => i === index ? { ...row, ...patch } : row) })
  }
  return (
    <div className="gpcfg-editor" role="group" aria-label={t('GP App Config')}>
      <div className="gpcfg-heading">
        <strong>{t('GP App Config')}</strong>
        {onClose ? <button type="button" className="gpcfg-btn" onClick={onClose}>{t('Close')}</button> : null}
      </div>
      <div className="gpcfg-hint">{t('App config entries are arbitrary key/value pairs read from and written to gp-app-config.')}</div>
      <div className="gpcfg-section">
        <div className="gpcfg-section-head">
          <span>{t('GP App Config')}</span>
          <button type="button" className="gpcfg-btn" aria-label="Add GP app config entry" onClick={() => onChange({ gpAppConfigs: [...gpAppConfigs, { key: `gp-app-config-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: '', values: '' }] })}><Plus size={12} />{t('Add Config Entry')}</button>
        </div>
        {gpAppConfigs.length === 0 ? null : (
          <table className="gpcfg-table">
            <thead><tr><th>{t('Config Name')}</th><th>{t('Values')}</th><th /></tr></thead>
            <tbody>
              {gpAppConfigs.map((row, index) => (
                <tr key={row.key}>
                  <td><input className="gpcfg-input" value={row.name} spellCheck={false} aria-label={`GP app config name ${index + 1}`} onChange={(event) => update(index, { name: event.target.value })} /></td>
                  <td><input className="gpcfg-input" value={row.values} spellCheck={false} aria-label={`GP app config values ${index + 1}`} onChange={(event) => update(index, { values: event.target.value })} /></td>
                  <td><button type="button" className="gpcc-icon-btn" aria-label={`Remove GP app config ${index + 1}`} onClick={() => onChange({ gpAppConfigs: gpAppConfigs.filter((_, i) => i !== index) })}><Trash2 size={13} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="gpcfg-hint">{t('Multiple values are comma-separated; other app config fields are preserved.')}</div>
      </div>
    </div>
  )
}
