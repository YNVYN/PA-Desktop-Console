# PAN-OS 11.1.4 Policies 页面与字段选项逻辑审计

- 研究对象：`192.168.13.93` 的 PAN-OS 11.x 真实 WebUI 源码副本 `/tmp/webui93`（离线只读）。
- 对照仓库：`src/renderer/src/assets/webui-config-pages.json`、`src/renderer/src/pages`、`src/renderer/src/lib`、`src/main/panosMappers.ts`、`src/main/service.ts`、`docs/classic-webui-status.md`、`docs/webui-graphical-pages.md`、`docs/COVERAGE.md`。
- 研究方式：静态源码核对；未登录设备、未联网、未执行任何配置读写。
- 覆盖范围：`webui-config-pages.json` 中所有 `id` 以 `policies/` 开头的 10 个 config 页面（共 11 个 scope，Security 页面有 Security 与 Default Rules 两个 scope）。另单列真实 WebUI 的 Pre Rules / Post Rules / Preview / Review、Security 运营视图，以及 NetPacket Broker（不在本仓库 config 页面清单内）。
- 结论口径：`GenericWebUiConfigPage` + `WebUiScopeEditor` 只代表“schema 可编辑”，不等于“真实 WebUI 选项逻辑已还原”；经典模式的 `ClassicGenericWebUiPage` 同理。

## 0. 核心结论

1. **PBF（Policy Based Forwarding）原生模式没有专用页**。`WebUiConfigPage.tsx` 只对 `policies/security-rulebase` 和 `policies/nat-rulebase` 做了专用分支，PBF 落入 `GenericWebUiConfigPage` / `WebUiScopeEditor`。经典模式有专用 `ClassicPbfPolicyPage`，但也不完整（缺 Group/Audit、HA 绑定、Panorama Target、FQDN 地址对象引用语义、下一跳多值、规则位置和 Usage 等）。
2. 原生专用策略页只有 **Security（含 Default Rules 标签）** 与 **NAT**；QoS、PBF、Decryption、Tunnel Inspection、Application Override、Authentication、DoS、SD-WAN 8 页均为 schema 通用页。
3. 经典模式有 **9 个专用策略页**（Security、NAT、QoS、PBF、Decryption、Tunnel Inspection、Application Override、Authentication、DoS），**SD-WAN 仍是 `ClassicGenericWebUiPage`**；Security 的 Default Rules 在经典页里只是合成只读行，不可编辑。
4. 真实 WebUI 的策略页不是一个“扁平表单”，而是“列表 + 按位置切换的 Rulebase + 多页签编辑弹窗 + 引用对象选择器 + 字段联动/特殊保存”。当前原生/经典对通用规则字段覆盖尚可，对**选项注册表、引用语义、条件联动、特殊保存副作用、规则顺序和 Pre/Post 位置**覆盖明显不足。
5. 最严重的数据风险是“复制/克隆”与“新建”：原生 `createRecord` 通过 `buildRuleEntry` / `buildNatEntry` 重建 entry，复制 Security/NAT 规则会丢掉模型未建模的字段（profile-setting、rule-type、log-start/end、HA 绑定、audit/group-tag 等）；经典克隆也走“编辑器重建”，会丢未显式建模字段。编辑已有规则时，原生 `mergeRuleEntry` / `mergeNatEntry` 会保留未建模字段，风险相对较小。

## 1. 证据索引与通用机制

### 1.1 真实 WebUI 证据文件（相对 `/tmp/webui93`）

| 页面 | 主要 Viewer / 表单证据 | 其它证据 |
| --- | --- | --- |
| Policies > Security | `js/pan/policies/SecurityPoliciesViewer.js:218-1116`（字段、7 页签、Default Rules 2 页签、注册见 `989-1116`） | `RulebaseViewer.js` 通用字段/工具栏；`policies-init.js` renderer；`php/policies/PoliciesHandler.php:33-80` |
| Policies > NAT | `js/pan/policies/NATPoliciesViewer.js:197-994`（3 个主编辑页签 + HA/Target、Dynamic NAT 联动、注册 `988-994`） | `RulebaseViewer.js`；`PoliciesDirect.php:543-680` |
| Policies > QoS | `js/pan/policies/QoSPoliciesViewer.js:143-389`（7 个配置页签 + Target、DSCP/ToS 网格、注册 `288-295`） | `RulebaseViewer.js` |
| Policies > PBF | `js/pan/policies/PBFPoliciesViewer.js:140-269`（字段/页签、注册 `262-269`）；`RulebaseViewer.js:2140-2350,3258-3316`；`policies-init.js:7069-7152` | `PoliciesDirect.php`（PBF 删除/克隆 1216、1397 附近） |
| Policies > Decryption | `js/pan/policies/SslDecryptionPoliciesViewer.js:36-594`（构造的 fields、联动、注册 `573-586`） | `RulebaseViewer.js` |
| Policies > Tunnel Inspection | `js/pan/policies/TunnelInspectionPoliciesViewer.js:134-580`（嵌套页签、确认提示 `491-553`、注册 `568-580`） | `RulebaseViewer.js` |
| Policies > Application Override | `js/pan/policies/AppOverridePoliciesViewer.js:133-218`（注册 `211-216`） | `RulebaseViewer.js` |
| Policies > Authentication | `js/pan/policies/CaptivePortalPoliciesViewer.js:70-436`（特殊写回逻辑 `75-86`、注册 `430-436`） | `RulebaseViewer.js` |
| Policies > DoS Protection | `js/pan/policies/DoSProtectionPoliciesViewer.js:127-280`（profile 类型联动、注册 `274-280`） | `RulebaseViewer.js` |
| Policies > SD-WAN | `js/pan/policies/SDWANPoliciesViewer.js:155-572`（PBF 风格字段、互斥联动、注册 `477-488`） | `RulebaseViewer.js` |
| 公共字段/列表/工具栏 | `js/pan/policies/RulebaseViewer.js:875-1910`（General/Source/Destination/Service/Log/Schedule/Common）、`:3258-3380`（列）、`:3540-4200`（list actions、row class、move 等） | `js/pan/policies/policies-init.js` |
| schema | `php/misc/namedschema/PA-VM,single-vsys-mode.javascript`（`Pan._schema`，包含完整 memberof/default/enum） | 已提取对照，未改动原文件 |
| 保存/XPath | `php/policies/PoliciesDirect.php:421-690`（get/set/add/delete/dgOverride）、`php/policies/PoliciesHandler.php:28-82` | — |

本仓库已有审计交叉参考：`docs/webui-graphical-pages.md` 的“policies”逐页笔记、`docs/classic-webui-status.md` 的 9 个策略页状态。本报告以真实 WebUI 源码逐项复核，并对 PBF 和 Default Rules 做了额外展开。

### 1.2 规则位置与 XPath

真实 WebUI 的名称/列/标题会随 `position` 变化：`main`、`pre`、`post`、`default-security-rule`；Panorama 下还可选 shared / device-group / panorama-pushed。`PoliciesHandler::rulebasePrefix`（`PoliciesHandler.php:33-79`）给出：

| 位置 | 普通规则（`<type>`） | Security Default Rules |
| --- | --- | --- |
| 防火墙 vsys main | `/config/devices/entry[@name='localhost.localdomain']/vsys/entry[@name='<vsys>']/rulebase/<type>/rules` | `/config/devices/entry[@name='localhost.localdomain']/vsys/entry[@name='<vsys>']/rulebase/default-security-rules/rules` |
| shared main | `/config/shared/rulebase/<type>/rules` | `/config/shared/post-rulebase/default-security-rules/rules` |
| vsys pre/post（Panorama 管理 vsys） | `.../vsys/entry[@name='<vsys>']/pre-rulebase/<type>/rules` / `post-rulebase/...` | `.../vsys/entry[@name='<vsys>']/post-rulebase/default-security-rules/rules` |
| device-group pre/post | `.../device-group/entry[@name='<dg>']/pre-rulebase/<type>/rules` / `post-rulebase/...`（经 `Xml::*Prefix` 拼接） | 同左，路径为 `/post-rulebase/default-security-rules/rules` |
| Panorama pushed | `.../vsys/entry[@name='<vsys>']/<position>-rulebase/...`（`Xml::cmsPushedPrefix`） | 同上 |

10 个页面对应的 `<type>` 依次为：`security`、`nat`、`qos`、`pbf`、`decryption`、`tunnel-inspect`、`application-override`、`authentication`、`dos`、`sdwan`。Security 的第二个 scope 即 `default-security-rules`。

真实页面菜单注册（各 Viewer 末尾的 `Pan.reg`）显示：

| 页面 | Main | Pre Rules | Post Rules | Preview | Review | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| Security | 是 | 是 | 是 | 是 | 是 | 另有 `Default Rules`（`SecurityPoliciesViewer.js:1097`）与运营视图 |
| NAT | 是 | 是 | 是 | 是 | 否 | — |
| QoS | 是 | 是 | 是 | 是 | 是 | — |
| PBF | 是 | 是 | 是 | 是 | 是 | — |
| Decryption | 是 | 是 | 是 | 是 | 否 | — |
| Tunnel Inspection | 是 | 是 | 是 | 是 | 否 | — |
| Application Override | 是 | 是 | 是 | 是 | 否 | — |
| Authentication | 是 | 是 | 是 | 是 | 否 | — |
| DoS Protection | 是 | 是 | 是 | 是 | 否 | — |
| SD-WAN | 是 | 是 | 是 | 是 | 是 | — |

**仓库当前没有覆盖**：上述任何页面的 Pre Rules / Post Rules、Preview、Review 位置；也没有 Security 的 `Rules Without App Controls`、`New App Viewer`、`Unused Apps`、`Log Forwarding for Security Services` 等运营视图。`webui-config-pages.json` 的 scope 都只指向 `rulebase/<type>/rules`（Security 另加 default-security-rules），不包含 shared / device-group / pre / post / panorama。若设备是单 vsys 防火墙且只使用 main 规则，这不是立即阻塞；但只要使用 Panorama 或 shared/pre/post 策略，当前原生/经典都无法定位对应节点。

### 1.3 通用规则字段、列表动作和编辑弹窗

真实 Viewers 的通用部分（`RulebaseViewer.js`）提供以下行为，这些行为是各页共有的：

