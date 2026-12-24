# Objects 分类全量选项逻辑审计（真实 PAN-OS WebUI vs 原生/经典实现）

- 审计任务：共享任务 `task-2`（Objects 全量选项逻辑）
- 审计时间：2026-12-23T04:25Z
- 研究对象：192.168.13.93 的 PAN-OS 11.x WebUI 源码副本 `/tmp/webui93`；本仓库 `PA-UI`
  - `src/renderer/src/assets/webui-config-pages.json`（schemaVersion 11.1.4）
  - `src/renderer/src/assets/panos-schema.json`
  - `src/renderer/src/pages`、`src/renderer/src/lib`、`src/renderer/src/components/forms`
  - `docs/webui-graphical-pages.md`、`docs/classic-webui-status.md`、`docs/COVERAGE.md`
- 约束：只读研究；不联网、不 SSH、不操作设备；不修改源码、不提交、不推送；只写本文件。
- 当前工作树提示：生成本报告时工作树已有并行修改，其中 Objects 相关的 `src/renderer/src/pages/TagsPage.tsx`、`src/renderer/src/pages/ClassicTagsPage.tsx`、新增 `src/renderer/src/lib/tagColors.ts` 已把 Tags 页面升级为“颜色 + 注释 + 编辑”。本报告按生成时工作树的实际代码描述；其他 Objects 页面按当时 HEAD/工作树文件描述。若之后继续改动，请以最新代码复核。

## 0. 覆盖范围与总体结论

`webui-config-pages.json` 中以 `objects/` 开头的页面共 **37** 个，全部覆盖：

| 分类 | 数量 | 说明 |
| --- | ---: | --- |
| `handling=config` | 34 | 走 `webui:*` 映射 |
| `handling=existing` | 3 | `addresses`、`addressGroups`、`serviceGroups` 原生路由 |
| 本报告覆盖 | **37** | 每页均给出 schema、真实 WebUI 证据、原生/经典状态与缺口 |

当前实现覆盖（按生成时工作树）：

| 侧 | 专用页 | 通用 schema 页 | 合计 |
| --- | ---: | ---: | ---: |
| 原生 | 20（17 个 config 专用页 + 3 个 existing 专用路由） | 17 | 37 |
| 经典 | 19（`CLASSIC_WEBUI_PAGES` 中的 objects） | 18 | 37 |

真实 WebUI 页面普遍具备、而当前 PA-UI 普遍缺失的能力：

1. **位置（Location）维度**：真实页面通过 PHP `fetchPath` 同时读取 `vsys`、`shared`，Panel/Panorama 场景还读取 `panorama`、`predefined`，并在列表中显示 LOCATION 列；PA-UI 的 Objects schema scope 几乎全部只指向当前 vsys，经典/原生专用页也几乎只硬编码读取 `/config/devices/entry[@name='localhost.localdomain']/vsys/entry[@name='<vsys>']/...`。因此 **shared 对象、predefined/只读对象、其它 vsys（以及 Panorama/设备组 override）在该分类下基本不可见**。这是跨页面的 P0 架构缺口。
2. **动态引用发现与内联创建**：真实 WebUI 的成员/引用编辑器会从设备全部范围、content/tdb 预定义集、补全服务中查候选，并能在弹窗内跳转新建父对象后带回；PA-UI 专用页多数只从本地 `snapshot`（通常只有当前 vsys 的已配置对象）拼选项，通用页则只能手输字符串。
3. **专用交互**：app browser、DNS policy grid、threat exception、tag browser、rule/object browser、秘钥/证书 profile 选择、license/feature 条件显隐、op command（测试/刷新/启用禁用/动态成员）等，在通用 schema 表单里都没有。
4. **默认值和校验顺序**：真实 WebUI 大量默认值来自 schema 之外的 JS（例如 Data Filtering 阈值默认 0、Services UDP 超时默认 30、URL Filtering 默认 allow、新 EDL 的 URL List/Every 5 minutes、新 DUG/AddressGroup 的过滤器默认构造）。PA-UI 原生专用页有些写对了、有些写错；通用页则只做 schema 字段编辑，不会自动构造这些默认/联动。

## 1. 最高优先级发现（供排期）

| 优先级 | 发现 | 影响页面 |
| --- | --- | --- |
| P0 | **位置/预定义/共享对象缺失**：只读当前 vsys，未展示 shared、predefined 及 Location 列；跨 vsys/Panorama override、只读预定义 profile/服务/认证对象、EDL 预定义列表均不可见。 | 几乎全部 37 页；addresses/address-groups/services/service-groups/tags/security profiles/authentication/EDL 最严重 |
| P0 | **Applications 未实现真实统一工作区**：原生/经典均为 4 个 schema 页签；缺少全部应用（含预定义）统一列表、应用启用/禁用、application-tag 的 vsys 关联、override/alg-override、Import/Export、Review Policies、Tag 编辑。 | `objects/applications` |
| P0 | **Application Filters 的 App Browser/过滤语义缺失**：原生/经典通用表单无法按 category/subcategory/technology/risk/characteristic/tag/exclude 浏览选择应用，也没有 `filter||exclude` 必填校验、SaaS risk/cert 组合。 | `objects/application-filters` |
| P0 | **安全配置文件整体未对齐**：经典仅 `file-blocking`/`wildfire`/`data-filtering` 有专用页；`antivirus`、`anti-spyware`、`vulnerability-protection`、`url-filtering`、`dos-protection`、`gtp`、`sctp` 经典仍走通用页。原生专用页虽覆盖面更广，但缺预定义 profile 行、Signature Exceptions、DNS policies、Inline Cloud/MICA、URL credential/header、GTP allowed-log 等大量逻辑。 | 10 个 security-profiles 页面及 `security-profile-groups` |
| P0 | **HIP Objects 与自定义威胁签名没有专用构建器**：HIP 的 host/network/mobile/patch/firewall/anti-malware/custom-checks/certificate 分类准则，以及 Spyware/Vulnerability 的组合签名、时间属性、引用、威胁例外，均被压进通用 schema 表单。 | `hip-objects`、`custom-objects/spyware`、`custom-objects/vulnerability` |
| P1 | **成员候选域不完整**：地址组缺 Address Group/Region 作为成员；服务组缺 Service Group；应用组缺完整预定义应用与组类型提示；安全配置文件组缺 shared/predefined profile，且原生页允许同类型多选而 schema 多数类型 `max-count=1`。 | `address-groups`、`service-groups`、`application-groups`、`security-profile-groups` |
| P1 | **URL Filtering 专用页严重简化**：原生页只有硬编码 URL 分类动作和少量开关；缺自定义 URL Category/EDL 行、User Credential Detection、HTTP Header Insertion、Inline 模型/例外、license 行为、每分类 User Credential Submission Action 与 block 联动。经典仍为通用 schema 表单。 | `security-profiles/url-filtering` |
| P1 | **动态/运维子流程缺失**：DUG 当前用户浏览与 Register/Unregister、Address Group 动态成员 more…/Unregister Tags、EDL Test Source/Import Now/List Capacities/Server Auth、Log Forwarding enhanced-app 自动生成规则和 Built-in Actions。 | `dynamic-user-groups`、`address-groups`、`dynamic-block-lists`、`log-forwarding` |
| P1 | **标签能力仍未完全对齐**：当前两套 Tags 已支持颜色/注释；但仍只读当前 vsys，缺 shared/predefined/多 vsys Location；两套均禁止改名；引用计数只统计本地 snapshot 子集；颜色图标为近似 hex，不是真实 icon class；对象自动建标签行为未在 UI 体现。 | `tags` 及所有带 Tags 的对象页 |
| P1 | **剩余通用页/默认值/校验问题**：`decryption`、`sdwan/*`、`devices`、`applications`、`app-filters`、`hip-*`、`spyware`、`vulnerability`、`authentication`、`log-forwarding` 仍无对应专用能力；同时存在 Data Filtering 默认阈值 1 vs 真实 0、Service UDP 20 秒/3600、IP wildcard 示例、EDL 新建默认类型/频率、Profile Group 多选等不一致。 | 多数对象页 |

---

## 2. 逐页详述

> 证据路径均相对 `/tmp/webui93`，例如 `php/objects/Address.php`。除非特别注明，schema 均指 `src/renderer/src/assets/panos-schema.json`。PA-UI 原生页均经 `WebUiConfigPage`/`renderRoute` 判断，经典页经 `ClassicWebUiConfigPage`、`ClassicGenericWebUiPage` 或 `renderClassicRoute` 判断。

### 2.1 `objects/addresses` — Addresses

- **页面/路由/schema**：`webui:objects/addresses`（handling=existing，route=`addresses`）；schema `devices.entry.vsys.entry.address`。
- **真实 WebUI 证据**：
  - `php/objects/Address.php`：`class Address`、`XPATH=/address`、`prependEntryName=true`、`optimizeGet=false`、`tagable=true`、`fetchPath=[shared,panorama,vsys]`。
  - `js/pan/objects/AddressViewer.js`：`filterConfig.contains=[ip-netmask,ip-range,fqdn,ip-wildcard,description,tag]`；字段定义在 70–315 行；`Pan.objects.AddressesViewer` 注册为 `Objects/Addresses`。
  - `js/pan/objects/address/createFieldConfig.js`：地址/地址组完成器（`NetworkDirect.completeAddressObject`，带 `inet`、`unicast`、`vsys` 参数）。
  - `php/include/PanDirectAbstraction.php:545` + `php/objects/Tag.php:176`：所有 `tagable` 对象保存前调用 `Tag::setTag`。
- **字段/选项**：
  - `@name`：1–63，`[0-9a-zA-Z._-]`；`description`：0–1023；`tag.member`：字符串最多 127，最多 64 个。
  - `choice` 必须四选一：`ip-netmask`（ipspec，IPv4/IPv6 地址或 CIDR）、`ip-range`（iprangespec，如 `10.0.0.1-10.0.0.4`）、`ip-wildcard`（`ipdiscontmask`，真实帮助示例 `10.20.1.0/0.0.248.255`）、`fqdn`（≤255，schema 正则 `^[a-zA-Z0-9_]([a-zA-Z0-9._-])+[a-zA-Z0-9]$`）。
  - WebUI 还有 `$.dynamic` 的遗留字段定义（`AddressViewer.js:305`），但当前 schema 快照的 `/address/entry` 没有该分支；按“schema 中不存在则不应作为当前 11.1.4 主流程”处理。
- **动态/校验/副作用**：
  - `ip-netmask` 右侧 `Resolve` 调用 `PanDirect.resolveIpToObjectNameOrHostname`，若解析出 FQDN 可点击 “Use this FQDN” 自动切到 `choice=fqdn` 并填入结果。
  - `fqdn` 右侧 `Resolve` 调用 `PanDirect.resolveFqdnToIp`，返回 IPv4/IPv6 列表，可点击 “Use this address” 自动切到 `choice=ip-netmask`。
  - Tags 采用有序多选，来自 `objects/tags` 补全；保存时服务端 `Tag::setTag` 会对不存在的标签自动建标签（无颜色）；`Sanctioned`、`empty` 被跳过。
  - 地址对象保存后不会自动带出关联策略，WebUI 列表的引用关系靠列/过滤与规则库使用情况，不是保存副作用。
- **原生**：`AddressesPage.tsx` + `components/forms/AddressForm.tsx`。支持四类型、名称、值、描述、Tags、复制/删除/批量删除/搜索/分页。**缺口**：名称编辑时禁用；无 Resolve；无 shared/Panorama/Location列；无 predefined；无服务端“自动建标签”提示或内联新建标签；`ip-wildcard` 示例写成 `10.0.0.0/255.255.255.0`，与真实 `0.0.248.255` 形式不一致；表单只校验非空，没有 IP/FQDN 正则、长度之外的校验。
- **经典**：`ClassicAddressesPage.tsx`。支持四类型、名称/描述/类型/地址、Tags 复选、列表 Name/Location/Type/Address/Tags、复制/删除/PDF-CSV；对 IPv4/IPv6、CIDR、范围、通配符有本地校验。**缺口**：只读 vsys、Location 固定；无 Resolve；无 shared/predefined；Tags 是复选列表而非真实多选补全；名称编辑时禁用；无 tag 自动创建路径。
- **建议**：P0 增加共享/预定义/其它 vsys 读取与 Location；P1 增加 Resolve 调用和类型联动；P1 修正 wildcard 说明与正则校验；P2 名称重命名前先确认 PAN-OS `rename` 行为并统一服务端路径。

### 2.2 `objects/address-groups` — Address Groups

- **页面/路由/schema**：`webui:objects/address-groups`（handling=existing，route=`addressGroups`）；schema `devices.entry.vsys.entry.address-group`。
- **真实 WebUI 证据**：
  - `php/objects/AddressGroup.php`：`XPATH=/address-group`、`fetchPath=[shared,panorama,vsys]`、`tagable=true`、静态/动态操作、`showDynamicAddressGroup`。
  - `js/pan/objects/addressGroups/AddressGroupsViewer.js`：字段 `static.member`（树形 drawer `Objects/CompositeAddressViewer`）、`static.member.*`（完成器分组 Address/Address Group/Region，Add 菜单 Address/Address Group）、`choice`（类型切换并显示/隐藏静态/动态抽屉）、`tag`、`dynamic.filter`（TagsBrowser + AND/OR 构造器）、`addressCount`（动态显示 `dynamic`）。
  - `js/pan/objects/addressGroups/DynamicAddressGroupsViewer.js`：`showDynamicAddressGroup` 通过 `AddressGroup.showDynamicAddressGroup` 显示成员；成员 `@type=registered-ip` 可打开 `Objects/Address Groups/UnregisterTags`；`addressGroups/TagsBrowser.js` 提供 Connector AND/OR + 动态标签浏览器。
- **字段/选项**：
  - `@name` ≤63，`description` ≤1023，`tag.member` ≤127×64。
  - `choice`：`static`（`member` 字符串 ≤63，可多值）或 `dynamic`（`filter` 字符串 ≤2047；真实 UI 用标签表达式 `'tag'`，AND/OR 连接）。
- **动态/校验/副作用**：静态成员候选包含地址、地址组、区域；动态过滤器通过标签浏览器插入，并在保存时保持 XML 过滤器字符串；成员超过阈值的显示计数；动态成员列表是运行时 opCommand，不属于配置写入；Address Group 引用写入策略/其它组时无客户端级联更新。
- **原生**：`AddressGroupsPage.tsx` + `AddressGroupForm.tsx`。支持名称、静态/动态切换、静态成员（仅 `snapshot.addresses`）、动态 filter 手输、描述、Tags、复制/删除/搜索。**缺口**：静态候选缺 **Address Group** 和 **Region**；动态 filter 缺标签浏览器 AND/OR；无动态成员 more…、无 Unregister Tags；无 shared/Location/predefined；名称编辑时禁用；地址组只能选自定义 vsys 对象。
- **经典**：`ClassicAddressGroupsPage.tsx`。支持静态/动态、成员选择（仅地址）、Filter 文本、Tags 复选、Location（固定 vsys）、复制/删除/PDF-CSV；对 filter 长度、tag 数量有校验。**缺口**：同样缺 Address Group/Region 成员、缺动态标签构造器、缺动态成员查看/Unregister、缺 shared/predefined/多 vsys。
- **建议**：P1 把静态成员候选扩展为 Address + Address Group + Region；P1 实现 TagsBrowser 的 AND/OR 插入并支持真实过滤器；P2 增加动态成员详情的唯读弹窗与 Unregister Tags op command。

### 2.3 `objects/regions` — Regions

- **页面/路由/schema**：`webui:objects/regions`；schema `devices.entry.vsys.entry.region`。
- **真实 WebUI 证据**：
  - `php/objects/Region.php`：`XPATH=/region`、`tagable=true`、`fetchPath=[shared,panorama,vsys]`；构造时 `fetchPath.shared = isCmsSelected`、`fetchAllVsys = (vsysName === "")`。
  - `js/pan/objects/RegionViewer.js` 已被注释，指向未包含在本次快照源码中的 `Panos.react.RegionViewer`；没有可读的 11.x React 实现文件。仓库 `docs/webui-graphical-pages.md` 说明真实 Add 弹窗基准缺失（点击 Add 出现 Welcome，未能抓取）。
  - schema 为唯一可读字段证据。`webui-config-pages.json` 备注还提到 `predefined.region` 只读预定义区域，但 PHP 没有 `predefined` fetchPath，二者存在证据冲突。
- **字段/选项**：
  - `@name` ≤31，`[0-9a-zA-Z._-]`；`geo-location.latitude` 浮点 -90..90、`longitude` -180..180；`address.member` 为 multiple 类型（ipspec/iprangespec），可多值；没有 description/tags 字段（PHP 的 `tagable` 可能是通用能力，schema 未提供 tag）。
- **动态/校验/副作用**：坐标与 IP 地址是字段输入；真实 React UI 的动态行为本次无法确认；不能证明真实页面显示 predefined 或 shared 值。
- **原生**：`RegionsPage.tsx` 专用页，读取当前 vsys，Name / 纬度 / 经度 / IP 地址列表（可多行），列表显示坐标与地址 chips，支持复制/编辑/删除/搜索/校验（经纬度范围、IPv4 CIDR/范围、IPv6 CIDR）。**缺口**：无 Location/shared/predefined、无 `tag`（schema 也没有）、无真实 React 页面的字段顺序/弹窗基准；不能宣称与真实弹窗一致。
- **经典**：`ClassicRegionsPage.tsx` 专用页，Name/Latitude/Longitude/IP 地址列表、搜索/复制/删除/CSV；同样只有 vsys。**缺口**：无 shared/predefined、无可确认的真实弹窗基准。
- **建议**：P2 先补 Location/只读预定义（需确认是否真实显示）；P1 在拿到真实 React 弹窗截面前不要声称字段布局一致。

### 2.4 `objects/dynamic-user-groups` — Dynamic User Groups

