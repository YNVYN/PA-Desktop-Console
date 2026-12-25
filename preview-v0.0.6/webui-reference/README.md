# 真实 PAN-OS WebUI 基线（非提交产物）

来源：直接登录测试设备 `https://192.168.13.94` 的 PAN-OS 11.1.4 WebUI，用 Playwright/Chromium 抓取。

## 已确认的真实 WebUI 结构

- 路由（hash）：`#network::vsys1::network/ipsec-tunnels`、`#network::vsys1::network/interfaces`
- 列表页没有自创的“页面标题 tab”、顶部 Add/筛选工具条、行内复制/编辑/删除图标。
- 列表页结构：左侧图标导航 → 顶部全局搜索框（右侧显示 items 数量）→ 带分组表头的网格（左侧选择复选框、斑马纹行）→ 底部操作条 `Add / Delete / Enable / Disable / PDF/CSV`。
- IPSec 隧道列表真实分组列：
  - `IKE Gateway/Satellite`：INTERFACE / LOCAL IP / PEER ADDRESS / STATUS
  - `Tunnel Interface`：INTERFACE / VIRTUAL ROUTER / VIRTUAL SYSTEM / SECURITY ZONE / STATUS
  - 其余：NAME / STATUS / TYPE / COMMENT
- IPSec 隧道 Add 弹窗（约 800×384）：
  - 标题 `IPSec Tunnel`，页签 `General` / `Proxy IDs`
  - General 字段顺序：Name、Tunnel Interface、Type（Auto Key / Manual Key / GlobalProtect Satellite 单选）、Address Type（IPv4 / IPv6 单选）、IKE Gateway、IPSec Crypto Profile、Show Advanced Options（勾选后就地展开）、Comment
  - 勾选 Show Advanced Options 后在同一弹窗内展开：Enable Replay Protection、Anti Replay Window、Copy ToS Header、IPSec Mode（Tunnel / Transport）、Add GRE Encapsulation、Tunnel Monitor（Destination IP、Profile）
  - Proxy IDs 页签：IPv4 / IPv6 子页签 + `PROXY ID / LOCAL / REMOTE / PROTOCOL` 网格 + Add / Delete
  - 底部按钮：OK / Cancel
- 接口列表真实页签：Ethernet / VLAN / Loopback / Tunnel / SD-WAN；聚合通过底部 `Add Aggregate Group` 操作，而不是单独的“聚合以太网”页签。

## 结论

当前经典模式页面是“独立渲染层原型”，不是真实 WebUI 的对等实现。之前只验证了“没有渲染原生页面”，没有验证交互和布局与真实 WebUI 一致。下一步应基于真实页面结构重建公共页面骨架和弹窗，而不是继续沿用 `.cw-*` 里的自创页签/工具条/行内按钮布局。

## IKE Gateway 真实基线

- 列表路由：`#network::vsys1::network/network-profiles/ike-gateways`
- 分组表头：`NAME / PEER ADDRESS / Local Address (INTERFACE, IP) / Peer ID (ID, TYPE) / Local ID (ID, TYPE) / VERSION / IKE Advanced Options (MODE, PASSIVE MODE, NAT TRAVERSAL, CRYPTO PROFILE, DPD, LIVENESS) / COMMENT`；每列约 102px，横向可滚动。
- Add 弹窗 600×520，`General` / `Advanced Options` 两页签。
- General：Name、Version（IKEv1 only mode / IKEv2 only mode / IKEv2 preferred mode）、Address Type、Interface、Local IP Address、Peer IP Address Type（IP/FQDN/Dynamic）、Peer Address、Authentication（Pre-Shared Key / Certificate）、Pre-shared Key、Confirm Pre-shared Key、Local Identification、Peer Identification、Comment。
- Advanced Options：Common Options（Enable Passive Mode、Enable NAT Traversal）；IKEv1（Exchange Mode、IKE Crypto Profile、Enable Fragmentation）；Dead Peer Detection（Interval、Retry，v2 只有 Interval）。

## BFD Profile 真实基线

- 路由：`#network::vsys1::network/network-profiles/bfd-profile`
- 单行表头，列宽约 175px：`NAME / MODE / DESIRED MINIMUM TX INTERVAL (MS) / REQUIRED MINIMUM RX INTERVAL (MS) / DETECTION TIME MULTIPLIER / HOLD TIME (MS) / ENABLE MULTIHOP`；底部按钮 `Add / Delete / Clone / PDF/CSV`。
- Add 弹窗 400×331，无页签：Name、Mode（Active/Passive）、Desired Minimum Tx Interval (ms)、Required Minimum Rx Interval (ms)、Detection Time Multiplier、Hold Time (ms)、Enable Multihop、Minimum Rx TTL。
- 真实页面会显示一个内置 `default` 行（当前候选配置中并无对应 entry，疑似 WebUI 合成）；`default` 行会出现在列表中。

## GRE Tunnel 真实基线

- 路由：`#network::vsys1::network/gre-tunnels`
- 单行表头，列宽约 154px：`NAME / SOURCE INTERFACE / LOCAL IP / PEER IP / TUNNEL INTERFACE / VIRTUAL ROUTER / VIRTUAL SYSTEM / SECURITY ZONE`；底部按钮 `Add / Delete / Enable / Disable / PDF/CSV`。
- Add 弹窗 800×432，无页签：Name、Interface、Local Address（类型 + 地址）、Peer Address、Tunnel Interface、TTL、Copy ToS Header、ERSPAN、Keep Alive（Interval (sec)、Retry、Hold Timer）。

## GlobalProtect Portal 真实基线

