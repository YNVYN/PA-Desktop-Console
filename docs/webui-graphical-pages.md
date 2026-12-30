# WebUI 图形化配置适配清单（v0.0.8）

本文件记录已从“通用 XPath / 新条目名表单”改为对象专属图形化交互的页面，以及其余页面的统一改进与后续边界。

> **状态更新（0.0.13）**：本文件前面若出现“原生页面复用专用图形编辑器/原生页头框架”或“回退到通用 `WebUiScopeEditor`”等描述，均为早期版本阶段的记录。当前原生模式已为全部 117 个 WebUI 配置页提供独立原生 React 页面（统一使用 `components/ui.tsx` 原生控件），不再复用或包装任何经典编辑器；原生路由已移除 `NativeClassicWebUiPage` 回退。更新调度与服务路由已按真实 PAN-OS WebUI 的选项、字段和 API 行为对齐。经典模式仍使用独立的 `Classic*` 页面。

> **0.0.13 更新（2026-12-30）**：Objects/Policies 批量导入改为 CSV（经典与原生）；Setup Management 卡片字段按 WebUI 去重，Setup > Interfaces 的管理接口可点击编辑（经典与原生）；经典 Monitor 增加仅日志的 WebUI 风格日志页、行首详情图标、原生过滤器构建、点击字段填充与字段显示/隐藏；工具菜单新增快捷操作页（管理接口 IP、时区/区域/DNS/NTP、更新计划、内容库更新与后台进度）。


> 0.0.7 新增或进一步完善的字段级行为、默认值、依赖与版本差异，以 `docs/option-research/` 的分域报告和 `docs/panos-version-compatibility.md` 为准；本文件保留早期图形化页面清单与视觉对齐记录。0.0.8 变更 Windows 安装/更新方式为 NSIS 自动更新；后续版本不再提供 MSI。

## 已完成的对象专属页面

| 页面 | 路由 / pageId | 主要图形化能力 | 真机验证 |
| --- | --- | --- | --- |
| 接口 | `network/interfaces` | 6 类接口标签；槽位/编号自动生成接口名；模式卡片；IPv4 列表、MTU、注释；校验；复制到下一个空闲槽位/编号 | `.94` 创建 `ethernet1/1`、填写 IPv4/MTU/注释、保存、编辑回显、删除 |
| 安全域 | `network/zones` | Layer3/Layer2/Virtual Wire/Tap 类型卡片；按类型筛选接口复选框；用户/设备识别开关；名称校验与复制 | `.94` 创建 `zone-v06-test`、开启用户识别、保存、删除 |
| 虚拟路由器 | `network/virtual-routers` | 路由接口成员复选框；IPv4 静态路由快速添加（自动 `route-N`）、内联表格、批量粘贴导入、逐行校验；保留 OSPF/BGP 等高级协议；复制 | `.94` 创建临时 VR、快速添加 2 条 + 导入 3 条静态路由、保存、删除 |
| 安全 / 默认规则 | `policies/security-rulebase` | Security Policies 使用成熟有序规则表格与规则表单；Default Rules 固定展示 `intrazone-default` / `interzone-default`，不可增删 | `.94` 编辑默认规则开启会话开始日志、保存覆盖、删除覆盖恢复 |
| NAT | `policies/nat-rulebase` | 专用 NAT 规则表格、表单、排序/启停/复制、Group 组变更/移动/克隆/删除 | 列表/路由与复制功能验证 |
| 服务 / 标记 | `objects/services`、`objects/tags` | 专用对象 CRUD、复制 | 页面与复制接入验证 |
| 文件传送阻止 | `objects/security-profiles/file-blocking` | 配置列表；快速添加规则；应用与文件类型多选；方向与动作；内部规则名自动生成；复制 | `.94` 创建 `fb-v06-test`（`any × exe → block` 双向）、保存、删除 |
| WildFire 分析 | `objects/security-profiles/wildfire-analysis` | 同上，动作改为公有云/私有云分析位置 | `.94` 创建 `wf-v06-test`（`any × pdf → public-cloud` 双向）、保存、删除 |
| 安全配置文件组 | `objects/security-profile-groups` | 9 类安全配置文件按类型多选成组；设备上不存在的类型禁用；复制 | `.94` 创建临时配置文件、创建组 `pg-v06-test`、回显、删除并清理 |
| URL 过滤 | `objects/security-profiles/url-filtering` | 62 个实测可用 URL 分类（中英文名称）；每类动作；一键阻止恶意/钓鱼/C2/入侵；安全搜索/容器页面/日志/在线分类开关；复制 | `.94` 创建 `url-v06-test`、应用安全基线（阻止 6 类）、开启安全搜索、保存、编辑回显、删除 |
| 地址 / 地址组 / 服务组 | `addresses` 等既有路由 | 专用列表与表单；行复制 | `.94` 创建 `addr-v06-src` 后复制为 `addr-v06-src-copy` |
| IKE 加密 | `network/network-profiles/ike-crypto` | 加密/哈希/DH 组多选；生命周期数值与单位（秒/分/时/天，按单位校验范围）；重新认证倍数；复制；名称字母开头校验；保留现有其他配置文件 | `.94` 创建 `ikecrypto-v06`（AES-256-CBC、SHA256、DH Group 14、8 小时、重新认证倍数 3）、回显、删除，未改动已有 3 个配置文件 |
| GRE 隧道 | `network/gre-tunnels` | 隧道接口/本地接口/对端 IP、TTL（1–255，默认 64）、复制 TOS、ERSPAN、Keep-Alive 监控（间隔 1–50、重试 1–64、保持定时器 1–64）；名称/接口/地址/范围校验、复制、编辑、删除；启用/禁用通过列表行内电源按钮完成（无编辑表单禁用开关），保留本地地址 choice 等未知字段 | `.94` 创建临时接口 `ethernet1/8`/`tunnel.10`，创建 `gre-v06-test`（tunnel.10、ethernet1/8、203.0.113.20、复制 TOS、Keep-Alive 12/4/6）→ 保存 → 列表摘要 → 行内禁用（已禁用徽标）→ 编辑回显且无禁用开关 → 启用 → 删除并清理接口 |
| 逻辑路由器 | `network/routing/logical-routers` | 名称、预定义 default VRF（逻辑路由器只允许 default VRF，其它名称会被 PAN-OS 拒绝）、成员接口多选（读取已有 Ethernet/聚合/环回/VLAN/Tunnel 接口，可临时新建接口名加入候选）、复制、编辑、删除；保留 VRF 内 BGP/OSPF/RIP/组播、ECMP、管理距离、RIB 过滤器等高级字段 | `.94` 创建临时以太网接口 `ethernet1/8`，创建 `lr-v06-test`（default VRF + 接口 ethernet1/8）→ 保存 → 列表显示 VRF 与接口 → 编辑回显 → 删除并清理接口；探测确认 VRF 名称仅接受 `default` |
| 监视器（隧道监控配置文件） | `network/network-profiles/tunnel-monitor` | 配置文件列表与搜索；探测间隔（2–100 秒，默认 3）、失败阈值（2–10，默认 5）、动作（等待恢复 wait-recover / 故障切换 fail-over）选择与说明；名称/范围校验、复制、编辑、删除、保留未知字段 | `.94` 创建 `monitor-v06-test`（间隔 10、阈值 4、fail-over）→ 保存 → 列表摘要 → 编辑回显 → 删除清理 |
| 路由定时器配置文件 | `network/routing/routing-profiles/ospf`、`ospfv3`、`ripv2`、`multicast`、`bgp` | OSPF/OSPFv3 全局 SPF 定时器（LSA 间隔/SPF 延迟/初始与最大 Hold）、接口定时器（Hello/失效计数/重传/传输延迟/GR 延迟）、RIPv2 全局更新/过期/删除定时器、多播 PIM 接口定时器、IGMP 查询配置（含立即离开）、BGP 计时器（Keep-Alive 1–1200、Hold 3–3600、重连 1–3600、Open 延迟 0–240、最小路由通告间隔 1–600）；页签切换，认证/重分发/MSDP 等其余 scope 复用通用 WebUiScopeEditor；复制、编辑、删除、范围校验 | `.94` 验证 OSPF：创建 `ospf-timer-v06`（7/30/60/120）→ 保存 → 列表摘要 → 编辑回显 → 删除；切到接口定时器页签创建 `ospf-if-v06`（20/6/8/2/5）→ 保存 → 删除；认证页签可正常加载通用列表；另验证 BGP → 计时器页签创建 `bgp-timer-v06`（40/120/20/5/35）→ 保存 → 删除 |
| GlobalProtect 网关 | `network/global-protect/gateways` | 本地接口/地址族/可选本地 IP、SSL/TLS 服务配置下拉、证书配置文件、可选远程用户隧道、客户端认证条目卡片（名称/系统/认证配置文件/动态口令/凭据或证书）、远程用户隧道配置（源用户、系统、DNS、后缀、IP 地址池、禁止直连本地网络）；复制；保留角色、安全限制、DHCP、HIP 通知、卫星隧道等高级字段 | `.94` 创建临时以太网接口与认证配置文件 `gp-auth-v06`，创建 `gpgw-v06-test`（本地 IP 192.168.240.1/24、认证条目 gp-auth-entry、隧道配置 gp-users 10.20.0.0/24 + DNS 8.8.8.8/example.com）、回显、删除并清理；探测确认网关 client-auth 不含 use-default-browser（门户有），RUTC 数组使用 member，client-auth 的 os 为纯文本，探测确认 remote-user-tunnel 引用的是隧道接口，但要求 `/network/tunnel/global-protect-gateway` 中存在对应 GP 网关隧道绑定；页面保存时若缺少绑定会自动创建/更新同名绑定（名称=网关名称、本地接口取网关本地接口），随后真机验证 `gpgw-bind-v06` 选择 `tunnel.10` 保存成功并清理绑定与资源 |
| GlobalProtect 门户 | `network/global-protect/portals` | 本地接口/地址族/可选本地 IP、SSL/TLS 服务配置下拉、证书配置文件、客户端认证条目（含使用默认浏览器）、门户页面（仅 factory-default 或已有自定义响应页）、TLS 成功/失败日志开关；复制；保留客户端配置、无客户端 VPN、卫星配置等高级内容 | `.94` 创建临时以太网接口与认证配置文件 `gp-auth-v06`，创建 `gpportal-v06-test`（本地 IP 192.168.240.1/24、认证条目 gp-portal-auth、记录成功/失败 TLS 握手）、回显、删除并清理；探测确认 custom-login-page 为响应页面引用，不能填写任意名称 |
| IPSec 隧道 | `network/ipsec-tunnels` | 隧道/传输模式卡片；隧道接口、IKE 网关、IPSec 加密配置文件下拉（均从候选配置读取）；反重放与窗口大小、复制 TOS、GRE 封装；启用隧道监控（目标 IP 与监控配置文件）；复制；保留 proxy-id 等高级字段 | `.94` 创建临时以太网/隧道接口、IKE 网关与监控配置文件，创建 `ipsectun-v06-test`（隧道模式、tunnel.10、ikegw-v06tun、default、复制 TOS、监控 10.99.0.2 + monitor-v06tun）、回显、删除并清理资源 |
| IKE 网关 | `network/network-profiles/ike-gateways` | 静态 IP/FQDN/动态对端类型卡片；本地接口从候选配置读取并可填可选本地 IP；对端/本端身份标识（IP/FQDN/User FQDN、精确/通配）；PSK（编辑留空保留现有密钥）或证书认证；IKEv1/v2/v2-preferred 与加密配置文件下拉；NAT-T、保活间隔、UDP 校验和、被动模式与 IKE 分片；复制；保留 DPD 等高级分支字段 | `.94` 创建临时接口 `ethernet1/8`，创建 `ikegw-v06-test`（对端 203.0.113.10、本地接口 ethernet1/8、对端 ID、PSK、预共享密钥认证、ikev2-preferred、default、Main、NAT-T）、回显（密钥不回显）、删除并清理接口；探测确认 `peer-id` 类型使用 `ipaddr`/`fqdn` 且本地 IP 为引用约束 |
| BFD | `network/routing/routing-profiles/bfd` | 主动/被动模式卡片；最小发送/接收间隔（200–10000 ms）、检测倍数（2–255）、Hold 时间（0–120000 ms）；启用多跳与最小接收 TTL（1–254）；范围校验、复制 | `.94` 创建 `bfd-v06-test`（被动、TX 500、RX 600、×4、Hold 1000、多跳 TTL 200）、保存回显、删除 |
| IPSec 加密 | `network/network-profiles/ipsec-crypto` | ESP/AH 模式卡片；ESP 加密/AH 认证多选；PFS DH 组（含不启用 PFS）；生命周期与可选生命周期大小（KB/MB/GB/TB）；复制 | `.94` 创建 `ipseccrypto-v06`（ESP、AES-256-CBC、SHA256、PFS Group 14、1 小时、1024 MB）、回显、删除，未改动已有 3 个配置文件 |
| VLAN | `network/vlans` | 仅列出 Layer2 模式以太网/聚合接口多选成员；VLAN 虚拟接口从已有 VLAN 接口下拉选择；静态 MAC 行（格式/重复校验、绑定成员接口）；复制；保留虚拟接口与成员校验 | `.94` 创建临时 Layer2 接口 `ethernet1/8`、`ethernet1/9` 与 VLAN 接口 `vlan.100`，创建 `vlan-v06-test`（两个成员、`vlan.100`、静态 MAC `aa:bb:cc:dd:ee:01` → `ethernet1/8`）、回显、删除并清理接口 |
| 虚拟线路 | `network/virtual-wires` | 接口对从候选配置读取，仅列出 Virtual Wire 模式的以太网/聚合接口；允许的 VLAN 标签范围校验；组播防火墙与链路状态透传开关；复制；校验接口存在且不相同 | `.94` 创建临时 Virtual Wire 模式接口 `ethernet1/8`、`ethernet1/9`，创建 `vw-v06-test`（标签 1-100,200、组播开启、链路透传关闭）、回显、删除并清理接口 |
| 移动网络保护（GTP） | `objects/security-profiles/gtp-protection` | 检测并一键启用设备 GTP 安全检查；GTPv1-C/v2-C/GTP-U/5G-C/PFCP 检查、校验动作与开关；IMSI 前缀/APN/RAT 过滤；UEIP 关联与 GTP-C/5G-C/PFCP 互斥校验；隧道阈值与日志频率；复制；保留允许消息日志与 overbilling | `.94` 启用 GTP 安全检查，创建 `gtp-v06-test`（校验阻止、GTP-U、5G HTTP/2、IMSI `46000*`、APN `internet`、NR 阻止、UEIP 关联严格/日志、隧道 100/80/50、位置与抓包日志），验证 UEIP 与检查项互斥拦截后关闭互斥项保存成功，回显、删除并恢复开关 |
| 防间谍软件 | `objects/security-profiles/anti-spyware` | 云内联分析；例外规则卡片（威胁名称、分类、严重级别多选、动作含封禁 IP、抓包，最多 50 条）；僵尸网络防护白名单域名、Sinkhole IPv4/IPv6、SVCB/HTTPS/ANY 记录类型动作；复制；保留 botnet 列表与 DNS 安全分类 | `.94` 创建 `as-v06-test`（threat-as-test、高、丢弃、单包、白名单 example.com、Sinkhole 192.0.2.1/::1、HTTPS 阻止、云内联分析）、回显、删除 |
| 漏洞保护 | `objects/security-profiles/vulnerability-protection` | 云内联分析开关；例外规则卡片（自动 `rule-N`）：威胁名称、CVE 列表、主机、严重级别多选、动作（含封禁 IP 的追踪依据与 1–3600 秒时长）、抓包模式；复制；保留分类/厂商/签名例外等字段 | `.94` 创建 `vp-v06-test`（threat-v06-test、CVE-2026-0001、服务端、高、丢弃、单包、云内联分析）、回显、删除 |
| SCTP 保护 | `objects/security-profiles/sctp-protection` | 检测并一键启用设备 SCTP 安全检查；未知 Chunk/标志位/无效长度动作；多宿主数量；7 项关联日志；PPID 过滤规则（自动 `ppid-N`、动作、最多 192 条）；复制；保留 SS7/Diameter 规则 | `.94` 启用 SCTP 安全检查，创建 `sctp-v06-test`（阻止/告警/阻止，多宿主 6，PPID 132 阻止，2 项日志）、回显、删除并恢复开关 |
| 防病毒 | `objects/security-profiles/antivirus` | 数据包捕获/WF-RT Hold 开关；解码器例外（防病毒 + WildFire 动作内联选择）；应用例外动作；复制；保留 MLAV 与威胁例外等高级字段 | `.94` 探测可用解码器/应用关键字，创建 `av-v06-test`（http 解码器 + web-browsing 应用、告警动作、开启抓包）、保存回显、删除 |
| 外部动态列表 | `objects/dynamic-block-lists` | IP/域名/URL/IMSI/IMEI/预定义类型卡片；源 URL 校验；刷新频率（每 5 分钟/每小时/每天/每周/每月）与时间选择器；域名展开子域名；复制 | `.94` 创建 `edl-v06-test`（IP 列表，每天 05:00 刷新）、保存、删除 |
| 应用程序组 | `objects/application-groups` | 常用应用、已有自定义应用与应用程序过滤器多选，支持按名称输入其他内置应用；成员引用列表；复制 | `.94` 创建 `appgroup-v06-test`（web-browsing、ssl）、复制为 `-copy` 并清理 |
| 区域 | `objects/regions` | 名称、经纬度、地址成员列表；经纬度范围与 IPv4/IPv6 地址格式校验；复制 | `.94` 创建 `region-v06-test`（31.23,121.47 + 192.168.250.0/24）、复制为 `-copy` 并清理 |
| DoS 保护 | `objects/security-profiles/dos-protection` | 聚合/分类防护类型；5 类流量泛洪防护表（启用开关、TCP SYN 的 RED/SYN Cookies 模式、告警/激活/最大速率）；并发会话数限制；复制 | `.94` 创建 `dos-v06-test` 并启用 TCP SYN 与 UDP 泛洪、保存、编辑回显、删除 |
| 数据过滤 | `objects/security-profiles/data-filtering` | 引用已有数据对象的过滤规则；快速添加；应用/文件类型多选；方向、告警/阻止阈值、日志级别与数据捕获；无数据对象时引导前往数据模式；复制 | `.94` 创建临时数据对象 `obj-v06-probe`，创建配置文件 `df-v06-test` 并添加规则、保存、删除并清理 |
| 计划 | `objects/schedules` | 每周重复 / 每天重复 / 非重复日期范围三种模式；星期勾选与多时间段；工作日 09:00–17:00 预设；日期时间校验；复制 | `.94` 创建 `sched-v06-test`（周一至周五 09:00–17:00）、复制保存并删除 |