- **Policy Optimizer 侧栏**：Rule Usage 的 Unused/30 天/90 天计数与点击筛选已在经典页实现；顶部新建应用/无应用控制/未使用应用/日志转发项仍为统计展示；Tag Browser 已实现规则标签计数（含 none）与点击筛选，对象标签浏览仍为子集。
- **列表工具栏**：Add、Delete、Clone、Enable/Disable、Move（Top/Up/Down/Bottom、Move To Position）、Combined Rules、Export、Default View、Rulebase by Tags、Rulebase by Groups、Highlight Unused Rules、Reset Rule Hit Counter（权限允许时）等。列表支持按选择行添加，新增时插入到所选规则之后（`addRecord` 传 `afterRule`，`PoliciesDirect::addPolicies` 再用 `afterRule` 执行 Move）。
- **General 字段**：Name、Description、Tags、Group Rules By Tag (`group-tag`)、Audit Comment（属性 `audit-comment`）、Audit Comment Archive、Target（Panorama，`$.target`）。`disabled` 的实际表单项未出现在各 Viewer 的 `fields` 中，真实 WebUI 主要通过列表工具栏 Enable/Disable 切换；当前原生/经典把 `disabled` 放进编辑弹窗，是行为差异但不是功能冲突。
- **通用编辑页签**：各页 Field 定义用 `TabBuilder` 生成；字段可见性/可用性由 Viewer 的 association/saveMap 决定（见各页）。
- **对象选择器**：Source/Destination Zone、Address、Source User、Application、Service、URL Category、Schedule、Log Forwarding、各类 Profile 均通过 completion/menu action 从配置树或预定义库加载，不是自由文本。通用字段里的 `memberof` 会按 vsys/shared/predefined 合并。
- **保存**：`PoliciesDirect::setPolicies` 对编辑/保存传入 `type`、`position`、`subpath` 与 XML；`PoliciesDirect::addPolicies` 负责 Add；Move 通过 `movePolicies`；删除/克隆按类型调用专用函数（如 `deletePBFPolicies` / `clonePBFPolicies`）。名字变更时会返回 refresh。
- **一个容易漏掉的跨节点行为**：`PoliciesDirect::setPolicies` 在 `subpath === 'from'` 且 data 内含 `<to>` 时，会把数据拆成 from 与 to 两次保存（`PoliciesDirect.php:573-597`）。所以 Source 页签的保存可能同时写 Destination Zone；PBF 没有 `to`，此逻辑对 PBF 不生效。
- **字段默认值**：以 schema 的 `default` 为准，Viewer 在新建时还会做 UI 默认（如 Security 的 profile group 默认、Log Forwarding 默认 profile、Authentication 的 service-http）。schema 无默认但 Viewer 提供默认的，要在专用页中显式处理，不能只依赖 schema。

### 1.4 引用来源与过滤规则（schema `memberof` 汇总）

这是“选项逻辑”的核心。当前通用页只展示 schema 字段，没有按下面过滤；专用页多为自由文本或只加载部分对象。

| 选项 | 真实来源/过滤（11.1.4 schema） | 说明 |
| --- | --- | --- |
| Source/Destination Zone（Security、QoS、Decryption、Tunnel、App Override、Authentication） | 当前 vsys 全部 `/zone/entry`；默认 `any`（Security/QoS/Decryption/Tunnel/App Override/Auth） | 可写 `any` 或 zone 名 |
| NAT from/to Zone | 仅 `network/layer3`、`network/virtual-wire`、`network/external`；from 默认 `any`，**to 不可为 any** | NAT 目的区域必须真实区域 |
| PBF `from` | 仅 `network/layer3`、`network/external` 的 zone；或 layer3 接口（ethernet/aggregate/cellular 的 layer3 成员，vlan/tunnel/loopback） | schema 无 `any` enum；实际用空 `<zone/>` / 空 `<interface/>` 表示 any |
| DoS `from`/`to` | zone 为全部 zone（to 额外允许 `multicast`）；interface 为 layer3/virtual-wire/layer2/sdwan 等更广的接口集合 | `from`/`to` 是 zone 或 interface 的 choice |
| SD-WAN `from`/`to` | 仅 `network/layer3` zone；默认 `any` | SD-WAN 规则只能匹配 L3 zone |
| PBF `source` / `destination` | 单播 address（非 ip-wildcard）、address-group、external-list（ip/predefined-ip）、predefined ip-block；PBF 不含 Region | 通用安全向 Address 来源更广（含 Region，DoS/NPB 也含 Region） |
| Address（Security/NAT/QoS/Decryption/Tunnel/App Override/Auth） | address（非 ip-wildcard）、address-group、external-list（ip/predefined-ip/imsi/imei 视字段）、predefined ip-block，部分类型（Authentication/DoS/NPB）含 Region | 默认 `any`；PBF/OoS 等是否含 Region 由各自 schema 决定 |
| Source User | local-user-database/user、user-group、dynamic-user-group；默认 `any`，另有 `pre-logon`、`known-user`、`unknown` | 老版本“any user”枚举依旧存在 |
| Source HIP / Destination HIP | device-object、HIP profile（source-hip）；destination-hip 仅 device-object；默认 `any` | Sec/Sec默认规则/Auth/Decryption/DoS 等支持；PBF 不暴露 HIP |
| Source IMSI/IMEI/Network Slice | external-list（imsi/imei）；slice 为 NSSAI ST 枚举；仅 Security 且 GTP 开启时显示 | 原生/经典均未覆盖 |
| Application | 预定义 application/application-group/application-filter/application-container + shared/vsys 自定义/组/过滤器；默认 `any`；Security 另受 app 依赖/usage 相关 UI 影响 | Tunnel Inspection 例外：固定 `gre`/`gtp`/`ipsec`/`vxlan` |
| Service | 预定义 service/service-group + shared/vsys service/service-group；Security 默认 `application-default`；Authentication 默认 `service-http`；PBF 默认 `any` | Tunnel Inspection 没有 service 字段 |
| URL Category | 预定义 BigCloud/PAN/custom、external-list (url/predefined-url) + vsys custom-url-category；默认 `any` | Authentication 在 Bypass 时只允许 `2-custom`（`CaptivePortalPoliciesViewer.js:353-365`） |
| Schedule | vsys `/schedule/entry`；无默认（空=any） | 通用新建不会自动写 any |
| Log Forwarding | shared/predefined/vsys `/log-settings/profiles`；Security/Decryption/Tunnel Monitor 等用 | 新建可能默认选择 `default` profile |
| Security Profiles | predefined/shared/vsys：virus、spyware、vulnerability（默认 `default`）、url-filtering、file-blocking、data-filtering、wildfire-analysis、gtp、sctp；或 profile-group | Group 与 profiles 二选一（`profile-setting` union） |
| Decryption Profile | predefined/shared/vsys `/profiles/decryption` | — |
| Authentication Enforcement | vsys/shared/predefined `/authentication-object`；认证策略在 `bypass-web-proxy-authentication=yes` 时会被真实 WebUI 清空 | 真实 UI 要求非空 |
| DoS Profile | `/profiles/dos-protection/entry[type='aggregate']` 或 `[type='classified']` | 选择 profile 时会联动设置 profile 类型（`DoSProtectionPoliciesViewer.js:139-169`） |
| Monitor Profile（PBF） | `network/profiles/monitor-profile` | 仅网络配置文件，不是对象库 |
| SD-WAN Profiles | sdwan-path-quality、sdwan-saas-quality、sdwan-error-correction、sdwan-traffic-distribution | SaaS Quality 与 Error Correction 互斥 |

### 1.5 当前实现总矩阵

| 页面 id | 真实类型 | 原生 | 经典 |
| --- | --- | --- | --- |
| `policies/security-rulebase` | security + default-security-rules | 专用：`SecurityRulesPage`（Security/Default Rules 标签）、`SecurityPoliciesPage`、`RuleForm`、`DefaultSecurityRulesPage` | 专用：`ClassicSecurityPolicyPage`；Default Rules 只读合成 |
| `policies/nat-rulebase` | nat | 专用：`NatPoliciesPage`、`NatForm` | 专用：`ClassicNatPolicyPage` |
| `policies/qos-rulebase` | qos | 通用 | 专用：`ClassicQosPolicyPage` |
| `policies/pbf-rulebase` | pbf | **通用（无专用页）** | 专用：`ClassicPbfPolicyPage` |
| `policies/ssl-decryption-rulebase` | decryption | 通用 | 专用：`ClassicDecryptionPolicyPage` |
| `policies/tunnel-inspect-rulebase` | tunnel-inspect | 通用 | 专用：`ClassicTunnelInspectionPage` |
| `policies/application-override-rulebase` | application-override | 通用 | 专用：`ClassicApplicationOverridePage` |
| `policies/authentication-rulebase` | authentication | 通用 | 专用：`ClassicAuthenticationPolicyPage` |
| `policies/dos-rulebase` | dos | 通用 | 专用：`ClassicDosProtectionPage` |
| `policies/sdwan-rulebase` | sdwan | 通用 | **通用（无专用页）** |

通用页实现证据：`src/renderer/src/pages/WebUiConfigPage.tsx:139-170`（只有 Security/NAT 专用分支）、`WebUiScopeEditor.tsx`（Add/Delete/Clone/Enable-Disable、搜索、schema 表单、无 Move）、`ConfigSchemaPage.tsx`（choice/union/array 通用编辑）。经典通用：`ClassicWebUiConfigPage.tsx:74-97`（SD-WAN 不在专用集合）、`ClassicGenericWebUiPage.tsx` + `WebUiScopeEditor classic`。

## 2. 逐页审计

### 2.1 Policies > Security（含 Default Rules）

- 页面/路由/schema：`policies/security-rulebase` → route `webui:policies/security-rulebase`；scope 1 `devices.entry.vsys.entry.rulebase.security.rules`，scope 2 `devices.entry.vsys.entry.rulebase.default-security-rules.rules`。
- 真实 WebUI 证据：`SecurityPoliciesViewer.js:218-1116`；通用字段 `RulebaseViewer.js:875-1910`；schema `.../rulebase/security/rules/entry`、`.../rulebase/default-security-rules/rules/entry`；`PoliciesDirect.php:509-680`；`PoliciesHandler.php:33-79`。
- XPath：见 1.2；真实页面还有 `/Pre Rules`、`/Post Rules`、`/Preview`、`/Review` 注册，Security 的 Default Rules 注册在 `SecurityPoliciesViewer.js:1097`。
- 编辑弹窗：Security 1080px，主规则页签为 General / Source / Destination / Application / Service & URL Category / Actions / Target（另有 Usage 面板）；Default Rules 是独立的 2 页签表单 General / Actions。见 `SecurityPoliciesViewer.js:327-346,769-900`。

**字段/选项逻辑**

