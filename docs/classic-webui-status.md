# 经典模式（真实 PAN-OS WebUI 风格）迁移状态

- 目标 ID：`goal-e49c0128-8733-4c36-82bb-68d60ca81f46`
- 轮次：59/60
- 状态：**未完全达成**。已完成 59 个专属 v2 页面（56 个 config 页 + 3 个 existing 原生路由拦截），其中 14 个优先页、9 个策略页、19 个对象/既有路由页、13 个设备页、4 个网络页；仍有 61 个 config 页在经典通用页内使用 schema 通用表单。
- 发布：0.0.6 已于 2026-12-23 发布并重发，修复 MSI“浏览...”按钮问题（改用 WiX 标准 `BrowseDlg`，并补上显式 ControlEvent 条件，修复 2819）。当前 59 个专属页面，61 个 config 页仍为 schema 通用表单；剩余迁移留待 0.0.7。

## 覆盖范围

`src/renderer/src/assets/webui-config-pages.json` 共 132 页：

| 类型 | 数量 | 经典模式处理 |
| --- | ---: | --- |
| `handling=config` | 117 | 全部进入经典模式；其中 56 页为专属 v2，其余 61 页走经典通用页 |
| `handling=existing` | 3 | 全部拦截原生路由，使用专属 v2（addresses / addressGroups / serviceGroups） |
| `handling=exclude` | 12 | 不参与映射 |
| 合计映射页 | 120 | 59 页专属 v2 + 61 页经典通用页 |

- `App.tsx` 的 `renderClassicRoute` 会把所有 `webui:*` config 页交给 `ClassicWebUiConfigPage` 或 `ClassicGenericWebUiPage`；`addresses`、`addressGroups`、`serviceGroups` 三个原生路由也被拦截。经典模式下不再回退到原生 WebUI 配置页。
- 非 `webui:*` 路由（Dashboard/ACC/Monitor/控制台工具等）不在本次范围内。

## 公共骨架

- `src/renderer/src/pages/classic/CwKit.tsx` + `cwui.css`
  - CwPageTabs、CwSearchBar、CwGrid（分组表头、选择框、行高 26px）、CwActionBar、CwDialog（居中、标题栏、OK/Cancel 或自定义底部）、CwFormRow，以及字段/字段集/子表/垂直页签等样式。
- 真实 WebUI 参考流程与截图：`preview-v0.0.6/webui-reference/` 与 `README.md`。
- 逐页细节：`docs/webui-graphical-pages.md`。

## 专属 v2 页面（59）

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

### 策略页（9）

- `policies/security-rulebase`（Security Policy；6 页签，默认规则合成只读行，Move Up/Down、Enable/Disable 已验证）
- `policies/nat-rulebase`（NAT Policy；3 页签，源/目的转换，目的区域强制校验）
- `policies/qos-rulebase`（QoS Policy；7 页签，DSCP/ToS 与 Class/Schedule）
- `policies/pbf-rulebase`（PBF Policy；4 页签，ANY 源区域以空 zone 序列化，Forward/Monitor）
- `policies/application-override-rulebase`（Application Override；4 页签，TCP/UDP + 端口列表校验）
- `policies/authentication-rulebase`（Authentication Policy；5 页签，认证强制/超时/日志）
- `policies/tunnel-inspect-rulebase`（Tunnel Inspection；5 页签，真实协议 gre/gtp/ipsec/vxlan、VNI、层级与丢弃选项）
- `policies/ssl-decryption-rulebase`（Decryption；5 页签，No Decrypt/Decrypt、SSL Forward Proxy/SSH Proxy、Profile）
- `policies/dos-rulebase`（DoS Protection；4 页签，Deny/Allow/Protect、Aggregate/Classified Profile）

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

### 设备页（13）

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

### 网络页（4）