- **页面/路由/schema**：`webui:objects/dynamic-user-groups`；schema `devices.entry.vsys.entry.dynamic-user-group`。
- **真实 WebUI 证据**：
  - `php/objects/DynamicUserGroup.php`：`XPATH=/dynamic-user-group`、`fetchPath=[shared,panorama,vsys]`、`tagable=true`；`showDynamicUserGroup` 调 opCommand `<show><usergroup-members><group>…</group><vsys>…</vsys></usergroup-members></show>`。
  - `js/pan/objects/dynamicUserGroups/DynamicUserGroupsViewer.js`：字段 `name`、`$.filter`（textarea + TagsBrowser 的 AND/OR 标签构造器）、`tag`、`description`，CMS 下才显示 Location；Users 列 “more…” 打开详情。
  - `DynamicUserGroupDetailGridViewer.js`：动态用户列表由 `DynamicUserGroupUser.get` 提供，可 `RegisterUsersViewer` / `UnregisterUsersViewer`；列表列仅 `Users`（运行时，不是配置）。
- **字段/选项**：`@name` ≤63；`description` ≤1023；`filter` 必填 ≤2047，标签表达式；`tag.member` 字符串 ≤127，最多 64。
- **动态/校验/副作用**：Filter 的标签值来自 `objects/tags`，连接符 AND/OR；Users 不是 XML 配置，必须通过 op command 查询/注册/注销，不能由配置树静态推导；真实 UI 的 Users 计数是运行时。当前 PA-UI 的 `tagUsage` 不会统计 DUG 的 filter。
- **原生**：**通用页**（`GenericWebUiConfigPage` → `WebUiScopeEditor` → `ConfigSchemaPage`）。列表只有名称 + schema 摘要，编辑时可看到 name/filter/description/tag 等 schema 字段，但：无 Users 浏览/注册/注销；无 TagsBrowser 构造器；无 Location（shared）；没有运行时 op command；创建后筛选取值只能手输。
- **经典**：`ClassicDynamicUserGroupsPage.tsx` 专用页。支持 Name/Description/Filter/Add Match Criteria（只支持标签 + AND/OR）、Tags 复选列表、列表 Users 列固定 `—`、复制/删除/搜索/CSV。**缺口**：不查 Users、不注册/注销、不能选 shared/predefined、构造器仅标签条件、不能展示真实 filter 的完整表达。
- **建议**：P1 实现 Users 的运行时查询与注册/注销（op command）；P1 将 Filter 构造器对齐真实标签浏览器；P2 增加 shared/Location；P2 在列表上显示用户数缓存/刷新时机。

### 2.5 `objects/applications` — Applications

- **页面/路由/schema**：`webui:objects/applications`；schema 四个 scope：
  1. `devices.entry.vsys.entry.application`（自定义应用）
  2. `devices.entry.vsys.entry.application-tag`（应用标签关联，vsys）
  3. `shared.override.application`（预定义应用 override）
  4. `shared.alg-override.application`（ALG override）
- **真实 WebUI 证据**：
  - `php/objects/CustomApplication.php`：`XPATH=/application`、`permission=objects/applications`、`fetchPath=[shared,panorama,vsys]`。
  - `php/objects/ApplicationTag.php`：`XPATH=/application-tag`、`fetchPath=[panorama,vsys]`、`tagable=true`；`get` 在无记录时返回带 `@__recordInfo` 的空记录，`deleteTag`/`multipleSet` 等。
  - `php/objects/ObjectsDirect.php`：`getPredefinedApplicationDetail`（`/application`、`/application-container` 预定义）、`getOverridePredefinedApplication`（`/config/shared/override/application/entry` 与 `/config/shared/alg-override/application/entry`）、`setOverridePredefinedApplication`、`getApplicationEnabledStatus`、`setApplicationStatus`/`setMultipleApplicationStatus`（op command `<set-application-status>`）、`setContentPreviewApplication`（`/content-preview` 只读）。
  - `js/pan/objects/app/AppViewer.js`：`Objects/Applications` 的工具栏包含 Add、mass delete（仅自定义/非预定义可用）、DG override/revert、multiMove/multiClone、Enable/Disable Application、Import/Export、Review Policies、Tag Edit。
  - `js/pan/objects/app/ListView.js`：列表列为 Name、Location、Category、Subcategory、Technology、Risk、Tags、Standard Ports、Exclude；Tag 单元格用真实 `icon-combo-color{n}`。
  - `CustomAppEditor.js`：Configuration/Advanced/Signatures 三页签；字段包括 Name、Location、`disable-override`、Description、Category、Subcategory（依赖 Category 重新加载）、Technology、Parent App、Risk 1..5、Characteristics（able-to-transfer-file / has-known-vulnerability / pervasive-use / consume-big-bandwidth / used-by-malware / prone-to-misuse / tunnel-other-application / evasive-behavior / tunnel-applications）、Tag 编辑入口；Advanced 包括 Defaults（tcp/udp 端口、IP Protocol 0–255、ICMP/ICMP6 Type 0–255）、Timeout/TCP Timeout/UDP Timeout/TCP Half Closed/TCP Time Wait、Scanning（File Types/Viruses/Spyware/Data Patterns）；Signatures 使用 name/comment/scope/timeout/order-free/and-condition/or-condition 嵌套结构。
  - `OverridePredefinedAppEditor.js`：override 字段包括 risk、timeout/tcp-timeout/udp-timeout/tcp-half-closed-timeout/tcp-time-wait-timeout、alg-disabled、disable-override；会保留无修改字段。
  - `ApplicationTagViewer.js`/`ApplicationEditTagViewer.js`：`tag.member` 特殊值 `empty` 表示 remove-tag-inheritance；支持批量应用/移除标签、DG override/revert。
  - `php/include/Direct.php:300-415`：`editObject` 在 `newId` 存在时调用 XML `rename`；`XmlRequest::rename`（`include/XmlRequest.php:270`）。
- **字段/选项（按路径）**：
  - 自定义 app：`@name` ≤31；`description` ≤1023；`category` 必填；`subcategory` ≤63；`technology` ≤63；`parent-app` ≤127；`risk` 1–5；全部 Characteristics bool；`timeout`/`tcp-timeout`/`udp-timeout` 0–604800；`tcp-half-closed-timeout` 1–604800；`tcp-time-wait-timeout` 1–600；`no-appid-caching`、`file-type-ident`、`virus-ident`、`data-ident`、`alg-disable-capability`、`default.port.member`（`tcp|udp/…`）、`default.ident-by-ip-protocol`、`default.ident-by-icmp-type`、`default.ident-by-icmp6-type`；`signature` standard/combination 的结构化条件；`application-tag.tag.member` 最多 64 项、每项 ≤127，`empty` 为继承移除哨兵。
  - 预定义 override：同名字段子集 `timeout`、`tcp-timeout`、`udp-timeout`、`tcp-half-closed-timeout`、`tcp-time-wait-timeout`、`risk`、`no-appid-caching`、`alg-disabled`，并支持 `disable-override`（CMS）。
  - 应用启用/禁用：不是配置节点，使用 op command `set-application-status` / `set-application-status-recursive` / `get-application-status`；支持 `enable-dependent-apps`。
- **动态/校验/副作用**：
  - 列表由“预定义/内容预览（只读）+ 自定义 + 上述 override/alg-override + application-tag”合成；Enable/Disable 会按 vsys（或 Panorama device-group）写运行时应用状态；不是页面 schema 内的 XML 写入。
  - 应用标签只在 vsys scope，shared/panorama 场景通过 DG override；`empty` 与不存在 tag 的语义不同。
  - 自定义应用/标签命中 Tag::setTag 的自动建标签路径；应用名/成员受 `application` schema 限制；Save 使用 XML `edit` + `rename`（若 `newId`）。
- **原生**：**通用页**。`WebUiScopeEditor` 把 4 个 schema 拆成 4 个 tab，每 tab 是通用 schema 列表/表单。**缺口**：没有统一应用列表（预定义/自定义/内容预览合并且只读标记）；没有 Enable/Disable、Import/Export、Review Policies、Tag 编辑、app-tag 的 `empty` 语义、override 的 DG 覆盖/回退；没有应用列表列（Category/Technology/Risk/Standard Ports/Exclude）；不会从 `/config/predefined/application` 或 content-preview 读取只读项；通用表单没有 app browser 的补全来源。
- **经典**：**通用页**（`ClassicGenericWebUiPage` → CwKit + `WebUiScopeEditor classic` + `ConfigSchemaPage`），与原生同样 4 个 schema 页签，没有统一列表和上述专用动作。
- **建议**：P0 重新建 `ApplicationsPage`：统一列表 + 只读/可编辑来源 + Enable/Disable（op command）+ Application Tags + override/alg-override 表单 + Import/Export/Review；P0 至少让 tag 与 override 的 scope、只读、empty 语义可见；P1 自定义应用表单保留完整签名/超时编辑，并接入 content 预定义补全。

### 2.6 `objects/application-groups` — Application Groups

- **页面/路由/schema**：`webui:objects/application-groups`；schema `devices.entry.vsys.entry.application-group`。
- **真实 WebUI 证据**：
  - `php/objects/ApplicationGroup.php`：`XPATH=/application-group`、`fetchPath=[shared,panorama,vsys]`；`getExtraInfo` 用 `ApplicationFilter->get()` 附加 filters 列表。
  - `js/pan/objects/app/AppGroupViewer.js`：成员 completion 分组为 Application / Application Group / Application Filter；`$.members.member.*` 支持类型映射；列表列为 Name、Location、Members、Applications、Filters、Groups；记录窗体 325px。
  - `AppGroupRenderer` 按应用/过滤器/组分别渲染列。
- **字段/选项**：`@name` ≤31；`members.member` 字符串 ≤63（应用、应用组、应用过滤器的名字）；schema 不包含 description/tags；CMS 场景还有 `disable-override` 与 Location。
- **动态/校验/副作用**：成员来自真实应用/应用组/过滤器补全，包含预定义应用；GROUP 类型成员也计入 Members 但不显示在 Applications/Filters；列表应用组合过滤器列表是 `getExtraInfo` 的只读辅助数据。
- **原生**：`ApplicationGroupsPage.tsx` 专用页，读取当前 vsys 的应用组、自定义应用、application-filter，候选 = 常用应用（`COMMON_APPLICATIONS`）+ 已配置自定义应用 + 已配置过滤器，`allowCustom` 允许手输；不加载已配置 application-group 名称作为候选（手输可能可行但不提示）；不读取预定义应用全集、shared、Panorama。列表显示成员 chips，复制/编辑/删除；保存校验成员字符集与非空。
- **经典**：`ClassicApplicationGroupsPage.tsx` 专用页，读取自定义 application、application-filter、application-group，能区分 apps/filters/groups 列；不支持预定义应用、常见应用补全、手输、shared/Location。Tags 不适用（schema 无 tags）。
- **建议**：P1 补充 **预定义应用全集/组** 候选和搜索（可从 content/device completion 取），并支持已配置 application-group 候选；补充 shared/location 与 disable-override；在成员编辑器中区分应用/过滤器/组并显示来源位置。

### 2.7 `objects/application-filters` — Application Filters

- **页面/路由/schema**：`webui:objects/application-filters`；schema `devices.entry.vsys.entry.application-filter`。
- **真实 WebUI 证据**：
  - `php/objects/ApplicationFilter.php`：`XPATH=/application-filter`、permission 可为 `objects/application-filters` 或 `objects/application-groups`（供 ApplicationGroup 调用）；`fetchPath=[shared,panorama,vsys]`。
  - `js/pan/objects/app/AppFilterViewer.js`：列表 Category/Subcategory/Risk/Technology（hidden）/Tags/Characteristic；记录窗体内嵌 `pan-appfilter-recordform` + app browser；`recordBinderOverride.readRecord/writeRecord` 将 `characteristic.member` 与 `saas-risk.member` / `saas-certifications.member` 拆回/合并。
  - `js/pan/objects/app/AppFilterRecordForm.js`：通过 `Pan.objects.app.AppBrowser` 构造过滤条件（category/subcategory/technology/risk/characteristic/tag/exclude），保存时 `delete` 再写回 `tagging.no-tag=yes` 或 `tagging.tag.member`，`exclude.member` 保留排除；`isValid()` 要求 **filters 至少一个或 exclude 至少一个**；支持 shared 与 CMS `disable-override`。
- **字段/选项**：
  - `@name` ≤31；`category.member`、`subcategory.member`、`technology.member` 字符串；`risk.member` 整数 1–5；characteristic 布尔字段：`evasive`、`excessive-bandwidth-use`、`used-by-malware`、`transfers-files`、`has-known-vulnerabilities`、`tunnels-other-apps`、`prone-to-misuse`、`pervasive`、`is-saas`、`new-appid`（schema 枚举 yes）；`tagging.no-tag=yes` 或 `tagging.tag.member`（≤127）；`exclude.member`（≤63）；`saas-certifications.member`、`saas-risk.member`（来自 AppBrowser 的特殊 SaaS 属性）。
- **动态/联动**：Tag 是“过滤应用是否有标签”，不是对象标签；No tag 与指定 tag 列表互斥；SAAS 风险/认证会归入 characteristic 显示；`exclude` 与 filters 至少一个非空；shared 时位置与 `disable-override` 需保留。
- **原生**：**通用页**。只能按 schema 编辑 boolean/数组字段；**没有 AppBrowser**、没有 App 候选/风险/特征计算，也没有 `filter||exclude` 必填逻辑；SAAS 字段和 no-tag 互斥不会自动维护；无 shared。
- **经典**：**通用页**，同上，仅 CwKit 列表/ConfigSchemaPage 表单。
- **建议**：P0 实现专用 Application Filter 表单（AppBrowser + 条件摘要），至少提供 Category/Subcategory/Technology/Risk/Characteristic/Tag/Exclude 的候选与 `filter||exclude` 校验；P1 支持 SaaS risk/cert、shared/position、`disable-override` 和列表特征列。

### 2.8 `objects/services` — Services

- **页面/路由/schema**：`webui:objects/services`；schema `devices.entry.vsys.entry.service`。
- **真实 WebUI 证据**：
  - `php/objects/Service.php`：`XPATH=/service`、`fetchPath=[predefined,shared,panorama,vsys]`、`tagable=true`；无单独 `ServiceViewer.js`（本快照没有 `Objects/Services` 注册的专用 viewer，字段行为由通用 schema/表单和 `ServiceGroupViewer` 的 `Objects/Services` 跳转共同证明）。
  - `js/pan/objects/ServiceGroupViewer.js`：Service Group 成员 completion 指向 `Objects/Services` 与 `Objects/Service Groups`。
  - schema protocol override 结构见 `protocol.<tcp|udp>.override`。
- **字段/选项**：
  - `@name` ≤63；`description` ≤1023；`tag.member` ≤127×64。
  - `protocol` union `tcp|udp`：`port`（rangelistspec，必填）、`source-port`（可选，rangelistspec）、`override`（no 默认 / yes）；`yes` 下 `timeout` 1–604800；TCP 另有 `halfclose-timeout` 1–604800、`timewait-timeout` 1–600；UDP 的 `timeout` schema 默认 30（但何时写入默认值由 UI 控制）。
  - 预定义服务（`service-http`、`service-https` 等）以只读条目成为真实列表来源；自定义 `Service` 是独立的 `/service` 写入。
- **动态/校验/副作用**：`source-port` 为空表示不限制；端口/范围/列表由服务端 schema 校验；override=yes 下才出现 `timeout` 等字段；UDP 与 TCP 的额外超时字段不同；Tags 可自动创建。
- **原生**：`ServicesPage.tsx` + `components/forms/ServiceForm.tsx`。支持 TCP/UDP、Destination Port、Source Port（默认 `any` 占位、可空）、描述、Tags、复制/删除/搜索。**缺口**：无 `override` 会话超时及 TCP half-close/time-wait；无 UDP 超时默认 30；无 predefined 服务；无 shared/Location；无端口校验（只做非空）；`sourcePort` 字段提交时可能与 schema 的省略语义冲突。
- **经典**：`ClassicServicesPage.tsx`。支持 Name/Description/Protocol/Port/Source Port/Session Timeout（Inherit/Override+timeout）/Tags、复制/删除/CSV；**缺口**：只支持一个 timeout，不写 TCP half-close/time-wait；UDP 默认显示/写 3600（真实 UDP override 默认 30 的 schema）；无 predefined/shared；不展示 `override=no` 时服务端旧附加字段（但保存时保留）；Tags 复选。
- **建议**：P1 原生/经典表单增加 TCP 三个超时与 UDP timeout，按协议/override 显示；把继承值不写/旧值保留逻辑做对；P1 在列表加入 predefined 服务只读行及 Location；P2 接入真实端口校验。

### 2.9 `objects/service-groups` — Service Groups

- **页面/路由/schema**：`webui:objects/service-groups`（handling=existing，route=`serviceGroups`）；schema `devices.entry.vsys.entry.service-group`。
- **真实 WebUI 证据**：
  - `php/objects/ServiceGroup.php`：`XPATH=/service-group`、`fetchPath=[predefined,shared,panorama,vsys]`、`tagable=true`。
  - `js/pan/objects/ServiceGroupViewer.js`：字段 count、`members.member.*` 完成器 Action 中包含 **Service** 与 **Service Group**（`treePath: "Objects/Services"` 和 `"Objects/Service Groups"`）；列表 Name/Location/Members/Services/Tags；Tag 列。
- **字段/选项**：`@name` ≤63；`members.member` 最多任意个、字符串 ≤63（服务或服务组）；`tag.member` ≤127×64。
- **动态/校验/副作用**：成员候选实际包括 **Service Group**（可嵌套），且包括预定义服务；保存时不做客户端递归/环检测，依赖后端校验；Tags 可自动创建；实时列表包含 predefined 行。
- **原生**：`ServiceGroupsPage.tsx` + `ServiceGroupForm.tsx`。支持名称、成员（候选 = 自定义服务 + `COMMON_SERVICES` 硬编码，不含服务组/动态预定义全集）、Tags、复制/删除/搜索。**缺口**：无 Service Group 成员、无预定义全集、无 shared/Location、无端口/服务存在性校验（仅非空）、无实际只读预定义组。
- **经典**：`ClassicServiceGroupsPage.tsx`。支持名称/成员（**仅**当前 vsys `/service` 的自定义服务，不含 predefined 或 Service Group）、Tags 复选、搜索/复制/删除/CSV。**缺口**：同原生，且成员候选更少（连 COMMON_SERVICES 都没有）。
- **建议**：P1 成员候选至少扩展为服务 + 服务组 + 预定义服务；增加环引用提示（后端返回时展示）；P2 增加 shared/Location。

