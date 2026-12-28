import type { JSX } from 'react'
import { useState } from 'react'
import type { PortalClientConfigRow } from '../GlobalProtectPortalsPage'
import type { GpClientConfigGatewayRow } from '../gpShared'
import { GP_OS_OPTIONS } from '../gpShared'
import { GpClientConfigAuthOverride } from '../GpClientConfigAuthOverride'
import { GpClientConfigAgentUi } from '../GpClientConfigAgentUi'
import { GpClientConfigCustomChecks } from '../GpClientConfigCustomChecks'
import { GpClientConfigHipCollection } from '../GpClientConfigHipCollection'
import { GpClientConfigAppConfig } from '../GpClientConfigAppConfig'
import { CwDialog, CwFormRow, CwTagInput, CwTagSelect } from './CwKit'
import '../ClassicGlobalProtectAgent.css'

type DetailTab = 'authentication' | 'criteria' | 'internal' | 'external' | 'app' | 'hip'

const DETAIL_TABS: Array<{ key: DetailTab; en: string; zh: string }> = [
  { key: 'authentication', en: 'Authentication', zh: '认证' },
  { key: 'criteria', en: 'Config Selection Criteria', zh: '配置选择条件' },
  { key: 'internal', en: 'Internal', zh: '内部' },
  { key: 'external', en: 'External', zh: '外部' },
  { key: 'app', en: 'App', zh: '应用' },
  { key: 'hip', en: 'HIP Data Collection', zh: 'HIP 数据收集' }
]

