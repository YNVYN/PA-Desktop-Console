# PAN-OS 选项逻辑全量审计（研究总览）

以目标设备的实际配置与行为为基准，对当前仓库所有配置页面做逐页审计。目标是先理解字段、选项、默认值、动态依赖与跨路径保存语义，再同时改进原生模式与经典模式；不再用“配置能渲染”代替“业务逻辑已还原”。界面说明、提示与代码注释只描述设备行为与功能，不标注参考出处。

## 分域报告

| 域 | 报告 | 覆盖页面 |
| --- | --- | ---: |
| Policies | [policies.md](policies.md) | 10 个页面 / 11 个 scope |
| Objects | [objects.md](objects.md) | 37 个页面 |
| Network | [network.md](network.md) | 36 个页面 |
| Device | [device.md](device.md) | 47 个页面（37 config / 10 exclude） |

总计 130 个 界面菜单叶页面条目（含 exclude 页面说明）；所有报告都包含：核查记录、配置路径、字段/选项/默认值/联动/隐藏条件、跨路径副作用、原生与经典当前实现状态、改造建议及未能确认点。

## 跨领域系统性问题

1. **数据来源不完整**：实际行为中普遍读取 `shared` / `predefined` / `panorama` / 多 vsys，而当前产品多数只看当前 vsys 的 `devices.entry.vsys.entry`，导致共享对象、预定义对象、Location 列、多 vsys 和 Panorama override 缺失。
2. **选项引擎能力不足**：通用 `ConfigSchemaPage` 只对 `choice` 做互斥；`union` 仍被当作普通分组，不能按实际 `avail`、`saveMap`、`EXTRA`、自定义校验/确认/联动执行。这会让 Administrators 权限、Authentication method、SNMP、HA mode、Proxy enablement 等出现多分支并存或错误保存。
3. **跨 XPath 保存语义缺失**：实际行为中大量在保存一个对象时同步修改其它节点，例如接口 ↔ Zone / 虚拟路由器 / VSYS import、VLAN ↔ VSYS、GlobalProtect Gateway ↔ vsys/network 双对象、证书 ↔ ssl-decrypt/deviceconfig、User-ID ↔ 系统设置。当前多数页面只写单节点，容易留下悬挂引用或无法生效。
4. **复制/克隆丢字段**：原生 Security/NAT、经典复制路径会重建 rule entry，丢失未建模字段（profile-setting、HA 绑定、log flags、group-tag、audit 等）。编辑已有规则相对安全，但新建/复制必须优先保留未知节点。
5. **经典模式专用页覆盖不足**：Policies 的 SD-WAN、Objects 的多数安全配置文件、Network 的 VLAN/Virtual Wires/Virtual Routers/路由协议/DHCP/DNS Proxy/Proxy/QoS/LLDP/Zone Protection、Device 的部分 Server Profile 等仍走通用页，且已专用页里也有字段缺项。
6. **列表与状态能力缺失**：Pre/Post/Preview/Review、Move To Position、批量启用/停用、Hit Count/Rule Usage、Import/Export、Test Source 等实际运营能力大多没有对应入口或数据源。
7. **位置与返回路径**：原生侧栏已补充层级图标/对齐、当前位置路径条和返回按钮；但数据源级的 Location/shared 过滤仍需随系统性问题一起解决。

## 本轮已完成的针对性改造

- **Multicast 组权限与 PIM（原生/经典）**：接口组新增 ASM/SSM 规则与 PIM 计时器/DR 优先级/BSR 边界；保留未建模字段；E2E 验证保存、回读与清理。

- **证书导入/导出（原生/经典）**：通过 `type=import` 导入 PEM 证书、通过 `type=export` 导出证书（不含私钥）；原生/经典 E2E 验证文件选择、保存、配置可读与清理。

- **BGP import/export 策略基础（原生/经典）**：新增规则名称、启用、used-by、匹配路由表/下一跳/MED、allow/deny 与 update local-preference/MED/weight；保留高级 match/action 字段；E2E 验证保存、回读与清理。

