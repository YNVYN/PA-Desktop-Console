import type { JSX } from 'react'
import { useMemo } from 'react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import {
  ClassicObjectsMiscPage,
  OBJECT_MISC_DEVICE_NAME,
  entryBool,
  entryChild,
  entryText,
  type ObjectMiscColumn,
  type ObjectMiscColumnGroup
} from './ClassicDevicesPage'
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
    <ClassicObjectsMiscPage
      pageId="objects/decryption/decryption-profile"
      title="Decryption Profile"
      titleZh="解密配置文件"
      baseXPath={baseXPath}
      steps={steps}
      predefined={predefined}
      groups={GROUPS}
      actions={['add', 'delete', 'clone', 'export']}
      exportName="decryption-profiles"
    />
  )
}
