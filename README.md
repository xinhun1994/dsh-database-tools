# dsh-database-tools

数据库连接插件：让 AI 通过 `db_*` 工具连接 **达梦（DM）**、**Oracle**、**MySQL**、**PostgreSQL**、**Redis**，
执行 SQL 查询、DDL/DML 脚本与 Redis 命令；同时在 DSH Web 侧栏提供一个面板，用来维护连接、测试连通性、
手写 SQL 并直接看结果表格。

默认**只读**：连接默认拒绝一切写操作，只有把某个连接显式改成「允许写操作」后，才可能通过
`db_execute`（还要 `confirm: true`）或面板的「执行写脚本」按钮写库。

## 功能

- **五个数据库一个入口**：达梦、Oracle、MySQL、PostgreSQL、Redis。SQL 类数据库共用一套语句切分、
  只读判定与结果整形；Redis 用自研 RESP2 客户端执行命令脚本。
- **AI 工具**：模型可以列出连接、测试连通性、执行只读查询、查看表/列结构，批准后执行写脚本。
- **侧栏面板**：连接卡片、增删改查、测试连接、SQL 编辑器（Ctrl+Enter 执行）、多语句结果卡片、
  内存最近 20 次执行历史、Redis 命令示例。
- **密码不落盘到插件数据**：连接清单只存连接元数据，密码写进 profile 的凭据存储
  （`~/.dsh/.credentials.yaml`），面板与工具只回显「是否已配置」。
- **脚本理解方言**：字符串/注释里的分号不会切错语句；支持 MySQL `DELIMITER`、Oracle/达梦 PL/SQL 块
  （以单独一行 `/` 结束）、PostgreSQL 美元引用函数体。

## 安装（已挂载到 desktop 桌面版与 web profile）

插件以 `link:` 依赖同时挂在 `~/.dsh/profiles/desktop`（DSH 桌面版实际使用的 profile）和
`~/.dsh/profiles/web`：

```jsonc
// ~/.dsh/profiles/desktop/package.json（web profile 同样处理）
"dependencies": {
  "dsh-database-tools": "link:D:/ai-product/dsh-plugins/dsh-database-tools"
},
"dsh": { "profile": { "bundles": [ /* … */, "dsh-database-tools" ] } }
```

驱动依赖装在插件目录自己的 `node_modules`（`mysql2`、`oracledb`、`dmdb`、`pg`、`snappyjs`）：

```powershell
cd D:\ai-product\dsh-plugins\dsh-database-tools
npm install --registry=https://registry.npmmirror.com
cd $env:USERPROFILE\.dsh\profiles\desktop
pnpm install --offline
```

改完配置或第一次挂载后需要**重启一次 DSH**（Host 半的 `db_*` 工具在启动时注册）。面板代码改动刷新页面即可。
挂载生效的判据：`curl http://127.0.0.1:<端口>/api/dsh-database-tools/health` 返回 200（未挂载时是 401）。

## 配置

写在 profile 的 `cordis.patch.yml` 该行 `config` 下，全部可选：

```yaml
- id: database-tools
  name: 'dsh-database-tools'
  config:
    connectionsFile: ''   # 连接清单路径，默认 <DSH_HOME>/dsh-database-tools/connections.json
    maxRows: 200          # 单条语句最多返回的行数（1–5000）
    timeoutMs: 30000      # 单条语句超时毫秒数（1000–300000）
    maxStatements: 50     # 单个脚本最多执行的语句数（1–500）
    allowWrite: false     # 新建连接的默认只读/可写状态，不改动已有连接
    dmBinDir: ''          # 达梦客户端 bin 目录（dexp.exe / dimp.exe 所在目录），留空则自动查找
    dmDumpDir: ''         # dmp 与日志的默认输出目录，留空 = <插件目录>/dm-dump（必须落在 DSH 可写范围内）
    dmDumpTimeoutMs: 3600000 # 单个 dmp 任务最长运行毫秒数，超时强制结束
```