- 路由：`#network::vsys1::network/global-protect/portals`
- 列表：左侧绿色展开列 + 选择框，列 `NAME / LOCATION / INTERFACE / IP / SSL/TLS SERVICE PROFILE / AUTHENTICATION PROFILE / CERTIFICATE PROFILE / INFO`（约 151px/列）；底部 `Add / Delete / Generate Ticket / PDF/CSV`。
- Add 弹窗 800×471，**垂直页签**（General / Authentication / Portal Data Collection / Agent / Clientless VPN / Satellite）。
- General：Name、Network Settings（Interface、IP Address Type、IPv4 Address）、Appearance（Portal Login Page、Portal Landing Page、App Help Page）、Log Settings（Log Successful/Unsuccessful SSL Handshake、Log Forwarding）。
- Authentication：Server Authentication（SSL/TLS Service Profile、Certificate Profile）、Client Authentication 网格（NAME / OS / AUTHENTICATION PROFILE / AUTO RETRIEVE PASSCODE / USE DEFAULT BROWSER / USERNAME LABEL / PASSWORD LABEL / AUTHENTICATION MESSAGE / ALLOW AUTHENTICATION WITH USER CREDENTIALS OR CLIENT CERTIFICATE），按钮 `Add / Delete / Clone / Move Up / Move Down`；点击 Add 弹出 600×507 的 `Client Authentication` 子弹窗。

## GlobalProtect Gateway 真实基线

- 路由：`#network::vsys1::network/global-protect/gateways`
- 列表：展开列 + 选择框，列 `NAME / LOCATION / LOCAL INTERFACE / LOCAL IP / TUNNEL / MAX USER / INFO`（约 172px/列）；底部 `Add / Delete / PDF/CSV`。
- Add 弹窗 870×362，**垂直页签**（General / Authentication / Agent / Satellite）。
- General：Name、Network Settings（Interface、IP Address Type、IPv4 Address）、Log Settings（Log Successful/Unsuccessful SSL Handshake、Log Forwarding）。
- Authentication：Server Authentication、Client Authentication 网格（不含 USE DEFAULT BROWSER 列）、`Block login for quarantined devices`。
- Agent：真实页面包含 Tunnel Settings、Client Settings、Client IP Pool、Network Services、Connection Settings、Video Traffic、HIP Notification 七个横向子页签；Tunnel Settings 含 Tunnel Mode、Tunnel Interface、Max User、Enable IPSec、GlobalProtect IPSec Crypto、Enable X-Auth Support、Group Name、Group Password/Confirm、Skip Auth on IKE Rekey 等。当前经典 v2 已按这 7 个子页签分组，Network Services、Video Traffic 与 Confirm Group Password 已接入；Satellite Tunnel 已移至 Satellite 页签。
- Satellite：Tunnel Settings/Network Settings/Route Filter 三个横向子页签；Tunnel Settings 含 Tunnel Configuration 复选与 Tunnel Interface，站点客户端字段已接入。

## Zones 真实基线

- 路由：`#network::vsys1::network/zones`
- 列表：17 列、两行分组表头（约 73px/列）：`NAME / TYPE / INTERFACES / VIRTUAL SYSTEMS / ZONE PROTECTION PROFILE / ENABLE HEADER INSPECTION / PACKET BUFFER PROTECTION / LOG SETTING`，再按 `User-ID / Device-ID / Pre-NAT Identification` 分组；底部 `Add / Delete / PDF/CSV`。
- Add 弹窗 800×730、无页签：左列为 Name、Log Setting、Type、Interfaces 网格、Zone Protection（Zone Protection Profile、Packet Buffer Protection、L3/L4 Header Inspection）、Pre-NAT Identification；右列为 User Identification ACL / Device-ID ACL（Enable、INCLUDE LIST、EXCLUDE LIST、Add/Delete 与说明）。

## Interfaces 真实基线补充

- 路由：`#network::vsys1::network/interfaces`
- 顶部页签：`Ethernet / VLAN / Loopback / Tunnel / SD-WAN`；列表列 `INTERFACE / INTERFACE TYPE / MANAGEMENT PROFILE / LINK STATE / IP ADDRESS / VIRTUAL ROUTER / TAG / VLAN / VIRTUAL-WIRE / SECURITY ZONE / SD-WAN INTERFACE PROFILE / UPSTREAM NAT / FEATURES / COMMENT`；底部 `Add Subinterface / Add Aggregate Group / Delete / PDF/CSV`。
- PA-VM 上 Ethernet 页签显示 24 个内置物理接口（未配置的也显示 `none` / `Disabled`）。
- 点击 `ethernet1/1` 打开 740×311 `Ethernet Interface` 弹窗；当前抓到的 Interface Type 为 `Tap` 时，只有 `Config / Advanced` 两个页签、字段为 Interface Name、Comment、Interface Type、Netflow Profile、Security Zone。
- 2026-12-24 复测：当前设备 Ethernet 页签显示 24 个 `ethernet1/1..1/24`；未配置行显示 `IP none / virtual-router none / Untagged / VLAN none / zone none / Upstream NAT Disabled`。`ethernet1/2` 的 `VLAN / VIRTUAL-WIRE` 为 `inside`，来自 `/network/vlan/entry[name=inside]` 的 interface member，且该行 Security Zone 仍为 `none`；`ethernet1/1` 和 `1/3` 的 IP Address 显示 `Dynamic-PPPoE`。

## DHCP 真实基线

