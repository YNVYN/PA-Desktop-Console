# Network 分类全量选项逻辑审计

- 审计对象：`webui-config-pages.json` 中 `id` 以 `network/` 开头的全部配置页面（共 **36** 页）。
- 真实 WebUI 证据：`/tmp/webui93` 中来自 `192.168.13.93` 的 PAN-OS 11.x WebUI 副本（只读）。本文引用的相对路径均以 `/tmp/webui93` 为根。
- 本仓库证据：`src/renderer/src/assets/webui-config-pages.json`、`src/renderer/src/assets/panos-schema.json`（`WEBUI_SCHEMA_VERSION = 11.1.4`）、`src/renderer/src/pages/*`、`src/renderer/src/lib/webuiConfig.ts`、`src/renderer/src/pages/WebUiConfigPage.tsx`、`src/renderer/src/pages/ClassicWebUiConfigPage.tsx`、`docs/webui-pages/network.json`、`docs/classic-webui-status.md`。
- 本次只读研究，不联网、不连接真实设备、不修改源码、不提交；唯一写入文件为本报告。
- 页面路由：当前 `src/renderer/src/assets/webui-config-pages.json` 中 36 个 `network/` 页面全部是 `handling=config`、没有自定义 `route`，实际入口为 `webui:<pageId>`；组件分派由 `WebUiConfigPage.tsx` 的 pageId 分支完成。`docs/webui-pages/network.json` 是较早的审计快照，其中 `zones`/`virtual-routers` 的 `handling=existing`、`route=zones/virtualRouters` 记录与当前 assets 不一致；本报告以当前 assets + `WebUiConfigPage.tsx` 实际分派为准，并在相关章节注明该历史关系。
- 判断“当前实现”时使用的口径：
  - **原生专用**：`WebUiConfigPage.tsx` 中显式分支到专用组件。
  - **原生通用**：`GenericWebUiConfigPage` 按 `webui-config-pages.json` scope 生成页签，再交给 `WebUiScopeEditor`（数组入口为列表编辑；sequence 根回退到 `ConfigSchemaPage`）。
  - **经典专用**：`ClassicWebUiConfigPage.tsx` 的 `CLASSIC_WEBUI_PAGES` 或显式分支。
  - **经典通用**：`ClassicGenericWebUiPage`，复用同一套 `WebUiScopeEditor`，参数 `classic` 只改变外观。

---

## 1. 结论摘要

1. **Interfaces 是最大缺口，且不是“少量高级字段”问题**：当前原生/经典 Interfaces 页只有一个“模式 + IPv4 静态地址 + MTU + 注释”的子集；真实 WebUI 还包含 IPv4 的静态/DHCP/PPPoE 三选一、完整 IPv6（静态/DHCPv6/PPPoE/inherited）、子接口（`units`）、接口管理配置、Netflow、LLDP、LACP、ARP/NDP/MSS、DDNS、SD-WAN 绑定、上游 NAT、VLAN/虚拟路由器/虚拟线/安全域/VSYS 的跨 XPath 赋值与删除清理，以及 Cluster/PoE/Cellular/Fail Open 等平台标签页。详见第 4 节。
2. **Virtual Routers 已覆盖接口成员、IPv4/IPv6 静态路由（含 Path Monitoring）、ECMP、管理距离、RIP（全局/定时器/接口/导出规则）、重分发配置文件、OSPF/OSPFv3、Multicast（全局/SSM/SPT/RP/接口组 IGMP/组权限/PIM）与 BGP（全局/Peer Group/Peer/重分发规则/聚合/import/export 策略基础）**；仍缺 BGP 条件通告与高级 match/action 字段、静态路由 BFD、next-hop 全 union 与 VSYS 清理。
3. **IPSec Tunnels 的分支安全保存已修复**：原生/经典按 `manual-key` / `global-protect-satellite` / `auto-key` 分支分别读取与构建，保存时只保留当前分支；Manual Key 的端点、SPI、ESP/AH、算法与密钥已可编辑（密钥输入留空且算法不变时保留密文，也可显式清除认证/加密密钥）。仍缺 IPv6 地址类型、`hw-acceleration`、运行态状态等。
4. **GlobalProtect Gateway 的双对象保存已补齐**：原生/经典按 vsys、network 网关绑定、site-to-site 绑定三对象保存，处理 tunnel-mode、命名 `-N`/`-S`、本地地址同步、旧对象清理与删除清理；site-to-site 客户端字段（IP 池、DNS、拆分隧道、隧道监控、IPSec crypto、路由更新等）已可编辑。仍缺保存失败后的完整回滚与部分 network 侧高级字段。
5. **Generic 编辑器有一个系统性限制**：只把 `node-type="choice"` 当互斥分支；`node-type="union"` 会被当成普通分组同时展示所有子节点。因此 Proxy 的 `enablement`、QoS Profile 的 `class-bandwidth-type` 等在多处通用页面中无法保证互斥；同时 `avail`/`saveMap`/EXTRA 副作用/自定义删除逻辑全部不会执行。
6. **删除清理普遍缺失**：真实 WebUI 的接口删除会清除 Zone、Virtual Router、VLAN、Virtual Wire、VSYS 的引用并清理子接口；VLAN/Virtual Wire/Virtual Router 删除会清理 VSYS `import` 引用。当前 Interface/VLAN/Virtual Wire/Virtual Router 页面多数只发一次 `delete`。
7. **经典模式覆盖与原生高度不对称**：经典有更完整的 Zone、LLDP Profile、Interface Mgmt、BFD Profile；已补 Virtual Routers、IKE/IPSec Crypto、DNS Proxy、DHCP；仍没有 VLAN、Virtual Wires、QoS、LLDP、Proxy、Zone Protection、SD-WAN Interface Profile 的专用页，只能使用通用编辑器。
8. 多个真实 WebUI 动态/校验行为完全未实现：平台限制（最大 MTU、AE 上限、接口槽位）、模式切换时的旧引用清理、ECMP 修改告警、IPv6 接口校验、Zone Protection/QoS 的结构化编辑器和确认弹窗等。
9. 本地 `panos-schema.json` 与真实副本脚本存在少量不一致：例如 VLAN 的 `virtual-interface.l3-forwarding` 在真实 `VLANViewer.js` 的内嵌 schema 中存在，但本地 schema 与当前 VLAN 页均未暴露；Zone 的 `network.external` 在 `ZonesViewer.js` 中存在，但本地 schema 的 `zone.network.choice` 只有 tap/virtual-wire/layer2/layer3/tunnel。
10. 由于本任务要求“基于真实 WebUI 副本”，下文中把“真实 WebUI 行为”与“本地 schema 是否有对应节点”分开描述。若两者冲突，以真实副本脚本为行为证据，并明确标记本地 schema 缺口。

---

## 2. 36 页实现总表

| 页面 id | 页面 | 原生实现 | 经典实现 | 主要问题/优先级 |
|---|---|---|---|---|
| `network/interfaces` | Interfaces | `InterfacesPage` 专用 | `ClassicInterfacesPage` 专用 | 绝大部分字段/模式/跨 XPath 缺失；P0 |
| `network/zones` | Zones | `ZonesPage` 专用 | `ClassicZonesPage` 专用 | 原生的扩展属性、shared-gateway、external/tunnel 类型缺失；经典扩展较全；P1 |
| `network/vlans` | VLANs | `VlansPage` 专用 | 通用 | 缺 `l3-forwarding`、VSYS 关联/删除引用、跨 VLAN/VWire 接口唯一性、完整 schema 约束；P2 |
| `network/virtual-wires` | Virtual Wires | `VirtualWiresPage` 专用 | 通用 | 列表基本完整，缺 `location`/VSYS、删除引用等；P2 |
| `network/virtual-routers` | Virtual Routers | `VirtualRoutersPage` 专用 | `ClassicVirtualRoutersPage` 专用 | 接口/IPv4+IPv6 静态/Path Monitoring/ECMP/管理距离/RIP/重分发/OSPF/OSPFv3/Multicast（含接口组/候选 RP/组权限/PIM）/BGP（含重分发/聚合/import/export 基础）已完成；缺 BGP 条件通告/高级策略字段 |
| `network/routing/logical-routers` | Logical Routers | `LogicalRoutersPage` 专用 | `ClassicLogicalRoutersPage` 专用 | 只做名称+default VRF 接口；协议原样保留，无法编辑；P2 |
| `network/routing/routing-profiles/bgp` | BGP | 混合（Timer 专用，其余通用） | 混合 | 除 Timer 外全部走通用；无动态/AFI/策略结构化编辑；P1 |
| `network/routing/routing-profiles/bfd` | BFD | `BfdProfilesPage` 专用 | `ClassicBfdProfilesPage` 专用 | 字段基本完整；默认值策略与真实 UI 未完全对齐；P2 |
| `network/routing/routing-profiles/ospf` | OSPF | 混合（Global/Interface 专用） | 混合 | Auth/Redist 通用；缺少引用重命名校验；P1 |
| `network/routing/routing-profiles/ospfv3` | OSPFv3 | 混合（Global/Interface 专用） | 混合 | 同上；P1 |
| `network/routing/routing-profiles/ripv2` | RIPv2 | 混合（Timer 专用） | 混合 | Auth/Redist 通用；P1 |
| `network/routing/routing-profiles/filters` | Filters | 通用 | 通用 | Route-Map/Access-list 深层结构仅裸 schema 编辑；P1 |
| `network/routing/routing-profiles/multicast` | Multicast | 混合（PIM/IGMP 专用） | 混合 | MSDP Auth/Timer 通用；P1 |
| `network/ipsec-tunnels` | IPSec Tunnels | `IpsecTunnelsPage` 专用 | `ClassicIpsecTunnelsPage` 专用 | 只按 Auto Key 重建；编辑 Manual/GP 会被忽略/破坏；P0 |
| `network/gre-tunnels` | GRE Tunnels | `GreTunnelsPage` 专用 | `ClassicGreTunnelsPage` 专用 | 缺列表派生的 VR/VSYS/Zone 信息与 floating-ip 显式编辑；P2 |
| `network/dhcp` | DHCP | `DhcpPage` 专用 | `ClassicDhcpPage` 专用 | Server/Relay 分签、按角色合并/删除、真实列与 700/400 弹窗；运行态 IP Allocation 未实现 |
| `network/dns-proxy` | DNS Proxy | `DnsProxyPage` 专用 | `ClassicDnsProxyPage` 专用 | 真实 9 列、800×500 弹窗与 Rules/Static/Advanced 页签；顶部字段与 Interfaces 控件仍有差异 |
| `network/secure-web-gateway` | Proxy | 通用 | 通用 | `enablement` union 不互斥；无 toggleType 删除其他分支；P1 |
| `network/global-protect/portals` | Portals | `GlobalProtectPortalsPage` 专用 | 专用 | clientless/satellite/client-config（含 configs 基础字段）与 config-selection（证书配置、Custom Checks）已完成；缺高级 configs 字段 |
| `network/global-protect/gateways` | Gateways | `GlobalProtectGatewaysPage` 专用 | 专用 | 双对象/tunnel-mode/roles/site-to-site 已完成；缺失败回滚与部分高级字段 |
| `network/global-protect/mdm` | MDM | 通用 | 通用 | 简单字段基本可编辑；缺运行态连接状态、location/VSYS 语义；P2 |
| `network/global-protect/clientless-apps` | Clientless Apps | 通用 | 通用 | 缺 shared 范围与图标文件上传/校验；P2 |
| `network/global-protect/clientless-app-groups` | Clientless App Groups | 通用 | 通用 | 缺 shared 范围、有序成员引用；P2 |
| `network/qos` | QoS | 通用 | 通用 | 真实页是树形接口/组/成员；通用页无树、无接口候选、类名/默认组约束；P1 |
| `network/lldp` | LLDP | 通用 | 通用 | 真实页只显示 5 项；通用页暴露全部 9 项，需确认平台可写性；P2 |
| `network/network-profiles/gp-app-ipsec-crypto` | GlobalProtect IPSec Crypto | 通用 | 通用 | 字段简单，基本可编辑；建议增加枚举约束校验；P2 |
| `network/network-profiles/ike-gateways` | IKE Gateways | `IkeGatewaysPage` 专用 | `ClassicIkeGatewaysPage` 专用 | 缺 floating-ip、IKEv1/v2 独立 profile、证书高级/PPK 等；P1 |
| `network/network-profiles/ipsec-crypto` | IPSec Crypto | `CryptoProfilesPage` 专用 | 通用 | 经典走通用；union lifetime/lifesize 有互斥问题；P2 |
| `network/network-profiles/ike-crypto` | IKE Crypto | `CryptoProfilesPage` 专用 | 通用 | 经典走通用；union lifetime 有互斥问题；P2 |
| `network/network-profiles/tunnel-monitor` | Monitor | `TunnelMonitorProfilesPage` 专用 | `ClassicMonitorProfilePage` 专用 | 字段/默认值完整；P2 |
| `network/network-profiles/interface-mgmt` | Interface Mgmt | 通用 | `ClassicInterfaceMgmtProfilePage` 专用 | 原生缺安全运营模式隐藏 HTTP/Telnet/UDP、无 permitted-ip 校验；P2 |
| `network/network-profiles/zone-protection` | Zone Protection | 通用 | 通用 | 真实页有大量定制编辑器、触发器与告警；通用页只有 schema 表单；P1 |
| `network/network-profiles/qos-profile` | QoS Profile | 通用 | 通用 | 缺 class 固定命名/默认 class4、union class-bandwidth-type 互斥、带宽校验；P1 |
| `network/network-profiles/lldp-profile` | LLDP Profile | 通用 | `ClassicLldpProfilePage` 专用 | 原生通用页无 management-address 的接口/地址对象联动；P2 |
| `network/network-profiles/bfd-profile` | BFD Profile | 通用 | `ClassicBfdProfilePage` 专用 | 通用页无平台支持性隐藏；P2 |
| `network/sdwan-interface-profile` | SD-WAN Interface Profile | 通用 | 通用 | 缺 shared 范围、link-type/path-monitoring 联动、破坏性告警、license 禁用；P1 |

---

## 3. 通用实现的结构性限制（所有“通用”页面共有）

以下不是某个页面的个别缺陷，而是 `GenericWebUiConfigPage` / `WebUiScopeEditor` / `ConfigSchemaPage` 的固有行为，影响大量 Network 页：

1. **`union` 不是互斥选择**。`configSchema.ts` 的 `isChoiceSchema` 只识别 `node-type === "choice"`；`ConfigSchemaPage.tsx` 对 `type === 'union'` 执行 `renderGroup`（约 1222 行）。结果：`lease`（unlimited/timeout）、`class-bandwidth-type`（mbps/percentage）、`enablement`（none/explicit/transparent/paloalto）、`lifetime`（seconds/minutes/hours/days，但 Crypto 页有专用实现）、`local-address.choice`、`peer-address` 等 union 的所有分支会同时出现在表单里，且没有切换互斥、清理其他分支的 `saveMap`。真实 WebUI 通过 RadioCardBuilder/saveMap 明确二选一。
2. **无动态可见性**。真实 JavaScript 大量使用 `uiHint.avail`（如 `layer3.ipv4.choice`、IKE version、Zone shared-gateway、LLDP link type、SD-WAN path-monitoring）。通用页只按 schema `hidden/internal/readonly` 过滤，不执行任何 `avail` 条件。
3. **无自定义保存/加载映射**。`saveMap`、`dataMap`、`EXTRA`、`getEditRecordJSON`、`showConfirmationOnOK`、`okCallback` 等都不会运行。跨 XPath 赋值、双对象保存、删除清理、保存前告警全部缺失。
4. **`disabled="yes"` 没有隐藏**。`isHiddenNode` 只看 hidden/internal/readonly（`configSchema.ts:115-117`）。因此 schema 中标记 `disabled` 的节点（如 `loopback.unnumbered`、VR OSPF commit-bit、QoS `round-trip-time`）仍可能在通用页出现，存在写入无效字段或提交失败的风险。
5. **默认值只做占位提示，不会自动写入**。`renderLeafRow` 用 `attr.default` 作为 placeholder（约 907 行），但不把默认值写入 XML；真实 WebUI 往往依赖“空值= schema 默认”。用户会误以为未填即保存为默认值，而实际需要显式填写才能与真实 WebUI 的默认显示保持一致。
6. **校验不完整**。通用页有 `min/max/maxlen`、enum 下拉、required 标记、entry 名称校验，但没有 `max-count`、平台上限、正则、跨字段/跨节点校验，也没有真实 WebUI 的告警确认；required 叶子是否强制也不一定一致。
7. **不能表达 `singleton` 与组合视图**。例如真实 DNS Proxy 是 network + vsys 的注入组合页；Proxy 是 enablement + 三个网关的同一页面；QoS 是接口/组/成员的树形视图。通用页只能按 scope 拆成多个 Tab，丢失联动。
8. **删除/新增语义不匹配**。通用页对数组条目是整条 `delete`；真实页可能只删子节点（DHCP `server`/`relay`）、需要清理空条目、需要清理 VSYS import 等。通用页也不做“先删再建”的双写事务。
9. `ClassicGenericWebUiPage` 复用完全相同的 `WebUiScopeEditor`（`classic` 参数仅样式），因此以上限制经典通用页同样存在。

---

## 4. 重点：Interfaces（`network/interfaces`）真实 WebUI 逻辑

### 4.1 页面结构与接口种类

真实接口一级页签（`js/pan/network/interfaces/InterfacesViewer.js:2160-2250`）：

- 非 Cluster：`Ethernet`；Cluster：`Cluster Ethernet`（二选一，不是额外标签）。
- `VLAN`：`isVMFirewallInCloudMode()` 时隐藏。
- `Loopback`、`Tunnel`。
- `SD-WAN`：`isClusteringEnabled()` 时隐藏。
- `PoE`：`cfg.platform.poe_first_port` 与 `num_poe_ports` 都存在时显示（或 CMS）。
- `Cellular`：`isCellularSupported()` 且非 Cluster 时显示。
- `Fail Open`：`cfg.platform.fail-open` 存在（或 CMS）时显示。

Ethernet 页工具栏（`EthernetInterfaceViewer.js:70-100`）有：新增 Ethernet、新增 Ethernet 子接口、新增 Aggregate Group、删除、override、revert。`EthernetInterfaceViewer` 同时把 `aggregate-ethernet` 路径作为关联配置；聚合组有单独的模型 `AggregateGroupFormViewer.js`。

本地 schema 只有 `devices.entry.network.interface.{ethernet,aggregate-ethernet,vlan,loopback,tunnel,sdwan}`，`webui-config-pages.json` 的 notes 已指出 PoE/Cellular/Fail Open 属于运行期注入/当前 schema 不存在，Cluster Ethernet 也不在当前 scope 中。

真实代码中通过了 `Pan.network.interfaces.InterfacesSchema` 注入 schema（`EthernetInterfaceViewer.js` 等），所以 PoE 等字段在完整 WebUI 中可见，但不能直接从本地 `panos-schema.json` 补齐。

### 4.2 接口模式与互斥关系

- **Ethernet**（`js/pan/network/interfaces/EthernetInterfaceFormViewer.js`，`choices`）：
  - schema：`layer3`、`layer2`、`virtual-wire`、`tap`、`ha`、`decrypt-mirror`、`aggregate-group`。
  - 真实 PHP 的 `PhysicalInterface::getInterfaceType`（`php/network/PhysicalInterface.php:95-115`）还识别 `log-card`、`breakout`；`LogicalInterface::getInterfaceType`（`php/network/LogicalInterface.php`）也包含二者。前端对 `log-card` 有专门字段（`$.log-card.ip-address/netmask/default-gateway/...`），对 `breakout` 有 `$.breakout`。
  - VM cloud 模式移除 `tap`、`virtual-wire`、`layer2`；Cluster 模式移除 `layer2`（`EthernetInterfaceFormViewer.js` 的 `modifyChildrenNames`；`ZonesViewer.js` 对不同环境也有类似裁剪）。
  - `aggregate-group` 是 Ethernet 物理口进入聚合组的模式（只有聚合组名，不应有 IP/模式细节）；Aggregate Ethernet 是聚合接口本身（`aeN`），有 layer3/layer2/virtual-wire/ha/decrypt-mirror 模式。
- **Aggregate Ethernet**：schema 模式为 `layer3`、`layer2`、`virtual-wire`、`ha`、`decrypt-mirror`（没有 `tap`、`aggregate-group`）。
- **VLAN / Loopback / Tunnel / SD-WAN**：这些是 `/network/interface/{vlan|loopback|tunnel|sdwan}` 的**容器 sequence**，逻辑接口在 `.units.entry`。VLAN/Loopback/Tunnel 的 units 固定是 Layer3（`VlanInterface::collectAddDataInfo()` 等把 `choice` 强制为 `layer3`）；SD-WAN units 不是普通 Layer3，见 4.5。
- 当前 `InterfacesPage` 支持 `layer3/layer2/virtual-wire/tap/ha/decrypt-mirror/aggregate`（读模式时把 `aggregate-group` 映射为 `aggregate`），但**创建时不提供 `aggregate-group`、`log-card`、`breakout`**。创建时选择 mode 后只生成空 mode 节点，不能进行模式切换。
- **重要**：真实 WebUI 的接口类型选择不是仅新增时可选；编辑已有接口时切换模式会执行旧分支清理、旧引用清理，必要时删除旧逻辑子接口。`SingleInterface::clearOldAssignInfo()`（`php/network/SingleInterface.php:700-760`）在模式变化时删除旧 Zone/VR/VLAN/VWire/VSYS 引用；`clearOldReferences()` 在 l2/l3/vwire 模式下删除 `units` 旧逻辑接口。

### 4.3 名称、数量与平台限制

- 物理 Ethernet：名称由槽位产生（`ethernet1/<slot>`）；真实 `NetworkDirect.completeEthernetInterface`（`php/network/Interfaces.php:900 行附近`）按设备 chassis 的 PPC 槽位计算可用槽位；Cluster Ethernet 使用 `nodeN` 名称体系。
- Aggregate Ethernet：真实名称字段是 `pan-ae-namefield`，最大值来自 `Panos.network.aggregateEthernet.getMaxEntryLimit()`（`LogicalNameField.js:130-155`），不是固定值；真实 schema help 可显示 `ae1 - ae8`/`ae1 - ae16` 等平台差异。
- VLAN/Loopback/Tunnel/SD-WAN 逻辑接口：`pan-logicalnamefield` 使用数字字段 `1-9999`（`LogicalNameField.js`）。VLAN ID 业务范围仍受设备/平台与 schema 约束；真实 WebUI 常见 1–4094。
- Ethernet 子接口名称 `ethernet1/1.<id>` / `aeN.<id>` 保存在 `layer3.units.entry` / `layer2.units.entry` / `virtual-wire.units.entry` 等。
- MTU：schema `layer3.mtu` / `vlan.mtu` / `loopback.mtu` / `tunnel.mtu` 范围 576–9216；真实前端 `InterfaceFormViewer.initComponent()` 把 max 改成设备 `$.max-mtu`（`Pan.network.interfaces.MaxMTU = record.get('$.max-mtu')`，`InterfacesViewer.js:1763`）。未开 Jumbo Frame 时平台最大值可能只有 1500；schema help 明确写了“up to 9216 in Jumbo-Frame mode, up to 1500 otherwise”。