### 2.10 `objects/tags` — Tags

- **页面/路由/schema**：`webui:objects/tags`；schema `devices.entry.vsys.entry.tag`。
- **真实 WebUI 证据**：
  - `php/objects/Tag.php`：`class Tag`、`XPATH=/tag`、`fetchPath=[predefined,shared,panorama]`；构造器在 `vsysName === ""` 时 `fetchAllVsys/fetchAllDG`；`getTagNameMapping` 按类型（address/service/application 等）查已使用标签；`getTagInfo` 输出 `name,location → color`；`setTag`/`addTag` 自动为策略/对象中不存在的标签建空色标签并跳过 `Sanctioned`、`empty`；`Tag::setTag` 没有颜色/注释析构，颜色只在创建/编辑 Tag 或 schema 里写。
  - `js/pan/objects/TagViewer.js`：
    - `Pan.objects.TagColorNameMap`（3–46 行）：41 个可用颜色，顺序不是数字顺序：`color1 Red, color19 Maroon, color42 Chestnut, color5 Copper, color20 Red-Orange, color6 Orange, color21 Yellow-Orange, color15 Gold, color4 Yellow, color13 Lime, color17 Olive, color22 Forest Green, color2 Green, color9 Light Green, color10 Cyan, color23 Turquoise Blue, color24 Azure Blue, color25 Cerulean Blue, color26 Midnight Blue, color3 Blue, color27 Medium Blue, color28 Cobalt Blue, color29 Violet Blue, color30 Blue Violet, color31 Medium Violet, color32 Medium Rose, color33 Lavender, color34 Orchid, color35 Thistle, color36 Peach, color37 Salmon, color38 Magenta, color39 Red Violet, color7 Purple, color40 Mahogany, color41 Burnt Sienna, color16 Brown, color14 Black, color8 Gray, color12 Blue Gray, color11 Light Gray`。
    - 注释明确说明 `color18` 是 placement holder，**留给 Classification Banner，不得用于 Tags**；`TagColorIconMap` 与之对应。
    - 列表字段 `name`、`location`、`color`（icon combo，使用 iconClsMap）、`comments`（列 `dataIndex:'$.comments'`）；`recordForm` 通过 schema 自动生成 name/color/comments；name 字段配置带 `isReadOnlyName` 的可编辑判定与 `__renameable` 覆盖。
    - `PolicyTagViewer`（302 行起）：规则 tag browser，支持按仅第一标签/规则顺序、Rule Order/Alphabetical、按标签过滤规则、拖放标签到规则、批量 Apply Tag/Untag、Move rules、Add New Rule 到标签规则底端；`PolicyTagCellApplytagAction`/`UntagAction` 走 `PoliciesDirect.bulkApplyTagsToPolicies`/`bulkUntag...`；标签点过滤无标签时使用 `(tag/member eq '')`。
  - 其它调用：`php/policies/PoliciesDirect.php:519,563,632` 同样 `Tag::setTag`；`ApplicationTag.php:126`、`PanDirectAbstraction.php:545` 对 `tagable` 对象调用。
  - 现有 PA-UI：`TagsPage.tsx`（已升级）、`ClassicTagsPage.tsx`（已升级）、`src/renderer/src/lib/tagColors.ts`；`references.ts:77-86` `tagUsage`。
- **字段/选项**：
  - `@name`：1–127，正则 schema 为 `^[^]'[]*$`（即不可含 `]`、`[`、`'`）；UI 额外禁止名称重复（新建时）；
  - `color`：可缺省（None）或 41 个枚举值 `color1..color17`、`color19..color42`（无 `color18`）；
  - `comments`：≤1023，可空。
- **动态/校验/副作用**：
  - Tag 是**按位置（vsys/shared 等）分开命名空间**；同一名称可在不同位置存在；`Tag::getTagInfo` 用 `name,vsys` 或 `name,shared` 作为键；`Tag.php` 支持 `fetchAllVsys`。
  - 保存任何 `tagable` 对象（Address/AddressGroup/Service/ServiceGroup/Region/DUG/DeviceObject/ApplicationTag 等）时，如果提交的 tag 不在 `/tag` 中，服务端 `Tag::setTag` 会创建**无颜色/无注释**的新标签；`Sanctioned`、`empty` 不自动创建。
  - 标签删除没有 `Tag.php` 的 `preDelete` 清理逻辑；引用校验主要靠 UI 警告/设备；`getTagNameMapping` 用于反向找出已用标签，真实 WebUI 通过它提供补全。
  - Tag 名称修改需设备支持 `rename` 语义（`Direct::editObject` 检测 `newId` 调 `XmlRequest::rename`）；本次无法联网验证服务器是否级联更新对象/策略引用、是否拒绝重命名被引用标签。
  - 颜色 CSS 的真正像素来自 WebUI 的 `icon-combo-colorN` 样式表；快照未包含 CSS 文件；当前 PA-UI `tagColors.ts` 的 hex 是近似实现，label/顺序可验证，hex/视觉不一定精确。
- **原生（生成时）**：`TagsPage.tsx` 现已支持：name、color、comments、引用计数、复制、编辑、删除、复制保留颜色/注释、颜色色块、中文/英文颜色名；校验 127/1023/禁止字符；保存后 `refresh(['tags'])`。**仍缺**：只能读当前 vsys（`baseXPath` 固定）、没有 Location 列/shared/predefined/多 vsys；**编辑时名称禁用**（不支持重命名）；没有真实 WebUI 的 `TagColorIconMap` icon class/主题色，仅 hex 近似；引用计数来自 `tagUsage(snapshot)` 仅统计 addresses/addressGroups/services/serviceGroups/securityRules/natRules，不统计 Region、DUG、Application Tags、Application Filter tagging 等；不显示“保存对象会自动创建标签”的行为。
- **经典（生成时）**：`ClassicTagsPage.tsx` 已修正颜色映射（使用 `TAG_COLOR_OPTIONS` 与 `tagColorLabel`），支持颜色/注释/复制/删除/编辑/颜色点；**仍缺**：仅当前 vsys、无 Location/shared/predefined/多 vsys、名称编辑禁用（无 rename）、Tags 不是真实 icon combo、引用/删除风险提示不如设备级、与原生同样没有标签浏览器/策略标签交互。
- **建议**：
  - P1 两套页面统一读取 `Tag` 的 shared/predefined/多 vsys 能力，并显示 Location；给名字编辑/重命名建立“设备实测通过后”路径；
  - P1 真实服务端 `Tag::setTag` 自动建标签行为应在 UI 提示，且对象页 Tags 选择器应允许真正的多选补全（含新增/自动创建）；
  - P2 用真实 `icon-combo-colorN` 图标/主题色，弃用近似 hex；将引用统计扩展到所有引用类型；如果有策略页，补 PolicyTagViewer 的 Apply/Untag/Tag Order/Move 逻辑（Policies 任务会覆盖）；
  - P2 删除标签前加后端/引用预检，至少不误导“可安全删除”。

### 2.11 `objects/devices` — Devices

- **页面/路由/schema**：`webui:objects/devices`；schema `devices.entry.vsys.entry.device-object`。
- **真实 WebUI 证据**：
  - `php/objects/DeviceObject.php`：`XPATH=/device-object`、`fetchPath=[shared,panorama,vsys]`、`tagable=true`；`getExtraInfo` 检查 `IoTUtils::isIoTEnabled`、`SoftwareAndContentUtils::getLicenseInfo`/`hasValidIoTLicense`，给出 license 状态。
  - `js/pan/objects/deviceId/DeviceObjectViewer.js`：列表/记录字段来自 `deviceIDCache`：category、profile、model、os、osfamily、vendor；`confidence-score`；Browse Devices 动作；列渲染用 cache 的 display 值。
- **字段/选项**：
  - `@name` ≤31，`description` ≤255，`confidence-score` 70–100 默认 90；
  - `category`、`profile`、`osfamily`、`os`、`model`、`vendor` 都是数组，成员 ≤128 且 schema `max-count=1`（每类最多 1 个值）；实际候选取自设备 Device-ID cache，不是任意手输。
- **动态/校验/副作用**：IoT Security 平台/许可证状态是只读提示；Browse Devices/Device-ID 记录识别属于运行时或额外流程；没有可见的跨 XML 副作用。值域校验由设备/完成器提供，不能仅靠 schema 字符串。
- **原生**：**通用页**（schema 列表 + ConfigSchemaPage），无专用 device-ID 选择器/Browse Devices/license 提示；数组字段能编辑但只能手输/无缓存标签；不能展示 Device ID 名称映射。
- **经典**：**通用页**，同原生；无额外能力。
- **建议**：P1 做专用 DeviceObject 编辑器：读取 deviceID cache 作为候选，只读 license 状态，confidence 校验；P2 接入 Browse Devices 和共享/Location。

### 2.12 `objects/global-protect/hip-objects` — HIP Objects

- **页面/路由/schema**：`webui:objects/global-protect/hip-objects`；schema `devices.entry.vsys.entry.profiles.hip-objects`。
- **真实 WebUI 证据**：
  - `php/objects/HIPObjects.php`：`XPATH=/profiles/hip-objects`、`fetchPath=[predefined,shared,panorama,vsys]`；`getExtraInfo` 调用 `ObjectsDirect::getGlobalProtectStatus`；`HIPObjectAppDetails.php` 提供应用详情。
  - `js/pan/objects/HIPObjectsViewer.js`：Category 垂直页签：General、`$.mobile-device`、`$.patch-management`、`$.firewall`、`$.anti-malware`、`$.disk-backup`、`$.disk-encryption`、`$.data-loss-prevention`、Certificate、`$.custom-checks`；General 中含 `host-info.criteria` 与 `network-info.criteria`；应用数据/证书/HIP 显示大量动态条件。
- **字段/选项（按分支）**：
  - 基本：name ≤31、description ≤255、Location/disable-override。
  - `host-info.criteria`：domain、os、client-version、host-name、host-id、serial-number（各自 `choice` 运算符分支）、`managed`（no/yes）。
  - `network-info.criteria.network`：仅移动设备。
  - `mobile-device.criteria`：passcode-set、jailbroken、disk-encrypted（no/yes）、last-checkin-time（within/not-within）、applications（has-malware/has-unmanaged-app/includes，内含 include/exclude 列表）、model、tag、imei、phone-number。
  - `patch-management.criteria`：is-installed（bool）、is-enabled（no/yes/not-available）、missing-patches（severity、check、patches 列表）；vendor 列表、exclude-vendor。
  - `data-loss-prevention.criteria`、`firewall.criteria`、`anti-malware.criteria`、`disk-backup.criteria`、`disk-encryption.criteria`：is-installed、is-enabled（no/yes/not-available）、real-time-protection（no/yes/not-available）、last-scan-time、product-version、virdef-version、last-backup-time、encrypted-locations（encryption-state is/is-not）等；vendor/product 列表 + exclude-vendor。
  - `custom-checks.criteria`：process-list、registry-key（含 registry-value、default-value-data）、plist；`certificate.criteria`：certificate-profile（只读 profile 引用）、certificate-attributes entry。
- **动态/校验/联动**：每个条件的 is-installed/is-enabled/real-time-protection 之间存在关联（`getIsEnabledCfg`、`getRealtimeProtectionCfg`：is-installed 为否时清空并禁用子字段）；vendor/product 与 exclude-vendor 联动；Path 的可用性随 license/平台变化；应用列表通常来自应用库/content；所有条件不满足时依赖后端拒绝。
- **原生**：**通用页**。schema 可将所有字段展开为表单，但无 Category 垂直页签、无 is-installed→is-enabled 清空/禁用、无 vendor/product 选择器、无证书/应用列表、无 License/GlobalProtect 状态、无 shared/predefined；用户必须手工输入大量字符串/枚举。
- **经典**：**通用页**，同原生。
- **建议**：P0 实现 HIP Object 专用多页签编辑器与条件 builder；P1 至少提供各 criteria 的动态显示/清空、vendor/product 候选和只读 profile 引用；P2 显示预定义/共享与 license 状态。

### 2.13 `objects/global-protect/hip-profiles` — HIP Profiles

- **页面/路由/schema**：`webui:objects/global-protect/hip-profiles`；schema `devices.entry.vsys.entry.profiles.hip-profiles`。
- **真实 WebUI 证据**：
  - `php/objects/HIPProfiles.php`：`XPATH=/profiles/hip-profiles`、`fetchPath=[predefined,shared,panorama,vsys]`；`getExtraInfo` 检查 GlobalProtect 状态。
  - `js/pan/objects/HIPProfilesViewer.js`：字段 name、`location`、`description`、`disable-override`、`match`（textarea + Drawer）；`MiniHIPObjectsViewer` 通过 `ObjectsDirect.getHIPObjectsAndProfiles` 同时加载 HIP Objects 与 Profiles，连接符 AND/OR + NOT checkbox，Location=shared 时仅允许 shared 对象；Drawer 标题 `HIP Objects/Profiles Builder`。
- **字段/选项**：`@name` ≤31、`description` ≤255、`match` ≤2048；match 是带引号的 HIP 对象/组合表达式；schema 仅给出字符串长度，真实 builder 的语法由对象名、AND/OR/NOT 组成。
- **动态/副作用**：`match` 是纯配置引用，不校验对象是否存在（后端/UI 补全负责）；切换 Location 会切换 sharedOnly 过滤；GlobalProtect license 状态是只读提示。
- **原生**：**通用页**（name/description/location? 当前 schema scope 只有 vsys，General 字段；无 builder、无 shared/predefined、无 license 提示）。
- **经典**：`ClassicHipProfilesPage.tsx` 专用页：Name/Description/Match + Add Match Criteria；List 显示 Name/Location/Match/Description。**缺口**：builder 只加载 HIP **Objects**（不加载 HIP Profiles），只有 AND/OR（无 NOT），无 sharedOnly、无 license、无 predefined/shared；match 仍手输，无真实表达式解析/高亮。
- **建议**：P1 补 HIP Profiles 作为成员、NOT、shared 过滤、location/shared/predefined；P1 显示 GP license；P2 支持真实 match 语法校验与错误提示。

### 2.14 `objects/dynamic-block-lists` — External Dynamic Lists

- **页面/路由/schema**：`webui:objects/dynamic-block-lists`；schema `devices.entry.vsys.entry.external-list`。
- **真实 WebUI 证据**：
  - `php/objects/DynamicBlockList.php`：`XPATH=/external-list`，`fetchPath=[shared,panorama,vsys]`；`testSourceUrl`（HTTP/HTTPS、Panorama 拒绝）；`import`（`<request><system><external-list><refresh>`，按 type ip/domain/url/imsi/imei）；`showList`（`list-capacities`）；`getExtraInfo` 读取 `/config/predefined/ip-block-list-v2`、`/config/predefined/url-predefined`，为记录打 `EXTRA.group/order` 并按 1-ip、2-domain、3-url、4-imsi、5-imei 排序；读取 `displayAppendTokensMsgEdl`；`bulkMoveEDL`；`setDisplayAppendTokensMsgPrefNo` 写 preference。
  - `js/pan/objects/ExternalDynamicListsViewer.js`：字段 `$.type`（IP List/Domain List/URL List/IMSI/IMEI/Predefined IP/Predefined URL，UI 取 schema/预定义 enum）、`$.type.<type>.description`、`url`、`certificate-profile`（引用 Certificate Profile 树）、`auth`（Client Authentication，条件显示，仅 HTTPS + 非 None cert profile 时允许用户名/密码）、`recurring.choice`（five-minute/hourly/daily/weekly/monthly，daily/weekly/monthly 有 at，weekly 有 day-of-week，monthly 有 day-of-month）、`expand-domain`（domain）、`exception-list`（Manual Exceptions）、List Entries viewer；`testSourceUrl`、`importDynamicBlockListAction`。
  - `js/pan/objects/externalDynamicLists/EDLViewer.js` 与 `action/ShowEDLCapacitiesAction.js`、`TestDynamicBlockListAction.js`、`ImportDynamicBlockListAction.js`。
- **字段/选项**：
  - `@name` ≤63；`description` ≤255；type union：`ip`/`domain`/`url`/`imsi`/`imei`/`predefined-ip`/`predefined-url`；每类 `url` 默认 `http://`（≤255）、`certificate-profile` 默认 `None`、`auth.username/password`（≤255）、`recurring`（five-minute、hourly、daily.at、weekly.day-of-week+at、monthly.day-of-month+at；`at` 实际 schema 为 2 位小时字符串`"00"`，viewer 时间控件保存时会截取前 2 位）；`expand-domain`（domain，default no）；`exception-list.member`（≤255，最多 100；imsi≤34，imei≤32）。
  - 预定义类型只读，列表名用 `(display-name)` 呈现；预定义 IP/URL 列表的 group/order 渲染固定；列表总条目数/容量由 op command 返回。
  - 默认值：schema `type` 默认 `ip`；真实 Add 弹窗基线（见 `docs/webui-classic-status`）为 **URL List + Every five minutes**，两者不一致需以真实设备为准；Viewer recurring 没有显式默认，由 UI 选择。
- **动态/校验/副作用**：
  - Type 切换会重建/切换对应分支及 exception-list 路径；Client Authentication 仅在 HTTPS 且选择了非 None Certificate Profile 时显示/保留，否则清空；`testSourceUrl` 校验 http/https 且禁止 Panorama；`import` 按当前已存类型刷新；`showList` 读取容量；预定义列表按 group/order 排序且只读；`displayAppendTokensMsg` 为全局 preference 副作用；Domain 类型可 expand-domain。
  - EDL 条目加入 exception-list 是手工排除；真实“List Entries”来自设备对远端列表/预定义列表的运行时展示，不是写入配置；手动列表条目不在配置页编辑。
