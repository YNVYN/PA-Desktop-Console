# WebUI 侧栏图标

`src/renderer/src/assets/webui-icons/` 保存经典 WebUI 风格的菜单图标，`src/renderer/src/lib/webuiPageIcons.tsx`
同时提供经典风格与原生风格的图标入口。

## 经典风格（真实 WebUI 图标）

- 来源：PAN-OS WebUI 侧栏菜单树使用的 `/images/treemenu/...` 静态 PNG 图标。120 个 mapped 页面
  （`handling` 为 `config` 或 `existing`）均已下载，文件名由页面 id 将 `/` 替换为 `--` 得到，
  例如 `objects/addresses` → `objects--addresses.png`。
- 每个文件都校验为真实 PNG（非空、PNG 魔数、有效 IHDR 宽高），没有使用 HTML 登录页或占位图。
- 图标源本身会对不同菜单项复用同一张图片：120 个文件中有 25 个与另一页面内容相同（例如多个
  路由协议共用同一图标）。这里按 WebUI 的对应关系逐页保留了自己的文件，未做替换或伪造。
- `getWebUiMenuIconUrl(pageId)` 通过 Vite 的 `import.meta.glob('../assets/webui-icons/*.png')`
  取得资源 URL；未映射或缺少资源的 id 返回 `undefined`。

## 原生风格（Lucide）

- 每个 mapped 页面在 `webuiPageIconNames.ts` 中映射到一个语义匹配的 `lucide-react` 图标名，
  120 个图标名互不相同。`webuiNativePageIcons.ts` 使用具名 import 建立页面 id 到 `LucideIcon`
  的映射，不引入全量 `* as Lucide`，以保留 tree-shaking；未知 id 回退到 `FileQuestion`。
- 图标名均经当前 `node_modules/lucide-react` 的导出检查。分类页面不复用同一个图标。

## 校验

`tests/webuiIcons.test.ts` 对照 `webui-config-pages.json` 检查：
120 个 mapped 页面与图标映射一一对应、每页 PNG 存在且有效、原生图标组件两两不同。


应用本身图标使用仓库提供的原始徽标，移除白底并做透明背景与圆角处理；界面左上角显示缩写 PDC 文本，徽标图像不替换为文字。
