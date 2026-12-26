import type { JSX } from 'react'
import './GpClientConfigGateways.css'

export interface GpClientConfigHipCollectionPatch {
  hipCollectData?: boolean
  hipMaxWaitTime?: string
  hipCertProfile?: string
}

interface GpClientConfigHipCollectionProps extends GpClientConfigHipCollectionPatch {
  isEnglish: boolean
  onChange: (patch: GpClientConfigHipCollectionPatch) => void
  onClose?: () => void
}

export function GpClientConfigHipCollection(props: GpClientConfigHipCollectionProps): JSX.Element {
  const { hipCollectData = true, hipMaxWaitTime = '20', hipCertProfile = '', isEnglish, onChange, onClose } = props
  const t = (label: string): string => (isEnglish ? label : ({
    'HIP Collection': 'HIP 数据收集',
    'Collect HIP Data': '收集 HIP 数据',
    'Max Wait Time (seconds)': '最大等待时间（秒）',
    'Certificate Profile for HIP Processing': 'HIP 处理证书配置文件',
    'Close': '关闭',
    'Optional; if set, the profile must exist on the device.': '可选；如填写，配置文件必须已存在于设备上。',
    'Custom checks and exclusion categories are preserved.': '自定义检查和排除类别会保留原值。'
  } as Record<string, string>)[label] ?? label)
  return (
    <div className="gpcfg-editor" role="group" aria-label={t('HIP Collection')}>
      <div className="gpcfg-heading">
        <strong>{t('HIP Collection')}</strong>
        {onClose ? <button type="button" className="gpcfg-btn" onClick={onClose}>{t('Close')}</button> : null}
      </div>
      <div className="gpui-grid">
        <div className="gpui-field">
          <label className="gpui-check"><input type="checkbox" checked={hipCollectData} aria-label={t('Collect HIP Data')} onChange={(event) => onChange({ hipCollectData: event.target.checked })} /><span>{t('Collect HIP Data')}</span></label>
        </div>
        <div className="gpui-field">
          <label>{t('Max Wait Time (seconds)')}</label>
          <input className="gpcfg-input" type="number" min={10} max={60} value={hipMaxWaitTime} aria-label={t('Max Wait Time (seconds)')} onChange={(event) => onChange({ hipMaxWaitTime: event.target.value })} />
        </div>
        <div className="gpui-field gpui-wide">
          <label>{t('Certificate Profile for HIP Processing')}</label>
          <input className="gpcfg-input" value={hipCertProfile} spellCheck={false} aria-label={t('Certificate Profile for HIP Processing')} onChange={(event) => onChange({ hipCertProfile: event.target.value })} />
          <span className="gpcfg-hint">{t('Optional; if set, the profile must exist on the device.')}</span>
        </div>
      </div>
      <div className="gpcfg-hint">{t('Custom checks and exclusion categories are preserved.')}</div>
    </div>
  )
}