- **原生**：`ExternalDynamicListsPage.tsx` 专用页。支持 Name/Type/Description/Source、recurring（默认 hourly）、at（2 位小时）、weekday/monthday、expand-domain、预定义类型（仅类型选择，不可给源）；**缺口**：默认类型/频率与真实基线不符（`ip`/`hourly` vs URL List/Every 5 minutes）；无 Server Authentication（certificate-profile 与 auth）；无手动 Exceptions、List Entries、预定义列表合成/排序、Test Source、Import Now、List Capacities、Group By Type、Move Up/Down/Top/Bottom；编辑已有条目时会保留未显示的 auth/cert/exceptions（页面提示），但新建无法配置；无 shared/Location；license/无 `getExtraInfo` 预定义信息。
- **经典**：`ClassicExternalDynamicListsPage.tsx` 专用页。支持 Name/Type/Source/Description、Certificate Profile（自由文本，非下拉）、recurring（5min/hourly/daily/weekly/monthly，默认 url + five-minute）、at、weekday/monthday、Expand Domain（domain）、Manual Exceptions（最多 100）、列表/PDF-CSV。**缺口**：无 Server Authentication（username/password）、无代码侧的预定义列表合成与 List Entries viewer、无 Test Source/Import Now/List Capacities/移动/分组；Certificate Profile 是文本而非真实 Certificate Profile 下拉；exception 只支持手工排除；无 shared/predefined/Location；`append trailing slash` 提示未实现。
- **建议**：P1 补 Server Auth、Certificate Profile 下拉、手动 Exceptions 与只读 List Entries；P1 接 Test Source/Import Now/List Capacities 以及预定义列表只读行；P1 对齐新建默认值；P2 shared/Location、`displayAppendTokensMsg` 提示与全局 preference。

### 2.15 `objects/custom-objects/data-patterns` — Data Patterns

- **页面/路由/schema**：`webui:objects/custom-objects/data-patterns`；schema `devices.entry.vsys.entry.profiles.data-objects`。
- **真实 WebUI 证据**：
  - `php/objects/DataPatterns.php`：`XPATH=/profiles/data-objects`、`fetchPath=[predefined,shared,panorama,vsys]`、`prependEntryName=true`。
  - `js/pan/objects/signatures/DataPatternsViewer.js`：`DataPatternsMap` 内置预定义模式名称/描述；`DataPatternHelper.getMapping()` 从 content 的 `tdb.file-info.file-types/file-groups` 和 `dlp-file-property` 构造 file type/file property 显示名；字段包括 `pattern-type.file-properties.pattern.entry.*`（name、file-type、file-property、property-value）、`pattern-type.regex.pattern.entry.*`（name、file-type.member、regex）、`pattern-type.predefined.pattern.entry.*`（name、file-type.member；description 只读显示）；file type 选择使用 `FileTypeCheckboxTreeSelectionModel` 和 content 分组；change file-type 会清空 file-property。
  - 列表列：Profile、Location、Type、Name、Default File Type、Pattern、Description（hidden）；`Pattern Type` 支持 File Property/Regular Expression/Predefined Pattern（真实映射 label）。
- **字段/选项**：
  - `@name` ≤31；`description` ≤255；
  - `pattern-type` union 默认 `file-properties`：
    - `file-properties.pattern.entry`: `@name` ≤31、`file-type`（字符串，来自 content file types）、`file-property` ≤127（取决于 file-type）、`property-value` 1–256；
    - `regex.pattern.entry`: `@name` ≤31、`file-type.member` multiple 默认 any（实际为 content file types）、`regex` ≤1024；
    - `predefined.pattern.entry`: `@name` ≤1024（预定义模式名）、`file-type.member` 默认 any；Description 只读来自内置/content 映射，不应从配置回写。
- **动态/验证/副作用**：同一 profile 的 pattern-type 是 choice（三选一）；file-property 选项依赖 file-type 且切换清空；预定义 pattern 只能选择/展示，描述由 content 版本变化；`DataPatternHelper` 在 content 版本变化时重载 mappings；没有跨 profile 引用。
- **原生**：**通用页**。能编辑 schema 分支与数组，但没有 Pattern Type 选择器的语义（enum 为 union），没有 file-type/file-property 依赖候选和清空，不会只读展示预定义描述；列表仅有名称 + 摘要。
- **经典**：`ClassicDataPatternsPage.tsx` 专用页。支持 File Properties（名称/文件类型/文件属性/属性值）与 Regular Expression（名称/文件类型列表/正则），校验 1024/127/256 等；保存时只处理这两类，**明确跳过 predefined**（`if childOf(patternType,'predefined') return null`）；File Properties 的文件类型/属性映射是本地子集，不是真实 content 全集；列表 Location 固定 vsys。**缺口**：Predefined 类型未暴露、无 content 驱动的文件类型全量/分组、无 shared/predefined/Location。
- **建议**：P1 通过 schema/content 补齐 file type/file property 候选和 Pattern Type 三态；P2 支持预定义只读行和 content 版本变化；P2 shared/Location。

### 2.16 `objects/custom-objects/spyware` — Spyware（Custom Objects）

- **页面/路由/schema**：`webui:objects/custom-objects/spyware`；schema `devices.entry.vsys.entry.threats.spyware`。
- **真实 WebUI 证据**：
  - `php/objects/CustomSpyware.php`：`XPATH=/threats/spyware`、`fetchPath=[shared,panorama,vsys]`（`predefined=false`）；`ObjectsDirect::importCustomSpyware`/`export.spyware.php`（配置 XML `/config/predefined/threats/phone-home` 与 `/threats/spyware`）。
  - `js/pan/objects/signatures/SignatureViewer.js`：`threatidColumnConfig`/`threatnameColumnConfig`；字段：name/Location、threatname、severity、direction、default-action、comment、cve、reference、vendor、bugtraq（member 多值）、`default-action.block-ip.duration`、signature standard 的 name/order-free/scope/and-condition/or-condition、signature combination 的 order-free/and-condition/time-attribute；`getFields/getColumns/getRecordForm`；`SpywareViewer` 通过 `CustomSpyware`/`getThreatListInfo` 调预定义/组合签名；`getThreatListInfo` 在 `ThreatDirect.php`。
  - `js/pan/objects/CustomThreatGridEditorPanel.js`：Threat Exception 面板，含 ID、Name、IP Address Exemptions、Policy、Category、Severity、Action、Packet Capture；预定义威胁不存在的 default-action 按 `allow`。
- **字段/选项**：
  - `@name` 为威胁 ID，schema 范围 **15000–18000 或 6900001–7000000**（整数）；`threatname` ≤1024；`comment` ≤256；`severity`/`direction` 为字符串（UI 选项来自设备/签名目录，典型 severity Critical/High/Medium/Low/Informational）；`default-action` union：`alert`（默认）、`drop`、`reset-client`、`reset-server`、`reset-both`、`allow`、`block-ip`（`track-by=source|source-and-destination`、`duration` 1–3600）；`cve.member` ≤63、`bugtraq.member` ≤63、`vendor.member` ≤63、`reference.member` ≤256；
  - `signature` union：`standard` 数组 entry（`@name`/comment/`scope=protocol-data-unit`(default) 或 `session`/`order-free` default no/`and-condition` 嵌套 `or-condition` + operator 条件）、`combination`（`time-attribute` 的 interval/threshold/track-by、`order-free`、条件引用 threat-id）。
  - 自定义签名 Viewer 的 import/export 权限、`getThreatListInfo` 显示已选组合威胁详情。
- **动态/校验/副作用**：威胁 ID 范围由 schema/服务端约束；`standard`/`combination` 是互斥 signature union；`block-ip` 才出现 track-by/duration；引用为空时组合签名可能只有高级字段；`export/import` 作用于自定义威胁（`import.spyware.php` / `export.spyware.php`）；修改预定义签名的 exception 不写 threats/spyware，而是写入 profile 的 threat-exception（本页本身不做 exception）。
- **原生**：**通用页**。schema 能把威胁字段显示成表单（包括 nested signature union），但无 threat 目录/组合签名浏览器、无 Import/Export、无组合签名条件构建器、无 threat ID 逻辑提示；无 shared/predefined/Location；列表只名称 + schema 摘要。
- **经典**：**通用页**，同原生；没有专用 `objects/custom-objects/spyware` 页。
- **建议**：P0 专用签名编辑器（Threat ID/Name/References/Default Action/Standard & Combination builder/Import/Export），并复用 Antivirus/Anti-Spyware 的 Threat Exception 面板；P1 展示共享/预定义、license/content 状态。

### 2.17 `objects/custom-objects/vulnerability` — Vulnerability（Custom Objects）

- **页面/路由/schema**：`webui:objects/custom-objects/vulnerability`；schema `devices.entry.vsys.entry.threats.vulnerability`。
- **真实 WebUI 证据**：`php/objects/CustomVulnerability.php`（`XPATH=/threats/vulnerability`、shared/panorama/vsys、predefined=false）；`SignatureViewer.js` 中 `VulnerabilityViewer` 使用相同字段并额外 `affected-host`；`ObjectsDirect::importCustomVulnerability`/`export.vulnerability.php`、`getVulnerabilityForCombinationSignature`、`ThreatDirect.php` 的 `/config/predefined/threats/vulnerability` 查询。
- **字段/选项**：
  - `@name` 为威胁 ID，范围 **41000–45000 或 6800001–6900000**（schema rangedint）；`threatname` ≤1024；`comment` ≤256；`affected-host.client`/`.server`（bool，UI 选择 client/server/client-and-server）；`severity`、`direction`、`default-action`（同 Spyware）；`cve`/`bugtraq`/`vendor`/`reference`；`signature` standard/combination（同 Spyware）。
  - 列表字段与 Spyware 相同并增加 `affected-host` 列。
- **动态/校验/副作用**：威胁 ID 范围不同；host Type 仅 Vuln 有；default-action/block-ip 同 Spyware；组合签名必须引用有效预定义威胁 ID（ThreatDirect 查询，否则报错）；导入导出与预定义威胁浏览（Vulnerability Browser）动作见 `SignatureViewer.js`。
- **原生**：**通用页**，同 Spyware；缺组合签名/导入导出/affected-host 选择器。
- **经典**：**通用页**，同原生。
- **建议**：与 Spyware 共用 P0 专用签名编辑器，并加入 affected-host；P1 处理组合签名的预定义威胁选择和导入导出。

### 2.18 `objects/custom-objects/url-category` — URL Category

- **页面/路由/schema**：`webui:objects/custom-objects/url-category`；schema `devices.entry.vsys.entry.profiles.custom-url-category`。
- **真实 WebUI 证据**：
  - `php/objects/CustomURLCategory.php`：`XPATH=/profiles/custom-url-category`、fetch shared/panorama/vsys；`get` 读取 preference `displayAppendTokensMsgUrlCategory` 到 `__extraInfo`，`setDisplayAppendTokensMsgPrefNo` 写偏好。
  - `js/pan/objects/CustomURLViewer.js`：字段 `name`、`location`、`description`、`$.type`、`url-list` 与 `category-map`（都映射 `$.list.member`，根据 Type 切换）、`$.list.member.*`（补全，附加 `obj/pobj/type`）；`type` 切换会显示 URL List 的 Sites 网格或 Category Match 的 Categories 网格；站点列表支持 Add/Delete/Import/Export、本地分页、去重；`showAppendTokensMsg` 根据 preference 弹出 “Append trailing slash” 提示，可勾选不再显示并调用 `setDisplayAppendTokensMsgPrefNo`；`ImportCustomURLCategoryAction`。
- **字段/选项**：`@name` ≤31 正则 `^[a-zA-Z._-]{1}[ 0-9a-zA-Z._-]*$`；`description` ≤255；`type` 字符串默认 `URL List`（UI 实际选项 `URL List` / `Category Match`）；`list.member` ≤255（URL/域名/类别名），URL List 可按 URL 解析，Category Match 使用类别匹配；schema 不提供列表最大条数（由设备限制）。预定义 custom-url-category 可能只读（PHP fetch predefined）。
- **动态/校验/副作用**：Type 决定 `url-list` 或 `category-map` 写入同一个 `list.member`；URL List 保存前去重；Append trailing slash 是全局 preference 副作用；Import/Export 只在 URL List 视图；Category Match 的候选类别来自设备 URL 类别（不是自由文本）；真实列表的 MATCH 是完整表达式/预览，不是仅前两项。
- **原生**：**通用页**：能编辑 name/description/type/list，但无 URL List/Category Match 网格切换、Add/Delete/Import/Export、去重、trailing slash 提醒、类别候选、predefined/shared；type 只是普通字符串输入（schema 未给 enum），很可能可输入任意值。
- **经典**：`ClassicUrlCategoryPage.tsx` 专用页：Name/Description/Type（`URL List`/`Category Match` 下拉）、多行站点文本框（每行一个）、列表 Name/Location/Type/MATCH（前两项预览）、复制/删除/CSV、长度 255 校验。**缺口**：没有真实 SITES/CATEGORIES 网格与 Add/Delete/Import/Export、未实现 trailing slash 提醒与 preference、Catgory Match 只是同一 list 字段、无真实 URL 类别候选、无 predefined/shared/Location。
- **建议**：P1 将 URL List 改成真实站点网格，并接 Import/Export/去重/前缀提示；P1 Category Match 提供 URL 类别候选；P2 共享/预定义与 Location。

### 2.19 `objects/security-profiles/antivirus` — Antivirus

- **页面/路由/schema**：`webui:objects/security-profiles/antivirus`；schema `devices.entry.vsys.entry.profiles.virus`。
- **真实 WebUI 证据**：
  - `php/objects/AntiVirusProfile.php`：`XPATH=/profiles/virus`、fetch `predefined/shared/panorama/vsys`；`get` 从 `/config/predefined/tdb/decoder` 读取 `decoderDefaultAction` 并加入 `__extraInfo`；`ThreatDirect` 提供 license 状态。
  - `js/pan/objects/AntiVirusProfileViewer.js`：
    - 工具栏 license 提示；
    - 页签/分组 `Action`（`$.packet-capture`、`$.wfrt-hold-mode`、`Decoders` 网格、`Application Exceptions` 网格）、`Signature Exceptions`（`$.threat-exception.entry`，CustomThreatGridEditorPanel）、`WildFire Inline ML`（`mlav-engine-filebased-enabled` + `mlav-exception`）；
    - `decoder.entry` 按预定义 decoder 模板预填、缺项补齐；decoder 字段 `action`、`wildfire-action`、`mlav-action`（`default|allow|alert|drop|reset-client|reset-server|reset-both`）；application exceptions 同 action；
    - `mlav-engine-filebased-enabled.entry` 的 model/action（`enable|enable(alert-only)|disable`，默认 enable），file exceptions（partial hash 等）。
    - URL/动作由 `antiVirusUtil.actionCompletion` 渲染。
- **字段/选项**：
  - 基本：`@name` ≤31、`description` ≤255、`packet-capture` bool、`wfrt-hold-mode` bool；
  - `decoder.entry`: name、`action`、`wildfire-action`、`mlav-action`，action 枚举上述 7 种（schema 默认 default）；
  - `application.entry`: name、`action`；
  - `threat-exception.entry`: name（threat id，正则 `[0-9]+`）、`packet-capture`（disable/single/extended，默认 disable）、`action`（同默认动作，默认 default）、`exempt-ip` 列表等；
  - `mlav-engine-filebased-enabled.entry`: name、`mlav-policy-action`（enable/enable(alert-only)/disable，后者 XML 值实际为 `enable(alert-only)`）、`mlav-exception.entry`: `@name`（partial hash）、`filename` ≤255、`description`。
  - license：Threat Prevention 或 Advanced Threat Prevention；license 不可用/过期时 viewer 显示警告。
- **动态/校验/副作用**：decoder 模板来自 `/config/predefined/tdb/decoder`，新 profile 自动带默认 decoder 行或缺失补行；signature exception 面板依赖 decoder/decoder default actions/威胁目录；MLAV 行可见性依赖 license；不修改 decoder 的旧值可被保留；`action`/`wildfire-action` 下拉包含 `default`（继承预定义 per-protocol action）。
- **原生**：`AntivirusProfilesPage.tsx` 专用页：支持 name/description、packet-capture、WF-RT Hold、decoder 行（name/action/wildfire-action；`KNOWN_DECODERS` 硬编码 + 已保存值）、application 行（name/action；`KNOWN_APPLICATIONS` 硬编码）、保存时保留其他字段；**缺口**：无 Signature Exceptions 面板、无 Threat Exception 数据（会保留旧字段但不显示/不编辑）、无 `mlav-action` 编辑、无 WildFire Inline ML / MLAV models / file exceptions / partial hash、无 `/config/predefined/tdb/decoder` 默认动作解析、无 Threat Prevention license 状态、无 predefined profile / shared / Location、启动时 `packet-capture` 只读自当前配置（不会按 decoder 模板补行）。
- **经典**：**通用页**（非 `CLASSIC_WEBUI_PAGES`），仅有 schema 字段与手动表单；完全缺上述专用交互/模板/例外面板/license。
- **建议**：P0 至少把经典迁到专用页；原生 P0 补 Signature Exceptions、Threat Exception、MLAV 与 license；P1 接 decoder 默认模板和 predefined/shared；P1 增加 mlav-action；P2 完整 MLAV file exceptions 与 UI 展示。

### 2.20 `objects/security-profiles/anti-spyware` — Anti-Spyware