安全配置文件 12 个页面均已完成专用图形化适配（防病毒、防间谍软件、漏洞保护、URL 过滤、文件传送阻止、WildFire 分析、数据过滤、DoS 保护、安全配置文件组、SCTP 保护、GTP 保护及无配置文件的内部类型）。

## 通用配置页改进

- 列表页（`WebUiScopeEditor`）移除“新建条目”等泛化文案，改为“添加”，名称弹窗按 schema 的 regex / object-name / maxlen 做即时校验；搜索、分页、单选/全选批量删除保留。
- `ConfigSchemaPage` 与列表表单不再显示主界面 XPath、原始 XML 字段名、`对象/联合/已配置` 徽标、`WebUI 隐藏` 标记、`action=set` 等实现细节；确认弹窗改为业务语言。
- 通用数组条目支持复制（自动生成唯一名称）。
- 全部顶层可新增对象列表（含旧对象/策略页与本次新增页面）都提供复制操作。

## 仍由 schema 驱动的主要页面（已统一清理技术展示）

- Policies：QoS、策略型转发（PBF）、解密、隧道检测、应用替代、身份验证、DoS、SD-WAN 规则页。
- Objects：Applications、Application Filters、Dynamic User Groups、Devices、HIP Objects/Profiles、Custom Objects、Authentication、Decryption、SD-WAN Profiles。
- Network / Device：Routing Profiles 剩余部分（BGP 认证/AFI/阻尼、Filters、认证/重分发）、DHCP、DNS Proxy、Proxy、GlobalProtect MDM/无客户端页面、QoS、LLDP、Network Profiles、Device Setup 的字段级布局、HA、Admin、Certificates、Log Settings、Server Profiles 等。

这些页面仍可通过通用列表/表单新增、编辑、复制与删除，并受益于名称校验与去技术化展示；其对象专属交互将在后续版本继续逐页补充。

## 更新与安装相关

- 应用更新：NSIS 安装版使用 `electron-updater` 检查、下载、校验、安装并重启；便携版只检查新版本并手动下载。后续版本不再提供 MSI。

## 通用页禁用交互
- 条目级 `disabled` 不再放在编辑表单中：IKE 网关、IPSec 隧道以及通用 schema 表单（规则、对象、GRE 隧道等）的编辑页已隐藏该字段。
- 列表/选项页通过行内电源按钮启用或停用条目；停用条目显示“已禁用”徽标并灰化，摘要不再显示原始禁用字段值。NAT 与安全策略（Group 菜单支持更改组内全部规则的组、移动组内全部规则到目标规则之前/之后、克隆组内全部规则、删除组内全部规则）页沿用原有列表行启用/停用操作。
- 编辑保存不会改变条目已有的禁用状态；新条目默认启用。

## 经典模式 WebUI 视觉对齐
- 经典模式（`PanosShell`）下的图形化页面统一为 PAN-OS WebUI 风格：页面标题做成浅灰底线 + 黄色选中下划线页签；隐藏说明性长描述；面板工具栏为浅灰渐变、方形边角；表头灰渐变、名称蓝色链接、行内操作图标蓝色/红色。
- 通过 `body[data-ui-style='panos']` 作用到 portal 渲染的抽屉与确认弹窗：灰色渐变标题栏/页脚、方形卡片、灰色区块标题栏、紧凑 28px 输入框与经典按钮（蓝色主按钮/红色危险按钮）。
- 已验证：`network/network-profiles/ike-gateways` 在经典模式下切换后顶部导航、分区侧栏、页签标题、工具条、空状态与新建抽屉样式正确（截图 43/44）；抽屉内容来自同一页面组件，未复制业务逻辑。

## 经典模式独立 WebUI 渲染层
- 之前经典模式只在 `PanosShell` 外壳中复用原生配置页并用 `.panos-content` / `body[data-ui-style='panos']` CSS 换皮；这不等同于 PAN-OS WebUI 图形配置页，原生模式与经典模式的 JSX 结构原本完全相同。
- 现新增真正的经典模式专用渲染入口：`App.tsx` 在经典模式下对已迁移 pageId 路由到 `ClassicWebUiConfigPage`，未迁移页面回退到原页面（仍为复用）。
- 首个迁移页面：`network/ipsec-tunnels`（`ClassicIpsecTunnelsPage.tsx` + `classic-webui.css`）：
  - 独立 DOM/布局：顶部 WebUI 页签标题栏、筛选/添加工具栏、WebUI 风格数据表、行内操作图标；
  - 独立编辑对话框：居中弹窗，内部 `常规` / `高级` 两个页签，标签-控件两列表单，底部取消/确定按钮；不使用原生右侧抽屉与原生表单卡片；
  - 仅复用 IPSec 模型读取/序列化/校验辅助函数与 API 调用，不复用原生页面 JSX；
  - 保留复制、启用/禁用（列表行电源按钮）、删除、保留高级字段等能力。
- 真机 `.94` 验证：经典模式下进入 IPSec 隧道页，确认 `.cw-page` 存在且原生 `.ipsec-page` 未渲染；创建 `ipsectun-cw-v06`（tunnel.10、ikegw-cw-v06、default、高级页签启用监控 10.99.0.2 / monitor-cw-v06）→ 保存 → 列表显示独立 WebUI 表格 → 编辑弹窗回显 → 删除并清理临时资源。
- 第二个迁移页面：`network/network-profiles/ike-gateways`（`ClassicIkeGatewaysPage.tsx`）：
  - 独立 WebUI 页签/工具栏/数据表；居中编辑对话框带 `常规` / `认证` / `高级` 三个页签；
  - 对端静态 IP/FQDN/动态、本地接口、对端/本端 ID、PSK/证书认证、IKE 版本/加密配置文件/交换模式、NAT-T/保活/UDP 校验和/被动模式/分片；PSK 编辑不回显、留空保持；
  - 仅复用 IKE 模型辅助函数，不复用原生页面 JSX；列表行支持复制/启用禁用/编辑/删除；
  - `.94` 验证：经典模式 `.cw-ikegw-page` 渲染、原生 `.ikegw-page` 未渲染；创建 `ikegw-cw-v06`（203.0.113.10、ethernet1/8、PSK、高级页签 NAT-T/保活 20）→ 保存 → 列表 → 编辑回显 → 删除并清理。
- 第三个迁移页面：`network/global-protect/portals`（`ClassicGlobalProtectPortalsPage.tsx`）：
  - 独立 WebUI 页面标题栏、工具栏、数据表；居中编辑对话框带 `常规` / `客户端认证` / `高级` 三个页签；
  - 常规：门户名称、本地接口、IP 地址族、本地 IP、SSL/TLS 服务配置、证书配置文件；
  - 客户端认证：内嵌 WebUI 风格子表格（认证名称、客户端系统、认证配置文件下拉、自动获取动态口令/使用默认浏览器/凭据或证书选项、移除按钮、添加认证配置按钮）；
  - 高级：自定义登录/主页/帮助页面（factory-default 或已有响应页）、TLS 成功/失败日志；
  - 仅复用门户模型辅助函数，不复用原生页面 JSX；`.94` 验证 `gpportal-cw-v06`（ethernet1/8、192.168.240.1/24、认证条目 gp-auth-cw + gp-auth-v06）保存、列表、编辑回显、删除与清理。
- 第四个迁移页面：`network/global-protect/gateways`（`ClassicGlobalProtectGatewaysPage.tsx`）：
  - 独立 WebUI 标题栏/工具栏/数据表；居中编辑对话框带 `常规` / `客户端认证` / `远程用户隧道配置` 三个页签；
  - 常规：网关名称、本地接口、IP 地址族、本地 IP、SSL/TLS 服务配置、证书配置文件、远程用户隧道（无绑定保存时自动创建/更新 GP 网关隧道绑定）；
  - 客户端认证：WebUI 风格嵌套子表格（认证名称、客户端系统、认证配置文件、自动获取动态口令、凭据或客户端证书选项、添加/移除）；
  - 远程用户隧道配置：嵌套子表格（配置名称、源用户、客户端系统、DNS 服务器/后缀、IP 地址池、禁止直连本地网络、添加/移除）；
  - `.94` 验证 `gpgw-cw-v06`（ethernet1/8、tunnel.10 自动绑定、认证条目 gp-auth-cw + gp-auth-v06、隧道配置 gp-users + 10.20.0.0/24）保存、列表、编辑回显、删除与资源清理。
- 第五个迁移页面：`network/routing/routing-profiles/bfd`（`ClassicBfdProfilesPage.tsx`）：
  - 独立 WebUI 标题栏/工具栏/数据表；居中单页编辑对话框（无原生卡片/右侧抽屉）；
  - 字段：名称、主动/被动模式、最小发送/接收间隔（200–10000 ms）、检测倍数（2–255）、Hold 时间（0–120000 ms）、启用多跳与最小接收 TTL（1–254）；
  - `.94` 验证 `bfd-cw-v06`（被动、TX 500、RX 600、检测倍数 4、Hold 1000、多跳 TTL 200）保存、列表、编辑回显、删除。
- 第六个迁移页面：`network/routing/logical-routers`（`ClassicLogicalRoutersPage.tsx`）：
  - 独立 WebUI 标题栏/工具栏/数据表；居中编辑对话框带 `常规` / `接口` 两个页签；
  - 常规：名称、固定 default VRF 只读说明；接口：WebUI 风格复选列表（不用原生 MultiSelect 组件）与“添加接口”输入（把接口名加入候选）；
  - `.94` 验证 `lr-cw-v06`（default VRF + ethernet1/8）保存、列表、编辑回显、删除与清理。
