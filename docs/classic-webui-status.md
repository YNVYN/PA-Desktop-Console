# 经典模式（真实 PAN-OS WebUI 风格）迁移状态

- 状态：已完成 120 个专属 v2 页面（117 个 config 页 + 3 个 existing 原生路由拦截）；0 个 config 页仍使用经典通用页的 schema 通用表单。所有经典专属页面中已无 `WebUiScopeEditor` / `ConfigSchemaPage` 引用；Setup 采用 WebUI 风格只读卡片 + 专用齿轮编辑弹窗。
- 发布版本：0.0.12（2026-12-29）；当前 main 已覆盖全部 120 个映射页面；0.0.12 将原生模式全部 117 个配置页重写为独立原生页面并移除经典回退，更新调度与服务路由选项对齐真实 WebUI，并补充经典模式批量 XML 导入、Device > Licenses 只读页和设备切换；0.0.11 将 Setup 卡片与齿轮弹窗改为专用 WebUI 风格编辑器，并修复经典模式扳手菜单、原生侧栏层级缩进、原版 Web UI 凭据勾选与加载状态；0.0.10 按 WebUI 详情弹窗逐项对齐 Setup、接口、虚拟路由器、GP Agent、证书、安全/策略/对象等，并继续移除 MSI 发布链路；0.0.9 增加原生菜单一键收起、Web UI 账号密码自动填充与持久缓存；0.0.8 将自动更新改为 NSIS + electron-updater；0.0.7 为页面与版本兼容版本。
- 0.0.12 之后的 main 更新（尚未发布）：Objects/Policies 批量导入改为 CSV 并支持原生模式；Setup Management 卡片字段按 WebUI 去重，Setup > Interfaces 的管理接口可点击编辑（经典与原生）；经典 Monitor 增加 WebUI 日志分组、14 种支持的日志类型与专用日志页，行首详情图标打开详细日志视图，日志页支持原生过滤器构建、点击字段填充和字段显示/隐藏；警报/统一因公共 XML API 不支持而隐藏。工具菜单新增快捷操作页，可配置管理接口 IP、时区/区域/DNS/NTP、6 类更新计划，并按两阶段顺序更新应用和威胁库/病毒库，后台进度在页面切换后保留。策略命中数 API 经 .92/.94 验证可用，保留原控件。

## 覆盖范围

`src/renderer/src/assets/webui-config-pages.json` 共 132 页：

| 类型 | 数量 | 经典模式处理 |
| --- | ---: | --- |
| `handling=config` | 117 | 全部进入经典模式；117 页均为专属 v2 |
| `handling=existing` | 3 | 全部拦截原生路由，使用专属 v2（addresses / addressGroups / serviceGroups） |
| `handling=exclude` | 12 | 不参与映射 |
| 合计映射页 | 120 | 120 页专属 v2 + 0 页经典通用页 |

- `App.tsx` 的 `renderClassicRoute` 会把所有 `webui:*` config 页交给 `ClassicWebUiConfigPage` 或 `ClassicGenericWebUiPage`；`addresses`、`addressGroups`、`serviceGroups` 三个原生路由也被拦截。经典模式下不再回退到原生 WebUI 配置页。
- 非 `webui:*` 路由（Dashboard/ACC/Monitor/控制台工具等）不在本次范围内。

## 公共骨架

- `src/renderer/src/pages/classic/CwKit.tsx` + `cwui.css`
  - CwPageTabs、CwSearchBar、CwGrid（分组表头、可选隐藏选择框、逐行可选、行样式、多行列、行高 26px）、CwTagSelect（下拉多选 Tags）、CwActionBar、CwDialog（居中、标题栏、OK/Cancel 或自定义底部）、CwFormRow，以及字段/字段集/子表/垂直页签等样式。
- 真实 WebUI 参考流程与截图：本地保留，不提交到仓库（`preview-v*/` 已加入 `.gitignore`）。
- 逐页细节：`docs/webui-graphical-pages.md`。

## 专属 v2 页面（120）

### 14 个优先页

