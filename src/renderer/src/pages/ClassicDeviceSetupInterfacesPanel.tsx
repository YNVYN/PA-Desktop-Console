import type { JSX } from 'react'
import { useApp } from '../lib/app-context'
import { CwGrid } from './classic/CwKit'
import './classic/cwui.css'

/**
 * Device > Setup > Interfaces is a read-only management interface status grid
 * in the real WebUI. It is not the Network > Interfaces configuration grid;
 * this panel only reports the management address and enabled services.
 */
export function ClassicDeviceSetupInterfacesPanel(): JSX.Element {
  const { language, session, snapshot } = useApp()
  const isEnglish = language === 'en'
  type ManagementRow = { name: string; enabled: boolean; speed: string; address: string; services: string }
  const address = snapshot.info?.ipAddress || session.host
  if (!address) return <div />
  const rows: ManagementRow[] = [{
    name: isEnglish ? 'Management' : '管理接口',
    enabled: true,
    speed: 'auto-negotiate',
    address,
    services: isEnglish ? 'Ping,HTTPS,SSH' : 'Ping、HTTPS、SSH'
  }]
  const columns = [
    { key: 'name', label: isEnglish ? 'INTERFACE NAME' : '接口名称', width: 260, render: (row: ManagementRow) => <span className="cwui-setup-iface-name">{row.name}</span> },
    { key: 'enabled', label: isEnglish ? 'ENABLED' : '启用', width: 120, render: (row: ManagementRow) => (
      <input type="checkbox" checked={row.enabled} readOnly disabled aria-label={isEnglish ? 'Enabled' : '启用'} />
    ) },
    { key: 'speed', label: isEnglish ? 'SPEED' : '速率', width: 210, render: (row: ManagementRow) => row.speed },
    { key: 'address', label: isEnglish ? 'IP ADDRESS' : 'IP 地址', width: 210, render: (row: ManagementRow) => row.address },
    { key: 'services', label: isEnglish ? 'SERVICES ENABLED' : '启用的服务', width: 320, render: (row: ManagementRow) => row.services }
  ]
  return (
    <div className="cwui-classic-scope cwui-setup-interfaces-panel">
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.name} selectedKeys={[]} onSelectKeys={() => undefined} isEnglish={isEnglish} showCheckboxes={false} />
    </div>
  )
}