- 路由：`#network::vsys1::network/dhcp`
- 页签：`DHCP Server` / `DHCP Relay`（无数量徽标）；列表底部 `Add / Delete / PDF-CSV`。
- DHCP Server 列表列：`INTERFACE / MODE / PROBE IP / OPTIONS / IP POOLS / RESERVED`；当前设备 Server 列表为空。
- DHCP Relay 列表列：`INTERFACE / IPv4 ENABLED / IPv4 SERVERS / IPv6 ENABLED / IPv6 SERVERS`。
- 真实截图：`real-dhcp-list.png`（2026-12-24，DHCP Server 空列表）。
- Server Add 弹窗：700px，`Lease / Options` 两个页签；顶部 Interface、Mode；Lease 页签含 Ping IP when allocating new IP、Lease、IP Pools、Reserved；Options 页签含 Inheritance Source、Gateway、Subnet Mask、Primary/Secondary DNS、WINS/NIS/NTP、POP3/SMTP、DNS Suffix、自定义 DHCP Options。
- Relay Add 弹窗：400px，Interface + DHCPv4/DHCPv6 两段，分别有 Enable、服务器列表；IPv6 服务器可选 outgoing interface。
- 依据：`/tmp/webui93/js/pan/network/DHCPViewer.js`（`getServerColumns`、`getRelayColumns`、`getServerFields`、`recordForm.windowConfig`）及真机页面。

## IKE Crypto 真实基线

- 路由：`#network::vsys1::network/network-profiles/ike-crypto`
- 列表列：`NAME / ENCRYPTION / AUTHENTICATION / DH GROUP / KEY LIFETIME`；底部 `Add / Delete / Clone / PDF/CSV`；当前内置 `default / Suite-B-GCM-128 / Suite-B-GCM-256 / ike` 四行。
- Add 弹窗标题 `IKE Crypto Profile`（约 800×433），无页签：Name；左列 `DH GROUP`、`AUTHENTICATION`，右列 `ENCRYPTION`、`Timers`；每个列表都是空的黄色列表 + 底部 `Add / Delete / Move Up / Move Down`，Add 后行内出现下拉框；Timers 含 `Key Lifetime`（单位下拉 + 数值，提示 `Minimum lifetime = 3 mins`）和 `IKEv2 Authentication Multiple`；底部 OK/Cancel。
- 截图：`real-ike-crypto-list.png`、`real-ike-crypto-add.png`。

## IPSec Crypto 真实基线

- 路由：`#network::vsys1::network/network-profiles/ipsec-crypto`
- 列表列：`NAME / ESP/AH / ENCRYPTION / AUTHENTICATION / DH GROUP / LIFETIME / LIFESIZE`；底部 `Add / Delete / Clone / PDF/CSV`；当前内置四行。
- Add 弹窗标题 `IPSec Crypto Profile`（约 800×454），无页签：Name；`IPSec Protocol`（ESP/AH）与 `DH Group` 并排；左列 `ENCRYPTION`、`AUTHENTICATION` 两组有序列表，右列 `Lifetime` 与带 Enable 复选框的 `Lifesize`（单位下拉 + 数值，提示 `Recommended lifesize is 100MB or greater`）；AH 模式隐藏 ENCRYPTION；底部 OK/Cancel。
- 截图：`real-ipsec-crypto-list.png`、`real-ipsec-crypto-add.png`。

## Addresses 真实基线

- 路由：`#objects::vsys1::objects/addresses`
- 列表：`NAME / LOCATION / TYPE / ADDRESS / TAGS`（约 227px 前三列，ADDRESS 317px）；底部 `Add / Delete / Clone / PDF/CSV`。
- Add 弹窗 800×255：Name、Description、Type（IP Netmask / IP Range / FQDN / IP Wildcard）、地址输入（与 Type 同行，右侧 Resolve 链接）、Tags 多选、地址格式说明。

## Address Groups 真实基线

- 路由：`#objects::vsys1::objects/address-groups`
- 列表：`NAME / LOCATION / MEMBERS COUNT / ADDRESSES / TAGS`（约 245px/列）；底部 `Add / Delete / Clone / PDF/CSV`。
- Add 弹窗 460×525：Name、Description、Type（Static/Dynamic）、Addresses 网格（ADDRESS 列 + Browse / Add / Delete）、Tags。

## Service Groups 真实基线

- 路由：`#objects::vsys1::objects/service-groups`
- 列表：`NAME / LOCATION / MEMBERS / SERVICES / TAGS`（NAME/LOCATION/TAGS 约 206px，MEMBERS 62px，SERVICES 544px）；底部 `Add / Delete / Clone / PDF/CSV`。
- Add 弹窗 400×348：Name、Services 网格（SERVICE 列 + Add / Delete）、Tags；无 Description。

## Services 真实基线

- 路由：`#objects::vsys1::objects/services`
- 列表：`NAME / LOCATION / PROTOCOL / DESTINATION PORT / TAGS`（约 245px/列）；底部 `Add / Delete / Clone / PDF/CSV`；PA-VM 上包含预定义 `service-http`（TCP 80,8080）与 `service-https`（TCP 443）。
- Add 弹窗 700×323：Name、Description、Protocol（TCP/UDP）、Destination Port、Source Port、端口说明、Session Timeout（Inherit from application / Override）、Tags。

## Tags 真实基线

- 路由：`#objects::vsys1::objects/tags`
- 列表：`NAME / LOCATION / COLOR / COMMENTS`（约 306px/列）；底部 `Add / Delete / Clone / PDF/CSV`；PA-VM 上有预定义 `Sanctioned`（Olive）行。
- Add 弹窗 400×191：Name、Color 下拉（None + 41 种颜色，Red…Light Gray）、Comments。

## Application Groups 真实基线