- `network/ipsec-tunnels`
- `network/network-profiles/ike-gateways`
- `network/global-protect/portals`
- `network/global-protect/gateways`
- `network/routing/routing-profiles/bfd`
- `network/routing/logical-routers`（无真实基线，按 WebUI 约定推断）
- `network/routing/routing-profiles/ospf`
- `network/routing/routing-profiles/ospfv3`
- `network/routing/routing-profiles/ripv2`
- `network/routing/routing-profiles/multicast`
- `network/routing/routing-profiles/bgp`
- `network/gre-tunnels`
- `network/zones`
- `network/interfaces`

### 策略页（10）

- `policies/security-rulebase`（Security Policy；6 页签，默认规则合成只读行，Move Up/Down、Enable/Disable 已验证）
- `policies/nat-rulebase`（NAT Policy；3 页签，源/目的转换，目的区域强制校验，Group 支持更改组内全部规则、移动组内全部规则、克隆组内全部规则与删除组内全部规则）
- `policies/qos-rulebase`（QoS Policy；7 页签，DSCP/ToS 与 Class/Schedule）
- `policies/pbf-rulebase`（PBF Policy；4 页签，ANY 源区域以空 zone 序列化，Forward/Monitor）
- `policies/application-override-rulebase`（Application Override；4 页签，TCP/UDP + 端口列表校验）
- `policies/authentication-rulebase`（Authentication Policy；5 页签，认证强制/超时/日志）
- `policies/tunnel-inspect-rulebase`（Tunnel Inspection；5 页签，真实协议 gre/gtp/ipsec/vxlan、VNI、层级与丢弃选项）
- `policies/ssl-decryption-rulebase`（Decryption；5 页签，No Decrypt/Decrypt、SSL Forward Proxy/SSH Proxy、Profile）
- `policies/dos-rulebase`（DoS Protection；4 页签，Deny/Allow/Protect、Aggregate/Classified Profile）
- `policies/sdwan-rulebase`（SD-WAN Policy；路径质量、流量分布、NAT 会话失败切换）

### 对象 / 既有路由页（19）

- `objects/addresses`（拦截原生 `addresses`）
- `objects/address-groups`（拦截原生 `addressGroups`）
- `objects/service-groups`（拦截原生 `serviceGroups`）
- `objects/services`
- `objects/tags`
- `objects/application-groups`
- `objects/dynamic-user-groups`
- `objects/regions`（真实列表基线；Add 弹窗未能抓取）
- `objects/schedules`（Daily/Weekly/Non-recurring；真实列表、Daily/Weekly 弹窗基线）
- `objects/dynamic-block-lists`（EDL；真实列表/弹窗基线两侧页签；Server Authentication/Test Source 等仍有差异）
- `objects/security-profile-groups`（7 个配置文件下拉；真实列表/弹窗基线）
- `objects/global-protect/hip-profiles`（HIP Profile；Match 文本框 + Add Match Criteria）
- `objects/log-forwarding`（Log Forwarding；profile + match 列表；预定义 IoT 行未合成）
- `objects/security-profiles/file-blocking`（File Blocking；profile + 规则表）
- `objects/security-profiles/wildfire-analysis`（WildFire Analysis；Rules + Inline Cloud Analysis）
- `objects/security-profiles/data-filtering`（Data Filtering；Data Capture + 规则表；需引用 data-objects）
- `objects/authentication`（Authentication Enforcement；vsys/shared，Method/Profile/Message）
- `objects/custom-objects/url-category`（Custom URL Category；URL List/Category Match，站点文本）
- `objects/custom-objects/data-patterns`（Data Patterns；File Properties 内部文件属性引用、Regular Expression、文件类型/正则校验；Predefined 未暴露）

### 设备页（18）

