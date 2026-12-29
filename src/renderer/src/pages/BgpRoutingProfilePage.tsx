import type { JSX } from 'react'
import { Link } from 'lucide-react'
import {
  boolField,
  enumField,
  intField,
  redistributionFields,
  textField
} from './RoutingProfilesShared'
import type {
  ProfileField,
  ProfileFieldOption,
  ProfileScopeConfig,
  RoutingProfilePageConfig
} from './RoutingProfilesShared'
import { RoutingProfilesPageBase } from './RoutingProfilesShared'

const BGP_PAGE_ID = 'network/routing/routing-profiles/bgp'

const ORF_OPTIONS: ProfileFieldOption[] = [
  { value: 'none', en: 'None', zh: '无' },
  { value: 'both', en: 'Both', zh: '发送和接收' },
  { value: 'receive', en: 'Receive', zh: '接收' },
  { value: 'send', en: 'Send', zh: '发送' }
]

const BGP_TIMER_FIELDS: ProfileField[] = [
  intField('keep-alive-interval', 'Keep-Alive Interval (sec)', 'Keep-Alive 间隔（秒）', '30', false, 1, 1200),
  intField('hold-time', 'Hold Time (sec)', 'Hold 时间（秒）', '90', false, 3, 3600),
  intField(
    'reconnect-retry-interval',
    'Reconnect Retry Interval (sec)',
    '重连重试间隔（秒）',
    '15',
    false,
    1,
    3600
  ),
  intField('open-delay-time', 'Open Delay Time (sec)', 'Open 延迟时间（秒）', '0', false, 0, 240),
  intField(
    'min-route-adv-interval',
    'Min Route Advertisement Interval (sec)',
    '最小路由通告间隔（秒）',
    '30',
    false,
    1,
    600
  )
]

function afiFields(prefix: string, labelEn: string, labelZh: string): ProfileField[] {
  return [
    boolField(`${prefix}.enable`, `${labelEn} Enable`, `${labelZh}启用`, 'no'),
    boolField(
      `${prefix}.soft-reconfig-with-stored-info`,
      `${labelEn} Soft Reconfiguration`,
      `${labelZh}软重配置`,
      'yes'
    ),
    boolField(
      `${prefix}.add-path.tx-all-paths`,
      `${labelEn} Add-Path TX All Paths`,
      `${labelZh} Add-Path 发送全部路径`,
      'no'
    ),
    boolField(
      `${prefix}.add-path.tx-bestpath-per-AS`,
      `${labelEn} Add-Path TX Bestpath Per AS`,
      `${labelZh} Add-Path 每 AS 最优路径`,
      'no'
    ),
    intField(
      `${prefix}.allowas-in.choice.occurrence`,
      `${labelEn} AllowAS-In Occurrences`,
      `${labelZh}允许 AS 出现次数`,
      '1',
      false,
      1,
      10
    ),
    boolField(`${prefix}.as-override`, `${labelEn} AS Override`, `${labelZh} AS 覆盖`, 'no'),
    boolField(`${prefix}.default-originate`, `${labelEn} Default Originate`, `${labelZh}默认发起`, 'no'),
    intField(
      `${prefix}.maximum-prefix.num_prefixes`,
      `${labelEn} Maximum Prefixes`,
      `${labelZh}最大前缀数`,
      '1000',
      false,
      1,
      2147483647
    ),
    intField(
      `${prefix}.maximum-prefix.threshold`,
      `${labelEn} Maximum Prefix Threshold`,
      `${labelZh}最大前缀阈值`,
      '100',
      false,
      1,
      100
    ),
    intField(
      `${prefix}.maximum-prefix.action.choice.restart.interval`,
      `${labelEn} Max-Prefix Restart Interval (min)`,
      `${labelZh}最大前缀重启间隔（分钟）`,
      '1',
      false,
      1,
      65535
    ),
    boolField(
      `${prefix}.route-reflector-client`,
      `${labelEn} Route Reflector Client`,
      `${labelZh}路由反射器客户端`,
      'no'
    ),
    enumField(
      `${prefix}.orf.orf-prefix-list`,
      `${labelEn} ORF List`,
      `${labelZh} ORF 列表`,
      'none',
      ORF_OPTIONS
    ),
    textField(
      `${prefix}.default-originate-map`,
      `${labelEn} Default Originate Route-Map`,
      `${labelZh}默认发起路由映射`
    )
  ]
}