- **页面/路由/schema**：`webui:objects/security-profiles/anti-spyware`；schema `devices.entry.vsys.entry.profiles.spyware`。
- **真实 WebUI 证据**：
  - `php/objects/AntiSpywareProfile.php`：`XPATH=/profiles/spyware`，fetch predefined/shared/panorama/vsys；`get` 读取 `/config/predefined/sinkhole-ipv4` 到 extraInfo；读取外部域名 EDL（`xpathSuffix=/external-list/entry[type/domain]`），预定义 PAN 内容用于 DNS policy；`getProfilesDNSPolicyExtraInfo`、`getCategoryCompletion`、`getExternalList`。
  - `js/pan/objects/AntiSpywareProfileViewer.js`：页签 **Signature Policies**（`rules.entry`）、**Signature Exceptions**（`threat-exception` CustomThreatGridEditorPanel）、**Policies and Settings**（DNS Policies grid、Sinkhole IPv4/IPv6、SVCB/HTTPS/ANY record actions）、**DNS Exceptions**（whitelist + DNS threat exceptions）、**Inline Cloud Analysis**（cloud-inline-analysis、MICA engine rows、inline-exception-edl-url/ip-address）；`PoliciesAndSettings` 仅 Advanced Threat Prevention / Adv Threat Prevention license 才显示 Inline Cloud Analysis；`DNS` 策略来自 external-list type=domain + 预定义 DNS 内容 + DNS security categories；DNS security categories 行坐 action（allow/alert/block/sinkhole）与 packet-capture、log-level。
- **字段/选项**：
  - 基本：name、description、location、disable-override；
  - `rules.entry`（最多 50）：name、`threat-name`（默认 any）、`category`（multiple，默认 any）、`severity.member`（Critical/High/Medium/Low/Informational，前端排序）、`action`（default/allow/alert/drop/reset-client/reset-server/reset-both/block-ip，block-ip 带 track-by=source/source-and-destination 与 duration 1–3600）、`packet-capture`（disable/single-packet/extended-capture，默认 disable）；
  - `threat-exception.entry`: threat id、packet-capture、action、exempt-ip、time-attribute；
  - `botnet-domains.lists.entry`: DNS list rows（name、action sinkhole/alert/allow/block、packet-capture disable/single/extended）；
  - `botnet-domains.sinkhole`: ipv4-address 默认 `pan-sinkhole-default-ip`，ipv6-address 默认 `::1`（仅 IPv4 为合法/非默认时启用 IPv6）；
  - `botnet-domains.rtype-action`: svcb/https/any，allow/block；
  - `botnet-domains.whitelist.entry`: domain/FQDN + description；
  - `botnet-domains.threat-exception.entry`: DNS 签名例外（可勾选启用）；
  - `botnet-domains.dns-security-categories`（由 DNS policy grid 写入类别条目，含 log-level/action/packet-capture）；
  - `cloud-inline-analysis` bool；`mica-engine-spyware-enabled.entry` 引擎/action；`inline-exception-edl-url.member`、`inline-exception-ip-address.member`；
  - `rules` + `threat-exception` 与 license、Threat Prevention license 关系。
- **动态/校验/副作用**：DNS Policies 网格根据 EDL/预定义 DNS 内容/DNS security categories 动态生成，保存时按 type 拆回 `lists.entry`/`dns-security-categories`；DNS sinkhole 默认/合法地址；toggling IPv4 sinkhole 影响 IPv6 可用性；Inline Cloud Analysis 需要 ATP license；Host/签名例外详情通过 op query 显示；Signature Exceptions 与 rules 有匹配/排序关系；Provider 的 EDL 类型固定为 domain。
- **原生**：`AntiSpywareProfilesPage.tsx` 专用页。支持 profile 名称、描述、**rules**（威胁名称、分类、severity 复选、action、packet capture；规则名自动 `rule-N`/未显示名称）、cloud-inline-analysis 开关、whitelist 域名/描述、sinkhole IPv4/IPv6、SVCB/HTTPS/ANY；保留未展示的 botnet lists、DNS categories、threat exceptions、inline exceptions。**缺口**：无 Signature Exceptions（不显示/不编辑）、无 DNS policies grid（不能编辑外部域名 EDL 的 action、DNS security categories、日志级别）、无 Inline Cloud Analysis 的 MICA engine 与 inline exceptions、无 ATP/Threat Prevention license 状态、无 predefined/shared、没有真实规则名编辑/完整威胁补全、没有规则匹配预览；`action` 的 block-ip 虽然有 UI，但字段/联动需与真实一致复核。
- **经典**：**通用页**，只有 schema 形式的全部字段，缺以上所有专用网格、license 条件、动态 defaults/补全。
- **建议**：P0 补经典专用页，并在原生/经典加入 Signature Exceptions、DNS Policies、DNS Exceptions、Inline Cloud Analysis；P1 补规则威胁/severity 候选、license 与 predefined/shared；P2 日志级别、EDL action、DNS 例外启用逻辑。

### 2.21 `objects/security-profiles/vulnerability-protection` — Vulnerability Protection

- **页面/路由/schema**：`webui:objects/security-profiles/vulnerability-protection`；schema `devices.entry.vsys.entry.profiles.vulnerability`。
- **真实 WebUI 证据**：
  - `php/objects/VulnerabilityProtection.php`：`XPATH=/profiles/vulnerability`，fetch predefined/shared/panorama/vsys；`getProfilesVulnerabilityProtectionCustomThreats`、`ThreatDirect` license。
  - `js/pan/objects/VulnerabilityProtectionViewer.js`：页签 **Rules**（`rules.entry`）、**Exceptions**（`threat-exception`，CustomThreatGridEditorPanel）、**Inline Cloud Analysis**（cloud-inline-analysis、MICA engines、inline exceptions）；`rules` 列包含 Rule、Threat Name、CVE、Vendor、Host（client/server/both）、Category、Severity、Action、Packet Capture；`matchingRule...` 支持匹配预览；Inline 依赖 ATP license。
- **字段/选项**：
  - 基本：name、description、location、disable-override；
  - `rules.entry`（最多 50）：name、`threat-name`（默认 any）、`cve.member`、`host`（any/client/server，默认 any）、`vendor-id.member`、`category`、`severity.member`、`action`（default/allow/alert/drop/reset-client/reset-server/reset-both/block-ip + track-by/duration）、`packet-capture`；
  - `threat-exception.entry`：threat id、packet-capture、action、time-attribute、exempt-ip；
  - `cloud-inline-analysis`、`mica-engine-vulnerability-enabled`（entry name + inline-policy-action alert/allow/reset-both/reset-client/reset-server）、`inline-exception-edl-url`、`inline-exception-ip-address`。
- **动态/校验/副作用**：CVE/vendor 按规则过滤、severity 排序；`block-ip` 子字段联动；Exceptions 通过威胁库查询、按 rule 关联；Inline 需 ATP license；规则名/威胁引用补全靠 `cve`/vendor/威胁目录。
- **原生**：`VulnerabilityProtectionProfilesPage.tsx` 专用页。支持 profile 名称/描述、rules（Threat Name、CVE 文本、severity 多选、host、action/block-ip、packet capture；名称自动生成）、cloud-inline-analysis 开关；保留 category/vendor/signature exception/inline exception/其他字段。**缺口**：无 Exceptions 面板、无 Inline MICA engines/inline exceptions、无 vendor-id/category 编辑、无 ATP/Threat Prevention license、无 predefined/shared、无规则名编辑、无真实威胁目录补全。
- **经典**：**通用页**，缺所有上述专用交互。
- **建议**：同 Anti-Spyware：P0 专用页覆盖经典并补齐 Exceptions/Inline；P1 vendor/CVE/威胁库补全与 license；P2 规则匹配预览。

### 2.22 `objects/security-profiles/url-filtering` — URL Filtering

- **页面/路由/schema**：`webui:objects/security-profiles/url-filtering`；schema `devices.entry.vsys.entry.profiles.url-filtering`。
- **真实 WebUI 证据**：
  - `php/objects/URLFiltering.php`：`XPATH=/profiles/url-filtering`、fetch predefined/shared/panorama/vsys；`get` 查询 license（URL Filtering/BrightCloud/PAN-DB/Advanced URL Filtering），把 `license.status` 加入 extraInfo；`getProfilesURLFilteringExtraInfo` 取自定义 URL 类别与 EDL；`getHttpHeaderInsertionCompletion`；`getCustomAndExternalList`。
  - `js/pan/objects/URLFilteringViewer.js`：页签 **Categories**、`URL Filtering Settings`、`User Credential Detection`、`HTTP Header Insertion`、`Inline Categorization`；`Pan.objects.URLFilteringCompositeFields` 为类别网格，列含 Site Access、User Credential Submission；记录表单 800px；`Pan.objects.DynamicClassificationFields` 用于 MICA engines；`URLFilteringCategoriesInspector`。
- **字段/选项**：
  - 基本：name ≤31、description ≤255、location、disable-override；
  - 站点访问类别：`allow`、`alert`、`block`、`continue`、`override` 五个 member 数组（每项类别名称，≤127；每个类别可空）；真实网格还对每类别有 **User Credential Submission Action**（`ucsaction`：allow/alert/block/continue；红字说明 override 不适用于 User Credential Submission）；当 Site Access Action=block 时 User Credential Submission action 强制为 block 且不可编辑；
  - `credential-enforcement`：`mode` union `disabled`（默认）/`ip-user`/`domain-credentials`/`group-mapping`（可带 group mapping 名，≤31，默认 any）；`log-severity` 默认 medium；`allow/alert/block/continue` 四个 member 数组；mode 非 disabled 显示 Log Severity；credential category actions 不含 override；
  - URL Filtering Settings：`enable-container-page` bool（默认 yes，viewer 标记 hidden）、`log-container-page-only` bool（默认 yes）、`safe-search-enforcement` bool（默认 no）、`log-http-hdr-xff` / `log-http-hdr-user-agent` / `log-http-hdr-referer`（默认 no）；`license-expired`（动态字段，当 URL DB 非 paloaltonetworks 时显示 Action On License Expiration）；`dynamic-url`（cloud URL DB 时 true）；`mlav-engine-urlbased-enabled`（引擎/action，由 content/ license 驱动）；
  - `http-header-insertion.entry`: name ≤256（首字符非数字）、`type.entry` 最多 1 条（type name ≤128，正则限制）、`domains.member` 最多 50（≤254）、`headers.entry` 最多 5（header name ≤100、header ≤100、value 1–16384 且不能以空格开头、log bool 默认 no）；
  - `local-inline-cat`（默认 yes）、`cloud-inline-cat`（默认 no）、`mlav-category-exception.member`（≤127）、`mica-engine-urlbased-enabled.entry`（引擎名 + mlav-policy-action allow/alert/block，动态 content）；`mica` 数据在 schema snapshot 中并未完整出现（schema 顶层无 `mlav-engine-urlbased-enabled`，viewer 注释/字段使用，存在 schema/viewer 漂移风险）。
  - 真实类别候选 = 预定义 URL 类别（PAN-DB）+ 自定义 URL 类别 + EDL（EDL 标 `+`，自定义类别标 `*`）；类别动作由 `allow/alert/block/continue/override` 成员数组保存；Category 行在 shared 位置禁止编辑 vsys-specific 类别，EDL vsys-specific 也禁用。
- **动态/校验/副作用**：license 影响 Inline Categorization、URL DB、动态 URL、license-expired；User Credential Detection 仅在非 disabled 时出现 Log Severity/分类动作；Site Access block 联动 User Credential Submission block；HTTP Header Insertion 的 type 只能一个、domains 和 headers 有 max-count；`override` 不用于 User Credential Submission；viewer 把 `dynamic-url` / `mlav` 作为 `pruneIfNotInSchema` 的兼容字段；更新 license/contents 会影响 `mica`/categories/URL DB。
- **原生**：`UrlFilteringProfilesPage.tsx` 专用页：静态内置 URL_CATEGORIES 表 + 每类动作（allow/alert/block/continue/override）+ 8 个 FLAG 开关（safe search、container page、log container page only、XFF/User-Agent/Referer logging、local/cloud inline cat）+ `Cloud inline` 开关；列表/复制/删除/搜索；保存时写入每类显式 action。**缺口**：无自定义 URL Category/EDL 行；无 User Credential Detection；无 HTTP Header Insertion；无动态/MICA 引擎/例外；无 License 状态与 license-expired 动作；无类别候选来自设备（静态 73 个可能不完整/版本差异）；无 Catalog 分组/Inspector；类别默认/显式写入策略是否与真实一致需复核；**当前映射没有 `shared`/Location**。
- **经典**：**通用页**，schema 能编辑 allow/alert/block/continue/override 数组、credential 各数组、header insertion、mlav 等，但没有真实类别网格/候选/联动/license，也没有 `mica-engine-urlbased-enabled` 的完整编辑体验；用户必须手输类别名并容易写错。
- **建议**：P1 实现真实类别网格（预定义+自定义+EDL），补 User Credential Submission 列和 block 联动；P1 补 Credential Enforcement 步骤与唯一选项、Inline/License；P1 补 HTTP Header Insertion 嵌套编辑器；P2 接 license 和 content 动态数据；P2 共享/预定义。

### 2.23 `objects/security-profiles/file-blocking` — File Blocking

- **页面/路由/schema**：`webui:objects/security-profiles/file-blocking`；schema `devices.entry.vsys.entry.profiles.file-blocking`。
- **真实 WebUI 证据**：
  - `php/objects/FileBlocking.php`：`XPATH=/profiles/file-blocking`、fetch predefined/shared/panorama/vsys。
  - `js/pan/objects/FileBlockingViewer.js`：字段 `rules.entry.*.@name`（inline textfield）、`application.member` 默认 `['any']`、`file-type.member` 默认 `['any']`、`direction` 默认 `both`、`action`；记录窗字段 name/description/location/disable-override/rules；列表显示 Name、Location、Rule Name、Applications、File Types、Direction、Action、Description；`rules.entry` 可 inline 编辑，预定义 profile 只读。
- **字段/选项**：`@name` ≤31、`description` ≤255；`rules.entry`：`@name` ≤31、`application.member`（字符串，建议 all applications / 应用候选）、`file-type.member`（file type 候选）、`direction` 枚举 `upload|download|both`（默认 both）、`action` 枚举 `alert|block|continue`（默认 alert）。
- **动态/校验/副作用**：`rules.entry.*` 各成员默认 any；A/F/Direction/Action 需要完整候选；真实列表按 rule 展开；shared/predefined 只读；profile 引用在安全策略中生效，删除/改名会影响策略（由策略层校验）。
- **原生**：`FileBlockingProfilesPage`（`SecurityProfileRulesPage` 的 file-blocking 配置）专用页：Name/Description、规则表（Applications/File Types/Direction/Action），快速添加行；应用候选为 `COMMON_APPLICATIONS` + 自定义应用 + 原始值，文件类型是硬编码 23 项；规则名自动 `rule-N` 且 UI 不提供名称编辑；方向/动作枚举完整；保存后重新读取/保留未展示的 `rules` 字段？具体 `applyEditor` 会按当前规则重建 rules；**缺口**：无预定义 profile/shared/Location、无完整应用/文件类型候选、无规则名称编辑、规则/列视图与真实 inline grid 不同（原生是卡片/表格编辑，真实为 App/Files/DIRECTION/ACTION 的可编辑 grid）、无 license/内容版本。
- **经典**：`ClassicFileBlockingPage.tsx` 专用页：Name/Description、规则表 + nested Rule 弹窗（Name/Applications/File Types/Direction/Action）、列表按 rule 展开、添加/删除/复制/CSV；**缺口**：同样缺 predefined/shared/Location、完整应用/文件类型候选、规则 inline 编辑；规则名称？文档说含 NAME，基本覆盖；经典与原生都是专用但原生规则名默认固定。
- **建议**：P1 建立统一规则网格、应用/文件类型 content 候选与名称编辑；P1 增加 predefined/shared；P2 对齐 profile 预定义行的只读展示。

### 2.24 `objects/security-profiles/wildfire-analysis` — WildFire Analysis

- **页面/路由/schema**：`webui:objects/security-profiles/wildfire-analysis`；schema `devices.entry.vsys.entry.profiles.wildfire-analysis`。
- **真实 WebUI 证据**：
  - `php/objects/WildFireAnalysis.php`：`XPATH=/profiles/wildfire-analysis`，fetch predefined/shared/panorama/vsys；`getExtraInfo` 查 WildFire License / Advanced WildFire License（不满足时 status 提示）。
  - `js/pan/objects/WildFireAnalysisViewer.js`：`rules.entry` 列 Name/Applications/File Types/Direction/Analysis（defaults applications any、file-types any、direction both、analysis public-cloud）；`wfInlineCloudAnalysis` 包含 `cloud-inline-analysis` 和 `mica-engine-wildfire-rules.entry`（inline 规则，direction 默认 upload），只有 Advanced WildFire License 或 CMS 可见；`rrules` / `rules` 页签；recordForm 宽 700。
- **字段/选项**：`@name` ≤47、`description` ≤255；`rules.entry`：name ≤31、`application.member`（默认 any）、`file-type.member`（默认 any）、`direction` `upload|download|both`（默认 both）、`analysis` `public-cloud|private-cloud`（默认 public-cloud）；`cloud-inline-analysis` bool 默认 no；`mica-engine-wildfire-rules.entry`: name、application、file-type、direction `download|both`（默认 upload? schema default no; viewer `defaultValue:"upload"`）、action `allow|block`（默认 allow）；license 输入。
- **动态/校验/副作用**：Inline Cloud Analysis 需要 Advanced WildFire License/CMS；rules 与 inline rules 是两个数组，不能互相替代；默认值由 JS 控制；列表按 rule 展开；profile 名称长度 47 与 rule 名称 31 不同。
- **原生**：`WildfireAnalysisProfilesPage` 专用页：Name（47）/Description、rules（Applications/File Types/Direction/Analysis），默认动作 public-cloud、默认 direction both；**缺口**：无 Inline Cloud Analysis / `cloud-inline-analysis` / `mica-engine-wildfire-rules` 编辑（保留旧字段）、无 Advanced WildFire license 状态、无 predefined/shared/Location、无完整应用/文件类型候选（`COMMON_APPLICATIONS`+硬编码 file type）、规则名自动不显示名称、rules 用表格而非真实 grid。
- **经典**：`ClassicWildfireAnalysisPage.tsx` 专用页：Rules/Inline Cloud Analysis 两个页签；Rules 与 nested rule 弹窗；Inline Cloud Analysis 只有 cloud-inline-analysis 开关，**未实现 mica-engine-wildfire-rules 表格**；缺 Advanced WildFire license、predefined/shared/Location、完整候选；`mica` 字段保存时保留。
- **建议**：P1 补 Inline rule 表格 + license 条件；P1 补全应用/文件类型候选/predefined/shared；P2 让 rules 与真实 inline grid 对齐并补规则名称。