- 第七个迁移页面组：`network/routing/routing-profiles/ospf`、`ospfv3`、`ripv2`、`multicast`、`bgp`（`ClassicRoutingTimerProfilesPage.tsx`）：
  - 独立 WebUI 标题栏、WebUI 水平页签（scope 标签）、筛选/添加工具栏、数据表、居中编辑对话框；
  - 定时器页签（OSPF/OSPFv3 全局与接口、RIPv2 全局、PIM/IGMP、BGP 计时器）使用独立 WebUI 表单与范围校验；列表/编辑/复制/删除；
  - 认证/重分发/MSDP/AFI 等尚未迁移的非定时器页签暂用带提示的共享通用编辑器回退（页面内明确提示），后续继续迁移；
  - `.94` 验证 OSPF 全局页签：`ospf-cw-v06`（7/30/60/120）保存、列表、编辑回显、删除。
- 第八个迁移页面：`network/gre-tunnels`（`ClassicGreTunnelsPage.tsx`）：
  - 独立 WebUI 标题栏/工具栏/数据表；居中编辑对话框带 `常规` / `选项` 两个页签；
  - 常规：名称、隧道接口、本地接口、对端 IP；选项：TTL、复制 TOS、ERSPAN、Keep-Alive（间隔/重试/保持定时器）；
  - 行内复制/启用禁用/编辑/删除；禁用操作在列表行内；保留本地地址 choice 等高级字段；
  - `.94` 验证 `gre-cw-v06`（tunnel.10、ethernet1/8、203.0.113.20、TOS、Keep-Alive 12/4/6）保存、列表、行内禁用、编辑回显、删除与清理。
- 第九个迁移页面：`network/zones`（`ClassicZonesPage.tsx`）：
  - 独立 WebUI 标题栏/工具栏/数据表；居中编辑对话框带 `常规` / `成员` / `高级` 三个页签；
  - 常规：名称、安全域类型（WebUI 单选项带说明，替代原生卡片）；成员：按类型过滤的 WebUI 复选接口列表 + 模式标签 + 当前成员保留；高级：用户/设备识别；
  - `.94` 验证 `zone-cw-v06`（Layer3、成员 ethernet1/8、启用用户识别）保存、列表、编辑回显、删除与清理。
- 第十个迁移页面：`network/interfaces`（`ClassicInterfacesPage.tsx`）：
  - 独立 WebUI 标题栏、六类接口 WebUI 水平页签（以太网/聚合以太网/VLAN/回环/隧道/SD-WAN）、筛选/添加工具栏、数据表（名称、模式、IPv4 地址、MTU、备注、操作）；
  - 新建使用 WebUI 槽位/编号弹窗（预览自动生成的接口名、选择模式；拒绝越界和重名），确定后进入编辑对话框；
  - 编辑对话框带 `常规` / `IPv4` 两个页签：名称、模式、备注、IPv4 地址/地址对象行、MTU；非 Layer3 模式提示不支持 IPv4；沿用 `validateEditor` 的 MTU 与地址校验；
  - 行内复制/编辑/删除；`.94` 验证 `ethernet1/9`（Layer3、192.168.241.1/24、MTU 1500、备注）创建、列表、编辑回显、删除与清理。

## 按真实 WebUI 重建（进行中）

- 参考来源：直接登录 `.94` 真实 PAN-OS 11.1.4 WebUI，用 Playwright 抓取页面 DOM、分组表头、底部操作条、弹窗字段与计算样式；参考截图仅本地保留，不提交到仓库（`preview-v*/` 已加入 `.gitignore`）。
- 真实页面骨架：没有自创的页面标题 tab / 顶部 Add 工具条 / 行内复制编辑删除图标；实际是“左侧图标导航 + 顶部全局搜索 + 分组表头网格（选择框、斑马纹）+ 底部操作条”，弹窗为居中 800px、灰标题栏、胶囊按钮。
- 新增公共组件 `classic/CwKit.tsx` 与 `classic/cwui.css`：`CwSearchBar`、`CwGrid`（两行分组表头/选择/斑马纹）、`CwActionBar`、`CwDialog`、表单/弹窗页签/子网格等，尺寸和颜色按真实 WebUI 提取值。
- 已按新框架重建 `network/ipsec-tunnels`（`ClassicIpsecTunnelsPage.tsx`）：
  - IPSec 隧道列表：搜索、13 列真实分组表头、选择框、底部 `Add/Delete/Enable/Disable/PDF-CSV`；不再有行内复制/编辑/删除图标，点击名称进入编辑；
  - Add/Edit 弹窗：800px、`General` / `Proxy IDs` 页签；字段顺序与真实 WebUI 对齐：Name、Tunnel Interface、Type、Address Type、IKE Gateway、IPSec Crypto Profile、Show Advanced Options、Comment；高级选项就地展开（重放保护/反重放窗口、ToS、IPSec 模式、GRE 封装、Tunnel Monitor 分组）；Proxy IDs 使用 IPv4/IPv6 子页签 + 子网格 + Add/Delete；
  - 轮询选择行后批量启用/禁用/删除；操作写入候选配置；`.94` 验证创建、列表、编辑回显、行选择禁用、删除、Proxy IDs 保存与清理。
  - 仍待补齐：Manual Key、GlobalProtect Satellite 两个 Type 分支及其他 ISec 高级字段；当前弹窗中这两个类型为禁用占位，不能当作已完成。
- 第二个 v2 页面：`network/network-profiles/ike-gateways`（`ClassicIkeGatewaysPage.tsx`）：
  - 列表：真实 16 列分组表头（Local Address / Peer ID / Local ID / IKE Advanced Options）、搜索、选择框与底部操作条；点名称编辑；
  - 弹窗：600px，`General` / `Advanced Options` 两个页签；General 字段顺序与真实 WebUI 对齐（Name、Version、Address Type、Interface、Local IP Address、Peer IP Address Type、Peer Address、Authentication、Pre-shared Key / Confirm Pre-shared Key、Local/Peer Identification、Comment）；Advanced Options 分 Common Options、IKEv1/IKEv2、Dead Peer Detection，DPD 支持 Interval/Retry；
  - 模型补充 IPv6 和 DPD 字段读写；`.94` 验证 `ikegw-v2-v06`（IKEv1、PSK、ethernet1/8、203.0.113.10、开启 NAT 穿透、DPD 5/5）保存、编辑、禁用、删除与清理；
  - 仍待补齐：IKEv2 的 Require Cookie/Send Peer ID/PQ/PPK 等高级字段以及 Certificate 模式的高级细节。
- 第三个 v2 页面：`network/routing/routing-profiles/bfd`（`ClassicBfdProfilesPage.tsx`）：
  - 列表：真实 7 列单行表头、搜索、选择框、底部 `Add / Delete / Clone / PDF-CSV`；支持 Clone；
  - 弹窗：400px、无页签，字段 Name、Mode（Active/Passive）、Desired/Required Minimum Intervals、Detection Time Multiplier、Hold Time、Enable Multihop、Minimum Rx TTL（未启用 multihop 时禁用并显示范围提示）；
  - `.94` 验证 `bfd-v2-v06`（被动、500/600、倍数 4、Hold 1000、多跳 TTL 200）创建、编辑、Clone 预填、删除与清理；
  - 已知差异：真实 WebUI 列表会显示内置 `default` 行，而当前页面只显示候选配置中显式的 entry；默认行处理待补。
- 第四个 v2 页面：`network/gre-tunnels`（`ClassicGreTunnelsPage.tsx`）：
  - 列表：真实 8 列单行表头、搜索、选择框、底部 `Add / Delete / Enable / Disable / PDF-CSV`；禁用行名称灰显；
  - 弹窗：800px、无页签，字段顺序对齐（Name、Interface、Local Address、Peer Address、Tunnel Interface、TTL、Copy ToS、ERSPAN、Keep Alive 分组：Interval/Retry/Hold Timer）；Local Address 字段为可选项；
  - `.94` 验证 `gre-v2-v06`（ethernet1/8、tunnel.10、203.0.113.20、复制 TOS、Keep Alive 12/4/6）创建、编辑、禁用（灰显）、删除与清理；
  - 已知约束：设备对 `local-address/ip` 做引用校验，直接填候选接口 IP 会报 `not a valid reference`；真实 WebUI 下拉应该只提供合法接口地址。当前页面保留该字段，但本次未验证带 Local Address 的保存。
- 第五个 v2 页面：`network/global-protect/portals`（`ClassicGlobalProtectPortalsPage.tsx`）：
  - 列表：搜索、真实列（NAME/LOCATION/INTERFACE/IP/SSL-TLS/认证/证书/INFO）、选择框，底部 `Add / Delete / Generate Ticket / PDF-CSV`；Generate Ticket 已实现弹窗（Portal/Request/Duration/Ticket，调用 GlobalProtect portal ticket op）；真机验证需门户已提交、配置 SSL/TLS 且至少有一个客户端认证配置（认证配置文件需带 allow-list）；未提交门户会返回 portal/vsys 校验错误；
  - 弹窗：800px、**左侧垂直页签**（General / Authentication / Portal Data Collection / Agent / Clientless VPN / Satellite）；
  - General 已实现：Name、Network Settings（Interface、IP Address Type、IPv4/IPv6 Address）、Appearance（factory-default 或已有自定义页面）、Log Settings（成功/失败 SSL 握手、Log Forwarding 使用 shared `log-settings/profiles` 下拉）；
  - Authentication 已实现：Server Authentication、Client Authentication 网格、Add/Delete/Clone/Move Up/Move Down，以及 600px 的 `Client Authentication` 子弹窗（OS、认证配置文件、SoftToken、默认浏览器、用户名/密码标签、认证消息、允许凭据或客户端证书）；
  - `.94` 验证 `gpportal-v2-v06`（ethernet1/8、认证条目 gp-auth-cw + gp-auth-v2-v06）创建、编辑回显、删除与清理；
  - Agent 已实现 Agent User Override Key、Trusted Root CAs 与 Client Configurations 表（含 OS 多值标签选择、Refresh Config、IPv4/IPv6 Internal Host Detection、MDM Address/Port、Third-Party VPN Clients（标签输入）、Internal/External Gateways 与发现超时、Authentication Override（生成/接受 Cookie、有效期与加解密证书）、Agent UI（覆盖密码、卸载密码、覆盖时长/次数、已有 Welcome Page 选择）、Custom Checks（Windows 注册表键/值与 macOS Plist/键）、HIP Collection（Collect HIP Data/Max Wait Time/Certificate Profile、Windows 注册表键/值、macOS Plist/键、Windows/macOS/Linux 进程列表、Exclusion Categories（厂商/产品））、GP App Config（任意键/值条目）、Machine Account Exists with Serial Number、Client Certificate（Local/SCEP）、凭据保存、2FA、源用户（标签输入）、证书配置文件）；宽表支持横向滚动；Clientless VPN 已实现主机名、Zone、DNS Proxy、登录/非活动超时、最大用户与排除域名；Satellite 已实现根 CA、证书模式、证书生命周期与 Satellite Configurations（源用户/设备序列号标签输入）；Portal Data Collection 已实现 Certificate Profile（配置选择）与 Custom Checks（Mac plist / Windows registry，含 Mac/Windows 子页签、增删与自动生成条目名）；
  - Local IP 下拉已接入接口 IP 候选（当前设备显示 `10.115.100.1/24`）；Generate Ticket 已在已提交门户上验证成功（返回 `B018-B4C9` 形式票据）；Client Configurations 的其余隐藏字段（如 agent-config 等）与 Satellite 的部分高级字段仍保留原值。
- 第六个 v2 页面：`network/global-protect/gateways`（`ClassicGlobalProtectGatewaysPage.tsx`）：
  - 列表：真实列（NAME/LOCATION/LOCAL INTERFACE/LOCAL IP/TUNNEL/MAX USER/INFO）、搜索、选择、底部 `Add / Delete / PDF-CSV`；
  - 弹窗：870px、左侧垂直页签（General / Authentication / Agent / Satellite）；
  - General 已实现：Name、Network Settings、Log Settings（Log Forwarding 使用 shared `log-settings/profiles` 下拉）；
  - Authentication 已实现：Server Authentication、共享的客户端认证网格/子弹窗、`Block login for quarantined devices`；
  - Agent 已按真实页签加入 7 个横向子页签：`Tunnel Settings / Client Settings / Client IP Pool / Network Services / Connection Settings / Video Traffic / HIP Notification`；Tunnel Settings 保留 Tunnel Mode、Tunnel Interface、Max User、Enable IPSec、GlobalProtect IPSec Crypto、Enable X-Auth、Group Name/Password、Skip Auth，未启用隧道时字段按真实页面禁用但仍显示；Satellite Tunnel 已移至 Satellite 页签；Client Settings 为远程用户隧道配置表，OS、源用户、DNS Servers、DNS Suffixes、IP Pools 使用标签输入，并支持 Authentication Override（Generate Cookie、Accept Cookie、Cookie Lifetime、Cookie 加解密证书）、Source Address（Region/IP token 输入，支持多值；Region 候选来自 predefined/vsys region 并在保存前校验）、Retrieve Framed IP Address、Authentication Server IP Pool 与 Split Tunneling 的 Access/Exclude Access Route、Include/Exclude Applications 与 Include/Exclude Domains；Client IP Pool 为 IP 地址池；Network Services 已实现 Inheritance Source（接口下拉）、Primary/Secondary DNS、Primary/Secondary WINS、Inherit DNS Suffixes、DNS Suffix，并保留 GlobalProtect DHCP；Connection Settings 为 Session and Roles + Security Restrictions；HIP Notification 为 HIP 通知；Video Traffic 已实现 Exclude video traffic 与 Applications 多选标签输入；
  - `.94` 验证 `gpgw-v2-v06`（ethernet1/8、tunnel.10、认证条目 gp-auth-cw、隧道配置 gp-tunnel-v2/10.20.0.0/24）创建、绑定生成、编辑回显、删除与清理；
  - Satellite 已按真实页面加入 3 个横向子页签：`Tunnel Settings / Network Settings / Route Filter`；Tunnel Interface 选择器位于 Satellite > Tunnel Settings，未启用隧道或无卫星隧道时其余字段按真实页面禁用；
  - 仍需补齐：Satellite 的部分高级字段；Client Settings 的 Source Address 区域使用 CwTagSelect 多选下拉，IP 地址仍为标签输入；Network Services 的 DNS/WINS 仍使用输入框而非真实下拉；Video Traffic 的 Applications 未提供真实视频应用候选列表；列表最左侧的 22px 展开列。
