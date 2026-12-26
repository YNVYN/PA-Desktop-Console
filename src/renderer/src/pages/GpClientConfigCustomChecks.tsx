import type { JSX } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type {
  GpClientConfigPlistKeyRow,
  GpClientConfigPlistRow,
  GpClientConfigRegistryKeyRow,
  GpClientConfigRegistryValueRow
} from './gpShared'
import './GpClientConfigGateways.css'

export interface GpClientConfigCustomChecksPatch {
  customRegistryKeys?: GpClientConfigRegistryKeyRow[]
  customPlists?: GpClientConfigPlistRow[]
}

interface GpClientConfigCustomChecksProps {
  customRegistryKeys: GpClientConfigRegistryKeyRow[]
  customPlists: GpClientConfigPlistRow[]
  isEnglish: boolean
  onChange: (patch: GpClientConfigCustomChecksPatch) => void
  onClose?: () => void
}

function newRegistryValue(): GpClientConfigRegistryValueRow {
  return { key: `custom-registry-value-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: '', valueData: '', negate: false }
}
function newRegistryKey(): GpClientConfigRegistryKeyRow {
  return { key: `custom-registry-key-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: '', defaultValueData: '', negate: false, values: [] }
}
function newPlistKey(): GpClientConfigPlistKeyRow {
  return { key: `custom-plist-key-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: '', value: '', negate: false }
}
function newPlist(): GpClientConfigPlistRow {
  return { key: `custom-plist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: '', negate: false, keys: [] }
}

