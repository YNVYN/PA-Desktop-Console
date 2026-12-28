import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { CwDialog, CwFormRow } from './classic/CwKit'
import {
  OBJECT_MISC_DEVICE_NAME,
  entryBool,
  entryChild,
  entryText,
  type ObjectMiscColumn,
  type ObjectMiscColumnGroup
} from './ClassicDevicesPage'
import { ObjectMiscDetailPage, ensureChildNode, setChildText, type ObjectMiscDetailEditorContext } from './ClassicSpywarePage'
import './ClassicObjectsMisc.css'

function flag(entry: XmlElement, ...path: string[]): string {
  return entryBool(entry, ...path) ? '✓' : '—'
}

function anyFlag(entry: XmlElement, section: string, fields: string[]): string {
  return fields.some((field) => entryBool(entry, section, field)) ? '✓' : '—'
}

function algorithmList(entry: XmlElement, prefix: string, names: Array<[string, string]>): string {
  const enabled = names.filter(([tag]) => entryBool(entry, 'ssl-protocol-settings', `${prefix}${tag}`)).map(([, label]) => label)
  return enabled.length > 0 ? enabled.join(', ') : '—'
}

function versions(entry: XmlElement): string {
  const min = entryText(entry, 'ssl-protocol-settings', 'min-version').replace('tls1-', 'TLSv1.').replace('tls1-0', 'TLSv1.0').replace('sslv3', 'SSLv3')
  const max = entryText(entry, 'ssl-protocol-settings', 'max-version').replace('tls1-', 'TLSv1.').replace('tls1-0', 'TLSv1.0').replace('sslv3', 'SSLv3')
  if (!min && !max) return '—'
  return `${min || '—'} – ${max || '—'}`
}

const NAME_COLUMNS: ObjectMiscColumn[] = [
  { key: 'name', label: 'NAME', labelZh: '名称', width: 150, value: (row) => row.name },
  { key: 'location', label: 'LOCATION', labelZh: '位置', width: 100, value: (row) => row.location }
]

const FORWARD_COLUMNS: ObjectMiscColumn[] = [
  { key: 'forwardCert', label: 'SERVER CERTIFICATE VERIFICATION', labelZh: '服务器证书验证', width: 130, value: (row) => anyFlag(row.entry, 'ssl-forward-proxy', ['block-expired-certificate', 'block-untrusted-issuer', 'block-unknown-cert']) },
  { key: 'forwardUnsupported', label: 'UNSUPPORTED MODE CHECKS', labelZh: '不支持模式检查', width: 120, value: (row) => anyFlag(row.entry, 'ssl-forward-proxy', ['block-unsupported-version', 'block-unsupported-cipher']) },
  { key: 'forwardFailure', label: 'FAILURE CHECKS', labelZh: '失败检查', width: 110, value: (row) => anyFlag(row.entry, 'ssl-forward-proxy', ['block-if-no-resource', 'block-if-hsm-unavailable', 'block-timeout-cert']) }
]

const INBOUND_COLUMNS: ObjectMiscColumn[] = [
  { key: 'inboundUnsupported', label: 'UNSUPPORTED MODE CHECKS', labelZh: '不支持模式检查', width: 120, value: (row) => anyFlag(row.entry, 'ssl-inbound-proxy', ['block-unsupported-version', 'block-unsupported-cipher']) },
  { key: 'inboundFailure', label: 'FAILURE CHECKS', labelZh: '失败检查', width: 110, value: (row) => anyFlag(row.entry, 'ssl-inbound-proxy', ['block-if-no-resource', 'block-if-hsm-unavailable']) }
]