- 路由：`#objects::vsys1::objects/application-groups`
- 列表：`NAME / LOCATION / MEMBERS / APPLICATIONS / FILTERS / GROUPS`（前 3 列约 164px，后 3 列约 245px）；底部 `Add / Delete / Clone / PDF/CSV`。
- Add 弹窗 400×395：Name、APPLICATIONS 网格（Browse / Add / Delete），无 Tags 与 Description。

## Dynamic User Groups 真实基线

- 路由：`#objects::vsys1::objects/dynamic-user-groups`
- 列表：`NAME / USERS / TAGS`（约 407px/列）；底部 `Add / Delete / Clone / PDF/CSV`。
- Add 弹窗 460×350：Name、Description、Match 大文本框、`Add Match Criteria`、Tags。

## Regions 真实基线

- 路由：`#objects::vsys1::objects/regions`
- 列表：`NAME / LOCATION / IP / LATITUDE / LONGITUDE`；底部 `Add / Delete / Clone / PDF/CSV`。
- 真实 Add 弹窗未稳定抓到（点击后出现 Welcome 弹窗）；当前 v2 弹窗字段按 schema 推断为 Name、Latitude、Longitude、IP Addresses 列表。

## Schedules 真实基线

- 路由：`#objects::vsys1::objects/schedules`
- 列表：`NAME / LOCATION / RECURRENCE / TIMES`（前 3 列约 245px，TIMES 488px）；底部 `Add / Delete / Clone / PDF/CSV`。
- Add 弹窗 700×316：Name、Recurrence（Daily / Weekly / Non-recurring）、时间网格 + Add/Delete。
  - Daily：`START TIME / END TIME`。
  - Weekly：`DAY OF WEEK / START TIME / END TIME`。
  - Non-recurring：Recurrence 选项可见，网格字段未单独取样。

## External Dynamic Lists 真实基线

- 路由：`#objects::vsys1::objects/dynamic-block-lists`
- 列表按类型分组（如 `Dynamic URL Lists`）；列：`NAME / LOCATION / DESCRIPTION / SOURCE / CERTIFICATE PROFILE / FREQUENCY`；底部 `Add / Delete / Clone / PDF/CSV / Move Top / Move Up / Move Down / Move Bottom / Import Now / List Capacities` + `Group By Type`。
- Add 弹窗 600×375：页签 `Create List` / `List Entries And Exceptions`；字段 Name、Type、Description、Source、Server Authentication、Certificate Profile、Check for updates；默认 `Every five minutes`；按钮 `Test Source URL`。
- 创建 URL 列表时会弹出 “Append trailing slash to entries” 提示（见 real-edl-add.png 覆盖层）。

## Security Profile Groups 真实基线

- 路由：`#objects::vsys1::objects/security-profile-groups`
- 列表：`NAME / LOCATION / ANTIVIRUS PROFILE / ANTI-SPYWARE PROFILE / VULNERABILITY PROTECTION PROFILE / URL FILTERING PROFILE / FILE BLOCKING PROFILE / DATA FILTERING PROFILE / WILDFIRE ANALYSIS PROFILE`（约 137px/列）；底部 `Add / Delete / Clone / PDF/CSV`。
- Add 弹窗 420×344：Name + 7 个 Profiles 下拉（Antivirus / Anti-Spyware / Vulnerability Protection / URL Filtering / File Blocking / Data Filtering / WildFire Analysis），默认 None。

## Security Policy 真实基线

- 路由：`#policies::vsys1::policies/security-rulebase`
- 列表：`行号（表头空白） / NAME / TAGS / TYPE / Source(Zone, Address, User, Device) / Destination(Zone, Address, Device) / APPLICATION / SERVICE / ACTION / PROFILE / OPTIONS / Rule Usage(...)`；无选择框列，行点击选择；底部 `Add / Delete / Clone / Override / Revert / Enable / Disable / Move / PDF/CSV / Default ...`。
- 在无自定义规则时，真实列表显示 `intrazone-default`（行 1）和 `interzone-default`（行 2）两条默认规则。
- Add 弹窗 1080×384：`General / Source / Destination / Application / Service/URL Category / Actions` 六个页签；General 可见 Name、Rule Type、Description、Tags、Group Rules By Tag、Audit Comment。

## NAT Policy 真实基线

- 路由：`#policies::vsys1::policies/nat-rulebase`
- 列表：`行号（表头空白） / NAME / TAGS / Original Packet(SOURCE ZONE, DESTINATION ZONE, DESTINATION INTERFACE, SOURCE ADDRESS, DESTINATION ADDRESS, SERVICE) / Translated Packet(SOURCE TRANSLATION, DESTINATION TRANSLATION) / Rule Usage(...)`；无选择框列，行点击选择；动作含 `Add / Delete / Clone / Enable / Disable / Move / PDF/CSV / Default View / Reset Rule Hit Counter / Group / Test Policy Match`。
- Add 弹窗 800×384：`General / Original Packet / Translated Packet` 三个页签；General 可见 Name、Description、Tags、Group Rules By Tag、NAT Type、Audit Comment；Translated Packet 默认 Source/Destination Translation Type 均为 `None`。
- Original Packet 页签字段：Source Zone、Destination Zone、Destination Interface、Source Address、Destination Address、Service。

## QoS Policy 真实基线

- 路由：`#policies::vsys1::policies/qos-rulebase`
- 列表：`# / NAME / TAGS / Source(ZONE, ADDRESS, USER, DEVICE) / Destination(ZONE, ADDRESS, DEVICE) / APPLICATION / SERVICE / DSCP/TOS / CLASS / SCHEDULE / Rule Usage(...)`；底部 `Add / Delete / Clone / Enable / Disable / Move / PDF/CSV / Default View / Reset Rule Hit Counter / Group / Test Policy Match`。
- Add 弹窗 800×359：`General / Source / Destination / Application / Service/URL Category / DSCP/ToS / Other Settings` 七个页签；General 可见 Name、Description、Tags、Group Rules By Tag、Audit Comment；Source 含 ANY SOURCE ZONE/ADDRESS、Negate、SOURCE USER/DEVICE；Destination 同理；DSCP/ToS 提供 Any / Codepoints；Other Settings 为 Class、Schedule。

