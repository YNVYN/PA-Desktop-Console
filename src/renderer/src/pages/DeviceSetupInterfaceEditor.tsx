import type { JSX } from 'react'
import { useId, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  Button,
  Checkbox,
  Field,
  IconButton,
  Notice,
  SelectInput,
  TextInput
} from '../components/ui'
import type {
  ManagementInterfaceEditor,
  ManagementInterfaceErrorKey
} from './deviceSetupInterface'
import {
  MANAGEMENT_INTERFACE_DUID_OPTIONS,
  MANAGEMENT_INTERFACE_SERVICES,
  MANAGEMENT_INTERFACE_SPEED_OPTIONS,
  validateManagementInterface
} from './deviceSetupInterface'

export type ManagementInterfaceSection =
  | 'interface'
  | 'ipv4'
  | 'ipv6'
  | 'permittedIps'
  | 'services'

export interface ManagementInterfaceFieldsProps {
  editor: ManagementInterfaceEditor
  isEnglish: boolean
  disabled?: boolean
  errors: Partial<Record<ManagementInterfaceErrorKey, string>>
  /** Restrict the form to a subset of management-interface sections. */
  sections?: ManagementInterfaceSection[]
}

/**
 * Native management interface form. It mirrors the real WebUI
 * EditManagementInterface dialog: interface speed/MTU, IPv4 type and
 * addressing, IPv6 options, permitted IPs and the reverse-sense service
 * toggles, all using native UI controls.
 */