const PROTOCOL_COLUMNS: ObjectMiscColumn[] = [
  { key: 'keyExchange', label: 'KEY EXCHANGE ALGORITHMS', labelZh: '密钥交换算法', width: 150, value: (row) => algorithmList(row.entry, 'keyxchg-algo-', [['rsa', 'RSA'], ['dhe', 'DHE'], ['ecdhe', 'ECDHE']]) },
  { key: 'protocolVersions', label: 'PROTOCOL VERSIONS', labelZh: '协议版本', width: 130, value: (row) => versions(row.entry) },
  { key: 'encryption', label: 'ENCRYPTION ALGORITHMS', labelZh: '加密算法', width: 150, value: (row) => algorithmList(row.entry, 'enc-algo-', [['3des', '3DES'], ['rc4', 'RC4'], ['aes-128-cbc', 'AES128-CBC'], ['aes-256-cbc', 'AES256-CBC'], ['aes-128-gcm', 'AES128-GCM'], ['aes-256-gcm', 'AES256-GCM'], ['chacha20-poly1305', 'CHACHA20-POLY1305']]) },
  { key: 'authentication', label: 'AUTHENTICATION ALGORITHMS', labelZh: '认证算法', width: 150, value: (row) => algorithmList(row.entry, 'auth-algo-', [['md5', 'MD5'], ['sha1', 'SHA1'], ['sha256', 'SHA256'], ['sha384', 'SHA384']]) }
]

const NO_DECRYPT_COLUMNS: ObjectMiscColumn[] = [
  { key: 'noDecryptCert', label: 'SERVER CERTIFICATE VERIFICATION', labelZh: '服务器证书验证', width: 130, value: (row) => anyFlag(row.entry, 'ssl-no-proxy', ['block-expired-certificate', 'block-untrusted-issuer']) },
  { key: 'noDecryptUnsupported', label: 'UNSUPPORTED MODE CHECKS', labelZh: '不支持模式检查', width: 120, value: () => '—' },
  { key: 'noDecryptFailure', label: 'FAILURE CHECKS', labelZh: '失败检查', width: 110, value: () => '—' }
]

const SSH_COLUMNS: ObjectMiscColumn[] = [
  { key: 'sshChecks', label: 'CHECKS', labelZh: '检查', width: 90, value: (row) => anyFlag(row.entry, 'ssh-proxy', ['block-unsupported-version', 'block-unsupported-alg', 'block-ssh-errors', 'block-if-no-resource']) }
]

const GROUPS: ObjectMiscColumnGroup[] = [
  { columns: NAME_COLUMNS },
  { label: 'SSL Forward Proxy', labelZh: 'SSL 正向代理', columns: FORWARD_COLUMNS },
  { label: 'SSL Inbound Inspection', labelZh: 'SSL 入站检查', columns: INBOUND_COLUMNS },
  { label: 'SSL Protocol Settings', labelZh: 'SSL 协议设置', columns: PROTOCOL_COLUMNS },
  { label: 'No Decryption', labelZh: '不解密', columns: NO_DECRYPT_COLUMNS },
  { label: 'SSH Proxy', labelZh: 'SSH 代理', columns: SSH_COLUMNS }
]

function readDeepBool(entry: XmlElement, ...path: string[]): boolean {
  let current: XmlElement | null = entry
  for (const tag of path) {
    current = current?.children.find((child) => child.tag === tag) ?? null
    if (!current) return false
  }
  return current.text?.trim() === 'yes'
}

function writeDeepBool(entry: XmlElement, value: boolean, ...path: string[]): XmlElement {
  const next = cloneElement(entry)
  let current: XmlElement = next
  for (const tag of path) current = ensureChildNode(current, tag)
  current.text = value ? 'yes' : 'no'
  return next
}

function readDeepText(entry: XmlElement, ...path: string[]): string {
  let current: XmlElement | null = entry
  for (const tag of path) {
    current = current?.children.find((child) => child.tag === tag) ?? null
    if (!current) return ''
  }
  return current.text?.trim() ?? ''
}

function writeDeepText(entry: XmlElement, value: string, ...path: string[]): XmlElement {
  const next = cloneElement(entry)
  let current: XmlElement = next
  for (let index = 0; index < path.length - 1; index += 1) current = ensureChildNode(current, path[index])
  setChildText(current, path[path.length - 1], value)
  return next
}