- `device/setup`（Device Setup；按 Management / Operations / Services / Interfaces / Telemetry / Content-ID / WildFire / Session / HSM / ACE 组织；Management 使用双列分区卡片，其余组使用组内页签；Operations 支持保存候选配置、回退到运行配置、打开提交页并显示软件/设备信息摘要，Interfaces 复用 `ClassicInterfacesPage`，其余复用 classic `WebUiScopeEditor`）
- `device/server-profile/syslog`（Syslog Server Profile；Servers + Custom Log Format，14 种日志格式与 Escaping）
- `device/authentication-sequence`（Authentication Sequence；profile 列表与三个序列选项）
- `device/password-profiles`（Password Profile；4 个密码策略数值）
- `device/local-user-database/user-groups`（Local User Group；All Local Users + 用户标签）
- `device/server-profile/email`（Email Server Profile；服务器表 + Custom Log Format）
- `device/server-profile/http`（HTTP Server Profile；服务器表 + Payload Format；Tag Registration）
- `device/server-profile/snmp-trap`（SNMP Trap Server Profile；V2c/V3，manager/community 或 v3 凭据）
- `device/server-profile/netflow`（NetFlow Server Profile；模板刷新率/active timeout/服务器表）
- `device/server-profile/scp`（SCP Server Profile；Server/Port/User/Password/Path/Fingerprint）
- `device/server-profile/tacplus`（TACACS+ Server Profile；timeout/protocol/single connection/服务器表）
- `device/server-profile/radius`（RADIUS Server Profile；5 种协议、retries/timeout、服务器表）
- `device/server-profile/kerberos`（Kerberos Server Profile；Admin Use Only、host/port 服务器表）
- `device/server-profile/ldap`（LDAP Server Profile；Server List、Type/Base DN/Bind DN/超时/SSL 设置）
- `device/certificate-management/certificates`（Certificates；列表、生成、导入/导出、用途与删除清理）
- `device/certificate-management/certificate-profile`（Certificate Profile；用户名来源/域、CRL/OCSP、CA 表）
- `device/certificate-management/ocsp-responder`（OCSP Responder；名称/主机名校验与列表）
- `device/certificate-management/ssl-tls-service-profile`（SSL/TLS Service Profile；证书、TLS 版本与算法）

### 网络页（9）

- `network/network-profiles/interface-mgmt`（Interface Management Profile；管理/网络服务复选框、permitted IP 表）
- `network/network-profiles/tunnel-monitor`（Monitor Profile；Action/Interval/Threshold，内置 default 行）
- `network/network-profiles/bfd-profile`（BFD Profile；Active/Passive、计时器、multihop/TTL，内置 default 行）
- `network/network-profiles/lldp-profile`（LLDP Profile；模式、Syslog 通知、Optional TLVs、Management Address）
- `network/network-profiles/ike-crypto`（IKE Crypto；真实 5 列列表 + 双栏 Add 弹窗，DH/加密/认证有序列表、生命周期、IKEv2 认证倍数）
- `network/network-profiles/ipsec-crypto`（IPSec Crypto；ESP/AH、加密/认证有序列表、DH、Lifetime、可选 Lifesize）
- `network/dhcp`（DHCP Server/Relay；IP 池、保留地址、DNS/WINS/NTP、自定义选项与 IPv6）
- `network/virtual-routers`（Virtual Router；ECMP/管理距离、静态路由、RIP、OSPF/OSPFv3、Multicast、BGP 与策略）
- `network/dns-proxy`（DNS Proxy；缓存/查询、默认 DNS、域名规则、静态条目）

## 经典通用页（0 个 config 页）

原 49 个使用 schema 通用表单的 config 页面已全部替换为专属页面/路由；`ClassicGenericWebUiPage.tsx` 仅保留为未映射路由的兜底。

## 仍未补齐的页面专属功能

当前逐页差异、剩余缺口与优先级以 `docs/option-research/` 各分域报告为准（`policies.md`、`objects.md`、`network.md`、`device.md` 与总览 `README.md`）。本文件保留经典模式的迁移范围、页面计数与验证记录；所有映射 config 页面均为专属 v2。

## 验证记录