- `network/network-profiles/interface-mgmt`（Interface Management Profile；管理/网络服务复选框、permitted IP 表）
- `network/network-profiles/tunnel-monitor`（Monitor Profile；Action/Interval/Threshold，内置 default 行）
- `network/network-profiles/bfd-profile`（BFD Profile；Active/Passive、计时器、multihop/TTL，内置 default 行）
- `network/network-profiles/lldp-profile`（LLDP Profile；模式、Syslog 通知、Optional TLVs、Management Address）

## 经典通用页（61 个 config 页）

- `ClassicGenericWebUiPage.tsx` 列出页面作用域。
- `WebUiScopeEditor.tsx` 的 `classic` 分支：
  - CwKit 搜索条、网格（名称 + 最多 3 个 schema 派生叶字段列 + 配置摘要）、选择、底部 Add/Delete/Clone/Enable-Disable/PDF-CSV；
  - 新条目使用 CwDialog 填名称；编辑在 CwDialog 内打开 `ConfigSchemaPage`，表单自身负责保存，CwDialog 底部提供“关闭”。
- 已冒烟：Objects > Regions、Services、Policies > Security、OSPF Auth Profile、Network > Virtual Wires。
- **未达真实 WebUI 逐页差异**：列定义不是真实页面列；表单仍是通用 schema 表单；策略规则专用交互（拖动排序等）未恢复。

## 仍未补齐的页面专属功能

- IPSec：Manual Key / GlobalProtect Satellite 分支未实现，Type 中对应选项禁用。
- IKE Gateway：IKEv2 部分高级选项、证书流程、部分字段未完全对齐。
- BFD：真实 WebUI 的合成 `default` 行未显示。
- GlobalProtect Portal：Portal Data Collection / Agent / Clientless VPN / Satellite 为占位；Generate Ticket 禁用。
- GlobalProtect Gateway：Agent 仅为 Tunnel Interface + 远程用户隧道配置子表；Satellite 占位。
- Zones：Log Setting / Zone Protection Profile 为自由文本，不是真实下拉；ACL 为行内添加/删除。
- Interfaces：不显示 PA-VM 24 个内置物理接口；多项列为占位；Netflow/Security Zone 未实现；无 Subinterface。
- Logical Routers / OSPF/BGP 等：设备 `Advanced Routing: off`，真实 WebUI 不显示这些页面，缺少真实 DOM/截图基线。
- Routing Timer：非定时器作用域在 classic 列表壳内仍使用 `ConfigSchemaPage` 通用表单。
- Applications、Application Filters、Devices、HIP Objects/Profiles、NAT/QoS/PBF/Decryption/Authentication 等仍未 v2。
- Regions 真实 Add 弹窗未取得，字段按 schema 推断。

## 验证记录

- `.94`（192.168.13.94，PAN-OS 11.1.4）真机 E2E 已验证：IPSec、IKE、BFD、GRE、GP Portal、GP Gateway、Zones、Logical Router、Interfaces、OSPF Timer、Addresses、Address Groups、Service Groups、Services、Tags、Application Groups、Dynamic User Groups、Regions 的创建/编辑/删除和清理。
- 检查命令（全部通过）：
  - `npm run typecheck`
  - `npm test`：67/67
  - `npm run build`
  - i18n 提取：缺失 0/0
  - `node scripts/check-secrets.mjs`
  - `git diff --check`
- 截图：`preview-v0.0.6/`（共 188 张编号截图 + 真实参考）；真实参考：`preview-v0.0.6/webui-reference/`。

## 解除剩余阻塞

1. 开启设备 Advanced Routing（或提供 OSPF/OSPFv3/RIPv2/multicast/BGP/Logical Router 的真实 WebUI 访问），以补齐路由页基线。
2. 确认是否接受 98 个非优先页继续使用经典壳 + schema 表单；若不接受，需按真实 WebUI 逐页实现专属列表/弹窗。
3. 用户验收后再进行 commit / push / MSI 重打包。
