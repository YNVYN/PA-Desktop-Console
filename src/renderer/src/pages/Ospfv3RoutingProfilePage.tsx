import type { JSX } from 'react'
import { Workflow } from 'lucide-react'
import { redistributionFields, textField } from './RoutingProfilesShared'
import type { ProfileScopeConfig, RoutingProfilePageConfig } from './RoutingProfilesShared'
import { RoutingProfilesPageBase } from './RoutingProfilesShared'
import { OSPF_IF_TIMER_FIELDS, OSPF_SPF_TIMER_FIELDS } from './OspfProfileFields'

const OSPFV3_PAGE_ID = 'network/routing/routing-profiles/ospfv3'

const OSPFV3_REDIST_FIELDS = redistributionFields('', [
  { key: 'static', en: 'Static', zh: '静态', metricType: true, routeMap: true },
  { key: 'connected', en: 'Connected', zh: '直连', metricType: true, routeMap: true },
  { key: 'bgp', en: 'BGP', zh: 'BGP', metricType: true, routeMap: true },
  { key: 'default-route', en: 'Default Route', zh: '默认路由', metricType: true, always: true }
])

const OSPFV3_SCOPES: Record<string, ProfileScopeConfig> = {
  'devices.entry.network.routing-profile.ospfv3.spf-timer-profile': {
    sections: [
      {
        id: 'spf',
        en: 'SPF Timers',
        zh: 'SPF 定时器',
        descriptionEn: 'Global OSPFv3 SPF scheduling timers.',
        descriptionZh: 'OSPFv3 全局 SPF 计算调度定时器。',
        fields: OSPF_SPF_TIMER_FIELDS
      }
    ],
    summaryFields: ['lsa-interval', 'spf-calculation-delay', 'initial-hold-time', 'max-hold-time']
  },
  'devices.entry.network.routing-profile.ospfv3.auth-profile': {
    sections: [
      {
        id: 'auth',
        en: 'IPsec Authentication',
        zh: 'IPsec 认证',
        descriptionEn:
          'Configure the 8-digit hexadecimal SPI. Existing ESP/AH algorithms and keys are preserved when the profile is edited.',
        descriptionZh: '配置 8 位十六进制 SPI；编辑已有配置文件时会保留其中已有的 ESP/AH 算法与密钥。',
        fields: [
          textField('spi', 'SPI', 'SPI', {
            maxLength: 8,
            placeholderEn: 'Hex SPI, for example 00000001',
            placeholderZh: '十六进制 SPI，例如 00000001',
            hintEn: 'Eight hexadecimal digits shared by the inbound and outbound SA.',
            hintZh: '入站和出站 SA 共用的 8 位十六进制数。'
          })
        ]
      }
    ],
    summaryFields: ['spi']
  },
  'devices.entry.network.routing-profile.ospfv3.if-timer-profile': {
    sections: [
      {
        id: 'interface',
        en: 'Interface Timers',
        zh: '接口定时器',
        descriptionEn: 'OSPFv3 hello, dead, retransmit, transit delay and graceful restart timers.',
        descriptionZh: 'OSPFv3 Hello、失效、重传、传输延迟与平滑重启定时器。',
        fields: OSPF_IF_TIMER_FIELDS
      }
    ],
    summaryFields: ['hello-interval', 'dead-counts', 'retransmit-interval', 'transit-delay', 'gr-delay']
  },
  'devices.entry.network.routing-profile.ospfv3.redistribution-profile': {
    sections: [
      {
        id: 'redistribution',
        en: 'Redistribution Sources',
        zh: '重分发来源',
        descriptionEn:
          'Enable redistribution from each source, choose the metric type and optionally set a metric or route-map.',
        descriptionZh: '启用各来源路由的重分发，选择度量类型，并可设置度量值或路由映射。',
        fields: OSPFV3_REDIST_FIELDS,
        table: {
          rows: [
            { key: 'static', en: 'Static Routes', zh: '静态路由' },
            { key: 'connected', en: 'Connected Routes', zh: '直连路由' },
            { key: 'bgp', en: 'BGP', zh: 'BGP' },
            { key: 'default-route', en: 'Default Route', zh: '默认路由' }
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
    summaryFields: ['static.enable', 'connected.enable', 'bgp.enable', 'default-route.enable']
  }
}

const OSPFV3_CONFIG: RoutingProfilePageConfig = {
  descriptionEn:
    'Configure OSPFv3 routing profiles for global SPF timers, IPsec authentication, interface timers and route redistribution.',
  descriptionZh:
    '配置 OSPFv3 路由配置文件：全局 SPF 定时器、IPsec 身份验证、接口定时器与路由重分发。',
  csvFilename: 'ospfv3-routing-profiles.csv',
  icon: <Workflow size={16} />,
  scopes: OSPFV3_SCOPES
}

export function Ospfv3RoutingProfilePage(): JSX.Element {
  return <RoutingProfilesPageBase pageId={OSPFV3_PAGE_ID} config={OSPFV3_CONFIG} />
}