const FORWARD_CHECKS: Array<{ path: string[]; en: string; zh: string }> = [
  { path: ['ssl-forward-proxy', 'block-expired-certificate'], en: 'Block sessions with expired certificates', zh: '阻止使用过期证书的会话' },
  { path: ['ssl-forward-proxy', 'block-untrusted-issuer'], en: 'Block sessions with untrusted issuers', zh: '阻止使用不受信任颁发者的会话' },
  { path: ['ssl-forward-proxy', 'block-unknown-cert'], en: 'Block sessions with unknown certificate status', zh: '阻止证书状态未知的会话' },
  { path: ['ssl-forward-proxy', 'block-if-sni-mismatch'], en: 'Block sessions on SNI mismatch with Server Certificate (SAN/CN)', zh: '当 SNI 与服务器证书（SAN/CN）不匹配时阻止会话' },
  { path: ['ssl-forward-proxy', 'block-timeout-cert'], en: 'Block sessions on certificate status check timeout', zh: '证书状态检查超时时阻止会话' },
  { path: ['ssl-forward-proxy', 'restrict-cert-exts'], en: 'Restrict certificate extensions', zh: '限制证书扩展' },
  { path: ['ssl-forward-proxy', 'auto-include-altname'], en: "Append certificate's CN value to SAN extension", zh: '将证书 CN 值追加到 SAN 扩展' },
  { path: ['ssl-forward-proxy', 'strip-alpn'], en: 'Strip ALPN', zh: '剥离 ALPN' }
]

const FORWARD_UNSUPPORTED: Array<{ path: string[]; en: string; zh: string }> = [
  { path: ['ssl-forward-proxy', 'block-unsupported-version'], en: 'Block sessions with unsupported versions', zh: '阻止使用不受支持版本的会话' },
  { path: ['ssl-forward-proxy', 'block-unsupported-cipher'], en: 'Block sessions with unsupported cipher suites', zh: '阻止使用不受支持密码套件的会话' },
  { path: ['ssl-forward-proxy', 'block-client-cert'], en: 'Block sessions with client authentication', zh: '阻止使用客户端认证的会话' }
]

const FORWARD_FAILURE: Array<{ path: string[]; en: string; zh: string }> = [
  { path: ['ssl-forward-proxy', 'block-if-no-resource'], en: 'Block sessions if resources not available', zh: '资源不可用时阻止会话' },
  { path: ['ssl-forward-proxy', 'block-if-hsm-unavailable'], en: 'Block sessions if HSM not available', zh: 'HSM 不可用时阻止会话' },
  { path: ['ssl-forward-proxy', 'block-tls13-downgrade-no-resource'], en: 'Block TLS 1.3 downgrade when no resource is available', zh: '资源不可用时阻止 TLS 1.3 降级' }
]

const INBOUND_UNSUPPORTED: Array<{ path: string[]; en: string; zh: string }> = [
  { path: ['ssl-inbound-proxy', 'block-unsupported-version'], en: 'Block sessions with unsupported versions', zh: '阻止使用不受支持版本的会话' },
  { path: ['ssl-inbound-proxy', 'block-unsupported-cipher'], en: 'Block sessions with unsupported cipher suites', zh: '阻止使用不受支持密码套件的会话' }
]

const INBOUND_FAILURE: Array<{ path: string[]; en: string; zh: string }> = [
  { path: ['ssl-inbound-proxy', 'block-if-no-resource'], en: 'Block sessions if resources not available', zh: '资源不可用时阻止会话' },
  { path: ['ssl-inbound-proxy', 'block-if-hsm-unavailable'], en: 'Block sessions if HSM not available', zh: 'HSM 不可用时阻止会话' },
  { path: ['ssl-inbound-proxy', 'block-tls13-downgrade-no-resource'], en: 'Block TLS 1.3 downgrade when no resource is available', zh: '资源不可用时阻止 TLS 1.3 降级' }
]