## Policy Based Forwarding 真实基线

- 路由：`#policies::vsys1::policies/pbf-rulebase`
- 列表：`# / NAME / TAGS / Source(ZONE/INTERFACE, ADDRESS, USER) / Destination(ADDRESS) / APPLICATION / SERVICE / ACTION / Forwarding(EGRESS I/F, NEXT HOP, ENFORCE SYMMETRIC RETURN) / Monitoring(PROFILE, TARGET, DISABLE IF UNREACHABLE) / SCHEDULE / Rule Usage(...)`。
- Add 弹窗 700×359：`General / Source / Destination・Application・Service / Forwarding` 四个页签；Source 含 Type、Zone/Interface、Source Address、Negate、Source User；Forwarding 含 Action、Egress Interface、Next Hop、Profile、Disable if unreachable、IP Address、Enforce Symmetric Return、Next Hop Address List、Schedule。
- 设备上 `from -> zone -> member=any` 会被 XML API 拒绝；真实 WebUI 的 ANY 应对应空 zone 节点（本应用已按此处理）。

## Application Override 真实基线

- 路由：`#policies::vsys1::policies/application-override-rulebase`
- 列表：`# / NAME / TAGS / Source(ZONE, ADDRESS) / Destination(ZONE, ADDRESS) / PROTOCOL / PORT / APPLICATION / Rule Usage(...)`。
- Add 弹窗 700×359：`General / Source / Destination / Protocol/Application` 四个页签；Source 为 ANY SOURCE ZONE/ADDRESS + Negate；Protocol/Application 为 Protocol（TCP/UDP）、Port、Application。

## HIP Profiles 真实基线

- 路由：`#objects::vsys1::objects/global-protect/hip-profiles`
- 列表：`NAME / LOCATION / MATCH / DESCRIPTION`（前 2 列约 186px，后 2 列约 425px）；底部 `Add / Delete / Clone / PDF/CSV`。
- Add 弹窗 500×299：Name、Description、Match（必填）、`Add Match Criteria`。
- 真实页面底部显示 `GlobalProtect Subscription License is required for feature to function`；此设备上 Add 仍可打开。

## Log Forwarding 真实基线

- 路由：`#objects::vsys1::objects/log-forwarding`
- 列表：`NAME / LOCATION / DESCRIPTION / LOG TYPE / FILTER / PANORAMA / SNMP / EMAIL / SYSLOG / HTTP / QUARANTINE / BUILT-IN ACTIONS`；每行对应 profile 里的一个 match 条目；真实设备另有预定义 `IoT Security Default Profile`（导出可见 traffic/threat/... 多个日志类型）。
- Add 弹窗 800×391：Name、Description、match 列表（NAME / LOG TYPE / FILTER / FORWARD METHOD / BUILT-IN ACTIONS，Add/Delete/Clone）。
- 配置存储：`shared.log-settings.profiles`；本设备该节点当前无自定义 profile。

## Authentication Policy 真实基线

- 路由：`#policies::vsys1::policies/authentication-rulebase`
- 列表：`# / NAME / TAGS / Source(ZONE, ADDRESS, USER, DEVICE) / Destination(ZONE, ADDRESS, DEVICE) / SERVICE / AUTHENTICATION ENFORCEMENT / BYPASS WEB PROXY AUTHENTICATION / LOG SETTINGS / Rule Usage(...)`。
- Add 弹窗 800×411：`General / Source / Destination / Service/URL Category / Actions` 五个页签；General 含 Bypass Web Proxy Authentication；Actions 含 Authentication Enforcement、Timeout (min)、Log Settings、Log Authentication Timeouts、Log Forwarding。

## Tunnel Inspection 真实基线

- 路由：`#policies::vsys1::policies/tunnel-inspect-rulebase`
- 列表：`# / NAME / TAGS / Source(ZONE, ADDRESS, USER) / Destination(ZONE, ADDRESS) / PROTOCOLS / TUNNEL ID / INSPECTION OPTIONS / SECURITY OPTIONS / MONITOR OPTIONS / Rule Usage(...)`。
- Add 弹窗 700×359：`General / Source / Destination / Inspection / Tunnel ID` 五个页签；Inspection 含 Protocols（真实选项 GRE、GTP-U、Non-encrypted IPSec、VXLAN）、Maximum Tunnel Inspection Levels、4 个 Drop/Return 选项以及 Inspect/Security/Monitor Options 区域；Tunnel ID 含 VXLAN VNI 列表。

## File Blocking 真实基线

- 路由：`#objects::vsys1::objects/security-profiles/file-blocking`
- 列表：`NAME / LOCATION / RULE NAME / APPLICATIONS / FILE TYPES / DIRECTION / ACTION`；每个 profile 的每条 rule 展开为一行；设备自带预定义 `strict file blocking`（3 条规则）等。
- Add 弹窗 700×419：Name、Description、规则表（NAME / APPLICATIONS / FILE TYPES / DIRECTION / ACTION，Add/Delete）。

## WildFire Analysis 真实基线