| 组 | 字段/取值 | 默认与动态 |
| --- | --- | --- |
| General | Name、Description、Rule Type `universal`/`intrazone`/`interzone`、Tags、Group Rules By Tag、Audit Comment、Audit Comment Archive | Rule Type 默认 `universal`。选择 `intrazone` 时隐藏 Destination Zone，保存时 `to = from`（`to.member` 的 `saveMap`，`SecurityPoliciesViewer.js:819-831`）。规则名 `intrazone-default`/`interzone-default` 只能在 Default Rules 位置使用；普通规则会校验非法名称（`SecurityPoliciesViewer.js:848-860`） |
| Source | Source Zone、Source Address + Negate、Source User、Source Device (HIP)、Source Subscriber/Equipment/Network Slice（仅 GTP） | Zone/Address/User/HIP 默认 `any`；GTP 三字段仅在 `CONTEXT.isGTPEnabled` 时显示（`SecurityPoliciesViewer.js:218-270,395-520`） |
| Destination | Destination Zone、Destination Address + Negate、Destination Device (HIP) | 默认 `any`；`intrazone` 隐藏目标 Zone |
| Application / Service | Application、Service、URL Category | Application 默认 `any`；Service 默认 `application-default`；URL Category 默认 `any`。应用/服务/类别来自预定义+自定义库 |
| Actions | Action `allow`/`deny`/`drop`/`reset-client`/`reset-server`/`reset-both`；Send ICMP Unreachable；Log at Session Start（默认 no）、Log at Session End（默认 yes）、Log Forwarding、Schedule、QoS Marking（IP DSCP / IP Precedence）、Disable Server Response Inspection；Profile Setting | Action 默认 `allow`。ICMP Unreachable 仅在 drop / reset-* 时显示；allow / deny 时隐藏并清为 false（`SecurityPoliciesViewer.js:228-262`）。QoS Marking 是 ip-dscp 与 ip-precedence 的 union；Profile Setting 是 Group Profile 或 profiles（virus/spyware/vulnerability/url-filtering/file-blocking/data-filtering/wildfire-analysis/gtp/sctp），选择 group 时 `profile-setting=group`。Log Forwarding 新建时可能预选默认 profile |
| Target / Usage | Target（Panorama）、Rule Usage/Hit Count/Last Hit/First Hit/Apps Seen/Days with No New Apps | 仅 CMS/权限/运营 API 提供；`PoliciesDirect.getPoliciesByUsage` / `getPoliciesByAppsSeen` 是真实来源 |

**保存/联动重点**

- `intrazone` 规则的 `to` 不独立保存，`to = from`；`intrazone` 规则名与默认规则名有互斥校验。
- 保存 `profile-setting` 时 group 与 profiles 二选一；Group Profile 有默认 profile-group 并可联动切换 profile 类型。
- `setPolicies` 的 Source 保存可以原子地同时写 Destination Zone（`PoliciesDirect.php:573-597`）；app 侧没有任何页实现这一专属逻辑。
- `log-start`/`log-end` 在真实表单中通过 `alwaysWriteField` 写入 yes/no（`SecurityPoliciesViewer.js:264-283`），不是只在 yes 时写；当前原生/经典都没有这两个字段。
- Default Rules：内建 `intrazone-default`、`interzone-default` 的 name/rule-type/description 被隐藏/锁定，但 General 仍显示 Tags、Group Rules By Tag、Audit Comment；Actions 显示 Profile、Log Setting、Action、ICMP；真实 Default Rules 工具栏没有 Add（`SecurityPoliciesViewer.js:775-900,1097-1116`）。

**当前原生实现**

- `SecurityRulesPage.tsx` 顶部两个标签：Security Policies（`SecurityPoliciesPage embedded`）与 Default Rules（`DefaultSecurityRulesPage`）。路由 `webui:policies/security-rulebase` 会进入此页；旧 `policies` 路由只进 `SecurityPoliciesPage`，没有 Default Rules 标签（`App.tsx:882-884`）。
- `RuleForm.tsx` 支持 Name、Action、Description、Source/Destination Zone、Source/Destination Address、Application、Service、Tags、Source User、URL Category、Log Setting、Schedule、Disabled、Negate Source/Destination。不支持的 Security 字段：Rule Type、Profile Setting 编辑、Log at Session Start/End、Send ICMP Unreachable、Disable Server Response Inspection、QoS Marking、Source/Destination HIP、Source IMSI/IMEI/Slice、Group Rules By Tag、Audit Comment、Target。动作选项还缺 `reset-both`（`RULE_ACTION_OPTIONS` 只有 5 个值，真实 schema 有 6 个；经典页有 6 个）。
- 列表只有 `#`、名称、区域、源→目的、应用/服务、动作、状态、操作；缺 Tags、Type、User、Device、Profile、Options、规则 Usage、Target、Description 列。没有 Default View / Group / Tag 视图、没有审计/组合规则、没有 Move To Position；Add 总是末尾，不支持“插入到选中规则之后”。
- 没有 Pre/Post/Preview/Review；没有运营视图。
- `DefaultSecurityRulesPage` 只合成/编辑 `intrazone-default`、`interzone-default` 两条，支持 Action、Log at Session Start/End、Log Setting、ICMP Unreachable，Profile 只读保留；缺 Tags、Group Rules By Tag、Audit Comment、Profile Setting 编辑；缺 shared/post-rulebase 的 Panorama/共享位置；内置规则之外不能新增（与真实 Default Rules 无 Add 一致）。保存用原始 entry 的 clone/edit，未建模字段会保留。
- 编辑已有规则时 `mergeRuleEntry` 会保留 `profile-setting`、`rule-type`、`log-start/end` 等未建模键；但 `duplicate` 使用 `{...rule, name}` 后走 `createRecord` / `buildRuleEntry`，会丢这些键（`src/main/panosMappers.ts:363-391`，`SecurityPoliciesPage.tsx` duplicate 逻辑）。复制默认/安全规则必须改为“克隆原始 XML entry”或先读原始 entry 合并。
- 原生 `RuleForm` 保存时 `updateRecord` 走 `mergeRuleEntry`，未建模字段不会被删除；但 RuleForm 不显示 Profile 时用户无法修改，只能保留。

**当前经典实现**

- `ClassicSecurityPolicyPage.tsx` 是专用页，编辑弹窗 6 页签（General / Source / Destination / Application / Service / Actions），支持 Rule Type、Tags、Description、Source/Destination Zone+Address+Negate、Source/Destination User+Device、Application、Service、URL Category、Action（含 reset-both）、Log Setting、Schedule、Disabled。缺 Profile Setting 编辑（只显示摘要并保留原值）、Log at Session Start/End、ICMP Unreachable、Disable Server Response Inspection、QoS Marking、GTP 字段、Group Rules By Tag、Audit Comment、Target；缺 Pre/Post/Usage/运营视图。
- 经典列表把 `intrazone-default`/`interzone-default` 合成只读行（`readRule(entry, true, ...)` 并标记 `isDefault`）；`openEdit` 对 `row.isDefault` 直接 return，**经典模式无法编辑 Default Rules**。这与真实页面和原生 Default Rules 页存在明显差距。
- 经典克隆同原生一样走 `toEditor` + `entry:null` 再重建，未建模的 `profile-setting`、log flags、group/audit 等会丢。

**设备实测补充**

- `group-tag` 必须引用已定义的标签对象；自由文本会被设备拒绝（`group-tag '...' is not a valid reference`）。

**改造建议**

- P0：为 Security 抽共享“规则编辑弹窗”与“选项注册表”复用；补齐 Rule Type/Intrazone 联动、Profile Setting、log-start/end、ICMP、Disable Server Response Inspection、QoS Marking、HIP/GTP、Group/Audit；动作增加 `reset-both`。
- P0：修复 Security 复制/克隆，保留原始 entry 的所有字段；用原始 entry clone 后再改名，而不是用模型重建。
- P1：Default Rules 改为可编辑（至少 Tags/Group/Audit/Profile），并把 shared/post-rulebase 位置纳入 scope 或明确限制为单 vsys。
- P1：补 Pre/Post/Preview/Review 与规则插入位置/移动菜单；把 Usage/App Seen/Unused App 标记为运营视图单独实现。
- P2：补 Target/Panorama、审计注释归档、Rulebase by Tag/Group 视图。

### 2.2 Policies > NAT

- 页面/路由/schema：`policies/nat-rulebase` → `webui:policies/nat-rulebase`；`devices.entry.vsys.entry.rulebase.nat.rules`。
- 真实证据：`NATPoliciesViewer.js:197-994`（字段/联动、注册 `988-991`）；schema `.../nat/rules/entry`；`PoliciesDirect.php:543-680`。
- 编辑弹窗：NAT 800px，主页签 General / Original Packet / Translated Packet / HA / Target（`NATPoliciesViewer.js:801-930` 附近；`NAT` 文档中的“3 页签”仅概括了主配置，HA/Target 仍在真实 Viewer 中）。

**字段/选项逻辑**

| 组 | 字段/取值 | 默认与动态 |
| --- | --- | --- |
| General | Name、Description、Tags、Group Rules By Tag、NAT Type `ipv4`/`nat64`/`nptv6`、Audit Comment/Archive | NAT Type 默认 `ipv4`。`nptv6` 禁用 Dynamic IP and Port / Persistent Dynamic IP and Port / Dynamic IP，并隐藏 dynamic-ip 的 translated-address、禁用 destination translated-port、fallback；DNS Rewrite 仅 `ipv4` 可用（`NATPoliciesViewer.js:220-259,700-820`） |
| Original Packet | Source Zone、Destination Zone、Destination Interface、Service、Source Address、Destination Address | from 默认 `any`；to **无 any 默认且不可选 any**；to-interface 默认 `any`；service 默认 `any`；source/destination 默认 `any`。Zone 只能来自 layer3/virtual-wire/external 区；Service 走 service/service-group 选择 |
| Source Translation | None / Dynamic IP And Port / Persistent Dynamic IP And Port / Dynamic IP / Static IP；Dynamic 类型 Address Type = Address 或 Interface | Dynamic IP and Port 与 Persistent DIPP 可选 translated-address（address/address-group）或 interface-address（interface + ip/floating-ip，ip choice 由接口多地址计数决定可用性）；Dynamic IP 有 translated-address、optional fallback（translated-address 或 interface-address）；Static IP 有 translated-address、bi-directional yes/no 默认 no。NPTv6 时 Dynamic 分支被禁用 |
| Destination Translation | Static IP: translated-address、translated-port、Enable DNS Rewrite + Direction `reverse`（默认）/`forward`；Dynamic IP (with session distribution): translated-address、translated-port、distribution `round-robin`（默认）/`source-ip-hash`/`ip-modulo`/`ip-hash`/`least-sessions` | DNS Rewrite 仅 IPv4，post-save 通过 saveMap 只在 ipv4 时写 `dns-rewrite`；动态目的转换的 distribution 有默认。`destination-translation` 与 `dynamic-destination-translation` 是 union 分支 |
| HA / Target | Active/Active HA Binding `primary`/`both`/`0`/`1`（默认 `primary`）、Target | HA 仅 HA Active-Active 时可用；Target 仅 CMS |

**保存/联动重点**

- NAT 写入必须保证 `to` 非 empty/any；`from`/`to` 是 zone 引用，不是 address。
- Dynamic 类型选择 Address 时会切换 `choice` 并影响 translated-address/interface-address 子节点；源转换与目的转换可以同时存在；Static IP 的 `bi-directional` 默认 `no`，真实 UI 始终写 yes/no。
- `source-translation` 的选择与 `nat-type`、interface 动态地址数量联动；`destination-translation`/`dynamic-destination-translation` 是互斥 union，当前通用 schema 页不保证按真实 UI 隐藏互斥分支。