- `.94`（192.168.13.94，PAN-OS 11.1.4）真机 E2E 已验证：IPSec、IKE、BFD、GRE、GP Portal、GP Gateway、Zones、Logical Router、Interfaces、OSPF Timer、Addresses、Address Groups、Service Groups、Services、Tags、Application Groups、Dynamic User Groups、Regions 的创建/编辑/删除和清理。
- 2026-12-24 新增经典页验证：Device Setup 10 个分组页签、Management 组默认双列展开 15 个 scope 表单（可切换紧凑卡片视图）、Operations 保存候选配置/保存与加载命名配置/配置导入/回退/候选与运行配置导出/软件摘要、Setup > Interfaces 改回只读管理接口状态表；DNS Proxy 经典列表 9 列、800×500 弹窗、Enable/Listening Interfaces 首行布局、Inheritance Source 接口下拉及 `DNS Proxy Rules / Static DNS Entries / Advanced` 页签；DHCP 真实 Server/Relay 列表列、Server Options 左侧标准选项/右侧自定义选项两栏布局、IP Pools 的 View Allocation 分配窗口、OPTIONS 点击跳转 Options 页签、700/400 弹窗、Server `Lease / Options` 页签与 PDF/CSV；GP 门户 Client Configurations Source User/Third-Party VPN Clients 标签输入、Satellite 配置源用户/设备序列号标签输入、OS 多值标签选择、Refresh Config/IPv4-IPv6 Internal Host Detection/MDM/Third-Party VPN Clients/Internal-External Gateways/Authentication Override/Agent UI（含 Welcome Page）/Custom Checks/HIP Collection（含 custom checks/process lists/exclusion categories）/GP App Config/Machine Account Serial/Client Certificate 保存/回读、Portal Data Collection 证书配置文件与 Custom Checks（Mac/Windows，保存/回读通过）、Local IP 接口地址候选与 Generate Ticket 弹窗（已提交门户 + client-auth 验证成功）；安全策略（Group：更改组内全部规则/移动组内全部规则/克隆组内全部规则/删除组内全部规则）/NAT Tags 下拉多选、Policy Optimizer 侧栏真实统计、Rule Usage 点击筛选、安全/NAT 列表 HIT COUNT/LAST HIT/FIRST HIT 列、安全 APPS SEEN 列（无流量时显示 —）与安全/NAT Audit Comment（`audit-comment` 属性，256 字符）与安全规则 Log at Session Start/End、Send ICMP Unreachable、Disable Server Response Inspection、QoS Marking、Tag Browser 规则标签筛选、Default View 分组菜单、Reset Rule Hit Counter（Selected）、安全/NAT Test Policy Match、Move 菜单（Top/Up/Down/Bottom）与 Highlight Unused Rules；GP 网关 Agent 7 个横向子页签、Client Settings Source User/OS/DNS Servers/DNS Suffixes/IP Pools 标签输入（Any 与具体值互斥）、Tunnel Settings 禁用字段、Network Services 继承来源下拉与 DNS/WINS、Video Traffic Applications 多选标签输入；GP 网关 Satellite 3 个横向子页签、Tunnel Interface 选择器与 Tunnel Configuration 复选框；GP 网关 Confirm Group Password 与组密码一致性校验、Client Settings Authentication Override、Source Address（Region/IP 标签输入；区域候选与保存前校验）、Retrieve Framed IP、Authentication Server IP Pool、Split Tunneling Access/Exclude Route、Include/Exclude Applications/Domains 保存/回读；IKE Crypto / IPSec Crypto 列表、Add、编辑回显、取消与清理；Interfaces 合并 24 个 Ethernet 默认行、动态 IP（Dynamic-PPPoE）、硬件 Link State、Management Profile、Virtual Router、Tag、VLAN/Virtual-Wire（inside）、Security Zone、SD-WAN Profile、Upstream NAT，并验证未配置行 `ethernet1/4` 进入新建弹窗后取消；Security 默认规则浅黄底、无复选框/不可选、TAGS=none、General 的 Description 文本域与 Group Rules By Tag；NAT 行号列表头空白（行号保留）、General 字段顺序与真实页面一致，临时 `sec-cwv06` 创建、回显和清理通过。
- 检查命令（全部通过）：
  - `npm run typecheck`
  - `npm test`：74/74
  - `npm run build`
  - i18n 提取：缺失 0/0
  - PAN-OS 版本门控：10.1（模拟）与 11.1.4（真机）E2E 通过
  - `node scripts/check-secrets.mjs`
  - `git diff --check`
- 截图：历史编号截图与真实参考已从仓库移除，仅在本地保留。

## 解除剩余阻塞

1. 开启设备 Advanced Routing（或提供 OSPF/OSPFv3/RIPv2/multicast/BGP/Logical Router 的真实 WebUI 访问），以补齐路由页基线。
2. 非优先 config 页面已全部改为专属页面，不再使用通用 schema 表单。
3. 本轮仅保留本地 commit；用户验收后再 push / 打标签 / 打包发布。