> **目录必须可写**：dexp/dimp 是 DSH Host 拉起的子进程，会继承 DSH 的文件沙箱。`workspace-write` 策略下
> 只有会话工作区（以及部分临时目录）可写，所以默认目录放在插件旁边的 `dm-dump/`（工作区安装时天然在允许范围内）。
> 如果把目录指到 `C:\Users\...\.dsh` 之类沙箱外路径，dexp 会报 `os_file_create_normal error! desc: 拒绝访问`
> 而失败；此时在弹窗里把目录改到工作区下，或配置 `dmDumpDir` 指向项目目录即可（面板错误信息里也会给出这段提示）。

> dmp 导出/导入依赖达梦自带的命令行工具 `dexp.exe` / `dimp.exe`（客户端工具，可远程连服务器）。
> 插件按以下顺序查找：`dmBinDir` → 插件目录下 `vendor/dm8-client/bin`、`vendor/dm8/bin` →
> `PATH` → 常见安装目录（`C:\dmdbms\bin`、`/opt/dmdbms/bin` 等）。**显式设置 `dmBinDir` 时只用该目录**，
> 找不到就报错并提示，不会偷偷回退到别的客户端。
> 把达梦客户端 `bin` 整个目录（`dexp.exe`/`dimp.exe` + 同目录 DLL + `dependencies` 子目录）拷到
> `vendor/dm8-client/bin` 即可“随插件携带”；`dependencies` 里是 openssl 运行库，缺了 dexp 会报
> `openssl lib load failed! code: -115`，插件在启动任务时会自动把它加到子进程 `PATH`。

## 面板

侧栏「数据库工具」→ 上半部分是连接列表，下面是 SQL 工作区：

1. **连接卡片默认收起**：只显示类型标签、连接名和「只读/可写」状态（当前 SQL 连接用边框高亮）；
   **点左侧三角**展开/收起详情，展开后显示地址、密码是否已配置、默认 schema，以及「测试 / 编辑 / 删除」按钮；
   **点名称**只把该连接设为当前 SQL 连接，不会展开；点卡片其它位置不触发展开/收起。
2. **新增连接 / 修改连接走二级弹窗**：点「新增连接」或卡片上的「编辑」弹出居中对话框（遮罩铺满视口，`Esc`、右上角 ×、点遮罩都能关闭）；
   弹窗内选类型（自动带默认端口 5236/1521/3306/5432/6379）、填主机/端口/用户/密码/库名或服务名、可选 schema；
   保存后弹窗关闭并提示结果。未保存的新连接不能测试（测试路由只接受已存在的连接 id）。
3. **执行**：选连接 → 写 SQL → `Ctrl+Enter` 或「运行」。多语句按顺序执行并逐条出结果卡片
   （类型、行数/影响行数、耗时、截断提示、NULL 灰色、失败语句的中文错误）。
4. **最近执行默认收起**：标题行显示条数，点一下展开最近 20 次执行记录，点某条记录把 SQL 回填到编辑器；再点收起。
5. **写操作**：连接勾选「允许写操作」后，面板出现「执行写脚本」按钮，点击后二次确认才发送。
6. **达梦 dmp 导出 / 导入**：达梦连接展开后多出「导出 dmp」「导入 dmp」两个按钮（导入需连接开启写权限，否则按钮禁用）。
   - 导出：默认**按 Schema**，并自动填入该连接配置里的 Schema（改一下就能导别的 Schema）；也可切到整库 `FULL=Y` 或按 `TABLES`；
     目录（绝对路径，自动创建）、文件名（留空自动生成）填好后后台执行 `dexp`；
   - 导入：默认同样**按 Schema** 且预填连接的 Schema，填目录里已存在的 dmp 文件名，可改范围（dmp 内全部 / 限定 Schema / 限定表）、
     同名表处理（`SKIP` / `APPEND` / `TRUNCATE` / `REPLACE`），并勾选「我知道导入会修改数据库」后才提交，后台执行 `dimp`；
   - 任务在 Host 后台运行（面板关闭也不中断），「达梦 dmp 任务」区默认收起，展开可看状态、退出码、耗时、完整命令（密码已掩码成 `***`）、
     日志与输出路径，运行中的任务可取消；面板打开时每 2.5 秒轮询一次进度。
   - 目录里同时会生成 `dexp_*.log` / `dimp_*.log`，与 dmp 文件同名时取 dmp 文件名 + `.log`。
