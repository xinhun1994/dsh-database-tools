# dsh-database-tools · Client 面板验证报告

- **结论：✅ 通过**（浏览器验证 0 console 错误 / 0 页面异常 / 0 失败请求 / 0 HTTP 4xx-5xx）
- 验证对象：`dsh-database-tools/client.js`（侧栏入口 + 主面板）
- 验证时间：2026-10-22 17:58（北京时间）
- 验证方式：`test/panel/` 独立静态 harness（mock `window.__ModuleLoader__`、mock React/ReactDOM、mock `fetch`），
  用无头 Chrome（Playwright 驱动，1440×900）跑完整交互脚本
- 原始机器可读日志：[`browser-verify.log.md`](./browser-verify.log.md)（54 步逐条结果）

---

## 1. 如何复跑

```powershell
cd D:\ai-product\dsh-plugins\dsh-database-tools

# 1) 语法 + locale 字典一致性自检（zh/en 键集、占位符、源码 key、slots 注册）
node --check client.js
node test/panel/check-keys.mjs

# 2) 启动面板预览（零依赖静态服务器，只监听回环高位端口）
node test/panel/serve.mjs
#    → 页面：http://127.0.0.1:47821/
```

- 默认端口 `47821`；端口被占用时自动向上试 8 个端口，也可 `node test/panel/serve.mjs --port 47899`
  （或环境变量 `DSH_DB_PANEL_PORT`）。
- 停止：`Ctrl+C`。验证完请务必关掉，不要留着占端口。
- 打开页面后按第 4 节的步骤操作即可；或直接用浏览器工具按同样选择器重放（选择器全部是
  `data-ddb-*` / `data-dsh-*` 稳定属性，见第 5 节）。
- 预览页的三个开关（便于看空/错/加载态）：
  - `?empty=1` —— 连接列表为空（空状态文案）
  - `?error=1` —— `GET /connections` 返回 500（错误横幅 + 重试）
  - `?slow=1`  —— 每个 mock 响应延迟 2.5s（加载骨架）

### React / ReactDOM 的来源

预览页用**真实** React 18.3.1 UMD 开发版（不是自制 shim），由 `serve.mjs` 映射到 `/vendor/*`：

1. `--react-umd <目录>`（目录内同时有 `react.development.js` 与 `react-dom.development.js`）
2. 环境变量 `DSH_REACT_UMD_DIR`
3. 自动探测，依次尝试：`<plugin>/node_modules`、本机 `~/.dsh/profiles/node_modules`、
   npm 全局 `@deepseek-ai/dsh/node_modules`、`D:\ai-product\deepseek-harness\node_modules`（含 `.pnpm` 展开）

本次实际命中：`D:\ai-product\deepseek-harness\node_modules\.pnpm\react@18.3.1\...` 与
`...\react-dom@18.3.1_react@18.3.1\...`。页面**不依赖任何外网 CDN**，也不启动 DSH 进程。

---

## 2. harness 组成（`test/panel/`）

| 文件 | 作用 |
| --- | --- |
| `index.html` | 预览页外壳：仅 `#app` + 4 个 `<script>`（vendor React → mock-api → client.js → harness.js）；内联 `--dsw-alias-*` 亮/暗两套主题变量（模拟 DSH 主题 token） |
| `mock-api.js` | mock `window.__ModuleLoader__` + `window.fetch`：连接列表（MySQL 只读 / PostgreSQL 可写 / 达梦 / Redis）、保存、删除、测试成功、执行结果（2 条成功语句 + 1 条失败）、`window.__mockRequests` 记录 |
| `harness.js` | 迷你 DSH 外壳：执行 `factory(require)`、提供 `slots`/`locale` 服务、渲染侧栏入口 `sidebar.panellist` 与 `main` 面板，并带主题/语言切换 |
| `serve.mjs` | 零依赖静态服务器（`node:` 内置模块），映射 `/client.js` 到插件真实文件、`/vendor/*` 到本地 React UMD |
| `check-keys.mjs` | 静态自检：zh/en 键集与占位符一致、源码里 `t('…')` 全部存在、动态 key 族完整、侧栏 `order: 35` 与 `main` 面板 key 正确、无 `console.log` |
| `screenshots/` | 本报告的截图证据 |
| `browser-verify.log.md` | 浏览器工具生成的原始逐步骤日志 |

---

## 3. 验证结论