- **GlobalProtect 门户 client-config.configs（原生/经典）**：新增多客户端配置、凭据保存策略、四类 2FA、源用户与证书配置文件；保留高级 configs 字段；E2E 验证保存、回读与清理。

- **Multicast 接口组与候选 RP（原生/经典）**：新增接口组成员/IGMP 参数与候选 RP（接口、地址、优先级、通告间隔、组地址）；保留 group-permission/PIM；E2E 验证保存、回读与清理。

- **BGP 聚合策略（原生/经典）**：新增聚合前缀、Summary/AS-Set、Local Preference/MED/Weight、下一跳、Origin、AS Path Limit；保留 import/export/条件通告与过滤器；E2E 验证保存、回读与清理。

- **BGP 重分发规则（原生/经典）**：新增 redist-rules 引用重分发配置文件，设置 AFI/路由表/Origin/MED/Local Preference/AS Path Limit/Community/扩展 Community/Metric；E2E 验证保存、回读与清理。

- **静态路由 Path Monitoring（原生/经典）**：新增按路由启用的路径监控、失败条件、保持时间与监控目标（源/目标/间隔/次数）；E2E 验证保存、回读与清理；设备要求 source 为带前缀的接口地址。

- **虚拟路由器 BGP（原生/经典）**：新增全局开关/Router ID/本地 AS/安装路由/多 AS ECMP/强制首 AS/global BFD，Peer Group（eBGP/iBGP）与 Peer（AS、AFI、本端接口/地址、对端地址、多跳、认证/BFD）；保留未建模节点；E2E 验证创建、回读与清理。

- **虚拟路由器 Multicast（原生/经典）**：新增全局开关/老化时间、SSM 地址空间、SPT 阈值、本地 RP（接口/地址/覆盖/组地址）与外部 RP；保留接口组与候选 RP；E2E 验证创建、回读与清理。

- **虚拟路由器 OSPFv3（原生/经典）**：新增全局开关/默认路由/禁用中转流量/router-id/定时器/global BFD，区域 normal/stub/nssa 与区域接口（instance-id、link-type、metric、priority、hello、dead、认证/BFD）；保留未建模节点；E2E 验证创建、回读与清理。

- **虚拟路由器 OSPF（原生/经典）**：新增全局开关/默认路由/RFC1583/router-id/定时器/global BFD，区域 normal/stub/nssa 与区域接口（link-type、metric、priority、hello、dead、认证/BFD）；保留未建模节点；E2E 验证创建、回读与清理。

- **IPSec Manual Key 显式清除密钥（原生/经典）**：新增清除认证/加密密钥复选框；清除后算法需要密钥时校验拦截，切换 none/null 可清空；E2E 验证清除后密钥节点消失。

- **虚拟路由器重分发配置文件与 RIP 导出规则（原生/经典）**：新增重分发配置（名称/优先级/动作/源类型/接口/目标/下一跳）与 RIP 导出规则引用；保留 OSPF/BGP 过滤子节点；E2E 验证保存、回读与清理。

- **虚拟路由器 RIP（原生/经典）**：新增启用/拒绝默认路由/允许重分发默认路由、定时器、RIP 接口（模式、默认路由度量、认证/BFD 引用）；保留认证 profile 与现有导出规则；E2E 验证创建、回读与清理。导出规则 UI 待重分发 profile 编辑补齐。

- **GlobalProtect 网关 network 侧 X-Auth（原生/经典）**：新增启用 X-Auth、组名称、加密组密码保留/替换、重密钥跳过认证；写入 `ipsec.third-party-client`；E2E 验证必填、密文、回读与清理。设备不支持 `ssl` 节点。

- **GlobalProtect 网关 network 侧绑定（原生/经典）**：新增最大用户数、启用 IPSec、GlobalProtect IPSec Crypto 配置文件、客户端 IP 地址池；按 `remote-user-tunnel` 回填并写入 `-N` 绑定；E2E 验证创建、回读与清理。