- 路由：`#objects::vsys1::objects/security-profiles/wildfire-analysis`
- 列表：`NAME / LOCATION / RULE NAME / APPLICATIONS / FILE TYPES / DIRECTION / ANALYSIS`；按 rule 展开；设备自带预定义 `default`（rule default、applications any、file types any、both、analysis public-cloud）。
- Add 弹窗 700×456：`Rules / Inline Cloud Analysis` 两个页签；Rules 页为 Name、Description 与规则表（NAME / APPLICATIONS / FILE TYPES / DIRECTION / ANALYSIS，Add/Delete）；Inline Cloud Analysis 页为启用云内联分析选项。真实页面底部提示 WildFire License 或 Advanced WildFire License 要求。

## Data Filtering 真实基线

- 路由：`#objects::vsys1::objects/security-profiles/data-filtering`
- 列表：`NAME / LOCATION / DATA CAPTURE / DATA PATTERN / APPLICATIONS / FILE TYPES / DIRECTION / ALERT THRESHOLD / BLOCK THRESHOLD / LOG SEVERITY`。
- Add 弹窗 800×465：Name、Description、Data Capture；规则表 `DATA PATTERN / APPLICATIONS / FILE TYPE / DIRECTION / ALERT THRESHOLD / BLOCK THRESHOLD / LOG SEVERITY`；Add/Delete；提示阈值范围 0–65535。真实 Add 规则默认 data pattern `any`、applications `Any`、direction `both`、阈值 0、informational。
- 关键限制：`.94` API 中 data-object `any` 会被拒绝（`not a valid reference`），必须引用 `profiles/data-objects` 中已配置的数据模式；本次 E2E 使用 `dp-v2-v06`。

## Decryption Policy 真实基线

- 路由：`#policies::vsys1::policies/ssl-decryption-rulebase`
- 列表：`# / NAME / TAGS / Source(ZONE, ADDRESS, USER, DEVICE) / Destination(ZONE, ADDRESS, DEVICE) / URL CATEGORY / SERVICE / Decrypt Options(ACTION, TYPE, DECRYPTION PROFILE, LOG SETTINGS, LOG SUCCESSFUL SSL HANDSHAKE, LOG UNSUCCESSFUL SSL HANDSHAKE) / Rule Usage(...)`。
- Add 弹窗 800×359：`General / Source / Destination / Service/URL Category / Options` 五个页签；Options 含 Action（No Decrypt / Decrypt）、Type、Decryption Profile、Log Settings、Log Successful/Unsuccessful SSL Handshake、Log Forwarding。

## DoS Protection Policy 真实基线

- 路由：`#policies::vsys1::policies/dos-rulebase`
- 列表：`# / NAME / TAGS / Source(ZONE/INTERFACE, ADDRESS, USER) / Destination(ZONE/INTERFACE, ADDRESS) / SERVICE / Protection(ACTION, AGGREGATE, CLASSIFIED, SCHEDULE, LOG FORWARDING) / Rule Usage(...)`。
- Add 弹窗 600×359：`General / Source / Destination / Option/Protection` 四个页签；Source/Destination 有 Type（ZONE/INTERFACE）+ 列表；Option/Protection 有 Service、Action、Schedule、Log Forwarding、Aggregate、Classified Profile、Address。
- `.94` API 中 DoS 的 `from/to zone any` 会被拒绝（`not a valid reference`），需要配置真实 zone；E2E seed 临时 ethernet1/8 + zone-dos-v2 并使用。

## Authentication Enforcement 真实基线

- 路由：`#objects::vsys1::objects/authentication`
- 列表：`NAME / LOCATION / AUTHENTICATION METHOD / AUTHENTICATION PROFILE`；设备内置预定义 `default-web-form`（web-form）、`default-browser-challenge`（browser-challenge）、`default-no-captive-portal`（no-captive-portal），LOCATION 显示 Predefined。
- Add 弹窗 480×255：Name、Authentication Method、Authentication Profile、Message。
- 配置位置：vsys authentication-object 或 shared authentication-object；本页读取两处，创建时默认 vsys。

## Custom URL Category 真实基线

- 路由：`#objects::vsys1::objects/custom-objects/url-category`
- 列表：`NAME / LOCATION / TYPE / MATCH`。
- Add 弹窗 550×538：Name、Description、Type；下方为 `Matches any of the following URLs, domains or host names` 与 SITES 网格（Add/Delete/Import/Export）；真实 WebUI 在保存域名时还会弹出 Append trailing slash 提醒。
- 配置位于 `profiles/custom-url-category`；`type` 默认 `URL List`，`list` 为 member 数组。

## Syslog Server Profile 真实基线

- 路由：`#device::vsys1::device/server-profile/syslog`
- 列表：`NAME / LOCATION / Servers(NAME, SYSLOG SERVER, TRANSPORT, PORT, FORMAT, FACILITY)`；按 server 展开。
- Add 弹窗 650×332：`Servers / Custom Log Format`；Servers 页为 Name + 服务器表（NAME / SYSLOG SERVER / TRANSPORT / PORT / FORMAT / FACILITY，Add/Delete）；Custom Log Format 页为 LOG TYPE / CUSTOM FORMAT 列表（Config、System、Threat、Traffic、URL、Data、WildFire、Tunnel、Authentication、User-ID、HIP Match、Globalprotect、Iptag、Decryption）及 Escaping（Escaped Characters / Escape Character）。
- 配置位于 `shared.log-settings.syslog`；server 数组最多 4 个（schema）。

## Authentication Sequence 真实基线

- 路由：`#device::vsys1::device/authentication-sequence`
- 列表：`NAME / LOCATION / PROFILE LIST`。
- Add 弹窗 600×421：Name；三个复选框（Exit the sequence on failed authentication、Use domain to determine authentication profile、Use User-ID domain to determine authentication profile）；AUTHENTICATION PROFILES 列表（Add/Delete/Move Up/Move Down）。
- `authentication-profiles` 引用 `shared.authentication-profile`；`.94` 验证：method 为 `none` 的 profile 不能作为 sequence 引用，`local-database` 可以被引用。