function bgpFilterFields(prefix: string, labelEn: string, labelZh: string): ProfileField[] {
  return [
    textField(
      `${prefix}.filter-list.inbound`,
      `${labelEn} Incoming AS-Path Access-List`,
      `${labelZh}入站 AS-Path 访问列表`
    ),
    textField(
      `${prefix}.filter-list.outbound`,
      `${labelEn} Outgoing AS-Path Access-List`,
      `${labelZh}出站 AS-Path 访问列表`
    ),
    textField(
      `${prefix}.inbound-network-filters.distribute-list`,
      `${labelEn} Incoming Access-List`,
      `${labelZh}入站访问列表`
    ),
    textField(
      `${prefix}.inbound-network-filters.prefix-list`,
      `${labelEn} Incoming Prefix-List`,
      `${labelZh}入站前缀列表`
    ),
    textField(
      `${prefix}.outbound-network-filters.distribute-list`,
      `${labelEn} Outgoing Access-List`,
      `${labelZh}出站访问列表`
    ),
    textField(
      `${prefix}.outbound-network-filters.prefix-list`,
      `${labelEn} Outgoing Prefix-List`,
      `${labelZh}出站前缀列表`
    ),
    textField(
      `${prefix}.route-maps.inbound`,
      `${labelEn} Incoming Route-Map`,
      `${labelZh}入站路由映射`
    ),
    textField(
      `${prefix}.route-maps.outbound`,
      `${labelEn} Outgoing Route-Map`,
      `${labelZh}出站路由映射`
    ),
    textField(
      `${prefix}.unsuppress-map`,
      `${labelEn} Unsuppress Route-Map`,
      `${labelZh}取消抑制路由映射`
    )
  ]
}

const BGP_REDIST_V4 = redistributionFields('choice.ipv4.choice.unicast', [
  { key: 'static', en: 'IPv4 Static', zh: 'IPv4 静态', routeMap: true },
  { key: 'connected', en: 'IPv4 Connected', zh: 'IPv4 直连', routeMap: true },
  { key: 'ospf', en: 'IPv4 OSPF', zh: 'IPv4 OSPF', routeMap: true },
  { key: 'rip', en: 'IPv4 RIP', zh: 'IPv4 RIP', routeMap: true }
])

const BGP_REDIST_V6 = redistributionFields('choice.ipv6.choice.unicast', [
  { key: 'static', en: 'IPv6 Static', zh: 'IPv6 静态', routeMap: true },
  { key: 'connected', en: 'IPv6 Connected', zh: 'IPv6 直连', routeMap: true },
  { key: 'ospfv3', en: 'IPv6 OSPFv3', zh: 'IPv6 OSPFv3', routeMap: true }
])

const DESCRIPTION_FIELD = (): ProfileField =>
  textField('description', 'Description', '描述', { multiline: true })