- **证书删除用途清理**：删除证书前自动解除 Forward Trust/Untrust 与 Trusted Root CA 引用，避免设备因本页配置的用途拒绝删除；E2E 验证删除后对应节点清空、证书移除。

- **GlobalProtect 网关站点到站点客户端（原生/经典）**：新增刷新间隔、IP 池、继承源（动态接口必填）、DNS、拆分隧道、隧道监控、IPSec crypto profile、路由过滤、反重放/复制 TOS；写入并回读 `-S` 绑定 `client`；E2E 验证创建、回读与清理。

- **证书用途编辑（原生/经典）**：Certificates 页新增 Forward Trust、Forward Untrust、Trusted Root CA 勾选与用途摘要；按 RSA/ECDSA 槽位保留、维护根 CA 成员；E2E 验证写入、回读、清除与删除。Syslog/Web Server 因设备拒绝/节点不支持暂未启用。

- **IPSec Manual Key 完整编辑（原生/经典）**：补齐 tunnel-interface、peer/local-address、SPI、NAT-T、ESP/AH、认证/加密算法与密钥、GCM salt；密钥不回显，算法不变且留空时保留密文，切换算法需重输；E2E 验证密文保留、算法切换与密钥替换。

- **Certificates 专用页（原生/经典）**：新增证书列表、搜索、自签名证书生成（RSA/摘要/CA/有效期）与删除；校验名称/通用名称/有效期，E2E 验证生成、列表、API 字段与清理。导入/导出/吊销/续期与用途跨 XPath 仍待补。

- **SSL/TLS Service Profile 专用页（原生/经典）**：新增证书、TLS 版本（min/max 自动纠正）、密钥交换/加密/认证算法开关编辑；校验名称、证书引用与版本顺序；E2E 验证自动纠正、算法关闭、保存、回读与清理。

- **OCSP Responder 专用页（原生/经典）**：新增 OCSP 响应者列表与表单，名称/主机名校验、添加/编辑/删除；E2E 验证非法主机名、保存、回读与清理。

- **Certificate Profile 专用页（原生/经典）**：新增证书配置页，支持用户名来源、用户域、CRL/OCSP 与超时、阻断开关、CA 表（证书/默认 OCSP URL/OCSP 验证证书/模板名称）；校验名称长度与字符集、CA 引用、URL 与超时范围；E2E 验证保存、回读、超时错误与清理。

- **经典虚拟路由器专用页**：新增 `ClassicVirtualRoutersPage`，与原生共用读取/保存/校验模型，支持接口成员、IPv4/IPv6 静态路由、ECMP（含 IP Hash/加权权重）、9 项管理距离、重启确认与批量删除；E2E 验证 XML、回读、确认与清理，原生 VR ECMP 回归通过。

- **GlobalProtect 门户 Satellite 配置列表（原生/经典）**：新增 satellite-config.configs 多配置/多网关编辑，支持名称、刷新间隔、源用户、设备序列号、网关 FQDN/IPv4/IPv6、优先级与 IPv6 优先；校验证书/地址/序列号/重复；仅配置列表时不生成空客户端证书。E2E 验证优先级错误、XML、回读与清理。

- **GlobalProtect 门户 Agent 根 CA/覆盖密钥（原生/经典）**：新增 `client-config.root-ca` 证书行（含安装到本地根证书存储）与 `agent-user-override-key` 编辑；加密密钥读取时不回显，留空保留、输入替换、可显式清除，避免重复加密；保留 `configs` 等隐藏字段。E2E 验证根 CA、密文保留、清除与清理。
- **门户自定义页面默认值修复**：`custom-login-page`/`custom-home-page` 读取与保存兜底为 `factory-default`，修复门户再次编辑保存被设备拒绝的问题。

