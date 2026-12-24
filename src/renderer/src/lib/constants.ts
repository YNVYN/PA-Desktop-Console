import type {
  AddressType,
  CrudDatasetName,
  DatasetName,
  NatTranslationType
} from '@shared/types'

export const ADDRESS_TYPE_LABELS: Record<AddressType, string> = {
  'ip-netmask': 'IP 地址 / 网段',
  'ip-range': 'IP 范围',
  'ip-wildcard': 'IP 通配符',
  fqdn: 'FQDN 域名'
}

export const ADDRESS_TYPE_HINTS: Record<AddressType, string> = {
  'ip-netmask': '例如 10.0.0.10 或 10.0.0.0/24，也支持 IPv6',
  'ip-range': '例如 10.0.0.10-10.0.0.20',
  'ip-wildcard': '例如 10.0.0.0/255.255.255.0',
  fqdn: '例如 example.com 或 *.example.com'
}

export const ADDRESS_TYPE_PLACEHOLDERS: Record<AddressType, string> = {
  'ip-netmask': '10.0.0.10 或 10.0.0.0/24',
  'ip-range': '10.0.0.10-10.0.0.20',
  'ip-wildcard': '10.0.0.0/255.255.255.0',
  fqdn: 'example.com 或 *.example.com'
}

export const RULE_ACTION_LABELS: Record<string, string> = {
  allow: '允许',
  deny: '拒绝',
  drop: '丢弃',
  'reset-client': '重置客户端',
  'reset-server': '重置服务端',
  'reset-both': '重置双方'
}

export const RULE_ACTION_OPTIONS = [
  { value: 'allow', label: '允许 (allow)' },
  { value: 'deny', label: '拒绝 (deny)' },
  { value: 'drop', label: '丢弃 (drop)' },
  { value: 'reset-client', label: '重置客户端 (reset-client)' },
  { value: 'reset-server', label: '重置服务端 (reset-server)' },
  { value: 'reset-both', label: '重置双方 (reset-both)' }
]

export const NAT_TRANSLATION_LABELS: Record<NatTranslationType, string> = {
  none: '不转换源地址（仅目的 NAT）',
  'dynamic-ip-and-port': '动态 IP 和端口 (DIPP)',
  'persistent-dynamic-ip-and-port': '持久动态 IP 和端口 (Persistent DIPP)',
  'dynamic-ip': '动态 IP (dynamic-ip)',
  'static-ip': '静态 IP (static-ip)'
}

export const KIND_LABELS: Record<CrudDatasetName, string> = {
  addresses: '地址对象',
  addressGroups: '地址组',
  services: '服务对象',
  serviceGroups: '服务组',
  tags: '标签',
  securityRules: '安全策略',
  natRules: 'NAT 策略'
}

export const DATASET_LABELS: Record<DatasetName | 'commit', string> = {
  info: '设备信息',
  addresses: '地址对象',
  addressGroups: '地址组',
  services: '服务对象',
  serviceGroups: '服务组',
  tags: '标签',
  securityRules: '安全策略',
  natRules: 'NAT 策略',
  zones: '安全区域',
  interfaces: '接口',
  commit: '配置提交'
}

export const COMMON_APPLICATIONS = [
  'any',
  'web-browsing',
  'ssl',
  'dns',
  'ssh',
  'ms-rdp',
  'ping',
  'icmp',
  'http',
  'https',
  'ftp',
  'smtp',
  'imap',
  'pop3',
  'ldap',
  'ldaps',
  'smb',
  'ms-sql-db',
  'mysql',
  'kerberos',
  'ntp',
  'snmp',
  'dhcp',
  'active-directory',
  'office365',
  'google-base',
  'facebook-base',
  'youtube-base',
  'ssl-tunnel',
  'quic-base',
  'windows-update',
  'git',
  'github',
  'gitlab',
  'zoom',
  'ms-teams',
  'webex-meeting',
  'dropbox',
  'box',
  'aws',
  'azure'
]

export const COMMON_SERVICES = [
  'any',
  'application-default',
  'service-http',
  'service-https',
  'service-ssh',
  'service-dns',
  'service-ms-rdp',
  'service-ping',
  'service-smtp',
  'service-pop3',
  'service-imap',
  'service-ftp',
  'service-ldap',
  'service-smb',
  'service-ms-sql',
  'service-mysql',
  'service-ntp',
  'service-snmp',
  'service-http-alt'
]

export const PENDING_ACTION_LABELS: Record<string, string> = {
  create: '新建',
  update: '修改',
  delete: '删除',
  move: '移动'
}

export const API_DOCS_URL =
  'https://docs.paloaltonetworks.com/ngfw/api/pan-os-xml-api-request-types-and-actions'

export const APP_GITHUB_URL = ''