## Password Profile 真实基线

- 路由：`#device::vsys1::device/password-profiles`
- 列表：`NAME / OPTIONS`；底部 `Add / Delete / Clone`（无 PDF/CSV）。
- Add 弹窗 480×237：Name、Required Password Change Period (days)、Expiration Warning Period (days)、Post Expiration Admin Login Count、Post Expiration Grace Period (days)。
- 配置位于 `mgt-config.password-profile`；四个数值范围分别为 0–365、0–30、0–3、0–30。

## Local User Group 真实基线

- 路由：`#device::vsys1::device/local-user-database/user-groups`
- 列表：`NAME / LOCATION / LOCAL USERS`。
- Add 弹窗 400×329：Name、All Local Users 复选框、USER 列表（Add/Delete）。
- 配置位于 `shared.local-user-database.user-group`；`user` 为成员数组；真实 WebUI 的 All Local Users 是选择全部用户的便利项，schema 中没有单独的布尔字段。

## Email Server Profile 真实基线

- 路由：`#device::vsys1::device/server-profile/email`
- 列表：`NAME / LOCATION / Servers(NAME, EMAIL DISPLAY NAME, FROM, TO, ADDITIONAL RECIPIENT, EMAIL GATEWAY, PROTOCOL, PORT, TLS VESRION, AUTHENTICATION METHOD, CERTIFICATE PROFILE)`；按 server 展开。
- Add 弹窗 800×397：`Servers / Custom Log Format`；Servers 页为 Name + 服务器表（Add/Delete）；Custom Log Format 页为 14 种日志格式与 Escaping。
- 配置位于 `shared.log-settings.email`；server 字段含 display-name、from、to、and-also-to、gateway、protocol、port、tls-version、auth、certificate-profile、username、password；server 最多 4 个。

## HTTP Server Profile 真实基线

- 路由：`#device::vsys1::device/server-profile/http`
- 列表：`NAME / LOCATION / TAG REGISTRATION / Servers(NAME, ADDRESS, PROTOCOL, PORT, TLS VERSION, CERTIFICATE PROFILE, HTTP METHOD)`；按 server 展开。
- Add 弹窗 650×484：Name、Tag Registration 复选框（备注 User-ID agent）、`Servers / Payload Format` 两页；服务器表列为 NAME / ADDRESS / PROTOCOL / PORT / TLS VERSION / CERTIFICATE PROFILE / HTTP METHOD / USERNAME / PASSWORD，Add/Delete 与 Test Server Connection。
- 配置位于 `shared.log-settings.http`。`.94` API 要求：当 Tag Registration 启用时，HTTP method 必须为 GET，且 Username/Password 不能为空；否则报 `HTTP method must be GET, Username/Password must not be empty when Tag Distribution is chosen`。

## SNMP Trap Server Profile 真实基线

- 路由：`#device::vsys1::device/server-profile/snmp-trap`
- 列表：`NAME / LOCATION / VERSION`。
- Add 弹窗 800×331：Name、Version（V2c/V3）；V2c 为 NAME / SNMP MANAGER / COMMUNITY 表格；V3 使用 manager / user / engineid / authpwd / privpwd / authproto / privproto。
- 配置位于 `shared.log-settings.snmptrap`；`version` 为 union（v2c 或 v3），server 条目最多 4 个。

## NetFlow Server Profile 真实基线

- 路由：`#device::vsys1::device/server-profile/netflow`
- 列表：`NAME / LOCATION / Template Refresh Rate(PACKETS, MINUTES) / ACTIVE TIMEOUT / PAN-OS FIELD TYPES / Servers(NAME, HOST, PORT)`。
- Add 弹窗 650×432：Name、Template Refresh Rate（Minutes、Packets）、Active Timeout (min)、PAN-OS Field Types、服务器表（NAME / NETFLOW SERVER / PORT，Add/Delete）。
- 配置位于 `shared.server-profile.netflow`；minutes 1–3600、packets 1–600、active-timeout 1–60，server 最多 2 个。

## SCP Server Profile 真实基线

- 路由：`#device::vsys1::device/server-profile/scp`
- 列表：`NAME / LOCATION / SERVER / PORT / USER NAME`。
- Add 弹窗 600×309：Name、Server、Port、User Name、Password、Confirm Password、Path、Fingerprint。
- 配置位于 `shared.server-profile.scp`；`.94` 读回的 password 为加密/掩码形式；本次 E2E 验证了新建密码与编辑保留。

## TACACS+ Server Profile 真实基线

- 路由：`#device::vsys1::device/server-profile/tacplus`
- 列表：`NAME / LOCATION / SERVERS / OTHERS`。
- Add 弹窗 600×475：Profile Name、Administrator Use Only、Server Settings（Timeout (sec)、Authentication Protocol、Use single connection for all authentication）、Servers 表（NAME / TACACS+ SERVER / SECRET / PORT，Add/Delete）。
- 配置位于 `shared.server-profile.tacplus`；secret 为加密字段；server 最多 4 个。

## RADIUS Server Profile 真实基线

- 路由：`#device::vsys1::device/server-profile/radius`
- 列表：`NAME / LOCATION / SERVERS / OTHERS`。
- Add 弹窗 600×555：Profile Name、Administrator Use Only、Server Settings（Timeout (sec)、Retries、Authentication Protocol、Allow users to change passwords after expiry、Make Outer Identity Anonymous、Certificate Profile）、Servers（NAME / RADIUS SERVER / SECRET / PORT，Add/Delete）。
- 配置位于 `shared.server-profile.radius`；protocol 可选 CHAP、PAP、PEAP-MSCHAPv2、PEAP-with-GTC、EAP-TTLS-with-PAP；server 最多 4 个。