| 项 | 结果 |
| --- | --- |
| 浏览器交互脚本（54 步） | ✅ 全部通过 |
| console 错误 | ✅ 0 |
| 页面未捕获异常 | ✅ 0 |
| 失败请求（网络） | ✅ 0 |
| HTTP 4xx/5xx | ✅ 0 |
| `node --check client.js` | ✅ 通过 |
| `node test/panel/check-keys.mjs` | ✅ 通过（zh 116 key / en 116 key，键集与占位符完全一致） |
| 硬编码颜色（`#hex` / `rgb()` / `hsl()`） | ✅ 无（全部走 `--dsw-alias-*`） |
| `console.*` 残留 | ✅ 无 |
| `CSS_TEXT` 常量 / `<style data-dsh-plugin-css>` | ✅ 各 1 个 |

---

## 4. 已验证功能矩阵

| 功能（契约第 4 节） | 验证方式 | 结果 |
| --- | --- | --- |
| 侧栏入口 + `main` 面板，`order: 35` | harness 侧栏渲染出「数据库工具」并切到 `main`；`check-keys.mjs` 断言 `order === 35`、`main.key === 'database-tools'` | ✅ |
| 连接卡片列表 | 4 张初始卡 + 新增后 5 张；断言名称、类型徽章（MySQL / PostgreSQL / 达梦 / Redis）、`host:port/库`、只读/可写、密码已配置/未配置 | ✅ |
| 卡片「测试」 | mock 返回 `ok:true` + `serverVersion`，断言卡片内出现「连接成功（MySQL 8.0.36，12 ms）」 | ✅ |
| 卡片「编辑 / 删除」 | 编辑打开表单并回填；删除走 `window.confirm` + `POST /connections/delete`（代码路径 + mock 路由就位） | ✅ |
| 新增表单 | 点「新增连接」展开；类型下拉逐个切换 **Redis→6379、Oracle→1521、MySQL→3306、PostgreSQL→5432、达梦→5236**，每步断言端口输入框值 | ✅ |
| 表单字段 | 名称、主机、端口、用户、密码、库名/服务名（提示随类型变化）、schema、允许写操作开关、密码已保存时可「清除密码」 | ✅ |
| 密码留空不改 | 编辑已配置密码的连接：密码框 `type=password` 且不回显、placeholder 含「留空表示不修改」；不填密码保存后断言请求体**没有** `password` 字段，且 `id`、`allowWrite` 保留 | ✅ |
| 表单内「测试连接」 | 编辑态可用（断言出现表单内测试结果） | ✅ |
| 新增连接未保存时「测试」 | 按契约 `POST /connections/test` 只接受已有 id，故该按钮禁用并提示「新增连接需先保存后才能测试连接」（见第 7 节偏差 1） | ✅ |
| SQL 工作区 | 连接下拉、行数上限（1–5000）、等宽文本域、Ctrl+Enter 执行、运行按钮 | ✅ |
| 只读 / 可写差异 | 可写连接出现「执行写脚本」；切回只读连接断言该按钮**不存在**且出现只读提示 | ✅ |
| 写操作二次确认 | 点「执行写脚本」弹出 confirm，断言文案含「允许写操作」；确认后 `POST /execute` 请求体 `allowWrite: true`，结果区变为「1 条语句 / 影响 3 行」 | ✅ |
| 结果按语句分卡片 | 三条语句 → 2 张成功卡 + 1 张错误卡，`data-ddb-statement="1..2"` | ✅ |
| 状态行数字正确 | 断言第 1 条「查询 / 返回 5 行 / 耗时 12 ms / 5 列 / 已截断，仅显示前 5 行」；第 2 条「更新 / 影响 3 行 / 耗时 21 ms / 该语句没有返回列」；汇总「3 条语句 · 总耗时 86 ms」 | ✅ |
| 结果表格 | 列头来自 `columns`，5 行数据渲染（含中文、数字、`paid/pending/refunded`） | ✅ |
| NULL 灰色 | `null` 单元格渲染为 `NULL` 且带 `.ddb-null` 灰色样式（断言存在） | ✅ |
| 错误卡中文 | 「错误 / 第 3 条语句失败 / ORA-00942: 表或视图不存在（示例错误…）」，并显示「脚本在第 3 条语句处中断」 | ✅ |
| 最近 20 次历史 | 执行后出现历史条目「17:56:06 · 分析库 PostgreSQL」+ 语句首行 + 成功/失败徽标；点击回填到 SQL 文本域（断言 value 含 `missing_table`）；上限 20 常量 `HISTORY_LIMIT` | ✅ |
| Redis 连接提示 | 选中 Redis 连接后文本域 placeholder 含 `GET key / HGETALL / SCAN 0 MATCH user:* COUNT 100`，标题旁提示同步切换 | ✅ |
| 空状态 | `?empty=1`：断言「还没有配置任何数据库连接」+ 引导文案 + 新增入口 | ✅ |
| 加载态 | `?slow=1`：断言「正在读取连接列表…」+ 骨架块 | ✅ |
| 错误态 | `?error=1`：断言「读取连接列表失败：…」中文横幅 + 「重试」按钮 | ✅ |
| 亮/暗主题 | 切 `data-theme=dark` 后断言 `.ddb-page` 背景色随 `--dsw-alias-bg-base` 变化（非透明） | ✅ |
| zh/en 全量文案 | 切 English 后断言 Database Tools / Connections / SQL workbench / Recent runs / Add connection；`check-keys.mjs` 校验 116 key 全量对齐 | ✅ |