7. **插件版本**：面板底部显示本插件本地版本与最新发布版本；有新版本时出现「升级」按钮，二次确认后调用版本中心
   一键升级。升级在后台继续，关闭面板再打开仍能看到运行态与结果；版本中心未启用时只显示提示，不影响其它功能。

## AI 工具

| 工具 | 参数 | 说明 |
| --- | --- | --- |
| `db_list_connections` | 无 | 列出连接（不含密码），含类型、地址、只读/可写、密码是否已配置 |
| `db_test_connection` | `connection` | 连接 id 或名称；连上后跑一条最轻的探活语句（`SELECT 1` / `SELECT 1 FROM DUAL` / `PING`） |
| `db_query` | `connection`, `sql`, `maxRows?` | **只读**查询；Redis 连接时 `sql` 是一行一条命令的脚本文本，`#` 开头为注释 |
| `db_execute` | `connection`, `sql`, `confirm`, `maxRows?` | 写脚本；要求连接 `allowWrite: true` **且** `confirm: true`，否则拒绝并说明原因 |
| `db_schema` | `connection`, `table?` | 不给 `table` 列出表/视图（最多 200 个）；给了则列出列名/类型/可空/注释 |

执行语义：脚本先整体按只读策略预检（任一语句越权则整条脚本都不执行），再逐条顺序执行；某条失败立即停止，
返回已完成部分与失败原因。Redis 连接的读命令白名单覆盖 `GET/MGET/SCAN/KEYS/HGETALL/LRANGE/SMEMBERS/ZRANGE/INFO/PING` 等，
写命令（`SET/HSET/DEL/EXPIRE/FLUSHALL/CONFIG SET/…`）同样受 `allowWrite` 约束。

## 面板调用的同源路由

前缀 `/api/dsh-database-tools`，仅回环地址可访问（`127.0.0.1`/`::1` + 同源 Host 校验）：

| 路由 | 说明 |
| --- | --- |
| `GET /health` | 存活检查 + 连接数 + 各驱动可用性 |
| `GET /connections` | 连接列表（含 `passwordConfigured`、`typeLabel`） |
| `POST /connections/save` | 新建/更新连接；`password` 非空才写凭据存储，`clearPassword: true` 清除 |
| `POST /connections/delete` | 删除连接并清除其密码 |
| `POST /connections/test` | 测试连通性（失败也返回 200 + `{ok:false,message}`） |
| `POST /execute` | 执行脚本（面板使用；写语句同样受连接 `allowWrite` 约束） |
| `GET /schema?id=&table=` | 表清单或列清单 |
| `GET /password?id=` | 仅返回 `{configured,writable,source}`，永不返回值本身 |
| `GET /dm/dump/status` | 达梦工具探测结果（`dexp`/`dimp` 路径、搜索目录）、默认 dmp 目录、任务列表 |
| `POST /dm/dump/export` | 启动 dexp 导出任务（202 + 任务快照）；工具缺失 409，参数非法 400 |
| `POST /dm/dump/import` | 启动 dimp 导入任务；除 `confirm: true` 外还要求连接 `allowWrite: true`（否则 403） |
| `POST /dm/dump/cancel` | 取消运行中的 dmp 任务（Windows 用 `taskkill /T` 杀进程树） |

面板底部的「插件版本」区由版本中心（`dsh-plugin-groups`）提供同源路由：
`GET /api/dsh-plugin-groups/versions/list` 检测本插件版本，`POST /api/dsh-plugin-groups/versions/upgrade` 触发升级；
本插件只负责展示与调用，不自行下载或校验更新包。

## 只读与安全模型

- 连接级开关：`allowWrite=false`（默认）时，任何写语句（`INSERT/UPDATE/DELETE/MERGE/CREATE/ALTER/DROP/TRUNCATE/…`、
  PL/SQL 匿名块、Redis 写命令）一律拒绝。
- 工具级双闸：`db_query` 只跑只读语句；`db_execute` 还需要 `confirm: true`，失败原因会告诉模型下一步怎么做。
- 密码只存在凭据存储（`DSH_DB_<连接ID>_PASSWORD` 引用），连接清单文件权限 600（POSIX），工具结果与路由响应都不含密码。
- 所有路由仅回环可访问，且拒绝跨站请求；请求体大小受限。

## 已知边界