- **GlobalProtect 门户 Satellite 根 CA/客户端证书（原生/经典）**：新增 `satellite-config.root-ca` 与 `client-certificate`（Local/SCEP）编辑；Local 支持签发证书、OCSP、有效期/续订周期；校验证书引用与范围，保留 `configs` 等隐藏字段。原生表单与经典 Satellite 页签 E2E 验证根 CA、签发证书、XML、有效期错误、回读与删除。

- **GlobalProtect 门户 Clientless VPN 排除域名（原生/经典）**：新增 `rewrite-exclude-domain-list` 标签输入，支持最多 200 条、每条 256 字符、`*` 通配；校验非空、长度、数量与重复。原生/经典 E2E 验证 XML、回读与清理。

- **GlobalProtect 网关卫星隧道 / site-to-site 绑定（原生/经典）**：新增卫星隧道字段，保存创建/复用 `/network/tunnel/global-protect-site-to-site` 绑定，关闭/更换/删除时清理不再引用的旧绑定，并检查其他网关引用；绑定命名修正为真实规则的 `<网关名>-N` 与 `<网关名>-S`。两端 E2E 验证创建、回读、清空、重建、删除及临时对象清理。

- **虚拟路由器 ECMP 与管理距离（原生）**：新增 ECMP 启用、最大路径数、对称返回、严格源路径；算法 IP 取模/IP 哈希/加权轮询/均衡轮询，支持 IP Hash 的源地址、端口与哈希种子，以及加权轮询接口权重表；新增 9 项管理距离并校验 10–240；保存仅在已有或非默认时写入节点；既有 VR 修改 ECMP 启用或启用状态下最大路径数时弹出重启确认。E2E 验证创建、XML、回读、确认取消/继续、IP Hash 切换；IPv6 静态路由回归通过。经典模式仍为通用编辑器。

- **GlobalProtect 门户 Clientless VPN（原生/经典）**：原生表单与经典 clientless 页签新增 hostname、安全区域、DNS Proxy、登录有效期、非活动注销、最大用户数；校验启用时 DNS Proxy/安全区域引用存在、单位和数值范围；全部留空且无隐藏高级字段时移除 clientless-vpn，隐藏高级字段保留。原生/经典 E2E 使用临时证书、SSL/TLS 配置、区域与共享 DNS Proxy 验证创建、必填错误、XML 与回读，清理后设备无残留。

- **GlobalProtect 网关 HIP 通知（原生/经典）**：加载 HIP 配置文件候选，新增 HIP 通知条目编辑：HIP 配置文件引用、匹配/不匹配显示方式（系统托盘气泡/弹出消息）、匹配/不匹配消息、匹配通知包含移动应用列表；校验引用存在、唯一性与消息长度；保存按行重建 `hip-notification`，空列表移除。原生与经典 E2E 均验证空引用校验、保存 XML 与重新打开回读，临时 HIP 配置文件/证书/SSL/网关均已清理；隧道模式回归通过。

- **GlobalProtect 网关隧道模式与绑定生命周期**：`ssl-tls-service-profile` 改为必填并前后端校验；新增 `tunnel-mode` 读写与原生/经典复选框，关闭时清空/移除 `remote-user-tunnel`，开启时要求选择隧道接口；保存时创建/复用网络网关绑定并同步本地接口，关闭隧道模式、切换隧道或删除网关时清理不再被其他网关引用的绑定；绑定清理失败会提示但不回滚已保存网关。原生与经典 E2E 均验证创建绑定、关闭删除、重新开启重建、删除网关清理；相关 SQL/域名/缓存等 E2E 回归通过。