- 第七个 v2 页面：`network/zones`（`ClassicZonesPage.tsx`）：
  - 列表：真实 17 列、两行分组表头（User-ID / Device-ID / Pre-NAT Identification 分组）、搜索、选择框、底部 `Add / Delete / PDF-CSV`；
  - 弹窗：800px 无页签双栏；左列 Name、Log Forwarding（shared profile 下拉）、Type、Interfaces 成员（只显示符合当前类型的候选接口）、Zone Protection（Zone Protection Profile 下拉、Packet Buffer、L3/L4 Header Inspection）、Pre-NAT Identification；右列 User Identification ACL / Device-ID ACL（Enable + INCLUDE/EXCLUDE 列表）；
  - 数据层新增网络/ACL/Pre-NAT 字段读写；`applyZoneEditor` 仍负责 type/member/User-ID/Device-ID，额外字段在 v2 页面补齐；旧的 v1 页面编辑时不会删除已有未知字段；
  - `.94` 验证 `zone-v2-v06`（ethernet1/8、User-ID+Device-ID、双向 ACL、Pre-NAT User-ID/Source Lookup、Packet Buffer、Header Inspection）创建、编辑回显、删除与清理；
  - 已知差异：ACL 列表为了逐项删除采用行内 × + 输入框 Add，而非真实的小网格 Add/Delete；`enable-preserve-prenat-user-info` 已实现；其余附加字段未实现。
- 第八个 v2 页面：`network/routing/logical-routers`（`ClassicLogicalRoutersPage.tsx`）：
  - 列表：NAME / VRF / INTERFACES、搜索、选择框、底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗：600px、`General / Interfaces` 两个页签，General 为 Name + 固定的 default VRF，Interfaces 为成员接口勾选和手工添加接口名；
  - `.94` 验证 `lr-v2-v06`（ethernet1/8、tunnel.10）创建、编辑回显、删除与清理；
  - **无真实基线**：设备 Advanced Routing 关闭，真实 WebUI 导航中不显示 Logical Routers。以上结构是按既有 WebUI 约定和 v1 字段推断，不能宣称已与真实页面逐像素对齐；需要开启 Advanced Routing 或用户提供参考后才能补基准。
- 第九个 v2 页面：`network/interfaces`（`ClassicInterfacesPage.tsx`）：
  - 顶部页签合并为真实 5 个（Ethernet / VLAN / Loopback / Tunnel / SD-WAN）；聚合接口合并在 Ethernet 页签下，保留 `Add Aggregate Group`；
  - 列表：真实 13 列（INTERFACE / INTERFACE TYPE / MANAGEMENT PROFILE / LINK STATE / IP ADDRESS / VIRTUAL ROUTER / TAG / VLAN-VIRTUAL-WIRE / SECURITY ZONE / SD-WAN INTERFACE PROFILE / UPSTREAM NAT / FEATURES / COMMENT）、搜索、选择框、底部 `Add Interface / Add Aggregate Group / Clone / Delete / PDF-CSV`；
  - 弹窗：740px、`Config / Advanced` 两个页签；Config 为 Interface Name、Comment、Interface Type；Advanced 为 IPv4 地址子表和 MTU；创建时通过编号/类型生成接口名；
  - `.94` 验证 `ethernet1/8`（Layer3、192.168.240.1/24、MTU 1500、comment）创建、编辑回显、删除与清理；
  - 2026-12-24 补齐：通过 `complete` API 合并 Ethernet 1/1–1/24 的未配置行；列表读取并显示 Management Profile、Link State（硬件 op）、IP（含 `Dynamic-PPPoE`/`Dynamic-DHCP Client` 等动态地址）、Virtual Router、Tag、VLAN / Virtual-Wire（`/network/vlan` 与 `/network/virtual-wire` 绑定）、Security Zone、SD-WAN Interface Profile、Upstream NAT；名称前补接口类型图标；13 列改为换行表头并调整列宽；未配置行可点击进入新建弹窗。
  - 仍存差异：`FEATURES` 列（DHCP/LLDP/LACP/Netflow/IPSec/IKE/GP/QoS 等功能汇总）仍未实现；Netflow Profile 未实现；无 `Add Subinterface`/子接口；未配置端口的 Link State 使用 unknown 图标；列表无选择框列（与真实页面一致），行点击选择，未配置行不可选；真实页面 24 个默认行具有更精确的运行时 link state。
- 经典 IKE Crypto / IPSec Crypto 专用页（`ClassicCryptoProfilesPage.tsx` + `cwui` 有序列表）：
  - IKE 列表 5 列（NAME / ENCRYPTION / AUTHENTICATION / DH GROUP / KEY LIFETIME），IPSec 列表 7 列（NAME / ESP/AH / ENCRYPTION / AUTHENTICATION / DH GROUP / LIFETIME / LIFESIZE）；搜索、选择、底部 Add/Delete/Clone/PDF-CSV。
  - IKE 弹窗 800px：Name；左列 DH GROUP、AUTHENTICATION，右列 ENCRYPTION、Timers（Key Lifetime 单位/数值、最小生命周期提示、IKEv2 Authentication Multiple）；三组有序列表支持 Add/Delete/Move Up/Move Down，行内下拉；IPSec 弹窗含 IPSec Protocol、DH Group、加密/认证有序列表、Lifetime、Enable Lifesize；AH 模式隐藏加密列表并排除 `none`。
  - `.94` 验证 `ikecrypto-cwv06` 与 `ipseccrypto-cwv06`：创建、列表回显、编辑回显、取消，临时项通过 API 清理；表单字段覆盖真实列表/弹窗结构。
  - 仍存差异：真实 WebUI 首次 Add 自动聚焦并展开下拉的细节未完全复刻；未实现列排序/列选择器；help 图标为静态提示；真实弹窗内部分边框/间距仍与 ExtJS 有像素级差异。
- 第十个 v2 页面组：`network/routing/routing-profiles/{ospf,ospfv3,ripv2,multicast,bgp}`（`ClassicRoutingTimerProfilesPage.tsx`）：
  - 作用域页签改为 `CwPageTabs`；定时器作用域使用 `CwKit` 列表（Name + 各定时器字段）、搜索、选择框、底部 `Add / Delete / Clone / PDF-CSV`，弹窗为 600px `CwDialog`（名称 + 数值/布尔定时器字段）；
  - `.94` 验证 OSPF Global Profile：创建 `ospf-v2-v06`（`spf-calculation-delay` 6）→ 列表显示 → 编辑回显 → 删除与清理；
  - 仍存在通用回退：每个页面的 Auth / Interface / Redistribution / AFI / Dampening / Filtering / MSDP 等**非定时器作用域仍使用 `WebUiScopeEditor`**；
  - 真实基线缺失：Advanced Routing 关闭，真实 WebUI 不显示 OSPF/OSPFv3/RIPv2/multicast/BGP 页面；上面的布局是按既有 WebUI 约定推断。
- 经典通用页已接入（`ClassicGenericWebUiPage.tsx` + `WebUiScopeEditor classic`）：
  - `renderClassicRoute` 现在把所有 `handling=config` 的 WebUI 页面都留在经典模式内，不再回退到 `renderRoute()` 的原生页面；
  - 通用页使用 `CwPageTabs` 列出作用域，`WebUiScopeEditor` 新增 `classic` 分支：CwKit 搜索条 + 网格（名称 / 配置摘要）+ `Add / Delete / Clone / Enable-Enable toggle / PDF-CSV` + `CwDialog` 编辑入口；
  - 编辑入口在 CwDialog 内使用现有 `ConfigSchemaPage` 表单（其自带“保存到候选配置”，CwDialog 底部提供“关闭”）；新条目先在 CwDialog 里填写名称；
  - 路由页的非定时器作用域也已切换到 classic 分支；
  - `.94` 冒烟：Objects > Regions 列表/编辑弹窗、Objects > Services、Policies > Security（安全/默认规则作用域）、OSPF > Auth Profile 均显示经典通用页与 CwKit 网格；
  - 列表列进一步完善：除“名称 / 配置摘要”外，`WebUiScopeEditor classic` 会从 entry schema 的直接叶字段自动派生最多 3 个列（如 Virtual Wires 的 Interface 1 / Interface 2 / 允许 802.1Q VLAN 标记），列名使用 schema 本地化字段标签；没有直接叶字段时保留“名称/配置摘要”；
  - `.94` 冒烟：Network > Virtual Wires 显示 `名称 / 接口 1 / 接口 2 / 允许 802.1Q VLAN 标记 / 配置摘要`，无 page error；
  - 仍不是真实 WebUI 逐页对齐：通用页的列表列是 schema 派生列而不是真实页面列定义，表单仍是 schema 生成的通用表单；策略规则页的拖动排序等专用交互也尚未恢复。下一步需要按真实 WebUI 为这些配置页补页面专属列表/表单，或由用户确认 schema 通用表单可作为非优先页的验收形态。
- 原生页面回退已在 `webui:*` 路由层面消除；剩余工作是“通用页 → 页面专属真实 WebUI 形态”的逐页升级。
- 页面专属升级：`objects/addresses`（路由 `addresses`，因 WebUI 页 handling=existing 而使用原生路由）：
  - 新增 `ClassicAddressesPage.tsx`；`renderClassicRoute` 直接拦截 `addresses` 路由，不再显示原生 AddressesPage；
  - 列表：真实 5 列（NAME / LOCATION / TYPE / ADDRESS / TAGS）、搜索、选择框、底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗：800px，Name、Description、Type + 地址输入、地址格式帮助、Tags；
  - `.94` 验证 `addr-v2-v06`（IP Netmask 192.168.240.10/32、描述、标记 tag-v2-v06）创建、编辑回显、删除与清理；
  - 已知差异：真实 Tags 是多选下拉，当前是复选列表；真实地址框右侧的 Resolve 未实现；真实 IP Wildcard 校验未验证。
- 页面专属升级：`objects/address-groups`（路由 `addressGroups`）：
  - 新增 `ClassicAddressGroupsPage.tsx`，并在 `renderClassicRoute` 中拦截 `addressGroups` 原生路由；
  - 列表：`NAME / LOCATION / MEMBERS COUNT / ADDRESSES / TAGS`、搜索、选择、底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 460px：Name、Description、Type（Static/Dynamic）；静态组提供 Addresses 网格 + `Browse / Add / Delete`（Browse/Add 都会打开地址选择弹窗）；动态组提供 Filter；Tags 复选列表；
  - `.94` 验证 `addrg-v2-v06`（静态、addr-v2-v06 + addr-v2-v07、tag-v2-v06）创建、编辑回显、删除与清理；
  - 已知差异：Addresses 网格底色为白色而非真实黄色；Browse/Add 共用同一个地址选择弹窗；Tags 仍为复选列表；动态组 Filter 仅按 schema 实现，未在真机验证。
- 页面专属升级：`objects/service-groups`（路由 `serviceGroups`）：
  - 新增 `ClassicServiceGroupsPage.tsx`，并在 `renderClassicRoute` 中拦截 `serviceGroups` 原生路由；
  - 列表：`NAME / LOCATION / MEMBERS / SERVICES / TAGS`、搜索、选择、底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 400px：Name、Services 网格 + `Add / Delete`（Add 打开服务选择弹窗）、Tags 复选列表；
  - `.94` 验证 `svcgrp-v2-v06`（svc-v2-v06 + svc-v2-v07、tag-v2-v06）创建、编辑回显、删除与清理；
  - 已知差异：真实 Services 网格底色为黄色、Tags 为多选下拉；当前为白色网格 + 复选列表。
- 3 个 handling=existing 的 WebUI 页（addresses / addressGroups / serviceGroups）已全部改为经典 v2 专属页面。
- 页面专属升级：`objects/services`（`ClassicServicesPage.tsx`）：
  - 列表：`NAME / LOCATION / PROTOCOL / DESTINATION PORT / TAGS`、搜索、选择、底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 700px：Name、Description、Protocol（TCP/UDP 单选）、Destination Port、Source Port（含端口说明）、Session Timeout（Inherit / Override + 超时值）、Tags 复选；
  - `.94` 验证 `svc-v2-v06`（TCP 8443、源端口 1024-2048、Override 3600、tag-v2-v06）创建、编辑回显、删除与清理；
  - 已知差异：只显示配置树中的自定义服务，**不显示真实 WebUI 的预定义服务（service-http/service-https）**；TCP Half Close / Time Wait Timeout 不在表单中，但保存时会保留已有值；Tags 为复选列表。
- 页面专属升级：`objects/tags`（`ClassicTagsPage.tsx`）：
  - 列表：`NAME / LOCATION / COLOR / COMMENTS`、搜索、选择、底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 400px：Name、Color 下拉（None + 41 种真实颜色标签，映射 color1..color17/color19..color42）、Comments；
  - `.94` 验证 `tag-v2-v07`（Red / color1、注释）创建、编辑回显、删除与清理；
  - 已知差异：只显示配置树中的自定义标记，不显示真实 WebUI 预定义 `Sanctioned` 行；颜色下拉当前只显示文本颜色名，不显示色块。
- 页面专属升级：`objects/application-groups`（`ClassicApplicationGroupsPage.tsx`）：
  - 列表：`NAME / LOCATION / MEMBERS / APPLICATIONS / FILTERS / GROUPS`、搜索、选择、底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 400px：Name、APPLICATIONS 成员网格 + `Browse / Add / Delete`（Browse/Add 共用成员选择弹窗）；成员选择来自自定义 application、application-filter、application-group；
  - `.94` 验证 `appgrp-v2-v06`（成员 app-v2-v06）创建、编辑回显、删除与清理；
  - 已知差异：**不显示/不可添加 PAN-OS 预定义应用程序**（真实 WebUI 的 Applications 浏览器包含数千条预定义应用）；Browse/Add 共用选择弹窗；Tags 无（真实页面也没有）。