**当前原生实现**

- 专用 `NatPoliciesPage.tsx` + `NatForm.tsx`；列表支持搜索、名称/类型、区域、源→目的、服务、源/目的转换摘要、状态、上移/下移、启用/停用、复制、编辑、删除。
- 支持：Name、Service、Description、Source/Destination Zone、Source/Destination Address、to-interface（文本）、Translation Type（none / dynamic-ip-and-port / dynamic-ip / static-ip）、Address/Interface 模式、interface 名称、translated address（列表）、static bi-directional、destination translation（仅 Static IP address/port）、Tags、Disabled。
- 缺：NAT Type（nat64/nptv6）、Persistent DIPP、Dynamic IP fallback、DNS Rewrite、Dynamic Destination Translation（+ Session Distribution）、interface-address 的 ip/floating-ip 高级选择/IPv6、Active/Active HA Binding、Group Rules By Tag、Audit Comment、Target；服务选择是文本（不是 service/service-group 注册表）；to-interface 是自由文本。原生 `mergeNatEntry` 在编辑时保留未建模的 `nat-type`、`dynamic-destination-translation` 等，但新建/复制不会设置它们（复制走 build）。
- 列表缺 Destination Interface、Tags、Type 等列；没有“插入到选中规则之后”或真实 Move 菜单；没有 Pre/Post/Preview。

**当前经典实现**

- 专用 `ClassicNatPolicyPage.tsx`，弹窗 3 页签 General / Original Packet / Translated Packet；列表有 Add/Delete/Clone/Enable/Disable/Move Up/Down/PDF-CSV。
- 支持 NAT Type（ipv4/nat64/nptv6）、Source/Destination Zone、Destination Interface、Service、Address、Source Translation 的 None/DIPP/Persistent DIPP/Dynamic IP/Static IP（interface/address 模式）、Static bi-directional、Destination Translation 仅 Static IP、Tags、Description、Disabled。缺 Dynamic Destination Translation、DNS Rewrite、Dynamic IP fallback、interface-address 的 IPv6/floating-ip 细分、HA/Target、Group/Audit、Pre/Post/Review；to-interface 仍为文本/自由选项；`to` 只取单值但真实 schema 支持 array（单条 NAT 通常单值，需按设备校验）。
- 经典 `applyNat` 会删除并重建 `destination-translation`；若用户不编辑目的转换，已有 DNS rewrite 可能在保存时被丢弃。编辑 `dynamic-destination-translation` 不在该页范围内但重建逻辑只显式删 `source-translation`/`destination-translation`，动态分支会保留；需在实现上明确“未提交，保留原值”。

**改造建议**

- P0：把 NAT 的选项注册表补齐（zone 过滤、interface 过滤、service/service-group、address/address-group），并补 NAT Type、Persistent DIPP、Dynamic IP fallback、DNS Rewrite、Dynamic Destination Translation 与 HA Binding。
- P0：编辑时采用原始 entry 的 patch/merge，禁止重建时丢弃 DNS rewrite、dynamic destination、audit/group 等未知字段；复制时保留原始 entry。
- P1：增加 NAT 列表的 Destination Interface、Tags、Type、Rule Usage 列，补 Pre/Post/Preview 和 Move 菜单；将 to-interface 从文本改为按接口注册表选择。
- P1：将“目的区域不能 any”作为表单级校验并保留（当前原生 `NatForm` 有校验，经典也有）。

### 2.3 Policies > QoS

- 页面/路由/schema：`policies/qos-rulebase` → `webui:policies/qos-rulebase`；`devices.entry.vsys.entry.rulebase.qos.rules`。
- 真实证据：`QoSPoliciesViewer.js:143-389`（字段/页签、注册 `288-295`）；schema `.../qos/rules/entry`；`PoliciesDirect.php:543-680`。
- 编辑弹窗：QoS 800px；页签 General / Source / Destination / Application / Service & URL Category / DSCP/ToS / Other Settings，另含 Target（仅 CMS；`QoSPoliciesViewer.js:143-235`）。

**字段/选项逻辑**

| 组 | 字段/取值 | 默认与动态 |
| --- | --- | --- |
| General | Name、Description、Tags、Group Rules By Tag、Audit Comment | 与通用规则一致 |
| Source | Source Zone、Source Address + Negate / Source User / Source Device；QoS 的 Source 页签含 Zone、Address、User、Device | Zone/Address/User/Device 默认 `any`；Zone 来源为全部 zone |
| Destination | Destination Zone、Destination Address + Negate、Destination Device | 默认 `any` |
| Application / Service | Application、Service、URL Category | 默认 any |
| DSCP/ToS | `dscp-tos` union：Any（默认）或 codepoints。codepoint entry 有 Name、Type（ef / af / cs / tos / custom）、Value。ef=101110；af11-af43；cs0-cs7；tos 为 3-bit 优先级；custom 为 6-bit 二进制。Other Settings 中 Class 1–8、Schedule | 默认 any。Class 在 schema 中必填且无 default；当前经典/原生新建若给 `1` 需与设备默认核对。DSCP/ToS 的 codepoint 名称/类型/二进制由 grid 编辑器创建 |
| Other/Target | Class、Schedule；Target | Class 1–8；Schedule 为空=any；Target 仅 CMS |

**保存/联动重点**

- `dscp-tos` 不是简单字符串：`codepoints/entry` 有 `@name`，其 choice 下挂 `ef`/`af`/`cs`/`tos`/`custom`；QoS 列表的 DSCP 列读取 union 结构。真实 UI 的 `codepoints.entry.*.choice` 用 grid editor。
- 当前原生/经典都不支持 ToS 或 custom codepoint（经典只支持 ef/af/cs；文档已注明）；这会让新建或编辑只能表达部分 QoS 分类。
- 规则顺序/Pre/Post/Review 与 Security 共用同一 Move/位置机制；QoS 页面有 Review 注册，仓库未实现。

**当前原生实现**

- `WebUiConfigPage` 无专用分支 → `GenericWebUiConfigPage` → `WebUiScopeEditor`。schema 字段大体可编辑（含 `dscp-tos` union），但没有真实页签/字段顺序、DSCP grid 编辑器、ToS/custom 专用校验、Group/Audit、Target、Pre/Post、Review、Usage、Move。列表为“名称/配置摘要 + schema 派生列”，不是真实 QoS 列。
- 通用页没有 rule usage，也没有规则顺序操作；对依赖规则的 QoS 影响很大。

**当前经典实现**

- 专用 `ClassicQosPolicyPage.tsx`，7 页签 General / Source / Destination / Application / Service / DSCP / Other；支持 DSCP any 或 ef/af/cs 标准 codepoint、Class 1–8、Schedule、Disabled、Tags/Description、Negate、Zone/Address/User/Device/Application/Service/Category；有 Add/Delete/Clone/Enable/Disable/Move Up/Down、PDF/CSV。
- 缺 ToS/custom codepoint、Group/Audit、Target、Pre/Post/Review、Usage、真实 “Other Settings” 中除 Class/Schedule 外的隐式项；列表缺规则 Usage/描述列，DSCP 列仅摘要；没有真正的 Move 菜单/插入位置。
- 经典页读取/保留未建模字段（编辑时 `entry` clone 后只替换字段），但克隆时 `entry:null` 会丢这些字段。

**改造建议**

- P0：把 QoS 提升为专用页，复用“规则弹窗 + 选项注册表”；优先补 DSCP/ToS 完整 codepoint 类型（含 ToS/custom）和 Class 1–8 默认值。
- P1：补 Group/Audit、Pre/Post/Review、Move/插入位置、Rule Usage 列；与 Security 共享排序/列表组件。
- P2：验证 QoS 的规则排序/Review 在采集策略语义中的作用，纳入运营视图。

### 2.4 Policies > Policy Based Forwarding（PBF）

- 页面/路由/schema：`policies/pbf-rulebase` → `webui:policies/pbf-rulebase`；`devices.entry.vsys.entry.rulebase.pbf.rules`。
- 真实证据：`PBFPoliciesViewer.js:140-269`；`RulebaseViewer.js:2140-2350`（PBF 专用 next-hop/monitor/HA/target 字段）、`:3258-3316`（PBF 列）、`:3290-3296`（对称返回列）；`policies-init.js:7069-7152`（PBF list renderers）；schema `.../pbf/rules/entry`；`PoliciesDirect.php`（`deletePBFPolicies` / `clonePBFPolicies` 1216/1397 附近）。
- 编辑弹窗：**700px，6 个页签** General / Source / Destination-Application-Service / Forwarding / HA / Target（`PBFPoliciesViewer.js:147-215`）。真实列表支持 Groups（`supportGroups: true`）。
- 真实列表结构：`# / Name / Location / Tags / Group / Source(Zone-Interface, Address, User) / Destination(Address) / Application / App-Action / Service / Action / Forwarding(Egress I/F, Next Hop, Virtual System, Enforce Symmetric Return) / Monitoring(Profile, Target, Disable If Unreachable) / Schedule / Active-Active / UUID / Target / Description / Rule Usage / Modified / Created`（列定义见 `PBFPoliciesViewer.js:215-245` 与 `RulebaseViewer.js:3258-3316`）。

**字段/选项逻辑（真实 11.1.4）**

| 组 | 字段/取值 | 默认、联动、引用 |
| --- | --- | --- |
| General | Name（最多 63，object-name 字符集）、Description（1024）、Tags、Group Rules By Tag、Audit Comment/Archive | 名称唯一；`disabled` 不在真实编辑弹窗中，由列表 Enable/Disable 开关（`RulebaseViewer.js` 列表 action） |
| Source | `$.from` choice：Zone 或 Interface；Source Address（含 Negate）；Source User | **PBF 只有源 Zone/Interface，没有 `to` / 目的 Zone**（schema 无 `to`）。Zone 仅 `network/layer3` 与 `network/external`；Interface 仅 layer3 接口（ethernet/aggregate/cellular 的 layer3 成员、vlan/tunnel/loopback）。Source Address 默认 `any`；Source User 默认 `any`。Zone/Interface 空分支表示 any |
| Destination / Application / Service | Destination Address（含 Negate）、Application、Service | Destination 默认 `any`；Application 默认 `any`（schema 允许 `any` 或应用/应用组/过滤器）；Service 默认 `any`。**没有 Destination Zone** |
| Forwarding | Action `forward` / `discard` / `no-pbf`；Forward: Egress Interface、Next Hop（IP 或 FQDN）；Monitor: Profile、Disable If Unreachable、Monitor IP；Enforce Symmetric Return + Next Hop Address List；Schedule | `action` 默认没有 schema default（真实新建通常为 Forward，需按设备/页面核对）。Egress Interface 只来自 layer3 接口。Next Hop 的 IP 分支是单播 `ipspec`/地址对象引用（schema `type: multiple`，真实 Viewer `singleLineLayout:false`）；FQDN 分支是 **FQDN address 对象引用**（`memberof` `/address/entry[fqdn]`，非任意字符串）。Monitor Profile 来自 `network/profiles/monitor-profile`；`monitor.ip-address` 单播；`disable-if-unreachable` 默认 no。对称返回 `enabled` 默认 no；`nexthop-address-list.entry@name` 是单播 IP（schema `type: ipspec`）。Schedule 空=any |
| HA | Active/Active HA Binding `both`/`0`/`1` | schema 默认 `both`；只有 HA Active-Active 时显示（`RulebaseViewer.js:2170-2185`）。当前原生通用页虽然有该 schema 字段，但没有条件显示；经典页完全未实现 |
| Target | Target（Panorama） | 仅 CMS；PBF Viewer `general-box` 之外有 target-box，当前原生/经典未覆盖 |

