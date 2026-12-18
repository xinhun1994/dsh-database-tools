# 浏览器验证报告

- 时间：2026-10-22 17:58:12
- 目标：http://127.0.0.1:47821/
- 标题：dsh-database-tools · 面板独立预览
- 结论：✅ 通过
- 浏览器：headless C:\Program Files\Google\Chrome\Application\chrome.exe
- 耗时：2651 ms

## 期望校验

| 检查 | 期望 | 实际 | 结果 |
| --- | --- | --- | --- |
| text | Database Tools | found | 通过 |
| text | SQL workbench | found | 通过 |
| text | Recent runs | found | 通过 |
| selectorCount > 0 | [data-ddb-connection] | 5 | 通过 |

## 操作步骤

| # | action | 结果 | 耗时 | 说明 |
| --- | --- | --- | --- | --- |
| 0 | wait | 通过 | 23 ms | 等待连接卡片列表渲染 |
| 1 | assert | 通过 | 24 ms | 断言四张连接卡片、类型徽章、只读/可写与密码状态 |
| 2 | click | 通过 | 184 ms | 点击「新增连接」 |
| 3 | wait | 通过 | 9 ms | 等待新增表单展开 |
| 4 | select | 通过 | 11 ms | 类型切到 Redis |
| 5 | assert | 通过 | 6 ms | 断言端口自动填 6379 |
| 6 | select | 通过 | 9 ms | 类型切到 Oracle |
| 7 | assert | 通过 | 4 ms | 断言端口自动填 1521 |
| 8 | select | 通过 | 5 ms | 类型切到 MySQL |
| 9 | assert | 通过 | 1 ms | 断言端口自动填 3306 |
| 10 | select | 通过 | 9 ms | 类型切到 PostgreSQL |
| 11 | assert | 通过 | 3 ms | 断言端口自动填 5432 |
| 12 | select | 通过 | 9 ms | 类型切到达梦 |
| 13 | assert | 通过 | 2 ms | 断言端口自动填 5236 |
| 14 | fill | 通过 | 9 ms | 填写连接名称 |
| 15 | fill | 通过 | 8 ms | 填写主机 |
| 16 | fill | 通过 | 8 ms | 填写用户 |
| 17 | fill | 通过 | 14 ms | 填写密码 |
| 18 | fill | 通过 | 10 ms | 填写服务名 |
| 19 | fill | 通过 | 8 ms | 填写 schema |
| 20 | click | 通过 | 185 ms | 保存连接（mock 成功） |
| 21 | wait | 通过 | 2 ms | 等待表单关闭 |
| 22 | assert | 通过 | 2 ms | 断言保存成功提示 |
| 23 | assert | 通过 | 1 ms | 断言新连接卡片已出现 |
| 24 | click | 通过 | 152 ms | 点击第一张卡片的「测试」 |
| 25 | wait | 通过 | 5 ms | 等待测试结果 |
| 26 | assert | 通过 | 2 ms | 断言测试成功文案含服务端版本 |
| 27 | click | 通过 | 145 ms | 点击「编辑」打开表单 |
| 28 | wait | 通过 | 3 ms | 等待编辑表单展开 |
| 29 | click | 通过 | 139 ms | 在编辑表单里点「测试」 |
| 30 | wait | 通过 | 6 ms | 等待表单内测试结果 |
| 31 | click | 通过 | 151 ms | 取消编辑 |
| 32 | select | 通过 | 5 ms | 切换到可写的 PostgreSQL 连接 |
| 33 | wait | 通过 | 6 ms | 可写连接出现「执行写脚本」按钮 |
| 34 | fill | 通过 | 6 ms | 输入三条语句 |
| 35 | click | 通过 | 171 ms | 点击「运行」执行脚本 |
| 36 | wait | 通过 | 6 ms | 等待结果卡出现 |
| 37 | assert | 通过 | 9 ms | 断言结果卡状态行数字、截断提示、错误卡与 NULL |
| 38 | assert | 通过 | 1 ms | 断言有成功结果卡 |
| 39 | assert | 通过 | 1 ms | 断言有错误结果卡 |
| 40 | eval | 通过 | 0 ms | 逐步校验结果卡状态行数字与 NULL 渲染 |
| 41 | click | 通过 | 137 ms | 点击最近执行记录回填 SQL |
| 42 | eval | 通过 | 0 ms | 断言历史记录已回填到 SQL 文本域 |
| 43 | eval | 通过 | 1 ms | 替换 window.confirm 以验证二次确认文案 |
| 44 | click | 通过 | 156 ms | 点击「执行写脚本」 |
| 45 | wait | 通过 | 4 ms | 等待写脚本结果卡渲染 |
| 46 | eval | 通过 | 1 ms | 断言二次确认文案与 allowWrite 请求体 |
| 47 | assert | 通过 | 2 ms | 断言写脚本结果卡（仅 1 条更新） |
| 48 | select | 通过 | 3 ms | 切换到 Redis 连接 |
| 49 | eval | 通过 | 2 ms | 断言 Redis 连接的命令示例提示 |
| 50 | click | 通过 | 175 ms | 切换暗色主题 |
| 51 | eval | 通过 | 1 ms | 断言暗色主题生效 |
| 52 | click | 通过 | 143 ms | 切换英文界面 |
| 53 | assert | 通过 | 8 ms | 断言英文文案全部来自 en 字典 |

## 运行时诊断

### 控制台错误（0）

无

### 页面未捕获异常（0）

无

### 失败请求（0）

无

### HTTP 4xx/5xx（0）

无

### 浏览器对话框（0）

无

## 截图

- viewport：C:\Users\xinhu\AppData\Local\Temp\dsh-browser-verify\verify-20261022-175812\viewport.png