- 页面专属升级：`objects/dynamic-user-groups`（`ClassicDynamicUserGroupsPage.tsx`）：
  - 列表：`NAME / USERS / TAGS`、搜索、选择、底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 460px：Name、Description、Match 文本框、`Add Match Criteria`（当前提供标记 + AND/OR 的简化条件生成器，追加 `'tag'` 到 Match）、Tags 复选；
  - `.94` 验证 `dug-v2-v06`（Match `'tag-v2-v06'`、tag-v2-v06）创建、编辑回显、删除与清理；
  - 已知差异：USERS 列当前固定显示 `—`，不能像真实 User-ID 那样计算当前匹配用户；Add Match Criteria 仅支持标记条件，真实条件构建器可能支持更多属性与组合；Tags 为复选列表。
- 页面专属升级：`objects/regions`（`ClassicRegionsPage.tsx`）：
  - 列表：`NAME / LOCATION / IP / LATITUDE / LONGITUDE`、搜索、选择、底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 460px：Name、Latitude、Longitude、IP Addresses 列表（输入 + Add + 逐项删除）；
  - `.94` 验证 `region-v2-v06`（37.7749 / -122.4194、地址 192.168.240.0/24）创建、编辑回显、删除与清理；
  - 真实弹窗基准缺失：点击真实 Add 后出现 Welcome 弹窗，未能取得 Regions 弹窗字段；当前弹窗按 schema + 列表列推断，不能宣称与真实弹窗一致。
- 页面专属升级：`objects/schedules`（`ClassicSchedulesPage.tsx`）：
  - 列表：`NAME / LOCATION / RECURRENCE / TIMES`、搜索、选择、底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 700px：Name、Recurrence（Daily / Weekly / Non-recurring）；Daily 为 START TIME/END TIME 行；Weekly 增加 DAY OF WEEK 列；Non-recurring 使用 `YYYY/MM/DD@HH:MM` 的开始/结束时间；
  - `.94` 验证 `sched-v2-v06`（Daily 08:00-17:00）创建、编辑回显、删除与清理；
  - 真实周计划网格的结构已取样（DAY OF WEEK/START TIME/END TIME）；Non-recurring 网格字段未单独取样；当前 Delete 按钮删除最后一行，而不是真实网格中的选中行（每行也有单独移除按钮）。
- 页面专属升级：`objects/dynamic-block-lists`（`ClassicExternalDynamicListsPage.tsx`）：
  - 列表：`NAME / LOCATION / DESCRIPTION / SOURCE / CERTIFICATE PROFILE / FREQUENCY`、搜索、选择、底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 600px，两个页签：`Create List`（Name、Type、Description、Source、Certificate Profile、Check for updates、Expand Domain，默认 URL List + Every five minutes）与 `List Entries And Exceptions`（Exceptions 添加/移除）；
  - `.94` 验证 `edl-v2-v06`（URL 类型、来源 URL、Every 5 minutes、例外 192.168.1.5）创建、编辑回显、删除与清理；
  - 已知差异：未实现真实页面的 Server Authentication 用户名/密码、Test Source URL、Append trailing slash 提示、列表分组显示、Move Top/Up/Down/Bottom、Import Now、List Capacities、Group By Type；List Entries 仅支持 Exceptions，不支持手工列表条目；Certificate Profile 为文本框而非真实下拉；默认类型/频率按真实弹窗抓取结果（URL List / Every 5 minutes）。
- 页面专属升级：`objects/security-profile-groups`（`ClassicSecurityProfileGroupsPage.tsx`）：
  - 列表：`NAME / LOCATION / ANTIVIRUS PROFILE / ANTI-SPYWARE PROFILE / VULNERABILITY PROTECTION PROFILE / URL FILTERING PROFILE / FILE BLOCKING PROFILE / DATA FILTERING PROFILE / WILDFIRE ANALYSIS PROFILE`，9 列，表头可换行（CwGrid 新增 `wrapHeaders`）；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 420px：Name + 7 个配置文件下拉（选项来自设备 `profiles/*` 配置树，默认 None）；
  - `.94` 验证 `spg-v2-v06`（Antivirus 选择 virus-v2-v06）创建、编辑回显、删除与清理；
  - 已知差异：GTP / SCTP 配置文件未在弹窗中提供（真实弹窗同样未列出）；列表中尚未包含 Description/Tags（schema 无这些字段）。
- 页面专属升级：`policies/security-rulebase`（`ClassicSecurityPolicyPage.tsx`）：
  - 列表：两行分组表头（Source / Destination 分组）、列 `行号（表头空白）/ NAME / TAGS / TYPE / Source: ZONE ADDRESS USER DEVICE / Destination: ZONE ADDRESS DEVICE / APPLICATION / SERVICE / ACTION / PROFILE / OPTIONS`；无选择框列，行点击选择；默认规则行浅黄底、名称带默认规则齿轮图标且不可选，自定义行可选；底部 `Add / Delete / Clone / Enable / Disable / Move Up / Move Down / PDF-CSV`；
  - 真实页面在无自定义规则时显示的 `intrazone-default` / `interzone-default` 规则会作为只读行合成显示；自定义规则来自 `rulebase/security/rules`；
  - 弹窗 1080px，6 个页签：常规、源、目的、应用程序、服务/URL 类别、操作；常规含 Name、Rule Type（显示 `universal (default)`）、Description 文本域、Tags、Group Rules By Tag（`group-tag`）；字段使用 WebUI 风格 Tag 输入（CwTagInput），可输入多个 Zone / Address / User / Device / Application / Service / Category；可选择 Action / Rule Type / Log Setting / Schedule / Disabled / Negate；
  - `.94` 验证 `sec-v2-v06`（tag-v2-v06、默认 any、application-default、allow）创建、编辑回显、删除与清理；另验证 `sec-move-a/b` 的下移顺序变化与停用；
  - 已知差异：Rule Usage 的 HIT COUNT / LAST HIT / FIRST HIT / APPS SEEN 已实现；Profile 表格列展示；Profile Setting 已支持 None / Profile Group / Profiles 三种方式，Profiles 含 9 类安全配置文件下拉，选项合并当前 vsys 与 shared 的 `profile-group`、`profiles/*`；Audit Comment 已实现（读写规则 entry 的 `audit-comment` 属性，最多 256 字符，并按 `rule-require-audit-comment` / `rule-audit-comment-regex` 做保存校验）；Archive 未实现（真实 WebUI 使用内部会话 API）；source-imsi/imei/nw-slice 仅在 `deviceconfig/setting/gtp=yes` 时显示，默认隐藏；Profile Setting 的 GTP 配置文件选项同样按该开关显示；log-start/log-end/icmp-unreachable/option.disable-server-response-inspection、QoS Marking（IP DSCP / IP Precedence）、Log Forwarding（shared `log-settings/profiles` 下拉）已实现；默认规则仅合成只读行；Move 已实现真实 Move 菜单（Top/Up/Down/Bottom）；Highlight Unused Rules 已实现（按真机 hit-count 灰色高亮，可切换）；Default View 菜单已实现（Default View / Rulebase by Tags / Rulebase by Groups，按首个标签或 Group Rules By Tag 分组）；Test Policy Match 已实现（源/目的区域、源/目的 IP、协议、目的端口、应用，展示匹配规则；区域字段必填，默认取当前选中或首条规则区域）；Override/Revert 未实现；Policy Optimizer 侧栏已实现真实统计（New App Viewer / Rules Without App Controls / Unused Apps / Log Forwarding / Rule Usage），Tag Browser 已实现规则标签计数（含 none）与点击筛选；Rule Usage 侧栏项点击可筛选当前规则列表（未使用/30 天/90 天），顶部优化项仍为只读展示；Applications 建议含自定义应用与 application-group（预定义应用可手输）；Tags 已改为下拉多选（CwTagSelect，可搜索/添加自定义标记）；Zone/Address/User/Device/Application/Service/Category 仍使用 CwTagInput；Address 建议含 address/address-group、shared 与 vsys；Service 建议含 service/service-group、shared 与 vsys；Application 建议含 application/application-group；User 建议读取 local-user-database/dynamic-user-group，Device 建议读取 device-object/hip-profiles，Category 建议读取 custom-url-category。
- 页面专属升级：`policies/nat-rulebase`（`ClassicNatPolicyPage.tsx`）：
  - 列表：两行分组表头，`行号（表头空白）/ NAME / TAGS / Original Packet(SOURCE ZONE, DESTINATION ZONE, DESTINATION INTERFACE, SOURCE ADDRESS, DESTINATION ADDRESS, SERVICE) / Translated Packet(SOURCE TRANSLATION, DESTINATION TRANSLATION)`；无选择框列，行点击选择；底部 `Add / Delete / Clone / Enable / Disable / Move Up / Move Down / PDF-CSV`；
  - 弹窗 800px，3 个页签：常规、原始数据包、转换后数据包；常规为 Name、Description 文本域、Tags、Group Rules By Tag、NAT Type（ipv4/nat64/nptv6）；原始数据包含源区域、目的区域（不能 any）、目的接口、源/目的地址、服务；转换后数据包含源转换（None / Dynamic IP And Port / Persistent Dynamic IP And Port / Dynamic IP / Static IP，含 Interface Address/Translated Address、双向转换）、目的转换（None / Static IP + 地址/端口）；
  - `.94` 验证 `nat-v2-v06`（临时 ethernet1/8 + zone-nat-v2，目的区域 zone-nat-v2，源 Static IP 192.168.250.10）创建、编辑回显、删除与清理；设备当前无区域，测试中临时创建并在 finally 清理；
  - 已知差异：Policy Optimizer 侧栏的 Rule Usage 统计与点击筛选、Tag Browser 规则标签筛选已实现；Default View 菜单已实现（Default View / Rulebase by Tags / Rulebase by Groups）；Reset Rule Hit Counter 已实现（All / Selected，清除运行时命中统计，不修改配置）；Test Policy Match 已实现；Group 支持更改组内全部规则/移动组内全部规则/克隆组内全部规则/删除组内全部规则，Bulk Move to Different Vsys 未实现；Move 已实现真实 Move 菜单；Highlight Unused Rules 已实现（按真机 hit-count 灰色高亮，可切换）；Audit Comment 已实现（`audit-comment` 属性，256 字符，并按 `rule-require-audit-comment` / `rule-audit-comment-regex` 做保存校验），Archive 未实现；Tags 已改为下拉多选（CwTagSelect）；其他多值字段仍使用 CwTagInput；表单不显示 HA Active-Active Binding 与 Disabled（与真实 WebUI 一致，停用通过列表操作），但保存保留原值；目的转换仅支持 Static IP 地址/端口，不支持 DNS rewrite 等额外字段；源转换不包含 fallback 等额外字段；目的接口建议只来自 Ethernet 接口；服务建议只来自自定义 service（未含 service-group）；地址建议只含 address（未含 address-group）；源转换持久类型等额外选项另作兼容保留。
- 页面专属升级：`policies/qos-rulebase`（`ClassicQosPolicyPage.tsx`）：
  - 列表：两行分组表头，`# / NAME / TAGS / Source(ZONE, ADDRESS, USER, DEVICE) / Destination(ZONE, ADDRESS, DEVICE) / APPLICATION / SERVICE / DSCP/TOS / CLASS / SCHEDULE`；底部 `Add / Delete / Clone / Enable / Disable / Move Up / Move Down / PDF-CSV`；
  - 弹窗 800px，7 个页签：常规、源、目的、应用程序、服务/URL 类别、DSCP/ToS、其他设置；源/目的含 Negate；DSCP/ToS 支持 Any 或代码点列表（ef、af11–af43、cs0–cs7）；Other Settings 含 Class 1–8、Schedule、Disabled；
  - `.94` 验证 `qos-v2-v06`（tag-v2-v06、DSCP ef、Class 3）创建、编辑回显、删除与清理；修正了 DSCP 代码点 XML 结构（不得写 `<choice>` 包裹，改为条目下直接放 ef/af/cs 分支）；
  - 已知差异：Rule Usage 的 HIT COUNT / LAST HIT / FIRST HIT 已实现，APPS SEEN 未实现；Default View 已实现；Reset Rule Hit Counter 已实现；Test Policy Match 已实现（区域、源/目的 IP、协议、目的端口）；Group 未实现；Move 已实现真实 Move 菜单；Group Rules By Tag/Audit Comment 未在表单中；DSCP 仅支持标准 ef/af/cs，不支持 ToS/自定义代码点；源/目的用户、设备建议只有 any；地址/服务/应用建议只含自定义对象（未含 address-group/service-group，应用仅自定义）；Rule Usage 与列表的真实后端字段未取。
- 页面专属升级：`policies/pbf-rulebase`（`ClassicPbfPolicyPage.tsx`）：
  - 列表：分组表头 `# / NAME / TAGS / Source(ZONE/INTERFACE, ADDRESS, USER) / Destination(ADDRESS) / APPLICATION / SERVICE / ACTION / Forwarding(EGRESS I/F, NEXT HOP, ENFORCE SYMMETRIC RETURN) / Monitoring(PROFILE, TARGET, DISABLE IF UNREACHABLE) / SCHEDULE`；底部 `Add / Delete / Clone / Enable / Disable / Move Up / Move Down / PDF-CSV`；
  - 弹窗 700px，4 个页签：常规、源、目的/应用程序/服务、转发；转发页支持 Action（forward/discard/no-pbf）、Egress Interface、Next Hop（IP/FQDN）、Monitor Profile、Disable if unreachable、Monitor IP、Enforce Symmetric Return + Next Hop Address List、Schedule；
  - `.94` 验证 `pbf-v2-v06`（源区域 any、Forward ethernet1/8、Next Hop 192.168.240.2）创建、编辑回显、删除与清理；额外验证 `from -> zone -> member=any` 会被设备拒绝，故 ANY 序列化为空 `<zone/>`，读取时回落为 any；
  - 已知差异：Rule Usage 未实现；TARGET 列固定 `—`（active-active-device-binding 未读取/编辑）；Profile 仅支持 monitor profile 文本；Next Hop 单字段自动判断 IP/FQDN；地址/应用/服务建议只含自定义对象；源/目的用户/设备建议只有 any；Group Rules By Tag/Audit Comment 未在表单中；Move 使用上移/下移按钮而非真实 Move 菜单；Default View/Test Policy Match/Reset/Group 未实现。