**PBF 保存结构**

真实 PBF 使用通用 `setPolicies`（`type=pbf`、`position=main`、`PoliciesDirect.php:543-603`），XPath 为 `/config/devices/entry[@name='localhost.localdomain']/vsys/entry[@name='<vsys>']/rulebase/pbf/rules`。典型 XML（示意，字段以 schema 为准）：

```xml
<entry name="pbf-example">
  <from><zone><!-- any 时为空；否则 <member>zone1</member> --></zone></from>
  <source><member>any</member></source>
  <source-user><member>any</member></source-user>
  <destination><member>any</member></destination>
  <application><member>any</member></application>
  <service><member>any</member></service>
  <action>
    <forward>
      <egress-interface>ethernet1/2</egress-interface>
      <nexthop>
        <ip-address>203.0.113.1</ip-address><!-- 或 <fqdn>fqdn-address-object</fqdn> -->
      </nexthop>
      <monitor>
        <profile>monitor-profile-name</profile>
        <disable-if-unreachable>yes</disable-if-unreachable>
        <ip-address>203.0.113.1</ip-address>
      </monitor>
    </forward>
  </action>
  <enforce-symmetric-return>
    <enabled>yes</enabled>
    <nexthop-address-list>
      <entry name="198.51.100.1"/>
    </nexthop-address-list>
  </enforce-symmetric-return>
  <schedule>business-hours</schedule>
  <description>...</description>
  <disabled>no</disabled>
  <group-tag>tag-group</group-tag>
</entry>
```

- Discard：`<action><discard/></action>`；No-PBF：`<action><no-pbf/></action>`，此时不保留 `forward` 子树。
- any 源 Zone 的真实写法是空 `<zone/>`（不是 `<member>any</member>`；schema 没有 any enum）。any 源 Interface 同理为空 `<interface/>`。经典页已针对此做了处理；通用原生页没有专门逻辑，用户若输入 `any` 可能被设备拒绝。
- Next Hop FQDN：`<fqdn>` 必须是 `/address/entry[fqdn]` 的对象名；Next Hop IP 可以写单播 IP 或单播地址对象（真实 UI 的 completion menu 提供 “Address” 动作，`RulebaseViewer.js:2218-2308`）。Monitor Profile 是 `Network/Network Profiles/Monitor` 对象，不是对象库自由字符串。
- 真实工具栏的 Enable/Disable 直接改 `disabled`；添加规则默认插入到所选规则之后（`afterRule`），支持 Top/Up/Down/Bottom/Move To Position。
- 真实 PBF 保存没有 `to` 相关拆分逻辑；但类型自身的 `from` 是 choice，不能用 `from/to` 两个普通数组覆盖。

**当前原生实现（关键缺口）**

- `WebUiConfigPage.tsx` **没有 PBF 分支**，`App.tsx` 也没有 PBF 旧路由；PBF 是 `GenericWebUiConfigPage` → `WebUiScopeEditor`。不是专用页。
- 通用页可能把 schema 字段全部渲染出来（包括 `from` 的 zone/interface、action choice、enforce-symmetric-return、active-active-device-binding、tags/description/group-tag），因此不能简单描述为“全部字段缺失”；但它**不具备真实 PBF 的选项逻辑**：
  1. 没有真实 6 页签结构、列表列和 Fields 顺序；PBF 的 “Destination/Application/Service” 组合页、Monitoring 列、HA 页签都不存在。
  2. 不实现 `from` 的 `zone`/`interface` 二选一 UI、空分支 any 序列化、zone 过滤到 layer3/external，以及“无目的 Zone”的约束。
  3. 不实现 Action=forward 时的 Egress/NextHop/Monitor 可见性，也不清理 discard/no-pbf 的 forward 子树（schema 层有 union，但无真实 save 规则）。
  4. 不提供 Next Hop IP/FQDN 选择器与 FQDN address 对象引用校验；不提供 Monitor Profile 对象选择；不处理 monitor.profile 在 monitor 存在时必填。
  5. 不提供 Enforce Symmetric Return 的 enable 集合与 IP 列表校验（真实 `entry@name` 是 IP），也没有其与 Forward 的联动。
  6. 不实现 Active/Active HA 条件显示，也不处理 HA binding 默认 `both`。
  7. 不实现 PBF 的 Move/插入到选中规则之后（通用页无 Move）、Pre/Post/Preview/Review、Rule Usage、Target/审计注释。
- 原生 PBF 保存走通用 `config set/edit`，`disabled`、tags、description 等可保存，但无法保证真实 WebUI 的校验/清理逻辑；列表摘要也无法呈现真实 PBF 语义。
- PBF 复制/克隆若用通用页的 clone，通常按 schema entry 进行（需专门验证）；当前没有 PBF 专用代码处理 FQDN/对象引用/空 zone。

**当前经典实现**

- 专用 `ClassicPbfPolicyPage.tsx`，700px 弹窗 4 页签 General / Source / Dest+App+Service / Forwarding；列表有 Add/Delete/Clone/Enable/Disable/Move Up/Down/PDF-CSV；字段覆盖：Name、Description、Tags、Disabled、Source Type zone/interface、Source Zone/Interface、Source Address、Source User、Negate、Destination Address、Negate、Application、Service、Action、Egress Interface、Next Hop（单一字符串，自动判断 IP/FQDN）、Monitor Profile（文本）、Disable if Unreachable、Monitor IP、Enforce Symmetric Return、Next Hop Address List、Schedule。
- 优点：处理了源 Zone any 的空 `<zone/>`；支持 symmetric return entry `@name`；Forward/Discard/No-PBF 写入对应分支；有基本校验（source/dest/app/service 非空、forward 必须有 egress）。
- 缺口：
  1. 缺 Group Rules By Tag、Audit Comment、HA Active-Active Binding、Panorama Target；缺真实 `general` 中 name/description 之外的组字段。
  2. FQDN 分支写原始字符串（`setLeaf(nexthop,'fqdn',...)`），未验证其是 FQDN address 对象；真实 UI 是对象引用。Next Hop 只允许单值，schema `ip-address` 为 multiple，需确认真实 UI 是否允许列表。
  3. Monitor Profile 是自由文本（未从 monitor-profile 注册表加载）；未强制 monitor 存在时 profile 必填；未提供对象创建入口。
  4. Source zone 建议来自全部 zone，未按 layer3/external 过滤；接口建议来自全部接口，未按 layer3 过滤。
  5. 真实编辑弹窗没有 `disabled` 复选框（由工具栏），经典页有；这不是数据错误，但行为不还原。
  6. 缺真实列表的 Location/Group/Type/Usage/Target/Description 等列；缺 Pre/Post/Preview/Review；缺真实 Move 菜单（Top/Bottom/Move To Position）、插入到选中规则之后；缺 Groups（Rulebase by Tags/Groups）。
  7. 没有对称返回启用时对 `monitor`/nexthop 的业务确认；没有真实 “Target” 概念。
- 经典编辑已有 PBF 时会 clone 原 entry，保留未建模字段；克隆时 `entry:null` 会丢 Group/Audit/HA/Target 等字段。

**改造建议**

- **P0（最高）**：新增专用原生 `PbfPoliciesPage`（或把 PBF 纳入统一策略页框架），按真实 WebUI 6 页签 + 列表列 + PBF 特有保存规则实现；这是本报告最高优先级缺口。
- **P0**：建立共享选项注册表与引用选择器：zone（按 PBF layer3/external 过滤）、interface（layer3 过滤）、address/address-group/external-list、source-user、application（含预定义+自定义）、service/service-group、monitor-profile、schedule、tags。Next Hop 选择器必须区分 IP 与 FQDN 地址对象。
- **P0**：将 PBF 的 Action/Forward/Monitor/Symmetric Return/HA 保存逻辑做成可测试的 builder：forward 仅在 forward 分支写 egress/nexthop/monitor；discard/no-pbf 清空 forward；any zone 用空 zone/interface；monitor.profile 必填校验；symmetric entry 必须是单播 IP；HA 默认 both。
- **P1**：补真实列表的 Move（Top/Up/Down/Bottom/Move To Position）、插入到选中之后、Pre/Post/Preview/Review、Rule Usage；将 Rulebase by Tags/Groups 作为运营视图。
- **P1**：同步升级经典 `ClassicPbfPolicyPage`：补 Group/Audit/HA/Target，FQDN 改为地址对象选择，Next Hop 多值按 schema 验证，zone/interface 过滤；克隆保留原 entry。
- **P2**：补 Target/Panorama 与 description/usage 列；把所有 PBF 逻辑纳入共享策略框架，避免原生/经典两套 builder 继续分叉。

### 2.5 Policies > Decryption

- 页面/路由/schema：`policies/ssl-decryption-rulebase` → `webui:policies/ssl-decryption-rulebase`；`devices.entry.vsys.entry.rulebase.decryption.rules`。
- 真实证据：`SslDecryptionPoliciesViewer.js:36-594`（构造 fields、联动、注册 `573-586`）；schema `.../decryption/rules/entry`；`PoliciesDirect.php:543-680`。
- 编辑弹窗：800px，页签 General / Source / Destination / Service & URL Category / Options / Target；Options 中包含 Action、Type、Decryption Profile、Log Settings（success/fail/forwarding）、异常时的 Packet Broker Profile（Viewer 兼容旧特性）。

**字段/选项逻辑**

