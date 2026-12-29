import type { JSX } from 'react'
import { Podcast } from 'lucide-react'
import { boolField, intField, textField } from './RoutingProfilesShared'
import type { ProfileScopeConfig, RoutingProfilePageConfig } from './RoutingProfilesShared'
import { RoutingProfilesPageBase } from './RoutingProfilesShared'

const MULTICAST_PAGE_ID = 'network/routing/routing-profiles/multicast'

const PIM_INTERFACE_TIMER_FIELDS = [
  intField('assert-interval', 'Assert Interval', 'Assert 间隔', '177', false, 1, 65534),
  intField('hello-interval', 'Hello Interval', 'Hello 间隔', '30', false, 1, 180),
  intField('join-prune-interval', 'Join/Prune Interval', 'Join/Prune 间隔', '60', false, 60, 600)
]

const IGMP_INTERFACE_QUERY_FIELDS = [
  intField(
    'max-query-response-time',
    'Max Query Response Time',
    '最大查询响应时间',
    '10',
    false,
    1,
    25
  ),
  intField('query-interval', 'Query Interval', '查询间隔', '125', false, 1, 1800),
  intField(
    'last-member-query-interval',
    'Last Member Query Interval',
    '最后成员查询间隔',
    '1',
    false,
    1,
    25
  ),
  boolField('immediate-leave', 'Immediate Leave', '立即离开', 'no')
]

const MSDP_TIMER_FIELDS = [
  intField(
    'keep-alive-interval',
    'Keep-Alive Interval (sec)',
    'Keep-Alive 间隔（秒）',
    '60',
    false,
    1,
    65535
  ),
  intField('message-timeout', 'Message Timeout (sec)', '消息超时（秒）', '75', false, 1, 65535),
  intField(
    'connection-retry-interval',
    'Connection Retry Interval (sec)',
    '连接重试间隔（秒）',
    '30',
    false,
    1,
    65535
  )
]

const MULTICAST_SCOPES: Record<string, ProfileScopeConfig> = {
  'devices.entry.network.routing-profile.multicast.pim-interface-timer-profile': {
    sections: [
      {
        id: 'pim',
        en: 'IPv4 PIM Interface Timers',
        zh: 'IPv4 PIM 接口定时器',
        descriptionEn: 'PIM assert, hello and join/prune message intervals in seconds.',
        descriptionZh: 'PIM Assert、Hello 与 Join/Prune 报文间隔（秒）。',
        fields: PIM_INTERFACE_TIMER_FIELDS
      }
    ],
    summaryFields: ['assert-interval', 'hello-interval', 'join-prune-interval']
  },
  'devices.entry.network.routing-profile.multicast.igmp-interface-query-profile': {
    sections: [
      {
        id: 'igmp',
        en: 'IPv4 IGMP Interface Query',
        zh: 'IPv4 IGMP 接口查询',
        descriptionEn: 'IGMP query response, group query and leave handling settings.',
        descriptionZh: 'IGMP 查询响应、组查询与离开处理参数。',
        fields: IGMP_INTERFACE_QUERY_FIELDS
      }
    ],
    summaryFields: [
      'max-query-response-time',
      'query-interval',
      'last-member-query-interval',
      'immediate-leave'
    ]
  },
  'devices.entry.network.routing-profile.multicast.msdp-auth-profile': {
    sections: [
      {
        id: 'msdp-auth',
        en: 'MSDP Authentication',
        zh: 'MSDP 身份验证',
        descriptionEn: 'Shared secret used for TCP MD5 authentication between MSDP peers.',
        descriptionZh: '用于 MSDP 邻居之间 TCP MD5 认证的共享密钥。',
        fields: [
          textField('secret', 'Shared Secret', '共享密钥', {
            secret: true,
            maxLength: 63,
            placeholderEn: 'Shared secret',
            placeholderZh: '共享密钥'
          })
        ]
      }
    ],
    summaryFields: ['secret']
  },
  'devices.entry.network.routing-profile.multicast.msdp-timer-profile': {
    sections: [
      {
        id: 'msdp-timer',
        en: 'MSDP Timers',
        zh: 'MSDP 定时器',
        descriptionEn: 'MSDP keep-alive, message timeout and connection retry intervals.',
        descriptionZh: 'MSDP Keep-Alive、消息超时与连接重试间隔。',
        fields: MSDP_TIMER_FIELDS
      }
    ],
    summaryFields: ['keep-alive-interval', 'message-timeout', 'connection-retry-interval']
  }
}

const MULTICAST_CONFIG: RoutingProfilePageConfig = {
  descriptionEn:
    'Configure IPv4 PIM interface timers, IGMP query profiles and MSDP authentication/timer profiles.',
  descriptionZh: '配置 IPv4 PIM 接口定时器、IGMP 查询配置文件以及 MSDP 认证/定时器配置文件。',
  csvFilename: 'multicast-routing-profiles.csv',
  icon: <Podcast size={16} />,
  scopes: MULTICAST_SCOPES
}

export function MulticastRoutingProfilePage(): JSX.Element {
  return <RoutingProfilesPageBase pageId={MULTICAST_PAGE_ID} config={MULTICAST_CONFIG} />
}