const PROTOCOL_KEYXCHG: Array<{ tag: string; label: string; defaultOn: boolean }> = [
  { tag: 'keyxchg-algo-rsa', label: 'RSA', defaultOn: true },
  { tag: 'keyxchg-algo-dhe', label: 'DHE', defaultOn: true },
  { tag: 'keyxchg-algo-ecdhe', label: 'ECDHE', defaultOn: true }
]
const PROTOCOL_ENC: Array<{ tag: string; label: string; defaultOn: boolean }> = [
  { tag: 'enc-algo-3des', label: '3DES', defaultOn: true },
  { tag: 'enc-algo-rc4', label: 'RC4', defaultOn: true },
  { tag: 'enc-algo-aes-128-cbc', label: 'AES128-CBC', defaultOn: true },
  { tag: 'enc-algo-aes-256-cbc', label: 'AES256-CBC', defaultOn: true },
  { tag: 'enc-algo-aes-128-gcm', label: 'AES128-GCM', defaultOn: true },
  { tag: 'enc-algo-aes-256-gcm', label: 'AES256-GCM', defaultOn: true },
  { tag: 'enc-algo-chacha20-poly1305', label: 'CHACHA20-POLY1305', defaultOn: true }
]
const PROTOCOL_AUTH: Array<{ tag: string; label: string; defaultOn: boolean }> = [
  { tag: 'auth-algo-md5', label: 'MD5', defaultOn: false },
  { tag: 'auth-algo-sha1', label: 'SHA1', defaultOn: true },
  { tag: 'auth-algo-sha256', label: 'SHA256', defaultOn: true },
  { tag: 'auth-algo-sha384', label: 'SHA384', defaultOn: true }
]