| 组 | 字段/取值 | 默认与动态 |
| --- | --- | --- |
| General | Name、Description、Tags、Group Rules By Tag、Audit Comment | 通用 |
| Source/Destination | Zone、Address、User、Device（HIP）；Negate | 默认 any |
| Service / URL Category | Service、URL Category | 默认 any |
| Options | Action `no-decrypt` / `decrypt`（Viewer 还支持 `decrypt-and-forward`，受 `isDecryptForwardEnabled` 控制）；Type `ssl-forward-proxy` / `ssh-proxy` / `ssl-inbound-inspection`；Decryption Profile；Log Successful SSL Handshake（默认 no）；Log Unsuccessful SSL Handshake（默认 yes）；Log Forwarding；Packet Broker Profile（旧特性） | Action 默认 `no-decrypt`；`decrypt-and-forward` 时强制 Type=`ssl-forward-proxy` 且禁用 Type；Type=`ssh-proxy` 时禁用 Log Settings、强制 log-success=false、log-fail=true、清空 log-setting（`SslDecryptionPoliciesViewer.js:300-435`）；SSL Inbound Inspection 需要证书列表（Viewer `certificates.member`，`maxCount 12`，`:241-274`） |
| Target | Target | 仅 CMS |

**保存/联动重点**

- `type` 选择 `ssl-inbound-inspection` 时，必须写入 `certificates/member`；当前经典页明确阻止该分支，原生通用页若 schema 有该字段则可能直接暴露，但没有真实证书选择器。
- Viewer 的 `packet-broker-profile` 字段和 `decrypt-and-forward` 动作在 11.1.4 的 `PA-VM` schema 中未出现（`SslDecryptionPoliciesViewer.js` 仍保留构造逻辑）；是否启用取决于平台特性/插件。不能把这两项当作本设备已确认可用的配置项，属于待确认。
- 真实 Action/Type 的联动是必须还原的保存行为：`ssh-proxy` 的 log 设置会被强制清空；`decrypt-and-forward` 的 type 会被锁定为 forward-proxy；SSL Inbound 需要证书。

**当前原生实现**

- 通用 schema 页。schema 字段可编辑，缺真实 Options/Target 结构、Action/Type 联动、证书选择、Log Settings 联动、Packet Broker/Decrypt-and-Forward 特性、Pre/Post/Preview、Rule Usage、Move。`SSL Inbound Inspection` 如果由通用页编辑，用户无法通过真实证书选择器填写 `certificates`，而通用页可能允许保存不完整分支。
- 规则列表不是真实列（无 Action/Type/Profile/Log Settings/SSL Handshake 列）；没有 Rulebase 分类/排序。
- 没有 `group-tag`/audit/target 的真实选项注册表。

**当前经典实现**

- 专用 `ClassicDecryptionPolicyPage.tsx`，5 页签 General / Source / Destination / Service / Options；列表有 Add/Delete/Clone/Enable/Disable/Move/PDF-CSV；支持 Action no-decrypt/decrypt、Type 三种、Profile、Log Setting、Log Success/Fail、Disabled、Zone/Address/User/Device、Service/Category、Tags。
- 缺：SSL Inbound Inspection 证书选择（保存时显式阻止，这是明确的未完成而不是“自动支持”）、Packet Broker/Decrypt-and-Forward、Group/Audit、Target、Pre/Post/Preview、Rule Usage；Type 联动的 log 清空/禁用未完整实现；Action 只两种。
- 经典编辑已有规则保留未建模字段；克隆 `entry:null` 会丢证书/其他未建模字段。

**改造建议**

- P0：专用页补 SSL Inbound Inspection 证书选择器（多选证书，最多 12）与 Action/Type 联动；未实现前必须拒绝该组合，不能静默写入不完整 XML。
- P0：补 Log Settings（start/fail/forwarding）与 `ssh-proxy` 清空联动的保存逻辑；补证书/密码/Certificate Profile 注册表。
- P1：确认 `decrypt-and-forward`/Packet Broker 是否在目标平台可用；若可用，再从真实 Viewer 还原；否则在页面/文档中明确禁用。
- P1：补 Group/Audit、Target、Pre/Post/Preview、Rule Usage 与 Move/插入位置。

### 2.6 Policies > Tunnel Inspection

- 页面/路由/schema：`policies/tunnel-inspect-rulebase` → `webui:policies/tunnel-inspect-rulebase`；`devices.entry.vsys.entry.rulebase.tunnel-inspect.rules`。
- 真实证据：`TunnelInspectionPoliciesViewer.js:134-580`（字段、嵌套页签、确认提示、注册 `568-580`）；schema `.../tunnel-inspect/rules/entry`。
- 编辑弹窗：700px；页签 General / Source / Destination / Inspection / Tunnel ID / Target。Inspection 内再分 Protocols / Inspection Options / Security Options / Monitor Options 四个子页签（`TunnelInspectionPoliciesViewer.js:134-231`）。

**字段/选项逻辑**

| 组 | 字段/取值 | 默认与动态 |
| --- | --- | --- |
| General | Name、Description、Tags、Group Rules By Tag、Audit Comment | 通用 |
| Source | Source Zone、Source Address、Source User；Negate | 默认 any；有 User 字段（`source-with-user-box`） |
| Destination | Destination Zone、Destination Address；Negate | 默认 any |
| Inspection / Protocols | Protocol 至少一个：`gre`（GRE）、`gtp`（GTP-U）、`ipsec`（Non-encrypted IPSec）、`vxlan`（VXLAN） | Viewer `allowBlank:false`、isValid 非空；真实设备只接受这四个关键字，`ssl` 等会被拒绝 |
| Inspection Options | Max Tunnel Inspection Levels 1/2（默认 1）；Drop if over max（默认 no）；Drop if unknown protocol（默认 no）；Drop if strict header check fails（默认 no）；Return scanned VXLAN tunnel to source（默认 no） | 字段标签以 `TunnelInspectionPoliciesViewer.js:159-200` 为准 |
| Security Options | Enable Security Options（checkboxToggle）→ Tunnel Source Zone、Tunnel Destination Zone | zone 赋值可选；真实 UI 把隧道内容按单独安全区处理 |
| Monitor Options | Monitor Name（max 31）、Monitor Tag 1–16777215、Override Security Rule Log Setting（enable + log-start 默认 yes / log-end 默认 yes / log-setting） | 仅在对应字段组合下有意义；真实 Viewer 有 `monitor-options` |
| Tunnel ID | `tunnel-id/vni` 数组，entry `@name` + `id` 0–16777215（range/listspec）；未配置 VNI 表示所有 VNI | 最多 4096 项（schema） |
| Target | Target | 仅 CMS |

**保存/联动重点**

- 新建或修改 existing 规则时，若新增 protocol、将 max-level 从 1 升到 2、启用/更改 Security Options zone，真实 WebUI 会弹出 “Tunnel Inspection Existing Session Warning”（`TunnelInspectionPoliciesViewer.js:491-553`），提示既有 TCP 会话可能需要 Zone Protection 的 Reject Non-SYN TCP 处理。当前原生/经典没有该确认。
- Protocol 至少一个；VNI 名称唯一、id 范围；这些校验在真实 Viewer/ schema 中。当前经典有 VNI 校验，通用页没有专用确认。
- `monitor-options.log-setting-override` 中 `log-start`/`log-end` 默认 yes；当前实现未暴露。

**当前原生实现**

- 通用 schema 页。schema 字段大多可编辑（包括 inspect-options、zone-assign、monitor-options、tunnel-id、application），但没有真实嵌套页签、协议选择器、VNI 网格、Security/Monitor Options 的专用表单、确认提示、Target、Group/Audit、Pre/Post/Preview、Rule Usage、Move。
- 规则列表仅 schema 摘要，不是真实 Protocols/Tunnel ID/Inspection Options/Security Options/Monitor Options 列。

**当前经典实现**

- 专用 `ClassicTunnelInspectionPage.tsx`，5 页签 General / Source / Destination / Inspection / Tunnel ID；支持协议（四类）、max level 1/2、4 个 inspect 复选项、VNI 表、Source/Destination Address/Zone、User、Tags/Description/Disabled、Negate；有校验和 Move。
- 明确未实现 Security Options 与 Monitor Options（字段中显示提示）；缺 Tunnel Target、Group/Audit、确认提示、Pre/Post/Preview、Rule Usage；缺 `monitor-options` 的所有字段；缺真实列表的 Security/Monitor Options 列。
- 真实协议显示名（GRE / GTP-U / Non-encrypted IPSec / VXLAN）在经典中可用；需确保 `ssl` 不会被写入。

**设备实测补充**

- VXLAN 协议与最大检测层级 2 同时使用会被设备拒绝（vxlan cannot inspect 2 level tunnels）；保存前必须阻止或提示改为层级 1。
- 安全选项的隧道源/目的区域只接受 tunnel 类型区域；layer3 区域无法保存为安全区域引用。

**改造建议**

- P0：专用页补 Security Options 与 Monitor Options（zone、monitor name/tag、log-setting override 及 start/end），并补确认提示。
- P0：协议/层级/zone 联动确认与保存校验；VNI 表解析真实 range/list；确保 IPsec 显示为 Non-encrypted IPSec，不写 `ssl`。
- P1：补 Target、Group/Audit、Pre/Post、Usage、Move；将 Security/Monitor 列输出到列表。

### 2.7 Policies > Application Override

- 页面/路由/schema：`policies/application-override-rulebase` → `webui:policies/application-override-rulebase`；`devices.entry.vsys.entry.rulebase.application-override.rules`。
- 真实证据：`AppOverridePoliciesViewer.js:133-218`；schema `.../application-override/rules/entry`；`PoliciesDirect.php:543-680`。
- 编辑弹窗：700px；页签 General / Source / Destination / Protocol & Application / Target（`AppOverridePoliciesViewer.js:133-170`）。

**字段/选项逻辑**

| 组 | 字段/取值 | 默认与动态 |
| --- | --- | --- |
| General | Name、Description、Tags、Group Rules By Tag、Audit Comment | 通用 |
| Source | Source Zone、Source Address + Negate | 默认 any；**真实 Viewer 未显示 Source User**（虽然 schema 有 `source-user` optional） |
| Destination | Destination Zone、Destination Address + Negate | 默认 any |
| Protocol / Application | Protocol `tcp`（默认）/`udp`；Port 0–65535，单个、范围（80-100）或逗号列表；Application 单个应用名（max 63） | 真实 help string：`Valid values [0 - 65535]`；Application 引用预定义应用/应用容器/自定义应用；Viewer 未显示额外引用控件，但字段本身受 completion 支持 |
| Target | Target | 仅 CMS |

**保存/联动重点**

- Application Override 没有 Service 字段；Port 校验是应用覆盖规则的核心。当前经典页有端口列表校验；通用原生页只有 schema 的 `rangelistspec`（校验取决于 schema 实现），没有真实错误提示。
- 真实 UI 的 `application` 是单个应用，不能像安全策略那样选应用组/过滤器；`source-user` 虽在 schema 可选但真实 Viewer 未呈现，不应在页面上强行加回。

**当前原生实现**

- 通用 schema 页；字段可编辑但缺真实页签/列表、Source User 不应显示、Port 校验提示、Application 选择器、Group/Audit/Pre/Post/Usage/Move/Target。
- 规则列表仅名称/摘要，无真实列（Protocol/Port/Application/Zones 等）。