---

## 5. 可复用的稳定选择器（验证脚本用）

- 连接卡片：`[data-ddb-connection="<id>"]`、类型徽章 `[data-ddb-type]`、测试结果 `[data-ddb-test="done"]`
- 表单：`[data-ddb-form="connection"]`、字段 `[data-ddb-field="type|name|host|port|user|password|database|schema|allowWrite|clearPassword"]`
- 表单动作：`[data-ddb-action="form-save|form-test|form-cancel"]`，表单错误 `[data-ddb-form-error]`
- 列表动作：`[data-ddb-action="add|refresh"]`，卡片动作 `[data-ddb-action="test|edit|delete"]`
- 工作区：`[data-ddb-field="connection|sql|maxRows"]`、`[data-ddb-action="run|run-write"]`
- 结果：`[data-ddb-results="true"]`、`[data-ddb-result="ok|error"]`、`[data-ddb-statement="n"]`、`[data-ddb-status]`
- 历史：`[data-ddb-action="history"]`
- 外壳：`[data-dsh-panellist]`、`[data-dsh-main]`、`[data-dsh-toggle="theme|locale"]`

---

## 6. 截图证据（相对本报告目录）

| 截图 | 内容 |
| --- | --- |
| [`screenshots/panel-light-results-viewport.png`](./screenshots/panel-light-results-viewport.png) | 亮色 · 中文：SQL 工作区 + 两张成功结果卡 + 错误卡（视口） |
| [`screenshots/panel-light-results-full.png`](./screenshots/panel-light-results-full.png) | 亮色 · 中文：整页（连接卡片 → 工作区 → 结果 → 历史） |
| [`screenshots/panel-light-form.png`](./screenshots/panel-light-form.png) | 亮色：编辑表单展开（类型/端口/密码/schema/允许写操作） |
| [`screenshots/panel-dark-full.png`](./screenshots/panel-dark-full.png) | 暗色 · 中文：整页（主题变量生效） |
| [`screenshots/panel-en-results-viewport.png`](./screenshots/panel-en-results-viewport.png) | 亮色 · English：结果区（en 字典全覆盖） |
| [`screenshots/panel-empty-state.png`](./screenshots/panel-empty-state.png) | 空状态（`?empty=1`） |
| [`screenshots/panel-error-state.png`](./screenshots/panel-error-state.png) | 错误态（`?error=1`，中文横幅 + 重试） |
| [`screenshots/panel-loading-state.png`](./screenshots/panel-loading-state.png) | 加载态（`?slow=1`，骨架 + 加载文案） |

> 整页截图说明：面板真实布局是「外层固定 + 内部滚动」（`.ddb-page` 100% 高 + `.ddb-scroll`），
> 所以 `panel-*-full.png` 在截图前用一段**仅存在于验证过程**的样式把内部滚动临时展开，只为一次看到全部内容，
> 不改动 `client.js` 的任何样式。

---

## 7. 与契约的偏差 / 需要 Lead 知悉

1. **新增连接无法直接「测试连接」**：契约 §3 的 `POST /connections/test` 只接受 `{ id }`（已保存连接），
   而 §4 要求新增表单里也有「测试连接」。面板实现为：编辑已有连接时可测；新增（无 id）时按钮禁用并提示
   「新增连接需先保存后才能测试连接」。若希望新增时也能预检，需要 Host 增加一个接受临时连接参数的测试路由
   （不在我的写入范围，未擅自新增）。
