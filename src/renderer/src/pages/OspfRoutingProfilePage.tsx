import type { JSX } from 'react'
import { Share2 } from 'lucide-react'
import { redistributionFields, textField } from './RoutingProfilesShared'
import type { ProfileScopeConfig, RoutingProfilePageConfig } from './RoutingProfilesShared'
import { RoutingProfilesPageBase } from './RoutingProfilesShared'
import { OSPF_IF_TIMER_FIELDS, OSPF_SPF_TIMER_FIELDS } from './OspfProfileFields'

const OSPF_PAGE_ID = 'network/routing/routing-profiles/ospf'

const OSPF_REDIST_FIELDS = redistributionFields('', [
  { key: 'static', en: 'Static', zh: '静态', metricType: true, routeMap: true },
  { key: 'connected', en: 'Connected', zh: '直连', metricType: true, routeMap: true },
  { key: 'bgp', en: 'BGP', zh: 'BGP', metricType: true, routeMap: true },
  { key: 'default-route', en: 'Default Route', zh: '默认路由', metricType: true, always: true },
  { key: 'rip', en: 'RIP', zh: 'RIP', metricType: true, routeMap: true }
])

const OSPF_SCOPES: Record<string, ProfileScopeConfig> = {
  'devices.entry.network.routing-profile.ospf.spf-timer-profile': {
    sections: [
      {
        id: 'spf',
        en: 'SPF Timers',
        zh: 'SPF 定时器',
        descriptionEn: 'Global OSPF SPF scheduling timers.',
        descriptionZh: 'OSPF 全局 SPF 计算调度定时器。',
        fields: OSPF_SPF_TIMER_FIELDS
      }
    ],
    summaryFields: ['lsa-interval', 'spf-calculation-delay', 'initial-hold-time', 'max-hold-time']
  },
  'devices.entry.network.routing-profile.ospf.auth-profile': {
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
            maxLength: 8,
            placeholderEn: 'OSPF password',
            placeholderZh: 'OSPF 密码'
          })
        ]
      }
    ],
    summaryFields: ['choice.password']
  },
  'devices.entry.network.routing-profile.ospf.if-timer-profile': {
    sections: [
      {
        id: 'interface',
        en: 'Interface Timers',
        zh: '接口定时器',
        descriptionEn: 'OSPF hello, dead, retransmit, transit delay and graceful restart timers.',
        descriptionZh: 'OSPF Hello、失效、重传、传输延迟与平滑重启定时器。',
        fields: OSPF_IF_TIMER_FIELDS
      }
    ],
    summaryFields: ['hello-interval', 'dead-counts', 'retransmit-interval', 'transit-delay', 'gr-delay']
  },
  'devices.entry.network.routing-profile.ospf.redistribution-profile': {
    sections: [
      {
        id: 'redistribution',
        en: 'Redistribution Sources',
        zh: '重分发来源',
        descriptionEn:
          'Enable redistribution from each source, choose the metric type and optionally set a metric or route-map.',
        descriptionZh: '启用各来源路由的重分发，选择度量类型，并可设置度量值或路由映射。',
        fields: OSPF_REDIST_FIELDS,
        table: {
          rows: [
            { key: 'static', en: 'Static Routes', zh: '静态路由' },
            { key: 'connected', en: 'Connected Routes', zh: '直连路由' },
            { key: 'bgp', en: 'BGP', zh: 'BGP' },
            { key: 'default-route', en: 'Default Route', zh: '默认路由' },
            { key: 'rip', en: 'RIP', zh: 'RIP' }
          ],
          columns: [
            { key: 'enable', en: 'Enable', zh: '启用' },
            { key: 'always', en: 'Always', zh: '始终' },
            { key: 'metric', en: 'Metric', zh: '度量' },
            { key: 'metric-type', en: 'Metric-Type', zh: '度量类型' },
            { key: 'route-map', en: 'Route-Map', zh: '路由映射' }
          ]
        }
      }
    ],
    summaryFields: [
      'static.enable',
      'connected.enable',
      'bgp.enable',
      'default-route.enable',
      'rip.enable'
    ]
  }
}

const OSPF_CONFIG: RoutingProfilePageConfig = {
  descriptionEn:
    'Configure OSPF routing profiles for global SPF timers, authentication, interface timers and route redistribution.',
  descriptionZh: '配置 OSPF 路由配置文件：全局 SPF 定时器、身份验证、接口定时器与路由重分发。',
  csvFilename: 'ospf-routing-profiles.csv',
  icon: <Share2 size={16} />,
  scopes: OSPF_SCOPES
}

export function OspfRoutingProfilePage(): JSX.Element {
  return <RoutingProfilesPageBase pageId={OSPF_PAGE_ID} config={OSPF_CONFIG} />
}