- 页面专属升级：`policies/application-override-rulebase`（`ClassicApplicationOverridePage.tsx`）：
  - 列表：分组表头 `# / NAME / TAGS / Source(ZONE, ADDRESS) / Destination(ZONE, ADDRESS) / PROTOCOL / PORT / APPLICATION`；底部 `Add / Delete / Clone / Enable / Disable / Move Up / Move Down / PDF-CSV`；
  - 弹窗 700px，4 个页签：常规、源、目的、协议/应用程序；Protocol 为 TCP/UDP，Port 支持单值/范围/逗号列表校验（0–65535），Application 为带自定义应用 datalist 的输入框；
  - `.94` 验证 `appov-v2-v06`（tag-v2-v06、TCP、8080、app-v2-v06）创建、编辑回显、删除与清理；源/目的区域 any 被 XML API 接受；
  - 已知差异：Rule Usage、Default View、Test Policy Match、Reset、Group 未实现；Move 使用上移/下移按钮；`Group Rules By Tag`/`Audit Comment` 未在表单中；schema 的 `source-user` 不在真实弹窗中，本页也不编辑；Application 使用输入框 + 自定义应用建议，不是真实完整应用下拉；地址/区域建议只含自定义对象。
- 页面专属升级：`objects/global-protect/hip-profiles`（`ClassicHipProfilesPage.tsx`）：
  - 列表：`NAME / LOCATION / MATCH / DESCRIPTION`；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 500px：Name、Description、Match 文本框、`Add Match Criteria`（选择 HIP Object + AND/OR 追加到 Match）；匹配表达式最多 2048 字符，描述最多 255 字符；
  - `.94` 验证 `hipprof-v2-v06`（HIP Object `hipobj-v2-v06`、Match `'hipobj-v2-v06'`）创建、编辑回显、删除与清理；
  - 已知差异：Add Match Criteria 仅支持 HIP Object + AND/OR，真实构建器可能支持更多条件；Match 使用单引号包裹对象名（设备同时接受单/双引号）；未显示真实页面的 GlobalProtect 许可证警告；不显示/编辑 HIP 对象定义（另有 HIP Objects 页面）。
- 页面专属升级：`objects/log-forwarding`（`ClassicLogForwardingPage.tsx`）：
  - 列表：`NAME / LOCATION / DESCRIPTION / LOG TYPE / FILTER / PANORAMA / SNMP / EMAIL / SYSLOG / HTTP / QUARANTINE / BUILT-IN ACTIONS`；列表按 profile 的 match 条目展开；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 800px：Name、Description、match 列表，以及嵌套 `Log Forwarding Match` 弹窗（Name、Log Type、Filter、Panorama/Quarantine 复选框、SNMP/Email/Syslog/HTTP 标签输入）；
  - `.94` 验证 `lfp-v2-v06`（match m1、traffic、All Logs、Panorama）创建、编辑回显、删除与清理；配置写入 `shared/log-settings/profiles`；
  - 已知差异：`BUILT-IN ACTIONS` 只读保留，不提供 actions 编辑；配置的 `enhanced-application-logging` 不在表单中；`action-desc` 未编辑；SNMP/Email/Syslog/HTTP 只是自由文本标签输入，没有从服务器配置文件下拉选择；未显示/合成真实页面的预定义 `IoT Security Default Profile` 行；Real 的 Forward Method 复杂编辑器未还原；列表 LOCATION 固定 `shared`。
- 页面专属升级：`policies/authentication-rulebase`（`ClassicAuthenticationPolicyPage.tsx`）：
  - 列表：分组表头 `# / NAME / TAGS / Source(ZONE, ADDRESS, USER, DEVICE) / Destination(ZONE, ADDRESS, DEVICE) / SERVICE / AUTHENTICATION ENFORCEMENT / BYPASS WEB PROXY AUTHENTICATION / LOG SETTINGS`；底部 `Add / Delete / Clone / Enable / Disable / Move Up / Move Down / PDF-CSV`；
  - 弹窗 800px，5 个页签：常规、源、目的、服务/URL 类别、操作；常规含 Bypass Web Proxy Authentication；操作含 Authentication Enforcement、Timeout (min)、Log Forwarding（shared `log-settings/profiles` 下拉）、Log Authentication Timeouts、Disabled；服务默认 `service-http`；
  - `.94` 验证 `authpol-v2-v06`（tag-v2-v06、Bypass、Log Authentication Timeouts、Timeout 60、Service service-http）创建、编辑回显、删除与清理；
  - 已知差异：Rule Usage、Default View、Test Policy Match、Reset、Group 未实现；Move 使用上移/下移按钮；`Audit Comment`/`Group Rules By Tag` 未在表单；Authentication Enforcement 下拉只含 vsys 的 authentication-object，未合并 shared；服务建议为自定义 service；源/目的用户/设备建议只有 any；URL 类别建议只有 any。
- 页面专属升级：`policies/tunnel-inspect-rulebase`（`ClassicTunnelInspectionPage.tsx`）：
  - 列表：分组表头 `# / NAME / TAGS / Source(ZONE, ADDRESS, USER) / Destination(ZONE, ADDRESS) / PROTOCOLS / TUNNEL ID / INSPECTION OPTIONS / SECURITY OPTIONS / MONITOR OPTIONS`；底部 `Add / Delete / Clone / Enable / Disable / Move Up / Move Down / PDF-CSV`；
  - 弹窗 700px，5 个页签：常规、源、目的、检查、Tunnel ID；检查含真实允许协议（`gre`/`gtp`/`ipsec`/`vxlan`，显示为 GRE / GTP-U / Non-encrypted IPSec / VXLAN）、最大层级 1/2、4 个丢弃/返回选项；Tunnel ID 支持 VNI 名称 + 0–16777215 的范围/列表；
  - `.94` 验证 `tunnel-v2-v06`（GRE、Level 2、Drop over max、VNI vni1:100）创建、编辑回显、删除与清理；额外验证 API 拒绝 `ssl`，只接受真实协议关键字；
  - 已知差异：`SECURITY OPTIONS`/`MONITOR OPTIONS`/`zone-assign` 未实现（列表列显示 `—`）；检查页只呈现主要 checkboxes，真实 Inspect/Security/Monitor Options 子选项未逐项还原；Rule Usage、Default View、Test Policy Match、Reset、Group 未实现；Move 使用上移/下移按钮；`Audit Comment`/`Group Rules By Tag` 未在表单中。
- 页面专属升级：`objects/security-profiles/file-blocking`（`ClassicFileBlockingPage.tsx`）：
  - 列表：`NAME / LOCATION / RULE NAME / APPLICATIONS / FILE TYPES / DIRECTION / ACTION`，按 profile 的 rule 展开；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 700px：Name、Description、规则表（NAME / APPLICATIONS / FILE TYPES / DIRECTION / ACTION）及嵌套 `File Blocking Rule` 编辑弹窗；Direction 支持 upload/download/both，Action 支持 alert/block/continue；
  - `.94` 验证 `fbp-v2-v06`（rule r1，applications any、file-types any、direction both、action block）创建、编辑回显、删除与清理；
  - 已知差异：规则使用嵌套编辑弹窗 + 行内 Edit/Clone/Delete 按钮，真实页面是 Add/Delete 表格；Application 使用自定义应用 datalist + any，File Type 使用固定建议（any/exe/dll/zip/pdf/encrypted-rar/encrypted-zip），不是真实完整下拉；未显示预定义 profile 的父级/分组信息（本页按配置树读取，设备配置中无预定义 profile 时将为空）。
- 页面专属升级：`objects/security-profiles/wildfire-analysis`（`ClassicWildfireAnalysisPage.tsx`）：
  - 列表：`NAME / LOCATION / RULE NAME / APPLICATIONS / FILE TYPES / DIRECTION / ANALYSIS`，按 profile 的 rule 展开；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 700px：`Rules / Inline Cloud Analysis` 两个页签；Rules 有 Name、Description、规则表与嵌套 `WildFire Analysis Rule` 弹窗（Applications、File Types、Direction、Analysis public-cloud/private-cloud）；Inline Cloud Analysis 有启用云内联分析复选框；Description 最多 255、profile 名称最多 47、rule 名称最多 31；
  - `.94` 验证 `wfa-v2-v06`（rule r1，any/any、direction both、analysis public-cloud、cloud-inline-analysis yes）创建、编辑回显、删除与清理；
  - 已知差异：rules 使用嵌套编辑弹窗，真实页面是 Add/Delete 表格；Application/File Type 使用自由标签 + datalist，不是真实完整下拉；`mica-engine-wildfire-rules` 不编辑但保留；LOCATION 固定 vsys1，未识别真实预定义 `default` 的 Predefined；未显示 WildFire 许可证警告。
- 页面专属升级：`objects/security-profiles/data-filtering`（`ClassicDataFilteringPage.tsx`）：
  - 列表：`NAME / LOCATION / DATA CAPTURE / DATA PATTERN / APPLICATIONS / FILE TYPES / DIRECTION / ALERT THRESHOLD / BLOCK THRESHOLD / LOG SEVERITY`，按 rule 展开；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 800px：Name、Description、Data Capture、规则表与嵌套 `Data Filtering Rule` 弹窗（Data Pattern 下拉、Applications、File Type、Direction、Alert/Block Threshold、Log Severity）；阈值 0–65535，日志级别 informational/low/medium/high/critical；
  - `.94` 验证 `dfp-v2-v06`（规则 `rule-1`、Data Pattern `dp-v2-v06`、data-capture yes、alert 1、block 2、severity high）创建、编辑回显、删除与清理；额外验证 API 拒绝 `data-object any`，必须先有 Data Pattern 对象；
  - 已知差异：规则使用嵌套编辑弹窗与行内 Edit/Clone/Delete，真实页面是 Add/Delete 表格；rule 名称不显示，用户不编辑，内部自动生成 `rule-N`；Data Pattern 下拉只读取 vsys 的 `profiles/data-objects`；Applications/File Types 仍为自由标签 + datalist；未合成真实页面的预定义行；列表 LOCATION 固定 vsys1。
- 页面专属升级：`policies/ssl-decryption-rulebase`（`ClassicDecryptionPolicyPage.tsx`）：
  - 列表：分组表头 `# / NAME / TAGS / Source(ZONE, ADDRESS, USER, DEVICE) / Destination(ZONE, ADDRESS, DEVICE) / URL CATEGORY / SERVICE / Decrypt Options(ACTION, TYPE, DECRYPTION PROFILE, LOG SETTINGS, LOG SUCCESSFUL SSL HANDSHAKE, LOG UNSUCCESSFUL SSL HANDSHAKE)`；底部 `Add / Delete / Clone / Enable / Disable / Move Up / Move Down / PDF-CSV`；
  - 弹窗 800px，5 个页签：常规、源、目的、服务/URL 类别、选项；选项含 Action（No Decrypt/Decrypt）、Type（SSL Forward Proxy/SSH Proxy/SSL Inbound Inspection）、Decryption Profile、Log Forwarding（shared `log-settings/profiles` 下拉）、Log Successful/Unsuccessful SSL Handshake；服务默认 any；
  - `.94` 验证 `dec-v2-v06`（action decrypt、type ssl-forward-proxy、profile decprof-v2-v06、log-success yes）创建、编辑回显、删除与清理；临时 seed 并清理 decryption profile 与 tag；
  - 已知差异：SSL Inbound Inspection 需要证书选择，本页未实现并在保存时明确阻止；Rule Usage、Default View、Test Policy Match、Reset、Group 未实现；Move 使用上移/下移按钮；`Audit Comment`/`Group Rules By Tag` 未在表单；源/目的用户、设备建议只有 any；URL 类别建议只有 any；服务建议为自定义 service；Decryption Profile 只读 vsys 的 profiles/decryption 名称。
- 页面专属升级：`policies/dos-rulebase`（`ClassicDosProtectionPage.tsx`）：
  - 列表：分组表头 `# / NAME / TAGS / Source(ZONE/INTERFACE, ADDRESS, USER) / Destination(ZONE/INTERFACE, ADDRESS) / SERVICE / Protection(ACTION, AGGREGATE, CLASSIFIED, SCHEDULE, LOG FORWARDING)`；底部 `Add / Delete / Clone / Enable / Disable / Move Up / Move Down / PDF-CSV`；
  - 弹窗 600px，4 个页签：常规、源、目的、选项/保护；源/目的含 Type（ZONE/INTERFACE）、列表、地址、用户、取反；选项/保护含 Service、Action（Deny/Allow/Protect）、Schedule、Log Forwarding（shared `log-settings/profiles` 下拉）、Aggregate、Classified Profile、Address（source-ip-only/destination-ip-only/src-dest-ip-both）；
  - `.94` 验证 `dos-v2-v06`（zone-dos-v2、action allow、address/service any）创建、编辑回显、删除与清理；额外验证 API 拒绝 `from/to zone any`，需要配置真实 zone（临时 seed 并清理 ethernet1/8 + zone-dos-v2）；
  - 已知差异：INTERFACE 类型可切换但接口列表未从网络配置读取（自由输入，未验证）；`Protect` 要求选择已有的 DoS Profile（只读 vsys `profiles/dos-protection`），本页不创建 DoS Profile；源/目的用户建议只有 any；地址/服务建议只含自定义对象；Rule Usage、Default View、Test Policy Match、Reset、Group 未实现；Move 使用上移/下移按钮；`Audit Comment`/`Group Rules By Tag` 未在表单。
- 页面专属升级：`objects/authentication`（`ClassicAuthenticationEnforcementPage.tsx`）：
  - 列表：`NAME / LOCATION / AUTHENTICATION METHOD / AUTHENTICATION PROFILE`；读取 vsys 与 shared 两处 authentication-object，底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 480px：Name、Authentication Method（web-form/browser-challenge/no-captive-portal）、Authentication Profile（从 shared/authentication-profile 读取的 datalist）、Message；新建可选 Location（vsys/shared）；
  - `.94` 验证 `authenf-v2-v06`（vsys、web-form、message）创建、编辑回显、删除与清理；
  - 已知差异：真实页面预定义 `default-web-form`/`default-browser-challenge`/`default-no-captive-portal` 在本设备配置树中不存在，本页未合成 Predefined 行；LOCATION 显示 vsys/shared 而非 Predefined；Location 选择仅新建时可见（真实弹窗未显示该字段）；Authentication Profile 为 datalist 而不是真实下拉；Message 最多 3200 字符。
