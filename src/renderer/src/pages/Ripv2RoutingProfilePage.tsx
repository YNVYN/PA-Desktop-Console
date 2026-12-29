import type { JSX } from 'react'
import { Radio } from 'lucide-react'
import { intField, redistributionFields, textField } from './RoutingProfilesShared'
import type { ProfileScopeConfig, RoutingProfilePageConfig } from './RoutingProfilesShared'
import { RoutingProfilesPageBase } from './RoutingProfilesShared'

const RIPV2_PAGE_ID = 'network/routing/routing-profiles/ripv2'

const RIP_GLOBAL_TIMER_FIELDS = [
  intField(
    'update-intervals',
    'Update Interval (sec)',
    '更新间隔（秒）',
    '30',
    false,
    5,
    2147483647
  ),
  intField(
    'expire-intervals',
    'Expire Interval (sec)',
    '过期间隔（秒）',
    '180',
    false,
    5,
    2147483647
  ),
  intField(
    'delete-intervals',
    'Delete Interval (sec)',
    '删除间隔（秒）',
    '120',
    false,
    5,
    2147483647
  )
]

const RIP_REDIST_FIELDS = redistributionFields('', [
  { key: 'static', en: 'Static', zh: '静态', routeMap: true },
  { key: 'connected', en: 'Connected', zh: '直连', routeMap: true },
  { key: 'bgp', en: 'BGP', zh: 'BGP', routeMap: true },
  { key: 'ospf', en: 'OSPF', zh: 'OSPF', routeMap: true }
])

const RIPV2_SCOPES: Record<string, ProfileScopeConfig> = {
  'devices.entry.network.routing-profile.rip.global-timer-profile': {
    sections: [
      {
        id: 'timer',
        en: 'Global Timers',
        zh: '全局定时器',
        descriptionEn: 'RIP route update, expiration and deletion intervals in seconds.',
        descriptionZh: 'RIP 路由更新、过期与删除间隔（秒）。',
        fields: RIP_GLOBAL_TIMER_FIELDS
      }
    ],
    summaryFields: ['update-intervals', 'expire-intervals', 'delete-intervals']
  },
  'devices.entry.network.routing-profile.rip.auth-profile': {
    sections: [
      {
        id: 'auth',
        en: 'Simple Password Authentication',
        zh: '简单密码认证',
        descriptionEn:
          'Configure the simple password. Existing MD5 key entries are preserved when the profile is edited.',
        descriptionZh: '配置简单密码认证；编辑已有配置文件时会保留其中已有的 MD5 密钥条目。',
        fields: [
          textField('choice.password', 'Password', '密码', {
            secret: true,
            maxLength: 16,
            placeholderEn: 'RIP password',
            placeholderZh: 'RIP 密码'
          })
        ]
      }
    ],
    summaryFields: ['choice.password']
  },
  'devices.entry.network.routing-profile.rip.redistribution-profile': {
    sections: [
      {
        id: 'redistribution',
        en: 'Redistribution Sources',
        zh: '重分发来源',
        descriptionEn:
          'Enable redistribution from each source and optionally set a metric or route-map.',
        descriptionZh: '启用各来源路由的重分发，并可设置度量值或路由映射。',
        fields: RIP_REDIST_FIELDS,
        table: {
          rows: [
            { key: 'static', en: 'Static Routes', zh: '静态路由' },
            { key: 'connected', en: 'Connected Routes', zh: '直连路由' },
            { key: 'bgp', en: 'BGP', zh: 'BGP' },
            { key: 'ospf', en: 'OSPF', zh: 'OSPF' }
          ],
          columns: [
            { key: 'enable', en: 'Enable', zh: '启用' },
            { key: 'metric', en: 'Metric', zh: '度量' },
            { key: 'route-map', en: 'Route-Map', zh: '路由映射' }
          ]
        }
      }
    ],
    summaryFields: ['static.enable', 'connected.enable', 'bgp.enable', 'ospf.enable']
  }
}

const RIPV2_CONFIG: RoutingProfilePageConfig = {
  descriptionEn:
    'Configure RIPv2 routing profiles for global update/expire/delete timers, authentication and route redistribution.',
  descriptionZh: '配置 RIPv2 路由配置文件：全局更新/过期/删除定时器、身份验证与路由重分发。',
  csvFilename: 'ripv2-routing-profiles.csv',
  icon: <Radio size={16} />,
  scopes: RIPV2_SCOPES
}

export function Ripv2RoutingProfilePage(): JSX.Element {
  return <RoutingProfilesPageBase pageId={RIPV2_PAGE_ID} config={RIPV2_CONFIG} />
}