- **Oracle**：走 thin 模式，要求数据库 **12.1+**（11g 需要 Instant Client + thick 模式，本插件不支持）。
- **达梦**：使用官方 `dmdb` 驱动；若服务端开启了 snappy 压缩，本插件已附带 `snappyjs`，如需更高性能可自行安装 `snappy`。
- **Oracle / 达梦 PL/SQL 块**必须以单独一行 `/` 结束（SQL*Plus / disql 惯例）；单块脚本直接到文件末尾也可以。
- **MySQL** 存储过程：脚本里可用 `DELIMITER $$ … $$` 指令包裹，插件按指令切换分隔符。
- **PostgreSQL** 函数体用 `$$ … $$` 或 `$tag$ … $tag$` 均可正确切分。
- **Redis** 只使用 RESP2 语义：`AUTH [user] password`、`SELECT db`、普通命令与 pipeline 脚本；不支持 Redis Cluster/哨兵自动发现。
- 连接是「每次调用新建、用完关闭」，没有进程级连接池；高频调用时延迟取决于建连速度。
- 结果默认最多 200 行（`maxRows` 可调），超出会标记截断；面板历史只保留在内存。
- 本机没有可用的真实数据库实例，因此真实库的端到端连通性需要你在自己的环境里用面板「测试连接」验证；
  CI 里覆盖的是语句切分、只读策略、连接清单持久化、路由与工具拒绝路径、以及 Redis 协议端到端（假 RESP 服务）。

## 开发与自测

```powershell
cd D:\ai-product\dsh-plugins\dsh-database-tools
node --check index.js; node --check client.js
node test/script.test.mjs      # 方言语句切分
node test/policy.test.mjs      # 只读策略判定
node test/host.test.mjs        # Host 工具/路由/store（mock ctx + 假驱动）
node test/drivers.test.mjs     # 驱动模块形状 + Redis 假服务器端到端
node test/dsh-contract.test.mjs # 用已安装的真实 @deepseek-ai/dsh-tools 校验工具定义/输出 schema
node test/panel/check-keys.mjs # 面板 zh/en 文案键集与 slots 注册
node test/panel/serve.mjs      # 面板独立预览（浏览器打开打印的地址）
```

`npm test` 会依次跑上述 6 个测试；`npm run preview` 启动面板预览。

`dsh-contract.test.mjs` 从 `~/.dsh/profiles/node_modules/@deepseek-ai/dsh-tools` 读取运行时校验器，
断言 5 个工具的参数/输出 schema 属于官方支持的 JSON Schema 子集、真实执行结果的每个字段都符合声明的
`output.schema`、`render` 返回模型可见文本；找不到该依赖时自动 SKIP（可用 `DSH_TOOLS_LIB` 指定路径）。

插件目录结构：

```
index.js              Host 半：5 个工具 + 8 条路由 + 执行编排
client.js             Client 半：侧栏入口 + 连接管理 + SQL 面板
lib/store.js          连接清单持久化（原子写、损坏备份、无密码）
lib/drivers/*.js      五个驱动（懒加载，缺失只影响对应类型）
lib/script.js         方言感知的语句切分 + Redis 命令分词
lib/policy.js         只读策略判定
lib/format.js         结果整形与中文摘要
locale/*.json         插件清单里的中英文标题/说明
```

## 常见问题：超级管理员账号

- **Oracle SYS**：Oracle 不允许 SYS 用普通身份登录（报 `ORA-28009`），必须以 `SYSDBA`/`SYSOPER` 身份连接。
  插件检测到用户名是 `SYS` 时会**自动使用 SYSDBA**，面板里直接填 `sys` + 密码即可；
  若想用其它账号以 DBA 身份连接，可在连接清单里加 `"options": {"privilege": "SYSDBA"}`（高级用法，目前只能直接改
  `connections.json` / 通过保存连接接口传 `options`）。
- **达梦 SYS**：达梦的 `SYS` 是**内置管理用户，不能登录**（数据字典/动态视图的属主），超级管理员是 `SYSDBA`。
  连接报「用户名或密码错误」时请把账号改成 `SYSDBA`；插件会在错误信息里给出这条提示。
- 连接失败先看面板/工具返回的中文提示，里面已经按错误码给出排查方向（ORA-01017/28009/12541、达梦 -2501/-20005、
  `NJS-116` 旧密码校验器等）。