### 2.25 `objects/security-profiles/data-filtering` — Data Filtering

- **页面/路由/schema**：`webui:objects/security-profiles/data-filtering`；schema `devices.entry.vsys.entry.profiles.data-filtering`。
- **真实 WebUI 证据**：
  - `php/objects/DataFiltering.php`：`XPATH=/profiles/data-filtering`，fetch predefined/shared/panorama/vsys。
  - `js/pan/objects/DataFilteringViewer.js`：字段 location 默认 `vsys1`；`data-capture` 开关；rules 网格：`data-object`（从 `Objects/Custom Objects/Data Patterns` 补全，`addRemoteRecordAction`）、`application.member` 默认 any、`file-type.member` 默认 any、`direction` 默认 both、`alert-threshold` 默认 **0**、`block-threshold` 默认 **0**、`log-severity`（informational/low/medium/high/critical）、规则 `@name` 隐藏/自动生成；列表列 Data Pattern/Applications/File Types/Direction/Alert Threshold/Block Threshold/Log Severity；保存/切换 location 会清空失效 data-object。
- **字段/选项**：`@name` ≤64、`description` ≤255、`data-capture` bool；`rules.entry`：隐藏/自动 `@name`（`rule-N`）、`data-object`（必填，Data Patterns 引用）、`application.member`、`file-type.member`、`direction` `upload|download|both`、`alert-threshold` 0–65535 **UI 默认 0**（schema 默认 1）、`block-threshold` 0–65535 **UI 默认 0**（schema 默认 1）、`log-severity` 默认 informational（schema 是 string default informational）。
- **动态/校验/副作用**：data-object 必须存在于 `profiles/data-objects`；不能选 `any`（真实/文档证明了 API 拒绝 any），需要 Data Pattern 对象；位置切换会清空不匹配的 data-object；阈值是 UI 0 默认而非 schema 1，写入时显式 0；rule name 自动，不在 UI 展示。
- **原生**：`DataFilteringProfilesPage.tsx` 专用页：Name（64）/Description、Data Capture、rules 表格（Data Object 下拉只读取当前 vsys data-objects、Applications/File Types、Direction、Alert/Block Threshold、Log Severity），规则自动 `rule-N`、阈值校验 0–65535、移除了 data-object 校验、支持跳转 Data Patterns。**缺口**：**新建默认阈值使用 1**（`alertThreshold: '1'`/`blockThreshold: '1'`；`readText(...,'1')`），与真实 WebUI 默认 0 不符；无 predefined/shared/Location；规则无名称展示；Applications/File Types 是 `COMMON_APPLICATIONS`/硬编码子集；无 content data-pattern 候选（只当前 vsys）；无真实 Data Pattern 相关错误提示。
- **经典**：`ClassicDataFilteringPage.tsx` 专用页：Name/Description/Data Capture、规则表、nested 规则弹窗（Data Pattern 下拉、Applications/File Types、Direction、Alert/Block Threshold、Log Severity），默认阈值 **0**（匹配真实），规则名 `rule-N`；无 predefined/shared/Location，应用/文件类型候选为硬编码子集/自由 text，无 data pattern 全量候选。
- **建议**：P1 修正原生默认阈值 1→0（`readText` 与 quick add），并补 shared/predefined；P2 用 content 候选与 Data Pattern 引用校验；保持经典已正确的 0 默认。

### 2.26 `objects/security-profiles/dos-protection` — DoS Protection

- **页面/路由/schema**：`webui:objects/security-profiles/dos-protection`；schema `devices.entry.vsys.entry.profiles.dos-protection`。
- **真实 WebUI 证据**：
  - `php/objects/DoSProtection.php`：`XPATH=/profiles/dos-protection`，fetch predefined/shared/panorama/vsys。
  - `js/pan/objects/DoSProtectionViewer.js`：字段 type（aggregate/classified），description，`flood` 五个子类（tcp-syn、udp、icmp、icmpv6、other-ip），每类 enable + RED（alarm-rate/activate-rate/maximal-rate/block.duration），tcp-syn choice RED/SYN Cookies（choice 分支含各自 alarm/activate/maximal/block）；`resource.sessions` enabled + max-concurrent-limit；列表列 Type、五类 Flood、Sessions、Description；recordForm 500px。
- **字段/选项**：
  - name ≤31、description ≤255、type `aggregate|classified`（schema 必填，UI 可能可改）；
  - `flood.tcp-syn`: enable（默认 no），choice `red`（alarm 默认 10000/0–2,000,000；activate 默认 10000/1–2,000,000；maximal 默认 40000/1–2,000,000；block.duration 默认 300/1–21600）或 `syn-cookies`（alarm 默认 10000、activate 默认 0、maximal 默认 1000000、block.duration 300）；
  - `flood.udp/icmp/icmpv6/other-ip`: enable + red 同上（alarm 10000、activate 10000、maximal 40000、block.duration 300）；
  - `resource.sessions`: enabled（默认 no）+ max-concurrent-limit 默认 32768（schema 1–4,194,304，viewer 将 maxValue 限制为 4,194,304）。
- **动态/校验/副作用**：TCP SYN 的 RED/Syn Cookies 互斥；Block Duration 在 UI 是高级/可保留（viewer 保留旧值；原生页面不展示 duration 但保存时只重建 rate/choice，**可能清掉/保留不一致**？检查原生 `applyFloodState` 重建 red/syn-cookies 时 removeChildren 后只写 alarm/activate/maximal，会丢失旧 block.duration，需按代码确认：`setText` 只写 alarm/activate/maximal，`removeChildren(node,'red'/'syn-cookies')` 后新建或 clone existing branch 时保留 block 子节点；对 new branch 不存在 block；旧 block 保留于 clone 分支，但若切换分支会丢失）。原生日志：block duration 未展示，切换模式可能丢失原有时长；真实 viewer 保留）。`type` aggregate/classified 可能决定 App/Policy 引用可用性，但在 profile 内是基础字段。
- **原生**：`DosProtectionProfilesPage.tsx` 专用页：Name、Type、description、5 类 Flood（enable、RED/SYN cookies、alarm/activate/maximal 速率；不展示 block.duration）、resource sessions（enabled + max）。校验范围与 activate≤maximal；默认类型 aggregate；保存跳过未展示 block duration 但在切换分支时可能丢失。**缺口**：无 block duration（仅保留部分旧值）、无 predefined/shared/Location、无 schema 的完整 choice/边界提示（部分）、无 JSON/JS 的 type 变更保护。
- **经典**：**通用页**，可用 schema 表单编辑 flood/choice/resource/type；没有动态默认、条件下的隐藏和 block 保留逻辑（由 schema 通用组件处理数组/choice 但不做 JS 业务）。
- **建议**：P1 补 block.duration 编辑和分支保留；P1 经典上专用页与 5 类 flood/sessions 摘要；P2 候选/校验与 shared/predefined。

### 2.27 `objects/security-profiles/gtp-protection` — Mobile Network Protection

- **页面/路由/schema**：`webui:objects/security-profiles/gtp-protection`；schema `devices.entry.vsys.entry.profiles.gtp`。
- **真实 WebUI 证据**：
  - `php/objects/GTPProtection.php`：`XPATH=/profiles/gtp`，fetch predefined/shared/panorama/vsys。
  - `js/pan/objects/GTPProtectionViewer.js`：GTP 检查/关联/过滤/隧道限制/Overbilling/GTP Log；可见性大量基于 `stateful-inspection`、`gtp-5g-http2`、`pfcp.stateful-inspection`、`ueip-correlation` 的互相排斥；RAT 过滤用 property grid；IMSI/APN entry 的 action；PFCP 只有开启 stateful 时显示；GTP-U gtp-in-gtp/user-ip-spoofing、session start/end logs；无 schema 之外的默认值需以 viewer 为准。
- **字段/选项**：
  - name ≤63、description ≤128、location/disable-override；
  - `gtp-inspection.gtp-c.gtpv1-c`: `stateful-inspection` bool；`validity-checks.action` `block|alert`（默认 alert）+ flags reserved-ie/order-of-ie/length-of-ie/reserved-hdr-field/unknown-message（默认 no）；
  - `gtpv2-c` 同（flags 可能无 order-of-ie）；
  - `gtp-inspection.gtp-u`: validity-checks 同（no action? schema action? shared structure? viewer validity checks）、`gtp-in-gtp` `allow|block|alert`（默认 block）、`user-ip-spoofing` 同、`gtpu-content-inspection` bool、`log-at-session-start/end` bool；
  - `gtp-5g-c.gtp-5g-http2` bool；
  - `pfcp`: `stateful-inspection` bool、`check-association-msg`/`check-session-msg`/`check-seq-num` enum（allow/block/alert，默认 allow）、log booleans；
  - `correlation`: `ueip-correlation` bool、`mode` loose/strict（默认 loose）、`source` pfcp/radius（默认 pfcp）、`log-at-ueip-start/end` bool、`up-gtpu` bool（默认 yes）；
  - `filtering`: `imsi-prefix.entry`（name 数字/`*`，≤15，action? viewer property grid）、`apn.entry`（name ≤100，action）、`rat` 13 个 RAT 类型 allow/alert/block；
  - `tunnel-limit.gtp-u.max-tunnel-limit`（默认 0, 0–100,000,000）、`alert-tunnel-limit`（默认 0）；`log-frequency`（默认 100，1–10,000,000）；
  - `overbilling.vsys`；`gtp-log` allowed messages (gtpv1c/gtpv2c/gtpu/gtp-5g/pfcp) + user-location/packet-capture。
- **动态/校验/副作用**：GTP-C（v1/v2/5G HTTP2）与 PFCP 可用性互斥、PFCP stateful 使其它检查置灰；`ueip-correlation` 互斥/禁用 GTP-C/5G/PFCP；`correlation.source`、`up-gtpu` 默认；RAT 过滤 13 项（包括 eutran-nb-iot/lte-m/nr 等）；GTP-5G Http2 开启后部分 RAT 行隐藏；IMSI/APN 导入动作；GTP-U content inspection 关联 UP-GTPU；`overbilling` 与 log allowed messages 属于高级字段。
- **原生**：`GtpProtectionProfilesPage.tsx` 专用页：名称/description、GTPv1-C/v2-C stateful + validity checks、GTP-U（validity、gtp-in-gtp/user-ip-spoofing、content inspection、logs）、5G HTTP2、PFCP（stateful/checks/logs）、IMSI/APN/RAT、UEIP correlation、tunnel limits/log frequency、user-location/packet-capture、启用 GTP 检查按钮；保存校验 UEIP 互斥与部分数值范围；会保留未展示的 allowed messages/overbilling 等。**缺口**：没有真实 viewer 的完整可用性联动（PFCP 与 C/5G 互斥、UEIP 与 GTP-C/5G 互斥、RAT 隐藏等），UI 上允许保存一些真实 viewer 不允许的组合（仅校验 UEIP 互斥）；缺 allowed-message 日志与 overbilling 编辑、缺 predefined/shared、缺 feature/license 条件；动作枚举/默认（validity action alert 等）需复核；输入错误处理与 import IMSI/APN 操作缺失。
- **经典**：**通用页**，schema 字段可编辑但缺所有互斥/条件/日志/overbilling/导入逻辑。
- **建议**：P0 在原生补互斥可用性校验与经典专用页；P1 补 allowed-message/overbilling 和 IMSI/APN 导入；P1 增加 predefined/shared/Location；P2 与真实 viewer 逐项核对默认值/可见性。

### 2.28 `objects/security-profiles/sctp-protection` — SCTP Protection

- **页面/路由/schema**：`webui:objects/security-profiles/sctp-protection`；schema `devices.entry.vsys.entry.profiles.sctp`。
- **真实 WebUI 证据**：
  - `php/objects/SCTPProtection.php`：`XPATH=/profiles/sctp`，fetch predefined/shared/panorama/vsys。
  - `js/pan/objects/SCTPProtectionViewer.js`：profile 字段 name/description/location；SCTP Inspection 下 validity-checks（unknown-chunk、chunk-flags、invalid-length），multihoming（1–8，默认 4），log-setting（7 个 boolean：start/end/init-chunks/heartbeat-chunks/termination-chunks/all-control-chunks/state-failure-events）；Filtering Options 页签：PPID（entry name + ppid + action allow/alert/block）、Diameter（diameter-application-id/code/AVP 等，max 192）、SS7（max 192）；列表列 L3 字段；entry 支持排序/checkbox。
- **字段/选项**：`@name` ≤20（schema；真实 UI 可能 max 31? 以 schema 20）、description ≤255；`sctp-inspection.validity-checks.unknown-chunk`/`chunk-flags` enum `allow|alert|block` 默认 allow，`invalid-length` `allow|block` 默认 allow；`multihoming` 1–8 默认 4；`log-setting` 七项 bool，除 `state-failure-events` 默认 yes、其余默认 no；`sctp-filtering.sctp-ppid.entry` name/ppid/action，`sctp-diameter`、`sctp-ss7`。
- **动态/校验/副作用**：PPID action 只支持 allow/alert/block；PPID 候选由设备补全（content/预定义）；Diameter/SS7 过滤在 schema 中有但 viewer UI 可能只读/保留；日志默认值 state-failure yes；SS7/Diameter 规则数量限制 192；profile 引用在策略中生效。
- **原生**：`SctpProtectionProfilesPage.tsx` 专用页：name/description、validity checks、multihoming、7 log toggles、PPID rules（自动 ppid-N，每行 PS/action）、保留 SS7/Diameter；校验 1–8、范围等。**缺口**：无 SS7/Diameter 编辑、无 predefined/shared/Location、无 PPID 候选库（自由输入）、无 license/feature 条件、无真实 profile 的 ppid 补全/错误提示。
- **经典**：**通用页**，schema 支持全部字段（包括 SS7/Diameter）但无专用行/默认/候选；PPID 为通用数组。
- **建议**：P1 补 SS7/Diameter 表格或至少 schema 全字段；P1 补 predefined/shared；P2 补 PPID 候选/默认与 feature 条件。

### 2.29 `objects/security-profile-groups` — Security Profile Groups

- **页面/路由/schema**：`webui:objects/security-profile-groups`；schema `devices.entry.vsys.entry.profile-group`。
- **真实 WebUI 证据**：
  - `php/objects/SecurityProfileGroups.php`：`XPATH=/profile-group`、fetch shared/panorama/vsys。
  - `js/pan/objects/ProfileGroupViewer.js`：字段 `virus`、`spyware`、`vulnerability`、`url-filtering`、`file-blocking`、`data-filtering`、`wildfire-analysis`、`gtp`、`sctp`，每字段映射 `.member` 并带 Add Remote Record 菜单（对应 Security Profiles 页面）；`$.gtp`/`$.sctp` 字段与列只在 `Pan.global.CONTEXT.isGTPEnabled`/`isSCTPEnabled` 时显示；列表列 Name、Location、7 个 profile 列 + 条件 GTP/SCTP；表单 420px。
- **字段/选项**：`@name` ≤31；`virus.member`、`spyware.member`、`vulnerability.member`、`url-filtering.member`、`file-blocking.member`、`data-filtering.member`、`wildfire-analysis.member` 每个 `max-count=1`（≤63）；`gtp.member`、`sctp.member`（schema 数组无 max-count 1，真实 Viewer 可能只能选一个/条件显示）。可选值来自对应 `profiles/<type>` 的实际 profile（应包含 shared/predefined/panorama/vsys）。Location/disable-override via ObjectViewer；schema 无 description/tags。
- **动态/校验/副作用**：GTP/SCTP 条件列/字段由 feature 开关决定；profile 引用是名字，不复制 profile；真实 WebUI 可以在行内快速打开 Security Profiles（Add Remote Record）创建/选择；profile 被删除/改名会影响组引用（后端校验）。
- **原生**：`SecurityProfileGroupsPage.tsx` 专用页：Name、9 个 `MultiSelect` 类型（Antivirus、Anti-Spyware、Vulnerability Protection、URL Filtering、File Blocking、WildFire Analysis、Data Filtering、Mobile Network Protection、SCTP Protection）；选项只从当前 vsys `profiles/<type>` 读取；列表显示各类型 badge/计数；保存要求至少 1 个成员、成员必须存在。**缺口**：**所有类型都是 MultiSelect**，但 schema 对 7 个核心类型 `max-count=1`（API 可能只接受一个/静默覆盖或报错）；无 predefined/shared/Location；GTP/SCTP 未根据 feature 开关条件显示；没有快速到达 Security Profiles 的链接/创建后返回。
- **经典**：`ClassicSecurityProfileGroupsPage.tsx` 专用页：Name + 7 个 profile 下拉（Antivirus、Anti-Spyware、Vulnerability Protection、URL Filtering、File Blocking、Data Filtering、WildFire Analysis），默认 None；列表显示 7 列；无 GTP/SCTP；**缺口**：缺 GTP/SCTP 条件列、无 shared/predefined、无 inline 跳转、7 个类型使用单选（与 schema 一致，比原生多选风险小）。
- **建议**：P0 原生改为每个类型单值选择（或确认设备支持多选并改 schema 反向），并加 feature 条件；P1 补 shared/predefined 候选和从 profile 到对应页面的返回路径；P2 补 Location/disable-override。

### 2.30 `objects/log-forwarding` — Log Forwarding