const BGP_SCOPES: Record<string, ProfileScopeConfig> = {
  'devices.entry.network.routing-profile.bgp.auth-profile': {
    sections: [
      {
        id: 'auth',
        en: 'Authentication',
        zh: '身份验证',
        fields: [
          textField('secret', 'Shared Secret', '共享密钥', {
            secret: true,
            maxLength: 63,
            placeholderEn: 'Shared secret',
            placeholderZh: '共享密钥',
            hintEn: 'Used for TCP MD5 authentication between BGP peers.',
            hintZh: '用于 BGP 邻居之间的 TCP MD5 认证。'
          })
        ]
      }
    ],
    summaryFields: ['secret']
  },
  'devices.entry.network.routing-profile.bgp.timer-profile': {
    sections: [
      {
        id: 'timer',
        en: 'Timer Values',
        zh: '计时器参数',
        descriptionEn: 'Configure BGP keep-alive, hold, reconnect, open delay and route advertisement timers.',
        descriptionZh: '配置 BGP Keep-Alive、Hold、重连、Open 延迟与路由通告定时器。',
        fields: BGP_TIMER_FIELDS
      }
    ],
    summaryFields: [
      'keep-alive-interval',
      'hold-time',
      'reconnect-retry-interval',
      'open-delay-time',
      'min-route-adv-interval'
    ]
  },
  'devices.entry.network.routing-profile.bgp.address-family-profile': {
    sections: [
      {
        id: 'ipv4-unicast',
        en: 'IPv4 Unicast',
        zh: 'IPv4 单播',
        descriptionEn: 'Address-family options applied to IPv4 unicast peers.',
        descriptionZh: '应用于 IPv4 单播邻居的地址族参数。',
        fields: afiFields('choice.ipv4.unicast', 'IPv4 Unicast', 'IPv4 单播')
      },
      {
        id: 'ipv4-multicast',
        en: 'IPv4 Multicast',
        zh: 'IPv4 组播',
        descriptionEn: 'Address-family options applied to IPv4 multicast peers.',
        descriptionZh: '应用于 IPv4 组播邻居的地址族参数。',
        fields: afiFields('choice.ipv4.multicast', 'IPv4 Multicast', 'IPv4 组播')
      },
      {
        id: 'ipv6-unicast',
        en: 'IPv6 Unicast',
        zh: 'IPv6 单播',
        descriptionEn: 'Address-family options applied to IPv6 unicast peers.',
        descriptionZh: '应用于 IPv6 单播邻居的地址族参数。',
        fields: afiFields('choice.ipv6.unicast', 'IPv6 Unicast', 'IPv6 单播')
      }
    ],
    summaryFields: [
      'choice.ipv4.unicast.enable',
      'choice.ipv4.multicast.enable',
      'choice.ipv6.unicast.enable',
      'choice.ipv4.unicast.maximum-prefix.num_prefixes'
    ]
  },
  'devices.entry.network.routing-profile.bgp.dampening-profile': {
    sections: [
      {
        id: 'dampening',
        en: 'Dampening Values',
        zh: '抑制参数',
        descriptionEn: 'Control route flap dampening penalties, reuse/suppress thresholds and maximum suppress time.',
        descriptionZh: '配置路由震荡抑制的惩罚值、重用/抑制阈值与最大抑制时间。',
        fields: [
          DESCRIPTION_FIELD(),
          intField('half-life', 'Half-Life (min)', '半衰期（分钟）', '15', false, 1, 65535),
          intField('reuse-limit', 'Reuse Limit', '重用阈值', '750', false, 1, 2147483647),
          intField('suppress-limit', 'Suppress Limit', '抑制阈值', '2000', false, 1, 2147483647),
          intField(
            'max-suppress-limit',
            'Max Suppress Limit (min)',
            '最大抑制时间（分钟）',
            '60',
            false,
            1,
            65535
          )
        ]
      }
    ],
    summaryFields: ['description', 'half-life', 'reuse-limit', 'suppress-limit', 'max-suppress-limit']
  },
  'devices.entry.network.routing-profile.bgp.redistribution-profile': {
    sections: [
      {
        id: 'redist-ipv4',
        en: 'IPv4 Unicast Redistribution',
        zh: 'IPv4 单播重分发',
        descriptionEn: 'Enable redistribution from each IPv4 source and optionally set a metric or route-map.',
        descriptionZh: '启用各 IPv4 来源的路由重分发，可选设置度量值或路由映射。',
        fields: BGP_REDIST_V4,
        table: {
          rows: [
            { key: 'choice.ipv4.choice.unicast.static', en: 'IPv4 Static', zh: 'IPv4 静态' },
            { key: 'choice.ipv4.choice.unicast.connected', en: 'IPv4 Connected', zh: 'IPv4 直连' },
            { key: 'choice.ipv4.choice.unicast.ospf', en: 'IPv4 OSPF', zh: 'IPv4 OSPF' },
            { key: 'choice.ipv4.choice.unicast.rip', en: 'IPv4 RIP', zh: 'IPv4 RIP' }
          ],
          columns: [
            { key: 'enable', en: 'Enable', zh: '启用' },
            { key: 'metric', en: 'Metric', zh: '度量' },
            { key: 'route-map', en: 'Route-Map', zh: '路由映射' }
          ]
        }
      },
      {
        id: 'redist-ipv6',
        en: 'IPv6 Unicast Redistribution',
        zh: 'IPv6 单播重分发',
        descriptionEn: 'Enable redistribution from each IPv6 source and optionally set a metric or route-map.',
        descriptionZh: '启用各 IPv6 来源的路由重分发，可选设置度量值或路由映射。',
        fields: BGP_REDIST_V6,
        table: {
          rows: [
            { key: 'choice.ipv6.choice.unicast.static', en: 'IPv6 Static', zh: 'IPv6 静态' },
            { key: 'choice.ipv6.choice.unicast.connected', en: 'IPv6 Connected', zh: 'IPv6 直连' },
            { key: 'choice.ipv6.choice.unicast.ospfv3', en: 'IPv6 OSPFv3', zh: 'IPv6 OSPFv3' }
          ],
          columns: [
            { key: 'enable', en: 'Enable', zh: '启用' },
            { key: 'metric', en: 'Metric', zh: '度量' },
            { key: 'route-map', en: 'Route-Map', zh: '路由映射' }
          ]
        }
      }
    ],
    summaryFields: [
      'choice.ipv4.choice.unicast.static.enable',
      'choice.ipv4.choice.unicast.connected.enable',
      'choice.ipv4.choice.unicast.ospf.enable',
      'choice.ipv4.choice.unicast.rip.enable',
      'choice.ipv6.choice.unicast.static.enable',
      'choice.ipv6.choice.unicast.connected.enable',
      'choice.ipv6.choice.unicast.ospfv3.enable'
    ]
  },
  'devices.entry.network.routing-profile.bgp.filtering-profile': {
    sections: [
      {
        id: 'filtering-general',
        en: 'General',
        zh: '常规',
        fields: [DESCRIPTION_FIELD()]
      },
      {
        id: 'filtering-ipv4-unicast',
        en: 'IPv4 Unicast',
        zh: 'IPv4 单播',
        descriptionEn: 'AS-Path, network and route-map filters for IPv4 unicast.',
        descriptionZh: 'IPv4 单播的 AS-Path、网络与路由映射过滤。',
        fields: bgpFilterFields('choice.ipv4.unicast', 'IPv4 Unicast', 'IPv4 单播')
      },
      {
        id: 'filtering-ipv4-multicast',
        en: 'IPv4 Multicast',
        zh: 'IPv4 组播',
        descriptionEn: 'AS-Path, network and route-map filters for IPv4 multicast.',
        descriptionZh: 'IPv4 组播的 AS-Path、网络与路由映射过滤。',
        fields: bgpFilterFields('choice.ipv4.multicast', 'IPv4 Multicast', 'IPv4 组播')
      },
      {
        id: 'filtering-ipv6-unicast',
        en: 'IPv6 Unicast',
        zh: 'IPv6 单播',
        descriptionEn: 'AS-Path, network and route-map filters for IPv6 unicast.',
        descriptionZh: 'IPv6 单播的 AS-Path、网络与路由映射过滤。',
        fields: bgpFilterFields('choice.ipv6.unicast', 'IPv6 Unicast', 'IPv6 单播')
      }
    ],
    summaryFields: [
      'description',
      'choice.ipv4.unicast.filter-list.inbound',
      'choice.ipv4.unicast.filter-list.outbound'
    ]
  }
}

const BGP_CONFIG: RoutingProfilePageConfig = {
  descriptionEn:
    'Configure BGP routing profiles for TCP MD5 authentication, timers, IPv4/IPv6 address-family options, dampening, route redistribution and filtering.',
  descriptionZh:
    '配置 BGP 路由配置文件：TCP MD5 认证、定时器、IPv4/IPv6 地址族选项、路由震荡抑制、路由重分发与过滤。',
  csvFilename: 'bgp-routing-profiles.csv',
  icon: <Link size={16} />,
  scopes: BGP_SCOPES
}

export function BgpRoutingProfilePage(): JSX.Element {
  return <RoutingProfilesPageBase pageId={BGP_PAGE_ID} config={BGP_CONFIG} />
}