**当前经典实现**

- 专用 `ClassicApplicationOverridePage.tsx`，4 页签 General / Source / Destination / Protocol；支持 Zone/Address、Protocol tcp/udp、Port 列表校验、Application 文本（datalist 自定义应用）、Tags/Description/Disabled、Negate；有 Move、CSV。
- 缺 Target、Group/Audit、Pre/Post、Rule Usage；Application 不是完整的预定义+自定义选择器，且缺少真实应用对象引用语义；Port 校验仅前端正则（0–65535/范围/逗号），未验证 API 的 `rangelistspec` 边界（如 `0` 是否允许由设备决定）。
- 来源 Zone/Address 建议只含自定义对象（文档已注明）；真实应含预定义地址/地址组/外部动态列表。

**改造建议**

- P0：专用页/通用页补 Port 真实校验与错误提示；Application 改为完整应用/容器选择器；确保不显示 `source-user`（除非以后平台 UI 支持）。
- P1：补 Group/Audit、Target、Pre/Post、Usage、Move 与列表列；复用统一选项注册表。

### 2.8 Policies > Authentication

- 页面/路由/schema：`policies/authentication-rulebase` → `webui:policies/authentication-rulebase`；`devices.entry.vsys.entry.rulebase.authentication.rules`。
- 真实证据：`CaptivePortalPoliciesViewer.js:70-436`（特殊写回 `75-86`、字段、注册 `430-436`）；schema `.../authentication/rules/entry`。
- 编辑弹窗：800px；页签 General / Source / Destination / Service & URL Category / Actions / Target（`CaptivePortalPoliciesViewer.js:167-330`）。

**字段/选项逻辑**

| 组 | 字段/取值 | 默认与动态 |
| --- | --- | --- |
| General | Name、Description、Tags、Group Rules By Tag、Audit Comment、Bypass Web Proxy Authentication | Bypass 默认 no；勾选后匹配条件字段被隐藏/禁用（`AuthPolicyAssociationConfig`，`CaptivePortalPoliciesViewer.js:6-27`） |
| Source | Zone、Address、User、Device (HIP)；Negate | 默认 any（schema 字段 optional） |
| Destination | Zone、Address、Device (HIP)；Negate | 默认 any |
| Service / URL Category | Service（默认 `service-http`，schema 默认）、URL Category（默认 any） | Bypass 开启时 URL Category 只允许 `2-custom`（`CaptivePortalPoliciesViewer.js:353-365`） |
| Actions | Authentication Enforcement（必填对象）、Timeout 1–1440 分钟（默认 60）、Log Authentication Timeouts（默认 no）、Log Settings | Enforcement 在真实 UI 中要求非空；Log Settings 从日志转发配置选择；Timeout 校验 1–1440 |
| Target | Target | 仅 CMS |

**保存/联动重点（极重要）**

`CaptivePortalPoliciesViewer.js:75-86` 的 `writeRecord` 在 `bypass-web-proxy-authentication=yes` 时，会在保存前：

- 删除 `authentication-enforcement`；
- 强制 `service.member = ['any']`、`from.member = ['any']`、`source-hip.member = ['any']`、`source-user.member = ['any']`、`to.member = ['any']`、`destination.member = ['any']`、`destination-hip.member = ['any']`；
- 强制 `negate-destination = no`。

同时 UI 会隐藏/禁用 Source/Destination/Service 等匹配字段。当前原生/经典均未实现这套“Bypass 清理 + 隐藏”逻辑；如果用户先选匹配条件再勾 Bypass，保存后真实设备可能保留旧值（或当前页面会保留），与真实 WebUI 结果不一致，可能导致规则匹配范围与预期不同。

**当前原生实现**

- 通用 schema 页。schema 字段可编辑，但缺 Bypass 清除/隐藏语义、Enforcement 必填校验、Timeout 单位/范围提示、URL Category 的 custom-only 过滤、Log Settings 选择、Pre/Post/Usage/Group/Audit/Target/Move。
- 规则列表为摘要，不是真实列（Authentication Enforcement/Bypass/Log Settings 等）。

**当前经典实现**

- 专用 `ClassicAuthenticationPolicyPage.tsx`，5 页签 General / Source / Destination / Service / Actions；支持 Bypass、Enforcement（vsys 的 authentication-object）、Timeout、Log Setting、Log Timeout、Service（默认 service-http）、URL Category、Zone/Address/User/Device、Tags/Description/Disabled、Negate；有 Timeout 1–1440 校验。
- 缺：Bypass 保存清理与隐藏（核心）、Enforcement 必填校验、URL Category 的 custom-only 限制、Regions；缺 Group/Audit、Target、Pre/Post/Usage、Move。
- 当前经典 Enforcement 建议只来自 vsys 的 authentication-object（文档已注明），真实应合并 shared/predefined；Log Setting 来自 shared（与真实 vsys/shared/predefined 合并仍有差距）。

**改造建议**

- P0：实现 Bypass 保存清理与 UI 隐藏，置于共享 Authentication builder 中；补 Enforcement 必填校验与 URL Category custom-only 过滤。
- P0：选项注册表补 authentication-object（vsys/shared/predefined）与 log-settings（shared/predefined/vsys）。
- P1：补 Group/Audit、Target、Pre/Post、Usage、Move；验证 Timeout/日志开关的保存结构。

### 2.9 Policies > DoS Protection

- 页面/路由/schema：`policies/dos-rulebase` → `webui:policies/dos-rulebase`；`devices.entry.vsys.entry.rulebase.dos.rules`。
- 真实证据：`DoSProtectionPoliciesViewer.js:127-280`；schema `.../dos/rules/entry`；`PoliciesDirect.php:543-680`。
- 编辑弹窗：600px；页签 General / Source / Destination / Option/Protection / Target（`DoSProtectionPoliciesViewer.js:127-220`）。

**字段/选项逻辑**

| 组 | 字段/取值 | 默认与动态 |
| --- | --- | --- |
| General | Name、Description、Tags、Group Rules By Tag、Audit Comment | 通用 |
| Source | Type Zone/Interface；Source Zone/Interface；Source Address；Source User；Negate | Zone/Interface 是 choice；默认无 any（schema 无 any enum）；用户至少选一个区域/接口（真实 API 会拒绝 `zone any`） |
| Destination | Type Zone/Interface；Destination Zone/Interface；Destination Address；Negate | 同上；destination zone 可选 `multicast`（schema） |
| Option/Protection | Service（默认 any）、Action `deny`/`allow`/`protect`、Schedule、Log Forwarding、Aggregate Profile、Classified Profile（+ 所属 classification-criteria.address `source-ip-only`（默认）/`destination-ip-only`/`src-dest-ip-both`） | Aggregate 只能选 `type=aggregate` 的 DoS profile，Classified 只能选 `type=classified`；选择 profile 的 addRemoteRecordAction 会联动设置 profile 创建表单的 `$.type`（`DoSProtectionPoliciesViewer.js:139-169`）。Protect 动作需要 profile（当前 Classic 校验；真实 API 语义） |
| Target | Target | 仅 CMS |

**保存/联动重点**

- DoS 与 Security/QoS 不同：from/to 是 `choice zone/interface`，不是普通 zone 数组。接口选项包含 layer3、virtual-wire、layer2、sdwan 等，范围比 PBF 更广。
- 真实 profile 选择严格按 aggregate/classified 过滤；当前经典页加载了 `profiles/dos-protection` 全体（未过滤）到两个下拉；原生通用页 schema 字段可能允许选择任意 profile，再靠 API 校验。
- 真实 API 拒绝 `from/to zone any`；当前经典要求 from/to 非空，原生通用页用户的输入可能触发 API 拒绝。
- 真实列表包含 Aggregate/Classified/Schedule/Log Forwarding 等列；当前原生/经典列表未完整呈现。

**当前原生实现**

- 通用 schema 页；缺真实页签/列表、profile 类型过滤/联动、Zone/Interface 选择器、接口注册表、Protect 校验、Pre/Post/Usage/Group/Audit/Target/Move。

**当前经典实现**

- 专用 `ClassicDosProtectionPage.tsx`，4 页签 General / Source / Destination / Options；支持 zone/interface 类型、address/user/service、action deny/allow/protect、schedule/log、aggregate/classified、classification criteria address、classification address、tags/description/disabled、negate；有 Move、CSV、Protect 必须选 profile 的校验。
- 缺：profile 类型严格过滤（当前两个下拉都列出全部，可能选错类型）、接口建议列表（自由输入/无注册表）、Zone/Interface `any` 的处理、Group/Audit、Target、Pre/Post/Usage、真实列表列。
- 经典编辑已有规则保留未建模字段；克隆时重建会丢未建模字段；`from/to` 类型切换会删除原 choice。

**改造建议**

- P0：专用 DoS 页补 profile 类型过滤与创建联动；Zone/Interface 选项注册表与“不可 any”校验；Protect 校验。
- P1：补 Group/Audit/Target/Pre/Post/Usage/Move；列表输出选项；与 Security/QoS 共享规则位置框架。

### 2.10 Policies > SD-WAN

- 页面/路由/schema：`policies/sdwan-rulebase` → `webui:policies/sdwan-rulebase`；`devices.entry.vsys.entry.rulebase.sdwan.rules`。
- 真实证据：`SDWANPoliciesViewer.js:155-572`；schema `.../sdwan/rules/entry`；`PoliciesDirect.php:543-680`。
- 编辑弹窗：700px；页签 General / Source / Destination / Application & Service / Path Selection / Target（`SDWANPoliciesViewer.js:155-430`）。
- 注意：SD-WAN 在 PA-VM 上可能被 `prune-on-sdb` / `cfg.general.vm-mode=1` 隐藏，是否显示取决于平台/功能开关；本报告按 schema 与源码逻辑审计，不声称该设备已启用 SD-WAN。

**字段/选项逻辑**

| 组 | 字段/取值 | 默认与动态 |
| --- | --- | --- |
| General | Name、Description、Tags、Group Rules By Tag、Audit Comment | 通用 |
| Source | Source Zone、Source Address、Source User；Negate | Zone 仅 `network/layer3`，默认 any；Address/User 默认 any |
| Destination | Destination Zone、Destination Address；Negate | Zone 仅 `network/layer3`，默认 any |
| Application / Service | Application、Service；Path Quality Profile、SaaS Quality Profile、Error Correction Profile | Application/Service 默认 any；Path Quality Profile 为必填类引用；SaaS 与 Error Correction 互斥（选一个会清空/禁用另一个，`SDWANPoliciesViewer.js:180-330`）。三者来源为 sdwan-path-quality / sdwan-saas-quality / sdwan-error-correction |
| Path Selection | Traffic Distribution Profile（必填类引用） | `action.traffic-distribution-profile`；Viewer 中 `app-failover-for-nat-sessions` 被注释掉（当前真实 UI 未显示），schema 仍有该可选字段，默认 `keep-existing-link` |
| Target | Target | 仅 CMS |

