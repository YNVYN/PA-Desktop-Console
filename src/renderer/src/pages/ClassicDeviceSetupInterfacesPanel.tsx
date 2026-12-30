import type { JSX } from 'react'
import { useState } from 'react'
import { useApp } from '../lib/app-context'
import {
  MANAGEMENT_INTERFACE_DUID_OPTIONS,
  MANAGEMENT_INTERFACE_SERVICES,
  MANAGEMENT_INTERFACE_SPEED_OPTIONS,
  enabledManagementServiceLabels,
  useManagementInterfaceEditor,
  validateManagementInterface
} from './deviceSetupInterface'
import { CwDialog, CwFormRow, CwGrid } from './classic/CwKit'
import './classic/cwui.css'

/**
 * Device > Setup > Interfaces (classic UI). Matches the native page: the
 * management interface row is clickable and opens a dialog that edits the
 * management interface fields under `deviceconfig.system`.
 */
export function ClassicDeviceSetupInterfacesPanel({ refreshToken = 0 }: { refreshToken?: number }): JSX.Element {
  const { language, session, snapshot, confirm } = useApp()
  const isEnglish = language === 'en'
  const iface = useManagementInterfaceEditor(isEnglish, refreshToken)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [newIp, setNewIp] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const errors = validateManagementInterface(iface.values, isEnglish)
  const errorMessages = Object.values(errors).filter((value): value is string => Boolean(value))
  const address = iface.values.ipAddress || snapshot.info?.ipAddress || session.host
  const serviceSummary = enabledManagementServiceLabels(iface.values, isEnglish)
    .join(isEnglish ? ', ' : '、')
  const trimmedNewIp = newIp.trim()
  const duplicateNewIp = iface.values.permittedIps.some((entry) => entry.name.trim() === trimmedNewIp)
  const canAddIp = !saving && trimmedNewIp !== '' && !duplicateNewIp
  const adminServices = MANAGEMENT_INTERFACE_SERVICES.filter((service) => service.group === 'admin')
  const networkServices = MANAGEMENT_INTERFACE_SERVICES.filter((service) => service.group === 'network')

  const openEditor = (): void => {
    setSaveError('')
    setEditing(true)
  }

  const closeEditor = async (): Promise<void> => {
    if (saving) return
    if (iface.dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'The management interface changes have not been saved and will be lost.'
          : '管理接口的修改尚未保存，关闭后将丢失。',
        confirmLabel: isEnglish ? 'Discard and close' : '放弃并关闭',
        danger: true
      })
      if (!ok) return
      iface.reset()
    }
    setSaveError('')
    setEditing(false)
  }

  const saveInterface = async (): Promise<void> => {
    if (saving) return
    if (iface.offline) {
      setSaveError(isEnglish ? 'The device is offline; editing is disabled.' : '设备未连接，配置编辑已禁用。')
      return
    }
    if (!iface.dirty) {
      setSaveError(isEnglish ? 'No changes to save.' : '没有需要保存的修改。')
      return
    }
    if (errorMessages.length > 0) {
      setSaveError(errorMessages.join('；'))
      return
    }
    const ok = await confirm({
      title: isEnglish ? 'Save management interface changes' : '保存管理接口修改',
      message: isEnglish
        ? 'Write the management interface changes to the candidate configuration?'
        : '确定将管理接口修改写入候选配置吗？',
      details: isEnglish
        ? [
            'Only the candidate configuration is written; it is not committed automatically.',
            'Changing the management address or services can interrupt remote access after commit.'
          ]
        : [
            '仅写入候选配置，不会自动提交。',
            '修改管理地址或服务后，提交配置可能导致远程访问中断。'
          ],
      confirmLabel: isEnglish ? 'Save' : '保存',
      danger: true
    })
    if (!ok) return
    setSaving(true)
    setSaveError('')
    const result = await iface.save()
    setSaving(false)
    if (result.status === 'error') {
      setSaveError(result.message ?? (isEnglish ? 'Save failed.' : '保存失败。'))
      return
    }
    if (result.status === 'saved') {
      setEditing(false)
      return
    }
    setSaveError(isEnglish ? 'No changes to save.' : '没有需要保存的修改。')
  }

  const addIp = (): void => {
    if (!canAddIp) return
    iface.addPermittedIp(trimmedNewIp, newDescription)
    setNewIp('')
    setNewDescription('')
  }

  const statusText = saving
    ? (isEnglish ? 'Saving…' : '正在保存…')
    : iface.dirty
      ? (isEnglish ? 'Unsaved changes' : '有未保存的修改')
      : ''

  type ManagementRow = { name: string; enabled: boolean; speed: string; address: string; services: string }
  const rows: ManagementRow[] = [{
    name: isEnglish ? 'Management' : '管理接口',
    enabled: true,
    speed: iface.values.speedDuplex,
    address: address || '—',
    services: serviceSummary || '—'
  }]
  const columns = [
    {
      key: 'name',
      label: isEnglish ? 'INTERFACE NAME' : '接口名称',
      width: 260,
      render: (row: ManagementRow) => (
        <button type="button" className="cwui-setup-iface-link" onClick={openEditor}>
          {row.name}
        </button>
      )
    },
    {
      key: 'enabled',
      label: isEnglish ? 'ENABLED' : '启用',
      width: 120,
      render: (row: ManagementRow) => (
        <input type="checkbox" checked={row.enabled} readOnly disabled aria-label={isEnglish ? 'Enabled' : '启用'} />
      )
    },
    { key: 'speed', label: isEnglish ? 'SPEED' : '速率', width: 210, render: (row: ManagementRow) => row.speed },
    { key: 'address', label: isEnglish ? 'IP ADDRESS' : 'IP 地址', width: 210, render: (row: ManagementRow) => row.address },
    { key: 'services', label: isEnglish ? 'SERVICES ENABLED' : '启用的服务', width: 320, render: (row: ManagementRow) => row.services }
  ]

  const renderService = (service: (typeof MANAGEMENT_INTERFACE_SERVICES)[number]): JSX.Element => (
    <label className="cwui-check" key={service.field}>
      <input
        type="checkbox"
        checked={iface.values.services[service.field] ?? false}
        disabled={saving}
        onChange={(event) => iface.setService(service.field, event.target.checked)}
      />
      <span>{isEnglish ? service.en : service.zh}</span>
    </label>
  )

  const fieldError = (key: keyof typeof errors): JSX.Element | null => (
    errors[key] ? <span className="cwui-setup-iface-error">{errors[key]}</span> : null
  )

  return (
    <div className="cwui-classic-scope cwui-setup-interfaces-panel">
      {iface.offline ? (
        <div className="cwui-banner cwui-banner-warn">
          {isEnglish ? 'The device is offline; editing is disabled.' : '设备未连接，配置编辑已禁用。'}
        </div>
      ) : null}
      {iface.loading ? (
        <div className="cwui-setup-edit-state">{isEnglish ? 'Loading…' : '正在加载…'}</div>
      ) : iface.error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load the management interface: ' : '读取管理接口失败：'}
          {iface.error}
          <button type="button" className="cwui-btn" onClick={iface.reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </div>
      ) : (
        <CwGrid
          groups={[{ columns }]}
          rows={rows}
          rowKey={(row) => row.name}
          selectedKeys={[]}
          onSelectKeys={() => undefined}
          isEnglish={isEnglish}
          showCheckboxes={false}
        />
      )}

      {editing ? (
        <CwDialog
          title={isEnglish ? 'Edit Management Interface' : '编辑管理接口'}
          isEnglish={isEnglish}
          width={760}
          className="cwui-setup-edit-dialog cwui-setup-iface-dialog"
          onCancel={() => void closeEditor()}
          onConfirm={() => void saveInterface()}
          footer={(
            <>
              <span className="cwui-setup-edit-footer-status">{statusText}</span>
              <button
                type="button"
                className="cwui-btn cwui-btn-primary"
                disabled={!iface.dirty || saving || iface.offline || errorMessages.length > 0}
                onClick={() => void saveInterface()}
              >
                {isEnglish ? 'Save' : '保存'}
              </button>
              <button
                type="button"
                className="cwui-btn"
                disabled={saving}
                onClick={() => void closeEditor()}
              >
                {isEnglish ? 'Close' : '关闭'}
              </button>
            </>
          )}
        >
          <div className="cwui-setup-edit-body">
            {iface.offline ? (
              <div className="cwui-banner cwui-banner-warn">
                {isEnglish ? 'The device is offline; editing is disabled.' : '设备未连接，配置编辑已禁用。'}
              </div>
            ) : null}
            {saveError ? <div className="cwui-banner cwui-banner-error" role="alert">{saveError}</div> : null}
            {errorMessages.length > 0 && !saveError ? (
              <div className="cwui-banner cwui-banner-error" role="alert">{errorMessages.join('；')}</div>
            ) : null}
            <div className="cwui-setup-edit-note">
              {isEnglish
                ? 'Changes are written to the candidate configuration and take effect after commit. Unknown fields are preserved.'
                : '修改将写入候选配置，提交后生效。未显示的字段会保留。'}
            </div>
            {iface.loading ? (
              <div className="cwui-setup-edit-state">{isEnglish ? 'Loading…' : '正在加载…'}</div>
            ) : iface.error ? (
              <div className="cwui-banner cwui-banner-error">{iface.error}</div>
            ) : (
              <div className="cwui-setup-iface-form">
                <fieldset className="cwui-fieldset">
                  <legend>{isEnglish ? 'Interface' : '接口'}</legend>
                  <div className="cwui-setup-iface-grid">
                    <CwFormRow label={isEnglish ? 'Speed' : '速率'}>
                      <select
                        className="cwui-select"
                        value={iface.values.speedDuplex}
                        disabled={saving}
                        onChange={(event) => iface.setText('speedDuplex', event.target.value)}
                      >
                        {MANAGEMENT_INTERFACE_SPEED_OPTIONS.map((option) => (
                          <option key={option} value={option}>{option}</option>
                        ))}
                      </select>
                    </CwFormRow>
                    <CwFormRow label="MTU">
                      <input
                        className={`cwui-input${errors.mtu ? ' is-invalid' : ''}`}
                        type="number"
                        min={576}
                        max={9216}
                        step={1}
                        inputMode="numeric"
                        value={iface.values.mtu}
                        disabled={saving}
                        placeholder="1500"
                        onChange={(event) => iface.setText('mtu', event.target.value)}
                      />
                      {fieldError('mtu')}
                    </CwFormRow>
                  </div>
                </fieldset>

                <fieldset className="cwui-fieldset">
                  <legend>IPv4</legend>
                  <div className="cwui-setup-iface-grid">
                    <CwFormRow label={isEnglish ? 'Type' : '类型'}>
                      <select
                        className="cwui-select"
                        value={iface.values.type}
                        disabled={saving}
                        onChange={(event) => iface.setChoice('type', event.target.value)}
                      >
                        <option value="static">{isEnglish ? 'Static' : '静态'}</option>
                        <option value="dhcp-client">{isEnglish ? 'DHCP Client' : 'DHCP 客户端'}</option>
                      </select>
                    </CwFormRow>
                  </div>
                  {iface.values.type === 'static' ? (
                    <div className="cwui-setup-iface-grid">
                      <CwFormRow label={isEnglish ? 'IP Address' : 'IP 地址'}>
                        <input
                          className={`cwui-input${errors.ipAddress ? ' is-invalid' : ''}`}
                          value={iface.values.ipAddress}
                          disabled={saving}
                          spellCheck={false}
                          autoComplete="off"
                          placeholder="192.168.1.1"
                          onChange={(event) => iface.setText('ipAddress', event.target.value)}
                        />
                        {fieldError('ipAddress')}
                      </CwFormRow>
                      <CwFormRow label={isEnglish ? 'Netmask' : '子网掩码'}>
                        <input
                          className={`cwui-input${errors.netmask ? ' is-invalid' : ''}`}
                          value={iface.values.netmask}
                          disabled={saving}
                          spellCheck={false}
                          autoComplete="off"
                          placeholder="255.255.255.0"
                          onChange={(event) => iface.setText('netmask', event.target.value)}
                        />
                        {fieldError('netmask')}
                      </CwFormRow>
                      <CwFormRow label={isEnglish ? 'Default Gateway' : '默认网关'}>
                        <input
                          className={`cwui-input${errors.defaultGateway ? ' is-invalid' : ''}`}
                          value={iface.values.defaultGateway}
                          disabled={saving}
                          spellCheck={false}
                          autoComplete="off"
                          placeholder="192.168.1.254"
                          onChange={(event) => iface.setText('defaultGateway', event.target.value)}
                        />
                        {fieldError('defaultGateway')}
                      </CwFormRow>
                    </div>
                  ) : (
                    <div className="cwui-check-row">
                      <label className="cwui-check">
                        <input
                          type="checkbox"
                          checked={iface.values.dhcpSendHostname}
                          disabled={saving}
                          onChange={(event) => iface.setToggle('dhcpSendHostname', event.target.checked)}
                        />
                        <span>{isEnglish ? 'Send Hostname' : '发送主机名'}</span>
                      </label>
                      <label className="cwui-check">
                        <input
                          type="checkbox"
                          checked={iface.values.dhcpSendClientId}
                          disabled={saving}
                          onChange={(event) => iface.setToggle('dhcpSendClientId', event.target.checked)}
                        />
                        <span>{isEnglish ? 'Send Client ID' : '发送客户端 ID'}</span>
                      </label>
                    </div>
                  )}
                </fieldset>

                <fieldset className="cwui-fieldset">
                  <legend>IPv6</legend>
                  <div className="cwui-check-row">
                    <label className="cwui-check">
                      <input
                        type="checkbox"
                        checked={iface.values.ipv6Enable}
                        disabled={saving}
                        onChange={(event) => iface.setToggle('ipv6Enable', event.target.checked)}
                      />
                      <span>{isEnglish ? 'Enable IPv6' : '启用 IPv6'}</span>
                    </label>
                  </div>
                  {iface.values.ipv6Enable ? (
                    <>
                      <div className="cwui-setup-iface-grid">
                        <CwFormRow label={isEnglish ? 'Type' : '类型'}>
                          <select
                            className="cwui-select"
                            value={iface.values.ipv6Type}
                            disabled={saving}
                            onChange={(event) => iface.setChoice('ipv6Type', event.target.value)}
                          >
                            <option value="static">{isEnglish ? 'Static' : '静态'}</option>
                            <option value="dynamic">{isEnglish ? 'Dynamic' : '动态'}</option>
                          </select>
                        </CwFormRow>
                        {iface.values.ipv6Type === 'static' ? (
                          <CwFormRow label={isEnglish ? 'IPv6 Address' : 'IPv6 地址'}>
                            <input
                              className={`cwui-input${errors.ipv6Address ? ' is-invalid' : ''}`}
                              value={iface.values.ipv6Address}
                              disabled={saving}
                              spellCheck={false}
                              autoComplete="off"
                              placeholder="2001:db8::1/64"
                              onChange={(event) => iface.setText('ipv6Address', event.target.value)}
                            />
                            {fieldError('ipv6Address')}
                          </CwFormRow>
                        ) : null}
                      </div>
                      {iface.values.ipv6Type === 'static' ? (
                        <div className="cwui-setup-iface-grid">
                          <CwFormRow label={isEnglish ? 'Gateway Type' : '网关类型'}>
                            <select
                              className="cwui-select"
                              value={iface.values.ipv6GwType}
                              disabled={saving}
                              onChange={(event) => iface.setChoice('ipv6GwType', event.target.value)}
                            >
                              <option value="static">{isEnglish ? 'Static' : '静态'}</option>
                              <option value="dynamic">{isEnglish ? 'Dynamic' : '动态'}</option>
                            </select>
                          </CwFormRow>
                          {iface.values.ipv6GwType === 'static' ? (
                            <CwFormRow label={isEnglish ? 'Default IPv6 Gateway' : '默认 IPv6 网关'}>
                              <input
                                className={`cwui-input${errors.ipv6DefaultGateway ? ' is-invalid' : ''}`}
                                value={iface.values.ipv6DefaultGateway}
                                disabled={saving}
                                spellCheck={false}
                                autoComplete="off"
                                placeholder="2001:db8::ffff"
                                onChange={(event) => iface.setText('ipv6DefaultGateway', event.target.value)}
                              />
                              {fieldError('ipv6DefaultGateway')}
                            </CwFormRow>
                          ) : (
                            <div className="cwui-form-note">
                              {isEnglish ? 'The default gateway is obtained dynamically.' : '默认网关将动态获取。'}
                            </div>
                          )}
                        </div>
                      ) : (
                        <>
                          <div className="cwui-check-row">
                            <label className="cwui-check">
                              <input
                                type="checkbox"
                                checked={iface.values.ipv6NonTemporaryAddress}
                                disabled={saving}
                                onChange={(event) => iface.setToggle('ipv6NonTemporaryAddress', event.target.checked)}
                              />
                              <span>{isEnglish ? 'Non Temporary Address' : '非临时地址'}</span>
                            </label>
                            <label className="cwui-check">
                              <input
                                type="checkbox"
                                checked={iface.values.ipv6TemporaryAddress}
                                disabled={saving}
                                onChange={(event) => iface.setToggle('ipv6TemporaryAddress', event.target.checked)}
                              />
                              <span>{isEnglish ? 'Temporary Address' : '临时地址'}</span>
                            </label>
                            <label className="cwui-check">
                              <input
                                type="checkbox"
                                checked={iface.values.ipv6RapidCommit}
                                disabled={saving}
                                onChange={(event) => iface.setToggle('ipv6RapidCommit', event.target.checked)}
                              />
                              <span>{isEnglish ? 'Rapid Commit' : '快速提交'}</span>
                            </label>
                          </div>
                          <div className="cwui-setup-iface-grid">
                            <CwFormRow label={isEnglish ? 'DUID Type' : 'DUID 类型'}>
                              <select
                                className="cwui-select"
                                value={iface.values.ipv6DuidType}
                                disabled={saving}
                                onChange={(event) => iface.setText('ipv6DuidType', event.target.value)}
                              >
                                {MANAGEMENT_INTERFACE_DUID_OPTIONS.map((option) => (
                                  <option key={option.value} value={option.value}>
                                    {isEnglish ? option.en : option.zh}
                                  </option>
                                ))}
                              </select>
                            </CwFormRow>
                          </div>
                        </>
                      )}
                    </>
                  ) : null}
                </fieldset>

                <fieldset className="cwui-fieldset">
                  <legend>{isEnglish ? 'Permitted IP Addresses' : '允许的 IP 地址'}</legend>
                  {iface.values.permittedIps.length === 0 ? (
                    <div className="cwui-setup-edit-array-empty">
                      {isEnglish ? 'No permitted IP addresses.' : '暂无允许的 IP 地址。'}
                    </div>
                  ) : (
                    <div className="cwui-setup-iface-ip-list">
                      {iface.values.permittedIps.map((entry, index) => (
                        <div className="cwui-setup-iface-ip-entry" key={index}>
                          <input
                            className="cwui-input"
                            value={entry.name}
                            disabled={saving}
                            spellCheck={false}
                            autoComplete="off"
                            placeholder={isEnglish ? 'IP address or subnet' : 'IP 地址或子网'}
                            aria-label={isEnglish ? `Permitted IP address ${index + 1}` : `允许的 IP 地址 ${index + 1}`}
                            onChange={(event) => iface.updatePermittedIp(index, { name: event.target.value })}
                          />
                          <input
                            className="cwui-input"
                            value={entry.description}
                            disabled={saving}
                            spellCheck={false}
                            autoComplete="off"
                            placeholder={isEnglish ? 'Description' : '描述'}
                            aria-label={isEnglish ? `Permitted IP description ${index + 1}` : `允许的 IP 描述 ${index + 1}`}
                            onChange={(event) => iface.updatePermittedIp(index, { description: event.target.value })}
                          />
                          <button
                            type="button"
                            className="cwui-btn cwui-setup-iface-ip-remove"
                            disabled={saving}
                            aria-label={isEnglish ? `Remove permitted IP ${index + 1}` : `移除允许的 IP ${index + 1}`}
                            onClick={() => iface.removePermittedIp(index)}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="cwui-setup-iface-ip-entry cwui-setup-iface-ip-add">
                    <input
                      className="cwui-input"
                      value={newIp}
                      disabled={saving}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder={isEnglish ? 'New permitted IP' : '新的允许 IP'}
                      aria-label={isEnglish ? 'New permitted IP' : '新的允许 IP'}
                      onChange={(event) => setNewIp(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter') return
                        event.preventDefault()
                        addIp()
                      }}
                    />
                    <input
                      className="cwui-input"
                      value={newDescription}
                      disabled={saving}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder={isEnglish ? 'Description' : '描述'}
                      aria-label={isEnglish ? 'New permitted IP description' : '新的允许 IP 描述'}
                      onChange={(event) => setNewDescription(event.target.value)}
                    />
                    <button
                      type="button"
                      className="cwui-btn"
                      disabled={!canAddIp}
                      onClick={addIp}
                    >
                      {isEnglish ? 'Add' : '添加'}
                    </button>
                  </div>
                  {fieldError('permittedIps')}
                </fieldset>

                <fieldset className="cwui-fieldset">
                  <legend>{isEnglish ? 'Services' : '服务'}</legend>
                  <div className="cwui-setup-iface-services">
                    <div>
                      <div className="cwui-setup-iface-subtitle">
                        {isEnglish ? 'Administrative Management Services' : '管理服务'}
                      </div>
                      <div className="cwui-check-column">{adminServices.map(renderService)}</div>
                    </div>
                    <div>
                      <div className="cwui-setup-iface-subtitle">
                        {isEnglish ? 'Network Services' : '网络服务'}
                      </div>
                      <div className="cwui-check-column">{networkServices.map(renderService)}</div>
                    </div>
                  </div>
                </fieldset>
              </div>
            )}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