- 页面专属升级：`objects/custom-objects/url-category`（`ClassicUrlCategoryPage.tsx`）：
  - 列表：`NAME / LOCATION / TYPE / MATCH`，MATCH 显示前两个站点及剩余数量；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 550px：Name、Description、Type（URL List / Category Match）、站点多行文本（每行一个 URL/域/主机名，最多 255 字符/条）；
  - `.94` 验证 `urlcat-v2-v06`（URL List，`example.com/`、`*.example.org/`、`max.example.net/path`）创建、编辑回显、删除与清理；配置写入 `profiles/custom-url-category`；
  - 已知差异：站点使用多行文本而非真实 SITES 网格 + Add/Delete/Import/Export；未实现 Append trailing slash 提醒与 URL Category Exceptions；`Category Match` 类型可选但站点/类别语义未在真机验证（仅按同一 list 字段保存）；MATCH 列是本页预览，不是真实完整匹配表达式；未合成真实页面的预定义行。
- 页面专属升级：`network/dhcp`（`ClassicDhcpPage.tsx`）：
  - 列表：Server `INTERFACE / MODE / PROBE IP / OPTIONS / IP POOLS / RESERVED`，IP Pools 列提供 `View Allocation` 入口（打开 DHCP Server IP Allocation 窗口），Relay `INTERFACE / IPv4 ENABLED / IPv4 SERVERS / IPv6 ENABLED / IPv6 SERVERS`；顶部页签 `DHCP Server / DHCP Relay` 不再显示计数；底部 `Add / Delete / PDF-CSV`；
  - 弹窗：Server 700px，`Lease / Options` 两个页签；Lease 含 Ping IP、Lease、地址池与保留地址；Options 含继承来源、网关/子网掩码/DNS/DNS 后缀、WINS/NIS/NTP/POP3/SMTP 与自定义 DHCP 选项；Relay 400px，DHCPv4/DHCPv6 两段；
  - `.94` 应用内验证：DHCP Server/Relay 真实列表表头、Server 700px 与 Relay 400px 弹窗、Lease/Options 页签、底部 PDF/CSV；本次只打开并取消，未修改配置；
  - 已知差异：OPTIONS 列为多行摘要，点击可打开 Server 的 Options 页签；IP Pools/Reserved 仍为行内文本/输入表格；Server Options 已改为左侧标准选项/右侧自定义选项两栏布局；标准选项仍按“网络与 DNS / 高级”分组；自定义选项表格在 700px 弹窗内会横向滚动；IP Pools 的 `View Allocation` 已实现，读取 `<show><dhcp><server><lease><interface>…</interface></lease></server></dhcp></show>`；仅运行中的 DHCP Server/接口会返回租约，候选配置未提交时设备会返回 `invalid interface name`。租约 XML 解析以示例 XML 单测覆盖。
- 页面专属升级：`network/dns-proxy`（`ClassicDnsProxyPage.tsx`）：
  - 列表：`NAME / LOCATION / ENABLED / INTERFACES / PRIMARY DNS / SECONDARY DNS / DNS SERVER PROFILE / CACHE ENABLED / STATIC DNS COUNT`；底部 `Add DNS Proxy / Delete / Refresh`；
  - 弹窗 800×500：顶部 Name、Location、Enable、Listening Interfaces、Default DNS 或 DNS Server Profile；页签 `DNS Proxy Rules / Static DNS Entries / Advanced`；规则和静态条目使用行内表格，Advanced 为缓存/查询设置；
  - `.94` 应用内验证：DNS Proxy 经典列表、800×500 弹窗、三个页签与 Advanced 内容；本次只打开并取消，未修改配置；
  - 已知差异：顶部已改为 Enable/Listening Interfaces 首行、Name/Location 次行；Listening Interfaces 使用 CwTagSelect 多选下拉；Inheritance Source 使用现有接口下拉，Check inheritance source status 运行态入口未实现；规则/静态条目为空时保留表头；仍为行内表格而非真实网格弹窗。
- 页面专属升级：`device/setup`（`ClassicDeviceSetupPage.tsx`）：
  - 复用 `src/renderer/src/lib/deviceSetupGroups.ts` 的分组，按 `Management / Services / Telemetry / Content-ID / WildFire / Session / HSM / ACE` 8 个顶层页签组织；Management 组默认以双列分区展开 18 个 portlet 表单（可切换紧凑卡片视图（卡片按 portlet 分组，共 18 个，不再按内部 scope 重复出现）；双列分区视图将 `system` + `setting` 合并为 General Settings、`secure-conn-server` + `secure-conn-client` 合并为 Secure Communication Settings，显示为 18 个 portlet，并隐藏 scope 编辑器内层重复标题与重复子对象），分区标题按真实 Setup portlet 名称映射（General Settings、Panorama Settings、Secure Communication Settings、Banners and Messages、Logging Settings、SSH Setup 等），其余组仍用第二行 `CwPageTabs` 切换；顶层新增 Operations 页签（保存候选配置/保存与加载命名配置/配置导入/回退到最后保存配置/回退到运行配置/候选与运行配置导出/设备操作（重启、关闭、设备历史）/SNMP Setup 跳转/软件版本摘要/设备信息）与 Interfaces 页签（复用 `ClassicInterfacesPage`）；
  - 内容复用 classic `WebUiScopeEditor`；与原生 `WebUiConfigPage` 共用同一套分组匹配，避免两套规则漂移；
  - `.94` E2E：Device > Setup 进入经典页，Management 组默认显示 18 个双列分区表单（每区独立 scope 表单），可切换“紧凑视图”查看 18 个 portlet 卡片（合并 scope 的 portlet 在一个卡片中渲染全部 scope 表单）；操作、服务、接口、遥测、内容识别、WildFire、会话、HSM、ACE 组页签可见；Operations 页签显示保存候选配置、保存/加载命名配置、配置导入、回退到最后保存配置、回退到运行配置、候选/运行配置导出、设备重启/关闭（仅验证确认框）、Device History（读取升级历史）、提交页入口与软件/设备信息；Interfaces 页签可进入接口列表；
  - 已知差异：Management 已默认双列展开各 scope 表单，并提供紧凑卡片视图；General Settings 与 General Settings and Management Interface 已过滤掉已有独立 scope 的子对象（NAT/Jumbo/NAT64/Panorama/Route/SNMP/SSH 等）；Device Setup 各 scope 的布尔选项以复选框呈现（按 schema 默认值显示勾选状态，标签与复选框同行）；各 scope 及各嵌套子对象的 leaf 字段（含原本被折叠的可选字段）已展开，并采用左侧标签/右侧控件的横向布局；已拆分出 General Settings、Management Interface、Authentication Settings、Policy Rulebase Settings、Logging Settings、Device Certificate，并合并 Secure Communication Settings；剩余管理字段显示为 Other Management Settings；Logging Service 使用真实名称；Device Certificate 目前为只读状态，不执行证书获取/吊销；顶层已接入 Operations 与 Interfaces；防火墙场景不再缺 IPSec（仅 Panorama/CMS 使用）；Test/导入导出与部分运行时条件尚未实现；Operations 的 Custom Logos 入口尚未提供。