### 4.4 字段与默认值（真实 WebUI/本地 schema 对齐）

#### Ethernet / Aggregate Ethernet 公共部分

- `name`（自动/槽位生成；Aggregate 为 aeN）。
- `comment`：最多 1023 字符。当前 `InterfacesPage` 输入限制 1024（会与 schema maxlen 1023 不一致）。
- `link-speed`、`link-duplex`、`link-state`：本地 schema 默认 `auto`；`link-state` 可选 auto/up/down；这些位于真实 Ethernet 表单的 Advanced → Link Settings，当前页未暴露。
- `lacp.port-priority`：aggregate-group 模式下显示。
- PoE：`poe.poe-enabled`、`poe.poe-rsvd-pwr`（运行期注入 schema；真实页按端口范围决定是否显示 PoE Settings）。
- `lacp.*`：Aggregate/layer2/layer3/virtual-wire 分支中可见（enable、mode、transmission-rate、fast-failover、system-priority、max-ports，以及 high-availability 选项）；模式切换时 `enableLACP` 有 `saveMap`：若 virtual-wire 直接返回；若关闭 enable 会删除 HA passive-pre-negotiation；Cluster 下可能删除 layer2。

#### Layer3 分支（Ethernet/Aggregate）

- **IPv4 类型三选一**（真实 JS 的 `ipv4.choice` 虚拟字段；不是 XML 节点）：
  - `ip`：静态地址数组 `ip.entry[@name]`，每个 entry 是“IPv4/掩码或地址对象名”，可选 `sdwan-gateway`；`max-count=255`。
  - `dhcp-client`：`enable` 默认 yes；`create-default-route` 默认 yes；`send-hostname.enable` 默认 no，`hostname` 默认 system-hostname；`default-route-metric` 默认 10（1–65535）。真实表单还提供“Show DHCP Client Runtime Info”链接。
  - `pppoe`：`enable` 默认 yes；`authentication` 默认 PAP（可选 CHAP / PAP / auto）；`username`、`password`（加密）、`access-concentrator`、`service`（maxlen 255，字符集 `[a-zA-Z0-9._~!@#$%^*(){},:?/+\-]`）；`create-default-route` 默认 yes；`default-route-metric` 默认 10；`static-address.ip`；`passive.enable` 默认 no；`auto-connect` 默认 yes；`auto-connect-timeout` 默认 0（0–65535）；`idle-disconnect` 默认 0；`clear-on-disconnect` 默认 no。
  - 真实 `saveMap4iPv4choice` 在保存时清理其他分支；切换类型会保留原分支的子结构（`delete o[child.attrName]`），而不是简单合并。
  - PPPoE 仅供 Ethernet 等特定接口；Aggregate Ethernet 的 IPv6 `pppoe` 分支会根据 AE 上限（ae1-ae16 等）被剔除（`EthernetInterfaceFormViewer.js:1528-1545`）。
- **IPv6**（`layer3.ipv6`）：
  - `enabled` 默认 no，`interface-id` 默认 `EUI-64`。
  - `address`：IPv6 address/prefix 或地址对象名，entry 另有 `enable-on-interface`（默认 yes）、`prefix`、`sdwan-gateway` 等。
  - `neighbor-discovery`：路由器通告（`router-advertisement`）包含 enable（默认 no）、max/min interval（600/200，范围 4–1800 / 3–1350）、managed/other flag、link-mtu、reachable-time、retransmission-timer、hop-limit 默认 64、lifetime 默认 1800（0–9000）、router-preference 默认 Medium、prefix、dns-support（enable/server/suffix）；还有 enable-ndp-monitor（no）、enable-dad（no）、dad-attempts（1，0–10）、ns-interval（1）、reachable-time（30）、disable-nud（no）、静态 neighbor 表。
  - `dhcp-client`：enable 默认 no；`accept-ra-route` 默认 yes；`default-route-metric` 默认 10；`preference` 默认 high；`v6-options`（enable 默认 yes，但选择 no 时保存空节点；rapid-commit no；duid-type 默认 duid-type-llt）；`prefix-delegation`（enable 默认 yes）；ND 选项。
  - `inherited`：enable 默认 no；`assign-addr`、ND、RA、DNS、静态 neighbor。
  - `pppoe`：enable 默认 no；`apply-ipv4-parameters` 默认 no（勾选时隐藏大部分 IPv6 PPPoE 参数）；authentication 默认 PAP；username/password/access-concentrator/service；accept-ra-route 默认 yes；default-route-metric 默认 10；preference 默认 high；autoconfig.enable 默认 yes；dhcpv6.enable 默认 no；v6-options/prefix-delegation；ND。
  - **互斥**：`saveMap4iPv6choice` 在 selected branch 变化时删除其他分支；选择 inherited 时还会删 address/neighbor-discovery/dhcp-client 并强制 `inherited.enable=yes`；选择 dhcp-client 时删 address/neighbor-discovery/inherited 并强制 enable=yes。
- **其他 Layer3 字段**：
  - `mtu`（576–9216，实际平台上限）。
  - `interface-management-profile`（maxlen 31；真实表单的可选项从 `Network > Network Profiles > Interface Mgmt` 读取；保存前若选择的管理配置文件暴露了 admin mgmt services，会有确认提示——`confirmSelectedMgmtProfileWithAdminMgmtServices`）。
  - `netflow-profile`（maxlen 63，subtype object-name；真实表单按 layer2/layer3/tap/vwire 模式写入不同 XPath；指向 Device > Server Profiles > Netflow / Panorama 同名对象）。
  - `lldp.enable`、`lldp.profile`（layer3/layer2/virtual-wire；真实表单按平台/模式隐藏；有 HA passive-pre-negotiation 选项）。
  - `lacp`（Aggregate 的 layer3/layer2/virtual-wire 分支；vwire 还有 HA passive-pre-negotiation；真实 `enableLACP` 的默认/清理行为见上）。
  - `arp.entry[@name]`（IP 地址）与 `hw-address`（MAC）。
  - `ndp-proxy.enabled`（默认 no）与 `ndp-proxy.address.entry`。
  - `adjust-tcp-mss.enable`（默认 no）+ `ipv4-mss-adjustment`、`ipv6-mss-adjustment`；`saveMap` 在 IPv4 类型为 pppoe 时清空。
  - `untagged-sub-interface`（默认 no；真实字段在部分平台隐藏）；`decrypt-forward`（默认 no，在 IPv4 非 static 时禁用）；`cluster` 下的 `cluster-interconnect`/`traffic-interconnect`（互斥并有联动）；`proxy-protocol.enable`（本地 schema 有，当前界面脚本未发现直接引用）。
  - DDNS：`ddns-config.ddns-enabled`、`ddns-update-interval`、`ddns-hostname`、`ddns-ip`/`ddns-ipv6`、`ddns-cert-profile`、`ddns-vendor`、`ddns-vendor-config`；真实表单通过 `getDDNSConfig` 和厂商选择动态显示。
  - SD-WAN：`sdwan-link-settings.enable`（默认 no）、`ipv6-enable`（默认 no）、`sdwan-interface-profile`（maxlen 31，指向 vsys 下 SD-WAN Interface Profile）、`upstream-nat`（enable 默认 no；choice：static-ip（ip-address 或 fqdn）、ddns）；真实表单在未授权 SD-WAN 时禁用；`saveMap` 会把相关 IPv4/IPv6、profile、DDNS 字段标记为变更。
  - `units`：子接口在此分支下，真实 UI 用“Add Subinterface”创建；Layer3 Logical Configuration 可再配置 IP/MTU 等。

#### Layer2 / Virtual Wire / Tap / HA / Decrypt Mirror / Aggregate Group / Log Card

- Layer2：`layer2.units`、`layer2.netflow-profile`、`layer2.lldp`。Aggregate-Ethernet 还有 `layer2.lacp`。
- Virtual-Wire：`virtual-wire.units`、`virtual-wire.netflow-profile`、`virtual-wire.lldp`、`virtual-wire.lacp`（含 high-availability passive-pre-negotiation，按平台/HA 预协商能力显示）。
- Tap：只暴露 `tap.netflow-profile`。
- HA / decrypt-mirror：没有额外业务字段；不允许分配 Zone/VR/VLAN/VWire（`sanitizeAssignInfo` 清空）。
- Aggregate Group（`aggregate-group` 模式）：只有聚合组名；真实 Aggregate Group 单独表单支持 Bonjour、SD-WAN、LACP（HA/layer2/layer3）、LLDP 等。
- Log Card：从真实 `EthernetInterfaceFormViewer.js` 可见 `log-card.ip-address/netmask/default-gateway`、`log-card.ipv6-address/ipv6-default-gateway`、`log-card` forwarding tab；本地 schema 未包含这些节点。Breakout 前端有 radio 字段与 `$.breakout` 判断，但本地 schema 也无节点。

#### VLAN / Loopback / Tunnel / SD-WAN 容器与 units

- `/network/interface/vlan` 容器：`mtu`、`adjust-tcp-mss`、`ip`、`ipv6`（完整）、`arp`、`ndp-proxy`、`interface-management-profile`、`dhcp-client`、`ddns-config`、`units`、`netflow-profile`、`comment`。
- `/network/interface/loopback` 容器：`df-ignore`（默认 no）、`mtu`、`adjust-tcp-mss`、`ip`、`ipv6`（静态 enabled/interface-id/address）、`interface-management-profile`、`unnumbered`（本地 schema `disabled="yes"`，当前真实 UI 未展示）、`units`、`netflow-profile`、`comment`。
- `/network/interface/tunnel` 容器：`mtu`、`ip`、`ipv6`（静态）、`interface-management-profile`、`unnumbered`（schema disabled）、`units`、`netflow-profile`、`comment`。
- `/network/interface/sdwan` 容器：只有 `units`。**SD-WAN unit 的 schema 字段是**：`@name`（`sdwan.N` 或 N，1–9999）、`comment`、`cluster-name`、`link-tag`、`interface`（interface group member 数组）、`protocol`（enum ipv4/ipv6/none，默认 none）。**没有 IPv4/IPv6/MTU 字段**。这是当前 Interfaces 页最危险的不匹配之一（见 4.7）。
- 真实表单把容器配置和逻辑配置分开展示（如 `VlanInterfaceFormViewer`/`VlanLogicalInterfaceFormViewer`、`LoopbackInterfaceFormViewer`/`LoopbackLogicalInterfaceFormViewer`、`TunnelInterfaceFormViewer`/`TunnelLogicalInterfaceFormViewer`、`SDWANInterfaceFormViewer`/`SDWANLogicalInterfaceFormViewer`）。容器自身可带“Assign Interface To”/网络配置；units 有各自的 Layer3 Logical Configuration。

### 4.5 EXTRA 跨 XPath 赋值（重点）

真实 WebUI 在 PHP 端读取/写入目标对象，前端通过 `EXTRA.assign-*` 展示为“Assign Interface To”字段。核心实现：

- `php/network/Interfaces.php`：
  - `getAssignVR`/`setAssignVR`（1468-1660 行附近）：
    - 普通：`/config/devices/entry[@name='...']/network/virtual-router/entry[@name='<vr>']/interface/member`。
    - 高级路由（`Util::isAdvanceRoutingEnabled`）时改写为 `/network/logical-router/entry[@name='<lr>']/vrf/entry[@name='default']/interface/member`。
  - `getAssignLR`/`setAssignLR`（1502-1650 行附近）：`/network/logical-router/entry[@name='<lr>']/vrf/entry[@name='default']/interface/member`（仅 CMS）。
  - `getAssignVlan`/`setAssignVlan`（1663-1713 行附近）：
    - 物理/子接口：`/network/vlan/entry[@name='<vlan>']/interface/member`。
    - VLAN 接口作为虚拟接口：`/network/vlan/entry[@name='<vlan>']/virtual-interface/interface`（写 `interface` 单值 sequence）。
  - `getAssignVWire`/`setAssignVWire`（1756-1796 行附近）：`/network/virtual-wire/entry[@name='<vwire>']/interface1` 或 `/interface2`；每个 vwire 最多两个接口；`getAvailableVWireInterfaceOrder` 决定空槽，已满则返回 false；读取时按 `$inf` 匹配。
  - `getAssignVsys`/`setAssignVsys`（1798-1852 行附近）：`/vsys/entry[@name='<vsys>']/import/network/interface/member` 或 `/network/shared-gateway/entry[@name='<vsys>']/import/network/interface/member`。
  - `getAssignZone`/`setAssignZone`（1854-1927 行附近）：
    - `/vsys/entry[@name='<vsys>']/zone/entry[@name='<zone>']/network/<choice>/member`，`choice` 为当前接口模式的 zone 类型（layer3/layer2/virtual-wire/tap 等）。
    - 读取时先查 vsys，再查 `network/shared-gateway/.../zone/...`。
  - 上述写入通过 `TemplateAbstraction::addReference/setReference/deleteReference`，在模板/模板栈/override 场景有特殊处理。
- 哪个 `assign-*` 在哪个模式有效（`SingleInterface::sanitizeAssignInfo()`，`php/network/SingleInterface.php:626-690`）：
  - ha / decrypt-mirror / log-card / aggregate-group / breakout：清空所有 assign（VWire/VLAN/VR/LR/VSYS/Zone）。
  - tap：清空 VWire/VLAN/VR/LR；保留 VSYS 与 Zone。
  - virtual-wire：清空 VLAN/VR/LR；保留 VWire、VSYS、Zone。
  - layer2：清空 VWire/VR/LR；保留 VLAN、VSYS、Zone。
  - layer3：清空 VWire/VLAN；保留 VR/LR、VSYS、Zone。
- 变更时清理（`clearOldAssignInfo()`）：新值与旧值不同时分别调用 `removeAssign*`；Zone 旧值在新 zone 或 vsys 变化时清理；删除物理口时还会执行 `clearOldReferences()` 清理其 units（l2/l3/vwire 模式变化/删除），`clearUnitsReferences()` 清理基接口的子接口引用。
- 当前 Interfaces 页**没有实现以上任何一项**：没有 VSYS assign、没有 Zone/VR/LR/VLAN/VWire 赋值、没有保存后清理旧引用、没有删除时清理引用。

### 4.6 校验、保存与特殊行为

- 真实 `saveMap`/关联：
  - IPv4/IPv6 类型切换清理其他分支。
  - DHCP/PPPoE 与静态 IP 互斥。
  - IPv6 RA DNS support 仅在 enable 且 managed-flag/other-flag 为 false 时保存；`saveMapForRouterAdvertisementEnabled` 在关闭 RA 时清空其子项；`saveMapForDnsSupport` 类似。
  - `sameSystemMacAddress`/`enableSameSystemMacAddress`/`lacpPreNegotiation` 由平台/HA 能力控制；LACP 的 saveMap 在关闭 enable 时删除 HA passive-pre-negotiation。
  - DHCP IPv4 `send-hostname`、PPPoE 可用性、Tunnel/Monitor 等有控件级显隐。
- MTU max 由设备 `max-mtu` 决定；所有接口模式都可能受平台差异影响。
- 删除物理/逻辑接口：真实 `deleteInterface()`（`SingleInterface.php`）会 `collectDeleteDataInfo` + `sanitizeAssignInfo` + `clearOldAssignInfo` + `deleteObject` + 清理模板回退；逻辑接口删除会清除其自身 EXTRA 引用；物理接口删除还会清理子接口（`clearOldReferences`）。
- 模式切换时旧引用清理是强制流程，不依赖用户先手工改 Zone/VR/VLAN/VWire。
- `InterfaceFormViewer` 的 `confirmSelectedMgmtProfileWithAdminMgmtServices` 会在选用暴露管理服务的 Interface Mgmt Profile 时提示风险。
- 真实 DHCP 客户端运行时弹窗、PPPoE 运行时弹窗、PoE/Transceiver 信息等是 View/操作，不属于候选配置保存，但接口页会提供相应链接/状态。

### 4.7 当前原生与经典实现的具体差距

**原生 `InterfacesPage.tsx`：**

- 仅 `InterfacesPage` + `KIND_DEFS` 支持六类：`ethernet`、`aggregate-ethernet`、`vlan`、`loopback`、`tunnel`、`sdwan`。
- 只显示：`name`、模式、IPv4 静态地址（`layer3.ip.entry`，无 `sdwan-gateway`）、`mtu`、`comment`。`readMtu` 只读 `layer3.mtu` 或单位节点 `mtu`。
- 不编辑：
  - Ethernet 基接口的 `link-speed/link-duplex/link-state`、`lacp`、`poe`、`log-card`/`breakout`；Aggregate 的 `lacp`；Cluster 相关全部。
  - IPv4 DHCP/PPPoE、全部 IPv6、子接口 `units`（Ethernet/AE 的 Layer2/Layer3/VWire 子接口全部缺失）。
  - `interface-management-profile`、`netflow-profile`、`lldp`、`arp`、`ndp-proxy`、`adjust-tcp-mss`、`untagged-sub-interface`、`decrypt-forward`、`cluster-*`、`ddns-config`、`sdwan-link-settings`、`proxy-protocol`。
  - 容器级（VLAN/Loopback/Tunnel）字段：只编辑 `.units`，不编辑容器自身的 `comment`/`ip`/`ipv6`/`netflow-profile`/`interface-management-profile`/`mtu` 等；也不显示容器行。
  - 任何 `EXTRA.assign-*` 及 VSYS import；所有赋值必须在其他页面完成，而且删除接口时不会清理。
- 模式处理：
  - 新建时可选择 `layer3/layer2/virtual-wire/tap/ha/decrypt-mirror`；不会创建 `aggregate-group`/`log-card`/`breakout` 模式；不会做 VM cloud/Cluster 的可用性裁剪。
  - 编辑时没有模式切换控件；`applyEditor` 只会在 `isLayer3Like` 时 `ensureChild(updated,'layer3')`，因此无法改模式。
  - `applyEditor` 对 Layer3 每次 `removeChildren(parent,'ip')` 再重建，只重建 entry 的 `@name`（entry 内其他子字段如 `sdwan-gateway` 因 clone 会保留，但页面不显示、无法编辑）。它会重写 `mtu`，但完全不处理 DHCP/PPPoE/IPv6 分支。
  - 对非 Layer3 模式只改 `comment`；不清理旧模式节点、不清理旧引用。
