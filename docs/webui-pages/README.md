# WebUI 配置菜单逐页映射

本目录保存从 PAN-OS WebUI 实际配置菜单到原生配置页的原始映射数据；应用使用的最终资源是
`src/renderer/src/assets/webui-config-pages.json`，由 `scripts/merge-webui-pages.py` 合并生成。

- `policies.json`、`objects.json`、`network.json`、`device-setup.json`、`device-rest.json`：按 WebUI 叶页面 id 记录标题、路径、作用域、备注。
- `scope-labels-zh.json`：最终页面内作用域标签（含合并标签）的中文名称；来自 PAN-OS WebUI zh_CN 官方语言包，官方缺失项或组合标签由本项目补充。
- 菜单树来源为 WebUI 实际侧栏；英文/中文菜单标题保存在 `src/renderer/src/assets/webui-config-tree.json`。

合并规则（最终页面以此为准）：

1. 覆盖 WebUI 配置菜单的全部 132 个叶页面：10 个策略、37 个对象、36 个网络、49 个设备。
2. 原始映射将外观接近现有页的页面标为 `existing`。由于 Security、NAT、Applications、Services、Tags、External Dynamic Lists、Zones、Virtual Routers 的旧原生页缺少字段，最终构建把这 8 页改为 `config`（使用完整 schema 表单）；仅地址、地址组、应用程序组、服务组保留精细原生页。
3. 策略作用域直接指向 `rulebase.*.rules`（Security 包含默认规则），日志设置页指向 `shared.log-settings.*.match-list`，便于页面直接显示条目列表。
4. 同一页面多个页签读取同一 schema 节点时合并为一个作用域，标签以 ` / ` 连接（例如 Setup 的 Management / Services / Interfaces / Accounting、Certificates 的 Device / Trusted CA、DHCP Server / Relay）。
5. 12 个运营/状态页保留 `exclude` 及原因；它们没有对应的 XML 候选配置容器。
6. 合并脚本逐项校验 schema 路径存在、根节点类型允许、不是 hidden/internal，且只能把 `devices.entry` 与 `devices.entry.vsys.entry` 作为 entry 名称步骤。

当前最终统计：132 个页面（116 config、4 existing、12 exclude），204 个作用域。

重新生成（需要先同步 schema 与菜单树资源）：

```bash
python3 scripts/merge-webui-pages.py
```