- **GlobalProtect 网关会话/角色、安全限制与 GP DHCP**：原生与经典共用模型，新增默认角色会话设置（登录有效期单位/数值、非活动注销、到期与非活动通知、管理员注销通知与消息）、安全限制（禁止自动恢复 SSL VPN、源 IP 强制与默认/自定义 netmask，custom 双栈掩码必填）、GP DHCP（启用、超时、重试，关闭时保留已有节点）；保存保留角色与安全限制中的未知字段。修正新建 `block-quarantined-devices` 默认值为 yes、读取缺失回退 yes。原生/经典 E2E 使用临时生成的证书与 SSL/TLS 服务配置完成创建、校验、保存与回读，清理后设备无残留。tunnel-mode、HIP 通知与 network/site-to-site 生命周期仍待后续。

- **DNS Proxy 专用页（原生/经典）**：新增专用组合页，同时读取共享与 vsys 范围；单虚拟系统隐藏位置并保存到共享范围，多虚拟系统显示位置与 vsys 接口导入列表；支持启用、接口、默认继承/主备 DNS、vsys 服务器配置文件、域名规则（名称/缓存/域名列表/主备或 server-profile）、静态域名条目、缓存与 EDNS、最大 TTL、TCP 查询与待处理数、UDP 重试间隔/次数；完整前端校验、保存分支隔离与未知节点保留。共享制定向 .94 真机 E2E 已验证创建、必填错误、XML 结构与表单回读，原生与经典均通过；多虚拟系统路径待真实设备验证。

- **DHCP 标量字段修正（原生/经典）**：确认 DNS/WINS/NIS/NTP 的 primary/secondary、POP3、SMTP、DNS 后缀为单值字段，XML 写入单个节点文本；原生与经典表单由多标签改为单值输入并同步校验。此前多标签写法会生成重复节点，设备仅保留最后一个或拒绝；现已修复。真机 E2E 验证网关/子网/主备 DNS/DNS 后缀/地址池/保留地址保存与回读，以及中继共存和角色删除保真。地址池等列表字段继续使用 `<member>`。

