import type { ConfigSectionId, ConfigSectionMeta } from './types'

const HOURS = Array.from({ length: 24 }, (_, hour) => {
  const value = String(hour).padStart(2, '0')
  return { value, label: `${value}:00` }
})

const APP_CATEGORIES = [
  { value: 'business-systems', label: 'business-systems（业务系统）' },
  { value: 'collaboration', label: 'collaboration（协作）' },
  { value: 'general-internet', label: 'general-internet（通用互联网）' },
  { value: 'industrial-systems', label: 'industrial-systems（工业系统）' },
  { value: 'media', label: 'media（媒体）' },
  { value: 'networking', label: 'networking（网络）' },
  { value: 'saas-services', label: 'saas-services（SaaS 服务）' }
]

const APP_TECHNOLOGIES = [
  { value: 'browser-based', label: 'browser-based（基于浏览器）' },
  { value: 'client-server', label: 'client-server（客户端/服务器）' },
  { value: 'network-protocol', label: 'network-protocol（网络协议）' },
  { value: 'peer-to-peer', label: 'peer-to-peer（点对点）' }
]

export const CONFIG_SECTIONS: ConfigSectionMeta[] = [
  {
    id: 'applications',
    title: '应用程序',
    group: 'objects',
    eyebrow: '对象 / 应用',
    description:
      '管理在防火墙上自定义的应用识别条目。端口使用 tcp/端口 或 udp/端口 格式；修改先进入候选配置。',
    namePlaceholder: '例如：my-custom-app',
    fields: [
      {
        key: 'category',
        label: '类别',
        kind: 'select',
        required: true,
        options: APP_CATEGORIES,
        defaultValue: 'business-systems'
      },
      {
        key: 'subcategory',
        label: '子类别',
        kind: 'text',
        required: true,
        placeholder: 'database',
        defaultValue: 'database',
        hint: '使用 PAN-OS 应用子类别标识，例如 database、email、file-sharing。'
      },
      {
        key: 'technology',
        label: '技术',
        kind: 'select',
        required: true,
        options: APP_TECHNOLOGIES,
        defaultValue: 'browser-based'
      },
      {
        key: 'risk',
        label: '风险等级',
        kind: 'select',
        required: true,
        options: ['1', '2', '3', '4', '5'].map((value) => ({ value, label: `${value}（1 最低，5 最高）` })),
        defaultValue: '3'
      },
      {
        key: 'ports',
        label: '默认端口',
        kind: 'list',
        required: true,
        placeholder: 'tcp/8080\nudp/53',
        hint: '每行一个 tcp/端口 或 udp/端口；至少一项。'
      },
      {
        key: 'timeout',
        label: '会话超时（秒）',
        kind: 'number',
        required: true,
        defaultValue: '30',
        placeholder: '30',
        hint: '1–604800 秒。'
      },
      {
        key: 'description',
        label: '描述',
        kind: 'textarea',
        placeholder: '可选，说明自定义应用的用途'
      }
    ],
    listColumns: [
      { key: 'category', label: '类别' },
      { key: 'subcategory', label: '子类别' },
      { key: 'risk', label: '风险' },
      { key: 'ports', label: '默认端口' }
    ]
  },
  {
    id: 'applicationGroups',
    title: '应用程序组',
    group: 'objects',
    eyebrow: '对象 / 应用组',
    description: '将多个应用或应用组组合为一个引用对象，供安全策略和策略规则使用。',
    namePlaceholder: '例如：business-apps',
    fields: [
      {
        key: 'members',
        label: '成员',
        kind: 'list',
        required: true,
        placeholder: 'web-browsing\nssl',
        hint: '每行一个应用或应用组名称；至少一项。'
      }
    ],
    listColumns: [{ key: 'members', label: '成员' }]
  },
  {
    id: 'externalLists',
    title: '外部动态列表',
    group: 'objects',
    eyebrow: '对象 / 外部动态列表',
    description:
      '管理从外部 URL 定时拉取的 IP、域名或 URL 列表。列表类型决定条目内容的格式；客户端保存每日拉取时间。',
    namePlaceholder: '例如：blocked-ips',
    fields: [
      {
        key: 'type',
        label: '列表类型',
        kind: 'select',
        required: true,
        options: [
          { value: 'ip', label: 'IP（IPv4 地址）' },
          { value: 'domain', label: 'Domain（域名）' },
          { value: 'url', label: 'URL' }
        ],
        defaultValue: 'ip'
      },
      {
        key: 'url',
        label: '来源 URL',
        kind: 'text',
        required: true,
        placeholder: 'https://example.com/blocklist.txt',
        hint: '必须可从防火墙直接访问。'
      },
      {
        key: 'at',
        label: '每日拉取时间',
        kind: 'select',
        required: true,
        options: HOURS,
        defaultValue: '01',
        hint: '按设备本地时区每日拉取一次。'
      },
      {
        key: 'description',
        label: '描述',
        kind: 'textarea',
        placeholder: '可选，说明列表来源与用途'
      }
    ],
    listColumns: [
      { key: 'type', label: '类型' },
      { key: 'url', label: '来源 URL' },
      { key: 'at', label: '拉取时间' }
    ]
  },
  {
    id: 'zones',
    title: '安全域',
    group: 'network',
    eyebrow: '网络 / 区域',
    description:
      '管理 Layer3、Layer2、Virtual Wire、Tap 和 Tunnel 区域及其接口成员。区域修改会在提交后生效。',
    namePlaceholder: '例如：trust',
    fields: [
      {
        key: 'type',
        label: '区域类型',
        kind: 'select',
        required: true,
        options: [
          { value: 'layer3', label: 'Layer3' },
          { value: 'layer2', label: 'Layer2' },
          { value: 'virtual-wire', label: 'Virtual Wire' },
          { value: 'tap', label: 'Tap' },
          { value: 'tunnel', label: 'Tunnel' }
        ],
        defaultValue: 'layer3'
      },
      {
        key: 'members',
        label: '接口成员',
        kind: 'list',
        placeholder: 'ethernet1/1\nloopback.1',
        hint: '每行一个接口名称。可以先留空，之后在接口页面或此处添加。'
      }
    ],
    listColumns: [
      { key: 'type', label: '类型' },
      { key: 'members', label: '接口成员' }
    ]
  },
  {
    id: 'ethernetInterfaces',
    title: '以太网接口',
    group: 'network',
    eyebrow: '网络 / 接口 / 以太网',
    description:
      '为物理以太网接口配置模式、Layer3 地址和注释。修改会直接写入候选配置，提交后才会影响运行网络。',
    note: '本页仅显示和管理 Layer3 / Layer2 模式的以太网接口；tap、Virtual Wire、HA 等其他模式请使用 API 工作台或原版 Web UI。',
    namePlaceholder: '例如：ethernet1/1',
    nameHint: '格式为 ethernet<槽位>/<端口>，例如 ethernet1/1。',
    fields: [
      {
        key: 'mode',
        label: '接口模式',
        kind: 'select',
        required: true,
        options: [
          { value: 'layer3', label: 'Layer3' },
          { value: 'layer2', label: 'Layer2' }
        ],
        defaultValue: 'layer3'
      },
      {
        key: 'ips',
        label: 'IP 地址/掩码',
        kind: 'list',
        placeholder: '192.168.1.1/24',
        hint: 'Layer3 模式至少需要一个 IPv4 地址/掩码；每行一个。',
        visibleWhen: { key: 'mode', values: ['layer3'] }
      },
      {
        key: 'comment',
        label: '注释',
        kind: 'textarea',
        placeholder: '可选，说明接口用途或对端设备'
      }
    ],
    listColumns: [
      { key: 'mode', label: '模式' },
      { key: 'ips', label: 'IP 地址' },
      { key: 'comment', label: '注释' }
    ]
  },
  {
    id: 'loopbackInterfaces',
    title: '回环接口',
    group: 'network',
    eyebrow: '网络 / 接口 / 回环',
    description: '管理 loopback 单元及其 IP 地址。常用于管理地址、BGP/OSPF Router ID 或隧道源地址。',
    namePlaceholder: '例如：loopback.1',
    nameHint: '格式为 loopback.<编号>。',
    fields: [
      {
        key: 'ips',
        label: 'IP 地址/掩码',
        kind: 'list',
        required: true,
        placeholder: '10.0.0.1/32',
        hint: '每行一个 IPv4 地址/掩码，至少一项。'
      },
      {
        key: 'comment',
        label: '注释',
        kind: 'textarea',
        placeholder: '可选，说明回环接口用途'
      }
    ],
    listColumns: [
      { key: 'ips', label: 'IP 地址' },
      { key: 'comment', label: '注释' }
    ]
  },
  {
    id: 'tunnelInterfaces',
    title: '隧道接口',
    group: 'network',
    eyebrow: '网络 / 接口 / 隧道',
    description: '管理 tunnel 单元及其 IP 地址，用于 IPsec、GRE 或其它隧道场景。',
    namePlaceholder: '例如：tunnel.1',
    nameHint: '格式为 tunnel.<编号>。',
    fields: [
      {
        key: 'ips',
        label: 'IP 地址/掩码',
        kind: 'list',
        required: true,
        placeholder: '10.10.0.1/30',
        hint: '每行一个 IPv4 地址/掩码，至少一项。'
      },
      {
        key: 'comment',
        label: '注释',
        kind: 'textarea',
        placeholder: '可选，说明隧道用途'
      }
    ],
    listColumns: [
      { key: 'ips', label: 'IP 地址' },
      { key: 'comment', label: '注释' }
    ]
  },
  {
    id: 'virtualRouters',
    title: '虚拟路由器',
    group: 'network',
    eyebrow: '网络 / 虚拟路由器',
    description:
      '管理虚拟路由器及其接口成员。默认虚拟路由器名为 default；创建后的静态路由可以在“静态路由”页面维护。',
    namePlaceholder: '例如：default 或 branch-vr',
    fields: [
      {
        key: 'interfaces',
        label: '接口成员',
        kind: 'list',
        placeholder: 'ethernet1/1\nethernet1/2',
        hint: '接口必须已经在接口页面配置；每行一个接口名称。'
      }
    ],
    listColumns: [{ key: 'interfaces', label: '接口成员' }],
    note: '删除虚拟路由器前请先移除其静态路由和接口成员；正在被引用的虚拟路由器无法删除。'
  },
  {
    id: 'staticRoutes',
    title: '静态路由',
    group: 'network',
    eyebrow: '网络 / 虚拟路由器 / 静态路由',
    description:
      '为所选虚拟路由器管理 IPv4 静态路由。目的地和下一跳或出接口至少填写一项；写入候选配置。',
    namePlaceholder: '例如：default-via-isp',
    scopeLabel: '虚拟路由器',
    fields: [
      {
        key: 'destination',
        label: '目的地',
        kind: 'text',
        required: true,
        placeholder: '0.0.0.0/0 或 10.10.0.0/16',
        hint: 'IPv4 网络前缀。'
      },
      {
        key: 'nexthop',
        label: '下一跳 IP',
        kind: 'text',
        required: true,
        placeholder: '192.168.1.1',
        hint: 'IPv4 下一跳地址。'
      },
      {
        key: 'metric',
        label: 'Metric',
        kind: 'number',
        defaultValue: '10',
        placeholder: '10',
        hint: '可选，1–65535。'
      }
    ],
    listColumns: [
      { key: 'destination', label: '目的地' },
      { key: 'nexthop', label: '下一跳 IP' },
      { key: 'metric', label: 'Metric' }
    ],
    note: '本页面当前固定写入路由表的 unicast 表；策略路由和其它虚拟路由器高级设置请使用 API 工作台或原版 Web UI。'
  }
]

export const CONFIG_SECTION_BY_ID = Object.fromEntries(
  CONFIG_SECTIONS.map((section) => [section.id, section])
) as Record<string, ConfigSectionMeta>

export const CONFIG_SECTION_IDS = CONFIG_SECTIONS.map((section) => section.id) as ConfigSectionId[]

export function isConfigSectionId(value: unknown): value is ConfigSectionId {
  return typeof value === 'string' && (CONFIG_SECTION_IDS as string[]).includes(value)
}