- **页面/路由/schema**：`webui:objects/log-forwarding`；schema `shared.log-settings.profiles`。
- **真实 WebUI 证据**：
  - `php/objects/LogForwarding.php`：`XPATH=/log-settings/profiles`、`refreshAfterSave=true`、fetch predefined/shared/panorama/vsys；`getExtraInfo` 读取 `/deviceconfig/setting/logging/enhanced-application-logging/enable` 与 `/logging-service-forwarding/enable`；模板/模板栈参数强制 `xpathId=shared`。
  - `js/pan/objects/logForwarding/LogForwardingViewer.js`：
    - 字段/页面：Name、Location、Description、`match-list.entry`（每次 match：Name、Action Description、Log Type、Filter、用于过滤补全的 `MonitorDirect.getLogForwardingAndSavedFilters`、Send to Panorama、Server profiles SNMP/Email/Syslog/HTTP、Quarantine、Built-in Actions 表格）；
    - `log-type` enum：traffic、threat、wildfire、url、data、gtp、sctp、tunnel、auth、decryption（viewer 依 `isGTPEnabled`/`isSCTPEnabled` 过滤 gtp/sctp）；`filter` 默认 `All Logs`（loose membership），有 Filter Builder 动作；`send-*` 各最多 16 个成员；`send-to-panorama` bool；`quarantine` bool（viewer 只在 traffic/threat/hipmatch/correlation 可启用，否则清空；当前 schema 的 log-type 只含 traffic/threat，hipmatch/correlation 是遗留）；`actions.entry`（Built-in Actions）最多 16：name、type union `integration`（Azure Security Center Integration，默认该值）或 `tagging`（target source-address/destination-address/xff-address/user、action add-tag/remove-tag、registration localhost/panorama/remote.http-profile、tags 最多 16、timeout 0..43200 minutes 默认 0；本版本 viewer 对 xff/target 还有按 log-type 的禁用规则；`timeout` 只在 action 非 remove-tag 时可选）。
    - Enable Enhanced Application Logging：`enhanced-application-logging` 勾选后自动为每个 log-type 添加 `All Logs` + `send-to-panorama` 的 match 行（已存在则跳过），并在保存时校验所有 log-type 是否完整；`getExtraInfo` 中的 `global-enhanced-application-logging` 和 `logging-service-forwarding` 影响该功能是否可用/提示；`Log Forwarding` 的 Built-in Actions 与 `IoT Security Default Profile` 等预定义行。
- **字段/选项**：name ≤63、description ≤1023；`enhanced-application-logging` bool（默认 no）；`match-list.entry` name ≤63、`action-desc` ≤1023、`log-type` enum 10 项（默认 traffic；GTP/SCTP 条件）、`filter` ≤1023 默认 All Logs、`send-to-panorama` bool、`send-snmptrap.member`/`send-email.member`/`send-syslog.member`/`send-http.member`（各最多 16，字符串，真实 UI 是 server profile 选择）、`quarantine` bool、`actions.entry`（上述 Built-in Actions）。列表按 match 展开：Location、Description、Log Type、Filter、Panorama、SNMP、Email、Syslog、HTTP、Quarantine、Built-in Actions。
- **动态/校验/副作用**：增强应用日志会自动创建/检查 match 行；`send-to-panorama`/`quarantine` 按 log type 显示；Server profiles 从 server profile 配置读取（SNMP/Email/Syslog/HTTP）；Filter 从 log type 过滤；Built-in Actions 的 target/xff/action/timeout 有 log-type 约束；`LogForwarding` 的高级字段 `enhanced-application-logging` 需保留；无跨 XPath 写配置（除读取 deviceconfig logging 元信息）。
- **原生**：**通用页**：通过 schema 可编辑 enhanced-application-logging、match-list/actions 等所有字段，但无 match 表格/自动生成规则/条件可见性/server profile 候选/Filter Builder/Built-in Actions 约束/IoT 预定义行；列表只有名称摘要。
- **经典**：`ClassicLogForwardingPage.tsx` 专用页：Name/Description、match 列表（Name/Log Type/Filter/Panorama/Quarantine/SNMP/Email/Syslog/HTTP tags）、嵌套 `Log Forwarding Match` 弹窗；列表按 match 展开；保留 built-in actions 只读。**缺口**：无 enhanced-application-logging 开关与自动补全/校验、无 Built-in Actions 编辑、无 Filter Builder/完整 log filter 候选、无 server profile 下拉（自由标签）、无 predefined `IoT Security Default Profile`、无 shared/Location 范围说明、无 `logging-service-forwarding` 元信息。
- **建议**：P1 增加 Enhanced Application Logging 与自动规则校验；P1 增加 Built-in Actions 编辑/约束、server profile 下拉；P2 补 Filter Builder、预定义行和共享/Location。

### 2.31 `objects/authentication` — Authentication Enforcement

- **页面/路由/schema**：`webui:objects/authentication`；两个 schema scope：`devices.entry.vsys.entry.authentication-object` 与 `shared.authentication-object`。
- **真实 WebUI 证据**：
  - `php/objects/AuthenticationObject.php`：`XPATH=/authentication-object`、fetch predefined/shared/panorama/vsys。
  - `js/pan/objects/AuthenticationObjectViewer.js`：remoteClass `AuthenticationObject`，readSchema 包含 device(vsys+shared)/cms(dg+shared)；字段 name、location、`authentication-method`、`authentication-profile`（可 Add Remote Authentication Profile + 回填 location）、`message`（location=predefined 时禁用/隐藏）；克隆表单仅 name、`serverImplementsClone:false`；列表列 Authentication Method、Authentication Profile；记录窗体通过 `$` 通用 schema。
- **字段/选项**：`@name` ≤31，正则 `^[a-zA-Z0-9 ._-]+$`；`authentication-method` enum `web-form|no-captive-portal|browser-challenge`，**schema 默认 no-captive-portal**；`authentication-profile` 字符串（可选，≤? schema 未写 maxlen，指向 Authentication Profile）；`message` 最多 3200，schema 默认长字符串；Location 见 scope/预定义。
- **动态/校验/副作用**：预定义对象的 message 不可编辑；Authentication Profile 的引用来自 Device > Authentication Profile 的补全，多 vsys 需要 successful copy 到对应 location；对象可被 Authentication 策略引用；克隆仅名称；无运行 op command 副作用。
- **原生**：**通用页**：两个 scope 分两个 tab（vsys/shared），通用 schema 列表/表单；能编辑 name/method/profile/message，但无 Location 列/预定义对象、无预定义只读行、无 Authentication Profile 远程创建/回填、无 `location=predefined` 隐藏 message 逻辑、无克隆名称限制/返回路径。
- **经典**：`ClassicAuthenticationEnforcementPage.tsx` 专用页：同时读取 vsys 和 shared；Name/Location（新建可选 vsys/shared）/Method（web-form/browser-challenge/no-captive-portal）/Profile（读取 shared/authentication-profile 的 datalist）/Message；列表 Name/Location/Method/Profile；复制/编辑/删除。**缺口**：`openCreate` 默认 method=web-form（schema/真实默认应为 no-captive-portal，需核对）、未合成 predefined `default-web-form`/`default-browser-challenge`/`default-no-captive-portal` 行；Profile 为 datalist 非真实下拉/内联新建；无 Authentication Profile 缺失时的返回路径；无 predefined 隐藏 message 逻辑。
- **建议**：P1 修正默认 method、补预定义只读行与 message 隐藏；P1 Profile 改下拉/补全并支持创建后返回；P2 克隆语义与真实一致；P2 preferred Location/共享编辑。

### 2.32 `objects/decryption/decryption-profile` — Decryption Profile

- **页面/路由/schema**：`webui:objects/decryption/decryption-profile`；schema `devices.entry.vsys.entry.profiles.decryption`。
- **真实 WebUI 证据**：
  - `php/objects/DecryptionProfile.php`：`XPATH=/profiles/decryption`、fetch predefined/shared/panorama/vsys。
  - `js/pan/objects/decryption/DecryptionProfileViewer.js`：顶层 Decryption Mirroring（interface、forwarded-only，`pruneIfNoChild`/`pruneIfNotInSchema`）；页签 **SSL Decryption**（Forward Proxy / Inbound Inspection / Protocol Settings）、**No Decryption**、**SSH Proxy**；Forward Proxy 分组 Server Certificate Verification / Unsupported Mode Checks / Failure Checks / Client Extension；Inbound Inspection 分组 Unsupported Mode Checks / Failure Checks；Protocol Settings 分 Protocol Versions / Key Exchange Algorithms / Encryption Algorithms / Authentication Algorithms；viewer 对 min/max version 联动（min>max 自动纠偏）；算法 checkbox 可用性随 min/max version 变化并清空不支持项；No Decryption 的 server-certificate-checks 含 block-expired/untrusted/unknown（schema 快照无 block-unknown-cert；viewer 用 pruneIfNotInSchema）；SSH Proxy 分组。
- **字段/选项**（schema）：
  - `@name` ≤31；`interface`（decrypt mirror port，字符串）；`forwarded-only` bool 默认 no；
  - `ssl-forward-proxy`：block-expired-certificate、block-untrusted-issuer、block-tls13-downgrade-no-resource、restrict-cert-exts、block-unsupported-version、block-unsupported-cipher、block-client-cert、block-if-no-resource、block-if-hsm-unavailable、block-unknown-cert、block-if-sni-mismatch、block-timeout-cert、auto-include-altname、strip-alpn，均 bool 默认 no；
  - `ssl-inbound-proxy`: block-unsupported-version、block-unsupported-cipher、block-if-no-resource、block-tls13-downgrade-no-resource、block-if-hsm-unavailable（默认 no）；
  - `ssl-protocol-settings`: `min-version` enum `sslv3,tls1-0,tls1-1,tls1-2,tls1-3` 默认 tls1-0；`max-version` `sslv3,tls1-0,tls1-1,tls1-2,tls1-3,max` 默认 tls1-2；`keyxchg-algo-rsa/dhe/ecdhe` 默认 yes；`enc-algo-3des/rc4/aes-128-cbc/aes-256-cbc/aes-128-gcm/aes-256-gcm/chacha20-poly1305` 默认 yes；`auth-algo-md5` 默认 no、`sha1/sha256/sha384` 默认 yes；
  - `ssl-no-proxy`: block-expired-certificate、block-untrusted-issuer（默认 no）；viewer 另试 block-unknown-cert；
  - `ssh-proxy`: block-unsupported-version、block-unsupported-alg、block-ssh-errors、block-if-no-resource（默认 no）；
  - 其它可能 schema 外字段 `ssl-forward-proxy.auto-include-altname` 等（均列于 schema）。
- **动态/校验/副作用**：forward/inbound/no-decrypt/SSH 分组页签；mirroring 只有 interface/forwarded-only 存在时显示；min/max version 关系及算法兼容性；`restrict-cert-exts`/`auto-include-altname`/`strip-alpn` 等高级开关按 schema 存在性 prune；SLL-TLS 1.3 相关字段（block-tls13-downgrade/ no resource）需要设备版本/内容；profile fields 是安全策略 `profile` 引用。
- **原生**：**通用页**，schema 可编辑所有字段（包括嵌套 sequence/choice/boolean/enum），但无 3 个语义页签、无 min/max 版本联动、无算法可用性/清空、无 mirroring prune、无 license/设备版本裁剪、无 predefined/shared/Location。
- **经典**：**通用页**，同上。
- **建议**：P1 做专用 Decryption Profile 编辑器（三页签/Forward/Inbound/Protocol/No Decrypt/SSH，复用真实联动）；P1 至少补版本联动与字段 prune；P2 predefined/shared/Location 和设备版本差异。

### 2.33 `objects/sdwan/sdwan-profile` — Path Quality Profile

- **页面/路由/schema**：`webui:objects/sdwan/sdwan-profile`；schema `devices.entry.vsys.entry.profiles.sdwan-path-quality`。
- **真实 WebUI 证据**：
  - `php/objects/SDWANProfile.php`：`XPATH=/profiles/sdwan-path-quality`、fetch predefined/shared/panorama/vsys；`SDWANProfileViewer.js` 使用 `PropertyGridBuilder` 展示 Latency/Jitter/Pkt Loss 三项，每项 threshold/sensitivity；列表列 jitter、latency、pkt loss 摘要；license 检查 `cfg.general.licensed-sdwan`，未启用时禁用 Add/Delete/Clone/Export、表单 hideOK；`cloneForm.hasSameXPathId=true`。
- **字段/选项**：`@name` ≤31；`metric.latency.threshold` 10–3000 默认 100，`sensitivity` low/medium/high 默认 medium；`metric.jitter.threshold` 10–2000 默认 100，`sensitivity` low/medium/high 默认 medium；`metric.pkt-loss.threshold` 1–100 默认 1，`sensitivity` low/medium/high 默认 medium。无 description/tags。
- **动态/校验/副作用**：三指标必须同时/成组编辑（property grid），默认值来自 schema；SDWAN license 是功能级只读状态，未 license 不能创建；被 SDWAN 策略的 `path-quality-profile` 引用。
- **原生**：**通用页**：schema 可编辑 metric sequence/leaves，但无 property grid 三行摘要、无默认单位提示、无 SDWAN license 检查/禁用按钮、无 same-XPath clone 语义。
- **经典**：**通用页**，同上。
- **建议**：P1 做专用 property grid 和 license 状态；P2 补 clone/位置范围与 profile 引用回显。

### 2.34 `objects/sdwan/sdwan-saas-quality-profile` — SaaS Quality Profile

- **页面/路由/schema**：`webui:objects/sdwan/sdwan-saas-quality-profile`；schema `devices.entry.vsys.entry.profiles.sdwan-saas-quality`。
- **真实 WebUI 证据**：
  - `php/objects/SDWANSaaSQualityProfile.php`：`XPATH=/profiles/sdwan-saas-quality`、fetch shared/panorama/vsys（无 predefined）；`SDWANSaaSQualityProfileViewer.js`：`monitor-mode.choice`（adaptive/static-ip/http-https）；static-ip 下 IPv4 address 最多 4 条 + probe-interval，或 FQDN + probe-interval；http-https 下 monitored-url（regex `^http(s)?://.+$`）+ probe-interval（默认 3，3–60）；IPv6 代码注释/未启用；license 检查。
- **字段/选项**：
  - name；`monitor-mode.choice`：`adaptive`（无配置子字段，默认 adaptive）、`static-ip`（`ip-address.entry` 最多 4 个，每项 probe-interval）、`fqdn.fqdn-name` + `probe-interval`、`http-https.monitored-url` ≤255 + `probe-interval` 3–60 默认 3；schema 的 static-ip 还包含 `fqdn.choice`（FQDN）/`ip-address` 选择；license 门控。
  - 选择 `adaptive` 时其他分支不显示；`static-ip` 与 `http-https` 互斥；IPv6 未启用。
- **原生/经典**：均为**通用页**。schema 能编辑 monitor-mode/choice 等字段，但无 Adaptive 说明/条件显隐、无 IPv4 地址对象补全（Address 对象，`Address` 树可 addRemoteRecord）与 FQDN/URL 专用校验、无最多 4/3–60 范围提示（schema 有 max-count 但 generic 未必限制）、无 SDWAN license 门控、无同 XPath clone。
- **建议**：P1 专用 SaaS 监测表单与 license；P2 地址补全、URL/probe 校验与 IPv6 条件预留。

### 2.35 `objects/sdwan/sdwan-dist-profile` — Traffic Distribution Profile

- **页面/路由/schema**：`webui:objects/sdwan/sdwan-dist-profile`；schema `devices.entry.vsys.entry.profiles.sdwan-traffic-distribution`。
- **真实 WebUI 证据**：
  - `php/objects/SDWANDistProfile.php`：`XPATH=/profiles/sdwan-traffic-distribution`、fetch shared/panorama/vsys；`SDWANDistProfileViewer.js`：`traffic-distribution` 三个选项 Best Available Path、Top Down Priority、Weighted Session Distribution；`link-tags.entry`（name、weight 0–100）；Weighted 时显示 weight 列，其它隐藏；license 门控；列表 Link Tags 摘要显示权重。
- **字段/选项**：name ≤31；`traffic-distribution` enum 默认 `Best Available Path`；`link-tags.entry` name（Link-Group）≤255、`weight` 0–100，最多 9 条；无 description。
- **动态/校验/副作用**：模式改变控制 weight 列显隐，非 weighted 时可能不写 weight；link-tags 选项来自接口/Link Group；license 检查。
- **原生/经典**：**通用页**；schema 可见全部字段，但无 weight 条件显隐、无 link-tags 实际候选/Link Group 补全、无 9 条限制/权重和校验、无 SDWAN license、无列表摘要。
- **建议**：P1 专用三模式 + Link Group 选择 + weight 条件；P2 license/shared 与引用检查。

### 2.36 `objects/sdwan/sdwan-error-correction-profile` — Error Correction Profile

- **页面/路由/schema**：`webui:objects/sdwan/sdwan-error-correction-profile`；schema `devices.entry.vsys.entry.profiles.sdwan-error-correction`。
- **真实 WebUI 证据**：
  - `php/objects/SDWANErrorCorrectionProfile.php`：`XPATH=/profiles/sdwan-error-correction`、fetch shared/panorama/vsys；`SDWANErrorCorrectionProfileViewer.js`：activation-threshold（百分比）、mode choice FEC/packet duplication；FEC ratio 5 个枚举 `"10% (20:2)"`、`"20% (20:4)"`、`"30% (20:6)"`、`"40% (20:8)"`、`"50% (20:10)"` 默认 `10% (20:2)`、recovery-duration 1–5000 默认 1000；PD recovery-duration-pd 1–5000 默认 1000；license 门控；列表显示两模式 recovery duration。
- **字段/选项**：name；`activation-threshold` 1–99 默认 2；`mode.choice` `forward-error-correction`（默认）：rate ratio 枚举+recovery-duration；`packet-duplication`: recovery-duration-pd；无 description/tag。
- **动态/校验/副作用**：choice 分支互斥，激活 profile 时比例/恢复时长仅当前分支有效；license 门控。
- **原生/经典**：**通用页**；schema 能编辑 choice/leaves，但无条件清空/保留策略、无 license、无摘要/默认提醒；通用页可能同时保留两个分支的旧值。
- **建议**：P1 专用 choice 表单+license；P2 与真实默认/单位/valid 范围对齐。

### 2.37 `objects/schedules` — Schedules

