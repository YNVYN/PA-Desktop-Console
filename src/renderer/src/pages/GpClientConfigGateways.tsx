import type { JSX } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { GpClientConfigGatewayRow } from './gpShared'
import './GpClientConfigGateways.css'

export interface GpClientConfigGatewaysPatch {
  internalGateways?: GpClientConfigGatewayRow[]
  externalGateways?: GpClientConfigGatewayRow[]
  externalCutoffTime?: string
}

interface GpClientConfigGatewaysProps {
  internalGateways: GpClientConfigGatewayRow[]
  externalGateways: GpClientConfigGatewayRow[]
  externalCutoffTime: string
  isEnglish: boolean
  onChange: (patch: GpClientConfigGatewaysPatch) => void
  onClose?: () => void
}

function newGatewayRow(): GpClientConfigGatewayRow {
  return {
    key: `client-gateway-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: '',
    addressType: 'fqdn',
    address: '',
    sourceIps: ''
  }
}

function updateGateway(rows: GpClientConfigGatewayRow[], key: string, patch: Partial<GpClientConfigGatewayRow>): GpClientConfigGatewayRow[] {
  return rows.map((row) => (row.key === key ? { ...row, ...patch } : row))
}

export function GpClientConfigGateways(props: GpClientConfigGatewaysProps): JSX.Element {
  const { internalGateways, externalGateways, externalCutoffTime, isEnglish, onChange, onClose } = props
  const sectionLabel = (label: string): string => (isEnglish ? label : ({
    'Internal Gateways': '内部网关',
    'External Gateways': '外部网关',
    'Add Internal Gateway': '添加内部网关',
    'Add External Gateway': '添加外部网关',
    'Gateway Name': '网关名称',
    'Address Type': '地址类型',
    'Address': '地址',
    'Source IP': '源 IP',
    'Cutoff Time': '发现超时',
    'Remove': '移除',
    'Gateways': '网关',
    'Close': '关闭',
    'FQDN': 'FQDN',
    'IPv4': 'IPv4',
    'IPv6': 'IPv6',
    'Optional; comma-separated source IP subnets or ranges.': '可选；多个源 IP 子网或范围用逗号分隔。',
    'Only the visible fields are changed; other gateway fields are preserved.': '仅修改当前展示的字段；网关的其他字段原样保留。'
  } as Record<string, string>)[label] ?? label)

  const renderRows = (rows: GpClientConfigGatewayRow[], internal: boolean): JSX.Element => (
    <table className="gpcfg-table">
      <thead>
        <tr>
          <th>{sectionLabel('Gateway Name')}</th>
          <th>{sectionLabel('Address Type')}</th>
          <th>{sectionLabel('Address')}</th>
          {internal ? <th>{sectionLabel('Source IP')}</th> : null}
          <th />
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr><td className="gpcfg-empty" colSpan={internal ? 5 : 4}>{isEnglish ? 'No gateways configured.' : '尚未配置网关。'}</td></tr>
        ) : rows.map((row, index) => (
          <tr key={row.key}>
            <td><input className="gpcfg-input" value={row.name} spellCheck={false} aria-label={`${internal ? 'Internal' : 'External'} gateway name ${index + 1}`} onChange={(event) => {
              if (internal) onChange({ internalGateways: updateGateway(rows, row.key, { name: event.target.value }) })
              else onChange({ externalGateways: updateGateway(rows, row.key, { name: event.target.value }) })
            }} /></td>
            <td><select className="gpcfg-input" value={row.addressType} aria-label={`${internal ? 'Internal' : 'External'} gateway type ${index + 1}`} onChange={(event) => {
              const addressType = event.target.value as GpClientConfigGatewayRow['addressType']
              if (internal) onChange({ internalGateways: updateGateway(rows, row.key, { addressType }) })
              else onChange({ externalGateways: updateGateway(rows, row.key, { addressType }) })
            }}>
              <option value="fqdn">{sectionLabel('FQDN')}</option>
              <option value="ipv4">{sectionLabel('IPv4')}</option>
              <option value="ipv6">{sectionLabel('IPv6')}</option>
            </select></td>
            <td><input className="gpcfg-input" value={row.address} spellCheck={false} aria-label={`${internal ? 'Internal' : 'External'} gateway address ${index + 1}`} onChange={(event) => {
              if (internal) onChange({ internalGateways: updateGateway(rows, row.key, { address: event.target.value }) })
              else onChange({ externalGateways: updateGateway(rows, row.key, { address: event.target.value }) })
            }} /></td>
            {internal ? <td><input className="gpcfg-input" value={row.sourceIps} spellCheck={false} aria-label={`Internal gateway source IP ${index + 1}`} onChange={(event) => onChange({ internalGateways: updateGateway(rows, row.key, { sourceIps: event.target.value }) })} /></td> : null}
            <td><button type="button" className="gpcfg-icon-btn" title={sectionLabel('Remove')} aria-label={`${internal ? 'Remove internal' : 'Remove external'} gateway ${index + 1}`} onClick={() => {
              if (internal) onChange({ internalGateways: rows.filter((item) => item.key !== row.key) })
              else onChange({ externalGateways: rows.filter((item) => item.key !== row.key) })
            }}><Trash2 size={13} /></button></td>
          </tr>
        ))}
      </tbody>
    </table>
  )

  const givenName = (rows: GpClientConfigGatewayRow[]): string => rows[0]?.name.trim() || sectionLabel('Gateways')
  return (
    <div className="gpcfg-editor" role="group" aria-label={sectionLabel('Gateways')}>
      <div className="gpcfg-heading">
        <strong>{sectionLabel('Gateways')}{internalGateways[0]?.name || externalGateways[0]?.name ? `: ${givenName(internalGateways.length ? internalGateways : externalGateways)}` : ''}</strong>
        {onClose ? <button type="button" className="gpcfg-btn" onClick={onClose}>{sectionLabel('Close')}</button> : null}
      </div>
      <div className="gpcfg-section">
        <div className="gpcfg-section-head">
          <span>{sectionLabel('Internal Gateways')}</span>
          <button type="button" className="gpcfg-btn" aria-label={sectionLabel('Add Internal Gateway')} onClick={() => onChange({ internalGateways: [...internalGateways, newGatewayRow()] })}><Plus size={12} />{sectionLabel('Add Internal Gateway')}</button>
        </div>
        {renderRows(internalGateways, true)}
        <div className="gpcfg-hint">{sectionLabel('Optional; comma-separated source IP subnets or ranges.')}</div>
      </div>
      <div className="gpcfg-section">
        <div className="gpcfg-section-head">
          <span>{sectionLabel('External Gateways')}</span>
          <button type="button" className="gpcfg-btn" aria-label={sectionLabel('Add External Gateway')} onClick={() => onChange({ externalGateways: [...externalGateways, newGatewayRow()] })}><Plus size={12} />{sectionLabel('Add External Gateway')}</button>
        </div>
        <div className="gpcfg-cutoff">
          <label>{sectionLabel('Cutoff Time')}
            <input className="gpcfg-input" type="number" min={0} max={10} value={externalCutoffTime} aria-label={isEnglish ? 'External cutoff time' : '外部网关发现超时'} onChange={(event) => onChange({ externalCutoffTime: event.target.value })} />
          </label>
          <span>{isEnglish ? 'seconds (0–10)' : '秒（0–10）'}</span>
        </div>
        {renderRows(externalGateways, false)}
      </div>
      <div className="gpcfg-hint">{sectionLabel('Only the visible fields are changed; other gateway fields are preserved.')}</div>
    </div>
  )
}
