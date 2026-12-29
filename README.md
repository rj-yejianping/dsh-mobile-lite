# dsh-mobile-lite

手机首屏瘦身原型插件（DSH Web 面板）。按 User-Agent 仅在**手机**请求时对首页注入的客户端模块图做过滤：只保留最小可运行集合及其依赖闭包，桌面端完全不动。

## 原理

DSH Web 首页通过 `webserver/index-inject` 注入 `__DSH_BOOT__`（客户端模块图）和对应 `<link rel="preload" as="script">` / `<script src>`。插件监听同一钩子，在手机 UA 请求时：

1. 用 `src/filter.js` 的闭包算法保留 `DEFAULT_CORE`（40 个包，含 `client-modules`、`ui-react`、`ui-layout`、`ui-conversation`、`ui-chat`、审批/问答/附件等核心交互模块）以及它们的 `inject` 依赖闭包；
2. 把保留的 entry 拆成单 entry batch（服务端本来就为每个 entry 注册了 `entry.url` 对应的 combo 响应），URL/rev 原样保留；
3. 重写 `__DSH_BOOT__` 全局对象与 preload / script 行；桌面 UA 直接透传。

响应头 `x-dsh-mobile-lite: <kept>/<total>` 标明是否命中。项目级第三方插件（sidebar/market/memtree/free-search 等）默认被过滤。

## 配置

在 `cordis.patch.yml` 的 `mobile-lite` 行 `config` 里可调：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 关掉后完全透传 |
| `uaPattern` | 见 `src/core.js` | 移动端 UA 正则（Android/iPhone/iPod/Mobile/HarmonyOS/…） |
| `core` | `DEFAULT_CORE`（40 个） | 根集合包名列表 |
| `keep` | `[]` | 额外强制保留的包 |
| `drop` | `['@michengai/dsh-codex-ui']` | 额外强制排除的包（优先于闭包；即使列在 core/keep 或被 inject 拉入也会排除） |

## 本地验证

```bash
node --test test/*.test.js
```

实测在独立 `DSH_HOME`（不动生产 3079）上启动第二实例：

```bash
DSH_HOME=/tmp/dsh-mobile-home dsh web --host 127.0.0.1 --port 3081 --no-open
```

测试环境 `/tmp/dsh-mobile-home/profiles/web`：复制生产 `package.json`/`cordis.yml`/`cordis.patch.yml`，`node_modules` 逐包 symlink 到生产 profile，并把 `dsh-mobile-lite` 加进 `dsh.profile.bundles`（验证 bundle patch 机制生效）。

## 安装

作为 DSH bundle 安装到 Web profile：

```bash
dsh plugin add dsh-mobile-lite --profile web
```

然后在 profile 的 `package.json` 的 `dsh.profile.bundles` 中加入 `dsh-mobile-lite`（或在 DSH 的插件管理器里把 `dsh-mobile-lite` 作为 bundle 安装/启用），重启 `dsh web` 生效。

## 实测结果（0.4.0-rc.1-ffc697b，测试实例 3081）

| 指标 | 桌面 UA | 手机 UA（插件） | 生产 3079 手机（基线） |
| --- | --- | --- | --- |
| 首页 HTML（gzip） | 12,267 B | 4,932 B | 12,323 B |
| 首屏 `/plugins` 传输（Playwright encoded） | 6,635,803 B | **1,819,322 B** | 6,714,257 B |
| `/plugins` 请求数 | 9 | 46 | 9 |
| 客户端 entry 数 | 115（测试实例）/ 116（生产） | 40 | 116 |
| 浏览器 pageerror / console error / 失败请求 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| 本机 load 事件耗时 | 6.47 s | 5.69 s | 6.60 s |

手机首屏脚本传输从 6.71 MB 降到 1.82 MB，**省约 4.89 MB（-73%）**；被过滤的 76 个 entry（约 4.94 MB gzip / 17.2 MB 明文）包括 dsh-better-sidebar、dshmarket、dsh-context、forge、codex-ui、free-search 等重型 UI/第三方插件。本机回环下 load 时间只降 ~0.9 s（固定包装载开销占大头），远程/移动网络下传输量与解析量的收益更明显。

移动端真实浏览器验证：页面正常进入 "Into the Unknown" 新对话页，侧边栏抽屉（会话搜索/工作区）可打开，无报错；测试 home 无已注册工作区所以工作区选择器为空（生产 3079 同操作可选工作区，非插件问题）。

## 已知限制 / 下一步

- 只影响浏览器首屏加载：被过滤的插件工具/后端路由仍在宿主侧；审批、问答、文件上传等关键入口已保留在 core 内。若后续要彻底禁用某些插件，需要在 profile 侧禁用，而不是靠本插件。
- 单 entry batch 使请求数从 3 个变为 40 个（HTTP/1.1 下并行连接有限）；下一步可在插件里注册合并 URL 或复用 combo 机制把保留模块合并成 1–2 个请求。
- HMR/图同步：客户端 `ClientModuleSystem.sync(graph)` 收到新 rev 全量图时可能重新拉回被过滤的 entry，需要再实测长连接下的行为或对 sync 图同样做过滤。
- 当前仅按 UA 判定，不覆盖平板；缓存需按 UA 变体区分（目前首页无强缓存）。