export function ManagementInterfaceFields({
  editor,
  isEnglish,
  disabled = false,
  errors,
  sections
}: ManagementInterfaceFieldsProps): JSX.Element {
  const idBase = useId().replace(/[^A-Za-z0-9_-]/g, '') || 'mgmt-interface'
  const { values } = editor
  const [newIp, setNewIp] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const trimmedNewIp = newIp.trim()
  const duplicateNewIp = values.permittedIps.some((entry) => entry.name.trim() === trimmedNewIp)
  const canAddIp = !disabled && trimmedNewIp !== '' && !duplicateNewIp
  const adminServices = MANAGEMENT_INTERFACE_SERVICES.filter((service) => service.group === 'admin')
  const networkServices = MANAGEMENT_INTERFACE_SERVICES.filter((service) => service.group === 'network')
  const show = (section: ManagementInterfaceSection): boolean =>
    !sections || sections.includes(section)

  const addIp = (): void => {
    if (!canAddIp) return
    editor.addPermittedIp(trimmedNewIp, newDescription)
    setNewIp('')
    setNewDescription('')
  }

  const renderService = (service: (typeof MANAGEMENT_INTERFACE_SERVICES)[number]): JSX.Element => (
    <Checkbox
      key={service.field}
      label={isEnglish ? service.en : service.zh}
      checked={values.services[service.field] ?? false}
      disabled={disabled}
      onChange={(event) => editor.setService(service.field, event.target.checked)}
    />
  )

  return (
    <div className="ds-interface-editor">
      {show('interface') ? (
      <fieldset className="ds-edit-group">
        <legend>{isEnglish ? 'Interface' : '接口'}</legend>
        <div className="ds-interface-grid">
          <Field
            label={isEnglish ? 'Speed' : '速率'}
            htmlFor={`${idBase}-speed`}
            hint={isEnglish ? 'Speed and duplex for the management interface.' : '管理接口的速率和双工模式。'}
          >
            <SelectInput
              id={`${idBase}-speed`}
              value={values.speedDuplex}
              disabled={disabled}
              onChange={(event) => editor.setText('speedDuplex', event.target.value)}
            >
              {MANAGEMENT_INTERFACE_SPEED_OPTIONS.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </SelectInput>
          </Field>
          <Field
            label="MTU"
            htmlFor={`${idBase}-mtu`}
            error={errors.mtu}
            hint={isEnglish ? 'Default: 1500' : '默认：1500'}
          >
            <TextInput
              id={`${idBase}-mtu`}
              type="number"
              min={576}
              max={9216}
              step={1}
              inputMode="numeric"
              value={values.mtu}
              disabled={disabled}
              placeholder="1500"
              onChange={(event) => editor.setText('mtu', event.target.value)}
            />
          </Field>
        </div>
      </fieldset>
      ) : null}

      {show('ipv4') ? (
      <fieldset className="ds-edit-group">
        <legend>IPv4</legend>
        <div className="ds-interface-grid">
          <Field label={isEnglish ? 'Type' : '类型'} htmlFor={`${idBase}-ipv4-type`}>
            <SelectInput
              id={`${idBase}-ipv4-type`}
              value={values.type}
              disabled={disabled}
              onChange={(event) => editor.setChoice('type', event.target.value)}
            >
              <option value="static">{isEnglish ? 'Static' : '静态'}</option>
              <option value="dhcp-client">{isEnglish ? 'DHCP Client' : 'DHCP 客户端'}</option>
            </SelectInput>
          </Field>
        </div>
        {values.type === 'static' ? (
          <div className="ds-interface-grid">
            <Field label={isEnglish ? 'IP Address' : 'IP 地址'} htmlFor={`${idBase}-ip`} error={errors.ipAddress}>
              <TextInput
                id={`${idBase}-ip`}
                value={values.ipAddress}
                disabled={disabled}
                spellCheck={false}
                autoComplete="off"
                placeholder="192.168.1.1"
                onChange={(event) => editor.setText('ipAddress', event.target.value)}
              />
            </Field>
            <Field label={isEnglish ? 'Netmask' : '子网掩码'} htmlFor={`${idBase}-netmask`} error={errors.netmask}>
              <TextInput
                id={`${idBase}-netmask`}
                value={values.netmask}
                disabled={disabled}
                spellCheck={false}
                autoComplete="off"
                placeholder="255.255.255.0"
                onChange={(event) => editor.setText('netmask', event.target.value)}
              />
            </Field>
            <Field
              label={isEnglish ? 'Default Gateway' : '默认网关'}
              htmlFor={`${idBase}-gateway`}
              error={errors.defaultGateway}
            >
              <TextInput
                id={`${idBase}-gateway`}
                value={values.defaultGateway}
                disabled={disabled}
                spellCheck={false}
                autoComplete="off"
                placeholder="192.168.1.254"
                onChange={(event) => editor.setText('defaultGateway', event.target.value)}
              />
            </Field>
          </div>
        ) : (
          <div className="ds-interface-checks">
            <Checkbox
              label={isEnglish ? 'Send Hostname' : '发送主机名'}
              checked={values.dhcpSendHostname}
              disabled={disabled}
              onChange={(event) => editor.setToggle('dhcpSendHostname', event.target.checked)}
            />
            <Checkbox
              label={isEnglish ? 'Send Client ID' : '发送客户端 ID'}
              checked={values.dhcpSendClientId}
              disabled={disabled}
              onChange={(event) => editor.setToggle('dhcpSendClientId', event.target.checked)}
            />
          </div>
        )}
      </fieldset>
      ) : null}

      {show('ipv6') ? (
      <fieldset className="ds-edit-group">
        <legend>IPv6</legend>
        <div className="ds-interface-checks">
          <Checkbox
            label={isEnglish ? 'Enable IPv6' : '启用 IPv6'}
            checked={values.ipv6Enable}
            disabled={disabled}
            onChange={(event) => editor.setToggle('ipv6Enable', event.target.checked)}
          />
        </div>
        {values.ipv6Enable ? (
          <>
            <div className="ds-interface-grid">
              <Field label={isEnglish ? 'Type' : '类型'} htmlFor={`${idBase}-ipv6-type`}>
                <SelectInput
                  id={`${idBase}-ipv6-type`}
                  value={values.ipv6Type}
                  disabled={disabled}
                  onChange={(event) => editor.setChoice('ipv6Type', event.target.value)}
                >
                  <option value="static">{isEnglish ? 'Static' : '静态'}</option>
                  <option value="dynamic">{isEnglish ? 'Dynamic' : '动态'}</option>
                </SelectInput>
              </Field>
              {values.ipv6Type === 'static' ? (
                <Field
                  label={isEnglish ? 'IPv6 Address / Prefix Length' : 'IPv6 地址 / 前缀长度'}
                  htmlFor={`${idBase}-ipv6-address`}
                  error={errors.ipv6Address}
                >
                  <TextInput
                    id={`${idBase}-ipv6-address`}
                    value={values.ipv6Address}
                    disabled={disabled}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="2001:db8::1/64"
                    onChange={(event) => editor.setText('ipv6Address', event.target.value)}
                  />
                </Field>
              ) : null}
            </div>
            {values.ipv6Type === 'static' ? (
              <div className="ds-interface-grid">
                <Field label={isEnglish ? 'Default Gateway Type' : '默认网关类型'} htmlFor={`${idBase}-ipv6-gw-type`}>
                  <SelectInput
                    id={`${idBase}-ipv6-gw-type`}
                    value={values.ipv6GwType}
                    disabled={disabled}
                    onChange={(event) => editor.setChoice('ipv6GwType', event.target.value)}
                  >
                    <option value="static">{isEnglish ? 'Static' : '静态'}</option>
                    <option value="dynamic">{isEnglish ? 'Dynamic' : '动态'}</option>
                  </SelectInput>
                </Field>
                {values.ipv6GwType === 'static' ? (
                  <Field
                    label={isEnglish ? 'Default IPv6 Gateway' : '默认 IPv6 网关'}
                    htmlFor={`${idBase}-ipv6-gateway`}
                    error={errors.ipv6DefaultGateway}
                  >
                    <TextInput
                      id={`${idBase}-ipv6-gateway`}
                      value={values.ipv6DefaultGateway}
                      disabled={disabled}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder="2001:db8::ffff"
                      onChange={(event) => editor.setText('ipv6DefaultGateway', event.target.value)}
                    />
                  </Field>
                ) : (
                  <div className="ds-form-note ds-interface-inline-note">
                    {isEnglish ? 'The default gateway is obtained dynamically.' : '默认网关将动态获取。'}
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="ds-interface-checks">
                  <Checkbox
                    label={isEnglish ? 'Non Temporary Address' : '非临时地址'}
                    checked={values.ipv6NonTemporaryAddress}
                    disabled={disabled}
                    onChange={(event) => editor.setToggle('ipv6NonTemporaryAddress', event.target.checked)}
                  />
                  <Checkbox
                    label={isEnglish ? 'Temporary Address' : '临时地址'}
                    checked={values.ipv6TemporaryAddress}
                    disabled={disabled}
                    onChange={(event) => editor.setToggle('ipv6TemporaryAddress', event.target.checked)}
                  />
                  <Checkbox
                    label={isEnglish ? 'Rapid Commit' : '快速提交'}
                    checked={values.ipv6RapidCommit}
                    disabled={disabled}
                    onChange={(event) => editor.setToggle('ipv6RapidCommit', event.target.checked)}
                  />
                </div>
                <div className="ds-interface-grid">
                  <Field label={isEnglish ? 'DUID Type' : 'DUID 类型'} htmlFor={`${idBase}-duid`}>
                    <SelectInput
                      id={`${idBase}-duid`}
                      value={values.ipv6DuidType}
                      disabled={disabled}
                      onChange={(event) => editor.setText('ipv6DuidType', event.target.value)}
                    >
                      {MANAGEMENT_INTERFACE_DUID_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {isEnglish ? option.en : option.zh}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                </div>
              </>
            )}
          </>
        ) : null}
      </fieldset>
      ) : null}

      {show('permittedIps') ? (
      <fieldset className="ds-edit-array">
        <legend>{isEnglish ? 'Permitted IP Addresses' : '允许的 IP 地址'}</legend>
        <p className="ds-edit-group-help">
          {isEnglish
            ? 'Management access is limited to these source addresses when the list is not empty.'
            : '列表不为空时，仅允许这些源地址访问管理界面。'}
        </p>
        {values.permittedIps.length === 0 ? (
          <div className="ds-edit-array-empty">{isEnglish ? 'No permitted IP addresses.' : '暂无允许的 IP 地址。'}</div>
        ) : (
          <div className="ds-edit-array-list">
            {values.permittedIps.map((entry, index) => (
              <div className="ds-edit-array-entry" key={index}>
                <div className="ds-interface-ip-row">
                  <TextInput
                    value={entry.name}
                    disabled={disabled}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder={isEnglish ? 'IP address or subnet' : 'IP 地址或子网'}
                    aria-label={isEnglish ? `Permitted IP address ${index + 1}` : `允许的 IP 地址 ${index + 1}`}
                    onChange={(event) => editor.updatePermittedIp(index, { name: event.target.value })}
                  />
                  <TextInput
                    value={entry.description}
                    disabled={disabled}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder={isEnglish ? 'Description' : '描述'}
                    aria-label={isEnglish ? `Permitted IP description ${index + 1}` : `允许的 IP 描述 ${index + 1}`}
                    onChange={(event) => editor.updatePermittedIp(index, { description: event.target.value })}
                  />
                  <IconButton
                    label={isEnglish ? `Remove permitted IP ${index + 1}` : `移除允许的 IP ${index + 1}`}
                    tone="danger"
                    disabled={disabled}
                    onClick={() => editor.removePermittedIp(index)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </IconButton>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="ds-edit-array-add ds-interface-ip-add">
          <TextInput
            value={newIp}
            disabled={disabled}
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
          <TextInput
            value={newDescription}
            disabled={disabled}
            spellCheck={false}
            autoComplete="off"
            placeholder={isEnglish ? 'Description' : '描述'}
            aria-label={isEnglish ? 'New permitted IP description' : '新的允许 IP 描述'}
            onChange={(event) => setNewDescription(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              addIp()
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            icon={<Plus size={14} aria-hidden="true" />}
            disabled={!canAddIp}
            onClick={addIp}
          >
            {isEnglish ? 'Add' : '添加'}
          </Button>
        </div>
        {errors.permittedIps ? <Notice tone="danger">{errors.permittedIps}</Notice> : null}
      </fieldset>
      ) : null}

      {show('services') ? (
      <fieldset className="ds-edit-group">
        <legend>{isEnglish ? 'Services' : '服务'}</legend>
        <p className="ds-edit-group-help">
          {isEnglish
            ? 'Choose which management services are enabled on the interface.'
            : '选择要在接口上启用的管理服务。'}
        </p>
        <div className="ds-interface-services">
          <div>
            <h5 className="ds-interface-services-title">
              {isEnglish ? 'Administrative Management Services' : '管理服务'}
            </h5>
            <div className="ds-interface-checks">{adminServices.map(renderService)}</div>
          </div>
          <div>
            <h5 className="ds-interface-services-title">
              {isEnglish ? 'Network Services' : '网络服务'}
            </h5>
            <div className="ds-interface-checks">{networkServices.map(renderService)}</div>
          </div>
        </div>
      </fieldset>
      ) : null}
    </div>
  )
}

export function validateManagementInterfaceFields(
  editor: ManagementInterfaceEditor,
  isEnglish: boolean
): Partial<Record<ManagementInterfaceErrorKey, string>> {
  return validateManagementInterface(editor.values, isEnglish)
}