**保存/联动重点**

- 真实 UI 的 SaaS Quality 与 Error Correction 是互斥的；当前原生通用页/经典通用页都没有这一联动，可能同时写入两个字段，导致保存被设备拒绝或行为异常。
- Path Quality Profile / Traffic Distribution Profile 是必填类引用；通用 schema 页可能不强制，需按真实校验补齐。
- 真实 SD-WAN 有 Review 注册（`SDWANPoliciesViewer.js:484`），仓库未实现。
- `app-failover-for-nat-sessions` 在 Viewer 中未显示但 schema 仍可解析；保存时应保留已有值，不能强制删除（当前原生/经典通用页可能按 schema 暴露或保留，需核对）。

**当前原生实现**

- 通用 schema 页。schema 字段大体可编辑，但缺真实页签/顺序、SaaS/Error Correction 互斥、必填 profile 校验、Zone 过滤（layer3）、Group/Audit/Target、Pre/Post/Preview/Review、Usage、Move。
- 没有真实 SD-WAN 列表列（Path Quality / SaaS Quality / Error Correction / Traffic Distribution 等）。

**当前经典实现**

- `ClassicGenericWebUiPage` → `WebUiScopeEditor classic`；不是专用页。只提供 schema 通用表单，无真实 SD-WAN 字段联动/页签/列表列；这是经典模式下 10 个策略页中唯一没有专用页的页面。
- 通用经典页会保留未建模字段（按 schema 表单 patch），但无法保证互斥与必填；需要专用化。

**改造建议**

- P0：为 SD-WAN 建专用页或至少在共享字段层加 SaaS/Error Correction 互斥 + 必填 profile 校验；Zone 过滤到 layer3。
- P1：补真实列表列、Path Selection 区、Review/Pre/Post、Group/Audit/Target/Usage/Move。
- P2：按设备/功能开关决定 SD-WAN 页面可见性；在 PA-VM 上显示但不可写时给出明确提示。

## 3. 跨页问题与返回路径

### 3.1 页面返回/导航路径

- 当前原生专用页（Security/NAT）和通用页都不提供页内“返回”按钮；页面切换依赖侧栏或 `route` 切换。`WebUiConfigPage` 的 `pageId` 变化会重置选中的 scope（`WebUiConfigPage.tsx:182-191`），通用页没有页内 breadcrumb/返回上一位置。
- 经典模式由 `renderClassicRoute` 拦截 `webui:*` 路由；专用页和 `ClassicGenericWebUiPage` 之间不会回退到原生配置页（`App.tsx:944-953`）。SD-WAN 正是落入经典通用页。
- 旧路由 `policies` / `nat` 仍直接映射 `SecurityPoliciesPage` / `NatPoliciesPage`（`App.tsx:882-885`）；它们没有 Security 的 Default Rules 标签。若要保证“从 WebUI 页面进入后能返回”，应统一使用 `webui:policies/...` 路由并在页面头部提供 breadcrumb/返回。
- PBF 的 **Enforce Symmetric Return** 是规则配置项，不是页面导航“返回路径”；两者不要混淆。

### 3.2 当前最关键的跨页缺口

- 通用页没有选项注册表：Zone 过滤、Address/Address Group/Region、Source User、Application/Service 预定义库、Profile、Log Setting、Schedule 都只是 schema 文本/枚举，用户需要手工输入，容易写错引用；专用页也往往只加载自定义对象，未合并预定义/shared。
- 排序与插入位置：真实 WebUI 的 Add 是“插入到选中规则之后”，Move 支持 Top/Up/Down/Bottom/Move To Position；通用页没有 Move，专用经典页只有 Up/Down，原生 Security/NAT 也是 Up/Down。规则顺序是策略语义的一部分，这是高影响缺口。
- Pre/Post/Preview/Review/Combined：真实 WebUI 的页面位置不是可选的展示细节，而是 `pre-rulebase` / `post-rulebase` / device-group/shared 的不同 XPath；当前仓库全部缺失。
- Default Rules：真实是独立可编辑位置（SecurityPoliciesViewer 的 `default-security-rule`），经典只读，原生只覆盖两个内建名和部分字段。
- 运营视图：Rule Usage/Hit Count/Unused Apps/Apply Log Forwarding/Combined 等不是 XML 配置域，但真实页面的很多列/按钮依赖它们；当前列表/按钮基本未实现。应单独建运营视图，不要塞进配置 schema。
- 复制/克隆保留未知字段：原生 `buildRuleEntry` / `buildNatEntry`、经典 `entry:null` 克隆均存在丢失未建模字段风险；所有策略页应优先采用“原始 entry clone + 改名 + 保存”，而不是从模型重建。

## 4. 改造路线与优先级（建议）

### P0（必须先做）

1. **PBF 专用原生页**：新增 `PbfPoliciesPage`（及 PBF 专用 builder），实现真实 6 页签、列表列、Action 分支、Next Hop/FQDN/Monitor、Symmetric Return、HA 绑定、Zone/Interface 过滤、空 zone any、排序与 Pre/Post 位置。
2. **共享策略选项注册表与引用选择器**：统一加载 zone/interface/address/address-group/region/user/application/service/schedule/log-setting/security profiles/decryption profiles/auth objects/DoS profiles/monitor profiles/SD-WAN profiles，并按每类型 `memberof` 过滤。
3. **共享策略规则框架**：列表 + Add/Delete/Clone/Enable/Disable/Move/插入位置 + 弹窗页签 + 保存 builder，优先替换 8 个通用原生页，并让经典页共用 builder，避免两套逻辑继续分叉。
4. **修复复制/克隆**：所有策略页克隆时保留原始 entry 全部字段；Security/NAT 原生 duplicate 不能用模型重建。
5. **补关键保存副作用**：Authentication Bypass 清理/隐藏；Security intrazone `to=from`；from 保存时可能同时写 to；Decryption `ssh-proxy` 日志清理/Inbound 证书；Tunnel Inspection 变更确认；DoS/auth enforcement 必填；SD-WAN SaaS/Error Correction 互斥。

### P1（高价值补全）

6. 补 Pre Rules / Post Rules / Preview / Review / Combined 的 scope 与只读/编辑规则；先支持 vsys/shared 位置，再考虑 device-group/Panorama。
7. 补 Security Default Rules 的完整字段（Tags/Group/Audit/Profile）与经典可编辑；补 Target/Panorama 字段。
8. 补列表真实列与 Rule Usage / Hit Count / 排序菜单；将运营视图独立于 XML 配置页。
9. 补 QoS ToS/custom codepoint、DoS profile 类型过滤、SD-WAN 专用页、Tunnel Security/Monitor Options。
10. 让 `GenericWebUiConfigPage` 对策略页仅作为兜底，并在页面上明确“可选字段来自 schema，但未实现专用选项逻辑”，避免审计误判为已还原。

### P2（完善）

11. 补 Panorama target、审计注释归档、Rulebase by Tags/Groups、Default View、PDF/CSV 真实列导出、完整错误文案与本地化。
12. 对未确认的 `decrypt-and-forward` / Packet Broker / SD-WAN 平台特性按设备特性显隐，不在不支持平台暴露可写入口。

## 5. 覆盖与已确认/未确认

### 5.1 覆盖清单

| # | 页面 id | 覆盖 |
| --- | --- | --- |
| 1 | `policies/security-rulebase`（含 Default Rules scope） | 已审计 |
| 2 | `policies/nat-rulebase` | 已审计 |
| 3 | `policies/qos-rulebase` | 已审计 |
| 4 | `policies/pbf-rulebase` | 已审计（重点） |
| 5 | `policies/ssl-decryption-rulebase` | 已审计 |
| 6 | `policies/tunnel-inspect-rulebase` | 已审计 |
| 7 | `policies/application-override-rulebase` | 已审计 |
| 8 | `policies/authentication-rulebase` | 已审计 |
| 9 | `policies/dos-rulebase` | 已审计 |
| 10 | `policies/sdwan-rulebase` | 已审计 |

合计 10/10 页面、11/11 scope。

### 5.2 未能完全确认的点

1. **PBF Next Hop 的 IP 分支是否允许“多个 next hop”**：schema 中 `ip-address` 标记为 `type: multiple`，但真实 Viewer 只给了一个字段和 “singleLineLayout:false”；未做设备交互测试，无法确认是单个 IP/address 对象还是允许列表。报告中按“单播 IP 或单播地址对象；多值需在专用页按设备校验”处理。
2. **PBF 新建时 Action 的 UI 默认值**：schema 的 `action.choice` 没有 default，Viewer 仅标注 `largeSelectionCount:1`；报告写“真实新建通常 forward，需核对”，没有把 forward 当硬默认。
3. **`decrypt-and-forward` / Packet Broker Profile**：`SslDecryptionPoliciesViewer.js` 保留该逻辑，但 11.1.4 `PA-VM` schema 未包含 `decrypt-and-forward` / `packet-broker-profile` 字段；可能是平台/插件特性或版本差异，需实机确认。
4. **Default Rules 的 shared/post-rulebase 与 Panorama 行为**：PHP `PoliciesHandler` 有完整逻辑，但本仓库只做单 vsys；报告依据源码说明路径，未验证多 vsys/Panorama 设备。
5. **真实 UI 的自动渲染字段顺序/标签**：Viewer 只给出 fields/hints，部分字段（如 disabled、部分高级字段）由 appframework 自动生成；本报告依据 Viewer 显式字段和 schema 推导，未逐像素比对。
6. **Generic 原生页对 PBF/Decryption/Tunnel 等复杂 union 的保存行为**：未实际渲染页面或保存测试；结构上只确认“schema 可编辑”，无法保证通用页对 `from` empty-any、Next Hop 引用、证书、monitor 必填等有校验。
7. **未覆盖真实设备状态/操作 API**：Rule Usage、Hit Count、Unused Apps、Apply Log Forwarding、Combined Rules 等依赖运行态/权限/设备服务，本报告仅确认其真实入口与当前仓库缺少实现，未测试 API。
8. **SD-WAN 在 PA-VM 上的可用性**：schema 有 `prune-on-sdb` 条件，未核实 192.168.13.93 的 SD-WAN 授权/VM 模式；报告按代码逻辑审计，未宣称该页面已启用。

## 6. 交付说明

- 本报告是本任务唯一写入的文件；未修改源码、未 git 提交/推送、未访问网络或真实设备、未写入任何凭据。
- 若需要落地改造，建议先新增共享 policy option registry 与 PBF 专用页；是否需要新建独立文件（如 `src/renderer/src/lib/policyOptions.ts`、`src/renderer/src/pages/PbfPoliciesPage.tsx` 等）应由实现任务确认；本报告不创建这些文件。
