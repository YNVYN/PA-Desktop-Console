# Device 分类选项逻辑全量审计

- 审计对象：`webui-config-pages.json` 中 id 以 `device/` 开头的全部页面（47 页：37 个 `handling=config`、10 个 `handling=exclude`；37 个配置页共 86 个 scope）。
- 真实 WebUI 证据：`/tmp/webui93`（192.168.13.93 的 PAN-OS 11.x WebUI 源码副本）；仅只读使用，没有联网、SSH、登录真实设备或提交配置。
- 仓库证据：`src/renderer/src/assets/webui-config-pages.json`、`src/renderer/src/assets/panos-schema.json`、`src/renderer/src/pages/WebUiConfigPage.tsx`、`WebUiScopeEditor.tsx`、`ConfigSchemaPage.tsx`、`ClassicWebUiConfigPage.tsx`、`ClassicGenericWebUiPage.tsx`、经典专用页面及 `docs/` 下既有审计。
- 结论口径：native = 原生模式（`webui:device/*` 路由）；classic = 经典 WebUI 风格模式。除 `device/setup` 有专门分组逻辑外，Device 分类没有专用原生页；classic 有 18 个 Device 专用页（含 10 个 server-profile、4 个 certificate-management、password-profiles、authentication-sequence、local-user-database/user-groups 与 device/setup），其余配置页仍是 `ClassicGenericWebUiPage`。

---

## 0. 执行摘要

1. **37 个配置页全部能进入渲染链，但没有一个 Device 页面有完整专用原生表单**：`WebUiConfigPage` 只对 `device/setup` 做了 8 个存储型分组（Management、Services、Telemetry、Content-ID、WildFire、Session、HSM、ACE），其余 36 页直接落到 `GenericWebUiConfigPage` → `WebUiScopeEditor`。数组 scope 才得到“列表 + 抽屉表单”，非数组 scope 直接退化成 `ConfigSchemaPage` 的对象表单。WebUI 的顶层页签、页内二级页签、注入 schema（`$.injected.*`）、操作按钮均未建模。
2. **Setup 是最严重的结构性缺口**：真实 Setup 有 10 个顶层页签（Management、Operations、Services、Interfaces、Telemetry、Content-ID、WildFire、Session、HSM、ACE），Management 又由 14 个 viewer 组成（General、Authentication、Device Certificate、Rulebase、Logging、SSH、Accounting、Panorama、Secure Communication、Message and Banner、Password Complexity、Edge Service Settings、AutoFocus、Logging Service）。当前 34 个 scope 是按 XML 容器切的，不是按 WebUI 页签切的；多个关键页签跨 2 个以上 XPath，且不少 WebUI 字段在 schema 中不存在。
3. **证书页不可用级别缺失**：真实证书页写 `shared.certificate` 之外还写 `shared.ssl-decrypt`（forward-trust/untrust、trusted-root-CA）、`devices.entry.deviceconfig.system`（web-server-certificate、syslog-certificate），并提供导入、生成、吊销、续期、导出、HA Key、用途勾选与条件禁用。当前 native 只编辑 `shared.certificate`，且 schema 的证书分支没有证书正文/私钥/用途；classic 也没有证书专用页。
4. **`union` 被当成普通分组**：`ConfigSchemaPage` 只对 `node-type=choice` 提供单选分支；`node-type=union` 会展开所有分支且保存时不删除兄弟分支。Authentication Profile 的 method、Administrators 的 permissions、SCEP 的 scep-challenge、Certificates 的 key、HA mode 等大量设备选项都是 union，当前 native 可同时写入互斥分支。
5. **字段的条件显示/必填/正则/范围联动基本没有实现**：WebUI 的 `avail`/动态默认值在 schema 中大量缺失；当前通用表单只按 schema 的静态 `hidden/internal/readonly` 过滤节点，保存前不校验必填、regex、min/max，也没有“原值/默认值”或 `avail` 条件联动。
6. **Administrators、Admin Roles、Authentication Profile/Sequence、User Identification 是高风险高价值页**：角色权限树、管理员类型/密码模式、认证方式联动、SAML/Cloud/MFA、Group Mapping 的 LDAP 类型默认值、可用组树查询均缺失。
7. **Log Settings 与 Response Pages 严重缺 scope**：Log Settings 当前只有 6 个 match-list，WebUI 至少还有 traffic/threat/url/data/wildfire/gtp/tunnel/sctp/authentication 等类型；系统日志动作字段（tagging）和 forward-to 未完整进入 schema。Response Pages 的真实保存还会写 `setting.application.notify-user`、`setting.ssl-decrypt.notify-user`、`vsys.url-admin-override.password` 等节点。
8. **Dynamic Updates 缺 `iot`、`url-database` 子键，Master Key 只映射了自检计划**：master-key 部署/轮换和 `auto-renew-mkey-lifetime` 未纳入当前 scope；Dynamic Updates 的更新计划与“立即检查/下载/安装”运营动作分离。
9. **Schema 缺失量可量化**：仅统计 Setup 相关 JS 里的 `Pan.schemaMkLink(... '$.config....')` 引用，就有数十个目标路径在 `panos-schema.json` 中不存在（完整清单见 §3.4 与 §24）。
10. **经典模式覆盖 18 个 Device 专属页**：10 个 `device/server-profile/*`（syslog/email/http/snmp-trap/netflow/scp/tacplus/radius/kerberos/ldap；SAML IdP 与 MFA 仍是通用页）、4 个 `device/certificate-management/*`、password-profiles、authentication-sequence、local-user-database/user-groups 与 `device/setup`（顶层新增 Operations（保存候选配置/回退/提交入口/版本摘要）与复用的 Interfaces 页签；Management 双列分区卡片，其余组内页签）为专用 v2；`administrators`、`admin-roles`、`authentication-profile`、`user-identification`、`log-settings`、`response-pages`、`scheduled-log-export`、`dynamic-updates`、`master-key` 等仍是通用页。即使是专用页，也普遍缺 WebUI 的 Test/Import/Export/条件联动。

---

## 1. 通用实现与审计基线

### 1.1 页面 → scope → 渲染

- `WebUiConfigPage.tsx`：先按 pageId 分派对象/策略/网络专用页；Device 没有分派项，全部落到 `GenericWebUiConfigPage`。
- `GenericWebUiConfigPage`：把 `page.scopes` 逐个 `schemaPathToSteps`。能解析的 scope 进入 `WebUiScopeEditor`；scope 多于 1 时用页签展示。
- `WebUiScopeEditor`：仅当 scope 根节点是 `array` 且 entry 有 `@name` 时渲染“名称/摘要/操作”列表，条目编辑用 `ConfigSchemaPage`；否则 fallback 到 `ConfigSchemaPage` 的对象表单。列表的 Add/Clone/Delete/Enable-Disable 只对数组条目有效。
- classic 侧：`ClassicWebUiConfigPage` 的 `CLASSIC_WEBUI_PAGES` 中 Device 项有 18 个；其中 `classic` 分支用 CwGrid 列表 + CwDialog 包 `ConfigSchemaPage`，非数组 scope 同样退化成 schema 表单。`ClassicGenericWebUiPage` 只是把全部 scope 平铺为 CwPageTabs，再调用 classic `WebUiScopeEditor`；`device/setup` 则由 `ClassicDeviceSetupPage` 组织；顶层新增 Operations（保存候选配置/回退/提交入口/版本摘要）与复用的 Interfaces 页签，Management 使用双列分区卡片，其余组使用组内页签。
- 通用表单的固有限制（与具体页面无关）：
  - 不支持 WebUI 注入 schema（`Pan.schemaMkNode/schemaMkLink`）及跨 XPath 的注入记录。
  - `union` 不是 `choice`，不提供互斥分支；所有分支都会显示，保存是合并式编辑，不会删除未选分支。
  - 不实现 WebUI 的 `avail` 条件显示、条件必填/条件默认值、依赖联动的下拉完成器（completion）；只会按 schema 的静态 `hidden/internal/readonly` 过滤节点。
  - 保存前不校验 `required`、`regex`、`min/max`；`<input type=number>` 的 min/max 只是浏览器提示。ConfigSchemaPage 保存是重新读取当前节点后合并 edits，再从当前节点 `edit`；这避免了误删未显示字段，但也意味着不能写跨节点副作用。
  - 不实现引用完整性检查（删除被管理员/认证配置文件/日志转发引用对象时的提示和清理），也不实现“Test Connection/Send Test Log/Test SCP”等 RemoteAction。
  - 敏感字段通过 schema `encrypt`/字段名启发式隐藏且不回显；但 WebUI 的部分加密方式（例如 local user 的 `phash` 由密码明文转换）并未在 schema 中表达。

### 1.2 Device 页面类型总览

| 类型 | 数量 | 原生 | 经典 |
|---|---:|---|---|
| `config` 页 | 37（86 scopes） | 全部 `WebUiConfigPage`；`device/setup` 分组，其余通用 | 18 专用、19 通用 |
| `exclude` 页 | 10 | 运营/状态/诊断页，不映射 XML 表单 | 不参与映射 |

`exclude` 的 10 页：Config Audit、Device Quarantine、Troubleshooting、Software、GlobalProtect Client、Plugins、Licenses、Support、Policy Recommendation > IoT、Policy Recommendation > SaaS（详见 §22）。

---

## 2. 逐页审计

> 每节依次给出：路由/schema、真实 WebUI 证据、真实 XPath/页签、字段与选项逻辑、native 状态、classic 状态、改造建议与优先级。为避免重复，通用限制只在 §1.1 说明，各页只写该页特有缺口。

---

## 3. `device/setup` — Setup

**路由/schema**：`webui:device/setup`；无独立 schema，映射 34 个 scope（见下表）。

**真实 WebUI 证据**：
- `js/pan/device/SetupViewer.js:17-155`：Setup 顶层页签顺序为 Management、Operations、Services、Interfaces、Telemetry、Content-ID、WildFire、Session、HSM、ACE；Operations 只在有权限/运行状态时出现，HSM 依赖型号，ACE 与 IPSec 依赖平台/模式。
- `js/pan/device/setup/SetupManagementViewer.js:12-100`：Management 是 `PanCompositeViewer`，不是 XML 容器；由 `SetupManagementGeneral`、`SetupManagementAuth`、`SetupManagementRulebase`、`SetupManagementLogging`、`SetupManagementSshProfile`、`SetupManagementAccounting`、`SetupManagementPanorama`、`SetupSecureCommunication`、`SetupMessageAndBannerViewer`、`SetupPasswordComplexityViewer`、`SetupEdgeServiceSettingsViewer` 组成；设备证书、Log Interface、AutoFocus、Logging Service 按运行条件插入。
- 其余真实页签的 viewer：`SetupServicesViewer.js`、`SetupDeviceInterfacesViewer.js`/`EditManagementInterface.js`、`SetupTelemetryViewer.js`、`SetupContentIDViewer.js`、`SetupAdvMalwareViewer.js`、`SetupSessionViewer.js`、`SetupHSMViewer.js`、`SetupCloudAppViewer.js`。
- `SetupViewer.js` 的 Services viewer 在单 vsys 设备上用 `SetupServicesViewer`（system 级），多 vsys/Panorama 分支用 `SetupVsysServiceRouteViewer`；因此 `vsys.route.service` 只是该页的一部分。

**当前 native**：`WebUiConfigPage.tsx:60-100` 的 `SETUP_TAB_GROUPS` 把 34 个 scope 按 label 正则归到 8 个组：Management、Services、Telemetry、Content-ID、WildFire、Session、HSM、ACE。没有 Operations、Interfaces 组；Scope 的多寡按“XML 容器”而不是真实页签。`WebUiConfigPage.tsx:193-230` 用 `setupGroupKey` 分组。classic 没有 Setup 专用页，`ClassicGenericWebUiPage` 把 34 个 scope 平铺成 34 个 CwPageTabs。

### 3.1 34 个 Setup scope 与 WebUI 归属

| # | WebUI 位置 | scope（schema 根） | 真实证据/关键点 | 主要缺口 |
|---:|---|---|---|---|
| 1 | Management → General；Interfaces；Services；Accounting；SSH Profile | `devices.entry.deviceconfig.system` | `SetupManagementGeneralViewer.js:8-87`、`SetupManagementAuthViewer.js:9-27`、`SetupServicesViewer.js:4-27`、`SetupManagementSshProfilesViewer.js`、`SetupManagementAccountingSettings.js`、`EditManagementInterface.js` | 真实 General 是混合注入 schema，当前只映射 system；缺 aux/fec/mgmt redundancy；接口页无 scope |
| 2 | Management → General（以及 Session/Content-ID 的少数字段） | `devices.entry.deviceconfig.setting` | `SetupManagementGeneralViewer.js:55-86`、`SetupServicesViewer.js` 的 DNS/NTP/Proxy、`SetupContentIDViewer.js` | 只映射 setting 根；General 的 hostname/domain/login-banner/timezone/locale 在 system，当前被拆到 #1 |
| 3 | Management → Authentication / Rulebase / Logging / Panorama / Secure Communication / Message and Banner 等 | `devices.entry.deviceconfig.setting.management` | `SetupManagementAuthViewer.js:9-27`、`SetupManagementRulebaseViewer.js:9-23`、`SetupManagementLoggingViewer.js:844-917`、`SetupManagementPanoramaViewer.js:220-292`、`SetupSecureCommunicationViewer.js:9-15` | 字段极多且被合成一个对象表单；大量 `setting.management.*` 字段不在 schema（见 §3.4）；跨页签定位丢失 |
| 4 | Management → Panorama | `devices.entry.deviceconfig.system.panorama` | `SetupManagementPanoramaViewer.js:220-330,430-760` | 真实 General 里的 management-type 注入节点（local-panorama/cloud-service）不在 XML；native 直接显示 schema choice 分支，缺 managed-by 逻辑和跨 management 字段 |
| 5 | Services（Virtual Systems） | `devices.entry.vsys.entry.route.service` | `SetupViewer.js` Services 分支、`SetupVsysServiceRouteViewer`/`ServiceRouteViewer.js` | 仅多 vsys/Panorama 的子集；单 vsys 的 Services 应走 system 的 DNS/NTP/Proxy，当前没有独立 scope |
| 6 | Telemetry | `devices.entry.deviceconfig.system.device-telemetry` | `SetupTelemetryViewer.js`/`DeviceTelemetryStatusCompositeViewer.js` | 字段可编辑，但是否允许由 license/Telemetry 状态决定；native 不显示状态/条件 |
| 7 | Content-ID / X-Forwarded-For | `devices.entry.deviceconfig.setting.ctd` | `SetupContentIDViewer.js:11-15,137-178` | 只映射 ctd；同页还写 `setting.url.dynamic-url-timeout`（schema 缺），并与 vsys 内容设置交叉 |
| 8 | Content-ID (PAN URL DB) | `devices.entry.deviceconfig.setting.pan-url-db` | `SetupContentIDViewer.js:11-15` | 真实字段还引用 `pan-url-db.private-cloud-secure-conn-client`（schema 缺） |
| 9 | Content-ID (Configuration) | `devices.entry.deviceconfig.setting.config` | `SetupContentIDViewer.js:11-15` | `rematch` 实际位于 Session 页签，`append-ending-token` 在 Content-ID；当前一个 scope 两项，跨页签错位 |
| 10 | Content-ID (Inline URL) | `devices.entry.deviceconfig.setting.inline-url-setting` | `SetupContentIDViewer.js:672-735` | 基本可编辑；缺 runtime 估时与条件显示 |
| 11 | Content-ID (Inline Spyware) | `...setting.inline-spyware-setting` | `SetupContentIDViewer.js:741-805` | 同上 |
| 12 | Content-ID (Inline WildFire) | `...setting.inline-wf-setting` | `SetupContentIDViewer.js:809-860` | 同上 |
| 13 | WildFire | `devices.entry.deviceconfig.setting.wildfire` | `SetupAdvMalwareViewer.js`、`SetupContentIDViewer.js:526-610` | WebUI 还引用 `wildfire.cloud-server`、`cloud-inline-wildfire.report-benign/grayware-file`（schema 路径不匹配） |
| 14 | Session / Session Timeouts | `devices.entry.deviceconfig.setting.session` | `SetupSessionViewer.js:11-95,687-930` | 当前不含 `setting.net-inspection`（Enable L3/L4 Header Inspection），WebUI Session 页签有；SCTP 超时/进程队列字段也未全映射 |
| 15 | TCP Settings | `devices.entry.deviceconfig.setting.tcp` | `SetupSessionViewer.js:1036-1130` | 可编辑；缺 SIP TCP cleartext、TCP retransmit scan 的交叉引用（部分在 `ctd`/`session`） |
| 16 | VPN Session Settings | `devices.entry.deviceconfig.setting.vpn.ikev2` | `SetupSessionViewer.js:960-1030` | 字段可编辑；缺环境条件（IKEv2/HA） |
| 17 | Jumbo Frame | `devices.entry.deviceconfig.setting.jumbo-frame` | `SetupSessionViewer.js:660-685` | 与 interface MTU/硬件能力联动未实现 |
| 18 | NAT | `devices.entry.deviceconfig.setting.nat` | `SetupSessionViewer.js:500-540` | 选项 `dipp-oversub` 1x/2x/4x/8x；native 只显示叶字段，无联动 |
| 19 | NAT64 | `devices.entry.deviceconfig.setting.nat64` | `SetupSessionViewer.js` | 可编辑；缺 IPv6/硬件条件 |
| 20 | IPv6 Rate Limit | `devices.entry.deviceconfig.setting.icmpv6-rate-limit` | `SetupSessionViewer.js:425-460` | 可编辑；缺作用域条件 |
| 21 | SSL Decryption / CRL OCSP / SSL Forward Proxy | `devices.entry.deviceconfig.setting.ssl-decrypt` | `SetupSessionViewer.js:1140-1230`、`SetupSSLForwardProxyViewer.js`、`SetupCRLOCSPConfig.php` | 仅 setting.ssl-decrypt；Content-ID 页的 `vsys.entry.setting.ssl-decrypt.allow-forward-decrypted-content` 不在该 scope |
| 22 | Service Route | `devices.entry.deviceconfig.system.route` | `ServiceRouteViewer.js:925-990`、`SetupServiceRouteConfig.php` | `service`/`destination` 数组可编辑，但 WebUI 的默认路由/源接口限制和 HA 条件缺失 |
| 23 | SNMP Setup | `devices.entry.deviceconfig.system.snmp-setting` | `SetupSNMPConfig.php`、`SnmpViewer.js` | v2c/v3 切换是 union；v3 views/users 嵌套；native 无互斥与 v2c/v3 切换提示 |
| 24 | SSH Profile | `devices.entry.deviceconfig.system.ssh.mgmt` | `SetupManagementSshProfilesViewer.js` | 真实页面有 `mgmt.client-profile`（隐藏）与 `mgmt.server-profile`；schema 只有 server-profile；客户端/服务端 profile 页未挂载 |
| 25 | Secure Communication | `devices.entry.deviceconfig.setting.management.secure-conn-server` | `SetupSecureCommunicationViewer.js:14-278` | 真实还有 authorization-list、disable-pre-defined-cert、check-client-identity、check-authorization-list、disconnect-wait-time 等；schema 只有 3 个字段 |
| 26 | Secure Communication (Client) | `...secure-conn-client` | `SetupSecureCommunicationViewer.js:14-210` | certificate-type 是 union（none/local/scep），native 无分支互斥；缺 check-server-identity 条件/固定值联动 |
| 27 | Message and Banner | `devices.entry.deviceconfig.system.motd-and-banner` | `SetupMessageAndBannerViewer.js:137-230` | 字段完整度较好；缺 color 下拉/文本颜色与 motd 启用条件的前端联动（schema 有枚举） |
| 28 | Password Complexity | `mgt-config.password-complexity` | `SetupPasswordComplexityViewer.js:1-150` | 当前 scope 是一个全局单例，native 用对象表单；无 `enabled` 与子项禁用联动、无默认值显示 |
| 29 | Edge Service Settings | `devices.entry.deviceconfig.setting.iot` | `SetupManagementEdgeServiceSettingsViewer.js:5-190` | 真实还引用 `edge.enable-device-inventory`（schema 缺）；status 节点为运行期；native 只显示 edge 字段 |
| 30 | Edge Service Settings (User Context) | `devices.entry.deviceconfig.setting.cloud-userid` | `SetupManagementEdgeServiceSettingsViewer.js:11-183` | 真实页面用 `disabled`（语义反直觉）；native 不做反向显示，且 status 运行期不可得 |
| 31 | AutoFocus | `devices.entry.deviceconfig.setting.autofocus` | `SetupAutoFocusViewer.js:13-40` | `enabled` 默认 no，URL 默认 `https://autofocus.paloaltonetworks.com:10443`，timeout 默认 15；native 缺 license/连通性状态与禁用联动 |
| 32 | Logging Service | `devices.entry.deviceconfig.setting.logging` | `SetupLoggingServiceViewer.js:31-240` | 真实还引用 `logging-service-forwarding.ls-connection-count`（schema 缺）；enable/duplicate/EAL 联动和 cloud logging 状态缺失 |
| 33 | HSM | `devices.entry.deviceconfig.system.hsm-settings` | `SetupHSMViewer.js:477-900,1249-2431` | schema 只有 `provider`；真实页面含 HSM 状态、证书上传、HA、槽位、认证、固件等大量运行期/操作内容 |
| 34 | ACE | `devices.entry.deviceconfig.setting.cloudapp` | `SetupCloudAppViewer.js:1-140` | 真实 UI 只暴露 `disable`；schema 还含 cloudapp-srvr-addr；缺 license 警告与确认流程 |