## Kerberos Server Profile 真实基线

- 路由：`#device::vsys1::device/server-profile/kerberos`
- 列表：`NAME / LOCATION / SERVERS / OTHERS`。
- Add 弹窗 600×360：Profile Name、Administrator Use Only、Servers（NAME / KERBEROS SERVER / PORT，Add/Delete）。
- 配置位于 `shared.server-profile.kerberos`；server 最多 4 个，port 默认 88。

## Interface Management Profile 真实基线

- 路由：`#network::vsys1::network/network-profiles/interface-mgmt`
- 列表：`NAME / PING / TELNET / SSH / HTTP / HTTP OCSP / HTTPS / SNMP / RESPONSE PAGES / USER-ID / USER-ID SYSLOG LISTENER-SSL / USER-ID SYSLOG LISTENER-UDP / PERMITTED IP ADDRESSES`。
- Add 弹窗 600×551：Name；Administrative Management Services（HTTP、HTTPS、Telnet、SSH）；Network Services（Ping、HTTP OCSP、SNMP、Response Pages、User-ID、User-ID Syslog Listener-SSL、User-ID Syslog Listener-UDP）；PERMITTED IP ADDRESSES 表（Add/Delete，含 IPv4/IPv6 示例）。
- 配置位于 `devices.entry.network.profiles.interface-management-profile`。

## Monitor Profile 真实基线

- 路由：`#network::vsys1::network/network-profiles/tunnel-monitor`
- 列表：`NAME / ACTION / INTERVAL / THRESHOLD`，含内置 `default` 行（wait-recover、3 sec、5）。
- Add 弹窗 500×225：Name、Action（Wait Recover/Fail Over）、Interval (sec)、Threshold。
- 配置位于 `devices.entry.network.profiles.monitor-profile`；interval 2–100、threshold 2–10。

## BFD Profile（network/network-profiles）真实基线

- 路由：`#network::vsys1::network/network-profiles/bfd-profile`
- 列表：`NAME / MODE / DESIRED MINIMUM TX INTERVAL (MS) / REQUIRED MINIMUM RX INTERVAL (MS) / DETECTION TIME MULTIPLIER / HOLD TIME (MS) / ENABLE MULTIHOP`，含内置 `default` 行（active、1000、1000、3、0）。
- Add 弹窗 400×331：Name、Mode（Active/Passive）、Desired Minimum Tx Interval (ms)、Required Minimum Rx Interval (ms)、Detection Time Multiplier、Hold Time (ms)、Enable Multihop、Minimum Rx TTL。
- 配置位于 `devices.entry.network.profiles.bfd-profile`；该页与路由 BFD profile（`network/routing/routing-profiles/bfd`）是不同页面/作用域。

## LDAP Server Profile 真实基线

- 路由：`#device::vsys1::device/server-profile/ldap`
- 列表：`NAME / LOCATION / SERVERS / OTHERS`。
- Add 弹窗 800×462：Profile Name、Administrator Use Only、Server List（NAME），Server Settings（Type、Base DN、Bind DN、Password、Confirm Password、Bind Timeout、Search Timeout、Retry Interval、Require SSL/TLS secured connection、Verify Server Certificate for SSL sessions）。
- 配置位于 `shared.server-profile.ldap`；server 最多 4 个，port 默认 389；SSL 默认 yes。

## LLDP Profile 真实基线

- 路由：`#network::vsys1::network/network-profiles/lldp-profile`
- 列表：`NAME / MODE / SNMP SYSLOG NOTIFICATION / PORT DESCRIPTION / SYSTEM NAME / SYSTEM DESCRIPTION / SYSTEM CAPABILITIES / MANAGEMENT ADDRESS`。
- Add 弹窗 400×588：Name、Mode（transmit-receive/transmit-only/receive-only）、SNMP Syslog Notification、Optional TLVS（Port Description、System Description、System Name、System Capabilities）、Management Address 表（NAME / INTERFACE / IP CHOICE，Add/Delete/Move Up/Move Down）。
- 配置位于 `devices.entry.network.profiles.lldp-profile`；Management Address 的 IP 以 entry 直接子元素 `ipv4`/`ipv6` 写入（不是 `<choice>` 包装）；`interface` 必须是已配置接口，本次 E2E 临时 seed `ethernet1/8`。

## Data Patterns 真实基线

- 路由：`#objects::vsys1::objects/custom-objects/data-patterns`
- 列表分组：Profile（NAME / LOCATION / TYPE）与 Pattern（NAME / DEFAULT FILE TYPE / PATTERN）。
- Add 弹窗 750×498：Name、Description、Pattern Type；行内表格（File Properties：NAME/FILE TYPE/FILE PROPERTY/PROPERTY VALUE；Regular Expression：NAME/FILE TYPE/REGEX；Predefined Pattern：NAME/FILE TYPE），表格下方 Add/Delete/Clone。
- 配置位于 `devices.entry.vsys.entry.profiles.data-objects`。File Properties 的 `file-property` 是内部引用名（如 `panav-rsp-pdf-dlp-author`，显示标签 Author），不是显示标签；映射来自真实 WebUI `predefined.php?init.js` 的 `<dlp-file-property>`。
- Regex 的 file-type 由 member 组成；`.94` 上 `any`/`docx`/`doc` 可用，`pdf` 不被接受（本次实测）。