function newGatewayRow(): GpClientConfigGatewayRow {
  return {
    key: `client-gateway-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: '',
    addressType: 'fqdn',
    address: '',
    sourceIps: ''
  }
}

function GatewayEditor({
  rows,
  internal,
  isEnglish,
  onChange
}: {
  rows: GpClientConfigGatewayRow[]
  internal: boolean
  isEnglish: boolean
  onChange: (rows: GpClientConfigGatewayRow[]) => void
}): JSX.Element {
  const patchRow = (key: string, patch: Partial<GpClientConfigGatewayRow>): void => {
    onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  }
  return (
    <div className="gpcc-gateway-editor">
      <div className="gpcc-subhead">
        <strong>{isEnglish ? (internal ? 'Internal Gateways' : 'External Gateways') : (internal ? '内部网关' : '外部网关')}</strong>
        <button type="button" className="cwui-btn gpcc-add" onClick={() => onChange([...rows, newGatewayRow()])}>
          {isEnglish ? (internal ? 'Add Internal Gateway' : 'Add External Gateway') : (internal ? '添加内部网关' : '添加外部网关')}
        </button>
      </div>
      <table className="gpcc-gateway-table">
        <thead>
          <tr>
            <th>{isEnglish ? 'Name' : '名称'}</th>
            <th>{isEnglish ? 'Address Type' : '地址类型'}</th>
            <th>{isEnglish ? 'Address' : '地址'}</th>
            {internal ? <th>{isEnglish ? 'Source IP' : '源 IP'}</th> : null}
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={internal ? 5 : 4} className="gpcc-empty">{isEnglish ? 'No gateways configured.' : '尚未配置网关。'}</td></tr>
          ) : rows.map((row, index) => (
            <tr key={row.key}>
              <td><input className="cwui-input" value={row.name} spellCheck={false} aria-label={`${internal ? 'Internal' : 'External'} gateway name ${index + 1}`} onChange={(event) => patchRow(row.key, { name: event.target.value })} /></td>
              <td>
                <select className="cwui-select" value={row.addressType} aria-label={`${internal ? 'Internal' : 'External'} gateway type ${index + 1}`} onChange={(event) => patchRow(row.key, { addressType: event.target.value as GpClientConfigGatewayRow['addressType'] })}>
                  <option value="fqdn">FQDN</option>
                  <option value="ipv4">IPv4</option>
                  <option value="ipv6">IPv6</option>
                </select>
              </td>
              <td><input className="cwui-input" value={row.address} spellCheck={false} aria-label={`${internal ? 'Internal' : 'External'} gateway address ${index + 1}`} onChange={(event) => patchRow(row.key, { address: event.target.value })} /></td>
              {internal ? <td><input className="cwui-input" value={row.sourceIps} spellCheck={false} aria-label={`Internal gateway source IP ${index + 1}`} onChange={(event) => patchRow(row.key, { sourceIps: event.target.value })} /></td> : null}
              <td><button type="button" className="cwui-btn" onClick={() => onChange(rows.filter((item) => item.key !== row.key))}>{isEnglish ? 'Remove' : '移除'}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export interface GpClientConfigDetailDialogProps {
  row: PortalClientConfigRow
  isEnglish: boolean
  certificates: string[]
  certificateProfiles: string[]
  welcomePages: string[]
  onSave: (row: PortalClientConfigRow) => void
  onCancel: () => void
}

/**
 * WebUI-aligned detail editor for one GlobalProtect Portal client-config entry.
 * The six tabs mirror the real "Configs" dialog; complex sub-configs reuse the
 * existing field-level panel components so no serialized field is dropped.
 */
export function GpClientConfigDetailDialog({
  row,
  isEnglish,
  certificates,
  certificateProfiles,
  welcomePages,
  onSave,
  onCancel
}: GpClientConfigDetailDialogProps): JSX.Element {
  const [draft, setDraft] = useState<PortalClientConfigRow>(row)
  const [tab, setTab] = useState<DetailTab>('authentication')
  const update = (patch: Partial<PortalClientConfigRow>): void => setDraft((current) => ({ ...current, ...patch }))
  const t = (zh: string, en: string): string => (isEnglish ? en : zh)

  return (
    <CwDialog
      title="Configs"
      isEnglish={isEnglish}
      width={800}
      className="cwui-agent-detail"
      onCancel={onCancel}
      onConfirm={() => onSave(draft)}
      confirmDisabled={!draft.name.trim()}
      confirmLabel={isEnglish ? 'OK' : '确定'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
    >
      <div className="cwui-dialog-tabs" role="tablist">
        {DETAIL_TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={`cwui-dialog-tab ${tab === item.key ? 'is-active' : ''}`}
            onClick={() => setTab(item.key)}
          >
            {isEnglish ? item.en : item.zh}
          </button>
        ))}
      </div>
      <div className="cwui-agent-detail-body cwui-form">
        {tab === 'authentication' ? (
          <>
            <CwFormRow label={t('名称', 'Name')}>
              <input id="cw-gp-agent-detail-name" className="cwui-input" value={draft.name} maxLength={31} spellCheck={false} onChange={(event) => update({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={t('客户端证书', 'Client Certificate')}>
              <div className="cwui-combo-pair">
                <select id="cw-gp-agent-detail-cert-mode" className="cwui-select" value={draft.clientCertificateMode} onChange={(event) => update({ clientCertificateMode: event.target.value as PortalClientConfigRow['clientCertificateMode'] })}>
                  <option value="">{t('无', 'None')}</option>
                  <option value="local">{t('本地', 'Local')}</option>
                  <option value="scep">SCEP</option>
                </select>
                <input id="cw-gp-agent-detail-cert" className="cwui-input" list="cw-gp-agent-detail-cert-list" value={draft.clientCertificate} spellCheck={false} disabled={!draft.clientCertificateMode} placeholder={t('证书名称', 'Certificate')} onChange={(event) => update({ clientCertificate: event.target.value })} />
                <datalist id="cw-gp-agent-detail-cert-list">{certificates.map((name) => <option key={name} value={name} />)}</datalist>
              </div>
              <div className="cwui-agent-help">{t('所选客户端证书（含私钥）会安装到客户端计算机。', 'The selected client certificate including its private key will be installed on client machines.')}</div>
            </CwFormRow>
            <CwFormRow label={t('保存用户凭据', 'Save User Credentials')}>
              <select id="cw-gp-agent-detail-save-credentials" className="cwui-select" value={draft.saveUserCredentials} onChange={(event) => update({ saveUserCredentials: event.target.value as PortalClientConfigRow['saveUserCredentials'] })}>
                <option value="0">{t('否', 'No')}</option>
                <option value="1">{t('是', 'Yes')}</option>
                <option value="2">{t('仅用户名', 'Username Only')}</option>
                <option value="3">{t('仅指纹', 'Only with Fingerprint')}</option>
              </select>
            </CwFormRow>
            <GpClientConfigAuthOverride
              authOverrideGenerateCookie={draft.authOverrideGenerateCookie}
              authOverrideAcceptCookie={draft.authOverrideAcceptCookie}
              authOverrideLifetimeUnit={draft.authOverrideLifetimeUnit}
              authOverrideLifetimeValue={draft.authOverrideLifetimeValue}
              authOverrideCert={draft.authOverrideCert}
              isEnglish={isEnglish}
              onChange={(patch) => update(patch)}
            />
            <fieldset className="cwui-fieldset">
              <legend>{t('需要动态密码的组件（双因素认证）', 'Components that Require Dynamic Passwords (Two-Factor Authentication)')}</legend>
              <div className="cwui-agent-help">{t('选择使用动态密码（如一次性密码）而非保存凭据进行认证的选项。选中后，用户每次都会被要求重新输入凭据。', 'Select the options that will use dynamic passwords like one-time password (OTP) to authenticate users as opposed to using saved credentials. As a result, the user will always be prompted to enter new credentials for each selected option.')}</div>
              <div className="cwui-agent-check-grid">
                <label className="cwui-check"><input id="cw-gp-agent-detail-portal2fa" type="checkbox" checked={draft.portal2fa} onChange={(event) => update({ portal2fa: event.target.checked })} /><span>{t('门户', 'Portal')}</span></label>
                <label className="cwui-check"><input id="cw-gp-agent-detail-manual2fa" type="checkbox" checked={draft.manualOnlyGateway2fa} onChange={(event) => update({ manualOnlyGateway2fa: event.target.checked })} /><span>{t('外部网关 - 仅手动', 'External gateways-manual only')}</span></label>
                <label className="cwui-check"><input id="cw-gp-agent-detail-internal2fa" type="checkbox" checked={draft.internalGateway2fa} onChange={(event) => update({ internalGateway2fa: event.target.checked })} /><span>{t('内部网关 - 全部', 'Internal gateways-all')}</span></label>
                <label className="cwui-check"><input id="cw-gp-agent-detail-auto2fa" type="checkbox" checked={draft.autoDiscoveryExternalGateway2fa} onChange={(event) => update({ autoDiscoveryExternalGateway2fa: event.target.checked })} /><span>{t('外部网关 - 自动发现', 'External gateways-auto discovery')}</span></label>
              </div>
            </fieldset>
          </>
        ) : null}
        {tab === 'criteria' ? (
          <>
            <CwFormRow label={t('刷新配置', 'Refresh Config')}>
              <label className="cwui-check"><input id="cw-gp-agent-detail-refresh" type="checkbox" checked={draft.refreshConfig} onChange={(event) => update({ refreshConfig: event.target.checked })} /><span>{t('允许客户端刷新配置', 'Allow client to refresh configuration')}</span></label>
            </CwFormRow>
            <CwFormRow label="OS">
              <CwTagSelect value={draft.os.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(items) => update({ os: items.join(', ') })} options={GP_OS_OPTIONS} isEnglish={isEnglish} exclusiveAny inputId="cw-gp-agent-detail-os" />
            </CwFormRow>
            <CwFormRow label={t('用户/用户组', 'User/User Group')}>
              <CwTagInput value={draft.sourceUser.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(items) => update({ sourceUser: items.join(', ') })} isEnglish={isEnglish} inputId="cw-gp-agent-detail-source-user" placeholder="any" exclusiveAny />
            </CwFormRow>
            <fieldset className="cwui-fieldset">
              <legend>{t('设备检查', 'Device Checks')}</legend>
              <CwFormRow label={t('序列号检查', 'Serial Number Check')}>
                <select id="cw-gp-agent-detail-serial" className="cwui-select" value={draft.machineAccountWithSerial} onChange={(event) => update({ machineAccountWithSerial: event.target.value as PortalClientConfigRow['machineAccountWithSerial'] })}>
                  <option value="">{t('无', 'None')}</option>
                  <option value="no">{t('否', 'No')}</option>
                  <option value="yes">{t('是', 'Yes')}</option>
                </select>
              </CwFormRow>
              <CwFormRow label={t('计算机证书检查', 'Machine Certificate Check')}>
                <select id="cw-gp-agent-detail-cert-profile" className="cwui-select" value={draft.certificateProfile} onChange={(event) => update({ certificateProfile: event.target.value })}>
                  <option value="">{t('无', 'None')}</option>
                  {certificateProfiles.map((name) => <option key={name} value={name}>{name}</option>)}
                  {draft.certificateProfile && !certificateProfiles.includes(draft.certificateProfile) ? <option value={draft.certificateProfile}>{draft.certificateProfile}</option> : null}
                </select>
              </CwFormRow>
            </fieldset>
            <GpClientConfigCustomChecks
              customRegistryKeys={draft.customRegistryKeys}
              customPlists={draft.customPlists}
              isEnglish={isEnglish}
              onChange={(patch) => update(patch)}
            />
          </>
        ) : null}
        {tab === 'internal' ? (
          <>
            <fieldset className="cwui-fieldset">
              <legend>{t('内部主机检测 IPv4', 'Internal Host Detection IPv4')}</legend>
              <CwFormRow label={t('IP 地址', 'IP Address')}>
                <input id="cw-gp-agent-detail-ihd-ip" className="cwui-input" value={draft.internalHostIp} spellCheck={false} onChange={(event) => update({ internalHostIp: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={t('主机名', 'Hostname')}>
                <input id="cw-gp-agent-detail-ihd-host" className="cwui-input" value={draft.internalHostHostname} spellCheck={false} onChange={(event) => update({ internalHostHostname: event.target.value })} />
              </CwFormRow>
            </fieldset>
            <fieldset className="cwui-fieldset">
              <legend>{t('内部主机检测 IPv6', 'Internal Host Detection IPv6')}</legend>
              <CwFormRow label={t('IP 地址', 'IP Address')}>
                <input id="cw-gp-agent-detail-ihd6-ip" className="cwui-input" value={draft.internalHostV6Ip} spellCheck={false} onChange={(event) => update({ internalHostV6Ip: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={t('主机名', 'Hostname')}>
                <input id="cw-gp-agent-detail-ihd6-host" className="cwui-input" value={draft.internalHostV6Hostname} spellCheck={false} onChange={(event) => update({ internalHostV6Hostname: event.target.value })} />
              </CwFormRow>
            </fieldset>
            <GatewayEditor rows={draft.internalGateways} internal isEnglish={isEnglish} onChange={(rows) => update({ internalGateways: rows })} />
          </>
        ) : null}
        {tab === 'external' ? (
          <>
            <GatewayEditor rows={draft.externalGateways} internal={false} isEnglish={isEnglish} onChange={(rows) => update({ externalGateways: rows })} />
            <CwFormRow label={t('发现超时（秒）', 'Cutoff Time (seconds)')}>
              <input id="cw-gp-agent-detail-cutoff" className="cwui-input" value={draft.externalCutoffTime} spellCheck={false} onChange={(event) => update({ externalCutoffTime: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={t('第三方 VPN 客户端', 'Third-Party VPN Clients')}>
              <CwTagInput value={draft.thirdPartyVpnClients.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(items) => update({ thirdPartyVpnClients: items.join(', ') })} isEnglish={isEnglish} inputId="cw-gp-agent-detail-thirdparty" placeholder="AnyConnect" />
            </CwFormRow>
          </>
        ) : null}
        {tab === 'app' ? (
          <>
            <GpClientConfigAppConfig
              gpAppConfigs={draft.gpAppConfigs}
              isEnglish={isEnglish}
              onChange={(patch) => update(patch)}
            />
            <GpClientConfigAgentUi
              agentUiPasscodeSet={draft.agentUiPasscodeSet}
              agentUiPasscode={draft.agentUiPasscode}
              agentUiPasscodeClear={draft.agentUiPasscodeClear}
              agentUiUninstallPasswordSet={draft.agentUiUninstallPasswordSet}
              agentUiUninstallPassword={draft.agentUiUninstallPassword}
              agentUiUninstallPasswordClear={draft.agentUiUninstallPasswordClear}
              agentUiOverrideTimeout={draft.agentUiOverrideTimeout}
              agentUiMaxOverrides={draft.agentUiMaxOverrides}
              agentUiWelcomePage={draft.agentUiWelcomePage}
              welcomePageOptions={welcomePages}
              isEnglish={isEnglish}
              onChange={(patch) => update(patch)}
            />
            <fieldset className="cwui-fieldset">
              <legend>{t('移动安全管理器设置', 'Mobile Security Manager Settings')}</legend>
              <CwFormRow label={t('移动安全管理器', 'Mobile Security Manager')}>
                <input id="cw-gp-agent-detail-mdm" className="cwui-input" value={draft.mdmAddress} spellCheck={false} onChange={(event) => update({ mdmAddress: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={t('注册端口', 'Enrollment Port')}>
                <select id="cw-gp-agent-detail-mdm-port" className="cwui-select" value={draft.mdmPort} onChange={(event) => update({ mdmPort: event.target.value as PortalClientConfigRow['mdmPort'] })}>
                  <option value="443">443</option>
                  <option value="7443">7443</option>
                  <option value="8443">8443</option>
                </select>
              </CwFormRow>
            </fieldset>
          </>
        ) : null}
        {tab === 'hip' ? (
          <GpClientConfigHipCollection
            hipCollectData={draft.hipCollectData}
            hipMaxWaitTime={draft.hipMaxWaitTime}
            hipCertProfile={draft.hipCertProfile}
            hipWinRegistryKeys={draft.hipWinRegistryKeys}
            hipMacPlists={draft.hipMacPlists}
            hipWinProcesses={draft.hipWinProcesses}
            hipMacProcesses={draft.hipMacProcesses}
            hipLinuxProcesses={draft.hipLinuxProcesses}
            hipExclusionCategories={draft.hipExclusionCategories}
            isEnglish={isEnglish}
            onChange={(patch) => update(patch)}
          />
        ) : null}
      </div>
    </CwDialog>
  )
}