- 页面专属升级：`device/server-profile/syslog`（`ClassicSyslogProfilePage.tsx`）：
  - 列表：`NAME / LOCATION / Servers(NAME, SYSLOG SERVER, TRANSPORT, PORT, FORMAT, FACILITY)`，按 server 展开；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 800px（真实 650），2 个页签：服务器、自定义日志格式；服务器页 Name + 服务器表（inline 编辑：NAME、SYSLOG SERVER、TRANSPORT UDP/TCP/SSL、PORT、FORMAT BSD/IETF、FACILITY LOG_USER/LOG_LOCAL0-7）；自定义日志格式页含 14 个 LOG TYPE 输入（Config/System/Threat/Traffic/URL/Data/WildFire/Tunnel/Authentication/User-ID/HIP Match/GlobalProtect/Iptag/Decryption）及 Escaping（Escaped Characters、Escape Character）；
  - `.94` 验证 `syslog-v2-v06`（server s1、192.168.13.94、TCP、514、IETF、LOG_LOCAL0，traffic format `$TIME $SRC $DST`，Escaped Characters ` ,`，Escape Character `\`）创建、编辑回显、删除与清理；
  - 已知差异：服务器表为行内可编辑输入，真实页面是 Add/Delete 表格；Custom Log Format 为逐项输入，真实是 LOG TYPE / CUSTOM FORMAT 表格；schema 中 GTP/SCTP 自定义格式保留但未在 UI 暴露；未限制 server 最多 4 个（由 API 校验）；列表 LOCATION 固定 shared；真实设备上的服务器证书/传输校验未涉及。
- 页面专属升级：`device/authentication-sequence`（`ClassicAuthenticationSequencePage.tsx`）：
  - 列表：`NAME / LOCATION / PROFILE LIST`；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 600px：Name；Exit the sequence on failed authentication、Use domain to determine authentication profile、Use User-ID domain to determine authentication profile 三个复选框；AUTHENTICATION PROFILES 表，支持选择 profile 添加、删除、上移/下移；
  - `.94` 验证 `authseq-v2-v06`（exit-sequence-on-failure yes、profile authprof-v2-v06、use-domain-find-profile yes、use-userid-domain no）创建、编辑回显、删除与清理；额外验证 method `none` 的 authentication-profile 不能被 sequence 引用，`local-database` 可以；
  - 已知差异：profile 选择器是本页 select + Add，真实页面是 AUTHENTICATION PROFILES 表格的 Add/Delete/上下移；未实现从 Device > Authentication Profile 创建 profile；列表 LOCATION 固定 shared；未实现真实页面的 profile 检索/过滤。
- 页面专属升级：`device/password-profiles`（`ClassicPasswordProfilePage.tsx`）：
  - 列表：`NAME / OPTIONS`；底部 `Add / Delete / Clone`（真实页面无 PDF/CSV）；
  - 弹窗 480px：Name、Required Password Change Period (days)、Expiration Warning Period (days)、Post Expiration Admin Login Count、Post Expiration Grace Period (days)；
  - `.94` 验证 `pwprof-v2-v06`（90/7/1/3）创建、编辑回显、删除与清理；配置写入 `mgt-config/password-profile`；
  - 已知差异：列表 OPTIONS 列显示本页摘要 `Expire/Warn/Logins/Grace`，真实摘要格式未逐字核对；未实现与管理员/角色引用的联动校验。
- 页面专属升级：`device/local-user-database/user-groups`（`ClassicLocalUserGroupsPage.tsx`）：
  - 列表：`NAME / LOCATION / LOCAL USERS`；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 400px：Name、All Local Users 复选框、USER 标签输入（本地用户建议来自 shared/local-user-database/user）；
  - 勾选 All Local Users 时把当前本地用户全部写入 `user` 成员；编辑时若用户列表覆盖全部本地用户则回显为已勾选；
  - `.94` 验证 `usergroup-v2-v06`（All Local Users，包含 seed 的 `user-v2-v06`）创建、编辑回显、删除与清理；`.94` 接受直接 seed 的 phash 字段用于创建测试本地用户；
  - 已知差异：USER 列表使用标签输入 + All Local Users 复选框，真实页面是 USER 表格 + Add/Delete；LOCATION 固定 shared；未实现真实页面的本地用户创建/密码设置；如果本地用户列表为空，All Local Users 不会生成成员，保存会被阻止。
- 页面专属升级：`device/server-profile/email`（`ClassicEmailProfilePage.tsx`）：
  - 列表：`NAME / LOCATION / Servers(NAME, EMAIL DISPLAY NAME, FROM, TO, ADDITIONAL RECIPIENT, EMAIL GATEWAY, PROTOCOL, PORT, TLS VERSION, AUTHENTICATION METHOD, CERTIFICATE PROFILE)`，按 server 展开；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 800px，2 个页签：服务器、自定义日志格式；服务器页 Name + 服务器表（本页用嵌套 Email Server 弹窗编辑，含 Name、Email Display Name、From、To、Additional Recipient、Email Gateway、Type SMTP/TLS、Port、TLS Version 1.2/1.1、Authentication Method Auto/Login/Plain、Certificate Profile、Username、Password）；自定义日志格式页含 14 种日志格式与 Escaping；
  - `.94` 验证 `email-v2-v06`（server s1、display name PA Alerts、from admin@example.com、to alerts@example.com、gateway 192.168.13.94、SMTP、25、TLS 1.2、Auto）创建、编辑回显、删除与清理；
  - 已知差异：服务器表显示精简列（Name/Display/From/To/Gateway），编辑为嵌套弹窗；真实页面是宽表 inline 编辑；Custom Log Format 为逐项输入；未限制 server 最多 4 个（API 校验）；Password 留空时保留旧值，无法在该表单中清空；用户名/密码认证未真机验证；未提供证书配置文件下拉。
- 页面专属升级：`device/server-profile/http`（`ClassicHttpProfilePage.tsx`）：
  - 列表：`NAME / LOCATION / TAG REGISTRATION / Servers(NAME, ADDRESS, PROTOCOL, PORT, TLS VERSION, CERTIFICATE PROFILE, HTTP METHOD)`，按 server 展开；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 800px，2 个页签：服务器、负载格式；顶部 Name 与 Tag Registration 复选框及 User-ID agent 备注；服务器表用嵌套 HTTP Server 弹窗编辑（Name、Address、Protocol HTTPS/HTTP、Port、TLS Version 1.2/1.1/1.0、Certificate Profile、HTTP Method POST/PUT/GET、Username、Password）；负载格式页含 14 种日志格式与 Escaping；
  - `.94` 验证 `http-v2-v06`（tag-registration yes、server s1、192.168.13.94、HTTP、80、GET、apiuser/apipass）创建、编辑回显、删除与清理；额外验证 Tag Registration 启用时 API 强制 HTTP method=GET 与 Username/Password 非空；
  - 已知差异：服务器表显示精简列，编辑为嵌套弹窗，真实页面是宽表 inline 编辑；未实现 Test Server Connection；负载格式为逐项输入；未限制 server 最多 4 个；Password 留空时保留旧值，无法清空；未提供证书配置文件下拉；Username/Password 仅通过 API 验证。
- 页面专属升级：`device/server-profile/snmp-trap`（`ClassicSnmpTrapProfilePage.tsx`）：
  - 列表：`NAME / LOCATION / VERSION`；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 800px：Name、Version（V2c/V3）；服务器表 + 嵌套 SNMP Manager 弹窗；V2c 字段 Name、SNMP Manager、Community；V3 字段 Name、SNMP Manager、User、Engine ID、Authentication Protocol（SHA/SHA-224/SHA-256/SHA-384/SHA-512）、Authentication Password、Privacy Protocol（AES/AES-192/AES-256）、Privacy Password；
  - `.94` 验证 `snmp-v2-v06`（V2c、server s1、manager 192.168.13.94、community public）创建、编辑回显、删除与清理；
  - 已知差异：V3 的 UI/保存路径已实现但未在 `.94` 真机验证；服务器表为精简列并嵌套弹窗编辑，真实页面是 V2c/V3 各自表格；未限制 server 最多 4 个（API 校验）；V3 密码编辑时留空会保留旧值（本次未测）；文件名/列表 homolog 未核对。
- 页面专属升级：`device/server-profile/netflow`（`ClassicNetflowProfilePage.tsx`）：
  - 列表：分组表头 `NAME / LOCATION / Template Refresh Rate(PACKETS, MINUTES) / ACTIVE TIMEOUT / PAN-OS FIELD TYPES / Servers(NAME, HOST, PORT)`；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 650px：Name、Template Refresh Rate（Minutes/Packets）、Active Timeout (min)、PAN-OS Field Types 复选框、服务器表（行内 NAME/NETFLOW SERVER/PORT，Add/删除）；
  - `.94` 验证 `netflow-v2-v06`（minutes 30、packets 20、active-timeout 5、 PAN-OS Field Types yes、server s1 192.168.13.94:2055）创建、编辑回显、删除与清理；
  - 已知差异：服务器表为行内编辑，真实页面是 Add/Delete 表格；未限制 server 最多 2 个（由 API 校验）；未实现模板刷新率跨字段联动校验（如 minutes 与 packets 的排序关系）；列表 LOCATION 固定 shared。
- 页面专属升级：`device/server-profile/scp`（`ClassicScpProfilePage.tsx`）：
  - 列表：`NAME / LOCATION / SERVER / PORT / USER NAME`；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 600px：Name、Server、Port、User Name、Password、Confirm Password、Path、Fingerprint；新建时校验 Password/Confirm 一致，编辑时密码留空保留旧值；
  - `.94` 验证 `scp-v2-v06`（192.168.13.94、22、testuser、密码、path /tmp）创建、编辑回显、删除与清理；
  - 已知差异：真实页面同样为单表单；Confirm Password 仅为前端校验；Password 读回为加密值、页面不回显；Fingerprint 未做格式校验；未联调节日志导出/证书等功能。
- 页面专属升级：`device/server-profile/tacplus`（`ClassicTacacsProfilePage.tsx`）：
  - 列表：`NAME / LOCATION / SERVERS / OTHERS`；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 600px：Profile Name、Administrator Use Only、Server Settings（Timeout (sec)、Authentication Protocol CHAP/PAP、Use single connection for all authentication）、服务器表（行内 NAME/TACACS+ SERVER/SECRET/PORT，Add/删除）；
  - `.94` 验证 `tacplus-v2-v06`（admin-use-only yes、Timeout 3、CHAP、server s1 192.168.13.94 secret testsecret port 49）创建、编辑回显、删除与清理；
  - 已知差异：列表 OTHERS 为本页摘要 `Timeout/Protocol/Admin Use Only/Single Connection`，真实摘要格式未逐字核对；服务器表为行内编辑，真实页面是 Add/Delete 表格；未限制 server 最多 4 个（API 校验）；secret 编辑时留空会保留旧值（本次未测清除）；未联调认证策略。
- 页面专属升级：`device/server-profile/radius`（`ClassicRadiusProfilePage.tsx`）：
  - 列表：`NAME / LOCATION / SERVERS / OTHERS`；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 600px：Profile Name、Administrator Use Only、Server Settings（Timeout (sec)、Retries、Authentication Protocol、Allow users to change passwords after expiry、Make Outer Identity Anonymous、Certificate Profile）、服务器表（行内 NAME/RADIUS SERVER/SECRET/PORT，Add/删除）；
  - 协议支持 CHAP、PAP、PEAP-MSCHAPv2、PEAP-with-GTC、EAP-TTLS-with-PAP；PEAP/EAP 时显示匿名外部身份与证书配置文件，PEAP-MSCHAPv2 额外显示允许到期后改密；
  - `.94` 验证 `radius-v2-v06`（admin-use-only yes、Timeout 3、Retries 3、CHAP、server s1 192.168.13.94 secret port 1812）创建、编辑回显、删除与清理；
  - 已知差异：仅真机验证 CHAP；PEAP/EAP 分支的字段已实现但未真机验证；列表 OTHERS 为本页摘要，未逐字核对真实格式；服务器表为行内编辑；未限制 server 最多 4 个；未联调认证策略。
- 页面专属升级：`device/server-profile/kerberos`（`ClassicKerberosProfilePage.tsx`）：
  - 列表：`NAME / LOCATION / SERVERS / OTHERS`；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 600px：Profile Name、Administrator Use Only、服务器表（行内 NAME/KERBEROS SERVER/PORT，Add/删除）；
  - `.94` 验证 `kerberos-v2-v06`（admin-use-only yes、server s1 192.168.13.94:88）创建、编辑回显、删除与清理；
  - 已知差异：服务器表为行内编辑，真实页面是 Add/Delete 表格；未限制 server 最多 4 个（API 校验）；列表 OTHERS 只显示 Admin Use Only；未联调 Kerberos 单点登录/认证配置文件。
- 页面专属升级：`network/network-profiles/interface-mgmt`（`ClassicInterfaceMgmtProfilePage.tsx`）：
  - 列表：`NAME / PING / TELNET / SSH / HTTP / HTTP OCSP / HTTPS / SNMP / RESPONSE PAGES / USER-ID / USER-ID SYSLOG LISTENER-SSL / USER-ID SYSLOG LISTENER-UDP / PERMITTED IP ADDRESSES`；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 600px：Name；Administrative Management Services（HTTP、HTTPS、Telnet、SSH）；Network Services（Ping、HTTP OCSP、SNMP、Response Pages、User-ID、User-ID Syslog Listener-SSL、User-ID Syslog Listener-UDP）；Permitted IP 表（行内输入 + Add/删除，IPv4/IPv6 地址或前缀校验）；
  - `.94` 验证 `ifmgmt-v2-v06`（HTTPS/SSH/Ping yes、permitted IP 192.168.13.0/24）创建、编辑回显、删除与清理；
  - 已知差异：Permitted IP 表为行内编辑并逐行 Add/删除，真实页面是 Add/Delete 表格；未实现 IPv4/IPv6 网段归一化/范围语义校验；未联调接口绑定或 GlobalProtect/User-ID 服务。
- 页面专属升级：`network/network-profiles/tunnel-monitor`（`ClassicMonitorProfilePage.tsx`）：
  - 列表：`NAME / ACTION / INTERVAL / THRESHOLD`；底部 `Add / Delete / Clone / PDF-CSV`；保留并展示内置 `default` 行；
  - 弹窗 500px：Name、Action（Wait Recover/Fail Over）、Interval (sec)、Threshold；
  - `.94` 验证 `monitor-v2-v06`（fail-over、interval 5、threshold 4）创建、编辑回显、删除与清理；
  - 已知差异：未实现真实页面默认行的编辑/删除保护语义；未联调隧道监控/故障切换策略。
- 页面专属升级：`network/network-profiles/bfd-profile`（`ClassicBfdProfilePage.tsx`）：
  - 列表：`NAME / MODE / DESIRED MINIMUM TX INTERVAL (MS) / REQUIRED MINIMUM RX INTERVAL (MS) / DETECTION TIME MULTIPLIER / HOLD TIME (MS) / ENABLE MULTIHOP`；底部 `Add / Delete / Clone / PDF-CSV`；保留并展示内置 `default` 行；
  - 弹窗 400px：Name、Mode Active/Passive、Desired Minimum Tx Interval、Required Minimum Rx Interval、Detection Time Multiplier、Hold Time、Enable Multihop、Minimum Rx TTL；
  - `.94` 验证 `bfdprof-v2-v06`（passive、500/500、multiplier 4、hold 100、multihop yes、TTL 64）创建、编辑回显、删除与清理；
  - 已知差异：未实现内置 default 行的编辑/删除保护语义；未联调路由/BFD 邻居与路由协议；未实现跨字段联动校验（如 hold time 与 multiplier 关系）。
- 页面专属升级：`device/server-profile/ldap`（`ClassicLdapProfilePage.tsx`）：
  - 列表：`NAME / LOCATION / SERVERS / OTHERS`；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 800px：Profile Name、Administrator Use Only、Server List（行内 NAME/LDAP SERVER/PORT，Add/删除）、Server Settings（Type active-directory/e-directory/sun/other、Base DN、Bind DN、Password、Confirm Password、Bind Timeout、Search Timeout、Retry Interval、Require SSL/TLS secured connection、Verify Server Certificate for SSL sessions）；
  - `.94` 验证 `ldap-v2-v06`（admin-use-only yes、active-directory、base dc=example,dc=com、bind dn cn=admin,dc=example,dc=com、password、Bind Timeout 10、Search Timeout 15、Retry 60、SSL/TLS no、server s1 192.168.13.94:389）创建、编辑回显、删除与清理；额外验证 SSL/TLS 关闭时写入 `<ssl>no</ssl>`；
  - 已知差异：Server List 为行内编辑，真实页面是 Add/Delete 表格；未限制 server 最多 4 个；Password 读回为加密值、页面不回显，编辑留空保留旧值（未测清除）；未联调 LDAP 认证配置文件或 User-ID；未实现真实页面的 certificate profile/证书校验细节。
- 页面专属升级：`objects/custom-objects/data-patterns`（`ClassicDataPatternsPage.tsx`）：
  - 列表：Profile 分组 `NAME / LOCATION / TYPE` 与 Pattern 分组 `NAME / DEFAULT FILE TYPE / PATTERN`；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 750px：Name、Description、Pattern Type（File Properties / Regular Expression）；行内表格 + Add/Clone/删除；
  - File Properties 的 File Type 使用真实 DLP 文件类型（docx/pptx/xlsx/rtf/pdf/aip-encrypted-*），File Property 使用真实内部引用名与标签（如 pdf → `panav-rsp-pdf-dlp-author` / Author）；映射从 `.94` 真实 WebUI `predefined.php?init.js` 的 `<dlp-file-property>` 提取；
  - `.94` 验证 `dp-v2-v06`（File Properties，p1/file-type pdf/Author=testvalue）与 `dpregex-v2-v06`（Regular Expression，r1/file-type any/regex `[0-9]+`）创建、列表回显、编辑回显、批量删除与清理；验证 API 拒绝标签 `Author`，只接受内部引用名；Regex 的 file-type `pdf` 在 `.94` 被拒绝，`any`/`docx`/`doc` 可用；
  - 已知差异：**Predefined Pattern** 的 Pattern Type 未暴露（真实 UI 有；其 Name 需要预定义模式内部引用，当前未提取，读取时跳过 predefined 分支以免误改）；Regex 的 File Type 是逗号/空格分隔输入，真实页面是多选；File Properties 的 File Type/File Property 使用真实下拉（但仅包含 WebUI 提供的 8 种 DLP 文件类型）；未实现真实列表的搜索/内联过滤；未联调 Data Filtering 引用（但创建的模式可被数据过滤使用）。
- 页面专属升级：`network/network-profiles/lldp-profile`（`ClassicLldpProfilePage.tsx`）：
  - 列表：`NAME / MODE / SNMP SYSLOG NOTIFICATION / PORT DESCRIPTION / SYSTEM NAME / SYSTEM DESCRIPTION / SYSTEM CAPABILITIES / MANAGEMENT ADDRESS`；底部 `Add / Delete / Clone / PDF-CSV`；
  - 弹窗 400px：Name、Mode（transmit-receive/transmit-only/receive-only）、SNMP Syslog Notification、Optional TLVS（Port Description、System Description、System Name、System Capabilities）、Management Address（enable 复选框 + 表 NAME/INTERFACE/IP CHOICE/Add/删除/上下移）；
  - `.94` 验证 `lldp-v2-v06`（transmit-only、syslog notification yes、4 个 optional TLV 全部 yes、management address m1 指向临时 seed 的 ethernet1/8 与 192.168.13.94）创建、编辑回显、删除与清理；额外验证 `<choice>` 包装不被接受，`ipv4`/`ipv6` 必须是 entry 直接子元素；Management Address interface 必须是已配置接口；
  - 已知差异：Management Address 的 IP CHOICE 在 UI 上是一列内嵌 select+输入框，真实页面是独立列/选择器；管理地址表使用行内编辑与上下移，真实页面为 Add/Delete/Move Up/Move Down；未限制 iplist 最多 4 项；未联调 LLDP 邻居/接口状态显示；未实现真实页面的 SNMP syslog 通知细节。
- Applications（`objects/applications`）本轮未升级：真实页面为 4700 条应用、分类/子分类树形分组、启用/禁用/Import/Export/Review Policies/Edit Tags 的复杂页面，需要单独一轮或多轮处理。

- 尚未迁移的范围：路由定时器页面的非定时器页签，以及其他非优先级配置页（安全策略、对象、设备设置、监视器等）仍暂时回退到共享原生页面；已在文档中明确标注。
- 本轮目标列出的优先页面（IPSec、IKE、GlobalProtect 门户/网关、路由、接口、安全域）均已完成独立 WebUI 渲染。