- **SD-WAN 单位错误**：`isLayer3Like` 对所有 `def.supportsMode === false` 的接口返回 true（`InterfacesPage.tsx:282-284`），因此 VLAN/Loopback/Tunnel/**SD-WAN** 的 units 都会被当 Layer3，允许写 `ip.entry`、`mtu`。SD-WAN units 的 schema 只有 `comment/cluster-name/link-tag/interface/protocol`，没有 `ip`/`mtu`；在 SD-WAN 上编辑/新建会写出 schema 外/非法的 `ip`/`mtu`。
- 名称/数量硬编码：
  - `ethernet` 1–64（真实按 chassis 槽位）；
  - `aggregate-ethernet` 1–64（真实按 maxEntryLimit，schema help 为 ae1-ae8 或 ae1-ae16）；
  - `vlan` 1–4094、`loopback`/`tunnel`/`sdwan` 1–64（真实 logicalnamefield 1–9999；VLAN 业务范围需按平台）。
  - 生成 `sdwan.2` 等带前缀；真实 SDWAN unit 正则允许 `sdwan.N` 或 `N`。
- `comment` 最大长度 UI 为 1024，schema 为 1023。
- MTU 校验固定 576–9216，未读取设备 `max-mtu`（1500/平台 Jumbo）。
- 删除：只发 `delete`，**不清理 Zone/VR/VLAN/VWire/VSYS/子接口引用**；删除确认文案也提示引用会失效，但程序没有修复。
- 新建接口不写 `/vsys/entry/import/network/interface/member`，新接口很可能不能直接在当前 vsys 的 Zone/VR/策略中使用；需实测确认（这是高风险功能缺口）。
- `KIND_DEFS` 不含 PoE/Cellular/Fail Open/Cluster Ethernet；Ethernet 与 Aggregate 共用一个“聚合以太网”页签，与真实 Ethernet 工具栏“Add Aggregate Group”+独立 Aggregate Group 表单不一致；也没有真实 `AggregateGroupFormViewer` 的 LACP、Bonjour、SD-WAN、HA 等字段。

**经典 `ClassicInterfacesPage.tsx`：**

- 共用 `InterfacesPage` 的 `KIND_DEFS`/`applyEditor`，但用自己的表单，允许编辑模式切换以及 `comment`/`mtu`/IPv4。
- 模式切换是“假切换”：`applyEditor` 对非 Layer3 模式不会创建 `layer2`/`virtual-wire`/`tap`/`ha` 等节点，也不会移除旧 mode；对 Layer3 只用 `ensureChild('layer3')`。因此从 Layer3 切换到 Layer2 可能仍保存 Layer3；从非 Layer3 切 Layer3 可能产生多个 mode 节点。这是数据损坏风险。
- 表格有 `SECURITY ZONE` 列，但渲染恒为 `—`（未读取 Zone），也没有 VSYS/VR/VLAN/VWire 赋值逻辑。
- 其余缺失与原生相同：无 IPv6/DHCP/PPPoE、无子接口、无 Netflow/LLDP/LACP/PoE/Cellular/Cluster、无 delete 清理、无平台限制。
- 经典新增的“模式可选”反而比原生更容易触发旧分支/重复 mode 问题。

### 4.8 Interfaces 改造建议（按优先级）

- **P0：先修数据正确性与基本可用性**
  1. 把 Interfaces 页从“单一扁平列表”升级为“接口种类容器 + 逻辑接口”的模型：Ethernet/AE 显示 base entry 与 `layer3/layer2/virtual-wire.units` 子接口；VLAN/Loopback/Tunnel/SD-WAN 显示容器行与 `.units` 行；容器与 units 分别路由到正确 XPath。
  2. 增加 IPv4 三选一（静态/DHCP/PPPoE）与完整 IPv6 四选一（静态/DHCPv6/PPPoE/inherited），实现互斥分支的清理（保存前 remove 其他分支；重写时保留未编辑子字段）。
  3. 明确禁止把 `ip`/`mtu` 写到 SD-WAN units；SD-WAN unit 只呈现 `protocol/interface/link-tag/cluster-name/comment`。
  4. 增加 VSYS import（`assign-vsys`）与删除/切换清理；所有接口删除都调用与真实 WebUI 等价的清理：Zone/VR/VLAN/VWire/VSYS 引用、子接口、旧 mode。
  5. 编辑模式支持切换并按真实 `sanitizeAssignInfo`/`clearOldAssignInfo` 语义清理；新增时补齐 `aggregate-group`、`log-card`、`breakout` 或明确标注平台/版本不支持。
  6. 取消固定 576–9216 的硬校验，读取设备 `max-mtu` 与平台/槽位/AE 上限。
- **P1：补齐主要配置与可用性**
  7. 增加 Interface Mgmt Profile、Netflow、LLDP、LACP、Link Settings、ARP、NDP Proxy、Adjust TCP MSS、untagged-sub、cluster-interconnect/traffic-interconnect、decrypt-forward、DDNS、SD-WAN link settings + Upstream NAT。
  8. 增加 Ethernet 工具栏等价能力：Add Ethernet / Add Subinterface / Add Aggregate Group；实现 Aggregate Group 的 LACP/HA/Bonjour/SD-WAN 字段；Cluster Ethernet、PoE、Cellular、Fail Open 作为平台条件页签或明确 hide。
  9. 增加 Zone/VR/LR/VLAN/VWire 的就地赋值与清理（先复用跨 XPath 辅助方法，避免每个页面重复实现）；显示当前赋值状态和“未分配”状态。
- **P2：体验与一致性**
  10. 修正 comment 1023、逻辑接口 1–9999、MTU 平台上限、AE 平台上限；显示 `location`/VSYS 关联；兼容 `sdwan.N` 命名。
  11. 重构共用接口数据层，建议抽出 `interfaceModel`/`interfaceAssignments` 服务，原生与经典共享同一套 XPath/清理逻辑；避免 `ClassicInterfacesPage` 的“假模式切换”。

---

## 5. Zones（`network/zones`）

- 路由/映射：`Network > Zones`；当前 assets 中 `handling=config`、`route=null`，页面路由为 `webui:network/zones`，由 `WebUiConfigPage.tsx` 的 `network/zones` 专用分支提供；旧 `docs/webui-pages/network.json` 记为 `handling=existing`/`route=zones`，notes 也说明它会复用/扩展原生 zones 数据。schema `devices.entry.vsys.entry.zone`。
- 真实证据：
  - `php/network/Zones.php`：`permission network/zones`、xpath `/zone`、`fetchAllVsys` + `fetchAllSg`、`shared: true`、`fetchAllSg: true`。
  - `js/pan/network/ZonesViewer.js`：`configStates.isSupportingSharedGateway = true`，location 字段过滤 shared-gateway（仅 layer3/external）。
  - 字段构建：`$.network.choice`（类型）、`$.network.<type>.member`、`enable-user-identification`、`enable-device-identification`、zone-protection、packet buffer、net-inspection、PreNat、log-setting、user/device ACL。
- 字段/选项：
  - `name`：对象名（schema maxlen 31，`[0-9a-zA-Z._-]`）；类型由 `network.choice` 决定。
  - 类型分支：`layer3`、`layer2`、`virtual-wire`、`tap`、`tunnel`（schema）；真实 JS 还能构造 `$.network.external.member`（external 类型），但本地 schema 无 external 分支。`modifyChildrenNames` 在 VM cloud 移除 tap/virtual-wire/layer2。
  - 成员：per-type `member` 数组；真实成员候选项由接口/模板/VSYS 数据生成，且在 shared-gateway 情况下 location 过滤。
  - 标识：`enable-user-identification`（默认 no）、`enable-device-identification`（默认 no）；共享网关（`sg*`）时隐藏，保存时丢弃。
  - Zone Protection：`network.zone-protection-profile`、`enable-packet-buffer-protection`（默认 yes）、`net-inspection`（默认 no）。
  - Pre-NAT Identification：`prenat-identification.enable-prenat-{user-identification,device-identification,source-policy-lookup,source-ip-downstream}`，默认均 no。
  - `network.log-setting`（默认 `defaultLogForwardingProfileName` for new record，真实 JS `selectOnLoadForNewRecord?` 或 zconfig autoLoad）；`network.enable-preserve-prenat-user-info`（默认 no，schema 有但 JS 未直接使用）。
  - `user-acl.include-list.member`/`exclude-list.member`、`device-acl...`：真实 UI 以地址/地址组/子网为候选；`enable-user/device` 在 shared-gateway 情况下隐藏；通用 schema 的 ACL 数组可读。
  - 关联删除：接口的 zone membership 写在 `network/<type>/member`，当前 Zone 页写同一 XPath；真实切换类型/删除接口时由接口保存/删除负责清理；Zone 页自身未做跨对象批量引用管理。
- 当前原生 `ZonesPage`：
  - 仅 `layer3/layer2/virtual-wire/tap` 四种类型，vsys 路径；无 `tunnel`、无 `external`、无 shared-gateway。
  - 表单字段仅：name、type、members、enable-user/device-ID；保存时 `applyZoneEditor` 会删除 `network.tunnel` 节点（`removeChildren(network,'tunnel')`），**若现有 zone 是 tunnel 类型会在编辑后被抹掉/降级**；`readZoneType` 对 tunnel/external 会回退为 `layer3`（`ZonesPage.tsx:199-219`、`readZoneType` 只认四种），保存时会丢类型。
  - 缺失：zone-protection-profile、packet buffer、net-inspection、pre-nat 4 项、log-setting、user/device ACL；无 shared-gateway 与 location 选择；VSYS 仅当前会话 `session.vsys`。
- 当前经典 `ClassicZonesPage`：
  - 专用页，字段包括上述全部 zone protection/prenat/log-setting/user/device ACL，比原生完整；但类型仍只有四种，vsys-only，无 shared-gateway/external/tunnel。
  - 类型切换时按接口 mode 过滤成员；没有 schema 层 `network.external`。
- 建议：优先修正“未知/外部/tunnel 类型被默认成 layer3 并删节点”的破坏性行为；扩展类型与 shared-gateway；在类型切换时执行与真实 WebUI 一致的成员/引用清理；再补 zone protection/prenat/log/ACL。原生若只做安全域成员，建议把其余字段用独立分组或跳到对应 Profile 页，但至少要读/写保留已有值。

---

## 6. VLANs（`network/vlans`）

- 真实证据：`php/network/VLAN.php`、`js/pan/network/VLANViewer.js`（1-44 行内嵌 schema、49-136 行字段）、`php/network/NetworkDirectAbstraction.php` 的 `associateVsys/deReferenceVsys`。
- schema/XPath：`devices.entry.network.vlan`。
- 字段/选项（真实内嵌 schema 与本地 schema 的差异已标注）：
  - `name`：对象名，maxlen 31，`[0-9a-zA-Z._-]`，唯一。
  - `interface.member`：仅允许 Layer2 Ethernet / Aggregate-Ethernet 的物理口或逻辑口（真实 schema 的 `memberof` 指向 `...#network/interface/ethernet/entry[layer2]/@name`、`.../layer2/units/entry/@name`，aggregate 同理）；且 `uniquein` 覆盖 `virtual-wire/entry/interface1|interface2|vlan/entry/interface/member`，即一个接口不能在多个 VLAN/VWire 中重复。
  - `mac.entry`：`@name` MAC 地址（格式 `xx:xx:xx:xx:xx:xx`），唯一；`interface` 必须属于该 VLAN 的 `interface.member`。
  - `virtual-interface.interface`：必须是 `vlan` 逻辑接口（`/network/interface/vlan/units/entry/@name` 或特殊 `'vlan'`），且唯一；真实 JS 还暴露 `virtual-interface.l3-forwarding`（bool，允许此 VLAN 虚拟接口三层转发）——**本地 schema 与当前页面都无此节点**。
  - 真实 schema 还提示 `max-vlan` 平台限制（`count(../entry) <= ../../../platform/limits/max-vlan`）；本地 schema 未把此限制带入通用页校验。
- 跨对象/生命周期：
  - `VLAN.php::getExtraInfo()` 用 `associateVsys()` 读取 VSYS 的 `import/network/vlan/member`；`preDelete()` 使用 `deReferenceVsys("vlan")`，删除前清理 VSYS import。
  - `VLANViewer.js` 支持 `location`/Virtual System 展示语义；当前原生/经典均未实现 VSYS 关联展示与清理，删除只删 VLAN 本体。
  - VLAN 虚拟接口绑定由接口页的 `EXTRA.assign-vlan`（`virtual=true`）写入，VLAN 页直接编辑 `virtual-interface` 等价于写同一节点；但要保证与接口侧的一致性和删除清理。
- 当前原生 `VlansPage`：
  - 专用页，支持 name、Layer2 成员多选、VLAN 虚拟接口下拉、静态 MAC（格式/重复/成员引用校验）。
  - 缺失：`virtual-interface.l3-forwarding`（真实 schema/JS 有）、VSYS import 读取/删除、与 Virtual Wire 的成员冲突校验、`max-vlan` 平台数量限制；候选接口仅按“Layer2 mode”筛选，未显示归属/模板。
- 当前经典：通用编辑器，按 schema 自动覆盖 name/interface/mac/virtual-interface（但没有 `l3-forwarding`、无动态成员约束/VSYS 清理）；比原生少业务校验与友好界面。
- 建议：补 `l3-forwarding` 与 schema（或明确记录 schema 滞后）；在保存/删除时做 vwire/vlan 唯一性与 VSYS import 清理；原生页增加 VSYS 关联显示；将虚拟接口候选限定为 VLAN units。

---

## 7. Virtual Wires（`network/virtual-wires`）

- 证据：`php/network/VirtualWires.php`、`js/pan/network/VirtualWireViewer.js`、`php/network/Interfaces.php` 的 `completeVirtualWire`/`getAssignVWire`/`setAssignVWire`。
- XPath：`devices.entry.network.virtual-wire`。
- 字段/默认值：
  - `name`：对象名，maxlen 31，唯一。
  - `interface1`、`interface2`：每个一个接口名；真实接口候选来自 `getAssignVWire` 逻辑：每个 vwire 最多两个接口；`completeVirtualWire` 只返回“当前接口已属于该 vwire 或该 vwire 仍有空位”的对象；接口已属于其他 vwire 时不会出现在候选中。
  - `tag-allowed`：类型 `rangelistspec`，0–4094，允许单值/范围/逗号列表；`0` 在列表中显示为 default。
  - `multicast-firewalling.enable`：默认 no。
  - `link-state-pass-through.enable`：默认 yes。
  - `location`/Virtual System 字段：`VirtualWireViewer.js` 的 `$` children 包含 `location`，`storeInputs.vsysLinkType`；支持 CMS private，非 shared；`configStates.isSupportingShared=false`。
  - 生命周期：`VirtualWires.php::preDelete()` 执行 `deReferenceVsys("virtual-wire")`；`getExtraInfo()` 用 `associateVsys()`。
- 接口侧联动：接口选择 `virtual-wire` mode 后，由接口页的 `assign-vwire` 指定 vwire；反之 VWire 页直接写 `interface1/2`。真实删除/切换接口时会清理 vwire 占位（`removeAssignVWire` 用 `getAssignVWireInterfaceOrder` 判断 interface1/interface2）。
- 当前原生 `VirtualWiresPage`：
  - 支持 name、interface1/2（候选接口为 mode=virtual-wire 的 Ethernet/AE base entry，不显示聚合/子接口候选）、tag 允许范围、multicast、link-state；校验接口必选、不能相同、成员存在、tag 范围 0–4094。
  - 缺失：`location`/VSYS 关联、删除时 VSYS import 清理、与 VLAN 的接口唯一性约束（VWire 直接编辑时未检查接口是否也在 VLAN/Wire）、模板/CMS 状态。它只检查接口 mode=virtual-wire；真实 WebUI 允许的接口还包括已分配的具体逻辑/聚合接口口径需在实测确认，但当前检查面偏窄。
- 当前经典：通用编辑器；可编辑所有 schema 字段但无业务联动/VSYS 清理。
- 建议：在 VWire 保存/删除时写 VSYS import 并做跨对象唯一性；补 `location`；与接口页共用 assignment 服务，避免从 VWire 页面直接设置接口造成接口侧不一致。

---

## 8. Virtual Routers（`network/virtual-routers`）

- 证据：
  - `php/network/VirtualRouter.php`（`getConfigProperties`、`getExtraInfo`、`checkIP6Enable`、`set`、`preDelete`）。
  - `js/pan/network/VirtualRouterViewer.js`、`js/pan/network/virtualRouter/VirtualRouterUtil.js`（TheTabs）、`VirtualRouterGeneral.js`、`VirtualRouterStaticRoutes.js`、`VirtualRouterOSPF.js`、`VirtualRouterOSPFv3.js`、`VirtualRouterBGP.js`、`VirtualRouterRIP.js`、`VirtualRouterMulticast.js`、`VirtualRouterRedistributionProfiles.js`、`VirtualRouterRenderer.js`。
- XPath：`devices.entry.network.virtual-router`。
- 真实表单页签（`VirtualRouterUtil.getFields`）：**Router Settings**（General + ECMP）、**Static Routes**（IPv4/IPv6）、**Protocol**（Redistribution Profiles）、**RIP**、**OSPF**、**OSPFv3**、**BGP**、**Multicast**。
- 字段/选项/默认值：
  - `name`（对象名 31、`[0-9a-zA-Z._-]`）、`interface.member`。
  - **General**：`admin-dists` 全部 10 项默认：static 10、static-ipv6 10、ospf-int 30、ospf-ext 110、ospfv3-int 30、ospfv3-ext 110、ibgp 200、ebgp 20、rip 120（范围 10–240）。
  - **ECMP**：`enable` 默认 false（schema 显示 bool 默认 false）；`algorithm.choice` 默认 `ip-modulo`（真实 UI 另有 weighted-round-robin；选择 weighted-round-robin 时显示 `algorithm.weighted-round-robin.interface.entry`）；`max-path` 默认 2（2–4）；`symmetric-return` 默认 false；`strict-source-path` 默认 false；修改 ECMP enable/max-path 对已有 VR 有确认弹窗，提示需要重启 VR（`VirtualRouterViewer.js` `showConfirmationOnOK`）。
  - **Static Routes**：`routing-table.ip.static-route.entry` / `routing-table.ipv6.static-route.entry`：
    - `@name`；`destination`（IPv4/IPv6 prefix）；`interface`；`nexthop` union：`receive`（本地交付）、`discard`、`ip-address`/`ipv6-address`、`fqdn`、`next-vr`、`tunnel`（schema disabled? 需以平台为准）；`admin-dist` 默认未写时 schema 未给默认（范围 10–240）；`metric` 默认 10（1–65535）；`route-table` choice 默认 unicast，另有 multicast/both/no-install；`bfd.profile` 可选（默认 `None`）；`path-monitor`（enable 默认 no；failure-condition any/all；hold-time 默认 2 分钟、0–1440；monitor-destinations entry：name/source/destination/…；IPv6 还有 `option.passive`）。
    - 真实 UI 允许 next-hop fqdn/next-vr/tunnel 等；接口下拉会根据 IPv6 enable/SD-WAN/variable 过滤（`getIntfFieldWithLocalCompletionFromGeneralInterfaces`/`getIPv6IntfLocalCompletion`）。
  - **Protocol/Redistribution**：`redist-profile` 和 `redist-profile-ipv6` 数组；每项 `action` union、`filter`（destination/nexthop 等 members）等；真实 UI 有重分发规则表格。
  - **RIP**：`enable` 默认 yes；`reject-default-route` 默认 yes；`allow-redist-default-route` 默认 no；`timers`（`rip` 全局计时器）、`auth-profile`、`global-bfd`、`interface`（per-interface 模式/默认路由/认证/BFD 等）、`export-rules`。
  - **OSPF**：`router-id`、`enable` 默认 yes、`reject-default-route` 默认 yes、`allow-redist-default-route` 默认 no、`rfc1583` 默认 no；`flood-prevention`、`timers`、`auth-profile`、`global-bfd`、`area`（普通/stub/nssa，含 range、virtual-link、interface 认证/计时/链路类型/优先级/BFD/MTU 等）、`export-rules`、`graceful-restart`。`showConfirmationOnOK` 会校验 OSPF 认证 profile 改名：若 area/interface 引用了不存在的 profile，会阻止保存并弹出提示。
  - **OSPFv3**：类似 OSPF，另有 `disable-transit-traffic`；area/接口/auth/export/graceful-restart。
  - **BGP**：`enable` 默认 yes、`router-id`、`local-as`、`reject-default-route` 默认 yes、`allow-redist-default-route` 默认 no、`install-route` 默认 no、`ecmp-multi-as` 默认 no、`enforce-first-as` 默认 yes；`routing-options`、`auth-profile`、`dampening-profile`、`global-bfd`、`peer-group`（每 peer-group 的 type/connection-options/peer 等）、`policy`（import/export/conditional advertisement/aggregation）、`redist-rules`；BGP 子页签还包括 Network、Aggregate Routes、Redistribution、Peer Group 等（具体字段由 `VirtualRouterBGP*.js` 定义）。
  - **Multicast**：`enable` 默认 no；`mode` 默认 PIM-SM（另 IGMP-Proxy）；`route-ageout-time` 默认 210（210–7200）；`interface-group`、`ssm-address-space`、`spt-threshold`、`rp`（local/external RP）。
  - 其他：`getExtraInfo` 会读取 vsys import（`useVsysName`）、路由摘要（runtime `show routing summary`）、untagged subinterface、IPv6 enabled 接口、SD-WAN 各 protocol 接口、template variables，用于 UI 候选过滤。
  - `preDelete()`：`deReferenceVsys('virtual-router')` 清理 VSYS import。
  - `set()`：`checkIP6Enable()`——若 IPv6 static route 的 interface 对应接口 `ipv6.enabled='no'`，保存被拒绝并返回错误文案（真实 WebUI 的后端校验）。当前原生/经典均无此校验。
- 当前原生 `VirtualRoutersPage`：
  - 专用页；支持 name、interface members、IPv4/IPv6 静态路由表（route family 切换、destination、interface、nextHop ip/discard/receive、metric、admin-dist、routeTable unicast/multicast/both/no-install）；批量导入/复制、接口可用、IPv4/IPv6 校验、IPv6 静态路由接口 IPv6 启用校验、metric 1–65535、admin-dist 10–240。保存保留未覆盖的 protocol/multicast 等节点。
  - 本轮新增 ECMP：
    - enable、max-path（2–4）、symmetric-return、strict-source-path；算法 ip-modulo / ip-hash / weighted-round-robin / balanced-round-robin。
    - ip-hash：src-only、use-port、hash-seed（0–4294967295）。
    - weighted-round-robin：接口权重表（成员接口、weight 1–255）；校验接口必须为 VR 成员、不可重复、权重范围。
    - 保存时仅在已有 ecmp 或配置非默认/启用时写入 ecmp，未配置时不主动写入默认节点；管理距离同理按已有或非默认写入。
    - 修改既有 VR 的 ECMP enable 或启用状态下 max-path 时弹出重启确认（真实 UI 语义）；取消则不保存。
  - 本轮新增管理距离：static、static-ipv6、ospf-int、ospf-ext、ospfv3-int、ospfv3-ext、ibgp、ebgp、rip，默认 10/10/30/110/30/110/200/20/120，范围 10–240，全部校验并保存。
  - E2E（.94）：创建带成员接口的 VR，启用 ECMP、max-path 3、对称返回、严格源路径、weighted-round-robin 与接口权重 150、静态/eBGP 管理距离；验证 XML；回读后修改 max-path 触发重启确认并保存为 4；再切 ip-hash 校验 src-only/use-port/hash-seed；临时 VR 与接口清理。IPv6 静态路由回归通过。
  - 本轮新增 RIP（原生与经典）：
    - 全局：enable、reject-default-route、allow-redist-default-route、global-bfd.profile。
    - 定时器：interval-seconds（1–60）、update/expire/delete-intervals（1–255），默认 1/30/180/120。
    - 接口表：接口、enable、mode（normal/passive/send-only）、发布默认路由与 metric（1–15）、认证配置文件、BFD 配置文件；接口须为可用路由接口，名称不可重复。
    - 保存时重建 `protocol.rip` 的受管字段，保留 `auth-profile` 容器与未建模字段；无 RIP 节点且无配置时不主动创建。
    - 重分发配置文件（`protocol.redist-profile`）：支持名称、priority（1–255）、动作（redist / no-redist）、源类型、接口、目标、下一跳；目标/下一跳按 IP 或子网校验；保存时重建受管字段并保留 OSPF/BGP 过滤子节点。
    - RIP 导出规则：从已配置的重分发配置文件选择 `@name`，metric 1–16；未选择或引用不存在时校验失败；保存写入 `protocol.rip.export-rules`。
    - E2E（.94）：创建带成员接口的 VR，启用 RIP、允许重分发默认路由、设置定时器 5/45/200/150、添加被动 RIP 接口并发布默认路由 metric 12、添加重分发配置文件 rp1（priority 10、action redist、source type static）与导出规则 rp1 metric 3；验证 XML 与再次打开回读；临时 VR 与接口清理。经典模式同样验证。
  - 本轮新增 OSPF（原生与经典）：
    - 全局：enable、reject-default-route、allow-redist-default-route、rfc1583、router-id、SPF 计算延迟（0.05–10）、LSA 间隔（1–10）、global-bfd.profile。
    - 区域：Area ID、type（normal/stub/nssa）、stub/nssa 的 accept-summary、默认路由发布与 metric（1–255）。
    - 区域接口：接口、enable、passive、link-type（broadcast/p2p/p2mp）、metric（1–65535）、priority（0–255）、hello-interval（0–3600）、dead-counts（3–20）、认证 profile、BFD profile；接口须为可用路由接口且区域内不重复。
    - 保存时重建 `protocol.ospf` 的受管字段，保留 `auth-profile`、`flood-prevention` 以及区域 `range`/`virtual-link` 等未建模子节点。
    - 未配置且无 OSPF 节点时不主动创建。
    - E2E（.94）：创建带成员接口的 VR，启用 OSPF、router-id 198.51.100.1、SPF 3、LSA 2、区域 0.0.0.0（normal）、接口 passive、metric 20、priority 5、hello 15、dead 5；验证 XML 与再次打开回读；临时 VR 与接口清理。经典模式同样验证。
  - 本轮新增 OSPFv3（原生与经典）：
    - 全局：enable、reject-default-route、allow-redist-default-route、disable-transit-traffic、router-id、SPF 计算延迟（0.05–10）、LSA 间隔（1–10）、global-bfd.profile。
    - 区域：Area ID、type（normal/stub/nssa）、stub/nssa 的 accept-summary、默认路由发布与 metric（1–16777215）。
    - 区域接口：接口、enable、instance-id（0–255）、passive、link-type（broadcast/p2p/p2mp）、metric（1–65535）、priority（0–255）、hello-interval（1–3600）、dead-counts（3–20）、认证 profile、BFD profile；接口须为可用路由接口且区域内不重复。
    - 保存时重建 `protocol.ospfv3` 的受管字段，保留 `auth-profile`、`graceful-restart`、`export-rules` 以及区域 `range`/`virtual-link` 等未建模子节点。
    - 未配置且无 OSPFv3 节点时不主动创建。
    - E2E（.94）：创建带成员接口的 VR，启用 OSPFv3、禁用中转流量、router-id 198.51.100.1、SPF 3、LSA 2、区域 0.0.0.0（normal）、接口 instance-id 7、passive、metric 20、priority 5、hello 15、dead 5；验证 XML 与再次打开回读；临时 VR 与接口清理。经典模式同样验证。
  - 本轮新增 Multicast（原生与经典）：
    - 全局：enable、route-ageout-time（210–7200）；schema 的 `mode` 为 disabled，设备拒绝该节点，因此未写入。
    - SSM 地址空间：规则名（1–16 字符）、group-address（IPv4 前缀）、included。
    - SPT 阈值：组前缀/IP、threshold（支持逗号分隔的 0–4294967295 值）。
    - 本地 RP（static-rp）：接口、RP 地址（接口地址带前缀，如 198.51.100.1/24）、覆盖已学习 RP、组地址列表。
    - 外部 RP：RP 地址、组地址列表、覆盖已学习 RP。
    - 保存时重建 `multicast` 的受管字段，保留 `interface-group` 与本地 RP 的 `candidate-rp` 等未建模子节点。
    - 未配置且无 Multicast 节点时不主动创建。
    - E2E（.94）：创建带成员接口的 VR，启用组播、老化 300 秒、SSM ssm1 232.0.0.0/8、SPT 232.0.0.0/8 阈值 0、本地 RP 接口/地址 198.51.100.1/24/组 239.0.0.0/8/覆盖、外部 RP 203.0.113.1 组 239.1.0.0/16；验证 XML 与再次打开回读；临时 VR 与接口清理。经典模式同样验证。
  - 本轮新增 BGP（原生与经典）：
    - 全局：enable、router-id、local-as（1–4294967295）、reject-default-route、allow-redist-default-route、install-route、ecmp-multi-as、enforce-first-as（默认 yes）、global-bfd.profile。
    - Peer Group：名称（1–31 字符）、enable、type（ebgp/ibgp）。
    - Peer：名称、enable、peer-as（1–4294967295）、address-family（ipv4/ipv6）、本端接口、本端 IP（带前缀的接口地址引用）、对端 IP、multihop（0–255）、认证 profile、BFD profile；本端接口须为可用路由接口，组内对等体名不可重复。
    - 保存时重建 `protocol.bgp` 的受管字段，保留 `auth-profile`、`dampening-profile`、`routing-options`、`policy`、`redist-rules` 以及 Peer/连接选项的未建模字段。
    - 未配置且无 BGP 节点时不主动创建。
    - E2E（.94）：创建带成员接口的 VR，启用 BGP、安装路由、router-id 198.51.100.1、local-as 65001、Peer Group pg1（ebgp）、Peer p1（peer-as 65002、本端接口 ethernet1/1、本端地址 198.51.100.1/24、对端 203.0.113.2、multihop 2）；验证 XML 与再次打开回读；临时 VR 与接口清理。经典模式同样验证。
  - 本轮新增静态路由 Path Monitoring（原生与经典）：
    - 为每条静态路由单独选择并配置：enable、failure-condition（any/all）、hold-time（0–1440 分钟）。
    - 监控目标：名称（1–31 字符）、enable、source（带前缀的本地接口地址，如 198.51.100.1/24；设备拒绝不带前缀的地址）、destination（IPv4/IPv6 地址）、interval（1–60 秒）、count（3–10）。
    - 保存时重建 `path-monitor` 的受管字段，保留未建模子节点；未启用且无监控目标时不主动写入。
    - E2E（.94）：创建 VR/成员接口/静态路由 r1（10.10.0.0/24，下一跳 198.51.100.2），启用路径监控、失败条件 all、hold 5、目标 mon1（source 198.51.100.1/24、destination 203.0.113.1、interval 5、count 7）；验证 XML 与再次打开回读；临时 VR 与接口清理。经典模式同样验证。
  - 本轮新增 BGP redist-rules（原生与经典）：
    - 重分发规则引用 `protocol.redist-profile` 中的配置文件；AFI（ipv4/ipv6）、route-table（unicast/multicast/both）、enable、set-origin（igp/egp/incomplete）。
    - 可选属性：set-med、set-local-preference、set-as-path-limit、set-community、set-extended-community、metric；校验范围与引用是否存在。
    - 保存时重建 `redist-rules` 的受管字段，保留未建模字段。
    - E2E（.94）：创建 VR/成员接口、重分发配置文件 rp1、启用 BGP、添加重分发规则引用 rp1（origin igp、MED 100、local-pref 200、metric 300）；验证 XML 与再次打开回读；临时 VR 与接口清理。经典模式同样验证。
  - 本轮新增 BGP aggregation（原生与经典）：
    - 聚合条目：名称（1–31 字符）、prefix（IPv4/IPv6 前缀）、enable、summary、as-set。
    - 聚合路由属性：local-preference（0–4294967295）、MED（0–4294967295）、weight（0–65535）、nexthop（IP）、origin（igp/egp/incomplete）、as-path-limit（1–255）。
    - 保存时重建 `policy.aggregation.address` 的受管字段，保留 import/export/conditional-advertisement 策略以及条目下的 as-path/community/扩展 community 与 suppress/advertise filters。
    - E2E（.94）：创建 VR/成员接口、启用 BGP、聚合 agg1（10.10.0.0/16、summary、as-set、local-pref 200、MED 100、weight 50、nexthop 198.51.100.1、origin igp、as-path-limit 10）；验证 XML 与再次打开回读；临时 VR 与接口清理。经典模式同样验证。
  - 本轮新增 Multicast 接口组与候选 RP（原生与经典）：
    - 接口组：名称（1–16 字符）、描述、成员接口（逗号分隔，须为可用路由接口）、IGMP 启用/版本（1/2/3）、查询间隔（1–31744）、最大查询响应（0–3174.4）、最后成员查询（0.1–3174.4）、立即离开、健壮性（1–7）；PIM 与 group-permission 另见下条。
    - 候选 RP：启用、接口、RP 地址（带前缀的接口地址）、优先级（0–255）、通告间隔（1–26214）、组地址列表。
    - 保存时重建 `interface-group` 与 `candidate-rp` 的受管字段，保留静态 RP、外部 RP 与未建模的 PIM/组权限子节点。
  - 本轮新增 Multicast 组权限与 PIM（原生与经典）：
    - 按接口组选择编辑 PIM：启用、BSR 边界、断言间隔（0–65534）、Hello 间隔（0–18000）、Join/Prune 间隔（1–18000）、DR 优先级（0–4294967295）；保留 allowed-neighbors 等未建模字段。
    - ASM 组权限：规则名称（1–16 字符、不重复）、组地址（CIDR）、包含/排除；SSM 组权限：名称、组地址、源地址（CIDR）、包含/排除。
    - 保存时重建 `pim` 与 `group-permission.any-source-multicast` / `source-specific-multicast` 的受管字段；保留其他 group-permission 与 PIM 字段。
    - E2E（.94）：创建 VR/成员接口/接口组；设置 PIM assert 120、hello 40、join-prune 80、DR 2、BSR 边界；添加 ASM 规则 asm1（239.10.0.0/16）与 SSM 规则 ssm1（组 232.0.0.0/8、源 198.51.100.1/24）；验证 XML 与再次打开回读；临时 VR/接口清理。经典模式同样验证。
    - E2E（.94）：创建 VR/成员接口、启用组播；启用候选 RP（接口 ethernet1/1、地址 198.51.100.1/24、优先级 100、通告 30、组 239.2.0.0/16）；添加接口组 ig1（接口 ethernet1/1、IGMP v3、查询 100、最大响应 20、最后成员 2、健壮性 4）；验证 XML 与再次打开回读；临时 VR 与接口清理。经典模式同样验证。
  - 本轮新增 BGP import/export 策略基础（原生与经典）：
    - 规则：名称（import ≤63、export ≤31 字符）、enable、used-by 对等体组（须存在）、match route-table（unicast/multicast/both）、match nexthop 列表、match MED（0–4294967295）。
    - 动作：allow/deny；allow 可设置 update local-preference（0–4294967295）、MED（0–4294967295）、weight（0–65535）。
    - 保存时重建 `policy.import.rules` / `policy.export.rules` 的受管字段，保留 match 下的 address-prefix/community/as-path/from-peer 等未建模条件与 action 下其他子节点。
    - E2E（.94）：创建 VR/成员接口、启用 BGP；添加导入规则 ir1（match MED 100、allow、local-preference 150）与导出规则 er1（deny）；验证 XML 与再次打开回读；临时 VR 与接口清理。经典模式同样验证。
  - 仍缺：FQDN/next-vr/tunnel next-hop、静态路由 BFD、BGP conditional-advertisement 与高级 import/export match/action 字段、VSYS import 清理、OSPF 认证 profile 改名检查、删除 VR 的 VSYS 引用清理。
- 当前经典：专用 `ClassicVirtualRoutersPage`，与原生共用模型/校验；支持接口成员、IPv4/IPv6 静态路由（含 Path Monitoring）、ECMP/管理距离、RIP、重分发配置文件、OSPF、OSPFv3、Multicast（含接口组/候选 RP/组权限/PIM）与 BGP（含重分发规则、聚合与 import/export 策略基础）；仍缺 BGP 条件通告/高级策略字段与 VSYS 清理。
- 建议：按真实页签分块；先补 IPv6 静态与 next-hop 全 union；实现 IPv6 接口校验、VSYS 清理、ECMP 确认；再逐步纳入 OSPF/OSPFv3/BGP/RIP/Multicast/Redist；删除/模式变更统一清引用。

---

## 9. Logical Routers（`network/routing/logical-routers`）

- 证据：`php/network/LogicalRouter.php`、`js/pan/network/LogicalRouterViewer.js`（1-160、超过 4300 行的多页签实现）、`LogicalRouterCommon.js`、`LogicalRouterRuntimeStats*`。
- XPath：`devices.entry.network.logical-router`；每个 `entry.vrf.entry` 内只有预定义 VRF `default`（`LogicalRouterViewer.getFields` 中 `vrf.entry.*.@name` 默认 `'default'` 且 UI 隐藏）。
- 真实页签：
  - General：`vrf.entry.interface.member`、`admin-dists`、`ecmp`、`rib-filter`（IPv4 BGP/OSPF/static/RIP route-map；IPv6 BGP/OSPFv3/static route-map）。
  - Static：`vrf.entry.routing-table.ip.static-route.entry` / `ipv6.static-route.entry`（与 VR 类似的字段，含 next-hop、admin-dist、metric、route-table、BFD、path-monitor）。
  - OSPFv2/OSPFv3：`vrf.entry.ospf/ospfv3` 下的 router-id、enable、reject/allow redist、timers、auth-profile、global-bfd、areas（type normal/stub/nssa、range、virtual-link、interface 的 auth/timing/link-type 等）、export-rules、graceful-restart。
  - RIP、BGP、Multicast：`vrf.entry.rip/bgp/multicast`；BGP 子页签包括 General、Peer Group、Network、Redistribution、Aggregate Routes；Multicast 在 Cluster 下隐藏。BGP 还引用路由策略页面对象（Auth/Timer/AFI/Dampening/Redistribution/Filtering profile、Filter Route-Maps、BFD Profile 等）。
  - 访问/重分发路由：`vrf.entry.ospf` 等引用 Network/Routing/Routing Profiles 中对象；通过 `menuActions` 跳转。
- 默认/联动：
  - General `vrf.entry.*.@name` 默认 `default`；ECMP 算法/默认与 VR 类似；`ecmp.enable` 变化时在未设置时自动补 `algorithm='ip-modulo'`；weighted-round-robin 接口显示/隐藏联动。
  - `rib-filter` 仅对 IPv4/IPv6 的 BGP/OSPF/RIP/static route-map 引用；真实 UI 对象引用选择。
  - `getExtraInfo` 读取 VSYS import（`useVsysName`）、路由摘要、untagged subinterface、IPv6/SD-WAN 接口、template variable；`get()` 注释说明运行时统计未实现，前端仍有 runtime stats 页签。
  - `set()` 特殊规范化：保存前对 OSPF/OSPFv3 的 `abr` 做替换（删除 `<abr>false</abr>`、把 `<abr>true</abr>` 转为 `<abr></abr>` 形式，`LogicalRouter.php:180-195`）以适配后端 FRR。这是一个非常规保存行为，当前通用页不会执行。
  - 真实页面没有 `preDelete` deReferenceVsys？本副本未发现；删除清理需以 PHP 其他层为准（未确认）。
- 当前原生 `LogicalRoutersPage`：专用页，仅 name、default VRF 的 interface members；编辑/删除保留协议、ECMP、RIB filter、组播等（clone 后只操作 vrf.interface）；提供新增接口候选、批量接口名添加。缺失：创建/编辑 General 的 ECMP/admin-dists/RIB filter、Static/OSPF/OSPFv3/RIP/BGP/Multicast 全部字段、VSYS 关联/清理、`abr` 规范化、BGP profile 引用和运行时统计。
- 当前经典 `ClassicLogicalRoutersPage`：专用，但同样只是 name + interfaces（架构同原生）。
- 建议：若目标只是“逻辑路由器列表+接口成员”，应明确标注其余 tab 为未覆盖且在保存时保留；若要完整支持，按真实 7 个页签拆分，并复用 VR 的静态路由/协议编辑能力；实现 `set()` 的 `abr` 规范化与 VSYS 清理/关联。

---

## 10. 路由配置文件（Routing Profiles）

这些页面共用页面 UI 结构：真实 WebUI 通常是 `PanCompositeViewer` + 多个子页签；模型为 `devices.entry.network.routing-profile.*`。PHP 端各 `RoutingProfiles*.php` 多为 `NetworkDirectAbstraction`，无额外保存事务（除页面内引用跳转/校验），主要工作是 schema/权限/文件读取。

### 10.1 BGP（`.../routing-profiles/bgp`）

- 真实页签：Auth Profile、Timer Profile、AFI（schema key `address-family-profile`）、Dampening Profile、Redistribution Profile、Filtering Profile。
- 证据：`php/network/routing/RoutingProfiles{BGPAuth,BGPTimer,BGPAFI,BGPDampening,BGPFiltering,BGPRedistribution}Profile.php`、`js/pan/network/routing/RoutingProfilesBGPViewer.js` 等；真实 `Bgp` 页为 `PanCompositeViewer`（notes 已记录）；XPath `devices.entry.network.routing-profile.bgp.*`。
- 字段/默认：
  - Auth：`name`、`secret`（maxlen 63，字符集 `[a-zA-Z0-9!@#%^_-]`）。
  - Timer：`keep-alive-interval` 默认 30（type multiple）、`hold-time` 默认 90（multiple）、`reconnect-retry-interval` 默认 15（1–3600）、`open-delay-time` 默认 0（0–240）、`min-route-adv-interval` 默认 30（1–600）。
  - AFI：`choice.ipv4`（unicast/multicast）/`ipv6`（unicast）；每个 AF 下含 enable、soft-reconfig-with-stored-info、add-path、allowas-in、as-override、default-originate、maximum-prefix、next-hop、remove-private-AS、route-reflector-client、send-community、orf、default-originate-map 等（本地 schema 中大量嵌套；默认如 enable no、soft-reconfig yes、as-override no、default-originate no、route-reflector-client no）。
  - Dampening：`description`、`half-life` 默认 15（1–45）、`reuse-limit` 750（1–20000）、`suppress-limit` 2000（1–20000）、`max-suppress-limit` 60（1–255）。
  - Redistribution：`choice.ipv4/ipv6`；各协议源（connected/static/ospf/rip/bgp 等）配置 route-map、metric 等（具体见 schema）。
  - Filtering：`description`、`choice` 默认 ipv4；ipv4.unicast/multicast、ipv6.unicast 下 filter-list、inbound/outbound-network-filters、route-maps、conditional-advertisement、unsuppress-map；IPv4 multicast 还有 `inherit` 默认 no。
- 当前原生：`RoutingTimerProfilesPage`（pageId 为 bgp）对 Timer Profile 提供专用定时器面板（字段/范围/默认），其余 5 个 scope 交给 `WebUiScopeEditor` 通用编辑。注意：该面板给 `keep-alive-interval` 加了 1–1200、`hold-time` 加了 3–3600 的范围，而 schema 中这两个字段是 `type=multiple`、没有 min/max；需核对是否为设备真实限制。缺失：BGP 真实页面上的表单对 AFI 的复杂联动、默认/互斥校验；通用页没有 BGP 认证引用/路由策略选择器。
- 当前经典：`ClassicRoutingTimerProfilesPage` 同样是 Timer 专用 + 其余通用。
- 建议：Timer 已完成；优先把 AFI、Filtering、Redistribution 做成结构化表单，至少支持互斥 choice/默认值提示和 profile 引用；通用页当前只能作为应急编辑。

### 10.2 BFD（`.../routing-profiles/bfd`）

- 真实：`php/network/routing/RoutingProfilesBFDProfile.php`，`js/pan/network/routing/RoutingProfilesBFDViewer.js`、`BFDProfileViewer.js`；XPath `devices.entry.network.routing-profile.bfd`。
- 字段/默认：`mode` 默认 active（active/passive）；`min-tx-interval` 默认 1000（200–10000 ms）；`min-rx-interval` 默认 1000（200–10000）；`detection-multiplier` 默认 3（2–255）；`hold-time` 默认 0（0–120000）；`multihop` 可选（`min-received-ttl` 1–254，无 schema 默认）。真实 viewer 主要列 name/min-rx/multihop；表单会展示完整 schema。
- 当前原生 `BfdProfilesPage`：专用，包含上述全部字段、范围校验、multihop/TTL（默认 254，但 schema 无默认；真实 UI 采用空/平台默认，不应假设 254）。与真实一致度较高；仍需复核默认 min-received-ttl（真实 UI 未给出默认，当前页默认 254）。
- 当前经典 `ClassicBfdProfilesPage`：专用，字段完整；其 `minReceivedTtl` 默认 64，与原生默认 254 不一致，且 schema 无默认，两者都应避免擅自写默认值或统一按真实平台默认。
- 建议：不要硬编码 TTL 默认；补平台支持性判断（真实 `isSupportedPlatform` 非所有平台都支持 BFD）。

### 10.3 OSPF（`.../routing-profiles/ospf`）

- 真实页签：Global Profile（`spf-timer-profile`）、Auth Profile（`auth-profile`）、Interface Profile（`if-timer-profile`）、Redistribution Profile。
- 证据：`php/network/routing/RoutingProfilesOspf{Global,Auth,Interface,Redistribution}Profile.php`、`js/pan/network/routing/RoutingProfilesOspfViewer.js`、`RoutingProfilesOspfGlobalProfileViewer.js`、`RoutingProfilesOspfAuthProfileViewer.js`、`RoutingProfilesOspfInterfaceProfileViewer.js`、`RoutingProfilesOspfRedistributionProfileViewer.js`；XPath `devices.entry.network.routing-profile.ospf.*`。
- 字段/默认：
  - Global：`lsa-interval` 默认 5（1–10）、`spf-calculation-delay` 默认 5（0–600）、`initial-hold-time` 5（0–600）、`max-hold-time` 5（0–600）。
  - Interface：`hello-interval` 默认 10（1–3600）、`dead-counts` 4（3–20）、`retransmit-interval` 5（1–1800）、`transit-delay` 1（1–1800）、`gr-delay` 10（1–10）。
  - Auth：`choice` 为 password/md5（密码/密钥）；真实 UI 通过复选框/联动显示。
  - Redistribution：`static`、`connected`、`bgp`、`default-route`（含 always）、`rip`，每个有 enable/metric/metric-type/route-map。
- 当前原生：混合——Global/Interface 为专用定时器面板（字段/范围/默认与 schema 对齐），Auth/Redistribution 走通用编辑器；没有专用认证 profile 表单和校验。
- 当前经典：`ClassicRoutingTimerProfilesPage` 同样 Global/Interface 专用，其他通用。
- 建议：为 Auth Profile 做明确表单（password/md5 二选一）；Redistribution 需要每个来源的 enable/metric/metric-type/route-map 表格；补引用与默认值校验。

### 10.4 OSPFv3（`.../routing-profiles/ospfv3`）

- 真实页签：Global Profile（`spf-timer-profile`）、Auth Profile（`auth-profile`）、Interface Profile（`if-timer-profile`）、Redistribution Profile。
- 证据：`php/network/routing/RoutingProfilesOspfv3{Auth,Global,Interface,Redistribution}Profile.php`、`js/pan/network/routing/RoutingProfilesOspfv3*.js`；XPath `devices.entry.network.routing-profile.ospfv3.*`。
- 字段/默认：
  - Global/Interface：计时器字段及默认值与 OSPF 对应（lsa 5、spf 5、initial/max hold 5；hello 10、dead-counts 4、retransmit 5、transit 1、gr-delay 10）。
  - Auth：`spi`（SPI 十六进制）与 `choice.esp/ah`；ESP/AH 下 `authentication.choice` 为 md5/sha1/sha256/sha384/sha512/none 等算法，各有 `key`（加密存储，maxlen 255，十六进制分段格式说明）。这是多层嵌套 choice，当前通用页无法正确呈现 ESP/AH 与算法的层级互斥。
  - Redistribution：`static`、`connected`、`bgp`、`default-route`（含 always）；每个 enable 默认 yes、metric（1–65535 或 0–4294967295，取决于来源）、metric-type 默认 type-2、route-map。
- 当前原生：混合——Global/Interface 专用定时器，Auth/Redistribution 通用；通用页对 Auth 的嵌套 `esp/ah -> authentication.choice -> md5/sha*/none -> key` 会按 union/嵌套表单展示，难以互斥且无可用的密钥格式校验。
- 当前经典：与原生相同的混合结构。
- 建议：Auth 专用表单（SPI、ESP/AH、算法和密钥）；补 OSPFv3 的 IPv6 语义和密钥长度/格式校验。

### 10.5 RIPv2（`.../routing-profiles/ripv2`）

- 真实页签：Global Timer Profile、Authentication Profile、Redistribution Profile。
- 证据：`php/network/routing/RoutingProfilesRIPv2{GlobalTimer,Auth,Redistribution}Profile.php`、`js/pan/network/routing/RoutingProfilesRIPv2Viewer.js` 及 `RoutingProfilesRIPv2*Viewer.js`；XPath `devices.entry.network.routing-profile.rip.*`。
- 字段/默认：`update-intervals` 30（5–2147483647）、`expire-intervals` 180、`delete-intervals` 120；Auth `choice.password/md5`；Redistribution static/connected/bgp/ospf 每项 enable/metric/route-map。
- 原生：Timer 专用，Auth/Redist 通用；经典同上。
- 建议：补 Auth 与 Redistribution 专用表单；核实 RIP 计时器的最大上限（schema 2147483647）在数值输入中的 JS 安全范围。

### 10.6 Filters（`.../routing-profiles/filters`）

- 真实页签：Access List、Prefix List、As Path Access List、Community List、Route Maps BGP、Route Maps Redistribution。
- 证据：`php/network/routing/RoutingProfilesFilters{AccessList,PrefixList,AsPathAccessList,CommunityList,RouteMapsBGP,RouteMapsRedistribution}.php`、`js/pan/network/routing/RoutingProfilesFilters*.js`；XPath `devices.entry.network.routing-profile.filters.*`。
- 字段/选项（schema）：
  - Access List：name、description、`type` union default ipv4 → ipv4/ipv6 的 entries，source-address/destination-address 为 union（任何/地址前缀等）。
  - Prefix List：name、description、type default ipv4 → ipv4/ipv6 entries，prefix union（any/prefix/network）。
  - As Path Access List：name、description、`aspath-entry` array（正则/顺序等）。
  - Community List：name、description、type default regular → regular/large/extended entries（值/动作）。
  - Route Maps BGP：bgp-entry array（description、route-map entries：match/set、address-prefix/nexthop/community/as-path 等）；Route Maps Redistribution：redist-entry choice default bgp → bgp/ospf/ospfv3/rip/connected-static 的 route-map entries。
- 当前原生/经典：均为通用编辑器。风险：嵌套 array/union 多、`route-map` 需要导入/导出匹配策略，通用页只显示原始表单；`union` 不互斥会同时显示多个来源/地址类型；`type`/`choice` 是 choice 时可切换但无引用校验。
- 建议：至少把每个 Filter 类型拆为页面；Route Maps 给出 match/set 分组与引用选择；BGP/Redist 来源 union 需自定义互斥。

### 10.7 Multicast（`.../routing-profiles/multicast`）

- 真实页签：IPv4 PIM Profile、IPv4 IGMP Profile、MSDP Auth Profile、MSDP Timer Profile。
- 证据：`php/network/routing/RoutingProfilesMulticast*.php`、`js/pan/network/routing/RoutingProfilesMulticast*.js`；XPath `devices.entry.network.routing-profile.multicast.*`。
- 字段/默认：
  - PIM：`assert-interval` 177（1–65534）、`hello-interval` 30（1–180）、`join-prune-interval` 60（60–600）。
  - IGMP：`max-query-response-time` 10（1–25）、`query-interval` 125（1–1800）、`last-member-query-interval` 1（1–25）、`immediate-leave` 默认 no。
  - MSDP Auth：`secret` maxlen 63。
  - MSDP Timer：`keep-alive-interval` 60（1–60）、`message-timeout` 75（1–75）、`connection-retry-interval` 30（1–60）。
- 当前原生：PIM/IGMP 专用定时器面板（`immediate-leave` 以 Checkbox 处理 yes/no，这一点与 schema bool 一致）；MSDP Auth/Timer 通用。经典同上。
- 建议：PIM/IGMP 面板补布尔控件；MSDP 做专用小表单；补 profile 引用到 Multicast/VR 的下拉。

---

## 11. 隧道：IPSec / GRE

### 11.1 IPSec Tunnels（`network/ipsec-tunnels`）

- 真实证据：`php/network/IPSecTunnel.php`、`js/pan/network/ipsecTunnel/IPSecTunnelConfig.js`、`js/pan/network/ipsecTunnel/IPSecRenderer.js`、`IPSecTunnelsViewer.js`、`js/pan/network/action/EditTunnelAction.js`。
- XPath：`devices.entry.network.tunnel.ipsec`。
- 真实页签/字段：
  - General：`name`（GP Satellite 编辑时名称不可改；`nameField` 的 avail 判断 `rec.phantom || choice != global-protect-satellite`）、`tunnel-interface`、`hw-acceleration`（`pruneIfNotInSchema`）、`choice`（auto-key / manual-key / global-protect-satellite；GP satellite 编辑时 Type 隐藏）、`comment`。
  - Auto Key：`ipv6`、`auto-key.ike-gateway.entry`、`auto-key.ipsec-crypto-profile`、Advanced toggle；Advanced 中 `anti-replay`（默认 yes）、`anti-replay-window`（默认 1024，可选 64/128/256/512/1024/2048/4096）、`copy-tos`（默认 no）、`ipsec-mode`（默认 tunnel，可 transport）、`enable-gre-encapsulation`（默认 no）、`tunnel-monitor.enable`（默认 false）→ `tunnel-monitor.destination-ip`、`tunnel-monitor.tunnel-monitor-profile`（Profile 引用 Monitor Profile）；`tunnel-monitor` 还可能有 `proxy-id` 等（schema 有）。`copy-flow-label`（IPv6）在 schema/部分页面有。
  - Manual Key：`manual-key.local-spi`、`local-address.choice`（`ip`/`floating-ip`，并有 `local-address.interface` 关联）、`remote-spi`、`peer-address.ip`、`manual-key.choice`（ESP/AH）、ESP 的 `encryption.algorithm/key`、`authentication.choice`、AH 认证等；也支持 IPv6（`ipv6`）。
  - GlobalProtect Satellite：`global-protect-satellite.portal-address`、`ipv6-preferred`、`local-address.choice`（interface/floating-ip + ipv4/ipv6）、Advanced 中 `publish-connected-routes.enable`、`publish-routes.member`、`external-ca.local-certificate/certificate-profile`；`ipv6` 在 GP satellite 保存时被删除（JS saveMap）。
  - Proxy IDs（仅 Auto Key 且非 transport mode）：`auto-key.proxy-id.entry` 与 `proxy-id-v6.entry`；每个 name、local、remote、protocol（any/protocol/number + local-port/remote-port）；`ipsec-mode=transport` 时隐藏（avail 条件）。
  - `disabled` 默认 no；`comment` maxlen 1023。
- 校验/动态：
  - Auto Key 要求 IKE Gateway/Crypto Profile；Manual Key 要求 SPI/地址/算法/密钥；GP Satellite 需要 portal address/local address。
  - Tunnel Monitor enable 时 destination-ip 不能为空（`allowBlank` 联动）。
  - Type 选择/隐藏：编辑 GP Satellite 时禁止改类型/名称；但 auto/manual 可互改（真实 UI 有明显显示逻辑，PHP 保存时按 choice 处理）。
  - `saveMap` 删除 ACE 中对 GP satellite 不适用字段（`ipv6`），anti-replay 只对 auto-key 保存；`copy-tos` 等见 schema。
- 当前实现（本轮更新）：
  - 类型识别：按 `manual-key` / `global-protect-satellite` / `auto-key` 分支读取，列表显示隧道模式与完整类型、对端/门户地址。
  - Auto Key：保留既有完整表单（tunnel interface、IKE gateway、IPSec crypto profile、ipv6、anti-replay/window、copy-tos、GRE、monitor、proxy-id），保存时显式清理手动/GP 分支。
  - GlobalProtect Satellite：原生与经典均已支持编辑 portal-address、tunnel-interface、ipv6-preferred（门户为 IP 时隐藏且不写入）、local-address.interface、IP 类型（local IP / floating-ip）、接口已配置的带前缀 IPv4/IPv6 地址选择、publish-connected-routes.enable、publish-routes、external-ca 的本地证书/证书配置文件；本地接口变更会清空本地 IP，地址选项来自接口配置。保存时只构建 GP 分支，不生成 auto-key/manual-key。
  - Manual Key：原生与经典均支持编辑 tunnel-interface、peer-address.ip、local-address.interface、local-address 类型（ip/floating-ip，带前缀地址如 198.51.100.1/24）、local-spi、remote-spi、nat-traversal、协议（ESP/AH）、认证算法与密钥、ESP 加密算法与密钥、GCM salt。认证/加密密钥字段不回显；算法未变化且输入留空时保留已有密文，输入新密钥时替换，切换算法时要求重新输入密钥。另提供“清除认证密钥/清除加密密钥”复选框：已有密钥时可显式清除；清除后若仍选择需要密钥的算法则校验要求输入新密钥，选择 none/null 时可保存为空密钥。保存时只构建 manual-key 分支，不生成 auto-key/GP 分支。E2E（.94）原生/经典均验证：读取、修改对端/SPI/NAT、保留密文、切换 SHA1/AES-256-CBC 并替换密钥、勾选清除并切换 none/null 后认证/加密密钥节点消失、XML 校验与清理。
  - 引用加载：接口列表与各接口 IPv4/IPv6 地址、共享证书与证书配置文件从候选配置读取；GP 本地 IP 必须以所选接口的带前缀地址引用；Manual Key 本地地址按设备要求使用带前缀接口地址引用。
- 仍缺：Manual Key 的 IPv6 地址类型（`ipv6`/IPv6 local-address 专用选择）、`hw-acceleration`、密钥长度/算法与 TLS 版本等设备侧组合校验、`copy-flow-label`、tunnel-count/status、VSYS/VR/Zone 派生列、运行态 IKE/tunnel/satellite 状态、proxy-id transport 模式的显隐、GP external-ca 引用完整校验与证书用途联动。
- 后续建议：补 Manual Key IPv6/显式清除与设备侧组合校验；补 Proxy ID transport 显隐与校验；加入运行态状态与删除/引用清理。Auto Key、Manual Key 与 GP Satellite 分支不再互相覆盖。

### 11.2 GRE Tunnels（`network/gre-tunnels`）

- 真实证据：`php/network/GRETunnel.php`、`js/pan/network/GRETunnelsViewer.js`、`js/pan/network/ipsecTunnel/IPSecRenderer.js`（IPSec 使用）与 `greTunnel/GRERenderer.js`。
- XPath：`devices.entry.network.tunnel.gre`。
- 字段/默认：
  - `name`（maxlen 31，字母开头）、`disabled` 默认 no、`copy-tos` 默认 no、`erspan` 默认 no、`ttl` 默认 64（1–255）、`tunnel-interface`、`local-address.choice`（interface/ip/floating-ip）、`peer-address.ip`、`keep-alive`（enable 默认 no、interval 默认 10（1–50）、retry 默认 3（1–64）、hold-timer 默认 5（1–64））。
  - `getExtraInfo()` 会从 VSYS import、Virtual Router interface、Zone layer3 member 计算每个 tunnel interface 的 `vr/vsys/vsysVal/zone`，返回 `__extraInfo.tunnels`；真实 Grid renderer 显示这些列。
  - `preDelete` 没有在 GRETunnel.php 中显式定义；其删除可能依赖通用实现/上层。
- 当前原生 `GreTunnelsPage`：专用，支持 name、disabled（行内 power）、tunnel interface、local interface、peer IP、TTL、copy-tos、erspan、keep-alive enable/interval/retry/hold、comment?（页面有 comment? 开头有 `comment` 字段以 grep 未见明确；需以代码为准）；缺失/保留：local-address choice 的 floating-ip/ip 字段默认保留但未显示；“本地地址类型”没有显式选择；列表不显示真实 WebUI 的 VSYS/VR/Zone 派生信息；无 `local-address` 取值切换校验。当前原生基本可用但信息不完整。
- 当前经典 `ClassicGreTunnelsPage`：专用，字段类似；支持批量启停；缺相同派生信息/显式 floating-ip 选择。
- 建议（P2）：补 local-address 类型选择、floating-ip 显示、VSYS/VR/Zone 派生列；校验 TTL/keepalive 范围；与 `tunnel-interface` 引用保持一致。

---

## 12. DHCP（`network/dhcp`）

- 真实证据：`php/network/DHCP.php`、`js/pan/network/DHCPViewer.js`、`php/network/DHCPIPAllocation.php`、`DHCPInterfaceStatus.html.php`。
- schema：`devices.entry.network.dhcp.interface`。
- 真实页面：
  - 页签：DHCP Server / DHCP Relay（同一个 schema 根，用 `dhcpType` 过滤：`getMergedConfig()` 设置 `xpathSuffix "/dhcp/interface/entry[$dhcpType]"`）。
  - 一个接口 entry 可以同时包含 `server` 和 `relay`；`newonly=false` => Add 时使用 `set` 而非仅 `edit`，允许在同一 entry 追加另一角色。这是当前通用页无法表达的关键。
  - 删除：`delete()` 用 `subpath` = `server` 或 `relay` 删除当前角色，然后 `removeEmptyDHCPInterfaces()` 删除只含空子节点的 interface；不会一次删除整个接口的双角色（除非用户从系统层删除整个 entry）。
  - `getExtraInfo()` 读取 Ethernet + VLAN 接口信息用于候选/展示；接口候选中排除已经是该 dhcpType 的接口（JS `avail` 过滤 `!Ext.isDefined(intf.json[dhcpType])`）。
  - `server`：
    - `mode`（enabled/disabled/auto；无 schema default）；
    - `probe-ip` 默认 no；
    - `option.lease`（union：unlimited / timeout（默认 1440 分钟，0–1000000））；
    - `option.inheritance.source`（继承接口设置；来源可为接口/PPPoE 等，UI 有“查看继承状态”按钮）；
    - `option.gateway`、`subnet-mask`、`dns.primary/secondary`、`wins`、`nis`、`ntp`、`pop3-server`、`smtp-server`、`dns-suffix`；
    - `option.user-defined`：条目 name、code（1–254，不能覆盖预定义选项 code）、vendor-class-identifier、inherited、choice（ip/ascii/hex），以及对应值数组；`vendor-class-identifier` 仅在 code=43 时可用（JS 联动清空）；
    - `ip-pool`（rangelistspec member，子网/地址范围）；`reserved`（entry name IP、MAC、description）。
    - `server.option.inheritance.source` 等字段与接口联动；真实 JS 有 Option 表格/自定义选项验证（重复 code、VCI 仅 43 等）。
  - `relay`：`ip.enabled`（默认 no）/`ip.server` 数组、`ipv6.enabled`（默认 no）/`ipv6.server` 数组；UI 有 DHCPv4/DHCPv6 两套服务器列表。
  - DHCP Server 的 IP Pools/leases 是运行态查看器（`DHCPIPAllocationViewer.js` / `DHCPInterfaceStatus`），不是候选 XML；DHCP 页面的 `client interface is not allowed to be DHCP Server/Relay` 是 schema 约束/接口类型校验。
  - **设备实测约束（.94）**：同一接口不能同时配置 IPv4 DHCP 服务器与已启用的 IPv4 DHCP 中继（`Only one IPv4 Server or Relay can be configured`）；IPv6-only 中继可与 IPv4 服务器共存；中继至少需启用 IPv4 或 IPv6 之一；DHCP 服务器至少需配置 IP 池或保留地址（配置继承来源时除外）。
- 当前实现（本轮更新）：
  - 原生 `network/dhcp` 已替换为专用 `DhcpPage`：Server / Relay 两页签分别过滤角色；接口候选来自 Ethernet 与 VLAN 并排除已含该角色的接口；保存时通过编辑整条接口 entry 合并新增角色，删除时仅移除当前角色并保留另一角色。
  - 已支持 server 的 mode、probe-ip、lease（unlimited / timeout 分钟）、继承来源、gateway、subnet-mask、DNS/WINS/NIS/NTP 的 primary/secondary、POP3/SMTP、DNS 后缀（均为单值标量）、ip-pool、reserved（IP/MAC/描述）；relay 的 IPv4 启用与最多 8 个服务器，IPv6 启用与服务器地址/可选出接口。
  - 多值字段修正：这些 `type=multiple` 字段在 XML 中为单节点标量（`multi-types` 表示可匹配多种地址/对象类型），不是可重复的列表节点；主/备 DNS、WINS、NIS、NTP、POP3、SMTP、DNS 后缀均为单值。界面已改为输入框；原生/经典 DHCP 真机 E2E 已验证写入与回读。
  - 已加入设备实测约束校验：IPv4 DHCP 服务器与启用的 IPv4 DHCP 中继不能在同一接口共存；中继至少启用 IPv4 或 IPv6 之一；服务器至少需要 IP 池或保留地址（配置继承来源时除外）。
  - 自定义 DHCP 选项（`option.user-defined`）已在原生与经典服务器表单中支持：名称、代码（1–254）、IP/ASCII/HEX 取值、厂商类别标识符（仅代码 43）、继承标记；保存时校验代码/重名/取值，预定义代码与已有对应字段值重复时弹出确认；VCI 在代码非 43 时清空并禁用。运行态 IP Pools/leases 查看器仍未实现。
  - 经典模式已新增 `ClassicDhcpPage` 专用页并接入 `network/dhcp`：Server/Relay 分签、接口候选过滤、按角色合并与删除、客户端约束校验与原生共用构建/读取模型；支持相同字段，CwTagInput 用于 DNS/后缀/地址池/服务器等多值输入，IPv6 中继服务器使用行内表格；自定义 DHCP 选项同样可编辑并通过原生/经典 E2E。经典列表列已对齐真实 Server `INTERFACE / MODE / PROBE IP / OPTIONS / IP POOLS / RESERVED`、Relay `INTERFACE / IPv4 ENABLED / IPv4 SERVERS / IPv6 ENABLED / IPv6 SERVERS`；Server 弹窗 700px + `Lease / Options` 页签，Relay 弹窗 400px，底部提供 Add/Delete/PDF-CSV。
- 建议（P0）：实现专用 DHCP 页（或至少让 scope 支持 page-tab 级过滤）：按 `server`/`relay` 分别 fetch；保存时只写对应子节点（使用 set 合并），删除时只删子节点并清理空 entry；补 lease/继承/custom option 输入与校验；显示接口合法性/继承来源。

---

## 13. DNS Proxy（`network/dns-proxy`）

- 真实证据：`php/network/DNSProxy.php`、`php/network/DNSProxyInheritedSettings.html.php`、`js/pan/network/dnsProxy/DnsProxyViewer.js`（注入 schema 1-108 行）。
- schema：page 采用两个 scope：`devices.entry.network.dns-proxy` 与 `devices.entry.vsys.entry.dns-proxy`，真实 UI 是**一个组合页**，按 location（shared/vsys）读取/保存两层。
- 真实字段/默认：
  - 主对象 `network.dns-proxy.entry`：
    - `enabled` 默认 yes；`interface.member` 数组（接口选择）；
    - `default`：`inheritance.source`（来自接口/PPPoE/GlobalProtect Satellite 等动态来源）；或 `primary`/`secondary`（IP/地址对象）；`inheritance` 与手工 primary/secondary 二选一/联动；
    - `domain-servers.entry`：name、`cacheable` 默认 yes、`domain-name`（列表）、`primary`、`secondary`、`server-profile`（仅在 vsys/非 shared 下可用，指向 `vsys/entry/dns-proxy/entry/server-profile`）；
    - `cache`：enabled 默认 yes、cache-edns 默认 yes、max-ttl.enabled 默认 no、max-ttl.time-to-live（60–86400）；
    - `static-entries.entry`：name、`domain`、`address.member`（地址/地址组）；
    - `tcp-queries`：enabled 默认 no、max-pending-requests 默认 64（64–256）；
    - `udp-queries.retries`：interval 默认 2（1–30）、attempts 默认 5（1–30）；
    - 可能还有 `server-profile`（vsys 主对象）与 `default.inheritance.source` 动态可用。
  - `vsys.dns-proxy` 对象：相同 enabled/interface/domain-servers/cache/static/tcp/udp 结构，但多 `server-profile`（对象引用），且 domain-server 的 server-profile 也在 vsys 内。
  - 真实 `DnsProxyViewer` 用 `Pan.schemaMkLink` 把 network 与 vsys 字段拼在同一 injected schema；`server-profile` 字段有 `zconfig` 链接到 vsys DNS server profile；`default.inheritance.source`、`primary`、`server-profile` 等根据 location/shared 及继承是否显示；shared 模式下隐藏继承/本地 primary 等（见 viewer 的 `avail` 条件）。
  - `DNSProxy.php`：set 在 multi-vsys 时按 `xpathId`/`network` 切换保存到 vsys 或 device network；delete 分流 `vsysRecs`/`sharedRecs` 分别删除；支持 template override。当前两个 scope 无法自动完成这套组合/分流。
- 当前实现（本轮更新）：
  - 原生 `DnsProxyPage` 与经典 `ClassicDnsProxyPage` 均为专用组合页：同时读取 `network/dns-proxy` 与 `vsys/entry[@name='vsys1']/dns-proxy`；经典列表已对齐真实列 `NAME / LOCATION / ENABLED / INTERFACES / PRIMARY DNS / SECONDARY DNS / DNS SERVER PROFILE / CACHE ENABLED / STATIC DNS COUNT`，弹窗 800×500，顶部 Name/Location/Enable/Interfaces/Default DNS 或 Server Profile，页签 `DNS Proxy Rules / Static DNS Entries / Advanced`。
  - **单虚拟系统**：设备信息 `multiVsys=false` 时隐藏位置选择，所有条目均保存到网络共享范围（实测设备为单虚拟系统；在单虚拟系统下直接写 vsys DNS Proxy 时，接口引用会被设备拒绝）。**多虚拟系统**：显示位置选择（当前支持共享与 `vsys1`），虚拟系统监听接口候选来自 `vsys/entry/vsys1/import/network/interface`，并在空列表时提示先分配接口。多虚拟系统路径尚未在真实多虚拟系统设备上验证。
  - 共享字段：enabled 默认 yes、interface 成员、default.inheritance.source（可选）、default.primary（必填 IP）、default.secondary；域名规则包含名称、cacheable 默认 yes、域名列表、primary（必填 IP）、secondary；静态条目名称、域名、地址列表。
  - 虚拟系统字段：主对象 server-profile（必填，候选来自 `vsys/entry/vsys1/server-profile/dns/entry`）、域名规则使用 server-profile 而非 primary/secondary、接口来自 virtual system import；不写入 default。
  - 公共高级字段：cache.enabled 默认 yes、cache-edns 默认 yes、max-ttl.enabled 默认 no 与 time-to-live（启用时 60–86400）、tcp-queries.enabled 默认 no 与 max-pending-requests（默认 64，64–256）、udp-queries.retries.interval（默认 2，1–30）与 attempts（默认 5，1–30）。
  - 校验：对象/规则/静态条目名称 1–31 个字符（字母、数字、点、下划线、短横线）；域名列表每项 1–128 个字符（允许 `*.`）；主/备 DNS 必须为合法 IP；静态条目至少一个 IP；规则名称与静态条目名称不可重复；接口、必填项、数字范围与共享/虚拟系统字段分签。保存仅构建当前类型对应分支，编辑时保留未知节点。
  - 已通过 .94 真机 E2E（单虚拟系统共享范围）：创建、必填校验、接口/默认 DNS/域名规则/静态条目/缓存/TTL/TCP/UDP、保存 XML、再次打开回读与取消；经典页执行同一套字段与校验并完成保存/回读 E2E。测试设备清理后无残留。
  - 经典与原生均支持添加/编辑/删除；经典页通过复选框多选后批量删除。原生删除单个条目，均按位置进入对应 XPath。
- 仍缺：多虚拟系统的真实环境 E2E；其他 vsys（非 vsys1）的选择；DNS 继承运行时查看；`xpathId`/模板覆盖语义；删除时跨范围引用检查；server-profile 变更时引用校验（当前设备负责最终校验，多虚拟系统候选列表做前端过滤）。

---

## 14. Proxy（`network/secure-web-gateway`）

- 真实证据：`php/network/proxy/Proxy.php`、`ProxyEnablement.php`、`ExplicitProxy.php`、`TransparentProxy.php`、`PaloAltoNetworksServiceProxy.php`；本地 `docs/webui-pages/network.json` 记录真实页由 `ProxyViewer`（chunk 21）四子视图构成（本副本未找到对应 JS 文件，需标注未确认）。
- XPath/schema：
  - 根 `devices.entry.network.secure-web-gateway`：`enablement`（union 默认 none；分支 none/explicit-proxy/transparent-proxy/paloalto-networks-service-proxy）、`explicit-web-gateway`、`transparent-web-gateway`、`paloalto-networks-service-gateway`。
  - 子对象字段：
    - Explicit：`connect-timeout` 默认 5（1–60）、`dns-proxy`、`interface`、`proxy-ip.ipv4`、`upstream-interface`、`authentication-profile`、`log-setting`、`authentication-method` 默认 saml-cas、`skip-auth-category`、`swg-site-cookie`、`acs-return-path`、`strip-alpn` 默认 yes、`sni-dest-check` 默认 yes。
    - Transparent：`connect-timeout` 5、`dns-proxy`、`upstream-interface`、`proxy-ip.ipv4`；schema help 明确需 DNAT 策略。
    - Paloalto Service：`connect-timeout` 5、`dns-proxy`、`interface`、`proxy-ip.ipv4`、`upstream-interface`、`allowed-category`、`next-hop-proxy-server`（255）、`next-hop-proxy-port`（1–65535）；help 要求 auth policy 中 URL 类别 Bypass web proxy auth。
  - 真实 PHP：
    - `ProxyEnablement` 是 `singleton` 根对象；
    - `Proxy::getType()` 以 `transparent-web-gateway/enable` 是否 yes 区分类型（默认 saml-cas，为兼容旧行为）；
    - `Proxy::toggleType()` 根据 enableType/disableType：对目标 gateway **`set <enable>yes</enable>`**，然后**删除**另一个 gateway 节点。这是破坏性切换行为，真实 UI 必须提示/只保留一个代理类型。
    - 三个子对象均 `network=true` + `fetchAllVsys` + `fetchPath.vsys`，表明具备 vsys 取数/覆盖维度；根 Enablement 没带 fetchPath。本副本没有 ProxyViewer，无法确认 location 的具体页面交互。
- 当前原生/经典：均通用，四个 scope 分别对应 Enablement/Explicit/Transparent/Paloalto。风险：
  - Enablement 的 `enablement` 是 union，通用页会同时呈现四个分支，不会互相清理；不会执行 `toggleType` 的 delete 其他 gateway。
  - 根 scope 是 sequence，`WebUiScopeEditor` 会走 `ConfigSchemaPage`，可能同时显示根下所有字段（包含各 gateway），存在重复/冲突写入路径。
  - 子 scope 为 sequence 也走 ConfigSchemaPage；VSYS/location 行为缺失，真实 `fetchAllVsys`/`fetchPath.vsys` 无法体现。
  - 真实 `ProxyViewer` 的 enablement 互斥、切换确认/删除旧分支、disable 语义缺失。
- 建议（P1）：先给 Enablement 加互斥控件并在保存前按 `toggleType` 语义删除其他 gateway（或至少让用户先清空）；再补 vsys 维度；与真实 `ProxyViewer`（需从完整副本获取）对齐 UI。此页在当前副本缺少 JS 证据，改造前应先补齐源码证据。

---

## 15. GlobalProtect

### 15.1 Portals（`network/global-protect/portals`）

- 证据：`php/network/GlobalProtectPortal.php`、`js/pan/network/gp/GlobalProtectPortalsViewer.js`、`GlobalProtectPortalsHLViewer.js`、`GlobalProtectPortalsSatelliteStatus.js`、`GlobalProtectUtil.js`。
- XPath：`devices.entry.vsys.entry.global-protect.global-protect-portal`；`portal-config` 内 `client-auth` 是数组。
- 字段/默认：
  - `portal-config`：`local-address`（`ip-address-family`：ipv4/ipv6/ipv4_ipv6；`interface`；`choice.ip`/`floating-ip`；本地 IP 可选）、`ssl-tls-service-profile`、`client-auth`（entry：name、os、authentication-profile、auto-retrieve-passcode、username-label/password-label/auth-message、use-authentication-profile? 等）、`certificate-profile`、`custom-login-page`（默认 factory-default）、`custom-home-page`（默认 factory-default）、`custom-help-page`、`log-success`（默认 no）、`log-fail`（默认 yes）、`log-setting`、`config-selection`（schema 有，页面可能未暴露）。
  - `clientless-vpn`：`hostname`（FQDN/IP，regex `[a-zA-Z0-9._-]+`）、`security-zone`、`login-lifetime`（默认 hours，union）、`inactivity-logout`（默认 minutes，union）、`max-user`（1–30000）、`dns-proxy`（必填）、`crypto-settings`、`rewrite-exclude-domain-list`、`apps-to-user-mapping`、`proxy-server-setting`。
  - `client-config`：`root-ca` 数组、`agent-user-override-key`（1–4，encrypt=yes）、`configs` 数组（每项含 name、source-user、os、source-address、user-group?、authentication-override、client-certificate 等；支持自定义配置）。
  - `satellite-config`：`root-ca`、`client-certificate`（union 默认 local）、`configs`（每项 devices.member 等）。
  - 保存/读取：
    - `set()` 会把前端标记 `<$>` 的包装标签去掉（`GlobalProtectPortal.php:60-72`），是真实 WebUI 的 template/字段包装处理。
    - `get()` 合并运行时卫星信息 `configToDevices` 到 `satellite-config.configs.entry.devices.member`，并在 `EXTRA` 里返回动态配置映射。
    - `preDelete()` 收集卫星设备序列号，`postDelete()` 调用 `delete sslmgr-store satellite-info-revoke-certificate` 吊销证书；删除 Portal 还有证书吊销副作用。
    - 支持 templateOverride 和 multi-vsys/fetchAllVsys（只 vsys，不 shared）。
- 当前实现（本轮更新）：
  - 原生 `GlobalProtectPortalsPage`：专用；支持 portal-config 的 local-address、SSL profile、cert profile、client-auth 行、custom pages、log-success/fail/setting；保留 client-config/satellite 等未知节点。
  - 经典 `ClassicGlobalProtectPortalsPage`：专用，页签 general/authentication/agent/clientless/satellite/data 均已实现；general 支持名称、接口、IP 族/IPv4 地址、自定义页面与日志；authentication 支持 SSL/TLS 配置、证书配置与客户端认证表；agent/clientless/satellite 与原生共用模型；data 已支持 config-selection 的证书配置文件、Custom Checks（Mac/Windows 子页签、增删、回读与保存）；Local IP 下拉已接入接口 IP 候选；Generate Ticket 已实现弹窗与 op 调用；真机验证需门户已提交、配置 SSL/TLS 且至少有一个客户端认证配置（带 allow-list 的认证配置文件），验证成功返回 `B018-B4C9` 形式票据。
  - 新增 Clientless VPN（原生表单与经典 clientless 页签）：
    - 字段：hostname（可选 FQDN/IP，最多 255，正则限制）、security-zone（可选，候选来自当前 vsys 的 zone）、dns-proxy（启用时必填，候选合并 network/dns-proxy 与 vsys/dns-proxy 条目）、login-lifetime union（hours 1–24 / minutes 60–1440，留空使用默认 3 小时）、inactivity-logout union（minutes 5–1440 / hours 1–24，留空使用默认 30 分钟）、max-user（可选 1–30000）、rewrite-exclude-domain-list（可选高级排除域名列表，最多 200 条、每条最多 256 字符，可 `*` 开头）。
    - 语义：字段全部留空且原节点无隐藏高级字段时移除 clientless-vpn；若原节点含 crypto-settings/apps-to-user-mapping/proxy-server-setting 等未展示字段，则保留节点并保留这些字段；启用时校验 DNS Proxy 存在且安全区域存在。保存时只替换本页管理的字段，不破坏未展示的高级节点。排除域名列表使用 `<member>` 数组，校验非空、长度、数量与重复（不区分大小写）。
    - 加载：当前 vsys zone 列表、共享与 vsys DNS Proxy 对象列表；候选为空时页面提示先创建 DNS Proxy。
    - E2E：.94 上通过临时证书/SSL/TLS 配置、临时 zone、临时共享 DNS Proxy 验证原生与经典创建、必填错误（清空 DNS Proxy）、保存 XML（hostname/zone/dns-proxy/login-lifetime/inactivity-logout/max-user/rewrite-exclude-domain-list）、再次打开回读与删除；排除域名 `example.com` 与 `*.example.org` 在 XML 与回读中均正确；所有临时对象均已清理。
  - 新增 Satellite 根 CA 与客户端证书（本轮补充）：
    - `satellite-config.root-ca`：从共享证书列表选择受信任根 CA，成员写入 `<member>`；最多 200 条、每条最多 255 字符，校验引用存在、重复。
    - `satellite-config.client-certificate`：支持 Local 与 SCEP。Local 含签发证书（共享证书候选，可选）、OCSP 响应器、证书有效期 7–365 天（默认 7）、续订周期 3–30 天（默认 3）；SCEP 含 SCEP 地址（必填）与续订周期 3–30 天。
    - 语义：字段全部为空且无隐藏节点时移除 satellite-config；未展示的 `configs` 等高级字段保留；清除受管字段但仍有隐藏字段时保留节点与隐藏字段。
    - 原生页面新增 GlobalProtect Satellite 表单；经典 Satellite 页签从占位改为实际表单。E2E（.94）用临时 CA 证书验证原生与经典：根 CA、签发证书、有效期 30 天、续订 5 天保存后 XML 正确；有效期 6 天时前端拦截；回读与删除通过；临时证书/SSL/接口已清理。
  - 新增 Satellite 配置列表（本轮补充）：
    - `satellite-config.configs.entry`：名称（≤31）、刷新间隔（1–48 小时，默认 24）、源用户数组、设备序列号数组（大写十六进制、≤63）、网关列表（≤25）。
    - 每个网关含名称（≤255）、地址类型 FQDN/IPv4/IPv6 与地址、优先级（1–25）、IPv6 优先布尔值；地址按类型校验（FQDN 字符集、IPv4/IPv6 合法性），校验重名与重复配置名。
    - 原生与经典均支持多配置/多网关增删；仅配置 satellite configs 时不再自动生成空的 client-certificate；未展示的其他卫星节点仍保留。
    - E2E（.94）：配置 `satcfg1`（源用户 any/user1、设备 AABBCCDD、网关 gw1 FQDN gw.example.com）验证优先级 0 拦截、修正后 XML/回读与删除；原生/经典均通过；临时证书/SSL/接口已清理。
  - 新增 Agent（Client Config）根 CA 与覆盖密钥（本轮补充）：
    - `client-config.root-ca.entry`：证书名称 + `install-in-cert-store`；原生表格与经典 Agent 页签均可添加/删除；证书来自共享证书候选，校验存在、重复与长度。
    - `client-config.agent-user-override-key`：设备读取时返回加密值。页面不直接回显该密文，而是显示“已设置（加密）；留空保持不变”；输入新的 1–4 字符可替换，或勾选“清除现有覆盖密钥”显式清除。保存时未输入新值且未清除则保留原密文节点，避免重复加密；输入新值则替换。校验新值最多 4 个字符。
    - 本轮新增 `client-config.configs`（原生与经典）：每个客户端配置可编辑名称（≤31 字符）、保存凭据策略（0/1/2/3）、Portal/Internal Gateway/Auto Discovery/Manual Only 2FA、源用户（逗号分隔，≤1023 字符/项）、证书配置文件；保存时重建 `configs` 受管字段，保留 os/source-address/authentication-override/client-certificate/custom-checks 等未建模字段；名称必填且不可重复。
    - E2E（.94）：创建门户（临时证书/SSL/接口），添加客户端配置 cfg1（凭据保存 1、Portal 2FA 开、源用户 any）；验证 XML 中 configs 与 2FA 节点、再次打开回读；临时门户/证书/SSL/接口清理。经典模式同样验证。
    - `client-config.configs` 其余未展示字段保留；字段全部为空且无隐藏字段时移除 client-config。
    - 原生与经典 E2E 均验证：临时 CA 证书根 CA、覆盖密钥保存；读取时输入框为空并提示已设置；未修改再次保存后密文保持不变；勾选清除后密钥节点移除而根 CA 保留；删除门户与临时对象清理。
    - 同时修复门户编辑的既有缺陷：`custom-login-page`/`custom-home-page` 为必填且有默认值 `factory-default`，此前空值会被移除，导致再次编辑保存被设备拒绝；现读取回退与保存兜底均写入 `factory-default`。
  - 仍缺：client-config.configs 的 os/source-address/authentication-override/client-certificate/custom-checks 等高级字段；Clientless 的 crypto-settings、apps-to-user-mapping、proxy-server-setting 编辑（保留）；`<$>` 包装清理；卫星设备合并；删除时证书吊销；location/shared 语义。
- 建议（P1）：继续补 client-config/satellite-config 的图形化编辑；补 Clientless 高级字段与应用映射；保存时执行 `<$>` 清理；删除时执行证书吊销；补多 VSYS/模板覆盖语义；与后端 satellite 运行态同步。

### 15.2 Gateways（`network/global-protect/gateways`）

- 证据：`php/network/GlobalProtectGateway.php`、`js/pan/network/gp/GlobalProtectGatewaysViewer.js`、`GlobalProtectGatewayCustomSave.js`、`GlobalProtectGatewayRenderer.js`、`GlobalProtectUtil.js`、`GlobalProtectGatewayInheritedSettigns.html.php`。
- XPath/双对象：
  - vsys 端：`/config/devices/entry/.../vsys/entry[@name]/global-protect/global-protect-gateway/entry`。
  - network 端隧道绑定：`/network/tunnel/global-protect-gateway/entry`（`remote-user-tunnel` 引用）。
  - satellite/site-to-site：`/network/tunnel/global-protect-site-to-site/entry`（`satellite-tunnel` 引用）。
- 真实读取（PHP `get()`）：分别读取 network gateway、site-to-site、vsys gateways/所有 vsys，按 `remote-user-tunnel`/`satellite-tunnel` 把 network/site-to-site 映射到 vsys 记录，组成 `__gwNet`/`__gwSite2Site`/`__gwVsys` 与 `alias`。
- 真实保存（`GlobalProtectGatewayCustomSave.js`）：
  - 强制 `roles.entry[0].@name = 'default'`；清除 `@src`/`@ptpl`；处理 template stack 的 tunnel-interface 回填。
  - 若 `tunnel-mode=yes`：删除 vsys 本地 `local-address.ip`；对 interface 为空则删 local-address；network 的 `local-address.ip` 为空则删；按条件在 network/site-to-site 之间互相复制 local-address。
  - 自动清理可选字段：`hip-notification` 空数组删除、remote-user-tunnel-configs 空/无 IP pool 删除、DNS server 空值删除、authentication-override 空 cookie cert 删除、认证覆盖字段按时写入/清理、`security-restrictions` 空配置删除、IPv6 netmask 空删除、IPSec third-party-client 按条件删除、`max-user` 空删除。
  - 构建 vsys 对象：`remote-user-tunnel` 取自 `__gwNet.tunnel-interface`（tunnel mode 且存在时）；`satellite-tunnel` 取自 `__gwSite2Site.tunnel-interface`；否则删除对应字段。
  - network 绑定命名：新对象 `<vId>-N` / site-to-site 新对象 `<vId>-S`；已有记录沿用原名；未选择 tunnel interface 时把旧名称放入 `oldTunnelModeRec`，PHP 根据 `deleteInfo` 删除旧 network/site-to-site（“关闭 tunnel mode”场景）。
  - `tunnel-mode` 关闭时：删除 `__gwNet`/`__gwSite2Site`，仅保存 vsys；PHP `setNetwork`/`setSiteToSite` 会根据 `deleteInfo` 清理旧网络对象。
  - 双写与回滚（PHP `set()`）：先写 network `nData`，再写 site-to-site `sData`，最后写 vsys `vData`；若 vsys 失败且 network 已被创建/更新，会删除对应 network 和 site-to-site 记录并返回失败（`setVsys()` 的 `networkCreated` 分支）。
  - 删除（PHP `delete()`）：先删 vsys，再按 `secondKey` 删 network gateway，再按 `thirdKey` 删 site-to-site；vsys 删除失败则不会删 network。当前原生/经典删除只删 vsys，会遗留 network/site-to-site。
  - `remote-user-tunnel-configs` 的 `client/IPSec` 选项：`isTunnelMode` 判定、`isIPSecEnabled`、`SecurityOperationalMode` 等条件会清理 `third-party-client`。
- 字段/默认（vsys 端）：`name`（31，字母开头）、`remote-user-tunnel`、`remote-user-tunnel-configs`、`ssl-tls-service-profile`、`client-auth`（array）、`certificate-profile`、`satellite-tunnel`、`tunnel-mode`、`local-address`、`security-restrictions`、`block-quarantined-devices` 默认 yes、`roles`（max-count 1，默认 role name default）、`gp-gw-dhcp`、`hip-notification`、`log-success` 默认 no、`log-fail` 默认 yes、`log-setting`。
  - network 侧 GP gateway 具有与 tunnel 模式相关的字段（tunnel-interface、local-address、ipsec、max-user 等；见 schema/自定义保存）。site-to-site 侧与 gateway 共享结构并额外有 `client.ipsec-crypto-profile`、`valid-networks` 等（Custom Save 有清理）。
- 当前实现（本轮更新）：
  - 原生 `GlobalProtectGatewaysPage` 与经典 `ClassicGlobalProtectGatewaysPage` 共用 `GatewayEditor`、读取、保存与高级字段校验。
  - 既有能力：name、local interface/family/IP、SSL/TLS 服务配置、证书配置文件、客户端认证表、远程用户隧道配置表、日志设置、block-quarantined-devices、remote-user-tunnel；当远程用户隧道没有绑定且选择了隧道接口时，在 `/network/tunnel/global-protect-gateway` 创建/复用绑定（名称=网关名切片 33，local-address.interface=本网关本地接口）。
  - 新增角色/Session：
    - 保存时总是维护 `<roles><entry name="default">`，保留角色条目中未展示的字段（如 `client-max-bandwidth`）。
    - `login-lifetime` union：支持 days（1–30）/hours（2–720）/minutes（120–43200）单位与数值，回读取实际子节点。
    - `inactivity-logout`（可选 5–43200 分钟）、`lifetime-notify-prior` 与 `inactivity-notify-prior`（0–60 分钟）、三类通知消息（各最多 127 字符）、`admin-logout-notify`。
  - 新增安全限制：
    - `disallow-automatic-restoration`。
    - `source-ip-enforcement`：enable 与 `default` / `custom` 模式；实测设备要求 custom 下同时提供 `source-ipv4-netmask`（0–32）与 `source-ipv6-netmask`（0–128），已作为必填校验；自定义/默认节点直接写在 `source-ip-enforcement` 下（`<custom>...</custom>` 或 `<default/>`）。
    - 关闭源 IP 强制时移除 source-ip-enforcement；安全限制节点无内容时移除；保留未知子节点。
  - 新增 GP DHCP：
    - `gp-gw-dhcp.entry` 的 `enable-dhcp`、`dhcp-timeout`（1–120，默认 5）、`retry-times`（0–5，默认 0）。
    - 启用时写入并校验；关闭时若原节点已存在则保留并写入 `enable-dhcp=no`，避免丢失隐藏字段；不存在则不创建。
  - 修正 `block-quarantined-devices`：新建默认值改为 yes，读取缺失时回退 yes；保存写入 yes/no。
  - 高级字段校验抽为共享 `validateGatewayAdvanced`，原生与经典页调用同一规则；E2E 均验证非法登录有效期错误、修正后保存、XML 与再次打开回读。
  - 测试说明：.94 初始无证书/SSL 配置；实测直接 edit 网关条目要求 `ssl-tls-service-profile`。E2E 通过 `op` 生成临时自签 CA 证书、创建临时 SSL/TLS 服务配置完成验证，均已在 finally 清理；设备复核无网关/隧道/接口/证书/SSL 残留。
  - 隧道模式与 SSL 配置（本轮补充）：
    - 网关 `ssl-tls-service-profile` 为必填，原生与经典保存前均校验；未设置时提示选择配置（设备对编辑网关要求该字段）。
    - `tunnel-mode` 为必填布尔字段，原生与经典均提供“启用隧道模式”复选框；关闭时自动清空远程用户隧道与卫星隧道并在保存时移除 `remote-user-tunnel`/`satellite-tunnel`；开启时至少选择远程用户隧道或卫星隧道，保存前校验。
    - 原生/经典 E2E 已验证：开启隧道模式并选择 `tunnel.10` 保存后，在 `/network/tunnel/global-protect-gateway` 创建绑定（`tunnel-interface`、`local-address.interface`）；关闭隧道模式保存后，网关写入 `tunnel-mode=no`、移除 `remote-user-tunnel` 且删除对应网络绑定；再次开启并选择隧道时重新创建绑定；删除网关时同步删除对应网络绑定。两端均通过。
    - `ensureGatewayNetworkBinding` 会在已存在绑定但本地接口不同时更新绑定的 `local-address.interface`；`cleanupGatewayNetworkBindings` 会检查其他网关是否仍引用旧隧道，避免误删共享绑定；旧绑定清理失败时以错误提示告知，不回滚已保存网关。
  - X-Auth 组密码确认与卫星隧道开关（本轮补充）：
    - 经典 Tunnel Settings 增加 Confirm Group Password；输入新组密码时必须与确认一致，留空保持已有加密密码；仅在启用 X-Auth 且输入新密码时校验；E2E 验证不一致提示。
    - 经典 Satellite 页签增加 Tunnel Configuration 复选框；勾选后自动选择首个可用隧道并启用站点客户端字段，取消清空卫星隧道；E2E 验证开关与隧道接口联动。
  - 卫星隧道 / site-to-site 绑定（本轮补充）：
    - 网关新增 `satellite-tunnel` 字段；原生“卫星隧道”选择框与经典 Agent 页“卫星隧道”选择框均可编辑，隧道模式下可选，关闭隧道模式时自动清空并移除节点。
    - 保存时通过 `ensureGatewaySiteToSiteBinding` 创建或复用 `/network/tunnel/global-protect-site-to-site` 绑定（写入 `tunnel-interface` 与 `local-address.interface`，已有绑定但本地接口不同则更新）；网关删除、清除卫星隧道或更换隧道时清理不再被引用的旧绑定，并检查其他网关是否仍引用。
    - 绑定命名遵循真实规则：新建网络绑定 `<网关名>-N`，site-to-site 绑定 `<网关名>-S`；已有绑定按隧道接口复用其原名称。实测发现两端使用同一名称会被设备拒绝（`... is already in use`），修正后通过。
    - 原生与经典 E2E 均验证：开启隧道模式但不选隧道时提示；同时选择远程用户隧道 `tunnel.10` 与卫星隧道 `tunnel.11` 保存后生成 `-N`/`-S` 两个绑定；回读字段；清空卫星隧道后移除 `satellite-tunnel` 与 `-S` 绑定而保留 `-N`；重新设置后重建；删除网关后两个绑定均清理。临时证书/SSL/隧道/接口均已清理。
  - HIP 通知（本轮补充）：
    - 读取 `/vsys/entry[@name='<vsys>']/profiles/hip-profiles` 条目作为 HIP 配置文件候选；原生与经典均支持添加/删除 HIP 通知。
    - 每条通知包含 HIP 配置文件引用、匹配/不匹配通知显示方式（系统托盘气泡/弹出消息）、匹配/不匹配消息，以及仅匹配消息的“包含移动应用列表”。
    - 校验：HIP 配置文件必填、必须存在于设备候选列表、名称 1–31 且仅字母数字点下划线短横线、同一配置文件不可重复使用；消息各最多 10239 字符。
    - 保存时按行重建 `hip-notification` 节点；无通知时移除该节点。通知使用默认显示方式且无消息时省略对应 match-message/not-match-message 节点；原生与经典 E2E 已验证添加、引用校验、XML、回读，均通过。
  - site-to-site 客户端配置（本轮补充）：
    - 原生在网关表单、经典在“卫星”页签提供站点到站点客户端字段：配置刷新间隔（1–48 小时，默认 2）、IP 地址池（CIDR/范围列表）、继承源（动态接口，设备要求必填）、主/备用 DNS、继承 DNS 后缀、DNS 后缀列表、拆分隧道访问路由、隧道监控（启用/目标 IPv4/IPv6/监控配置文件）、IPSec 加密配置文件、接受发布路由、允许的子网、反重放、复制 TOS。
    - 保存时由 `applySiteClient` 写入对应 `/network/tunnel/global-protect-site-to-site/entry` 的 `client` 节点；`readSiteClient` 在打开网关时按 `satellite-tunnel` 匹配绑定并回填；切换卫星隧道时同步切换站点客户端字段；创建/复用 `-S` 绑定时保留未建模字段。
    - 校验：刷新间隔 1–48；IP 池/拆分路由/允许子网格式；继承源必填且需存在（实测静态接口会被设备拒绝，应选 DHCP/PPPoE 动态接口）；DNS/监控目标 IP 格式；IPSec crypto profile 与隧道监控 profile 引用存在。
    - E2E（.94）原生/经典均验证：临时证书/SSL、以太网、DHCP 动态接口与两个隧道接口；创建网关并填写站点客户端字段；刷新间隔 0 拦截；保存后 `-S` 绑定中 `client` 各字段正确；再次打开回读；删除网关并清理绑定、证书、SSL、接口。
  - network 侧网关绑定（本轮补充）：
    - 原生与经典均可在选择远程用户隧道后编辑：最大用户数（1–65535，可选）、启用 IPSec、GlobalProtect IPSec 加密配置文件、客户端 IP 地址池（CIDR/范围列表）。
    - 打开网关时按 `remote-user-tunnel` 匹配 `/network/tunnel/global-protect-gateway` 绑定并回填；切换远程用户隧道时同步字段；保存时由 `applyNetworkBinding` 写入绑定并保留 `third-party-client` 等未建模字段；`-N` 绑定创建/复用时同样写入。
    - 校验：最大用户数范围、IP 地址池格式、IPSec crypto profile 引用存在；IPSec 默认开启，crypto profile 默认 `default`。
    - E2E（.94）原生/经典均验证：临时证书/SSL/以太网/隧道接口；创建网关并填写最大用户数 100、IP 池、默认 GP IPSec crypto；最大用户数 0 拦截；保存后 `-N` 绑定 `max-user`、`ipsec.enable=yes`、`ipsec-crypto-profile=default`、`ip-pool` 正确；再次打开回读；删除网关并清理绑定、证书、SSL、接口。
  - network 侧 X-Auth / Third-Party IPSec Client（本轮补充）：
    - 原生与经典均可在 network 设置中启用 X-Auth、填写组名称与组密码、设置重密钥时跳过认证（默认 yes）。
    - 组密码不回显；算法/字段未变化且输入留空时保留设备上的加密密文，输入新密码时替换。读取绑定后以“已设置（加密）；留空保持不变”提示。
    - 启用时校验组名称与密码必填、长度 ≤255；关闭时保留已有字段，不强制清空。
    - 保存时写入 `ipsec.third-party-client.enable/group-name/group-password/rekey-noauth`，保留 `ipsec` 下其他未建模字段。
    - E2E（.94）原生/经典均验证：启用 X-Auth 但未填组名称时拦截；填写组名称与密码、关闭重密钥认证后保存；验证绑定中 `third-party-client` 各字段与密文；再次打开回读组名称、密码占位提示与 rekey 状态；删除网关并清理绑定、证书、SSL、接口。
    - 设备对 `ssl` 节点（`server-port`）返回 `ssl unexpected here`，当前 schema 虽有但设备不接受，暂未启用。
  - 仍缺：site-to-site 绑定的其余高级字段、network 侧 `ssl`（设备不支持）、保存失败后的跨对象回滚；安全限制/角色的其余字段（client-max-bandwidth 为 disabled）。
  - `gp-gw-dhcp.gp-dhcp-server` 列表实测：.94 上分别以 vsys/shared 的 clientless-app 与 clientless-app-group 名称作为成员，设备均返回 `... is not a valid reference`；已回退该字段，待确认设备支持的对象类型后再补。
- 当前经典 `ClassicGlobalProtectGatewaysPage`：与原生共用读取/保存/校验；General、Authentication、Agent、Satellite 页签均已有实际字段；Agent 已加入真实 7 个横向子页签（Tunnel Settings / Client Settings / Client IP Pool / Network Services / Connection Settings / Video Traffic / HIP Notification）；Client Settings 的远程用户隧道配置已支持 Authentication Override、Source Address、Retrieve Framed IP Address、Authentication Server IP Pool 与 Split Tunneling Access/Exclude Route、Include/Exclude Applications/Domains，Tunnel Settings 在未启用隧道时仍显示禁用字段；Network Services 已支持继承来源、DNS/WINS、DNS 后缀与继承；Video Traffic 已支持排除视频流量与应用列表；Satellite 页签已按真实 3 个横向子页签（Tunnel Settings / Network Settings / Route Filter）组织站点到站点客户端配置，Tunnel Interface 选择器移至 Satellite > Tunnel Settings。双对象/`tunnel-mode` 与原生一致。
- 建议（P0）：实现真实双对象读取与保存：引入 vsys/network/site-to-site 三对象并合并展示；读取 `tunnel-mode`；保存时按 Custom Save 的清理/命名/同步/回滚/删除规则；补 `roles`（default）、`security-restrictions`、`hip-notification`、`gp-gw-dhcp`、site-to-site；修正 block-quarantined 默认 yes；删除时清理 network/site-to-site；增加失败回滚和确认。

### 15.3 MDM（`network/global-protect/mdm`）

- 证据：`php/network/GlobalProtectMDM.php`、`js/pan/network/gp/GlobalProtectMDMViewer.js`。
- XPath：`devices.entry.vsys.entry.global-protect.global-protect-mdm`；`fetchAllVsys`（不 shared）。
- 字段/默认：name、`disabled` 默认 no、`host`（255）、`port` 默认 5008（1–65535）、`root-ca.member`、`client-certificate`（255）。
- 真实页额外：`getExtraInfo()`（非 CMS）执行 `show><global-protect-mdm><statistics/></global-protect-mdm></show>`，按 `name--vsys` 映射 `connected` 状态到 `EXTRA`，列表显示连接状态；当前通用页未实现运行态状态（不属候选配置，但影响运维可见性）。
- 当前原生/经典：通用；字段静态可编辑，无 location/VSYS 范围切换（只当前 vsys scope）、无连接状态、无 refreshAfterSave。缺失为运维增强，配置字段基本齐全。
- 建议（P2）：显示/刷新连接状态，补多 VSYS/模板语义；确认 `disabled` 是否应在页面默认显示。

### 15.4 Clientless Apps（`network/global-protect/clientless-apps`）

- 证据：`php/network/GlobalProtectClientlessApp.php`、`js/pan/network/gp/GlobalProtectClientlessAppViewer.js`。
- XPath：`devices.entry.vsys.entry.global-protect.clientless-app`；真实 `fetchPath` 为 `shared + vsys`，默认单 vsys 时写入当前 vsys，列表显示 location（可 shared/vsys）。**因此真实作用域除 vsys 外还有 shared**，当前 scope 只有 vsys。
- 字段：name（31）、`application-home-url`（4095）、`description`（255）、`app-icon`（max 180000，字符串；真实字段是文件上传，扩展名 jpeg/png/jpg/gif/tif/tiff，`pan-customizefilefield`）。`application-home-url` 必填。
- 当前原生/经典：通用，可编辑四字段但 `app-icon` 是普通文本框，没有图片上传/类型/大小校验；无法选择 shared 位置。经典同样。
- 建议（P2）：实现 shared vsys location；文件上传/预览与扩展名/大小校验；与 App Group 的成员引用一致性。

### 15.5 Clientless App Groups（`network/global-protect/clientless-app-groups`）

- 证据：`php/network/GlobalProtectClientlessAppGroup.php`、`js/pan/network/gp/GlobalProtectClientlessAppGroupViewer.js`。
- XPath：`devices.entry.vsys.entry.global-protect.clientless-app-group`；真实 fetchPath `shared + vsys`；当前 scope 只有 vsys。
- 字段：name、`members.member` 有序数组，成员从 Clientless Apps 引用（真实 UI 有 addRemoteRecordAction / 顺序）。`@name` 与成员必填。
- 当前原生/经典：通用，可编辑 name/members 字符串数组但无 shared、无排序/引用跳转、无成员存在校验。
- 建议（P2）：补 shared、成员选择/排序与引用校验。

---

## 16. QoS（`network/qos`）

- 证据：`php/network/QoSInterface.php`、`QoSInterfaceDirect.php`、`js/pan/network/qos/QoSInterfaceViewer.js`、`QoSInterfaceFormViewer.js`、`QoSInterfaceTree.js`、`QoSStatMgr.js`、`QoSProfileViewer.js`。
- 真实结构：`Network > QoS` 是一个**树形网格**（interface 节点/组节点/成员节点），底层配置是 `devices.entry.network.qos.interface` 数组，但一行可能是虚拟组合行；`getQoSInterfaces()` 由 `QoSInterface.php` 解析后返回。真实页面有接口统计链接、只能删除 interface 节点、Add 通过接口选择/树。
- 字段/默认（QoS Interface）：
  - `@name`（物理接口名）、`enabled` 默认 yes、`interface-bandwidth.egress-max`（float，0–16000，默认 0）。
  - `regular-traffic`：`bandwidth.egress-guaranteed`（0–16000，默认 0）、`bandwidth.egress-max`（0–16000，默认 0）；`default-group.qos-profile`（默认组 profile）；`groups.entry`（每组 `@name` 及 members）。
    - `members.entry`：name、`qos-profile`、`match.local-address.interface`（源接口）、`match.local-address.address.member`（源子网）。
  - `tunnel-traffic`：`bandwidth.egress-guaranteed/max`、`default-group.per-tunnel-qos-profile`、`groups.entry`；members 以 `name` 表示 tunnel interface，并引用 `qos-profile`。
  - 真实表单分三个 tab：Physical Interface、Clear Text Traffic、Tunneled Traffic。
- 当前原生/经典：均通用。通用页虽然能编辑 XML 字段，但缺少树形父/子语义、接口选择、QoS 组/成员的行内编辑、默认组 profile 关系、统计链接；`regular-traffic` 是 schema required sequence，但通用页不能强制；实现/删除子节点的语义与 PHP 的树形查看器不一致。
- 建议（P1）：实现专用树/QoS 表单（至少三层：interface → traffic → group/members），接口候选来自已配置接口；保存时仅写对应子节点；删除只操作 interface 节点；显示默认/清文/隧道两组带宽与默认 profile；校验带宽 0–16000。

---

## 17. LLDP（`network/lldp`）

- 证据：`php/network/LLDP.php`、`js/pan/network/lldp/LLDPGeneralViewer.js`、`LLDPProfileViewer.js`、`LLDPViewer.js`、`LLDPStatusViewer.js`、`LLDPPeersViewer.js`。
- XPath：`devices.entry.network.lldp`（singleton sequence）。
- 真实 General 表单只显示 5 项：`enable` 默认 no、`transmit-interval` 默认 30（1–3600，秒）、`transmit-delay` 默认 2（1–600，秒）、`hold-time-multiple` 默认 4（1–100）、`notification-interval` 默认 5（1–3600）。
- 本地 schema 还有 `tx-credit-max`（默认 5，1–10）、`tx-fast-init`（默认 4，1–8）、`reinit-delay`（默认 2，1–10）、`msg-fast-tx`（默认 1，1–3600）；真实 General viewer 未引用它们（可能由运行期 schema/其他版本提供）。当前通用页会暴露这 4 项，需确认设备是否可写，避免“schema 有但 UI 不显示”的差异。
- `Network > LLDP` 的 Runtime Status/Peers 是运行态查看器（`LLDPRuntime.php`、`LLDPStatusViewer`/`LLDPPeersViewer`），不写候选配置。
- 当前原生/经典：通用，读取/编辑整个 lldp 节点。缺运行态 Status/Peers 集成；多于真实 UI 的 4 个字段。
- 建议（P2）：按真实 General 5 项呈现，其他字段作为高级/平台条件显示；补 Runtime 只读状态页。

---

## 18. Network Profiles

### 18.1 GlobalProtect IPSec Crypto（`.../gp-app-ipsec-crypto`）

- 真实证据：`php/network/GpAppIPSecCrypto.php`、`js/pan/network/GpAppIPSecCryptoProfileViewer.js`。
- XPath：`devices.entry.network.ike.crypto-profiles.global-protect-app-crypto-profiles`。
- 字段：name（31）、`encryption.member`（aes-128-cbc、aes-128-gcm、aes-256-gcm）、`authentication.member`（仅 sha1）；无其他。真实 viewer 主要展示 encryption/authentication。
- 当前原生/经典：通用；可编辑两数组并保留 schema 默认/枚举；无特殊保存。需求低；建议确保只允许 schema 枚举、至少各选一项、正确展示只读/隐藏默认。
- 建议（P2）：补选项必填/校验与经典专用小表单即可。

### 18.2 IKE Gateways（`.../ike-gateways`）

- 证据：`php/network/IKEGateway.php`、`js/pan/network/IKEGatewaysViewer.js`。
- XPath：`devices.entry.network.ike.gateway`。
- 字段/默认：
  - name（63，以字母开头）、`disabled` 默认 no、`ipv6` 默认 no、`comment`（1023）。
  - `peer-address` union：`ip`、`fqdn`、`dynamic`；真实 UI 三选一（IP/FQDN/Dynamic），FQDN 校验字符。
  - `local-address`：`interface`；`choice.ip` 或 `floating-ip`（多地址接口/HA 浮动地址；真实 UI 有选择）。当前原生/经典缺 `floating-ip` 编辑（保留）。
  - `peer-id`（type/id，matching exact/wildcard 默认 exact）、`local-id`（type/id）；真实 UI 可设置使用 Peer/Local ID 及类型。
  - `authentication` union：`pre-shared-key.key`（255）或 `certificate`（local-certificate、certificate-profile、use-management-as-source 默认 no、strict-validation-revocation 默认 no、allow-id-payload-mismatch 默认 no、certificate URL/HTTP?）。
  - `protocol.version` 默认 ikev1（ikev1/ikev2/ikev2-preferred）。
    - ikev1：`exchange-mode` 默认 auto（auto/main/aggressive）、`ike-crypto-profile` 默认 default、`dpd`（enable 默认 yes、interval 默认 5（2–100）、retry 默认 5（2–100））、`commit-bit`/`initial-contact`（schema disabled）。
    - ikev2：`ike-crypto-profile` 默认 default、`require-cookie` 默认 no、`send-peer-id` 默认 yes（disabled）、`dpd`（enable yes、interval 5）、`pq-ppk`（enabled、negotiation-mode、keys entry: keyID/secret/activate；PQ PPK，当前原生未实现）。
  - `protocol-common`：`nat-traversal.enable` 默认 no、keep-alive-interval 默认 20（10–3600）、udp-checksum-enable 默认 no、passive-mode 默认 no、fragmentation.enable 默认 no。
  - `peer-id` 的 type 为字符串（真实验证通常为 ipaddr/ufqdn/fqdn 等）；当前界面 mixin 有 IdType。
- 真实动态：version 控制 ikev1/ikev2 页签内容；ikev1 exchange mode；IKE crypto profile、DPD；Auth 方式 PSK/证书；local-id/peer-id 类型与值显示；本地地址选择 interface 时关联；peer FQDN/IP 类型。
- 当前原生 `IkeGatewaysPage`：
  - 专用，字段覆盖较广：name、disabled、comment、ipv6、peer IP/FQDN/dynamic、local interface/IP、SSL?（IKE 无），peer/local ID（type/value/matching）、PSK/证书（local cert/profile）、version、exchange mode、crypto profile（**只用一个 `cryptoProfile` 同时写 ikev1 与 ikev2 分支**，真实 UI 可分别设置）、NAT traversal（enable/keepalive/udp checksum）、passive、fragmentation、DPD（按版本共用字段）、auth mode。
  - 缺失/风险：`local-address.floating-ip` 无编辑入口，且 `applyEditor` 会 **`removeChildren(local,'floating-ip')`**，编辑已有浮动 IP 网关时会把该字段删掉；ikev1/ikev2 独立 crypto profile；证书高级字段（use-management-as-source、strict validation、allow-id-mismatch、HTTP certificate URL）；PQ PPK；ikev2 require-cookie/send-peer-id；peer/local ID 的类型真实枚举（当前用自定义 IdType，可能不是 schema 接受的全部/精确值）；DPD 的 ikev1 retry 与 ikev2 interval 语义不同（当前按 version 共用一套显示/写回，可能覆盖旧分支）；`protocol.ikev1.ike-crypto-profile` 与 `protocol.ikev2.ike-crypto-profile` 默认与切换清理；IKEv1 的 `commit-bit`/`initial-contact` 等 disabled 字段未暴露。
- 当前经典 `ClassicIkeGatewaysPage`：专用，覆盖与原生大致相同（含 dynamic、peer/local ID、PSK/证书、version、exchange mode、crypto profile、NAT、passive、fragmentation、DPD）；缺 floating-ip、证书高级、PPK、独立 profile；同样共用 profile。
- 建议（P1）：按真实版本分支保存，保留两套 IKE crypto profile；补 floating-ip 与证书高级；PQ PPK 按平台；DPD 区分 v1 retry/v2 interval；peer/local ID 用正确类型和字符校验；保存时清理版本切换后不再使用的 DPD/secret 字段（真实 UI saveMap）。

### 18.3 IPSec Crypto（`.../ipsec-crypto`）

- 证据：`php/network/IPSecCrypto.php`、`js/pan/network/IPSecCryptoProfileViewer.js`、`CryptoProfilesPage.tsx`。
- XPath：`devices.entry.network.ike.crypto-profiles.ipsec-crypto-profiles`。
- 字段/默认：
  - name（31，以字母开头）。
  - `choice.esp`/`ah`：ESP 分支 `encryption.member`（3des/aes-128-cbc/aes-192-cbc/aes-256-cbc/aes-128-gcm/aes-256-gcm/null）、`authentication.member`（schema type string，UI 选项通常 md5/sha1/sha256/sha384/sha512/none）；AH 分支 `authentication`（md5/sha1/sha256/sha384/sha512，**无 none**）。
  - `dh-group` 默认 group2（no-pfs/group1/2/5/14/15/16/19/20/21）；`lifetime` union 默认 hours；`lifesize` union 默认 mb（kb/mb/gb/tb）。
- 当前原生 `CryptoProfilesPage`（`IpsecCryptoProfilesPage`）：专用，模式 ESP/AH、加密多选、认证多选、DH、lifetime、lifesize；字段较完整。潜在问题：AH 模式下仍使用同一认证选项表，可能允许选择 `none`（真实 AH 不允许），需按模式限制；lifetime 范围 `seconds 180–65535 / minutes 3–65535 / hours 1–65535 / days 1–365`（当前 LIFETIME_LIMITS 是界面自定义，需与设备校验确认）。
- 当前经典：通用。`lifetime`、`lifesize` 是 union，通用页会同时显示多个 unit 分支而无法保证互斥；当前原生未使用 schema 的 union 显示。
- 建议（P2）：修正 AH 认证选项、原生校验；经典至少将 union 改成互斥控件或引导到原生专用页。

### 18.4 IKE Crypto（`.../ike-crypto`）

- 证据：`php/network/IKECrypto.php`、`js/pan/network/IKECryptoProfileViewer.js`、`CryptoProfilesPage.tsx`。
- XPath：`devices.entry.network.ike.crypto-profiles.ike-crypto-profiles`。
- 字段/默认：
  - name；`encryption` 多选（3des/aes-128-cbc/aes-192-cbc/aes-256-cbc/aes-128-gcm/aes-256-gcm）、`hash` 多选（non-auth/md5/sha1/sha256/sha384/sha512）、`dh-group` 多选（group1/2/5/14/15/16/19/20/21）；`lifetime` union 默认 hours；`authentication-multiple` 默认 0（max 50）。
- 当前原生：专用 `CryptoProfilesPage`；覆盖完整枚举、lifetime、authentication-multiple。潜在遗漏：`hash=non-auth` 仅应与 GCM 组合；当前只校验至少一个 hash，未做 GCM-only 组合校验；`dh-group` 默认选中 group2，与真实默认可能不同（schema 无 default）；当前默认值含 `encryption aes-128-cbc`, `hash sha1`, `dhGroups group2`，需核对真实设备建议默认。
- 当前经典：通用，union lifetime 互斥问题、无上述组合校验。
- 建议（P2）：补 GCM non-auth 组合校验；统一默认策略；经典考虑复用原生 Crypto 页。

### 18.5 Tunnel Monitor（`.../tunnel-monitor`）

- 证据：`php/network/MonitorProfile.php`、`js/pan/network/MonitorProfileViewer.js`。
- XPath：`devices.entry.network.profiles.monitor-profile`。
- 字段/默认：name（31）、`interval` 默认 3（2–100 秒）、`threshold` 默认 5（2–10 次）、`action` 默认 wait-recover（可选 wait-recover/fail-over）。真实 UI 只有这四项。
- 原生 `TunnelMonitorProfilesPage` / 经典 `ClassicMonitorProfilePage`：字段、范围、默认、action 选项均覆盖；原生有“Web UI”badge。建议核对 `action` 的这类 profile 是否会被 IPSec tunnel monitor 更新/删除引用（真实没有额外保存清理证据）。
- 建议（P2）：基本完成；补与 IPSec tunnel/path-monitor 引用关系提示与删除前检查即可。

### 18.6 Interface Mgmt（`.../interface-mgmt`）

- 证据：`php/network/InterfaceMgmt.php`、`js/pan/network/InterfaceMgmtProfileViewer.js`、`docs/webui-graphical-pages.md` 的实现记录。
- XPath：`devices.entry.network.profiles.interface-management-profile`。
- 字段：name（31）、`http`、`https`、`telnet`、`ssh`、`ping`、`snmp`、`http-ocsp`、`response-pages` 默认 no、`userid-service` 默认 no、`userid-syslog-listener-ssl` 默认 no、`userid-syslog-listener-udp` 默认 no、`permitted-ip.entry`（IPv4/IPv6 地址/前缀）。
  - 真实 `isSecureOperationalMode()` 时：Administrative 仅 HTTPS/SSH；Network 隐藏 `userid-syslog-listener-udp`、不显示 HTTP/Telnet；当前通用页未实现该平台条件。
  - `permitted-ip` 真实 UI 校验示例包含 IPv4/IPv6 单地址或前缀；当前通用页只有字符串，不校验。
  - 真实 `InterfaceFormViewer` 在选择管理 profile 时会警告暴露 admin services。
- 当前原生：通用，字段静态可编辑，缺平台条件/地址校验；当前经典：`ClassicInterfaceMgmtProfilePage` 专用，字段覆盖全，但仍未条件隐藏 secure operational 模式/未实现地址格式校验（从代码看）。建议（P2）：补平台条件、permitted-ip 校验和安全警示。

### 18.7 Zone Protection（`.../zone-protection`）

- 证据：`php/network/ZoneProtection.php`、`js/pan/network/ZoneProtectionProfileViewer.js`。
- XPath：`devices.entry.network.profiles.zone-protection-profile`。
- 字段族（schema 35 个顶层字段 + 嵌套）：description、scan（与 scan-white-list 条目）、flood（tcp-syn/udp/icmp/icmpv6/other-ip/sctp-init，每个有 red/activate/max 速率等）、IPv6 filtering（routing-header 0/1/3/4-252/253/254/255、ipv4-compatible-address）、`tcp-reject-non-syn`、`strip-mptcp-option`、`asymmetric-path`（默认 global）、多项 discard-*（IP spoof/fragment/ICMP/源路由/timestamp/record-route/security/stream-id/unknown/malformed/overlapping TCP）、`strict-ip-check`、`remove-tcp-timestamp`、`discard-tcp-split-handshake`、`discard-tcp-syn-with-data` 默认 yes、`sctp-*`、`net-inspection`（predefined/custom rule 与复杂 signature 条件树）、`reconnaissance`/`source-address-exclusion`、`protocol-protection` 等。
- 真实 UI 的关键不是字段名，而是：Flood 各类型的 Alarm/Activate/Max rate（connections/sec）计算与校验、L3/L4 header inspection custom rules（condition tree / operator union）、Protocol protection 的按协议字段、IPv6 filtering 隐藏/禁用分支、SCTP 平台开关、预定义/自定义规则互斥、操作失败/校验弹窗等。通用页只呈现 schema 表单，union `scan.action`/`signature` 等不会互斥，复杂条件树无法友好编辑，且没有速率/阈值交叉校验。
- 当前原生/经典：均通用；字段存在但 UI/语义远不完整。危险点：通用页 union 同时显示条件分支，保存可能产生多个 action/多个上下文；`scan.entry.action` union 等。
- 建议（P1）：至少补齐常用部分（scan/flood/recon/基本 discard 开关）的专用表单；将 L3/L4 header inspection 延后为高级功能；保存前做 union 清理与出厂校验。

### 18.8 QoS Profile（`.../qos-profile`）

- 证据：`php/network/QoSProfile.php`、`js/pan/network/qos/QoSProfileViewer.js`、`QoSProfileFormViewer.js`。
- XPath：`devices.entry.network.qos.profile`。
- 字段/默认：
  - name（31，字母开头）、`aggregate-bandwidth.egress-max` 默认 0（0–16000）、`egress-guaranteed` 默认 0（0–16000）。
  - `class-bandwidth-type` union 默认 mbps，可选 mbps/percentage：
    - 每类（entries，真实 UI 帮助提示 class 4 为默认 class）name（traffic class）、priority enum（real-time/high/medium/low）、`class-bandwidth.egress-max`/`egress-guaranteed`（Mbps 或百分比，UI 单位会随类型变化）、`round-trip-time`（0–1000 ms，默认 20，schema disabled=yes）。
    - 真实 UI 在 mbps 与 percentage 之间切换，class 数量/名称/值随类型变化。
- 原生/经典：均通用；`class-bandwidth-type` union 不互斥；class entry 名（class1..class8/class4 默认）需真实约束；`round-trip-time` disabled 仍会显示；`egress` 范围、百分比总和/优先级校验缺失。
- 建议（P1）：做专用 QoS Profile 表单，按 mbps/percentage 切换，固定 class 列表、默认 class4、带宽总和/百分比校验。

### 18.9 LLDP Profile（`.../lldp-profile`）

- 证据：`php/network/LLDPProfile.php`、`js/pan/network/lldp/LLDPProfileViewer.js`。
- XPath：`devices.entry.network.profiles.lldp-profile`。
- 字段/默认：name（31）、`mode` 默认 transmit-receive（transmit-receive/transmit-only/receive-only）、`snmp-syslog-notification` 默认 no、`option-tlvs.port-description/system-name/system-description/system-capabilities`（bool，默认 no/空）、`option-tlvs.management-address.enabled`（bool）、`.iplist.entry`：name、interface、`choice`（IPv4/IPv6）、ipv4/ipv6（地址对象或 IP，候选随 interface 过滤）。
- 真实动态：`management-address.iplist` 的 IP 候选依赖挂载 interface，切换 interface 清空 IP；`choice` 决定 ipv4/ipv6 字段；management-address 启用与 iplist 联动；在 LLDP Profile 页的 TLV 入选项有列顺序；真实 `LLDPProfileViewer` 对 ipv4 使用 `zconfig.permanentFilter(type==='ip')`、ipv6 用 `type==='address'`，并清除随接口变化的值。
- 当前原生：通用，可编辑所有 schema；缺接口/IP 候选联动、地址对象过滤、TLV 分组/校验；`ReadSchema` 为 network profile，通用页能保存但体验/校验弱。当前经典 `ClassicLldpProfilePage`：专用，覆盖 name/mode/snmp/tlvs/management-address/地址列表（从代码看含 interface/地址选择）；需核对地址类型/IP 版本选择及候选刷新是否完整。
- 建议（P2）：优先让原生选择经典专用页或复用其逻辑；补 management-address 的接口/地址对象联动。

### 18.10 BFD Profile（`.../bfd-profile`）

- 证据：`php/network/BFDProfile.php`、`js/pan/network/BFDProfileViewer.js`。
- XPath：`devices.entry.network.profiles.bfd-profile`。
- 字段：name（31）、`mode` active/passive（默认 active）、`min-tx-interval` 1000、`min-rx-interval` 1000、`detection-multiplier` 3、`hold-time` 0、`multihop.min-received-ttl`（1–254）；无默认 min-ttl。真实 `BFDProfileViewer` 依赖平台支持性（`isSupportedPlatform`：Osprey/Hawk/Condor/PhoenixVM/PanoramaVM 等），字段可能不显示。
- 当前原生：通用；可编辑所有字段，但没有平台支持性判断；默认值不写入/UI 不显示（原生其他 BFD 专用页有默认 254/64 不一致）。
- 当前经典：`ClassicBfdProfilePage` 专用，字段覆盖完整，默认 minTtl 64；需与平台/真实默认统一。
- 建议（P2）：原生复用 BFD 专用表单；按平台隐藏；不要硬编码 min-received-ttl 默认；校验范围。

---

## 19. SD-WAN Interface Profile（`network/sdwan-interface-profile`）

- 证据：`php/network/SDWANInterfaceProfile.php`、`js/pan/network/SDWANInterfaceProfileViewer.js`、`NetworkDirect.php` 的 license gating。
- XPath：`devices.entry.vsys.entry.sdwan-interface-profile`；真实 `fetchAllVsys`、`fetchAllSg`、`fetchPath shared+vsys+device-template`，支持 shared/vsys；当前 scope 只有 vsys。
- 字段/默认：
  - name（31，字母开头）、`location`（shared/vsys）、`link-tag`（127；真实 `assignLinkTag` 用于选择 SD-WAN link tag）、`comment`（1023）、`link-type` 默认 Ethernet（枚举 ADSL/DSL、Cablemodem、Ethernet、Fiber、LTE/3G/4G/5G、MPLS、Microwave/Radio、Satellite、WiFi、Private1/2 等）、`maximum-download`/`maximum-upload`（0–100000 Mbps）、`error-correction` 默认 no、`vpn-data-tunnel-support` 默认 yes、`vpn-failover-metric` 默认 10（1–65535）、`path-monitoring` 默认 Aggressive（Aggressive/Relaxed）、`probe-frequency` 默认 5（1–5 次/秒）、`probe-idle-time` 默认 60（1–86400 秒）、`failback-hold-time` 默认 120（20–120 秒）。
  - 真实动态：
    - `link-type` 变化：LTE/3G/4G/5G 或 Satellite 时 `path-monitoring` 自动设为 Relaxed，其余为 Aggressive；`path-monitoring=Aggressive` 时 `probe-idle-time` 被 disable。
    - `showConfirmationOnOK`：若 `vpn-data-tunnel-support` 取消，警告所有关联接口的 zone 将被重命名为 zone-to-branch（hub）/zone-to-hub（branch）；在 Hub 模板且 link-type=MPLS/Microwave/Radio/Satellite 时警告 zone 自动改名并可能要求策略调整；可勾选不再提示，调用 `SDWANInterfaceProfile.setDisplaySDWANInterfaceProfileMsgPrefNo` 持久化 preference。
    - license：`recordForm.hideOK` 在未授权 SD-WAN 且非 CMS 时为 true；`Table`/页面字段也可能禁用。
    - 删除/引用：该 profile 被接口 `layer3.sdwan-link-settings.sdwan-interface-profile` 引用；删除/改名可能影响接口（真实 UI 有告警/确认逻辑，当前通用页没有）。
- 当前原生/经典：均通用；可编辑 schema 字段但缺 shared、location、link-type/path-monitoring 自动切换、probe-idle 禁用、license 判断、破坏性改名告警和“不再提示”偏好；不能正确处理 link-tag 对象选择（只作为字符串）。scope 仅 vsys。
- 建议（P1）：补 shared/vsys 与 location；加动态联动/告警/偏好；接口页的 SD-WAN profile 字段应与此页联动（候选/引用校验）；删除前检查引用。

---

## 20. 相邻但不在 `network/*` 范围内的内容

- **PBF**（策略型转发）不在 `network/` 页面集合中；真实页面 id 为 `policies/pbf-rulebase`，其规则引用源接口、源地址、应用等，受接口模式/Zone 配置影响，但不在本报告强制覆盖范围；请在 `policies` 审计中核对。本报告没有把 PBF 计入 36 页。
- `Network > NAT` / `Policies > NAT`、`Network > Routing` 的 Runtime 路由表 (VR/LR op cmd)、`Network > DHCP > IP Pools`（运行态租约）、`Network > LLDP > Runtime`、QoS 统计等属于运行态/诊断视图或别类页面，不写入本报告配置域；本报告已说明其不对应 `webui-config-pages.json` 的 config scope。
- `Device > Server Profiles > Netflow` 是接口 `netflow-profile` 的引用目标，属于 Device 分类；接口页缺失 Netflow 字段是本报告覆盖的，但 Netflow Profile 页本身不在 Network/ 清单内。

---

## 21. 改造建议（汇总，按影响排序）

1. **建立“接口模型/赋值服务”作为 P0**：统一处理 base/units 容器、模式切换、IPv4/IPv6 类型互斥、VSYS/Zone/VR/LR/VLAN/VWire 引用读写、删除清理、平台上限和 `max-mtu`。这是 Interfaces 页能否正确使用的根因，不应继续在单页内做字段级打补丁。
2. **修复所有破坏性保存/删除路径**：
   - IPSec 编辑 Manual Key/GP Satellite 不得静默重建为 auto-key；
   - Zone 编辑不得把 tunnel/external 类型降级为 layer3 并删除 `network.tunnel`；
   - Classic Interfaces 模式切换不得留下旧 mode 或只改 UI；
   - DHCP 页签不得跨 server/relay 误删；
   - GP Gateway 删除不得遗留 network/site-to-site 对象；
   - VLAN/VWire/VR 删除清理 VSYS import；接口删除清理所有引用。
3. **补全 Virtual Routers**：先 IPv6 静态、next-hop 全 union、Path Monitor/BFD、IPv6 接口校验、VSYS 清理、ECMP 告警；再协议页签。若短期无法完成，必须在页面明确“仅编辑接口/IPv4静态，协议保留”并阻止误改。
4. **补全 GlobalProtect Gateway 双对象模型**：tunnel-mode、network/site-to-site、roles/security/hip/gw-dhcp、保存回滚、删除清理、默认值修正；这是当前功能缺失最严重的安全接入配置。
5. **修 Generic 的 union/动态语义**：优先 Proxy `enablement`、DHCP `lease`、QoS `class-bandwidth-type`、Crypto `lifetime/lifesize`；通用层要支持“互斥 union”与“hidden/disabled”判断，否则所有通用页都有潜在无效 XML 风险。
6. **专用化高复杂度通用页**：Zone Protection、QoS/QoS Profile、SD-WAN Interface Profile、DHCP、DNS Proxy、Filters、BGP AFI/Filtering/Redistribution、LLDP Profile/Interface Mgmt。至少要把动态显示、默认值、结构化嵌套和关键校验迁入专用组件。
7. **补 General 接口能力**：Interface Mgmt、Netflow、LLDP、LACP、Link Settings、ARP/NDP/MSS、DDNS、SD-WAN/上游 NAT、PoE/Cellular/Cluster/Fail Open、Ethernet 子接口、容器级字段。
8. **修正经典模式与原生对齐**：把原生已有、经典缺失的 VLAN/Virtual Wires/Virtual Routers/IKE/IPSec Crypto/QoS/LLDP/DNS/DHCP/Proxy/Zone Protection/SD-WAN 等页面，优先在经典入口复用同一数据层或明确标注“仅通用编辑”；不要给用户“专用页已覆盖”的假象。
9. **补平台差异与默认值策略**：MTU（平台 max-mtu）、AE/接口/逻辑接口数量、PoE/Cellular/Cluster/log-card/breakout、secure operational mode、SD-WAN license、BFD 平台支持；UI 未填写时不要自行写入与真实 schema default 不同的值（如 BFD min-received-ttl 254/64、GP gateway block-quarantined=false）。
10. **运行态与派生字段**：VSYS/VR/Zone/vwire 接口归属、IPSec/GRE/GP 隧道状态、DHCP/PPP/LLDP runtime、BFD 支持性、`getExtraInfo` 的 `__extraInfo` 数据（路由摘要/接口可用性）可后置，但列表应知道“当前字段来源”；否则用户会把运行态误当配置。

---

## 22. 未完全确认 / 需进一步证据的点

1. **ProxyViewer 源码缺失**：`/tmp/webui93` 中未能定位真实 Proxy 页的 `ProxyViewer` JS/chunk（PHP `Proxy.php`、`proxy/*.php` 与本地 notes 可证明四子视图和 `toggleType` 行为，但 location/vsys 的 UI 细节、表单字段动态无法逐行确认）。
2. **PoE/Cellular/Fail Open/Cluster Ethernet 的 schema**：这些页面/表单使用运行期注入 schema 或 Cluster 专用 schema，本地 `panos-schema.json` 适量缺失；本报告按真实 JS 的 tab/条件列出，但未逐字段确认注入 schema 的完整字段/默认值。
3. **VLAN / VWire / VirtualRouter / LogicalRouter 的 VSYS 关联方式**：`associateVsys`/`deReferenceVsys` 已证明读取/删除语义，但表单中 `location` 字段、单 vsys 模式的默认写入路径和新建时是否自动导入 VSYS 尚不能仅凭副本完全确定；本报告只对可确定的删除清理和字段差异下了结论。
4. **Zone `external` / `tunnel` 分支的平台与版本**：`ZonesViewer.js` 引用 `$.network.external.member`，本地 schema 的 `zone.network.choice` 只有 5 个分支；无法确认是版本差异、平台差异还是运行期注入。需要从目标 11.x 的完整 schema/JS chunk 或设备实测验证。
5. **`sdwan-interface-profile` 的 shared/vsys 写入路径与接口联动删除**：PHP `fetchAllVsys/fetchAllSg/fetchPath shared+vsys` 的证据明确，但本副本缺少部分 `SDWANInterfaceProfile` 的 JS 动态来源（如 `assignLinkTag` 的实现细节）与后端 rename 清理；本报告只给出已见字段/告警。
6. **IPSec 保存时对已有多分支的实际后果**：已确认 `applyEditor` 会重建 auto-key 且无 manual/GP 分支；但若原 XML 同时保留 manual-key，不同后端可能拒绝或保留 multi-choice，需要在实验环境保存验证（本报告按高风险标记）。
7. **BFD min-received-ttl 默认值**：schema 无默认；真实 viewer 未显式设默认；原生页默认 254、经典默认 64 是各自实现选择，不是来自 schema。需以设备默认/实测补齐。
8. **当前通用页对 required 字段和数值范围的实际浏览器校验**：`ConfigSchemaPage` 使用 `<input min/max>` 和 required 标记，但未见到统一保存前验证器；不同浏览器/输入类型行为可能不同。本报告将其列为“校验不完整/需复核”，而非断言必然允许非法值。
9. **当前原生/经典页面在实际 PAN-OS 11.x 提交时的接受情况**：例如走向 SD-WAN unit 写入 `ip/mtu`、新建接口不写 VSYS import、删除被引用接口不清理引用，预计会被后端拒绝或留下悬挂引用；本次未连接设备提交验证，需要在测试设备确认错误码与修正范围。
10. **本次审计仅以本地仓库已有 native/classic 实现为基准**；未评估其它未合入分支/预览版 UI。若存在未映射的页面或后端 white-list，结论需据此调整。

---

## 23. 覆盖清单核对

本报告已逐页覆盖以下 36 个 `network/` config 页面：`interfaces`、`zones`、`vlans`、`virtual-wires`、`virtual-routers`、`routing/logical-routers`、7 个 Routing Profiles（`bgp`、`bfd`、`ospf`、`ospfv3`、`ripv2`、`filters`、`multicast`）、`ipsec-tunnels`、`gre-tunnels`、`dhcp`、`dns-proxy`、`secure-web-gateway`、5 个 GlobalProtect 页面（`portals`、`gateways`、`mdm`、`clientless-apps`、`clientless-app-groups`）、`qos`、`lldp`、10 个 Network Profiles 页面（`gp-app-ipsec-crypto`、`ike-gateways`、`ipsec-crypto`、`ike-crypto`、`tunnel-monitor`、`interface-mgmt`、`zone-protection`、`qos-profile`、`lldp-profile`、`bfd-profile`）以及 `sdwan-interface-profile`。其中 Routing Profiles 7 页 + Network Profiles 10 页，其余 19 页；全部对应 `webui-config-pages.json` 的 `network/` 列表，无遗漏。
