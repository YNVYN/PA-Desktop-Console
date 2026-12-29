import { intField } from './RoutingProfilesShared'
import type { ProfileField } from './RoutingProfilesShared'

/** Shared by the OSPF and OSPFv3 dedicated pages. */
export const OSPF_SPF_TIMER_FIELDS: ProfileField[] = [
  intField('lsa-interval', 'LSA Interval (sec)', 'LSA 间隔（秒）', '5', false, 1, 10),
  intField(
    'spf-calculation-delay',
    'SPF Calculation Delay (sec)',
    'SPF 计算延迟（秒）',
    '5',
    false,
    0,
    600
  ),
  intField('initial-hold-time', 'Initial Hold Time (sec)', '初始 Hold 时间（秒）', '5', false, 0, 600),
  intField('max-hold-time', 'Max Hold Time (sec)', '最大 Hold 时间（秒）', '5', false, 0, 600)
]

export const OSPF_IF_TIMER_FIELDS: ProfileField[] = [
  intField('hello-interval', 'Hello Interval (sec)', 'Hello 间隔（秒）', '10', false, 1, 3600),
  intField('dead-counts', 'Dead Counts', '失效计数', '4', false, 3, 20),
  intField('retransmit-interval', 'Retransmit Interval (sec)', '重传间隔（秒）', '5', false, 1, 1800),
  intField('transit-delay', 'Transit Delay (sec)', '传输延迟（秒）', '1', false, 1, 1800),
  intField('gr-delay', 'GR Delay (sec)', 'GR 延迟（秒）', '10', false, 1, 10)
]