function DecryptionProfileDialog({ mode, row, rows, isEnglish, baseXPath, onClose, onSaved }: ObjectMiscDetailEditorContext): JSX.Element {
  const { notify } = useApp()
  const [draft, setDraft] = useState<XmlElement>(() => row ? cloneElement(row.entry) : emptyElement('entry', { name: '' }))
  const [outerTab, setOuterTab] = useState<'ssl' | 'nodecrypt' | 'ssh'>('ssl')
  const [sslTab, setSslTab] = useState<'forward' | 'inbound' | 'protocol'>('forward')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const name = draft.attributes.name ?? ''
  const protocolSetting = (tag: string, fallback: boolean): boolean => {
    const node = entryChild(draft, 'ssl-protocol-settings', tag)
    return node ? node.text?.trim() === 'yes' : fallback
  }
  const protocolText = (tag: string): string => entryText(draft, 'ssl-protocol-settings', tag)

  const togglePath = (path: string[], value: boolean): void => {
    setDraft((current) => writeDeepBool(current, value, ...path))
  }

  const save = async (): Promise<void> => {
    if (saving) return
    const cleanName = name.trim()
    setError('')
    if (!cleanName) {
      setError(isEnglish ? 'Name is required.' : '请输入名称。')
      return
    }
    if ((mode === 'add' || cleanName !== row?.name) && rows.some((item) => item.name === cleanName)) {
      setError(isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。')
      return
    }
    setSaving(true)
    try {
      const updated = cloneElement(draft)
      updated.attributes.name = cleanName
      if (mode === 'add') {
        await unwrap(window.pa.executeRawApi({ action: 'set', xpath: baseXPath, element: serializeElement(updated) }))
      } else if (row) {
        if (cleanName !== row.name) {
          await unwrap(window.pa.executeRawApi({
            action: 'rename',
            xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`,
            newname: cleanName
          }))
        }
        await unwrap(window.pa.executeRawApi({
          action: 'edit',
          xpath: `${baseXPath}/entry[@name='${cleanName.replace(/'/g, '&apos;')}']`,
          element: serializeElement(updated)
        }))
      }
      notify(isEnglish ? 'Decryption profile saved.' : '解密配置文件已保存。', 'success')
      onSaved()
    } catch (saveError) {
      setError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const checkbox = (item: { path: string[]; en: string; zh: string }): JSX.Element => (
    <label key={item.path.join('-')} className="cwui-check cwui-dec-check">
      <input type="checkbox" checked={readDeepBool(draft, ...item.path)} onChange={(event) => togglePath(item.path, event.target.checked)} />
      <span>{isEnglish ? item.en : item.zh}</span>
    </label>
  )

  return (
    <CwDialog
      title={isEnglish ? 'Decryption Profile' : '解密配置文件'}
      isEnglish={isEnglish}
      width={900}
      onCancel={onClose}
      onConfirm={() => void save()}
      confirmDisabled={saving}
      className="cwui-dec-dialog"
    >
      <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-dec-name" className={`cwui-input ${!name.trim() ? 'is-invalid' : ''}`} value={name} maxLength={63} spellCheck={false} disabled={mode === 'edit'} onChange={(event) => setDraft((current) => ({ ...current, attributes: { ...current.attributes, name: event.target.value } }))} /></CwFormRow>
      <div className="cwui-dialog-tabs cwui-dec-outer-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={outerTab === 'ssl'} className={`cwui-dialog-tab ${outerTab === 'ssl' ? 'is-active' : ''}`} onClick={() => setOuterTab('ssl')}>{isEnglish ? 'SSL Decryption' : 'SSL 解密'}</button>
        <button type="button" role="tab" aria-selected={outerTab === 'nodecrypt'} className={`cwui-dialog-tab ${outerTab === 'nodecrypt' ? 'is-active' : ''}`} onClick={() => setOuterTab('nodecrypt')}>{isEnglish ? 'No Decryption' : '不解密'}</button>
        <button type="button" role="tab" aria-selected={outerTab === 'ssh'} className={`cwui-dialog-tab ${outerTab === 'ssh' ? 'is-active' : ''}`} onClick={() => setOuterTab('ssh')}>{isEnglish ? 'SSH Proxy' : 'SSH 代理'}</button>
      </div>
      {outerTab === 'ssl' ? (
        <>
          <div className="cwui-dialog-tabs cwui-dec-inner-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={sslTab === 'forward'} className={`cwui-dialog-tab ${sslTab === 'forward' ? 'is-active' : ''}`} onClick={() => setSslTab('forward')}>{isEnglish ? 'SSL Forward Proxy' : 'SSL 正向代理'}</button>
            <button type="button" role="tab" aria-selected={sslTab === 'inbound'} className={`cwui-dialog-tab ${sslTab === 'inbound' ? 'is-active' : ''}`} onClick={() => setSslTab('inbound')}>{isEnglish ? 'SSL Inbound Inspection' : 'SSL 入站检查'}</button>
            <button type="button" role="tab" aria-selected={sslTab === 'protocol'} className={`cwui-dialog-tab ${sslTab === 'protocol' ? 'is-active' : ''}`} onClick={() => setSslTab('protocol')}>{isEnglish ? 'SSL Protocol Settings' : 'SSL 协议设置'}</button>
          </div>
          {sslTab === 'forward' ? (
            <div className="cwui-dec-columns">
              <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Server Certificate Verification' : '服务器证书验证'}</legend>{FORWARD_CHECKS.map(checkbox)}</fieldset>
              <div>
                <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Unsupported Mode Checks' : '不支持模式检查'}</legend>{FORWARD_UNSUPPORTED.map(checkbox)}</fieldset>
                <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Failure Checks' : '失败检查'}</legend>{FORWARD_FAILURE.map(checkbox)}</fieldset>
              </div>
            </div>
          ) : null}
          {sslTab === 'inbound' ? (
            <div className="cwui-dec-columns">
              <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Unsupported Mode Checks' : '不支持模式检查'}</legend>{INBOUND_UNSUPPORTED.map(checkbox)}</fieldset>
              <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Failure Checks' : '失败检查'}</legend>{INBOUND_FAILURE.map(checkbox)}</fieldset>
            </div>
          ) : null}
          {sslTab === 'protocol' ? (
            <div className="cwui-dec-protocol">
              <div className="cwui-dec-version-row">
                <CwFormRow label={isEnglish ? 'Min Version' : '最低版本'}>
                  <select className="cwui-select" value={protocolText('min-version') || 'tls1-0'} onChange={(event) => setDraft((current) => writeDeepText(current, event.target.value, 'ssl-protocol-settings', 'min-version'))}>
                    {['sslv3', 'tls1-0', 'tls1-1', 'tls1-2', 'tls1-3'].map((value) => <option key={value} value={value}>{value === 'sslv3' ? 'SSLv3.0' : value.replace('tls1-', 'TLSv1.')}</option>)}
                  </select>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Max Version' : '最高版本'}>
                  <select className="cwui-select" value={protocolText('max-version') || 'max'} onChange={(event) => setDraft((current) => writeDeepText(current, event.target.value, 'ssl-protocol-settings', 'max-version'))}>
                    {['sslv3', 'tls1-0', 'tls1-1', 'tls1-2', 'tls1-3', 'max'].map((value) => <option key={value} value={value}>{value === 'max' ? 'Max' : value === 'sslv3' ? 'SSLv3.0' : value.replace('tls1-', 'TLSv1.')}</option>)}
                  </select>
                </CwFormRow>
              </div>
              <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Key Exchange Algorithms' : '密钥交换算法'}</legend>
                {PROTOCOL_KEYXCHG.map((item) => <label key={item.tag} className="cwui-check cwui-dec-check"><input type="checkbox" checked={protocolSetting(item.tag, item.defaultOn)} onChange={(event) => { const next = writeDeepBool(draft, event.target.checked, 'ssl-protocol-settings', item.tag); setDraft(next) }} /><span>{item.label}</span></label>)}
              </fieldset>
              <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Encryption Algorithms' : '加密算法'}</legend>
                {PROTOCOL_ENC.map((item) => <label key={item.tag} className="cwui-check cwui-dec-check"><input type="checkbox" checked={protocolSetting(item.tag, item.defaultOn)} onChange={(event) => setDraft((current) => writeDeepBool(current, event.target.checked, 'ssl-protocol-settings', item.tag))} /><span>{item.label}</span></label>)}
              </fieldset>
              <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Authentication Algorithms' : '认证算法'}</legend>
                {PROTOCOL_AUTH.map((item) => <label key={item.tag} className="cwui-check cwui-dec-check"><input type="checkbox" checked={protocolSetting(item.tag, item.defaultOn)} onChange={(event) => setDraft((current) => writeDeepBool(current, event.target.checked, 'ssl-protocol-settings', item.tag))} /><span>{item.label}</span></label>)}
              </fieldset>
            </div>
          ) : null}
        </>
      ) : null}
      {outerTab === 'nodecrypt' ? (
        <div className="cwui-dec-columns">
          <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Server Certificate Verification' : '服务器证书验证'}</legend>
            {[
              { path: ['ssl-no-proxy', 'block-expired-certificate'], en: 'Block sessions with expired certificates', zh: '阻止使用过期证书的会话' },
              { path: ['ssl-no-proxy', 'block-untrusted-issuer'], en: 'Block sessions with untrusted issuers', zh: '阻止使用不受信任颁发者的会话' }
            ].map(checkbox)}
          </fieldset>
        </div>
      ) : null}
      {outerTab === 'ssh' ? (
        <div className="cwui-dec-columns">
          <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Checks' : '检查'}</legend>
            {[
              { path: ['ssh-proxy', 'block-unsupported-version'], en: 'Block sessions with unsupported SSH versions', zh: '阻止使用不受支持 SSH 版本的会话' },
              { path: ['ssh-proxy', 'block-unsupported-alg'], en: 'Block sessions with unsupported SSH algorithms', zh: '阻止使用不受支持 SSH 算法的会话' },
              { path: ['ssh-proxy', 'block-ssh-errors'], en: 'Block sessions with SSH errors', zh: '阻止存在 SSH 错误的会话' },
              { path: ['ssh-proxy', 'block-if-no-resource'], en: 'Block sessions if resources not available', zh: '资源不可用时阻止会话' }
            ].map(checkbox)}
          </fieldset>
        </div>
      ) : null}
      {error ? <div className="cwui-form-error">{error}</div> : null}
    </CwDialog>
  )
}

export function ClassicDecryptionProfilePage(): JSX.Element {
  const { session } = useApp()
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: OBJECT_MISC_DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsysName },
    { key: 'profiles' },
    { key: 'decryption' }
  ], [vsysName])
  const baseXPath = `/config/devices/entry[@name='${OBJECT_MISC_DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/decryption`
  const predefined = useMemo(() => [{ xpath: '/config/predefined/profiles/decryption', steps: [{ key: 'decryption' }] }], [])
  return (
    <ObjectMiscDetailPage
      pageId="objects/decryption/decryption-profile"
      title="Decryption Profile"
      titleZh="解密配置文件"
      baseXPath={baseXPath}
      steps={steps}
      predefined={predefined}
      groups={GROUPS}
      actions={['add', 'delete', 'clone', 'export']}
      exportName="decryption-profiles"
      renderEditor={(context) => <DecryptionProfileDialog {...context} />}
    />
  )
}