### 3.2 Setup 关键字段/选项与联动（按真实页面）

#### 3.2.1 Management → General（注入 schema）
证据：`SetupManagementGeneralViewer.js:8-87` 的 `SetupManagementGeneralSchema`。

- 注入路径 `$.injected.system-general`，字段来自 **两个** 容器：
  - `deviceconfig.system`：`hostname`、`domain`、`login-banner`、`ack-login-banner`、`ssl-tls-service-profile`、`timezone`、`locale`、`type`（choice static/dhcp-client）、`geo-location`、`serial`（CMS 只读）、`urldb`（CMS 只读）。
  - `deviceconfig.setting`：`auto-mac-detect`、`gtp`、`sctp`、`advance-routing`、`duplicate-ip`、`tunnel-acceleration`。
  - `deviceconfig.setting.management`：`auto-acquire-commit-lock`、`enable-certificate-expiration-check`（CMS 隐藏）、`multi-vsys`（部分型号/权限隐藏）。
- 选项与动态：
  - `$.type` 的 choice：`static` / `dhcp-client`；在 `dhcp-client` 下才显示 `accept-dhcp-hostname`、`accept-dhcp-domain`（也受 CMS/模板限制）。选择 DHCP 后 hostname/domain 不显示（`avail` 读取 accept 标志），`ack-login-banner` 仅在 login-banner 非空时显示并自动设为 no（清除 banner 时）。
  - `speed-duplex` 枚举：`auto-negotiate`、`10Mbps-half/full-duplex`、`100Mbps-half/full-duplex`、`1Gbps-half/full-duplex`；默认 `auto-negotiate`。
  - `duplicate-ip` 仅在 `advance-routing` 为 true 时显示（`!!advance-routing`）。
  - `multi-vsys` 受型号/权限、clustering、CMS 限制；`gtp`/`sctp` 受 template/GTP-SCTP license 条件限制；`clock` 字段是 WebUI 拼装的非 XML 显示字段（date/time/displayValue）。
- 当前 native/classic：#1 scope（system）只显示 system 字段，#2 才显示 setting；真实一个 General 表单被拆成两个 scope，且 #2 里还会出现大量与本页无关的 `setting.*` 字段；`auto-acquire-commit-lock` 等 management 字段在 #3 里也不在本页。改造建议：以 `SetupManagementGeneralSchema` 为模板实现 Setup 专用组件（只读注入视图），保存时按路径聚合到 system/setting/management 三个 XPath，或者至少提供“General”专用页面。

#### 3.2.2 Management → Authentication / Rulebase
- Authentication 注入 `$.injected.system-auth`（`SetupManagementAuthViewer.js:9-27`）：
  - `system.authentication-profile`、`system.non-ui-authentication-profile`、`system.certificate-profile`、`system.accounting-server-profile` 等呈交叉引用；`non-ui` 仅在选择只支持 UI 的 profile 时启用/赋值（`DeviceDirect.checkAuthTypeUiOnly`）。
  - `setting.management.admin-lockout`（`lockout-time`，单位为分钟，会与 Password Complexity/Config 设置产生语义重叠）；`admin-session.max-session-count`、`max-session-time`（0 或 60–1440 分钟，FIPS 模式文本不同）；`idle-timeout`（默认显示 60）。
  - API：`setting.management.api.key.lifetime`（默认显示 0，过滤 help-string=never），以及 API key 过期/证书运行时字段。
- Rulebase 注入 `$.injected.system-rulebase`（`SetupManagementRulebaseViewer.js:9-23`）：`rule-require-tag`、`rule-require-description`、`rule-fail-commit`、`rule-require-audit-comment`、`rule-audit-comment-regex`（仅 require-audit-comment 时相关）、`rule-hit-count`、`wildcard-topdown-match-mode`、`appusage-policy`；`rule-hit-count` 受 license/平台条件。
- 当前 #3 scope 把上述字段与数十个 management 字段一起作为一张大表单；用户难以发现，也看不到条件。建议拆出 Authentication、Rulebase、Logging 等只读/专用子页。

#### 3.2.3 Management → Logging / Reports / Audit
- 证据：`SetupManagementLoggingViewer.js:844-917` 的 `system-logging` 注入 schema、`SetupManagementLoggingViewer.js:1038-1330`、`SetupManagementLogging4CMSViewer.js`/`...4CondorViewer.js`。
- 主要配置进入 `setting.management`：日志存储/过期配额 `quota-settings.disk-quota.*`、`quota-settings.log-expiration-period.*`；行数限制 `max-rows-in-csv-export`、`max-rows-in-pdf-report`；`traffic-stop-on-logdb-full`、`enable-high-speed-log-forwarding`、`support-utf8-for-log-output`、`hostname-type-in-syslog`、`max-audit-versions`、`only-active-primary-logs-to-local-disk`、`get-only-new-logs-on-convert-to-primary`、`buffered`、`threat-vault-access`、`run-predefined-reports-on-panorama-data`、`enable-log-high-dp-load`、`browse-activity-report-setting`、`disable-predefined-reports`、`report-run-time`、`report-expiration-period`、`log-revert-operations`、`audit-tracking.*` 等；`common-criteria` 在 self-test 页，`quota-settings` 还包含 SCTP 列（受模式/平台条件）。
- WebUI 选项：日志配额/保留周期按日志类型有独立数值；CMS 专用选项（high-speed、on-prem/forward、only-active-primary 等）按部署模式显示。
- 当前缺口：`setting.management` 的 schema 缺 `enable-high-speed-log-forwarding`、`max-backup-versions`、`only-active-primary-forwards-logs`、`only-active-primary-logs-to-local-disk`、`get-only-new-logs-on-convert-to-primary`、`log-forwarding-from-device.buffered`、`run-predefined-reports-on-panorama-data`、`ancestor-objects-take-precedence`、`enable-reporting-on-groups`、`share-unused-objects-with-devices` 等（路径存在性检查见 §3.4）。native 只能展示 schema 中存在的子集；classic 同样缺。

#### 3.2.4 Management → Panorama
- 注入 `$.injected.system-panorama`（`SetupManagementPanoramaViewer.js:220-330`）：`management-type`（local-panorama / cloud-service）、`panorama-servers.panorama-server` / `-2`、`device-registration-auth-key`、`device-monitoring`、`share-unused-objects-with-devices`、`ancestor-objects-take-precedence`、`enable-reporting-on-groups`、`find-shadowed-objects`。
- 动态：`management-type.choice` 的 `default` 为 `cloud-service`，但 `dataMap` 根据 extraInfo 的 `cloud-service` 决定显示；`local-panorama` 下才显示服务器 1/2；`panorama-servers` 在 template 场景显示、CMS/Auth key 场景受条件限制；`device-monitoring.enabled` 与下面的 commit recovery 字段同页；`share-unused-objects-with-devices` 在 CMS 下受 passive 状态限制。
- 注意：`system.panorama` 的 schema 节点是 choice（`local-panorama` 含 `panorama-server/panorama-server-2`），而 WebUI 真实注入 schema 的 management-type 是另一层非 XML 节点。native 的 #4 scope 只显示 schema 的 `system.panorama.choice`（local-panorama/cloud-service），会丢失 management-type 的注入含义与 `device-monitoring`、`share-unused...` 等跨 `setting.management` 字段；这些字段被塞进 #3 大表单。

#### 3.2.5 Services（单 vsys 全局 Services）与 Services（Virtual Systems）
- 单 vsys 证据 `SetupServicesViewer.js` 注入 `$.injected.system-services`：
  - DNS：`dns-setting.choice`（DNS 配置模式）、`dns-setting.servers.primary/secondary`、`dns-setting.dns-proxy-object`（引用 Network > DNS Proxy，menuAction 强制 `location=shared`）；
  - `update-server`、`server-verification`（Verify Update Server Identity，默认 true；CMS 下 label 变为空）、`lcaas-use-proxy`（云服务代理开关，仅 CMS/特定平台）、`proxy-server.secure-proxy-server/port/user/password`（密码字段显示固定 `********`，且始终写回）。
  - NTP：`ntp-servers.primary-ntp-server/secondary-ntp-server`，字段 `ntp-server-address`（允许空，authentication-type 非 none 时必填）、`authentication-type` 分支（none/autokey/symmetric-key，symmetric-key 下有算法）；
  - `fqdn-refresh-time`、`fqdn-stale-entry-timeout`（CMS/template 条件）。
- 多 vsys/Panorama 分支的 Services 页签是 vsys `route.service`（#5）；当前把 vsys.route.service 单列为 scope，但对单 vsys 真正的 Services 字段（#1 system）没有专用 UI。
- native/classic：`system` scope 表单会把 DNS/NTP/Proxy/Update 字段全部平铺，并混入大量其他 system 字段；建议新增基于 `SetupServicesSchema` 的专用 Services 视图，按 DNS/Update Server/Proxy/NTP 分区。

