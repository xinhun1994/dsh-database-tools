# vendor/dm8-client

把达梦客户端（DM8）的 `bin` 目录内容放到这里，插件就能在没有任何额外配置的情况下找到
`dexp.exe` / `dimp.exe` 并执行 dmp 导出、导入。

## 为什么需要它

`.dmp` 是达梦专有二进制格式，纯 JS 无法读写，导出/导入必须调用达梦自带的命令行工具：

- `dexp.exe`：导出（类似 Oracle `exp`）
- `dimp.exe`：导入（类似 Oracle `imp`）

这两个工具**不能单独拷一个 exe**：它们依赖同目录下的 DM 客户端 DLL（`dmdpi.dll`、`dmcvt.dll` 等）。

## 放置方式（任选一种）

1. **整目录拷贝（推荐）**：在任意一台装过达梦客户端/服务端的机器上，把 `<DM安装目录>\bin`
   整个目录拷到本目录，重命名为 `bin`，最终结构为：
   ```
   vendor/dm8-client/bin/dexp.exe
   vendor/dm8-client/bin/dimp.exe
   vendor/dm8-client/bin/*.dll
   vendor/dm8-client/bin/dependencies/   # openssl / snappy / zlib 运行库，必须一起拷
   ```
   `dependencies` 不能漏：缺了它 dexp 会输出 `openssl lib load failed! code: -115` 后直接退出；
   插件启动任务时会自动把 `bin` 与 `bin/dependencies` 加到子进程 `PATH`，无需改系统环境变量。
2. **填安装路径**：不拷文件，在 profile 的 `cordis.patch.yml` 里给该插件行加
   `dmBinDir: C:\dmdbms\bin`（或面板「达梦工具目录」对应配置），插件会**只**用这个目录。

> 当前本目录已放入 `D:\soft\dm8_20251020_x86_win_64_ent_8.1.4.116_pack8_tool\bin` 的副本
> （DM8 8.1.4.116 Pack8，31 个文件约 18 MB），已用真实库 `172.80.13.11:5236` 验证过 dexp 可连、
> 可写 dmp 与日志。

## 获取安装包

达梦官网下载需要注册/登录（<https://www.dameng.com/list_103.html>），选择 CPU 与操作系统后
下载 `dm8_*_x86_win_64.iso`（或 zip），解压运行 `Setup.exe`，安装时**只勾选客户端**即可得到 `bin` 目录。
Linux 下对应 `/opt/dmdbms/bin`（`dexp` / `dimp` 无 `.exe` 后缀）。

> 这些二进制是达梦的版权文件，请自行按达梦的许可协议使用，不要随插件对外分发。