- **页面/路由/schema**：`webui:objects/schedules`；schema `devices.entry.vsys.entry.schedule`。
- **真实 WebUI 证据**：
  - `php/objects/Schedule.php`：`XPATH=/schedule`、fetch shared/panorama/vsys（predefined=false），`prependEntryName=true`。
  - `js/pan/objects/ScheduleViewer.js`：`recurrence` 字段默认 daily；`ScheduleViewerTimesPanel`：daily（startTime/endTime 行）、weekly（dayOfWeek/startTime/endTime）、non-recurring（startDate/startTime/endDate/endTime）；`getRecurrence`/`setRecurrence`/`setTimes` 转换；周表 dayOfWeek 选项 sunday..saturday，时间校验 `hh:mm`，non-recurring 转 `YYYY/MM/DD@HH:MM-YYYY/MM/DD@HH:MM`；列表 Recurrence、Times；recordForm 700。
- **字段/选项**：
  - `@name` ≤31；`schedule-type` union：
    - `recurring.weekly.sunday..saturday.member`：每段 `HH:MM-HH:MM`，regex 严格 11 字符；每个星期可选数组；
    - `recurring.daily.member`：每段 `HH:MM-HH:MM`；
    - `non-recurring.member`：`YYYY/MM/DD@HH:MM-YYYY/MM/DD@HH:MM`，regex 严格 33 字符，年份四位、月日/时间合法性由 schema；
  - `ScheduleViewer` 默认 recurrence daily；Schema 无 default on schedule-type；无 description/tags。
- **动态/校验/副作用**：Daily/Weekly/Non-recurring 三态 radio，切换写入对应分支；UI 校验时间格式与开始<结束（真实 viewer 时间字段有 `validTimeFn`；native/classic都有本地校验），非重复日期有起止先后；周表每天可多时间段；保存后影响策略 `schedule` 引用；shared/Location/DG override 由 ObjectViewer 支持但 PA-UI 仅 vsys。
- **原生**：`SchedulesPage.tsx` 专用页，支持 Weekly/Daily/Non-Recurring 三模式、每星期多时间段、每天多时间段、非重复日期/时间、时间范围校验、空天/名称重复、复制/删除/搜索、候选默认 Monday 或 09:00–17:00；**缺口**：无 Location/shared/predefined、无真实 WebUI 的“周一..周日行”布局/更多周表结构、默认/空态与真实不完全一致；日期格式与本地时区处理需核对。
- **经典**：`ClassicSchedulesPage.tsx` 专用页：Daily/Weekly/Non-recurring、起始/结束时间表格、周星期列、Non-recurring `YYYY/MM/DD@HH:MM`；复制/删除/CSV；**缺口**：仅 vsys，删除最后一行而非真实选中行（文档已指出），无共享/predefined；其他功能大体覆盖。
- **建议**：P2 增加 shared/Location；P2 对齐真实表格删除/选择行为；P3 时间/日期边界与设备时区核对。

---

## 3. 跨页面通用缺口与架构建议

### 3.1 位置、预定义与引用来源（最高优先级）

真实 WebUI 的实现模式是 PHP class 的 `fetchPath`（`shared`、`panorama`、`predefined`、`vsys`）加上 JS 端的 `location` 字段和 `getExtraInfo` 提供只读/预定义/额外资源；PA-UI 的 `webui-config-pages.json` scopes 90% 只有 `devices.entry.vsys.entry.*`，没有 description 的 location/predefined 来源。建议：

1. 在对象页模型中增加“来源作用域”描述（不是只靠 schema path），对每个 objects 页依据 PHP `fetchPath` 支持至少 `vsys` + `shared`；有 `predefined` 的页面增加只读来源（`/config/predefined/...`）；Panorama 设备组作为单独 scope 或明确禁用。
2. 所有列表增加 Location 列，读取 `@loc`/`__recordInfo`；编辑 shared 对象时禁用/隐藏 vsys-only 分支；保留 `disable-override`（Panorama）。
3. 公共参考解析器：从设备读取完整对象集合（当前/共享/预定义），为标签、地址、地址组、区域、服务、服务组、应用、应用组、应用过滤器、安全配置文件、认证配置文件、证书配置文件、server profiles、Data Patterns、URL 类别/EDL 提供统一 completion，而不是只从 `snapshot`。

### 3.2 通用 schema 页的能力与限制

- 原生通用：`WebUiConfigPage` 未映射到专用组件时使用 `WebUiScopeEditor` 非 classic 分支：列表只有 `name` + 摘要；编辑渲染 `ConfigSchemaPage`。它能处理 schema 的 `union`/`choice`/`array`/`enum`/required/optional，但它不是业务表单：没有动态候选、JS 联动默认、op command、只读来源、license、inline 子编辑器、复杂校验与列表列。
- 经典通用：`ClassicGenericWebUiPage` → `WebUiScopeEditor classic`：列表多显示最多 3 个 schema 叶子列，`ConfigSchemaPage` 在 CwDialog 内；能力边界同原生。它没有真实 WebUI 的特定 grid/弹窗、分页后的操作按钮与跨页返回。
- 结论：不能把 18 个经典通用页和 17 个原生通用页视作“功能对齐”；它们仅提供 schema 级可编辑性。高优先级对象页应升级为专用页，至少要有真实列表列、选项来源、校验、默认值和动态显示。

### 3.3 标签（Tags）专用建议

- 数据模型：Tag 是位置作用域对象，`name`、`color`（41 个真实值，无 color18）、`comments`；对象上的 tags 是名称引用，`empty` 是策略/应用标签继承移除哨兵，`Sanctioned` 是系统保留预定义。
- 真实服务端保存会为 `tagable` 对象的未知 tag 自动创建；这意味着 UI 的标签选择器可以允许输入新标签，或至少在“新建标签”失败时能提示后端行为。当前两套页面按已有 tag 列表选择，不能反映自动创建，也不会刷新 snapshot 中的 tags。
- 颜色：当前 `tagColors.ts` 的 41 个 label/顺序与 `TagColorNameMap` 一致，但 hex 为近似；真正视觉应使用 `icon-combo-colorN` 类（如 `icon-combo-color1`）与主题 CSS，不应用自造 hex 代替。
- 重命名：真实 TagViewer 的 name 字段以 `isReadOnlyName`/`__renameable` 决定可用性；服务端改名通过 `rename` 请求。当前原生/经典 Tags 页面编辑时都禁用 name，**重命名语义尚未实现**；在设备确认引用传播前不建议直接以 `edit` + 改 `entry@name` 实现（可能只改名称而不更新引用或 API 拒绝），应使用设备的 rename 动作并验证策略/对象引用。
- 引用统计：`tagUsage(snapshot)` 目前只覆盖 addresses/addressGroups/services/serviceGroups/securityRules/natRules；应补 Region、DUG、Application Tag 关联、Application Filter `tagging`、HIP/策略真正使用的 tag、policy tags 等；最好从设备反向 `getTagNameMapping` 读取已用标签映射。
- 策略标签浏览器：`PolicyTagViewer` 的 Apply/Untag/Move/Add Rule/First Tag/Rule Order 等属于 Policies 页面范围，建议与 Policies 任务一起实现；Tags 资源层需要提供按角色/位置读取标签颜色和已用映射。

### 3.4 返回路径与跨页闭环

真实 WebUI 使用树形导航 + Drawer + Add Remote Record，在对象编辑中可直接跳转创建关联对象并返回（例如 Application Group → Applications、Address Group → Addresses/Regions、Service Group → Services、Dynamic User Group → Tags、HIP Profiles → HIP Objects、Data Filtering → Data Patterns、URL Category → URL categories/EDL、Security Profile Group → 各 Security Profile）。当前 PA-UI：

- 多数专用页只有“保存后 reload 当前列表”，没有把相关对象的新建/编辑结果带回正在编辑的父表单；
- 原生仅 `DataFilteringProfilesPage` 提供“前往 Data Patterns”按钮；其余没有明确的创建后返回路径；
- 通用 schema 页的关联字段是手输字符串，不会自动刷新完成器，也没有“新建后自动填入”的逻辑；
- 建议新做对象页时统一实现 `remoteCreateAndReturn` 模式（打开子页面/抽屉、保存后返回并刷新当前表单候选），至少覆盖 Address Group→Address/Region、Service Group→Service、Application Group→Application/Filter、HIP Profile→HIP Object、Data Filtering→Data Pattern、Security Profile Group→Profile、URL Filtering→URL Category/EDL、Authentication→Authentication Profile。

### 3.5 默认值/校验差异清单（当前已确认）

| 页面 | 真实 WebUI / schema / viewer | 当前原生 | 当前经典 | 风险 |
| --- | --- | --- | --- | --- |
| Data Filtering | viewer 阈值默认 0，范围 0–65535；schema 默认 1 但 UI 写 0 | 新建/读取缺省用 1 | 新建/读取 0（正确） | 原生阈值与真实默认不一致 |
| Services | UDP override timeout 默认 30；TCP 额外 half-close/time-wait | 无 override/附加超时 | UDP 也按 3600 显示/写 | 超时语义错误 |
| Addresses | IP Wildcard 示例 `10.20.1.0/0.0.248.255`；FQDN Resolve | 提示 `255.255.255.0`，无 Resolve | 提示/校验同样缺 Resolve | 输入格式误导、缺 DNS 解析 |
| EDL | 真实 Add 基线 URL List/Every 5 minutes（文档抓取）；schema 默认 ip | 新建 ip/每小时 | 新建 url/5 分钟 | 原生默认不一致 |
| Security Profile Groups | 7 个核心类型 schema max-count=1；GTP/SCTP 条件显示 | 所有类型 MultiSelect 可多选 | 7 类型单选，无 GTP/SCTP | 原生可能产生 API 不接受的多选 |
| Authentication | schema method 默认 no-captive-portal；预定义 message 禁用 | 通用表单不预填/不显示 predefined | 新建默认 web-form，无 predefined | 默认值/只读行为不一致 |
| File Blocking / Wildfire | viewer 规则名 `@name` 可编辑并显示 Name | 自动 rule-N，无名称编辑 | Classic 有规则名称字段（大致） | 原生无法保留/编辑规则名 |
| Tags | 127 名称长度、41 颜色、color18 保留、comments 1023 | 已实现，name 编辑禁用 | 已实现，name 编辑禁用 | 缺重命名/共享/predefined/真实引用 |
| Profile Group / EDL / Application | 多 scope 统一/条件显示 | 4 tab 或 2 tab | 同 | 语义被拆散，缺统一列表 |

## 4. 建议的改造顺序（Objects 视角）

1. **P0 架构前置**：对象来源（vsys/shared/predefined/panorama）与 Location 模型；统一的对象候选/引用服务（address/address-group/region/service/service-group/application/application-filter/application-group/profile/tag/auth-profile/certificate-profile/server-profile/URL category/EDL/data-pattern）。不先做这个，后面各页会不断重复硬编码当前 vsys。
2. **P0 页面**：Applications（统一工作区 + application-tag + override/alg-override + enable/disable）、Application Filters（App Browser）、Security Profiles（至少 predefined 只读 + Antivirus/Anti-Spyware/Vulnerability/URL Filtering 专用）；HIP Objects；Custom Spyware/Vulnerability 专用签名编辑器。
3. **P1**：Tag（共享/位置/rename/引用/自动建标签提示）；Address Group（Address Group/Region 成员、动态成员查看/标签构造器）；Service Group（Service Group/预定义服务、嵌套提示）；Security Profile Group（单选修正、feature 条件、shared/predefined、返回路径）；Log Forwarding（Enhanced Application Logging + Built-in Actions）；GTP/SCTP 专用/条件；EDL server auth/list entries/import；Data Patterns predefined/content；Decryption Profile 专用联动。
4. **P2**：SDWAN 四页（license + 条件字段 + 引用）、Devices（device-ID cache）、SaaS/Path/Dist 专用交互；经典所有 profile 专用页；补真实弹窗基准（Region/Services 等）。
5. **P2/P3**：字段默认/校验细节统一、颜色图标类、策略标签浏览器（与 Policies 任务协同）、Location 共享对象跨页操作、所有列表的返回/刷新与 focused 选择。

## 5. 未能完全确认/需要设备或补充源码验证的点

1. **真实 Tag 重命名与引用传播**：`TagViewer.js` 中 name 字段通过 `isReadOnlyName`/`__renameable` 参与可用性，服务端 `Direct::editObject` 在收到 `newId` 时发 `rename`；但快照未包含 `CommonViewerConfig.isReadOnlyName` 的实现，无法确认 Tag 页面是否允许重命名，以及设备是否允许重命名被策略/对象引用的标签并自动更新引用。需要 `.94` 真机验证：创建 Tag → 地址引用 → 重命名 → 策略/地址引用是否跟随。不要在未验证前用本地 `edit` 改 entry@name 模拟 rename。
2. **Predefined 只读行与 shared/Panorama 的可见性**：不同页面 PHP `fetchPath` 的 `predefined` 开关组合不完全一致（如 Region 无 predefined、LogForwarding 注释“must be false”但值 true、URL Category 有 predefined）；这些行是否在单 vsys、Page 默认内容/许可下出现，需用目标设备/11.1.4 WebUI 与真实 API 返回确认。
3. **Region/Service 真实专用 UI**：Region React Viewer 源文件不在快照，真实 Add 弹窗在仓库既有记录中也未抓取；Services 无独立 ServiceViewer 源文件。其字段布局/默认/校验细节部分来自 schema 与真机截图/既有文档，不是完整 JS 实现。
4. **Tag 颜色 hex**：快照缺 WebUI CSS，`icon-combo-colorN` 的准确颜色值无法从此快照验证；当前 `tagColors.ts` 的 label/顺序可对齐，但 hex 只能作为近似。
5. **应用/安全配置 profile 的选项全集**：Applications 的完整预定义应用库、Application Filter 的风险/特性候选、URL Filtering 的 URL 类别全集与动态属性、Threat 目录（severity/direction），都由 content/tdb/URL DB 在运行时提供；本次没有设备/content 快照，无法枚举全部取值，只给出 schema/JS 中能确认的集合与来源。
6. **License/feature 条件实测**：GTP/SCTP 开关、IoT Security license、Threat Prevention/ATP、WildFire/Advanced WildFire、URL Filtering/PAN-DB license、SD-WAN license 的具体启用条件与错误提示，需要目标设备状态或设备访问；本次只依据 PHP extraInfo/JS avail 代码。
7. **API 写路径与并发**：所有页面最终保存格式（单字段 put/edit vs 整 entry replace）、是否自动补全默认字段、是否保留未知字段，依赖 PAN-OS 服务端；本报告对“保留旧字段”的判断依据当前 PA-UI 代码（多为克隆后只重建部分子节点），未用真机逐字段对比。
8. **并发改动**：生成报告时 `TagsPage.tsx`/`ClassicTagsPage.tsx`/`tagColors.ts` 有并行工作树修改；本报告已按当时最新代码记录，但最终合并前需再次核对 tag 相关状态与测试。`src/main`、`AppShell` 等也存在并行修改，不影响本报告的 Objects 页面判断，但可能改变导航/路由映射。

## 6. 证据索引（按主要文件）

- 对象列表 PHP：`/tmp/webui93/php/objects/{Address,AddressGroup,Region,DynamicUserGroup,CustomApplication,ApplicationTag,ApplicationGroup,ApplicationFilter,Service,ServiceGroup,Tag,DeviceObject,HIPObjects,HIPProfiles,DynamicBlockList,DataPatterns,CustomSpyware,CustomVulnerability,CustomURLCategory,AntiVirusProfile,AntiSpywareProfile,VulnerabilityProtection,URLFiltering,FileBlocking,WildFireAnalysis,DataFiltering,DoSProtection,GTPProtection,SCTPProtection,SecurityProfileGroups,LogForwarding,AuthenticationObject,DecryptionProfile,Schedule,SDWAN*}.php`
- 对象列表 JS：`/tmp/webui93/js/pan/objects/` 下同名 Viewer 与 `app/`、`addressGroups/`、`dynamicUserGroups/`、`externalDynamicLists/`、`signatures/`、`logForwarding/`、`decryption/`、`sdwan/`、`deviceId/`、`common/` 子目录
- 应用/策略/标签服务端：`/tmp/webui93/php/objects/ObjectsDirect.php`、`/tmp/webui93/php/objects/ThreatDirect.php`、`/tmp/webui93/php/include/Direct.php`、`/tmp/webui93/php/include/PanDirectAbstraction.php`、`/tmp/webui93/php/include/XmlRequest.php`、`/tmp/webui93/php/policies/PoliciesDirect.php`
- content/预定义/标签数据：`/tmp/webui93/php/objects/Tag.php`、`DynamicTag.php`、`ThreatDirect.php`、`DataPatternsViewer.js`、`AntiVirusProfileViewer.js`、`AntiSpywareProfileViewer.js`、`URLFilteringViewer.js`
- PA-UI schema/配置：`src/renderer/src/assets/webui-config-pages.json`、`src/renderer/src/assets/panos-schema.json`、`src/renderer/src/lib/configSchema.ts`、`src/renderer/src/lib/webuiConfig.ts`
- PA-UI 页面：`src/renderer/src/pages/{WebUiConfigPage,WebUiScopeEditor,ConfigSchemaPage,ClassicGenericWebUiPage,ClassicWebUiConfigPage,TagsPage,ClassicTagsPage,AddressesPage,AddressGroupsPage,ApplicationGroupsPage,RegionsPage,SchedulesPage,ExternalDynamicListsPage,SecurityProfileGroupsPage,SecurityProfileRulesPage,AntivirusProfilesPage,AntiSpywareProfilesPage,VulnerabilityProtectionProfilesPage,UrlFilteringProfilesPage,DataFilteringProfilesPage,DosProtectionProfilesPage,GtpProtectionProfilesPage,SctpProtectionProfilesPage,ServicesPage,ServiceGroupsPage,Classic*Page}.tsx`、`src/renderer/src/components/forms/*`、`src/renderer/src/lib/tagColors.ts`、`src/renderer/src/lib/references.ts`
- 既有审计：`docs/webui-graphical-pages.md`（Objects 章节）、`docs/classic-webui-status.md`、`docs/COVERAGE.md`

---

_报告结束。以上结论仅基于本地源码/快照，未连接真实设备，未修改源码。_