- **统一提交变更记录**：所有 `executeRawApi` 配置写操作、Extra Config 写操作、设备设置写操作都会写入 `pendingEdits`，新增 `pending:updated` 事件让“提交变更”计数实时更新；新增/修改/删除均可在提交页看到实际名称与动作。
- **原生标记页**：支持正确 41 色映射（不含保留色 `color18`）、颜色/注释编辑、复制、删除、引用计数与错误重试；经典标记页同步修正颜色顺序与色块显示。
- **经典安全策略取消弹窗**：全局确认框提升至独立高层级（`z-index: 1000`），不再被经典配置弹窗遮挡。
- **原生多级菜单**：一级分组/子分组增加图标，叶子项与同层子分组标题缩进和行高对齐，当前祖先高亮，新增当前位置面包屑与页面返回按钮。
- **原生 Interfaces（第一阶段）**：补充 Security Zone 与 Virtual Router 选择，保存时按接口模式同步更新 Zone/VR 成员（跨 XPath），支持未分配时清理成员；通过 .94 真机 E2E 验证。
- **原生 Interfaces（第二阶段）**：补充 IPv4 静态 / DHCP / PPPoE 模式及客户端参数、接口管理 Profile、Netflow Profile、LLDP、TCP MSS、链路状态、SD-WAN 链路设置与共享 Link Tag；SD-WAN 逻辑接口改为专用字段（协议、成员、链路标记、集群名），不再写入 IP/MTU；删除接口时自动清理 Zone/虚拟路由器成员。DHCP、PPPoE、高级项、SD-WAN 保存与删除清理均已通过 .94 真机 E2E 验证（SD-WAN 成员联动受设备对象约束，仍需补齐关联 Profile 的端到端验证）。
- **原生 Interfaces（第三阶段）**：新增 IPv6 静态地址、DHCPv6 客户端（接受 RA 路由、默认路由度量）与停用模式；PPPoEv6 / 继承模式保持原配置不被改写。经典接口页同步加入 IPv4 静态/DHCP/PPPoE、IPv6 静态/DHCPv6 编辑，并在打开/保存时读取和保留高级字段；经典接口模式改为创建后只读，避免未完成引用清理时的错误切模式。IPv6 与经典接口编辑均通过 .94 真机 E2E 验证。
- **非 Layer3 接口高级项**：Layer2 与 Virtual-Wire 增加 Netflow Profile、LLDP 开关与 Profile，Tap 增加 Netflow Profile；按模式分支读写并保留该模式下其它已有字段。模式说明同步改为“可用选项取决于该模式”。已通过 .94 真机 E2E 验证 Layer2 保存与回显。
- **接口 ARP / NDP 代理**：原生接口新增 ARP 表（IPv4 与 MAC 地址校验、重复检查）和 NDP 代理（启用开关、IPv6 前缀/地址对象、逐条 Negate、重复检查）；按条目保留其他字段，空行忽略；已通过 .94 真机 E2E 验证保存与回显。
- **接口归属逻辑共享与经典接口页补全**：将 Zone / 虚拟路由器成员读写、保存同步与删除清理抽成原生与经典共用操作。经典接口页新增安全域与虚拟路由器选择，保存时同步成员、删除时清理引用；多选删除一次性清理所选出接口，避免逐个使用旧快照恢复已移除成员。原生与经典归属/清理 E2E 均通过。
- **原生 SD-WAN 策略专用页**：新增常规/源/目的/应用与服务/路径选择页签，支持三层区域过滤、源/目的地址与用户、应用/服务、路径质量、SaaS 质量、纠错与流量分发配置文件；路径质量与流量分发为必填，SaaS 质量与纠错互斥，保存时自动保留已有的 NAT 会话故障切换设置。已通过 .94 真机 E2E 验证配置文件类型、互斥联动、必填保存与隐藏字段保留。
- **经典 DHCP 专用页**：接入 `network/dhcp`，与原生共用 DHCP 角色模型；Server/Relay 分签、接口候选过滤、保存合并与删除保真；支持模式、租约、网关/掩码、DNS/WINS/NIS/NTP/POP3/SMTP、DNS 后缀、地址池、保留地址、DHCPv4/IPv6 中继、自定义 DHCP 选项；客户端冲突与必填校验；经典 E2E 验证新增/回显/合并/按角色删除、自定义选项创建与回显及临时配置清理。
- **DHCP 专用页（原生）**：Server / Relay 两个角色页签；按接口角色过滤与保存合并，保留同接口另一角色；支持模式、探测 IP、租约、继承来源、网关/掩码、DNS/WINS/NIS/NTP/POP3/SMTP、DNS 后缀、地址池、保留地址、DHCPv4 中继多服务器与 DHCPv6 中继；自定义选项已支持名称/代码/类型/取值/厂商类别标识符/继承，并在保存时校验及对预定义代码重复值进行确认提示。已按设备实测约束加入客户端校验（IPv4 server/relay 互斥、relay 至少启用一协议、server 至少池或保留）。原生 E2E 验证 server+IPv6 relay 合并、按角色删除后保留 relay、IPv4 relay 创建与回显、冲突校验及自定义选项动态联动；经典专用页亦已完成。
- **GP Satellite 原生/经典编辑**：IPSec 隧道按类型分支保存；GP Satellite 支持门户地址、隧道接口、本地接口、本地 IP 类型（含接口带前缀地址选择）、IPv6 优先（门户为 IP 时隐藏）、发布静态/直连路由与自定义路由、IP 类型改为浮动 IP、外置 CA 本地证书与证书配置文件；保存不生成 auto/manual 分支。原生与经典 E2E 均验证表单、条件显隐、路由发布与 XML 回读；Auto Key 回归通过。Manual Key 仍安全保留。
- **IPSec 隧道分支安全**：读取并区分 Auto Key、Manual Key、GlobalProtect Satellite；列表显示类型、对端地址/门户地址；编辑 Manual Key 或 GlobalProtect Satellite 时隐藏自动密钥专有表单并明确提示，保存仅更新备注，原有分支原样保留、不再误生成 `auto-key`；复制时保留原类型分支；原生与经典模式均已处理。Auto Key 回归验证通过。
- **虚拟路由器 IPv6 双栈增强**：原生静态路由新增 IPv4/IPv6 地址族、独立 IPv4/IPv6 路由表读写与列表列；快速添加、空行添加、批量导入都支持双栈（导入按目标网段自动识别）；保存校验 IPv4/IPv6 格式与同地址族下一跳，并对 IPv6 静态路由校验出接口已启用 IPv6。已通过 .94 真机 E2E 验证 IPv6 接口/非 IPv6 接口校验、拒绝保存、修正后双栈路由保存。
- **安全域原生增强**：新增 tunnel 安全域（无接口成员）与 external 安全域只读保留（不破坏已有虚拟系统成员，创建入口隐藏）；补齐区域保护配置文件、启用数据包缓冲保护（显式 yes/no 且默认开启）、L3/L4 头部检查、日志设置、Pre-NAT 四项识别、用户/设备识别 ACL 包含与排除列表；读取已有区域保护/日志设置候选。经典安全域同步 tunnel/external 标签与创建过滤、数据包缓冲默认值与显式写入。已通过 .94 真机 E2E 验证隧道安全域高级字段创建、ACL 保存与外部安全域编辑后类型保留。
- **经典 NAT 深度选项对齐**：经典 NAT 页同步支持 NAT 类型、HA 活动-活动绑定、按标记分组规则、持久 DIPP、Dynamic IP 回退、静态目的转换 DNS Rewrite 与方向、动态目的转换/会话分发方式及对应保存校验；经典克隆改为保留原始 entry。已通过 .94 真机 E2E 验证持久 DIPP + 静态目的 DNS Rewrite + HA 绑定、克隆保真，以及 Dynamic IP 回退 + 动态目的转换。
- **NAT 深度选项增强（原生）**：新增 NAT 类型（ipv4/nat64/nptv6）、持久 DIPP、Dynamic IP 回退（接口或地址池）、目的静态转换 DNS Rewrite 与方向、动态目的转换（地址/端口/会话分发方式）、HA 活动-活动绑定、分组标记；补齐对应保存校验（NPTv6 动态限制、DNS Rewrite 仅 IPv4、静态/动态目的互斥、回退方式互斥等）。列表与表单均已适配，复制保留原始规则。已通过 .94 真机 E2E 验证持久 DIPP + 静态目的 DNS Rewrite + HA 绑定，以及动态 IP 回退 + 动态目的转换规则。
- **安全策略重点增强**：原生安全策略补齐规则类型（通用/区域内/区域间）与区域内目的区域自动等于源区域、reset-both 动作、日志开始/结束、发送 ICMP 不可达、禁用服务器响应检查、按标记分组规则；复制改为直接克隆原始规则，保留所有未建模字段；经典安全策略复制同步改为保留原始 entry。NAT 复制同步改为克隆原始规则。设备实测分组标记必须引用已定义标签，界面已改为只能选择已有标签。原生安全策略已通过 .94 真机 E2E 验证创建、表单联动、字段保存与复制保留原始字段。
- **原生 Tunnel Inspection 专用页**：新增常规/源/目的/检测/隧道 ID 五个页签，检测页内再分协议、检测选项、安全选项、监视选项；支持 GRE/GTP-U/Non-encrypted IPSec/VXLAN、最大层级、四种检测丢包/返回选项、安全区域分配、监视器名称/标记与日志覆盖、VNI 列表；保存前按协议/层级/安全区域变化弹出既有会话提示。设备实测约束已纳入：VXLAN 不支持两层检测，安全选项仅接受 tunnel 类型区域。已通过 .94 真机 E2E 验证创建、层级/安全/监视/VNI 字段、会话提示、校验与回显。
- **经典 SD-WAN 策略专用页**：经典模式新增 SD-WAN 专用页，复用原生 SD-WAN 读取/保存逻辑，提供与原生一致的五页签、三层区域过滤、路径质量/流量分发必填、SaaS 与纠错互斥、隐藏 NAT 故障切换字段保留，以及经典列表、批量启停/克隆/移动/删除和 CSV 导出。已通过 .94 真机 E2E 验证经典模式创建、互斥联动、保存与回显。
- **原生 DoS Protection 专用页**：新增常规/源/目的/选项与保护页签，支持区域或接口类型切换、源/目的区域/接口、地址/用户、服务、动作、计划、日志转发、聚合/分类 DoS 配置文件与分类地址；聚合与分类配置文件严格按类型过滤，保护动作校验至少选择一个配置文件，源/目的区域或接口不能为 any。经典 DoS 页同步加入配置文件类型过滤与 any 校验。原生页已通过 .94 真机 E2E 验证。
- **原生 Authentication Policy 专用页**：新增常规/源/目的/服务与 URL 类别/动作页签，支持区域、地址、用户、设备、服务、URL 类别、认证强制、超时、日志设置、绕过 Web 代理认证及启停/克隆/移动/删除。启用绕过时会清理源/目的匹配字段、服务与认证强制，并限制 URL 类别为自定义类别；超时 1–1440、认证强制必填均已校验。经典认证策略页同步补齐绕过保存清理与认证强制必填校验。原生页已通过 .94 真机 E2E 验证。
- **通用配置引擎 union 分支单选**：通用对象编辑中的 union 节点现以单选方式呈现，只渲染当前选中的分支；切换分支复用选择分支的保存清理逻辑，在保存时移除同一 union 下的其它分支。Proxy 页面 E2E 已验证：union 仅显示单选择器与单分支内容，选择分支保存后只写入所选分支；分支切换清理逻辑沿用并通过既有选择分支单测。
- **原生 Application Override 专用页**：从通用表单改为专用页面，提供常规/源/目的/协议与应用页签，支持源/目的区域与地址（含地址组）、取反、TCP/UDP、端口列表校验、应用名称、标记、分组标记、启用/停用、克隆、上下移动与删除；列表显示协议/端口、应用和状态。已通过 .94 真机 E2E 验证创建、回显、停用与删除。
- **原生 Policy Based Forwarding 专用页**：新增 General / Source / Destination-Application-Service / Forwarding / HA 页签；接入可用的 Zone、Interface、Address、FQDN 地址、Service、Application、Monitor Profile、Schedule 选项；处理 `any` 空分支、FQDN/IP 下一跳、监控、对称返回、启停、上下移动、复制与删除；已用 .94 真机 E2E 验证。