export function GpClientConfigCustomChecks(props: GpClientConfigCustomChecksProps): JSX.Element {
  const { customRegistryKeys, customPlists, isEnglish, onChange, onClose } = props
  const t = (label: string): string => (isEnglish ? label : ({
    'Custom Checks': '自定义检查',
    'Windows Registry Keys': 'Windows 注册表键',
    'macOS Plists': 'macOS Plist',
    'Add Registry Key': '添加注册表键',
    'Add Plist': '添加 Plist',
    'Add Registry Value': '添加注册表值',
    'Add Plist Key': '添加 Plist 键',
    'Key Name': '键名称',
    'Default Value': '默认值',
    'Value Name': '值名称',
    'Value Data': '值数据',
    'Plist Name': 'Plist 名称',
    'Plist Key': 'Plist 键',
    'Value': '值',
    'Negate': '取反',
    'Remove': '移除',
    'Close': '关闭',
    'No registry keys configured.': '尚未配置注册表键。',
    'No plist checks configured.': '尚未配置 Plist 检查。',
    'Registry key checks apply to Windows clients and plist checks apply to macOS clients.': '注册表键检查适用于 Windows 客户端，Plist 检查适用于 macOS 客户端。',
    'Only the visible fields are changed; other custom check fields are preserved.': '仅修改当前展示的字段；自定义检查的其他字段原样保留。'
  } as Record<string, string>)[label] ?? label)

  const updateKey = (keyIdx: number, patch: Partial<GpClientConfigRegistryKeyRow>): void => {
    onChange({ customRegistryKeys: customRegistryKeys.map((row, index) => index === keyIdx ? { ...row, ...patch } : row) })
  }
  const updateValue = (keyIdx: number, valueIdx: number, patch: Partial<GpClientConfigRegistryValueRow>): void => {
    onChange({ customRegistryKeys: customRegistryKeys.map((row, index) => index === keyIdx ? { ...row, values: row.values.map((value, vIndex) => vIndex === valueIdx ? { ...value, ...patch } : value) } : row) })
  }
  const updatePlist = (plistIdx: number, patch: Partial<GpClientConfigPlistRow>): void => {
    onChange({ customPlists: customPlists.map((row, index) => index === plistIdx ? { ...row, ...patch } : row) })
  }
  const updatePlistKey = (plistIdx: number, keyIdx: number, patch: Partial<GpClientConfigPlistKeyRow>): void => {
    onChange({ customPlists: customPlists.map((row, index) => index === plistIdx ? { ...row, keys: row.keys.map((key, kIndex) => kIndex === keyIdx ? { ...key, ...patch } : key) } : row) })
  }

  return (
    <div className="gpcfg-editor" role="group" aria-label={t('Custom Checks')}>
      <div className="gpcfg-heading">
        <strong>{t('Custom Checks')}</strong>
        {onClose ? <button type="button" className="gpcfg-btn" onClick={onClose}>{t('Close')}</button> : null}
      </div>
      <div className="gpcfg-hint">{t('Registry key checks apply to Windows clients and plist checks apply to macOS clients.')}</div>
      <div className="gpcfg-section">
        <div className="gpcfg-section-head">
          <span>{t('Windows Registry Keys')}</span>
          <button type="button" className="gpcfg-btn" aria-label="Add registry key" onClick={() => onChange({ customRegistryKeys: [...customRegistryKeys, newRegistryKey()] })}><Plus size={12} />{t('Add Registry Key')}</button>
        </div>
        {customRegistryKeys.length === 0 ? <div className="gpcfg-hint">{t('No registry keys configured.')}</div> : customRegistryKeys.map((keyRow, keyIdx) => (
          <div className="gpcc-card" key={keyRow.key}>
            <div className="gpcc-card-head">
              <strong>{keyRow.name.trim() || `${t('Key Name')} ${keyIdx + 1}`}</strong>
              <button type="button" className="gpcc-icon-btn" aria-label={`Remove registry key ${keyIdx + 1}`} onClick={() => onChange({ customRegistryKeys: customRegistryKeys.filter((_, index) => index !== keyIdx) })}><Trash2 size={13} /></button>
            </div>
            <div className="gpcc-grid">
              <label>{t('Key Name')}<input className="gpcfg-input" value={keyRow.name} spellCheck={false} aria-label={`Registry key name ${keyIdx + 1}`} onChange={(event) => updateKey(keyIdx, { name: event.target.value })} /></label>
              <label>{t('Default Value')}<input className="gpcfg-input" value={keyRow.defaultValueData} spellCheck={false} aria-label={`Registry key default value ${keyIdx + 1}`} onChange={(event) => updateKey(keyIdx, { defaultValueData: event.target.value })} /></label>
              <label className="gpcc-check"><input type="checkbox" checked={keyRow.negate} aria-label={`Registry key negate ${keyIdx + 1}`} onChange={(event) => updateKey(keyIdx, { negate: event.target.checked })} /><span>{t('Negate')}</span></label>
            </div>
            <div className="gpcc-nested-head">
              <span>{t('Add Registry Value')}</span>
              <button type="button" className="gpcfg-btn" aria-label={`Add registry value ${keyIdx + 1}`} onClick={() => updateKey(keyIdx, { values: [...keyRow.values, newRegistryValue()] })}><Plus size={12} />{t('Add Registry Value')}</button>
            </div>
            {keyRow.values.length === 0 ? null : (
              <table className="gpcfg-table">
                <thead><tr><th>{t('Value Name')}</th><th>{t('Value Data')}</th><th>{t('Negate')}</th><th /></tr></thead>
                <tbody>
                  {keyRow.values.map((value, valueIdx) => (
                    <tr key={value.key}>
                      <td><input className="gpcfg-input" value={value.name} spellCheck={false} aria-label={`Registry value name ${keyIdx + 1}-${valueIdx + 1}`} onChange={(event) => updateValue(keyIdx, valueIdx, { name: event.target.value })} /></td>
                      <td><input className="gpcfg-input" value={value.valueData} spellCheck={false} aria-label={`Registry value data ${keyIdx + 1}-${valueIdx + 1}`} onChange={(event) => updateValue(keyIdx, valueIdx, { valueData: event.target.value })} /></td>
                      <td><input type="checkbox" checked={value.negate} aria-label={`Registry value negate ${keyIdx + 1}-${valueIdx + 1}`} onChange={(event) => updateValue(keyIdx, valueIdx, { negate: event.target.checked })} /></td>
                      <td><button type="button" className="gpcc-icon-btn" aria-label={`Remove registry value ${keyIdx + 1}-${valueIdx + 1}`} onClick={() => updateKey(keyIdx, { values: keyRow.values.filter((_, index) => index !== valueIdx) })}><Trash2 size={13} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))}
      </div>
      <div className="gpcfg-section">
        <div className="gpcfg-section-head">
          <span>{t('macOS Plists')}</span>
          <button type="button" className="gpcfg-btn" aria-label="Add plist" onClick={() => onChange({ customPlists: [...customPlists, newPlist()] })}><Plus size={12} />{t('Add Plist')}</button>
        </div>
        {customPlists.length === 0 ? <div className="gpcfg-hint">{t('No plist checks configured.')}</div> : customPlists.map((plistRow, plistIdx) => (
          <div className="gpcc-card" key={plistRow.key}>
            <div className="gpcc-card-head">
              <strong>{plistRow.name.trim() || `${t('Plist Name')} ${plistIdx + 1}`}</strong>
              <button type="button" className="gpcc-icon-btn" aria-label={`Remove plist ${plistIdx + 1}`} onClick={() => onChange({ customPlists: customPlists.filter((_, index) => index !== plistIdx) })}><Trash2 size={13} /></button>
            </div>
            <div className="gpcc-grid">
              <label>{t('Plist Name')}<input className="gpcfg-input" value={plistRow.name} spellCheck={false} aria-label={`Plist name ${plistIdx + 1}`} onChange={(event) => updatePlist(plistIdx, { name: event.target.value })} /></label>
              <label className="gpcc-check"><input type="checkbox" checked={plistRow.negate} aria-label={`Plist negate ${plistIdx + 1}`} onChange={(event) => updatePlist(plistIdx, { negate: event.target.checked })} /><span>{t('Negate')}</span></label>
            </div>
            <div className="gpcc-nested-head">
              <span>{t('Add Plist Key')}</span>
              <button type="button" className="gpcfg-btn" aria-label={`Add plist key ${plistIdx + 1}`} onClick={() => updatePlist(plistIdx, { keys: [...plistRow.keys, newPlistKey()] })}><Plus size={12} />{t('Add Plist Key')}</button>
            </div>
            {plistRow.keys.length === 0 ? null : (
              <table className="gpcfg-table">
                <thead><tr><th>{t('Plist Key')}</th><th>{t('Value')}</th><th>{t('Negate')}</th><th /></tr></thead>
                <tbody>
                  {plistRow.keys.map((key, keyIdx) => (
                    <tr key={key.key}>
                      <td><input className="gpcfg-input" value={key.name} spellCheck={false} aria-label={`Plist key name ${plistIdx + 1}-${keyIdx + 1}`} onChange={(event) => updatePlistKey(plistIdx, keyIdx, { name: event.target.value })} /></td>
                      <td><input className="gpcfg-input" value={key.value} spellCheck={false} aria-label={`Plist key value ${plistIdx + 1}-${keyIdx + 1}`} onChange={(event) => updatePlistKey(plistIdx, keyIdx, { value: event.target.value })} /></td>
                      <td><input type="checkbox" checked={key.negate} aria-label={`Plist key negate ${plistIdx + 1}-${keyIdx + 1}`} onChange={(event) => updatePlistKey(plistIdx, keyIdx, { negate: event.target.checked })} /></td>
                      <td><button type="button" className="gpcc-icon-btn" aria-label={`Remove plist key ${plistIdx + 1}-${keyIdx + 1}`} onClick={() => updatePlist(plistIdx, { keys: plistRow.keys.filter((_, index) => index !== keyIdx) })}><Trash2 size={13} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))}
      </div>
      <div className="gpcfg-hint">{t('Only the visible fields are changed; other custom check fields are preserved.')}</div>
    </div>
  )
}