#### 3.2.6 Interfaces（Setup 内）
- 证据：`SetupDeviceInterfacesViewer.js`、`EditManagementInterface.js`、`EditAux1Interface.js`、`EditAux2Interface.js`、`SetupMgmtIntfConfig.php`、`SetupAuxInterfaceConfig.php`、`EditHa1/2/3/4*.js`。
- 真实 XPath：管理接口 `deviceconfig.system.type/ip-address/netmask/default-gateway/ipv6-*`、`speed-duplex`、`mtu`、`ipv6-*`、`public-ip-address`、`fec`/`fec-b`，aux 在 `deviceconfig.system.aux-1/aux-2`，管理冗余在 `system.mgmt-redundancy` 等；WebUI 还显示 `send-hostname`/`send-client-id` 等 DHCP 子字段。
- 当前：`system` scope (#1) 内可编辑部分管理接口字段，但 aux-1/aux-2、fec/fec-b、mgmt-redundancy、public-ip-address、DHCP 发送选项多数不在 schema 中（§3.4）；Setup 无 Interfaces 组；native/classic 都没有接口专用视图。优先级高（用户通常从 Setup > Interfaces 改管接口，原生只能从混杂的 system 表单找字段）。

#### 3.2.7 Telemetry / Content-ID / WildFire / Session / SSL / Service Route / SNMP / SSH / Secure Communication / Message and Banner / Password Complexity / Edge / AutoFocus / Logging Service / HSM / ACE
各页关键逻辑如下（均已在上表定位）：

- **Telemetry**：`product-usage`、`device-health-performance`、`threat-prevention` 默认 yes，`region`；`DeviceTelemetryStatusCompositeViewer` 显示发送状态（运行期），native 无。
- **Content-ID**：`ctd` 的 `x-forwarded-for` 枚举 0/1/2（默认 0）、`strip-x-fwd-for`；URL 等待/超时、`cap-portal-*`、`http-proxy-use-transaction`、`tcp/udp-bypass-exceed-queue`、`extended-capture-segment`、`track-filename`、`hash-signature-allow`、`hold-client-request`、`header-insert-cleartext-proxy`、`block-on-cleartext-proxy-failure`、`cloud-dns-*`、`shared-memory-quota-*`、`siptcp-cleartext-proxy`、`http2-cleartext-proxy`。真实 Content-ID 还有 `vsys.entry.url-admin-override`（`mode`/`redirect-host`/`password`/`ssl-tls-service-profile`）和 `vsys.entry.setting.ssl-decrypt.allow-forward-decrypted-content`、`setting.application.bypass-exceed-queue` 等；Page 的 scope 均未包含。
- **WildFire**：`file-idle-timeout`、`file-size-limit`、`file-upload-rate`、`public-cloud-server`、`private-cloud-server`、`real-time-cloud-server`、`real-time-hold`、`real-time-hold-timeout`、`real-time-hold-timeout-action`（allow/reset-both，默认 allow）、`private-cloud-use-proxy`、`disable-signature-verify`、`report-benign-file`、`report-grayware-file`、`session-info-select`、`cloud-inline-wildfire`、`cloud-inline-wf-session-info-select`；WebUI 还引用 `cloud-inline-wildfire.report-benign-file/report-grayware-file`、`wildfire.cloud-server`（schema 缺/路径差异）。
- **Session**：超时项（TCP/UDP/ICMP/default/scan/Captive Portal/SCTP）、`timeout-tcpinit/tcphandshake/tcp-half-closed/tcp-time-wait/tcp-unverified-rst`、`icmp-unreachable-rate`、`scan-threshold`/`scan-scaling-factor`、`accelerated-aging-*`、`packet-buffer-protection-*`（含 latency 变体，只在特定平台/版本出现）、`multicast-route-setup-buffering`、`max-pending-mcast-pkts-per-session`、`timeout-5gc-delete`、`dhcp-bcast-session-on`、`ipv6-firewalling`、`erspan`、`resource-limit-behavior`（bypass/drop，默认 drop）、`express-mode`。WebUI 的 `setting.net-inspection`（L3/L4 header inspection）未被任何 scope 覆盖；`setting.config.rematch` 被错误放进 Content-ID scope。
- **SSL Decryption**：`url-wait`、`url-proxy`、`notify-user`、`answer-timeout`、`crl`/`ocsp`、`crl/ocsp-receive-timeout`、`cert-status-timeout`、`session-cache-timeout`、`tcp-use-ts`、`zero-window-track`、`fwd-proxy-server-cert-key-size-rsa`（0/1024/2048/3072/4096，默认 0）、ECDSA（0/256/384，默认 0）、`default-elliptic-curve`（192/224/256/384/521，默认 256）、`fptcp-rwin-max`、`scan-handshake`；WebUI 的 `allow-forward-decrypted-content` 在 vsys 级，不在 #21。
- **Service Route**：`system.route.service.entry.source/source-v6`（源接口）和 `system.route.destination.entry.source`；WebUI 有默认路由、源接口下拉与 HA 条件；native 仅嵌套数组表单。
- **SNMP Setup**：`snmp-system.location/contact/send-event-specific-traps`（默认 yes）、`access-setting.version`（v2c/v3）、v2c `snmp-community-string`（默认 public）、v3 `views`（view name/oid/option include|exclude/mask）和 `users`（view、authpwd、privpwd、authproto SHA/SHA-224/SHA-256/SHA-384/SHA-512 默认 SHA、privproto AES/AES-192/AES-256 默认 AES）；union 无互斥，native 会同时显示 v2c/v3。
- **SSH Profile**：真实 Setup 管理页只显示 `system.ssh.mgmt` 的 `server-profile`（引用 SSH Server Profile），`client-profile` 被隐藏；`system.ssh.profiles` 下的 mgmt/ha profile 在 Certificate Management > SSH Service Profile 维护（见 §14.7）。schema 缺 `mgmt.client-profile`。
- **Secure Communication**：server profile：`ssl-tls-service-profile`、`certificate-profile`、`enable-secure-user-id-communication`；真实还含 authorization-list、disable-pre-defined-cert、check-client-identity、check-authorization-list、disconnect-wait-time，及是否显示服务的条件；client：`certificate-type`（none/local/scep）、`check-server-identity`、`enable-secure-wildfire-communication`、`enable-secure-pandb-communication`、`enable-secure-panorama-communication`、`enable-secure-lc-communication`、`enable-secure-user-id-communication`。native #25/#26 只显示 schema 子集，且 union 无互斥。
- **Message and Banner**：`motd-enable`、`message`、`motd-do-not-display-again`、`motd-title`、`motd-color`（color1-17）、`severity`；banner header/footer 及颜色（color1-18 文本色）、`banner-header-footer-match`。真实 WebUI 用 color 下拉与图标，native 只有字符串/枚举。
- **Password Complexity**：`enabled`（默认 no）、`block-username-inclusion`（默认 no）、`password-change-on-first-login`（no）、`minimum-length`（6，0-16）、`minimum-uppercase/lowercase/numeric/special`（0-15）、`block-repeated-characters`（0-15）、`password-history-count`（0-150）、`new-password-differs-by-characters`（0-15）、`password-change-period-block`（0-365）、`password-change.expiration-period`（0-365 默认0）、`expiration-warning-period`（0-30）、`post-expiration-admin-login-count`（0-3）、`post-expiration-grace-period`（0-30）；真实页面把格式/功能分组，并有 help 文本“可被 password profiles 覆盖”。native 使用对象表单，缺分组/禁用联动。
- **Edge**：`setting.iot.edge` 的 `enable-3rd-party`、`disable-device-cert`、`address`；WebUI 还显示 `enable-device-inventory`、云连接状态、User Context 的 `cloud-userid.disabled`（默认 yes）与 `address`、`verdict-conn-status`/`cloudStatus`（运行期）。native 只读/写静态字段，不能辨别 `disabled=yes` 的业务含义。
- **AutoFocus**：`enabled`（no）、`autofocus-url`（默认 `https://autofocus.paloaltonetworks.com:10443`）、`query-timeout`（默认 15）；native 无 license/连接状态与启用条件。
- **Logging Service**：`enhanced-application-logging.{enable,disable-application,disable-global}`、`logging-service-forwarding.{enable,enable-duplicate-logging,logging-service-regions}`、`max-log-rate`（50000）、`max-packet-rate`（2560）、`log-suppression`（yes/no，默认 yes）；WebUI 另有 `ls-connection-count`（schema 缺）、status 与 license 相关显示。
- **HSM**：schema 只有 `provider`；真实 HSM 页包含 HSM Server/Info/HA/Slots 树、服务器证书/客户端证书/私钥导入、分区密码、admin 密码、enroll、version/reboot 等，大量是运行期/操作，不能靠 schema 表单覆盖。
- **ACE**：`disable`（Disable App-ID Cloud Engine），真实页面只在启用时弹出 license 警告；schema 另有 `cloudapp-srvr-addr`，native 会多显示。

### 3.3 Setup 缺失的 WebUI 注入路径（schema 对照）
对 `js/pan/device/setup/*.js` 中 `Pan.schemaMkLink(..., '$.config.<path>')` 做路径扫描（见 §24），Device Setup 相关的明显缺失/路径差异包括：
- system：`aux-1`、`aux-2`、`fec`、`fec-b`、`mgmt-redundancy`、`public-ip-address`、`ntp-server-1`、`panorama-server`、`panorama-server-2`、`type.dhcp-client.send-hostname`、`send-client-id`、`speed-duplex-b`、service 的 `disable-syslog-forwarding` 等（部分属于 non-Setup 或旧版本）。
- setting：`url.dynamic-url-timeout`、`pan-url-db.private-cloud-secure-conn-client`、`wildfire.cloud-server`、`wildfire.cloud-inline-wildfire.report-benign-file`/`report-grayware-file`、`iot.edge.enable-device-inventory`、`logging.logging-service-forwarding.ls-connection-count`。
- setting.management：`ancestor-objects-take-precedence`、`enable-reporting-on-groups`、`share-unused-objects-with-devices`、`enable-high-speed-log-forwarding`、`only-active-primary-logs-to-local-disk`、`only-active-primary-forwards-logs`、`get-only-new-logs-on-convert-to-primary`、`log-forwarding-from-device.buffered`、`run-predefined-reports-on-panorama-data`、`max-backup-versions`。
- 另有 `setup/SetupAdvMalwareViewer.js`、`SetupQuickStartViewer.js`、若干旧 `*_CMS` 分支路径也不在 schema。

> 结论：当前 schema 快照并非“11.1.4 设备完整 schema”；至少 Setup 的若干页签在真实 WebUI 上可显示、可编辑，但 native 根本无法显示或会静默丢弃（保存时由于是合并式编辑，通常不会删除未知字段，但用户看不到/改不到）。

### 3.4 Setup 改造建议（优先级从高到低）
1. **P0**：为 Setup 实现专用页面/页签模型：至少覆盖 Management（General/Auth/Rulebase/Logging/SSH/Accounting/Panorama/Secure Communication/Message and Banner/Password Complexity/Edge/AutoFocus/Logging Service）、Services、Interfaces、Session、Content-ID、WildFire、SNMP Setup、Service Route、Telemetry、HSM、ACE；Operations 作为只读运行区。不要用 34 个 XML scope 直接充当 UI 页签。
2. **P0**：补齐 schema 或在 adapter 中手工映射 §3.3 的缺失字段；建议增加 schema 版本检查/生成校验，列出 WebUI 引用但 schema 缺失的路径。
3. **P0**：为跨 XPath 页面实现事务式保存（General、Auth、Panorama、Session/Content-ID、Services），并做必填/范围/依赖校验。
4. **P1**：修复 native 分组（不用 XML 容器分组；补 Interfaces/Operations 入口）；classic 对 Setup 应复用同一语义模型，而不是 34 个平铺 scope。
5. **P1**：只有只读/操作的部分（HSM 状态、Telemetry 状态、Logging Service 状态、Operations）与静态配置分离，避免在配置表单里给用户“能改”的错觉。

---

## 4. `device/high-availability` — High Availability

**真实 WebUI 证据**：`js/pan/device/ha/DeviceHAViewer.js:53-150`（页签 General、HA Communications、Link and Path Monitoring、Cluster Config、Operational Commands；Active/Active 按 HA 模式显示）；`HAGeneralTabViewer.js`、`HACommunicationViewer.js`、`HALinkNPathMonitoring.js`、`HAActiveActiveConfigViewer.js`、`HAClusteringSettings.js`、`ClusterMemberGridViewer.js`、`HAOperationalCmdViewer.js`。PHP：`php/device/ha/HASetup.php`、`ClusterSetup.php`、`HAUtils.php`、`EditHa1..Ha4Viewer.js`。
**真实 XPath**：`devices.entry.deviceconfig.high-availability`（`enabled`、`interface.ha1/ha1-backup/ha2/ha2-backup/ha3/ha3-backup/ha4/ha4-backup`、`group`、`cluster`、`monitoring`）以及 `...high-availability.cluster`（`enabled`、`cluster-id`、`cluster-synchronization-timeout`、`cluster-keepalive-threshold`、`cluster-members`、`monitor-fail-hold-down-time`）。
**字段/选项**：
- `enabled`（no）；`interface.ha1`: `port`（multi，默认 management）、`ip-address`（ipspec）、`netmask`、`gateway`（ipspec）、`monitor-hold-time`（1000-60000，默认 3000）；ha1-backup/ha2/ha2-backup/ha3/ha4/ha4-backup 对应 port/ip/netmask/gateway；ha3 只有 port（集群/专用链路）。
- `group.group-id`（1-63）、`description`；`group.election-option`：`device-priority`（0-255 默认100）、`preemptive`（no）、`heartbeat-backup`（no）、`timers.choice`（recommended/aggressive/advanced）；`group.peer-ip`/`peer-ip-backup`（ipspec）、`state-synchronization.enabled`（yes）、`transport`（ethernet/ip/udp 默认 ethernet）、`ha2-keep-alive`（enabled no、action log-only/split-datapath 默认 log-only、threshold 5000-60000 默认10000）、`configuration-synchronization.enabled`（yes）、`mode.choice` active-passive（`passive-link-state` shutdown/auto 默认 shutdown、`monitor-fail-hold-down-time` 1-60 默认1）/active-active（`device-id` 0/1、`tentative-hold-time` 默认60、virtual-address 数组、session-owner-selection、network-configuration）；`monitoring.path-monitoring`/`link-monitoring`（enabled yes、failure-condition any/all 默认 any、path-group/link-group）。
- `cluster.enabled`（no）、`cluster-id`（1-99）、`cluster-synchronization-timeout`（0-30 默认0）、`cluster-keepalive-threshold`（5000-60000 默认10000）、`description`、`cluster-members`（entry name、`ha4-ip-address`、`ha4-backup-ip-address`、`session-synchronization` enabled/disabled 默认 enabled、`comments`）、`monitor-fail-hold-down-time`（1-60 默认1）。
- WebUI 动态：`haHasActiveActiveMode`/`supportClustering` 决定页签可见；`enabled` 与 group 字段可见性受 HA 模式影响；HA link 界面按 enabled 动态 refresh；CMS/template 下部分字段禁用；`mode` 是 choice，其余内部含 choice/union；`interface` 端口可多选。
**当前 native**：两个 scope：`high-availability`（对象表单）与 `high-availability.cluster`（对象表单）。由于 `high-availability` 根 schema 本身含 `cluster`，cluster scope 与父 scope 重复；在父 scope 保存可能覆盖 cluster 面单/子 scope 的修改（保存是读父节点合并，之后写父节点，包含旧 cluster 内容）。无页签含义、无 Active/Active 动态、无 `mode-choice` 之外的 `enabled` 联动、无 Operational Commands（正确不纳入配置）。
**当前 classic**：无专用页；`device/high-availability` 不在 `CLASSIC_WEBUI_PAGES`，走 `ClassicGenericWebUiPage`（两个 scope 的通用表单）。同样没有页签/模式联动。
**建议**：P0 拆分 scope 或从页面中去重：把 `high-availability.cluster` 作为独立页签并禁止父 scope 编辑、或父 scope 表单不编辑 cluster；实现 `enabled`→interface/group 的显示与模式选择；补 operational commands 只读入口；将 `interface.ha*` 的 port multiple 与 IP 校验做成表单级校验。P1 补页签化。

---

## 5. `device/password-profiles` — Password Profiles

**证据**：`js/pan/device/PasswordProfileViewer.js:12-120`；PHP `php/device/PasswordProfile.php`。
**XPath/schema**：`mgt-config.password-profile`（array entry，`@name` max31，regex `^[A-Za-z][[A-Za-z0-9._-]*$`）。
**字段/选项**：`password-change.expiration-period`（rangedint 0-365，默认0）、`expiration-warning-period`（0-30，默认0）、`post-expiration-admin-login-count`（0-3，默认0）、`post-expiration-grace-period`（0-30，默认0）。WebUI 列表的 Options 列只在值 > 0 时显示，并显示“Required Password Change Period/Expiration Warning Period/Allowed expired admin login/Post-expiration grace period”。没有 enable/disable 字段。
**native**：`WebUiScopeEditor` 数组列表 + `ConfigSchemaPage` 表单；会显示 4 个数值与 name；缺默认值“0”展示（有 placeholder 提示）、缺范围错误提示（仅 number input）、缺 Options 汇总列（列表只显示配置摘要，逻辑不同）。classic：专用 `ClassicPasswordProfilePage.tsx`，有完整 4 字段、范围校验（0-365/0-30/0-3/0-30）、列表 Options 摘要；较接近。缺口：名称 regex（native 通用名称校验用 schema regex? WebUiScopeEditor 的 validateEntryName 会使用 schema regex；classic 页面自定义 validName 可能更宽松，需核对）、无引用保护（删除后管理员/策略引用未处理）。
**建议**：P2；补齐默认值显示、引用影响提示。classic 已基本达标。

---

## 6. `device/administrators` — Administrators

**证据**：`js/pan/device/AdministratorsViewer.js:9-1130`（特别是 230-338 认证字段、338-500 AdminType/角色、620-907 权限选择、908-1130 字段/表格）；`php/device/Administrator.php`、`AdminRoleHandler.php`、`admin.importPKA.php`。
**XPath/schema**：`mgt-config.users`（array，entry `@name` max31 regex `^[a-zA-Z0-9_.-]+$`）。字段：`phash`、`description`、`authentication-profile`、`password-profile`、`client-certificate-only`、`public-key`、`preferences`（`disable-dns`、`enable-scp-server`、`saved-log-query` 多组数组）、`permissions`。
**权限选项（真实 WebUI）**：`permissions.role-based` 根据部署提供：
- 设备管理员 type：`superuser`、`superreader`、`deviceadmin`、`devicereader`；多 vsys 时还有 `vsysadmin`、`vsysreader`（各自成员列表）。
- Panorama/CMS：`superuser`、`superreader`、`panorama-admin`；自定义角色 `custom.profile`、`custom.vsys`、`custom.device-groups`/`dg-template-profiles`。真实 WebUI 的 `AdminType` 是 Dynamic/Custom Panorama Admin/Device Group and Template Admin（CMS）或 Dynamic/自定义（device）。
- schema 的 `role-based` 只有 `devicereader`、`deviceadmin`、`superreader`、`superuser`、`custom.profile`（无 vsysadmin/vsysreader/panorama-admin，也无 custom 的 vsys/device-group 字段）。native 会丢掉多 vsys/CMS 角色。
**字段逻辑**：
- 新建管理员默认 Admin Role = `superuser`（`getDefaultValue()`），但 `permissions.role-based` schema 是 union；native 不提供默认角色/单选。
- 认证方式：`authentication-profile` 与 `client-certificate-only` 互斥地影响密码字段；当有 auth profile 或 client-certificate-only 时密码输入隐藏/可空；新建时密码必填；密码有确认字段、最长 63（LOCAL_ADMIN_PASSWORD_LEN）。`password-profile` 下拉引用 Password Profiles。
- `public-key` 可导入（Import SSH Key，admin.importPKA.php），也可直接粘贴；对应 PKA 复选框仅在可编辑时显示。
- 列表列含 Name、Template/Location、Role、Auth Profile、Description、Password Profile、Client Cert Auth、Public Key Auth、Administer/(View) 权限汇总、Locked User（运行期锁账户）；还有 Change Password 独立对话框，旧/新/确认密码校验（新≠旧、两次一致）并调用 `DeviceDirect.changeMyPassword`，不是改 mgt-config XML。
- 当前用户自己的 name 点击进入 Change Password，而非普通编辑。
**native**：通用数组页；schema 中 `preferences`、`permissions` 全量展开为扁平树；union 全部显示；无 AdminType/角色选择/权限汇总；无密码模式/确认密码/新建必填；`phash` 被按敏感字段处理但用户看不到“密码/哈希”模式；无 PKA 导入；无 runtime locked user；无 Change Password 入口。**classic**：无专用页，`ClassicGenericWebUiPage`，同样缺。
**建议**：P0/P1：做专用 Administrators 页。必须至少实现角色单选+权限树/汇总、认证方式联动、新建密码/确认、password profile 引用、public key 导入、只读锁定状态；多 vsys/CMS 权限分支若目标设备支持则必须补 schema 与 UI。优先级高，因默认角色/权限控制极易误配置。

---

## 7. `device/admin-roles` — Admin Roles

**证据**：`js/pan/device/AdminRoleViewer.js:430-790`；`php/device/AdminRoleHandler.php`、`AdminRoleSchema.php`、`adminrole.schema.js.php`、`php/misc/admin-role-schema.xml`。
**XPath/schema**：`shared.admin-role`（array，entry `@name` max31，`description`，`role`）。
**真实字段/选项**：
- Role 类型：`device`（默认），WebUI 还支持 `vsys`、`panorama`、`device-group`（Panorama/CMS 下；`AdminRoleViewer.js:620-790` 含 `role.panorama.*` 与 `role.device-group.*`、Context Switch）。schema 的 `role` union 仅包含 `device`；native/classic 会丢失 Panorama/CMS 角色。
- `device` 下有 4 个权限域页签：Web UI、XML API、Command Line、REST API。
  - Web UI：`dashboard`、`acc`、`monitor`（logs 的 traffic/threat/url/wildfire/data-filtering/hipmatch/globalprotect/iptag/userid/decryption/gtp/tunnel/sctp/configuration/system/alarm/authentication、external-logs、automated-correlation-engine.correlation-objects/correlated-events、packet-capture、app-scope、session-browser、block-ip-list、botnet、iot-devices.summary/asset-inventory、pdf-reports.*、custom-reports.*、view-custom-reports、application-reports、threat-reports、url-filtering-reports、traffic-reports、gtp-reports、sctp-reports）、policies（security/nat/qos/pbf/ssl-decryption/network-packet-broker/tunnel-inspect/application-override/authentication/dos/sdwan、rule-hit-count-reset）、objects（addresses/address-groups/...、security-profiles、logs forwarding、authentication、decryption、schedules 等）、network（interfaces/zones/vlans/virtual-wires/virtual-routers/routing、ipsec/gre/dhcp/dns-proxy/secure-web-gateway/global-protect/qos/lldp/network-profiles/sdwan-interface-profile）、device（setup 各子项、HA、config-audit、administrators、admin-roles、access-domain、authentication-profile/sequence、user-identification、iot-security、data-redistribution、device-quarantine、vm-info-source、troubleshooting、virtual-systems、shared-gateways、certificate-management 各子项、block-pages、log-settings 各子项、server-profile 各子项、local-user-database 子项、scheduled-log-export、software、global-protect-client、dynamic-updates、plugins、licenses、support、master-key、policy-recommendations）、operations、privacy、save、commit、tasks、global.system-alarms。每个叶子通常是 `enable|read-only|disable`（部分为 `enable|disable`）。
  - XML API：`report`、`log`、`config`、`op`、`commit`、`user-id`、`iot`、`export`、`import`（`enable|disable`）。
  - CLI：`superuser|superreader|deviceadmin|devicereader`。
  - REST API：`objects.*`、`policies.*`、`network.*`、`device.*`、`system.configuration`（多为 `enable|read-only|disable`）。
- 动态：`AdminRoleViewer.js:318-352` 会依据 GTP/SCTP license、rule-hit-count、advanced routing、block-ip-list、CMS/device 等隐藏节点；`AdminRoleEditor` 是树形编辑器；每个权限域页签；CLI 是下拉；`saveMap` 把 UI 树写成 `"default"`/XML。
**native**：`WebUiScopeEditor` 数组列表 + `ConfigSchemaPage`；schema 的 role 仅有 `device`，展开为巨大的扁平树（webui 下几十个组），无页签、无角色类型选择、无 XML API/CLI/REST 分域、无权限继承/隐藏条件、无默认值；`union` 无互斥。**classic**：无专用页，通用页。
**建议**：P0：Admin Roles 做专用树形/页签编辑器（先支持 device/Web UI+XML API+CLI+REST API；如设备支持多 vsys/Panorama，再补 schema 分支）；补齐 schema 的 vsys/Panorama/device-group 部分；权限项动态依赖 license/型号采用隐藏而非硬编码全量。此页直接决定管理员权限边界，风险最高。

---

## 8. `device/authentication-profile` — Authentication Profile

**证据**：`js/pan/device/AuthenticationProfileBaseViewer.js`（字段与联动贯穿 86-1200 行）；`AuthenticationProfileViewer.js`；`php/device/AuthenticationProfile.php`、`export.AuthenticationProfileSamlSpMetadata.php`、`auth.importKeytab.php`。视图页签：Authentication、Factors、Advanced（`mainTabs`）；列表列含 Type、Server Profile、Authentication Factors、Others（LDAP login attr/password expiry）。
**XPath/schema**：`shared.authentication-profile`（array，entry name max31 regex `^[a-zA-Z0-9_. -]+$`）。
**字段/选项**：
- `username-modifier`（multiple，默认 `%USERINPUT%`）、`user-domain`（regex 禁止 `\/:*?"<>|.` 开头等）、`single-sign-on.realm`（max127）、`service-principal`（max255 regex）、`kerberos-keytab`（encrypt），Keytab 通过 Import 文件写入。
- `lockout.failed-attempts`（0-10）、`lockout-time`（0-60 默认0，分钟）；**当 method 为 `saml-idp` 或 `cloud` 时 Account Lockout 隐藏**。
- `allow-list.member`（多值用户/用户组，完成器 `completeSourceUser`、用户组图标、预定义值；`saml-idp`/`cloud` 时 username-modifier/user-domain/SSO 隐藏）。
- `method` union（8 分支）：`none`、`cloud`、`local-database`、`radius`、`ldap`、`kerberos`、`tacplus`、`saml-idp`。WebUI 的 Type 下拉/单选分支应只保留一个；native 会显示所有分支（union 问题）。
  - cloud：`clock-skew`（1-900 默认60）；`region.region_id`（完成器 `getCasRegionId`）、`tenant.tenant_id`（依赖 region，完成器 `getCasTenantId`）、`profile.profile_id`（依赖 tenant/region，完成器 `getCasProfileId`）、`profile.mfa.force-mfa`（Only when profile mfa-enforceable；profile store 加载后显示/隐藏）；选择 cloud 时若设备证书无效会弹出“设备证书未配置”；输入帮助文本根据是否有 region/tenant/profile 显示不同提示。
  - ldap：`server-profile`（引用 LDAP Profile；menuAction 添加）、`login-attribute`（max63）、`passwd-exp-days`（0-255 默认7）；`Password Expiry Warning` 仅在 LDAP 显示。
  - radius/tacplus：`server-profile`、`checkgroup`（no）；RADIUS/TACACS 引用对应 Server Profiles。
  - kerberos：`server-profile`、`realm`（Kerberos Realm，仅在 kerberos 显示？另有 `single-sign-on.realm` 用于非 SAML/Cloud SSO；两者容易混淆）。
  - saml-idp：`server-profile`（可 Import SAML IdP 配置）、`enable-single-logout`（no）、`request-signing-certificate`（可 Import/Generate Certificate）、`certificate-profile`、`attribute-name-username`（默认 username，必填）、`attribute-name-usergroup`、`attribute-name-admin-role`、`attribute-name-access-domain`；选择 IdP profile 会通过 `ServerProfileSamlIdp.get` 自动带入 `attribute-name-*-import` 值（仅当当前值为空）。列表里 Type=saml-idp 时有 Metadata 链接，打开 SAML Metadata Export。
- `multi-factor-auth.mfa-enable`（bool）与 `factors.member`（有序引用 MFA server profiles；`Factors` 页签在 firewall/template config 可见，且 method=cloud 时隐藏；Factors 可添加 MFA Server Profile）。`mfa-enable` help 指出因素仅用于 Authentication Policy。
- 默认值：服务端见 schema；method 无显式 default；lockout 无显式 default；`username-modifier` 默认 `%USERINPUT%`；SAML attribute-name-username 默认 `username`。
**native**：数组列表 + 表单；由于 method 是 union，所有 8 种方法的字段全部显示；SSO/allow-list/lockout 条件不隐藏；cloud 的 region/tenant/profile 级联与 MFA/证书校验缺失；SAML 自动带入和 Metadata 导出缺失；multi-factor-auth 的 factors 有序列表/完成器缺失。**classic**：无专用页，通用页。
**建议**：P0：专用 Authentication Profile 页：Type 单选（必须互斥）、三页签（Authentication/Advanced/Factors）、按 method 隐藏/显示字段、cloud 三级联动与 MFA 可执行性、SAML 属性自动导入与 Metadata 链接、allow-list 完成器、keytab 导入。需先修复 union 语义或在该页手工建模。

---

## 9. `device/authentication-sequence` — Authentication Sequence

**证据**：`js/pan/device/AuthSeqBaseViewer.js:71-130`、`AuthSeqViewer.js`；`php/device/AuthSeq.php`、`AuthSeqBase.php`。
**XPath/schema**：`shared.authentication-sequence`（array）。
**字段/选项**：`@name`（max31 regex `^[a-zA-Z0-9_. -]+$`）、`authentication-profiles`（array of `member`，有序）、`use-domain-find-profile`（bool 默认 yes）、`exit-sequence-on-failure`（默认 no）、`use-userid-domain`（默认 no）。WebUI 的三个选项在列表列/编辑表单中；profile 列表可 Add/Delete/上下移（顺序即认证顺序），列表显示 profile 列表。
**native**：数组列表 + `ConfigSchemaPage`；`authentication-profiles` 是数组，native 可能用 array form 的 member add，但不提供“从 Device > Authentication Profile 选择/新建”的下拉完成器；无有序上移下移（嵌套数组通常只有添加/删除）；无“至少一个 profile”校验。**classic**：专用 `ClassicAuthenticationSequencePage.tsx`，有 profile 下拉 Add/移除/上下移、名称校验、至少一个配置的校验、三选项；缺口：没有从本页直接创建 Authentication Profile 的操作、profile 列表检索/过滤、真实 WebUI 的 profile 顺序拖拽（已用上下移近似）、多 vsys 位置？classic 固定读取 `shared/authentication-profile` 与 shared access（真实 WebUI 支持 location），需核实。
**建议**：P1：native 至少改为专用页；classic 加位置/引用检索、新建 profile。引用删除影响需提示。

---

## 10. `device/user-identification` — User Identification

**路由**：`webui:device/user-identification`。
**真实 WebUI 证据**：`js/pan/device/UserIdentificationViewer.js:91-175`（页签顺序：User Mapping、Connection Security、Cloud Identity Engine、Terminal Server Agents、Group Mapping Settings、Trusted Source Address、Authentication Portal Settings；CMS 下 User Mapping 条件/隐藏）；`UserIdCollectorViewer.js`、`UserIdConnSecurityViewer.js`、`CloudIdentityEngineViewer.js`、`TSAgentsViewer.js`、`GroupMappingsViewer.js`、`CaptivePortalsViewer.js`；PHP 对应 `UserIdCollector.php`、`UserIdConnSecurity.php`、`CloudIdentityEngine.php`、`TSAgent.php`、`GroupMapping.php`、`UserIdXAU.php`、`CaptivePortal.php`。
**7 个 scope**：
1. `user-id-collector`（User Mapping）— **对象表单，不是数组**。包含 `setting`（wmi-account、wmi-password、domain-name、server-profile、enable-security-log/interval、enable-session/interval、edirectory-query-interval、enable-probing/client-probing-interval、enable-mapping-timeout/ip-user-mapping-timeout、enable-user-match、syslog-service-profile）、`syslog-parse-profile`（array：regex-identifier 或 field-identifier 两个 choice 分支；regex 字段 + address-per-log 1-3）、`server-monitor`（array：choice active-directory/exchange/{type WMI|WinRM-HTTP|WinRM-HTTPS, host}、e-directory/server-profile、syslog/{address, connection-type udp|ssl, syslog-parse-profile, default-domain-name}）、`include-exclude-network`（array：disabled、discovery include|exclude 默认 include、network-address ipspec）、`include-exclude-network-sequence`（array member）、`ignore-user`（multiple）。WebUI 的 User Mapping 编辑表单还有 `WMI`、`serverMonitor`、`clientProbing`、`cache`、`syslogFilters`、`ignoreUsers` 等子页签/分区（`UserIdCollectorSetupViewer`）。
2. `user-id-ssl-auth`：`certificate-profile`（User-ID Certificate Profile；下拉/选择）。
3. `cloud-identity-engine`（array）：`region`、`cloud-identity-engine-instance`、`domain`、`update-interval`（5-1440 默认60）、`enabled`（yes）、`primary-user`、`user-email`、`alt-username-1..3`、`group-name`、`group-email`、`endpoint-serial-number`；WebUI 动态：Enabled 开关、region/instance/domain 完成器（DeviceDirect/Cloud Identity 状态）、用户/组属性映射网格、未激活提示；字段只在激活/选择实例时显示。
4. `ts-agent`（array）：`host`（multiple）、`port`（5009，1-65535）、`ip-list`（member multiple）、`disabled`；WebUI 有 Alternative Hosts、Host List、Enabled。
5. `group-mapping`（array）：`server-profile`、`disabled`、`use-ldap-for-serialno-check`、`use-modify-timestamp`（yes）、`limited-group-search`（yes）、`nested-group-level`（1-20 默认10）、`group-filter`、`user-filter`、`domain`、`update-interval`（60-86400）、`group-object`/`group-name`/`group-member`/`user-object`/`user-name`/`user-email`/`group-email`/`alternate-user-name-1..3`/`container-object`/`last-modify-attr`（member 数组）、`group-include-list`、`custom-group`（entry name、ldap-filter）。
   - **LDAP 类型默认值逻辑**（`GroupMappingsViewer.js:9-40`）：选择 LDAP profile 后根据其 `ldap-type` 默认：active-directory 的 group-object=group、user-object=person、user-name=sAMAccountName、user-email=mail、alt-user-1=userPrincipalName、group-name=name、group-member=member、group-email=mail；e-directory/sun/other 的 user-object=person、user-name=uid、user-email=mail、group-object=groupofNames、group-name=cn、group-member=member、group-email=mail。Base/Root 取自所选 LDAP 的 base DN；Available Groups 树通过服务器查询（运行期 API）列出组，可选入 group-include-list；`custom-group` 为自定义 LDAP 过滤组。
6. `x-authenticated-user`（Trusted Source Address）：`enabled`（no）、`overwrite-xau`（yes）、`source`（multiple）；WebUI 只显示 enabled/overwrite/source，源地址可多选。
7. `captive-portal`（Authentication Portal Settings）：`enable-captive-portal`（yes）、`idle-timer`（1-1440 默认15）、`timer`（1-1440 默认60）、`redirect-host`/`redirect-host-v6`（multiple）、`ssl-tls-service-profile`、`gp-udp-port`（1-65535 默认4501）、`mode`（union，默认 transparent；redirect.session-cookie.enable 默认 yes、timeout 60-10080 默认1440、roaming yes）、`authentication-profile`、`certificate-profile`；WebUI 用注入 schema 与字段分区（`mode.redirect.session-cookie` 等），并有 SSL/TLS、认证 profile 引用选择与新建操作。
**native**：7 个 scope 平铺（7 个页签），但每个 scope 内部是 schema 嵌套表单；缺 User Mapping 的二级分区、缺 Server Monitoring / Include-Exclude 独立管理（scope 内嵌套数组），Group Mapping 缺树形 Available Groups 与 LDAP 默认值，Cloud Identity 缺完成器/状态，Captive Portal 缺 mode 的“只显示所选分支”（`mode` 是 union，无互斥），`include-exclude-network` 的 include/exclude 枚举可显示。schema 缺失 `user-id-collector.setting.collectorname/secret`（viewer 中部分已注释）、Cloud Identity 的注入字段（region/instance/domain 提示等），以及现有 schema 中 `user-id-collector.setting.enable-ntlm` 等（注释掉的旧功能）。**classic**：无专用页，通用页（7 页签的 schema 表单）。
**建议**：P0/P1：为 User Identification 做专用页（7 页签）；User Mapping 按二级分区；Group Mapping 至少提供 LDAP type 默认值、server-profile 关联、base DN 读取与可选组列表（若可访问运行时 API；否则明确说明离线不可用）；Cloud Identity 实例联动；Captive Portal 选择 mode 时互斥分支。对 native/classic 均适用。

---

## 11. `device/iot-security/dhcp-syslog-server` — DHCP Server Log Ingestion

**证据**：`js/pan/device/DHCPServersViewer.js:10-150`；PHP `php/device/IoT.php`（`/setting/dhcp-syslog-server`）。
**XPath/schema**：`devices.entry.deviceconfig.setting.dhcp-syslog-server`（array，entry `@name` max32；`description`、`enabled` bool 默认 no、`ip-address` ipspec、`protocol` enum SSL/TCP/UDP 默认 SSL）。
**字段逻辑**：WebUI 列表显示 Address、Enabled、Type、派生 Port、Status；协议从 SSL 改为 TCP/UDP 时弹出安全警告（推荐 SSL，若 DHCP 服务器不支持 SSL 才能继续）；`enabled` 直接显示（非 reverseBool）；名称新增由 grid 处理；port/status 为派生/运行期列，不在配置里。
**native**：数组列表 + 表单（name/description/enabled/ip-address/protocol）；缺 Status/Port 派生列、协议切换警告、SSL 安全提示、条目启用语义。classic：无专用页（generic），同缺。**建议**：P2；可在 array list 增派生列与协议警告；运行时 status 需 DeviceDirect，不纳入静态配置。

---

## 12. `device/data-redistribution` — Data Redistribution

**证据**：`js/pan/device/DataRedistributionViewer.js:169-210`（页签 Agents、Clients、Collector Settings、Include/Exclude Networks）；`DataRedistributionAgentsViewer.js`、`DataRedistributionCollectorSettingsViewer.js`、`DataRedistributionIncludeExcludeNetworksViewer.js`、`RDAgent.js`、`Redistribution.php`、`DRIncludeExcludeNetwork*.php`。
**4 个 scope**：
- `redistribution-agent`（array）：`@name`、`choice`（serial-number 或 host-port；host-port 包含 host multiple、ldap-proxy bool 默认 no、port 1-65535、collectorname 可选、secret encrypt 可选）、`disabled`（no）、`ip-user-mappings`、`ip-tags`、`user-tags`、`hip`、`quarantine-list`（bool，默认 no）。WebUI 的“Add an Agent Using”= choice；Data type 勾选；`hip`/`quarantine-list` 在缺少授权时显示 licenseWarning；`connected` 为运行期；`device-id` 在当前 viewer 中被注释/不显示。
- `redistribution-collector`：schema 为 sequence → `setting.collectorname`、`setting.secret`（加密）。WebUI 是单例对象（Collector Settings），显示 Collector Name/Pre-Shared Key；scoped 为 vsys。
- `iptag-include-exclude-list`（sequence → `include-exclude-network` array）：entry name、disabled 默认 no、discovery include|exclude 默认 include、network-address ipspec。
- `ipuser-include-exclude-list`（同上）。
**native**：Agents/Collector Settings/Include-Exclude Networks 是通用表单或数组（代理 array、collector 对象、IP-Tag/IP-User 数组）；缺 Clients（运行期）与 Agent Statistics（运行期），缺 licenseWarning/connected 状态、缺 data-type 的“sort/order”与 agent choice 的互斥（choice 字段分支是 choice 还是 union？schema 为 choice，native 能做分支切换；但 `host-port.host` 多值完成器缺失）；Collector secret 字段可能按敏感处理但缺少“留空保持”上下文；include/exclude 两个 scope 分列。**classic**：无专用页，4 个通用 scope。
**建议**：P1：为 Agents 做专用列表（Add an Agent Using 选择、data-type 复选、运行状态列、license 提示），Collector 单例表单，Include/Exclude 按 IP-Tag/IP-User 两个表；保持运行期 Clients/Statistics 为只读或另行接入。

---

## 13. `device/vm-info-source` — VM Information Sources

**证据**：`js/pan/device/VMInformationSourcesViewer.js:1-320`；PHP `php/device/VMInformationSources.php`。
**XPath/schema**：`devices.entry.vsys.entry.vm-info-source`（array，entry `@name`，choice 四分支：`AWS-VPC`、`Google-Compute-Engine`、`VMware-ESXi`、`VMware-vCenter`）。
**字段**：
- AWS-VPC：description、disabled（no，视图反向显示 Enabled）、source、access-key-id、secret-access-key（enc）、update-interval（60-1200 默认60）、vm-info-timeout-enable（no）、vm-info-timeout（2-10 默认2）、vpc-id。
- Google-Compute-Engine：description、disabled、service-auth-type union（默认 service-in-gce；service-account.service-account-cred enc max8192）、project-id、zone-name、update-interval、vm-info-timeout-enable、vm-info-timeout。
- VMware-ESXi / VMware-vCenter：description、port（443，1-65535）、disabled、vm-info-timeout-enable、vm-info-timeout、source multiple、username、password enc、update-interval（5-600 默认5）。
- WebUI 动态：编辑时显示 Type（choice）、Enabled 反向布尔、VPC ID、Update Interval（秒）、Enable timeout when source is disconnected 与 Timeout（小时；Timeout 字段仅在 enable=true 时显示，`checkBoxAvail`）；GCE 的 Service Authentication Type 在非 GCE 模式下会被强制为 service-account 并隐藏/禁用；Service Account Credential 是文件上传控件；源地址为多值；列表有 Connected 运行期列。
**native**：数组列表 + 表单；choice 分支可切换；但 union（service-auth-type）无互斥，文件上传字段退化为文本，伏 timeout 与 enable 的联动、GCE 条件、运行期 connected 均缺失。classic：无专用页。
**建议**：P2：补 type-specific 表单、文件上传（或明确仅支持 base64 文本）、超时联动；P3 运行期 connected。

---

## 14. Certificate Management（7 页）

### 14.1 `device/certificate-management/certificates` — Certificates

**证据**：`js/pan/device/CertificatesViewer.js`、`certificate/CertificateTabViewer.js:13-36`（Device Certificates / Default Trusted Certificate Authorities）、`certificate/DeviceCertificatesViewer.js`、`TrustedCAViewer.js`、`CertificateConfig.js`、`CertificateUsage.js`、`CertificateUtil.js`；PHP `Certificate.php`、`CertificateActions.php`、`export.certificate.php`、`import.certificate.php` 等。
**XPath**：配置页签数据来自 `shared.certificate`（array，`certType=device` / `trustedCA` 过滤）；但保存时还写：
- `shared.ssl-decrypt.trusted-root-CA.member`、`forward-trust-certificate.rsa/ecdsa`、`forward-untrust-certificate.rsa/ecdsa`（PHP `Certificate.php:575-755`、1050；按 vsys/shared 位置不同）；
- `devices.entry.deviceconfig.system.web-server-certificate`、`syslog-certificate`（PHP `Certificate.php:740-755`）；
- 证书导入/生成/吊销/续期/导出/克隆、HA Key 导入导出等操作（`DeviceCertificatesViewer.js:53-150` 工具栏；`CertificateConfig.js` 生成证书表单）。
**字段/选项**：
- schema 的 `shared.certificate` 只有 name、choice（private-key/private-key-on-hsm，但分支为空）、algorithm、not-valid-after/before、expiry-epoch、subject、subject-hash、issuer、issuer-hash、status（valid/revoked）、revoke-date-epoch；没有证书正文、私钥、CA 标志、用途等。
- WebUI 真实字段：Name、Location、Certificate Authority、Type（导入/生成/CSR/云证书等运行期/操作）、Subject/Issuer/Not Before/After/Algorithm/Serial/Status，`certType`（device/gpCert/trustedCA/csr/cloud cert）、`cloud-platform`、`azure-key-vault-uri`、`cloud-secret-name`、kms algorithm（RSA/ECDSA）；Usage 复选框（Forward Trust、Forward Untrust、Trusted Root CA、Secure Syslog；web-server 用途由内部/条件控制），规则：`certType=gpCert/csr` 隐藏用途；非 CA 时禁用 Forward Trust/Untrust/Trusted Root；无私钥（且非 HSM/云）时限制；web-server 只在 shared/cms-private 且有私钥可见；syslog 只在 web-server 条件且非 CA/非云可见。
- 列表显示 Name、Template/Location、有效期/状态/用途摘要；操作包括 Import、Generate、Revoke、Renew、Export、Export HA Key/Import HA Key、Clone/Delete（部分按设备/模板限制）；使用与引用检查、删除用途副作用由 PHP 处理（`deleteForwardTrustCert`, `deleteForwardUnTrustCert`, `deleteWebGUICert`, `deleteSyslogCert`, `kmsCloudCertUsageDeletion`）。
**当前实现（本轮更新）**：
- 原生 `CertificatesPage` 与经典 `ClassicCertificatesPage` 均为专用页。列表读取 `shared.certificate`，显示名称、通用名称、类型（Trusted CA / Device Certificate）、用途、状态与到期时间；支持搜索与删除。删除前自动解除该证书的 Forward Trust、Forward Untrust 与 Trusted Root CA 用途；其他引用（如 SSL/TLS 服务配置、门户/网关）仍可能导致设备拒绝删除。
- 生成自签名证书通过 `op` 执行，表单包含证书名称（1–63，字母/数字/点/下划线/短横线，不重名）、通用名称、RSA 密钥长度 2048/3072/4096、摘要 SHA256/SHA384/SHA512、有效期 1–3650 天、是否 CA。
- 用途编辑（仅 CA 证书启用）：Forward Trust、Forward Untrust、Trusted Root CA。Forward Trust/Untrust 按证书算法写入 RSA/ECDSA 槽位并保留另一算法槽位；Trusted Root CA 维护 member 列表。通过设备 SSL 解密设置的 set/delete 完成，保存后刷新列表用途摘要。
- 本轮新增导入/导出（原生与经典）：导入使用 `type=import&category=certificate`，表单填写证书名称（1–63，字母/数字/点/下划线/短横线，不重名），随后选择 PEM 文件；导出使用 `type=export&category=certificate&format=pem&include-key=no`，选择保存位置，仅导出证书正文、不包含私钥。操作结果以设备返回摘要提示，导入成功后刷新列表。
- E2E（.94）原生/经典均验证：有效期 0 拦截、生成 CA 证书、列表字段；配置三项用途后 `forward-trust-certificate.rsa` / `forward-untrust-certificate.rsa` / `trusted-root-CA.member` 正确；回读勾选状态；取消三项后对应节点清除；删除证书成功并清理。另验证：证书仍配置三项用途时直接删除，删除前自动清除对应节点，随后证书删除成功。本轮另验证：通过文件选择导入 PEM 证书（`type=import`），列表出现新证书且配置可读；通过导出保存 PEM 文件，文件存在且含 `BEGIN CERTIFICATE`；临时证书与导出文件清理。
**仍缺**：证书吊销/续期/克隆、HA Key 导入导出、云证书/HSM；Syslog 与 Web Server 用途（设备对当前临时证书返回无效引用/不支持该节点，未启用）；严格按 certType/私钥/位置的字段禁用与隐藏；证书运行态状态/引用检查；多 vsys 范围；导入时的私钥/口令、PKCS#12 等其他格式。**建议**：继续补吊销/续期与 Syslog/Web 用途（需先确认设备引用条件），保持专用页只读元数据，不通过 schema 表单直接编辑证书正文。

### 14.2 `device/certificate-management/certificate-profile` — Certificate Profile

**证据**：`js/pan/device/CertificateProfileBaseViewer.js:33-232`、`CertificateProfileViewer.js`；PHP `CertificateProfile.php`。
**XPath**：`shared.certificate-profile`（array）。
**字段/选项**：`@name`（max31）、`username-field` union（subject/common-name 或 subject-alt/email|principal-name）、`domain`（max63）、`CA` array（entry name、`default-ocsp-url`、`ocsp-verify-cert`、`template-name`）、`use-crl`（no）、`use-ocsp`（no）、`crl-receive-timeout`（1-60 默认5）、`ocsp-receive-timeout`（1-60 默认5）、`ocsp-exclude-nonce`（no）、`cert-status-timeout`（0-60 默认5）、`block-unknown-cert`（no）、`block-timeout-cert`（no）、`block-unauthenticated-cert`（no）、`block-expired-cert`（no）。
WebUI 字段包括：Use CRL、Use OCSP、CRL/OCSP Receive Timeout、Certificate Status Timeout、Block session if certificate status unknown/cannot be retrieved in timeout/not issued to authenticating device/expired、CA Certificates 表（CA Cert、Default OCSP URL、OCSP Verify Certificate）、Username field/Subject Alt Name 映射、Domain、Template Name/OID；CA 表使用 import/generate certificate 操作；`username-field` 的 union 选择不互斥。
**当前实现（本轮更新）**：
- 原生 `CertificateProfilesPage` 与经典 `ClassicCertificateProfilesPage` 均为专用页，共用读取/保存/校验模型。
- 支持名称（1–31，仅字母/数字/下划线/短横线）、用户名字段 union（Subject Common Name / Subject Alt Email / Principal Name）、用户域。
- 支持 Use CRL、Use OCSP、OCSP Exclude Nonce、CRL/OCSP 接收超时（1–60 秒，默认 5）、证书状态超时（0–60 秒，默认 5）、四个阻断开关。
- CA 表支持多行：CA 证书（共享证书候选）、默认 OCSP URL（http/https，≤255）、OCSP 验证证书（共享证书候选）、模板名称/OID（≤255）；校验证书存在、重名与 URL。
- 保存时 `username-field` 按实际设备结构写入 `<subject>common-name</subject>` 或 `<subject-alt>email|principal-name</subject-alt>`；CA 表重建，保留未建模字段。
- E2E（.94）原生与经典均验证：临时 CA 证书、Subject Common Name、用户域、CRL、OCSP/状态超时、阻断开关、CA 行（OCSP URL/模板）、超时 0 拦截、保存 XML、回读与删除；临时证书已清理。
- 仍缺：CA 表的证书导入/生成动作、Use CRL/OCSP 与超时字段的条件显隐/禁用（当前全部可编辑）、多位置（shared/vsys）切换、证书状态运行态。
**建议**：P1/P2：补 CA 表的导入/生成证书动作与 timeout 条件联动；按设备位置补 shared/vsys 范围。

### 14.3 `device/certificate-management/ocsp-responder` — OCSP Responder

**证据**：`js/pan/device/OCSPResponderBaseViewer.js:1-80`、`OCSPResponderViewer.js`；PHP `OCSPResponder.php`。
**XPath/schema**：`shared.ocsp-responder`（array）：`@name`（max63）、`host-name`（max255，FQDN/IPv4/IPv6）。
**当前实现（本轮更新）**：原生 `OcspRespondersPage` 与经典 `ClassicOcspRespondersPage` 均为专用页；列表支持搜索、添加、编辑、删除；表单包含名称与主机名。名称 1–63（字母/数字/点/下划线/短横线）且不重名；主机名必填、最多 255，字符集 `[:a-zA-Z0-9._-]+`。保存写入 `shared.ocsp-responder`，保留未建模字段。E2E（.94）原生/经典均验证非法主机名拦截、保存 XML、回读与删除，设备无残留。
**仍缺**：主机名的严格 FQDN/IPv4/IPv6 语义校验（当前按 schema 字符集校验）、在证书配置中的引用提示/新建跳转。**建议**：P3；补引用提示与更严格的主机名校验。

### 14.4 `device/certificate-management/ssl-tls-service-profile` — SSL/TLS Service Profile

**证据**：`js/pan/device/certificate/SslTlsServiceProfileBaseViewer.js:230-440`、`SslTlsServiceProfileViewer.js`；PHP `SslTlsServiceProfile.php`。
**XPath/schema**：`shared.ssl-tls-service-profile`（array，`@name` max127）。
**字段/选项**：`certificate`（max255）、`protocol-settings.min-version`（tls1-0/1-1/1-2/1-3 默认 tls1-2）、`max-version`（默认 tls1-3）、`keyxchg-algo-rsa/dhe/ecdhe`（bool 默认 yes）、`enc-algo-aes-128-cbc/aes-256-cbc/aes-128-gcm/aes-256-gcm/aes-chacha20-poly1305`（bool yes）、`auth-algo-sha1/sha256/sha384`（bool yes）。
**WebUI 动态**：min-version 选择不能高于 max-version，反之亦然（选择时自动纠正）；协议版本决定可用算法/加密套件的显示/有效性；证书字段有 Import/Generate 证书操作；列表有 Protocol Versions、Key Exchange/Encryption/Authentication 算法摘要。
**当前实现（本轮更新）**：原生 `SslTlsProfilesPage` 与经典 `ClassicSslTlsProfilesPage` 均为专用页，共用读取/保存/校验模型。字段：名称（≤127、不重名）、证书（共享证书候选，必填且存在）、最低/最高 TLS 版本（tls1-0/1-1/1-2/1-3，默认 tls1-2/tls1-3；选择时自动纠正另一侧，保证 min ≤ max）、3 个密钥交换、5 个加密、3 个认证算法开关（默认全部开启）。保存重建 `protocol-settings` 并保留未建模字段。E2E（.94）原生/经典均验证证书、min/max 自动纠正、算法关闭、XML、回读与删除，临时证书已清理。
**仍缺**：算法随 TLS 版本显隐/有效性（当前全部可编辑）、证书 Import/Generate 动作与用途联动。**建议**：P2；补协议版本驱动的算法可用性与证书导入/生成。

### 14.5 `device/certificate-management/scep` — SCEP

**证据**：`js/pan/device/SCEPViewer.js:1-240`；PHP `SCEP.php`。
**XPath/schema**：`shared.scep`（array，`@name` max31）。
**字段/选项**：`scep-challenge` union（none/fixed/dynamic；dynamic.otp-server-url、username、password enc）、`scep-url`、`scep-ca-cert`、`scep-client-cert`、`ca-identity-name`、`subject`（默认 `CN=$USERNAME`）、`algorithm` union（rsa.rsa-nbits / ecdsa 分支在 schema 中只看到 rsa-nbits，viewer 还引用 ecdsa.ecdsa-nbits）、`digest`、`fingerprint`、`certificate-attributes` union（rfc822name、dnsname、URI）、`use-as-digital-signature`（yes）、`use-for-key-encipherment`（yes）。
**WebUI**：One Time Password Challenge（None/Fixed/Dynamic）、Server URL、CA-IDENT Name、CA/client 证书（Import/Generate）、RSA/ECDSA 位数、Digest、fingerprint、SAN 类型、密钥用途、Retries/retry-delay（viewer 引用但 schema 无）。列表有 name 等。
**native**：数组列表 + 通用表单；缺证书导入/生成、RSA/ECDSA 分支互斥、OTP union 互斥、retries/retry-delay、证书指纹验证。classic：generic。**建议**：P2；先做专用 SCEP 表单并顺手补 schema 的 ecdsa/retries/retry-delay 与证书字段。

### 14.6 `device/certificate-management/ssl-decryption-exclusion` — SSL Decryption Exclusion

**证据**：`js/pan/device/certificate/SslDecryptionExclusionBaseViewer.js:1-180`、`SslDecryptionExclusionViewer.js`；证书用途/缓存 `CertificateActions.getSslLocalExclusionCache`。
**XPath/schema**：`shared.ssl-decrypt.ssl-exclude-cert`（array）：`@name`（max255，Hostname）、`description`（max512）、`exclude`（bool）。
**WebUI**：列表 Hostname、Description、Exclude（预定义条目的 exclude 语义特殊：`showObsoletes` 切换是否显示过期项；`$exclude` 对 predefined 取反逻辑）；工具条 Enable/Disable、Show obsoletes、Excluded Common Names and SNIs、Show Local Exclusion Cache（运行期）、导出；vsys/shared 位置可切。当前 scope 只包含自定义预定义容器，未含 Local Cache（运行期正确）。**native**：数组列表 + 表单；缺 showObsoletes、预定义条目的只读/禁用、启用/禁用批量动作、本地缓存视图。classic：generic。**建议**：P2；补预定义条目状态与 Show obsoletes、本地缓存只读；注意 include/exclude 语义的反转。

### 14.7 `device/certificate-management/ssh-service-profile` — SSH Service Profile

**证据**：`js/pan/device/certificate/SshServiceProfilesViewer.js`（tab：Management - Server Profiles、HA Profiles；`clientProfiles` 被注释，不挂载）；`SshServerProfilesViewer.js`、`SshHaProfilesViewer.js`；PHP `SshServerProfiles.php`、`SshHaProfiles.php`、`SshClientProfiles.php`。
**XPath/schema**：两 scope：`devices.entry.deviceconfig.system.ssh.profiles.mgmt-profiles.server-profiles`（array）与 `...ha-profiles`（array）。字段相同：`@name` max31、`ciphers`（member 枚举 aes128-cbc/aes192-cbc/aes256-cbc/aes128-ctr/aes192-ctr/aes256-ctr/aes128-gcm/aes256-gcm，默认 aes128-cbc）、`mac`（hmac-sha1/hmac-sha2-256/hmac-sha2-512，默认 hmac-sha2-256）、`kex`（diffie-hellman-group14-sha1/ecdh-sha2-nistp256/384/521，默认 group14-sha1）、`default-hostkey.key-type` union（ECDSA 256/384/521 默认256、RSA 2048/3072/4096 默认2048、all）、`session-rekey.data/interval/packets`（multiple 默认 default）。
**native**：两个独立 array 页签，schema 多值数组能显示，但 union 无互斥、无“管理/HA”显隐（Blackbird/clustering 条件）、不能显示 Client Profiles（真实也没挂载）。classic：generic。**建议**：P2；补 ciphers/mac/kex 多选（native 为数组 member 可编辑吗？ConfigSchemaPage 数组 member 支持成员列表；需确认 UX）、union 二选一、HA 条件显示。

---

## 15. `device/block-pages` — Response Pages

**证据**：`js/pan/device/ResponsePagesViewer.js:12-30`（19 种页面定义）、`response.page.html.php`、`response.page.upload.php`、`response.page.export.php`、`responsepage/*` 控制器、`ResponsePageAbstraction.php`；`php/device/response.page.upload.php`、`ResponsePageTopLevel.php`。
**XPath/schema**：`shared.response-page`（sequence，19 种页面节点）：
`application-block-page`、`captive-portal-text`、`file-block-continue-page`、`file-block-page`、`ssl-cert-status-page`、`ssl-optout-text`、`url-block-page`、`url-coach-text`、`credential-block-page`、`credential-coach-text`、`virus-block-page`、`data-filter-block-page`、`safe-search-block-page`、`saml-auth-internal-error-page`、`mfa-login-page`、`global-protect-portal-custom-login-page`（array entry）、`...home-page`、`...help-page`、`...welcome-page`。每个页面节点在 schema 中只是 string（GP portal 页面是 array entry）。
**跨 XPath / 操作**：
- 页面正文通过 `shared.response-page.<type>` 保存（某些是 entry/array，如 GP portal 页面）；页面的 `notify-user` 开关实际在 `devices.entry.deviceconfig.setting.application.notify-user` 与 `setting.ssl-decrypt.notify-user`（ResponsePagesViewer 的 `getEnableViewer` 使用 `$.config.devices.../setting.application|ssl-decrypt`，字段 `$.notify-user`）。
- URL Admin Override 的“Set Password”写 `vsys.entry.url-admin-override.password`（`DeviceDirect.setUrlAdminOverridePassword`；`url-coach-text` 对应的 admin page 配置）。
- 导入通过 multipart `response.page.upload.php`（`responsePageType`、`named-entry`、`destination`、template、file_upload）；Restore Default 调 `DeviceDirect.deleteResponsePage`；导入/导出/恢复默认/设密码/设用户通知都是独立操作，不是单纯 XML 字段。
- WebUI 每个页面类型一个 viewer，使用树表（Name/Location）与工具栏；页面正文的编辑器/上传行为不同（GP portal 页面有 entry，其他为单例）。
**native**：一个 scope（sequence）→ `ConfigSchemaPage` 对象表单；只能看到 19 个字段的原始文本（string），没有“每个页面类型一个 viewer”、没有导入/导出/恢复默认/设密码/用户通知/引用位置选择；四个 GP 自定义页面是 array，native 会渲染嵌套数组表单但字段仅 entry 内容；`notify-user` 字段不在 scope 中。classic：generic（同）。
**建议**：P1：为 Response Pages 做专用页；至少区分“每个页面类型”的只读/HTML 编辑器、导入/导出/恢复默认、Set Password/Set User Notification 操作；把 `setting.application/ssl-decrypt.notify-user`、`vsys.url-admin-override.password` 纳入关联保存；否则至少明确标注只支持原始内容编辑。

---

## 16. `device/log-settings` — Log Settings

**证据**：`js/pan/device/LogSettingsGenerateViewers.js:1-60`（按 `Pan.base.Constants.logSettingsDatabases` 自动生成 viewer）、`LogSettingsBaseViewer.js:1-100`、`LogSettingsHelper.js:1-769`；`php/device/LogSettings*.php`；`DevicePage` 菜单已按 log type 分支。
**XPath/schema**：6 个 scope：`shared.log-settings.system.match-list`、`.config.match-list`、`.userid.match-list`、`.iptag.match-list`、`.globalprotect.match-list`、`.hipmatch.match-list`（均 array entry，`@name`）。
**字段**：
- 公共：`filter`、`description`、`send-to-panorama`（WebUI 根据 logging-service-forwarding 显示 label，通常为 Forward to Panorama/Cloud Logging）、`send-snmptrap.member`、`send-email.member`、`send-syslog.member`、`send-http.member`（均为 profile 名数组/多值）、`forward-to-items`/`forward-to`（WebUI 的 Forward Method/forwarding 配置，schema 中缺失）。
- `config`/`globalprotect`：`combined-forward-pref` 包装 `forward-to` 与内置动作；schema 无 `combined-forward-pref`/`forward-to`。
- `system` 与部分类型：`actions.entry`（tagging：`type.tagging.action` remove-tag/add-tag、`target` 目的地（destination-address/xff-address 等，受 logtype 和 XFF 日志类型限制）、`registration.remote.http-profile`、`timeout`、`tags.member`；`type.integration.action` Azure-Security-Center-Integration 等）、`quarantine`（部分类型 hidden 显示条件：traffic/threat/hipmatch/correlation 等）；`actions` 中 `tagging` 等在当前 schema 中仅有 `integration.action` 的极简结构。
- 当前 schema 中 `send-to-panorama`、`send-*`、`quarantine` 存在；`actions` 只有 `integration`；缺 tagging、forward-to、combined-forward-pref、pref-actions；缺 `correlation`、`traffic`、`threat`、`url`、`data`、`wildfire` 等 match-list（当前只有 6 个类型）。
- WebUI 页签：System、Config、User-ID、IP-Tag、GlobalProtect、HIP Match，以及 traffic/threat/url/data/wildfire/gtp/tunnel/sctp/authentication 等日志类型、Manage Logs；CMS 还有 Correlation、CC Alarm 等。当前 config 页只映射 6 个类型。
**native**：每个 scope 是 array list + 模态表单；只能编辑 schema 字段；`filter/description/send arrays` 可见，但缺 Forward Method、tagging/actions、quarantine 条件、LogService forwarding label/状态、Manage Logs；缺类型页签。classic：无专用页，generic。
**建议**：P0/P1：为 Log Settings 做专用页并优先补齐 schema（至少 15 种日志类型、forward-to/actions tagging）；没有 schema 的字段要做手工表单或从目标版本 schema 重新生成；对 `actions` 的标签补全器和引用（HTTP profile）做专用控件。用户要配置日志转发/标签，这是高频且会直接影响安全运营的页。

---

## 17. Server Profiles（12 页）

统一证据：`js/pan/device/ServerProfile*Viewer.js`、各 `*BaseViewer.js`，`php/device/ServerProfile*.php`，`ServerProfile*.php`。所有页在 `device/server-profile/*`，classic 11 个为专用（syslog、email、http、snmp-trap、netflow、scp、tacplus、radius、kerberos、ldap；saml_idp/mfa 仍是通用页）。

### 17.1 `device/server-profile/syslog` — Syslog

**XPath**：`shared.log-settings.syslog`（不是 `shared.server-profile.syslog`）。**证据**：`ServerProfileSyslogBaseViewer.js:1-400`、`ServerProfileSyslogViewer.js`、`ServerProfileSyslog.php`。
**字段**：entry name；`server` array（entry：name max31、server max63、transport U/B/S 枚举 UDP|TCP|SSL 默认 UDP、port rangedint 1-65535、format enum BSD|IETF 默认 BSD、facility enum LOG_USER|LOG_LOCAL0..7 默认 LOG_USER）；`format.<16 类型>` 字符串（traffic/threat/wildfire/url/data/gtp/sctp/tunnel/auth/userid/iptag/decryption/config/system/globalprotect/hip-match，均 max4096）、`format.escaping.escaped-characters`（max255）、`escape-character`（max1）。
**WebUI 联动**：transport 选择时自动改 port（UDP/TCP→514，SSL→6514）；UDP 时 Custom Format 不可编辑；format 为 BSD/IETF；服务器表内联/弹窗编辑；Custom Log Format 里有 17 种日志（含 Correlation）与字段帮助/转义；默认 port 514。**native**：array list + schema 表单；schema 缺 `format.correlation`，也没有 transport→port/format 编辑限制；没有服务器表 tab、Custom Log Format 每个格式的容器、帮助和默认值。classic：专用 `ClassicSyslogProfilePage.tsx`；覆盖服务器表（含 transport/format/facility）、Port 校验、Escaping、14 个格式字段（Classic 标签列表缺 GTP/SCTP/Correlation）；缺 transport→port 自动切换（默认总是 514）、UDP 禁用 Format 的交互、WebUI 的 17 种格式（含 correlation）完整列表。**建议**：P1；native/经典都补 transport→port、UDP format 禁用、完整格式字段（需 schema 补 correlation；如设备 11.x 支持）。

### 17.2 `device/server-profile/email` — Email

**XPath**：`shared.log-settings.email`。**证据**：`ServerProfileEmailBaseViewer.js:1-520`、`ServerProfileEmailViewer.js`。
**字段**：entry name；`server` array（entry：name、display-name、from、to、and-also-to、gateway max63、protocol enum SMTP|TLS 默认 SMTP、port rangedint 1-65535 默认25、tls-version 1.2|1.1 默认1.2、auth enum Auto|Login|Plain、certificate-profile 默认 None、username、password enc）；format 同 syslog 16 类型 + escaping。
**WebUI 动态**：protocol 显示为“Unauthenticated SMTP”(SMTP)/“SMTP over TLS”(TLS)；SMTP 时隐藏/清空 auth/certificate-profile/tls-version，TLS 时才显示；TLS 且端口为 25/0 时自动改 587；非 TLS 且端口非 0/587 时改 25；修改 gateway 时若密码已存在，重新要求输入密码（标记必填）；server 表支持 Add/Edit，行内 name 打开编辑，带“Test Connection”测试按钮；format 同 syslog。
**native**：array list + 表单；缺协议联动（SMTP 下仍显示 auth）、端口自动默认、test connection、password 重置逻辑、custom format 面板；schema 字段大部分存在。classic：专用 `ClassicEmailProfilePage.tsx`；覆盖服务器全部字段（含 display name、From/To/Additional Recipient、gateway、protocol、port、TLS version、auth、certificate-profile、username/password/确认）、custom format tabs 与 escaping；缺 Test Connection、protocol 联动（SMTP 下仍显示/允许 auth、TLS 与 certificate-profile；不会在 TLS 且 port=25/0 时自动改 587，也不会在非 TLS 时回写 25）。**建议**：P1；补 Test Connection 与 protocol 联动；classic 已基本覆盖静态字段。

### 17.3 `device/server-profile/http` — HTTP

**XPath**：`shared.log-settings.http`。**证据**：`ServerProfileHTTPViewer.js:1-600`、`ServerProfileHTTP.php`。
**字段**：entry `tag-registration` bool 默认 no；`server` array（name、address max511、protocol enum HTTP|HTTPS 默认 HTTPS、port 443、tls-version 1.2|1.1|1.0 默认1.2、certificate-profile 默认 None、http-method POST、username、password enc）；`format` 按 log type（config/system/traffic/threat/wildfire/url/data/gtp/sctp/tunnel/auth/userid/iptag/decryption/globalprotect/hip-match）每项 sequence {name、url-format max511、headers array(name/value)、params array(name/value)、payload max2048}。
**WebUI 动态**：Servers 表、Payload Format 页签；每个 log type 的 payload format 预定义格式选择/插入、HTTP Headers/Parameters 键值表、URI 格式、HTTP 方法、Tag Registration；测试按钮：“Test Server Connection”“Send Test Log”（按 log type）；证书 profile；Token? 字段；`Name` 字段，不同 log type 预定义格式、completer、tag registration 关联。
**native**：array list + 通用表单；schema 字段齐全但 HTTP headers/params 是嵌套 array；缺预定义格式、header/param 完成器、Test Server Connection/Send Test Log、per-logtype 的 format 面板。classic：专用 `ClassicHttpProfilePage.tsx`；有服务器表、tag registration、14 个 format 字段、escaping；但 **format 结构与 schema/WebUI 不一致**：它把 `format.<logtype>` 当普通字符串写入/读取（`FORMAT_FIELDS` 仅 14 项，缺 GTP/SCTP），而 schema/真实 WebUI 的 `format.<logtype>` 是 sequence（含 name/url-format/headers/params/payload）。`applyProfile` 会先删除这些子节点，再把非空字符串写为 `<config>…</config>`；加载时 `readText` 读不到序列文本，保存时可能清掉原有 URL/Headers/Params/Payload 结构。这是经典模式的高风险数据丢失点（P0 级 classic 缺陷）。建议在修复前禁止用该页保存已有 HTTP Profile，或改为结构化编辑 sequence + 完整 16 类型。

### 17.4 `device/server-profile/snmp-trap` — SNMP Trap

**XPath**：`shared.log-settings.snmptrap`。**证据**：`ServerProfileSNMPTrapBaseViewer.js:1-160`、`ServerProfileSNMPTrapViewer.js`；PHP `ServerProfileSNMPTrap.php`。
**字段**：entry `version` union：v2c.server array（entry name、manager multiple、community）、v3.server array（entry name、manager multiple、user、engineid optional、authpwd、privpwd、authproto enum SHA|SHA-224|SHA-256|SHA-384|SHA-512 默认 SHA、privproto enum AES|AES-192|AES-256 默认 AES）。WebUI 的 v2c/v3 是互斥版本选择（两套 server 表），v3 有 EngineID/认证密码/隐私密码/协议，v2c 有 community。**native**：array list + 表单；`version` 是 union，当前同时显示 v2c/v3 两套；无版本互斥，无 SNMP manager 地址多值完成器；缺密码确认/测试？classic 专用 `ClassicSnmpTrapProfilePage.tsx`：有 V2c/V3 版本选择（`cw-snmp-version`）、按版本切换的列与字段（V2c: community；V3: user/engineid/auth-pwd/priv-pwd/auth-proto/priv-proto）、条件显示、community/user 必填、V3 密码至少 8 字符校验；较完整；缺 WebUI 的 manager 多值完成器与测试连接/清空版本切换的兼容处理（local state 保留需要验证）。**建议**：P1；native 必须按 version 互斥显示；classic 基本达标，补 manager 多值/引用与测试。

### 17.5 `device/server-profile/netflow` — Netflow

**XPath**：`shared.server-profile.netflow`。**证据**：`ServerProfileNetflowViewer.js:1-170`；PHP `ServerProfileNetflow.php`。
**字段**：entry `template-refresh-rate.minutes`（30，rangedint）、`.packets`（20）、`active-timeout`（5）、`export-enterprise-fields` bool 默认 no、`server` array（entry name、host multiple、port 2055 1-65535）。
**WebUI**：Active Timeout、PAN-OS Field Types、Template Refresh Rate、NetFlow Server 表；host 支持多值。**native**：array list + 表单，字段存在；缺 completion/结构化服务器表、缺 0/范围显示（schema default 未显示？）。classic：专用 `ClassicNetflowProfilePage.tsx`；含 minutes/packets/active timeout/enterprise fields、服务器表、范围校验（1-3600/1-600/1-60），基本完整；缺 host 多值（可能单值）与 completion。**建议**：P2；native 补默认值与范围提示；classic 基本可用。

### 17.6 `device/server-profile/scp` — SCP

**XPath**：`shared.server-profile.scp`。**证据**：`ServerProfileSCP.php`（无独立 JS viewer，使用 schema 自动生成的 `DeviceGridViewer`）；PHP `ServerProfileSCP.php`。
**字段**：entry name、`server`、`port`（22，1-65535）、`username`、`password`（无 encrypt 标记但 PHP/界面用密码输入？schema 无 encrypt）、`path`（optional）、`fingerprint`（optional）。**native**：array list + 通用表单；`password` 在 schema 中为普通 string（未 enc），native 的敏感启发式是否命中 password → 是（isSensitiveLeaf 根据字段名 password + string 会隐藏），但无确认密码；无 Test SCP。classic：专用 `ClassicScpProfilePage.tsx`，有 server/port/user/password/confirm/path/fingerprint、校验、默认端口22、密码留空保持；较完整；缺 test/证书指纹验证（fingerprint 字段存在）。**建议**：P2；native 补确认密码/敏感不回显（可能已遮盖）、测试；classic 基本满足。

### 17.7 `device/server-profile/tacplus` — TACACS+

**XPath**：`shared.server-profile.tacplus`。**证据**：`ServerProfileTacacsBaseViewer.js:1-172`、`ServerProfileTacacsViewer.js`。
**字段**：timeout（3，1-? schema 未给范围？），admin-use-only（no）、use-single-connection（no）、protocol enum CHAP|PAP 默认 CHAP、server array（name、address multiple、secret、port 49）。**WebUI**：Timeout、Admin Use Only、Use single connection、Protocol、Server 表；**native**：array list + 表单；缺服务器表/密码处理（secret 未加密？字段名 secret 敏感性会被检测？）、超时范围。classic：专用 `ClassicTacacsProfilePage.tsx`，有 timeout/Admin Use/Protocol/单连接/服务器；校验 timeout 1-30、服务器表；缺多地址 host（若使用单 address）；`admin-use-only` 与协议选项齐全。**建议**：P2；native 改用专用表单。

### 17.8 `device/server-profile/radius` — RADIUS

**XPath**：`shared.server-profile.radius`。**证据**：`ServerProfileRadiusBaseViewer.js:1-320`。
**字段**：admin-use-only、timeout（3）、retries（3）、protocol union（默认 PEAP-MSCHAPv2）：CHAP/PAP/PEAP-MSCHAPv2{anon-outer-id 默认 yes, allow-pwd-change, radius-cert-profile}/PEAP-with-GTC{anon-outer-id 默认 yes, radius-cert-profile}/EAP-TTLS-with-PAP{anon-outer-id 默认 yes, radius-cert-profile}；server array（name、ip-address multiple、secret、port 1812）。
**WebUI 动态**：协议选择决定 anon-outer-id/radius-cert-profile 是否可用（PEAP-MSCHAPv2 还允许 allow-pwd-change；协议为 CHAP/PAP 时无这些字段）；Timeout/Retries/Server Settings/Server List；**native**：array list + 表单；union 无互斥，protocol 选择不影响字段显示；缺默认协议/端口、证书 profile 引用。classic：专用 `ClassicRadiusProfilePage.tsx`，PROTOCOLS 为 CHAP、PAP、PEAP-MSCHAPv2、PEAP-with-GTC、EAP-TTLS-with-PAP 共 5 项（与 schema 的 5 个 protocol 分支一致，没有 Auto），含 timeout/retries/admin use、服务器表，按协议条件显示 anon/cert/allowPwd；校验 timeout 1-120、retries 1-5。**建议**：P2；native 必须按 protocol 显示/隐藏；classic 已覆盖 5 个协议，但需核对 PEAP-MSCHAPv2 的 `allow-pwd-change` 与 `anon-outer-id` 默认值。

### 17.9 `device/server-profile/ldap` — LDAP

**XPath**：`shared.server-profile.ldap`。**证据**：`ServerProfileLDAPBaseViewer.js:1-410`。
**字段**：admin-use-only、`ldap-type` enum active-directory|e-directory|sun|other 默认 other、`server` array（name、address multiple、port 389）、`ssl` bool 默认 yes（schema 还标 enum yes 但实际 bool）、`verify-server-certificate` 默认 no、`disabled` 默认 no、`base`、`bind-dn`、`bind-password`、`timelimit`（30）、`bind-timelimit`（30）、`retry-interval`（60）。
**WebUI 动态**：修改 server 地址会清空并强制重新输入 bind password（编辑态）；Base DN 在改动/服务器 profile 变更时可能清空；verify-server-certificate 仅在 ssl=true 时显示，ssl 关闭时重置默认；FIPS/secure 模式下 ssl 强制 yes；bind-dn/bind-password 新建必填；Retry Interval 60-3600；bind timeout/search timeout 1-60 等。**native**：array list + 表单；缺密码“重新输入”逻辑、verify 仅在 SSL 时显示、FIPS 强制、默认密码/留空保持；schema 有 `disabled` 但 viewer 字段中没有显式 disabled（可能 schema 自动显示）。classic：专用 `ClassicLdapProfilePage.tsx`，覆盖 type、base、bind dn/password、server list、SSL、verify cert、search/bind timeout、retry interval；缺 server 地址变化强制密码、verify 条件隐藏、FIPS 强制、disabled 字段；校验较完整。**建议**：P2；补动态条件与密码重输。

### 17.10 `device/server-profile/kerberos` — Kerberos

**XPath**：`shared.server-profile.kerberos`。**证据**：`ServerProfileKerberosBaseViewer.js:1-130`、`ServerProfileKerberosViewer.js`。
**字段**：admin-use-only、server array（name、host multiple、port 88）。**native**：array list + 表单；可编辑，缺 host 多值/完成器。classic：专用，覆盖 admin use/host/port、服务器表；缺 host 多值（可能单值）、测试。**建议**：P3；native 补结构化服务器表。

### 17.11 `device/server-profile/saml_idp` — SAML Identity Provider

**XPath**：`shared.server-profile.saml-idp`。**证据**：`ServerProfileSamlIdpBaseViewer.js:1-180`、`ServerProfileSamlIdpViewer.js`、`import.ServerProfileSamlIdp.php`、`export.AuthenticationProfileSamlSpMetadata.php`。
**字段**：admin-use-only、entity-id、certificate（IdP 证书名称，可 Import/Generate）、sso-url、sso-bindings enum post|redirect 默认 post、slo-url、slo-bindings enum post|redirect 默认 post、validate-idp-certificate（yes）、want-auth-requests-signed（yes）、max-clock-skew（60）。**WebUI 动态**：sso-url 保存时 HTML encode、显示时 decode（viewer 的 saveMap/dataMap 特别处理）；slo-url 也有 encode/decode 逻辑（注意 viewer 中 dataMap 取 sso-url 的疑似缺陷）；证书 Import/Generate；SAML profile 可导入配置（`import.ServerProfileSamlIdp.php`）；SAML Metadata 导出在 Authentication Profile。**native**：array list + 表单；缺证书导入/生成、HTML encode/decode（可能导致 `&` 被 XML 转义问题）、导入功能、Metadata 导出；schema 字段基本齐全。classic：无专用页（generic），同样缺。**建议**：P1/P2；至少做证书引用与 URL 编码处理；若时间允许做专用 SAML profile 页。

### 17.12 `device/server-profile/mfa` — Multi Factor Authentication

**XPath**：`shared.server-profile.mfa-server-profile`。**证据**：`ServerProfileMFAViewer.js:1-130`；`ServerProfileMFA.php`。
**字段**：mfa-vendor-type（string）、mfa-config（array entry name/value，实际键值随 vendor 动态）、mfa-cert-profile（引用 Certificate Profile）。**WebUI 动态**：`$.mfa-vendor-type` 的取值来自预定义 content（`Pan.base.predefinedContentJSON.auth.mfa.entry`），选中 vendor 后加载对应 `mfa-config` schema 的 dynamic-config-grid；因此表单字段不是固定 `name/value`，不同 vendor 有不同 label/类型/可选值；证书 profile 有 menuAction。**native**：array list + 通用表单；只显示 mfa-vendor-type 文本框与 mfa-config 的 name/value 行，没有 vendor 内容源/动态 schema，普通用户无法知道可填项；classic：无专用页。**建议**：P1/P2；先从 WebUI content 或设备 API 获取 vendor 列表与动态字段（至少提供 vendor 常用集合与字段），否则明确为高级文本模式并提示风险。

---

## 18. Local User Database（2 页）

### 18.1 `device/local-user-database/users` — Users

**证据**：`js/pan/device/LocalUsersBaseViewer.js:1-140`、`LocalUsersViewer.js`；PHP `LocalUsers.php`；schema `shared.local-user-database.user`。
**XPath/字段**：array entry `@name`（max31，regex `.*`）、`phash`（max63，密码哈希）、`disabled`（bool，默认未写；WebUI 的 Enable 为反向：`disabled=no` 表示 enabled）。
**WebUI 逻辑**：编辑表单的“Mode”单选：`password`（输入/确认明文密码，保存时写 `phash`）或 `phash`（直接输入密码哈希）；未改密码时保留原 `password`；`disabled` 显示为 Enabled 反向；新用户密码必填，密码确认；列表有 Enabled 列；用户名可来自拖拽用户组（ddGroup User）。
**native**：array list + 表单；schema 只有 `phash`，native 将 `phash` 作为敏感字段显示为“密码哈希”输入框，没有 password mode/明文密码/确认密码、没有 Enabled 反向显示（它显示 `disabled` 布尔，用户容易反选）；缺密码强度/长度/加密语义。classic：无专用页（generic）。
**建议**：P0/P1：专用 Local Users 页（Password vs Password Hash 模式、确认密码、Enabled 反向、字段密码遮盖/留空保持；注意 schema 中 phash 的加密标记）。否则用户无法正确创建本地用户，属于功能性缺陷。

### 18.2 `device/local-user-database/user-groups` — User Groups

**证据**：`js/pan/device/LocalUserGroupsBaseViewer.js:1-80`、`LocalUserGroupsViewer.js`；`LocalUserGroups.php`；schema `shared.local-user-database.user-group`。
**XPath/字段**：array entry `@name`、`user` array（member 用户名列表；WebUI 标为 All Local Users，可多选/拖拽）。
**native**：array list + 通用表单；`user.member` 数组可编辑但无完成器/多选组件。classic：专用 `ClassicLocalUserGroupsPage.tsx`；覆盖 All Local Users 多选和标签；缺拖拽/新建用户联动（真实页面用 ddGroup User、可拖拽）。**建议**：P2；native 改用多选完成器；classic 补用户引用与空引用提示。

---

## 19. `device/scheduled-log-export` — Scheduled Log Export

**证据**：`js/pan/device/ScheduledLogExportViewer.js:1-240`（含 Test SCP Server Connection 对话框）、`php/device/ScheduledLogExport.php`。
**XPath/schema**：`devices.entry.deviceconfig.system.log-export-schedule`（array entry，`@name`、`description`、`enable` bool 默认 yes、`log-type` enum traffic|threat|gtp|sctp|tunnel|userid|iptag|auth|url|data|hipmatch|wildfire|decryption|globalprotect、`start-time` max5 (HH:mm)、`protocol` union：ftp{hostname,port optional,path,username,password optional,passive-mode bool}/scp{hostname,port optional,path,username,password optional}）。
**WebUI 动态**：Start Time Daily（00:00-23:59）、Log Type、SCP/FTP 协议选择；SCP/FTP 服务器配置；Test SCP Server Connection（对话框输入 host/port/user/password/key signature 等）；列表列 Name/Enabled/Log Type/Protocol/Start Time；`protocol` 是 union（FTP/SCP），native 同时显示两套服务器字段；SCP/FTP 端口默认？ schema 未给默认（range 1-65535）。**native**：array list + 通用表单；字段可编辑，但 FTP/SCP 互斥、端口默认/完成器、Test SCP、时间校验缺失。classic：generic（无专用页）。**建议**：P1/P2；做专用列表（两协议切换）及 Test SCP 按钮；至少 native 修 union 互斥与时间格式校验。

---

## 20. `device/dynamic-updates` — Dynamic Updates

**证据**：`js/pan/device/DynamicUpdatesViewer.js:8-35, 487-620`（内容状态/Check Now/Download/Install）、`UpdateScheduleViewer.js:1-340`（Threats、AntiVirus、IoT、URLDatabase、GlobalProtectClientlessVpn、GlobalProtectDataFile、Wildfire、WildfirePrivateCloud 的 schedule 编辑）、`DynamicUpdatesActions.js`、`php/device/DynamicUpdates.php`、`updateSchedule/UpdateSchedule*.php`。
**XPath/schema**：`devices.entry.deviceconfig.system.update-schedule`（sequence）：`statistics-service`（reports 布尔）、`threats`、`app-profile`、`anti-virus`、`wildfire`、`wf-private`、`global-protect-clientless-vpn`、`global-protect-datafile`。每个 schedule 有 `recurring`（choice none/every-min/every-15/30/hourly/daily/weekly，子字段 at、action download-only|download-and-install、disable-new-content、day-of-week 等）、`threshold`、`new-app-threshold`、`sync-to-peer`。
**真实 WebUI 差异**：
- WebUI 的 URL Database schedule 使用 `update-schedule.url-database.recurring`；IoT 使用 `update-schedule.iot.recurring`；当前 schema 只有 `app-profile`，缺 `iot`/`url-database`（页面 notes 已指出）。
- schedule 编辑是每个类型独立弹窗/表单，Recurrence choice 动态显示 at/day/action 等；Threats 的 `disable-new-content` 只在 action=download-and-install 时显示；`threshold`/`new-app-threshold`/`sync-to-peer` 仅在已选 recurrence 时显示（sync-to-peer 还要求 template 或 HA）；删除 schedule 是单独 action；页面顶部是内容/应用/威胁/URL/WildFire 等版本表与 Check Now/Download/Install/内容更新（非 XML），不是 schedule 表单。
- Dynamic Updates 页有 `Check Now`、更新操作、当前/已下载版本、release notes、deployment 等运行期操作；不能全部纳入 XML 配置。
**native**：一个 scope → 对象表单；能显示 8 个子键和嵌套数组，但没有每类型 schedule 的编辑弹窗与 recurrence 条件显示；`app-profile` 与 URL DB 名称不一致，iot/url-database 无法编辑；运行期内容状态/操作不存在。classic：generic（无专用页）。**建议**：P1：专用 schedule 页（按类型 split modal），补 schema 的 `iot`/`url-database`/`app-profile` 对齐；运行期内容状态/操作可做只读/操作区，但需明确不属于配置写入。

---

## 21. `device/master-key` — Master Key and Diagnostics

**证据**：`js/pan/device/MasterKeyAndDiagViewer.js:1-140, 169-200, 281-600, 600-720`；PHP `MasterKeyAndDiag.php`、`CommonCriteriaSettingsAbstraction.php`、`CryptographicSetting.php`。
**XPath**：`devices.entry.deviceconfig.setting.management.common-criteria.self-test-schedule`（crypto / software-integrity → `start-time` array of members max5）；另 `devices.entry.deviceconfig.system.auto-renew-mkey-lifetime`（rangedint 0-17520，optional；页面 notes 已指出未列 scope）。
**WebUI 字段/操作**：
- Master Key 面板：Current Master Key（16 字符）、“Stored on HSM”、New Master Key（16 字符）、Confirm Master Key、Lifetime（hours，范围 1..`18250*24*60`，显示按天/小时/分钟）、Reminder（hours，范围 1..`365*24*60`，且必须小于 Lifetime）、是否 initial；这些不是全部直接写 XML（有注入/操作按钮）；`auto-renew-mkey-lifetime` 是静态配置（模板/模板栈可设置，提示“auto-renew with the same Master Key”）。
- 自检计划：Cryptographic Algorithms/Software 各 `start-time` 多值（HH:mm，最多5），只在 Secure Operational Mode/相应能力出现；Run Cryptographic/Self-test 是 RemoteAction/Job 轮询，不是配置。
- HSM 相关状态：store on HSM、deploy master key、reminder、auto-renew 等跨页面/操作。
**native**：只有 self-test-schedule scope（对象表单，两个 start-time array）；缺 master-key 输入/部署/轮换/HSM/auto-renew-mkey-lifetime；不显示运行自检按钮/Secure Operational 状态。classic：generic（无专用页）。**建议**：P1/P2：做专用 Master Key 页，区分配置与操作；将 `auto-renew-mkey-lifetime` 加入配置 scope/页面；自检手工运行按钮只在设备能力可用时显示（并明确是操作）。

---

## 22. `exclude` 页面（10 页）

| 页面 id | 真实 WebUI 证据 | 页面性质/为什么无 XML scope | 当前 native/classic |
|---|---|---|---|
| `device/config-audit` | `php/device/ConfigAudit.php`、`js` 中 ConfigAudit Viewer/操作；读取运行配置与历史版本、比较 | 运行期配置审计/版本比较，无候选配置容器 | native：`exclude` 提示页；classic：不参与映射 |
| `device/device-quarantine` | `php/device/DeviceQuarantine.php`、`js/pan/device/DeviceQuarantineViewer.js`、`AddQuarantineDeviceViewer.js` | DeviceDirect 维护的 `injected.quarantine` 运行期列表/操作，不在 `$.config` | 同上 |
| `device/troubleshooting` | `php/device/troubleshooting/Troubleshooting.php`、`js/pan/device/troubleshooting/TroubleShootingViewer.js`、`TestPolicyAction.js` | 诊断工具（策略测试、日志/任务诊断、op-schema injected），不写候选配置 | 同上 |
| `device/software` | `php/device/Software.php`、`js/pan/device/devices/InstallSoftwareViewer.js`、`SoftwareActions.js`、`upload_software.php` | 软件版本/补丁/内容安装与运营操作；schema 无对应配置节点 | 同上 |
| `device/global-protect-client` | `js/pan/device/devices/InstallSoftwareViewer.js` 中 GlobalProtect Client 版本/安装；`php/device/Software.php`、`DynamicUpdatesActions.js`/`DynamicUpdates.php` 的 GP 客户端 | 客户端软件包下载/激活/部署（运营） | 同上 |
| `device/plugins` | `php/device/PluginDeployment.php`（插件上传/安装/启用/卸载） | 插件部署运营；admin-role 只有权限位 | 同上 |
| `device/licenses` | `js/pan/device/LicensesViewer.js`、`LicensesDynamicFieldsViewer.js`、`upload_license_file.php` | License 激活/查询，运行期/运营 | 同上 |
| `device/support` | `js/pan/device/SupportViewer.js`、`SupportCompositeViewer.js`、`SupportComponents.js` | 支持状态、支持文件、支持授权，运营 | 同上 |
| `device/policy-recommendations/iot` | `js/pan/device/policyRecommendations/IoTPolicyRecommendationViewer.js`、`php/device/PolicyRecommendation/IoTPolicyRecommendation.php` | 基于流量的建议/采用视图；IoT Security 实际配置另在 `setting.iot`（Setup） | 同上 |
| `device/policy-recommendations/saas` | `SaaSPolicyRecommendationViewer.js`、`SaaSPolicyRecommendation.php` | 基于流量的 SaaS 建议/采用视图，无候选配置 | 同上 |

**建议**：P3 保持排除；可在 native 保留只读入口或指向 API 工具/原版 WebUI 的链接，不要为这些页面生成 ConfigSchema 表单。若需要只读实现，应单独做运行期 API 页面，不能混入配置候选保存流程。

---

## 23. 优先级整改建议（按影响排序）

### P0（先修，直接影响可用性/权限安全/配置完整性）
1. **Setup 专用页签模型 + 模式/跨 XPath 保存**：按真实 10 个顶层页签（及 Management 子页）建模；General/Auth/Panorama/Session/Content-ID 的跨节点聚合；修复 scope 分组和 Interfaces/Operations 入口；补 §3.3 缺失字段。这是整个 Device 区最大面积缺口。
2. **Certificates + Certificate Profile**：证书导入/生成/吊销/续期/export、`shared.certificate` 与 `shared.ssl-decrypt`/`system.web-server-certificate` 的用途联动、条件禁用；否则证书页基本不可用且有误操作风险。
3. **Administrators / Admin Roles**：角色单选与权限树、AdminType/密码模式、认证方式联动、public key 导入、Change Password、多 vsys/Panorama 权限分支、CLI/XML API/REST API 分域。当前通用表单会显示大量互斥/隐藏字段，容易配错管理员权限。
4. **Generic `union` 处理**：将 union 与 choice 一样提供分支选择并互斥保存，或明确禁止多分支；至少覆盖 Authentication Profile method、Administrators permissions、SCEP challenge、Secure Communication client certificate-type、SNMP versions、HA mode。此修复会同时改善大量页面。
5. **Local Users 密码模式**：Password vs Password Hash、确认密码、Enabled 反向、留空保持。当前 schema 表单无法正确创建本地用户。
6. **Log Settings 完整类型与动作**：补 traffic/threat/url/data/wildfire/gtp/tunnel/sctp/auth 等 match-list、forward-to/actions tagging、Log Service 标签/条件；否则日志转发配置只能覆盖一小部分。
7. **Classic HTTP Server Profile 的 format 数据结构破坏**：现有 `ClassicHttpProfilePage` 把 `format.<logtype>` 当字符串并删除/重写 sequence 子节点，保存既有 HTTP Profile 可能丢失 URL/Headers/Params/Payload 结构（见 §17.3）。在修复前应对该页做防护（禁用保存/只读），并改为结构化编辑。

### P1（重要页面专用化/条件逻辑）
8. **Authentication Profile**：Type 互斥、三页签、method 条件字段、云 Region/Instance/Profile 级联、MFA 可执行性、SAML 属性自动导入与 Metadata 导出。
9. **User Identification**：7 页签专用化，User Mapping 分区、Group Mapping 默认值与可用组树、Cloud Identity 状态、Captive Portal mode 互斥。
10. **Response Pages**：每类型 viewer、导入/导出/恢复默认、Set Password、Set User Notification、notify-user（application/ssl-decrypt）与 url-admin-override 跨节点写入。
11. **Dynamic Updates / Master Key**：补 `iot`/`url-database`/`auto-renew-mkey-lifetime`，按类型 schedule 弹窗、条件显示；区分运营操作与配置。
12. **Server Profiles 专用页（SAML IdP、MFA）与通用联动**：SAML 证书/URL 编码；MFA vendor 动态 content；Email/HTTP/Syslog 的协议与测试动作；RADIUS/LDAP/SNMP 的条件字段。
13. **HA 去重与页签**：合并/拆分 cluster 双 scope，补 mode 联动与 Operational Commands 只读入口。
14. **Local User Groups / Authentication Sequence / Scheduled Log Export 的联动**：多选用户/配置完成器、至少一项校验、Test SCP、union 分支。

### P2（细节完善）
14. Password Profiles、VM Info Sources、Data Redistribution、DHCP Server、SSL/TLS、SCEP、SSH Service Profile、OCSP、SSL Exclusion 的专用列表/条件/校验。
15. 删除引用影响提示（server profile、auth profile、certificate、password profile、log forwarding 等）；虽然 WebUI 的删除确认多在客户端，但原生可先加静态提示。
16. 非数组 root 的 scope 统一展示（当前大量对象表单过宽）；补充字段帮助、默认值/约束提示。

---

## 24. 未能完全确认的点与限制

1. **未登录真实设备/未重新联网**：对运行期行为（status、Test Connection、Job 轮询、license 依赖）只按源码推断；未验证当前设备 11.1.4 的 schema 与 `/tmp/webui93` 是否逐字一致。
2. **schema 快照差异**：`panos-schema.json` 中 Setup 缺失路径的数量是静态路径存在性检查结果；部分 WebUI 引用可能只出现在 CMS/template/旧型号分支（例如 `*_CMS` viewer、QuickStart、旧 `ntp-server-1`），不代表所有目标设备可见。未逐个判定每个缺失字段是否属于本设备平台/版本。
3. **`union` 行为判断**基于 `ConfigSchemaPage.tsx` 当前代码；不排除某些 union 在运行时通过其他分支/页面特殊处理，但 Device 页面未发现。
4. **classic 专用页覆盖**：仅静态检查了字段/校验/工具条；未逐个执行 native 或 classic 到真实 `.93/.94` 设备上进行 E2E。classic 的某些字段可能在表单中省略（如 Classic Syslog 的 correlation/GTP/SCTP 格式、Classic HTTP 的 headers/params 细化、Email 的 Test），报告按代码静态判断列出。
5. **WebUI 部分页面依赖 `injected`/运行期 schema**：如 ResponsePages 的 TopLevelSchema、UserMapping、Cloud Identity 的 region/tenant/profile completion、MFA 的 vendor content、Master Key 的注入字段；其完整数据来自设备 API，无法从 `/tmp/webui93` 静态文件完全还原，因此报告只列出现有源码可见的字段/逻辑，建议后续通过已知 schema 或设备 API 快照补齐。
6. **`device/global-protect-client` 与 `device/plugins` 的 WebUI 菜单实现**：`GlobalProtect Client` 在源码中主要通过 `InstallSoftwareViewer.js`/`DynamicUpdates.php` 的 GP 客户端分支体现，未能定位到一个独立 viewer 文件名；不改变其“运营/排除”判断，但页面内部 tab 细节未展开。
7. **8 个 Setup 分组与真实页签的对应**：`SETUP_TAB_GROUPS` 的分组标签匹配已核对，经典模式已按这 8 组展示顶层页签；但 `device/setup` 中 `Content-ID` 与 `Session` 等实际多页签内容是否可被 `WebUiScopeEditor` 正确 fallback 到对象表单（非 array 时），仅 Management 组做过 UI 验证，其余组未逐个点击。
8. **未验证经典模式下 24 个通用 Device 页的字段渲染细节**：它们复用 `ConfigSchemaPage`，与 native 同源；报告将两者相同缺口合并表述，但 classic 的 CwGrid/CwDialog 壳可能额外隐藏部分列/字段（例如 config 表摘要只显示三项）。
9. **跨 XPath 保存的具体 XML 属性/顺序**：例如 certificate usage 的算法键（rsa/ecdsa）、CSP/模板栈覆盖行为、Response Page 的 `notify-user` 实际 parent，基于 PHP/JS 源代码；未用真实设备响应校验最终 XML。
10. **叶级字段枚举的粒度**：系统 Device schema 约有 2,394 个叶节点（其中 Setup 占大部分）。本报告逐页列出顶层字段/分区、全部可枚举选项、关键默认值、条件和跨 XPath 副作用；没有在正文逐叶重复全部 2,394 个字符串字段（完整叶路径仍以 `panos-schema.json` 为机器索引）。若需要“一叶一行”的附录，建议在下轮用脚本从 schema 生成并随报告版本更新，而不是手工粘贴。

---

## 附录 A：Device 配置页与 scope 清单（便于核对覆盖）

| 页面 id | native 形态 | classic 形态 | scope 数 | 关键缺口（P0/P1/P2） |
|---|---|---|---:|---|
| device/setup | 8 组 34 scope，范围大但分组错位 | 8 组 + Operations / Interfaces 页签；Management 双列分区卡片，其余组内页签 | 34 | P0 字段级布局、缺失字段、跨 XPath |
| device/high-availability | 2 scope，cluster 重复 | generic 2 scope | 2 | P1 去重/页签/模式 |
| device/password-profiles | array list + form | 专用 | 1 | P2 |
| device/administrators | array list + form | generic | 1 | P0 角色/密码/多 vsys |
| device/admin-roles | array list + form | generic | 1 | P0 权限树/角色类型 |
| device/authentication-profile | array list + form | generic | 1 | P0 method 条件/云/SAML |
| device/authentication-sequence | array list + form | 专用 | 1 | P1 完成器/顺序 |
| device/user-identification | 7 scope 通用 | generic 7 scope | 7 | P1 7 页签/组映射/默认值 |
| device/iot-security/dhcp-syslog-server | array list + form | generic | 1 | P2 状态/警告 |
| device/data-redistribution | 4 scope 通用 | generic | 4 | P1 运行状态/类型 |
| device/vm-info-source | array list + form | generic | 1 | P2 文件/联动 |
| device/certificate-management/certificates | 专用页 | 专用页 | 0 | 列表/生成/删除完成；缺导入导出/用途跨 XPath |
| device/certificate-management/certificate-profile | 专用页 | 专用页 | 0 | 已完成主体；缺导入/生成与条件联动 |
| device/certificate-management/ocsp-responder | 专用页 | 专用页 | 0 | 已完成主体 |
| device/certificate-management/ssl-tls-service-profile | 专用页 | 专用页 | 0 | 主体完成；缺算法联动/导入 |
| device/certificate-management/scep | array list + form | generic | 1 | P2 证书/动态 |
| device/certificate-management/ssl-decryption-exclusion | array list + form | generic | 1 | P2 预定义/缓存 |
| device/certificate-management/ssh-service-profile | 2 array scope | generic | 2 | P2 union/条件 |
| device/block-pages | sequence 对象表单 | generic | 1 | P1 页面类型/导入/通知 |
| device/log-settings | 6 array scope | generic | 6 | P0 类型/动作缺失 |
| device/server-profile/snmp-trap | array list + form | 专用 | 1 | P1 union 版本 |
| device/server-profile/syslog | array list + form | 专用 | 1 | P1 transport/format |
| device/server-profile/email | array list + form | 专用 | 1 | P1 联动/测试 |
| device/server-profile/http | array list + form | 专用 | 1 | P1 payload/测试 |
| device/server-profile/netflow | array list + form | 专用 | 1 | P2 |
| device/server-profile/radius | array list + form | 专用 | 1 | P2 union |
| device/server-profile/scp | array list + form | 专用 | 1 | P2 |
| device/server-profile/tacplus | array list + form | 专用 | 1 | P2 |
| device/server-profile/ldap | array list + form | 专用 | 1 | P2 条件/密码 |
| device/server-profile/kerberos | array list + form | 专用 | 1 | P3 |
| device/server-profile/saml_idp | array list + form | generic | 1 | P1/P2 |
| device/server-profile/mfa | array list + form | generic | 1 | P1/P2 vendor |
| device/local-user-database/users | array list + form | generic | 1 | P0 密码模式 |
| device/local-user-database/user-groups | array list + form | 专用 | 1 | P2 |
| device/scheduled-log-export | array list + form | generic | 1 | P1/P2 |
| device/dynamic-updates | 对象表单 | generic | 1 | P1 缺 iot/url-db |
| device/master-key | 对象表单 | generic | 1 | P1/P2 |
| device/config-audit | exclude | — | 0 | P3 保持排除 |
| device/device-quarantine | exclude | — | 0 | P3 |
| device/troubleshooting | exclude | — | 0 | P3 |
| device/software | exclude | — | 0 | P3 |
| device/global-protect-client | exclude | — | 0 | P3 |
| device/plugins | exclude | — | 0 | P3 |
| device/licenses | exclude | — | 0 | P3 |
| device/support | exclude | — | 0 | P3 |
| device/policy-recommendations/iot | exclude | — | 0 | P3 |
| device/policy-recommendations/saas | exclude | — | 0 | P3 |

> 核对：37 个 config 页、86 个 scope；10 个 exclude 页。所有 `device/` 开头页面在本文均有对应小节或 §22 条目。
