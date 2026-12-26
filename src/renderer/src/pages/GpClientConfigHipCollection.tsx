import type { JSX } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { GpClientConfigHipExclusionCategoryRow, GpClientConfigHipPlistRow, GpClientConfigHipRegistryKeyRow } from './gpShared'
import './GpClientConfigGateways.css'

export interface GpClientConfigHipCollectionPatch {
  hipCollectData?: boolean
  hipMaxWaitTime?: string
  hipCertProfile?: string
  hipWinRegistryKeys?: GpClientConfigHipRegistryKeyRow[]
  hipMacPlists?: GpClientConfigHipPlistRow[]
  hipWinProcesses?: string
  hipMacProcesses?: string
  hipLinuxProcesses?: string
  hipExclusionCategories?: GpClientConfigHipExclusionCategoryRow[]
}

interface GpClientConfigHipCollectionProps extends GpClientConfigHipCollectionPatch {
  isEnglish: boolean
  onChange: (patch: GpClientConfigHipCollectionPatch) => void
  onClose?: () => void
}

export function GpClientConfigHipCollection(props: GpClientConfigHipCollectionProps): JSX.Element {
  const { hipCollectData = true, hipMaxWaitTime = '20', hipCertProfile = '', hipWinRegistryKeys = [], hipMacPlists = [], hipWinProcesses = '', hipMacProcesses = '', hipLinuxProcesses = '', hipExclusionCategories = [], isEnglish, onChange, onClose } = props
  const t = (label: string): string => (isEnglish ? label : ({
    'HIP Collection': 'HIP 数据收集',
    'Collect HIP Data': '收集 HIP 数据',
    'Max Wait Time (seconds)': '最大等待时间（秒）',
    'Certificate Profile for HIP Processing': 'HIP 处理证书配置文件',
    'Close': '关闭',
    'Optional; if set, the profile must exist on the device.': '可选；如填写，配置文件必须已存在于设备上。',
    'Exclusion categories are preserved.': '排除类别会保留原值。',
    'Windows Registry Keys': 'Windows 注册表键',
    'macOS Plists': 'macOS Plist',
    'Process Lists': '进程列表',
    'Add Registry Key': '添加注册表键',
    'Add Plist': '添加 Plist',
    'Registry Key': '注册表键',
    'Registry Values': '注册表值',
    'Plist Name': 'Plist 名称',
    'Plist Keys': 'Plist 键',
    'Windows Processes': 'Windows 进程',
    'macOS Processes': 'macOS 进程',
    'Linux Processes': 'Linux 进程',
    'Optional; comma-separated values.': '可选；多个值用逗号分隔。',
    'Optional; comma-separated process names.': '可选；多个进程名用逗号分隔。',
    'Other HIP fields are preserved.': 'HIP 的其他字段会保留原值。',
    'Add': '添加',
    'Remove': '移除',
    'Exclusion Categories': '排除类别',
    'Add Category': '添加类别',
    'Category Name': '类别名称',
    'Add Vendor': '添加厂商',
    'Vendor Name': '厂商名称',
    'Products': '产品',
    'Optional; comma-separated product names.': '可选；多个产品名用逗号分隔。'
  } as Record<string, string>)[label] ?? label)
  const updateRegistryKey = (index: number, patch: Partial<GpClientConfigHipRegistryKeyRow>): void => {
    onChange({ hipWinRegistryKeys: hipWinRegistryKeys.map((row, i) => i === index ? { ...row, ...patch } : row) })
  }
  const updatePlist = (index: number, patch: Partial<GpClientConfigHipPlistRow>): void => {
    onChange({ hipMacPlists: hipMacPlists.map((row, i) => i === index ? { ...row, ...patch } : row) })
  }
  const updateExclusionCategory = (index: number, patch: Partial<GpClientConfigHipExclusionCategoryRow>): void => {
    onChange({ hipExclusionCategories: hipExclusionCategories.map((row, i) => i === index ? { ...row, ...patch } : row) })
  }
  const updateExclusionVendor = (categoryIndex: number, vendorIndex: number, patch: Partial<GpClientConfigHipExclusionCategoryRow['vendors'][number]>): void => {
    onChange({ hipExclusionCategories: hipExclusionCategories.map((row, i) => i === categoryIndex ? { ...row, vendors: row.vendors.map((vendor, vIndex) => vIndex === vendorIndex ? { ...vendor, ...patch } : vendor) } : row) })
  }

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
      <div className="gpcfg-section">
        <div className="gpcfg-section-head">
          <span>{t('Windows Registry Keys')}</span>
          <button type="button" className="gpcfg-btn" aria-label="Add HIP registry key" onClick={() => onChange({ hipWinRegistryKeys: [...hipWinRegistryKeys, { key: `hip-registry-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: '', values: '' }] })}><Plus size={12} />{t('Add Registry Key')}</button>
        </div>
        {hipWinRegistryKeys.length === 0 ? null : (
          <table className="gpcfg-table">
            <thead><tr><th>{t('Registry Key')}</th><th>{t('Registry Values')}</th><th /></tr></thead>
            <tbody>
              {hipWinRegistryKeys.map((row, index) => (
                <tr key={row.key}>
                  <td><input className="gpcfg-input" value={row.name} spellCheck={false} aria-label={`HIP registry key name ${index + 1}`} onChange={(event) => updateRegistryKey(index, { name: event.target.value })} /></td>
                  <td><input className="gpcfg-input" value={row.values} spellCheck={false} aria-label={`HIP registry key values ${index + 1}`} onChange={(event) => updateRegistryKey(index, { values: event.target.value })} /></td>
                  <td><button type="button" className="gpcc-icon-btn" aria-label={`Remove HIP registry key ${index + 1}`} onClick={() => onChange({ hipWinRegistryKeys: hipWinRegistryKeys.filter((_, i) => i !== index) })}><Trash2 size={13} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="gpcfg-hint">{t('Optional; comma-separated values.')}</div>
      </div>
      <div className="gpcfg-section">
        <div className="gpcfg-section-head"><span>{t('macOS Plists')}</span><button type="button" className="gpcfg-btn" aria-label="Add HIP plist" onClick={() => onChange({ hipMacPlists: [...hipMacPlists, { key: `hip-plist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: '', keys: '' }] })}><Plus size={12} />{t('Add Plist')}</button></div>
        {hipMacPlists.length === 0 ? null : (
          <table className="gpcfg-table">
            <thead><tr><th>{t('Plist Name')}</th><th>{t('Plist Keys')}</th><th /></tr></thead>
            <tbody>
              {hipMacPlists.map((row, index) => (
                <tr key={row.key}>
                  <td><input className="gpcfg-input" value={row.name} spellCheck={false} aria-label={`HIP plist name ${index + 1}`} onChange={(event) => updatePlist(index, { name: event.target.value })} /></td>
                  <td><input className="gpcfg-input" value={row.keys} spellCheck={false} aria-label={`HIP plist keys ${index + 1}`} onChange={(event) => updatePlist(index, { keys: event.target.value })} /></td>
                  <td><button type="button" className="gpcc-icon-btn" aria-label={`Remove HIP plist ${index + 1}`} onClick={() => onChange({ hipMacPlists: hipMacPlists.filter((_, i) => i !== index) })}><Trash2 size={13} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="gpcfg-hint">{t('Optional; comma-separated values.')}</div>
      </div>
      <div className="gpcfg-section">
        <div className="gpcfg-section-head"><span>{t('Process Lists')}</span></div>
        <div className="gpui-grid">
          <div className="gpui-field"><label>{t('Windows Processes')}</label><input className="gpcfg-input" value={hipWinProcesses} spellCheck={false} aria-label={t('Windows Processes')} onChange={(event) => onChange({ hipWinProcesses: event.target.value })} /></div>
          <div className="gpui-field"><label>{t('macOS Processes')}</label><input className="gpcfg-input" value={hipMacProcesses} spellCheck={false} aria-label={t('macOS Processes')} onChange={(event) => onChange({ hipMacProcesses: event.target.value })} /></div>
          <div className="gpui-field"><label>{t('Linux Processes')}</label><input className="gpcfg-input" value={hipLinuxProcesses} spellCheck={false} aria-label={t('Linux Processes')} onChange={(event) => onChange({ hipLinuxProcesses: event.target.value })} /></div>
        </div>
        <div className="gpcfg-hint">{t('Optional; comma-separated process names.')}</div>
      </div>
      <div className="gpcfg-section">
        <div className="gpcfg-section-head">
          <span>{t('Exclusion Categories')}</span>
          <button type="button" className="gpcfg-btn" aria-label="Add HIP exclusion category" onClick={() => onChange({ hipExclusionCategories: [...hipExclusionCategories, { key: `hip-exclusion-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: '', vendors: [] }] })}><Plus size={12} />{t('Add Category')}</button>
        </div>
        {hipExclusionCategories.length === 0 ? null : hipExclusionCategories.map((category, categoryIndex) => (
          <div className="gpcc-card" key={category.key}>
            <div className="gpcc-card-head">
              <strong>{category.name.trim() || `${t('Category Name')} ${categoryIndex + 1}`}</strong>
              <button type="button" className="gpcc-icon-btn" aria-label={`Remove HIP exclusion category ${categoryIndex + 1}`} onClick={() => onChange({ hipExclusionCategories: hipExclusionCategories.filter((_, index) => index !== categoryIndex) })}><Trash2 size={13} /></button>
            </div>
            <div className="gpcc-grid">
              <label>{t('Category Name')}<input className="gpcfg-input" value={category.name} spellCheck={false} aria-label={`HIP exclusion category name ${categoryIndex + 1}`} onChange={(event) => updateExclusionCategory(categoryIndex, { name: event.target.value })} /></label>
              <button type="button" className="gpcfg-btn" aria-label={`Add HIP exclusion vendor ${categoryIndex + 1}`} onClick={() => updateExclusionCategory(categoryIndex, { vendors: [...category.vendors, { key: `hip-exclusion-vendor-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: '', products: '' }] })}><Plus size={12} />{t('Add Vendor')}</button>
            </div>
            {category.vendors.length === 0 ? null : (
              <table className="gpcfg-table" style={{ marginTop: 6 }}>
                <thead><tr><th>{t('Vendor Name')}</th><th>{t('Products')}</th><th /></tr></thead>
                <tbody>
                  {category.vendors.map((vendor, vendorIndex) => (
                    <tr key={vendor.key}>
                      <td><input className="gpcfg-input" value={vendor.name} spellCheck={false} aria-label={`HIP exclusion vendor name ${categoryIndex + 1}-${vendorIndex + 1}`} onChange={(event) => updateExclusionVendor(categoryIndex, vendorIndex, { name: event.target.value })} /></td>
                      <td><input className="gpcfg-input" value={vendor.products} spellCheck={false} aria-label={`HIP exclusion products ${categoryIndex + 1}-${vendorIndex + 1}`} onChange={(event) => updateExclusionVendor(categoryIndex, vendorIndex, { products: event.target.value })} /></td>
                      <td><button type="button" className="gpcc-icon-btn" aria-label={`Remove HIP exclusion vendor ${categoryIndex + 1}-${vendorIndex + 1}`} onClick={() => updateExclusionCategory(categoryIndex, { vendors: category.vendors.filter((_, index) => index !== vendorIndex) })}><Trash2 size={13} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="gpcfg-hint">{t('Optional; comma-separated product names.')}</div>
          </div>
        ))}
      </div>
      <div className="gpcfg-hint">{t('Other HIP fields are preserved.')}</div>
    </div>
  )
}