2. **执行中途失败按「部分结果 + 错误卡」展示**：`POST /execute` 中途失败时 Host 返回 HTTP 200 + `ok:false`
   + `results` + `failure`，面板不抛错，而是渲染已完成语句卡 + 红色错误卡 + 「脚本在第 N 条语句处中断」。
   只有响应既没有 `results` 又带 `error` 时才当作整体错误横幅。与 §3「失败返回 `{ok:false,...}`」一致。
3. **结果摘要数字由面板本地化计算**：使用 `rowCount` / `affectedRows` / `durationMs` / `truncated`，
   **没有**直接显示 `StatementResult.message`（该字段是 Host 侧中文，直接展示会破坏 en 界面）；`message` 仍被解析保留。
4. **单元格类型展示**：对象/数组值用 `JSON.stringify` 转字符串；`null` 与 `undefined` 都显示为灰色 `NULL`
   （契约只说 null → 灰色 NULL，`undefined` 一并按 NULL 处理）。
5. **`GET /password` 未调用**：`API.password` 常量已按契约登记，但面板的「密码是否已配置」直接使用
   `GET /connections` 的 `passwordConfigured`（更少一次请求）；`clearPassword` 走保存路由的字段。
6. **`GET /schema` 未使用**：面板当前不含表/列浏览 UI（契约第 4 节未要求），常量保留备用。
7. **表单「测试连接」按钮的禁用策略**：只对未保存连接禁用（见偏差 1），本机 mock 下已验证编辑态可用。

---

## 8. harness 局限

- 所有 `fetch` 都是页内 mock，未经过真实 HTTP，因此本报告**不覆盖** Host 路由的真实行为
  （那属于 `test/host.test.mjs` 与 Lead 的端到端验证）。
- 未接真实数据库；执行结果与错误文案均为样例数据，仅用于验证面板渲染与交互。
- 未试图修改 `~/.dsh` profile、未启动 DSH 进程、未 `npm install`。

---

## 9. 2026-10-23 交互改版复验（折叠卡片 / 二级弹窗 / 收起最近执行）

- **验证时间**：2026-10-23 09:36–09:39（北京时间）
- **验证方式**：`node test/panel/serve.mjs` 起本地预览，Playwright 有头 Chrome 依次在 1440×1000 与 900×700 视口操作；
  结果 0 console 错误 / 0 页面异常 / 0 失败请求 / 0 HTTP 4xx-5xx。
- **截图**：`screenshots/ui-collapsed.png`（默认收起）、`ui-card-expanded.png`（展开一张卡片）、
  `ui-modal.png`（新增连接二级弹窗）、`ui-history-expanded.png`（执行后展开最近执行）。

| 交互 | 预期 | 结果 |
| --- | --- | --- |
| 连接列表默认态 | 每张卡片只有「类型标签 + 连接名 + 只读/可写状态 chip」，无地址/按钮；`aria-expanded="false"`；页面加载无弹窗 | ✅ 全部收起 |
| 点左侧三角展开 | 出现地址、密码状态、schema 与「测试/编辑/删除」；`aria-expanded="true"` | ✅ |
| 再点三角收起 | 详情区卸载，状态复位 | ✅ |
| 点名称按钮 | 不展开，只把该连接设为当前 SQL 连接（边框高亮、工作台下拉同步） | ✅ |
| 点卡片其它区域 | 不展开也不收起 | ✅ |
| 收起态状态 chip | 只读/可写常驻显示；可写时用 warn 色；展开后的详情区不再重复该 chip | ✅ |
| 多卡片独立 | 同时展开两张互不影响；收起一张另一张保持展开 | ✅ |
| 展开不再隐式选中 | 展开/收起只改展开态，选中只由「点名称」或工作台下拉决定 | ✅ |
| 新增连接 | 点「新增连接」弹出居中二级弹窗（`role=dialog`、遮罩 `position:fixed` 铺满视口、宽度 ≤760px、标题「新增连接」） | ✅ |
| 弹窗初始焦点 | 焦点在「名称」输入框，可键盘直接录入 | ✅ |
| 弹窗关闭 | `Esc`、右上角 ×、点击遮罩（`mousedown` 落在遮罩本身）三条路径均关闭且不保存 | ✅ |
| 弹窗校验 | 空名称直接保存 → 弹窗内出现中文错误、弹窗不关闭 | ✅ |
| 弹窗保存 | 填完保存 → 弹窗关闭、出现成功提示、新卡片出现且默认收起 | ✅ |
| 修改连接 | 展开卡片点「编辑」→ 弹窗预填名称/主机/账号，标题带连接名，密码不回显（占位「已保存，留空表示不修改」） | ✅ |
| 编辑取消 | 取消后弹窗关闭、卡片保持展开、数据不变 | ✅ |
| 窄视口 900×700 | 弹窗仍居中留边距、表单多列不横向溢出、所有字段可见 | ✅ |
| 最近执行默认态 | 标题行只有标题 +「共 0 条」计数，不渲染列表；`aria-expanded="false"` | ✅ |
| 执行后 | 计数变「共 1 条」但仍保持收起（不打扰当前结果） | ✅ |
| 点标题展开 | 渲染历史条目；点条目把 SQL 回填编辑器；再点收起列表卸载 | ✅ |
| 英文/暗色 | 切换 en 无缺键（计数显示 `1 runs`、`title="Expand"`）；暗色主题下弹窗有背景色、变量生效 | ✅ |