## 下一步优先顺序

1. **P0 通用引擎/数据层**：补齐 `union` 互斥渲染与保存、实际 `avail`/`saveMap`/自定义保存动作、多 vsys/shared/predefined/panorama 数据源。
2. **P0 数据风险**：修复 Security/NAT/PBF 复制时重建 entry 导致未知字段丢失；补接口删除的 Zone/VR/VLAN/VWire/VSYS 引用清理；修复 Zone `external`/`tunnel` 类型保存的破坏性降级。
3. **P0 高频专用页**：补齐原生/经典接口的 IPv6、DHCP/PPPoE、管理 Profile、Netflow、LLDP、LACP、高级字段；补齐 GlobalProtect Gateway、IPSec Tunnel、Virtual Router、Zones、Applications/Application Filters、HIP 等。
4. **P1 全量页面**：按四份报告的逐页建议，依次实现经典模式剩余 61 页与原生模式剩余的专用交互，以及预/后规则位置、批量操作、Rule Usage 等运营视图。
5. **回归与验证**：每一批修改必须通过类型检查、单测、`prepare-msi`/MSI 构建、i18n 0/0、密钥扫描，并对涉及配置写入的页面使用测试设备做最小化 E2E 与清理。

> 注：以上“已完成”是本轮工作树状态，尚未提交/发布；研究报告中标记的未确认点仍需在设备上逐项验证，不能作为已验证结论。