---

## 10. 2026-10-23 达梦 dmp 导出 / 导入复验

- **验证时间**：2026-10-23 10:42–10:47（北京时间）
- **验证方式**：`node test/panel/serve.mjs` + Playwright 有头 Chrome（1400×1000）；`test/panel/mock-api.js` 新增四个
  `/dm/dump/*` mock（内存任务：导出 0.9s 完成、导入 4s 完成，便于观察运行中状态与取消）。
- **截图**：`screenshots/ui-dump-modal.png`（导出弹窗）、`screenshots/ui-dump-jobs.png`（任务列表与日志）。

| 交互 | 预期 | 结果 |
| --- | --- | --- |
| 按钮只出现在达梦卡片 | MySQL / PostgreSQL / Redis 卡片展开后没有 dmp 按钮 | ✅ |
| 只读连接 | 「导入 dmp」禁用；「导出 dmp」可用 | ✅ |
| 可写连接 | 两个按钮都可用 | ✅ |
| 导出弹窗 | 标题「导出 dmp · 连接名」、目录默认 `D:\dm-dump`、字段 directory/file/mode、无确认勾选 | ✅ |
| 导出默认值 | 范围默认「按 Schema」，Schema 输入框自动填入连接的 Schema（`FRAMEWORK2_361` / `SYSDBA` 各自正确），不改任何字段可直接提交并启动任务 | ✅ |
| 导出范围 | 选项为 整库 / 按 Schema / 按表；选按 Schema 时才出现 Schema 输入框 | ✅ |
| 启动导出 | 弹窗关闭、顶部提示「已启动……的 dmp 任务」、任务区出现、页面不含明文密码 | ✅ |
| 任务区默认态 | 没有任务时整块不渲染；有任务时默认收起 | ✅ |
| 展开任务 | 显示类型 chip、连接名、状态、耗时、文件路径、完整命令（`USERID=SYSDBA/***@…`）、日志 | ✅ |
| 轮询 | 运行中状态在 ~2.5s 内刷新为「成功」，出现退出码 0 与完成日志 | ✅ |
| 导入弹窗 | 标题「导入 dmp」、字段含 directory/file/mode/tableAction/confirm；同名表选项 `skip/append/truncate/replace` | ✅ |
| 导入默认值 | 范围默认「按 Schema」且 Schema 预填连接的 Schema；确认框默认不勾选 | ✅ |
| 导入未确认 | 点「开始」在弹窗内提示「导入前请先勾选确认项」，不发请求 | ✅ |
| 导入确认后 | 勾选确认 + 填文件名 + 选「截断后导入」→ 启动成功，任务状态「运行中」并带「取消任务」按钮 | ✅ |
| 取消任务 | 点取消后状态变「已取消」，日志追加 `[已取消]`，取消按钮消失 | ✅ |
| 主机拒绝 | 用未配置密码的达梦连接导出 → 弹窗保持打开并显示主机的「没有配置密码」中文错误 | ✅ |
| 英文 | 切 en 后弹窗无 `dump.*` 未翻译 key，标题 `Export dmp`、标签 `Directory` / `Export scope` | ✅ |
| 布局 | 弹窗不横向溢出、不高于视口，所有字段可见，任务日志区有宽度 | ✅ |
