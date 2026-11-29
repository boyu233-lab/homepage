# 变更日志（Homepage 书签管理版 / boyu233-lab/homepage fork）

版本号规则：`主版本.次版本.修订号`。本文件随 git tag 一起发布，`VERSION` 文件保存当前版本号。
上游 `package.json` 的 `2.7.0` 是 Homepage 上游版本，**不是本 fork 的发布版本**，不要混用。

---

## v1.4.2 — 2026-11-29

**定位**：Songloft 音乐部件新增**「歌单」视图**——按专辑聚合在线音源搜索结果，生成歌单卡片（封面 / 专辑名 / 歌手 / 曲目数），点开即连续播放该专辑曲目。与既有「歌曲」视图通过工具栏开关切换，选择存 localStorage；歌单视图固定走在线音源（本地曲库无按专辑聚合能力）。

> ⚠️ 约束：洛雪插件**没有「在线歌单详情」接口**（`type=playlist` 实为歌曲搜索），因此歌单是「按专辑聚合的在线合集」，不是网易云用户歌单/歌单链接导入。搜索 `type=album` 抓多页后按 `albumId` 聚合，`≥2` 首才成歌单。

### 变更

| 项目 | 说明 |
|---|---|
| 歌单搜索 | `utils/songloft/online.js` 新增 `searchPlaylistsOnline`：并发 5 平台 × 3 页 `type=album` 搜索，按 `albumId` 聚合去重，签发 `playlistId`（24 位 opaque）；曲目复用歌曲 opaque id，可直接走既有 audio API 播放 |
| 歌单展开 API | `songloft_music.js` 新增 `kind=playlist` / `kind=playlist_tracks`：前者返回歌单卡片，后者按服务端签发的 `playlistId` + 索引取曲目，缓存按 kind 隔离，前端无法伪造任意数据 |
| 「歌曲 / 歌单」开关 | 组件工具栏新增视图切换（localStorage 记忆，默认歌曲）；歌单卡片点开展开曲目、连续播放、可返回歌单列表；歌单模式本地按钮自动切回歌曲视图 |
| 测试 | 新增 18 例（工具聚合 / API 歌单模式 / 组件交互）；定向 **55/55**、ESLint **0** |

### 发布坐标（2026-11-29）

- 镜像 `boyu233/homepage-bookmark-manager`：**`:v1.4.2` = `:sha-e93a1f3` = `:latest`**，三 tag digest 全部 `sha256:23933987609bfdeee95e6bbfa0f82e971d0b7775f6e122be98d4d535e4885263`（linux/amd64）。
- git：tag `v1.4.2` → 定版 `e93a1f3`（功能 `6e1a253`）；分支 `feat/songloft-audio` 与 tag 均已推 GitHub。
- 离线 tar：`homepage-image-v1.4.2.tar`（81MB，sha256 `67ce8f7d01461d92e6b4c33038673057c57ac657a68a17738a993a35286661b5`），给无代理的第二台 NAS 用。
- 容器冒烟：歌单搜索 `kind=playlist` 返回 10 个真实歌单（范特西2 11 首）、展开 `kind=playlist_tracks` 返回曲目、audio API 用曲目 opaque id 返回 HTTP 206 `audio/mpeg` 真实 MP3 流。
- 回滚：image 改回显式 `:v1.4.1` 重建。`v1.4.1` digest 未动；`latest` 已前移，生产 compose 请始终写显式版本。

## v1.4.1 — 2026-11-29

**定位**：Songloft 音乐部件从「Subsonic 本地曲库」升级为**默认在线音源**——直接复用 Songloft 网页搜索框使用的洛雪插件（lxmusic），搜索即可命中网易云 / 酷狗 / 酷我 / QQ / 咪咕在线歌曲，**只在线播放、不下载**。保留「本地曲库」模式（原 Subsonic 方式）与「家 / 公司」双 NAS 切换，均为一键切换。

### 变更

| 项目 | 说明 |
|---|---|
| 在线音源搜索 | 新增 `utils/songloft/online.js`：用 `HOMEPAGE_SONGLOFT_USER/PASSWORD` 登录 Songloft 拿 JWT（服务端内存缓存），并发搜 5 平台，结果去重归一化 |
| 在线播放代理 | `songloft_audio.js` 支持 24 位 opaque id：向洛雪插件换真实 CDN 直链后同源 Range/206 代理，按 CDN 补 Referer；拒绝前端传任意 URL（防 SSRF） |
| 「在线 / 本地」开关 | 部件工具栏新增模式切换，默认「在线」、选择存 localStorage；本地模式仍走 Subsonic search3/stream |
| 端点补 `rootPath` | `subsonic.js` 各端点记录反代子目录前缀，供在线 API 拼接；Subsonic 行为不变 |
| 凭据语义 | `HOMEPAGE_SONGLOFT_USER/PASSWORD` 同时是 Songloft Web 登录账号（在线模式）与 Subsonic 账号（本地模式），必须为同一组 |

### 验证

- 定向测试 **42/42**（新增在线工具/搜索/音频代理 15 例）、ESLint **0**。
- 真实 Songloft 联调：登录 → 在线搜索出 5 首真实歌曲 → 解析播放直链，全链路通过。

### 发布坐标（2026-11-29）

- 镜像 `boyu233/homepage-bookmark-manager`：**`:v1.4.1` = `:sha-713ead1` = `:latest`**，Registry API 核验三者 digest 全部 `sha256:2e0390b19bdfdbee08ca1467aec731d64c2fbb7db4bb508ab5ad06b3efa77b76`（linux/amd64）。
- git：tag `v1.4.1` → 定版 `713ead1`（功能 `e5abf0a`）；分支 `feat/songloft-audio` 与 tag 均已推 GitHub。
- 离线 tar：`homepage-image-v1.4.1.tar`（81MB，sha256 `6ea90307b5bc49b173cb02248ee1fcc65d868448412b7dded9a28d86de783f14`），给无代理的第二台 NAS 用。
- 容器冒烟 **5/5** + 真实端到端在线搜索播放（容器内登录→搜到真实歌曲→206 出音频流）通过。
- 回滚：image 改回显式 `:v1.4.0` 重建。`v1.4.0` digest 未动；`latest` 已前移，生产 compose 请始终写显式版本。

## v1.4.0 — 2026-11-28

**定位**：Songloft 双 NAS 音源接入（家 / 公司手动切换）。homepage 仍单实例部署在家里 NAS（公司通过公网访问它），新增可选音乐部件 `songloft_music`，通过 Songloft 官方 Subsonic 插件做只读曲库搜索 + 同源音频代理。YouTube / 洛雪 / Freemusic 由 Songloft 侧插件导入曲库，homepage 不跑 yt-dlp、不直连第三方站、不持有凭据。**默认零行为变更**：`widgets.yaml` 里该段默认注释，不配 env 时首页与 v1.3.0 完全一致。

### 变更

| 项目 | 说明 |
|---|---|
| 新部件 `songloft_music` | 搜索框 / 结果列表 / 纯音频播放器（Range/206 透传、音量与最近搜索记忆）；`widget.jsx` 注册新类型 |
| 双端点配置 | `subsonic.js` 支持 `home`（家里 NAS 主地址）与 `office`（公司 NAS 远程地址）两套独立地址、凭据与 Subsonic 路径前缀 |
| 「家 / 公司」切换开关 | 部件工具栏手动切换，选择存 localStorage 跨刷新记忆；搜索与音频请求带 `endpoint` 参数，缓存按端点隔离 |
| 不自动故障转移 | 按用户选择锁定单一端点；选中端点不可达只给明确提示，不偷偷切到另一台 NAS |
| 两份配置模板同步 | `src/skeleton/widgets.yaml` 与 `deploy/config-template/widgets.yaml` 追加默认注释示例（sha256 一致 `e273f4f4…`） |

### 新增环境变量（不配则用默认，仅家里端点生效）

| 变量 | 必填 | 作用 |
|---|---|---|
| `HOMEPAGE_SONGLOFT_URL` / `USER` / `PASSWORD` | 是（启用部件时） | 家里 NAS 的 Songloft 根地址与 Subsonic 服务端模式账号；密码仅用于 token/salt 签名，不明文入 URL |
| `HOMEPAGE_SONGLOFT_URL_REMOTE` | 用「公司」开关时必填 | 公司 NAS 地址，**必须是家里 NAS 能连通的公网/DDNS/反代地址**；填公司内网 IP 连不上 |
| `HOMEPAGE_SONGLOFT_USER_REMOTE` / `PASSWORD_REMOTE` | 否 | 公司侧账号与家里不同才填；留空复用家里凭据 |
| `HOMEPAGE_SONGLOFT_SUBSONIC_PATH` / `_REMOTE` | 否 | 默认 `/api/v1/jsplugin/subsonic/rest`；反代子路径下才改，两端可不同 |

### 升级 / 回滚

- **必须换镜像**（改的是 `src/` 组件与 API，非纯配置）；不可给旧镜像改标签冒充（`NEXT_PUBLIC_VERSION` 构建期内联）。
- 升级：换 `:v1.4.0` 镜像 + `--force-recreate`；配置目录零覆盖（新增部件在 `widgets.yaml` 里按需取消注释即可）。
- 回滚：image 改回显式 `:v1.3.0` + 重建；`widgets.yaml` 里 `songloft_music` 段留着也只显示「未配置」提示，不破坏首页。
- `latest` 已前移到 v1.4.0；生产 compose 应始终写显式版本 tag，避免被动升级。

### 发布坐标（2026-11-28 实测）

- tag `v1.4.0` = 定版 commit `3e9bd98`（功能 `9d59847`），annotated tag 已推 GitHub；分支 `feat/songloft-audio` 已推远端。
- 镜像 `boyu233/homepage-bookmark-manager:v1.4.0` = `:sha-3e9bd98` = `:latest`，Registry API 核验三者 digest 均为 `sha256:12a3d9e47651694076b36ea4af6fa046852f70bdc68e6d0507a5f34e12f1a371`；linux/amd64 约 378MB。
- 离线 tar `homepage-image-v1.4.0.tar`（81MB）sha256 `7335f697355e6191c75c8682500b85a54dde15379ba6a80d0afe0934941c5d9b`，供无代理 NAS 离线导入。
- `:v1.3.0` digest `sha256:72cbd218081d…3854d` 未动，回滚路径完好。
- **验证**：全量 Vitest **596 文件 / 2196 用例全通过**（0 失败）；ESLint 全项目 rc=0（0 错误）；Docker 构建内联 `NEXT_PUBLIC_VERSION=v1.4.0`、产物路由含两个 songloft API；容器冒烟 **7/7**（首页 200 / healthcheck up / music 未配置中性态 200 / audio 非法 id 400 / audio 未配置 503 / 空查询 200 / office 端点回传正确）；P0 门禁 emoji 0、真实内网地址 0。

## v1.3.0 — 2026-11-14

**定位**：前沿能力增量（S1–S5）。在 v1.2.0 配置热更新的基础上，补齐 MCP 双协议代际兼容、浏览器原生 API 渐进增强、本地命令面板、情境 profiles、统一数据信封与失败降级。**全部是「默认不改变现有行为」的增量**：不配置时首页观感与 v1.2.0 一致；没有引入数据库、后台进程、多用户、实时推送或新框架，YAML 文件仍然是唯一数据源。

注意 编号口径：项目内早期《后续优化升级执行方案》曾把 `v1.3.0` 预留给「端口与地基版」（H1–H15 扩展钩子 + O1 hash 盲区 + O2 白名单联动断言）。本版先行占用 `v1.3.0` 编号，那批工作顺延到后续版本，其技术方案与结论不受影响。

### 变更（S1–S5）

| 编号 | 能力 | 关键实现 |
|---|---|---|
| S1 | MCP dual-era 协议兼容 | `src/utils/mcp/homepage-mcp.js` 与 `src/pages/api/mcp/index.js`：legacy `2025-11-25` 逐字节兼容；modern `2026-07-28` 要求每请求带 `_meta["io.modelcontextprotocol/protocolVersion"]` 与 `clientCapabilities`，实现 `server/discover`、`Mcp-Method` / `Mcp-Name` 三头部路由、`-32602` / `-32020` / `-32022` 错误码与 HTTP 400 映射；结果附 `resultType` / `ttlMs` / `cacheScope`。`/api/mcp` 本就无状态，改造限于这两个文件 |
| S2 | 浏览器原生 API 渐进增强 | `custom.css` 追加 46 行（原生 `:has()` / `color-mix()` / 容器查询等能力检测），零新增色值、`src/skeleton` 与 `deploy/config-template` 两份 sha256 一致；属于配置层，走管理页网页上传即可生效，不需要换镜像 |
| S3 | 本地命令面板 | `src/components/commandpalette/commandpalette.jsx`：`Ctrl/Cmd+K` 或 `/` 唤起，复用 `/api/bookmarks` + `/api/services` 两个既有 SWR 源，**零新增 API 请求**；按名称前缀/包含、abbr、分组名、URL 加权打分，localStorage 记录使用频率；最多 8 条，方向键 / 回车 / Esc 齐全。未唤起时首页零变化 |
| S4 | 情境 profiles | `src/utils/profiles/resolve.js` + `/api/profiles`：`settings.yaml` 可选 `profiles`，按 network / time 规则推导 `active`，首页根容器写 `data-profile`；接口走 `withAuth`，缺省或解析失败一律返回 `{active:null,profiles:[]}`，不抛错、不改首页 |
| S5 | 统一数据信封与失败降级 | `src/utils/widget/envelope.js` 的 `withWidgetEnvelope`：降级 200 响应附 `_envelope`（`source` / `fetchedAt` / `ageMs` / `stale` / `state` / `error`），`state` 为 `fresh`/`stale`/`error`，`error.kind` 六类；接入 news / openmeteo / stocks / glances / bilibili_pages / resources；进程内 Map 快照、不落盘；新增只读 `GET /api/health/sources`；9 个 widget 组件补错误态透传，避免 `200 + state=error` 时卡片崩。**成功体与参数校验 4xx 逐字节原样，不带 `_envelope`** |

### 新增环境变量（全部可选，不设即用默认）

| 变量 | 默认 | 作用 |
|---|---|---|
| `HOMEPAGE_MCP_ENABLED` | `false` | 开启后 `/api/mcp` 才存在，关闭时返回 404 是正常结果 |
| `HOMEPAGE_MCP_TOKEN` | 无 | 至少 32 字符（`openssl rand -base64 32`）；短于 32 时接口返回 500 `MCP token is misconfigured`，属刻意收紧 |
| `HOMEPAGE_MCP_ALLOW_WRITE` | `false` | MCP 配置写开关，默认只读 |
| `HOMEPAGE_PUBLIC_READ_PATHS` | 无 | 需要外网未登录读取 S4 时追加 `/api/profiles`；**严禁**加入 `/api/config/upload`、`/api/config/bookmarks`、`/api/services/proxy`、`/api/revalidate`、`/api/mcp` |

### 升级规则（重要）

- **本次必须换镜像**（改了 `src/` 下的 React 与 API），镜像 tag 改 `:v1.3.0`。
- **零配置文件覆盖**：9 个 YAML / CSS / JS 全部保持原样，不需要 SSH 覆盖文件、不需要重启以外的额外动作。
- S2 样式是**可选追加块**：把 `可选/custom.css-S2-追加块.css` 追加到 `custom.css` 末尾再从管理页上传；不追加只是该增强不生效。
- MCP 默认关闭，S1 不配也不会影响首页。
- 回滚：镜像 tag 改回 `:v1.2.0`，无需回滚任何配置文件。

### 测试与验收

- 全量 Vitest **593 文件 / 2165 用例全通过**；全量 ESLint 0 错误；`pnpm build` exit 0；构建产物路由表含 `/api/profiles` 与 `/api/health/sources`；P0 门禁与脱敏扫描零命中。
- 新增/修正测试：命令行与 dual-era 协议（14/14）、widget 信封、profiles、错误态透传；`v1.1-hardening.test.js` 改为断言 `withAuth` 最外层与 `withPublicWidgetGuard` 包住 handler 链这一安全不变量，不削弱防护。
- 本机真容器冒烟 10 端点全绿（挂载配置目录、4180 端口、`HOMEPAGE_ALLOWED_HOSTS` 显式配置）。
- 第二台 NAS 实机验证：9/9 端点绿，`/api/validate` 返回 `[]`，S3 命令面板浏览器手测通过（分组索引、键盘选中、8 条上限），S4 返回中性态，S5 已有 `state:"fresh"` 记录。

### 发布坐标

- 镜像 `:v1.3.0` = `:latest` = `:sha-73ba04d`，digest `sha256:72cbd218081d8a325465e36f5b18ebc251bd69b2f0bf49052dd66fa0d2c3854d`（Docker Hub Registry API 三标签核验一致）；架构 `linux/amd64`，378MB。
- 代码 commit `07fc76e`，定版 commit `73ba04d`；git annotated tag `v1.3.0` 指向 `73ba04d`；`dev` / `feat/bookmark-manager` / `feat/v1.3.0-frontier` 三分支均已同步到该定版提交，本段坐标回填为后续独立 docs commit。
- `VERSION` = `1.3.0`；`package.json` 的 `2.7.0` 是上游版本，未动。
- 离线镜像 `homepage-image-v1.3.0.tar`（81MB，sha256 `f56a2230782657e45509aaa055ac766b2b7d55522f665caed4807289b1975f8d`）。
- 发布前验证：镜像内联 `NEXT_PUBLIC_VERSION=v1.3.0`、无 `frontier-test` 残留；本机容器冒烟 7/7 端点绿（`/`、`/api/healthcheck`、`/api/validate`、`/api/hash`、`/api/widgets`、`/api/profiles`、`/api/health/sources`）。
- `:v1.2.0` 保持旧 digest `63944f17…` 未变；**`:latest` 本次由 v1.2.0 前移到 v1.3.0**，回滚请用显式 tag `:v1.2.0`，不要依赖 `:latest`。
- 发版 CI（`docker-publish-fork.yml`）虽配置为 `push tags: v*` 触发，但该工作流在本仓库历史运行数为 0、本次 tag 推送也未触发任何 run，因此镜像由本机构建并推送，未走多架构 CI。

### 已知限制

- `_envelope` **只在降级 200 响应中出现**；成功体与参数校验 4xx 不带该字段。
- `glances` 上游 401/500 仍保持原 400，属部分覆盖；完整降级为 news / openmeteo / stocks / bilibili_pages / resources 五源。
- 健康面板本轮不做 UI，只有只读端点 `/api/health/sources`；快照是进程内状态，容器重启后清空，多副本各自独立。
- `customapi` 仍因匿名 SSRF 风险在生产禁用。
- `kubernetes.yaml` / `proxmox.yaml` 不在 `/api/hash` 监听列表内，改完需手动刷首页。
- 明确不做：163 个服务集成 widget 的批量启用（它们是外部应用的数据显示窗，不是导航页功能）、多用户本体 / RBAC、拖拽配置中心、WS/SSE、PostgreSQL/Redis、本地 LLM、本地优先同步引擎。

---

## v1.2.0 — 2026-11-10

**定位**：配置热更新（网页上传文件）。管理页新增「配置更新」页签，登录后可直接上传 9 个配置文件，服务端自动校验、备份、原子写并清缓存，首页自动刷新。**本次改的是 `src/` 下的 API 与页面，必须换一次镜像；换完之后日常改书签、样式、部件配置全部走网页上传，不再拉镜像、不再 SSH 覆盖文件、不用重启容器。** 所有既有配置文件一个都不用覆盖。

### 变更

| 模块 | 内容 |
|---|---|
| 通用工具 | 新增 `src/utils/config/upload.js`：与 MCP 一致的 9 文件白名单（`settings` / `services` / `bookmarks` / `widgets` / `docker` / `kubernetes` / `proxmox.yaml` + `custom.css` / `custom.js`）；目标路径只由固定表拼接，杜绝 `../` 穿越；校验 YAML 语法与顶层结构（拦截把 bookmarks 传成 widgets 的误操作）、体积上限、二进制混入；写盘前按文件生成时间戳备份并各保留最近 10 份；临时文件 + rename 原子替换；按备份名一键回滚（回滚前再备份当前内容） |
| API | 新增 `/api/config/upload`：`GET` 列表 / 下载 / 读原文，`POST` `validate` / `upload` / `restore`；`withAuth` 要求登录、显式同源校验防 CSRF、写操作限流 30 次/分钟；写后调用 `invalidateDashboardData()` 清掉首页数据缓存 |
| 管理页 | 新增 `src/components/manage/config-updater.jsx`：拖拽 / 多选上传（升级包解压后全选即可）、上传前逐文件校验预览、批量上传结果、下载当前配置留档、备份列表与一键回滚；`manage.jsx` 增加第三个页签，并支持 `/manage?tab=files` 直达（书签 YAML 损坏时仍能进配置页修复） |
| 缓存 | `src/pages/api/config/[path].js` 为 `custom.css` / `custom.js` 增加 `Cache-Control: no-cache, must-revalidate`（Next.js 自带基于内容的 ETag 与 304 由框架处理），保证上传后首页 `location.reload()` 拿到的是新样式 / 脚本，不被浏览器启发式缓存挡住 |
| 文档 | 部署文档新增 6.11 节、兼容矩阵新增 v1.2.0 行、`config-template/README.md` 增加网页上传说明 |

### 新增环境变量（全部可选，不设即用默认）

| 变量 | 默认 | 作用 |
|---|---|---|
| `HOMEPAGE_CONFIG_UPLOAD_MAX_BYTES` | `524288`（512KB） | 单文件字节上限，硬上限 2MB（与 API bodyParser 对齐） |
| `HOMEPAGE_CONFIG_WRITE_LIMIT` | `30` | 每个 IP 每分钟允许的写请求（上传 / 校验 / 回滚）次数 |

### 升级规则（重要）

- **本次必须换镜像**（新增 API 与页面），镜像 tag 改 `:v1.2.0`。
- **不用覆盖任何配置文件**：`custom.css` / `custom.js` / `widgets.yaml` / `bookmarks.yaml` / `settings.yaml` 全部保持原样。
- **以后改配置**：登录 → 首页右下「管理书签」→「配置更新」→ 选文件 → 上传并应用；不用再拉镜像、不用进群晖文件管理器、不用重启容器。
- **只有升级程序代码**（`src/` 下的 React / API）才需要换镜像。
- 回滚：镜像 tag 改回 `:v1.1.0`；上传产生的 `.bak` 备份仍在配置目录，不影响回滚。

### 测试与验收

- 定向 Vitest 27/27（工具 10 + API 8 + 组件 3 + 自定义资源 6）；全量 Vitest **587 文件 / 2100 用例全通过**；全量 ESLint 0 错误。
- **容器内真实冒烟**（`:v1.2.0`，挂载配置目录 + 开启登录）：**25/25 全通过** —— 匿名 GET/POST 上传接口 401、`/manage` 307、`no-cache` + Next 原生 ETag 与普通条件请求 304；登录后列表 9 文件 / maxBytes 524288；validate 合法 200 / 结构错误 400；上传 `custom.css` 返回 200 + `.bak`、内容立即更新、ETag 与 `/api/hash` 同步变化；白名单外文件名 400、顶层结构不符 400（磁盘不变）、跨站 403、下载 200 + attachment、按备份名回滚 200 且原文逐字恢复、非法备份名 400、写限流出现 429。

### 发布坐标

- 镜像 `:v1.2.0` = `:latest` = `:sha-06d0bc4`，digest `sha256:63944f17bb5002d86a43f6921cc85018543908d130a2cd0061db9fdc440f7602`（Registry API 三标签核验一致）。
- 代码 commit `06d0bc4`，git tag `v1.2.0` 指向该提交；`dev` / `feat/bookmark-manager` 已同步推送。文档坐标回填为独立 commit。
- 离线镜像 `homepage-image-v1.2.0.tar`（81MB，sha256 `8986956cfb3023bd11d37efb5a577d3c09deebaf6bcd5718b7920660dd717bcb`）。
- 交付 `homepage-v1.2.0-升级包.zip`（刻意不含配置文件）、`homepage-v1.2.0-变更说明.html`。

### 已知限制

- 上传目标固定为 9 个已知配置文件，不接受任意文件名 / 子目录；如需新增可上传文件，要改代码并换镜像。
- 备份文件与限流状态均为单容器本地 / 内存状态；多副本部署时各自独立。
- `kubernetes.yaml` / `proxmox.yaml` 不在 `/api/hash` 的监听列表内，改这两个后首页不会自动刷新，手动刷新一次即可（不影响服务端功能）。

---

## v1.1.0 — 2026-11-10

**定位**：安全与发布硬化。对应《功能升级与架构演进方案》v1.1（WBS 1.1-1 ~ 1.1-6）。首页外观、热榜源、B站选集与播放器**全部不变**，本版只收紧公开读面、补齐鉴权兜底、把发版搬到多架构 CI。改的是 `src/` 下的 React/API 代码：**必须换镜像**；`custom.css` / `custom.js` / `widgets.yaml` / `bookmarks.yaml` **都不用动**。

### 变更

| WBS | 模块 | 内容 |
|---|---|---|
| 1.1-1 | 追平上游 | GitHub compare 确认 fork 仅落后 3 commits、改动只有 2 个文件：`package.json` `2.6.0 → 2.7.0`、`docs/widgets/services/unraid.md` Unraid API key 权限 `ADMIN → VIEWER`。已等价应用，无需合并上游 |
| 1.1-1 | 5 个 GHSA 核验 | `GHSA-qxcr-4rv3-v23r`(high) 的按需重验证头绕过：本 fork 敏感 API 由 `withAuth` 在 handler 层把关，仍补三道防线 —— `proxy.js` 拒绝外部伪造 `x-prerender-revalidate*`、`/manage` 增加 `getServerSideProps` + `withPageAuth` 页面层兜底、部署文档要求反代剥离该头。另 4 条（`669x` / `rg3r` / `c4qv` / `24m5`）逐条核对：`services/proxy` 无 endpoint 时已强制 GET + 清 body、glances version 已过 `parseVersionForUrl`、`resources` disk 只按挂载点匹配不做文件探测、基线远高于 0.9.1。新增回归测试固化这些结论 |
| 1.1-2 | 公开读限流 | 新增 `src/utils/rate-limit.js`：`news` / `bilibili_music` / `bilibili_pages` / `bilibili_audio` 四个匿名端点接入按 IP 的固定窗口限流 + 安全响应头；音频额外加并发上限与跨站盗链校验。默认 180 次/分钟（普通 widget）、60 次/分钟 + 并发 4（音频），阈值全部可用环境变量调，`HOMEPAGE_RATE_LIMIT_ENABLED=false` 可一键关闭。**阈值刻意留余量，不误伤首页并发拉取与拖动进度条** |
| 1.1-3 | 凭据与登录 | 新增 `src/utils/auth-hardening.js`：`NEXTAUTH_SECRET` 占位符/重复字符/纯数字检测（默认醒目告警，`HOMEPAGE_REQUIRE_STRONG_SECRET=true` 时拒绝启动）；密码登录失败按客户端计数，5 次/分钟触发 5 分钟临时锁定，成功后清零 |
| 1.1-4 | 多架构 CI | `.github/workflows/docker-publish-fork.yml` 加 QEMU + buildx，产出 `linux/amd64` + `linux/arm64`；三标签改为 `latest` / `vX.Y.Z` / `sha-<7位>`；新增 Registry 侧 manifest 双架构校验与三标签一致性断言；可选导出 amd64 离线 tar 为 Actions artifact |
| 1.1-5 | 全量测试门禁 | 同一 workflow 新增 `quality-gate` job：发版前跑全量 `pnpm run lint` + `vitest run`，`build-and-push` 依赖其绿灯。本地日常迭代仍可只跑定向测试 |
| 1.1-6 | MCP | 代码本已完整实现 7 个工具，本版只补部署文档与 compose 注释：设 `HOMEPAGE_MCP_ENABLED=true` + 32 位以上 `HOMEPAGE_MCP_TOKEN` 即可让 AI 助手读取/校验 YAML；写权限默认关闭 |

### 新增环境变量（全部可选，不设即用默认）

| 变量 | 默认 | 作用 |
|---|---|---|
| `HOMEPAGE_RATE_LIMIT_ENABLED` | `true` | 设 `false` 关闭公开读限流（应急） |
| `HOMEPAGE_PUBLIC_WIDGET_LIMIT` / `HOMEPAGE_PUBLIC_WIDGET_WINDOW_MS` | `180` / `60000` | 普通 widget 每 IP 窗口次数 / 窗口毫秒 |
| `HOMEPAGE_AUDIO_LIMIT` / `HOMEPAGE_AUDIO_WINDOW_MS` / `HOMEPAGE_AUDIO_CONCURRENT` | `60` / `60000` / `4` | 音频代理限流与并发 |
| `HOMEPAGE_TRUST_PROXY` | `true` | 是否信任 `x-forwarded-for` 取客户端 IP；反代必须覆盖该头 |
| `HOMEPAGE_PUBLIC_ORIGINS` | 空 | 额外允许访问音频代理的源（逗号分隔完整 URL） |
| `HOMEPAGE_LOGIN_MAX_FAILURES` / `HOMEPAGE_LOGIN_WINDOW_MS` / `HOMEPAGE_LOGIN_LOCK_MS` | `5` / `60000` / `300000` | 登录失败锁定策略 |
| `HOMEPAGE_REQUIRE_STRONG_SECRET` | `false` | 设 `true` 时弱/占位符 secret 直接拒绝启动 |
| `HOMEPAGE_MCP_ENABLED` / `HOMEPAGE_MCP_TOKEN` / `HOMEPAGE_MCP_ALLOW_WRITE` | `false` / 空 / `false` | MCP 端点开关、Bearer token、写权限 |

### 测试与验收

- **全量测试门禁**：ESLint 全量 0 错误；Vitest 分 4 片共 **584 个测试文件 / 2075 用例全部通过**（新增 `rate-limit.test.js` / `auth-hardening.test.js` / `v1.1-hardening.test.js`）。
- **容器内真实冒烟**（`:v1.1.0`，挂载配置目录）：首页 200；微博 50 条 / 9 源；`X-RateLimit-Limit: 180` 等安全响应头；选集 131 首（P1 晚星 / P2 夏恋）；搜索 19 条；第 2P 音频 `206 + audio/mp4 + Content-Range` + fMP4 `ftyp`；跨站音频 403；MCP `tools/list` 无 token 401；`/manage` 未登录 307、带伪造 `x-prerender-revalidate` 头 403；限流压测 195 次请求得到 `180×200 + 15×429`，阈值精确生效。
- **R1 spike**（架构验证原型，未改生产代码）：`news.js` 逐字抽出 391 行核心逻辑，裸 Node 服务冷启动 735ms、常驻 61.2MB；9 个源的 HTTP 状态 / 顶层字段 / 递归类型签名 / `availableSources` / `items` 字段契约 **9/9 一致**，标题集合重合度 1.000。详见 `docs/R1-spike-报告.md` 与 `docs/R1-spike-对拍结果.json`。
- 回滚：直接把镜像 tag 换回 `:v1.0.5` 即可，配置层完全兼容。

### 发布坐标

- 镜像 `:v1.1.0` = `:latest` = `:sha-ffd1785`，digest `sha256:6fa01d546c22d1a5f3f3a728b4c04236ea253c00c79911f06e64cdb6e6f98b59`（Registry API 三标签核验一致）。
- 代码 commit `ffd1785`，git tag `v1.1.0` 指向该提交；`dev` / `feat/bookmark-manager` 已同步推送。坐标回填与交付物清单见升级包内 `升级说明.txt`。
- 离线镜像 `homepage-image-v1.1.0.tar`（81MB，sha256 `ea8faf4a7ec5971fbef6648ebf904943c938fef6adb84ac7aae3b744b151185a`）。

### 已知限制

- 限流与登录锁定都是**单进程内存状态**：容器重启即清空；多副本部署需靠反代统一限流。
- arm64 镜像由 GitHub Actions 云端构建，本机仅验证 amd64；群晖 x86 机型用 `linux/amd64` 无影响。
- 音频代理仍经 NAS 转发，带宽占用不变；免登录最高约 184kbps；B站偶发风控点右上角刷新即可。

---

## v1.0.5 — 2026-11-09

**定位**：修正「歌单」的语义 —— 原来把 **B站搜索结果**（不同标题的视频）当成歌单，播放时只取每个视频的第 1 个分P；现在点开一个视频后，歌单是该视频的 **「视频选集」全部分P**（同一个标题下 131 首，每首有独立 cid 与曲名），可逐首点播、切歌、自动连播。组件层 + 配置层同时改动：**必须换镜像，并同步 `custom.css`**。

### 变更

| 模块 | 内容 |
|---|---|
| 选集接口 | 新增 `/api/widgets/bilibili_pages`：`wbi/view` 取 `data.pages`（page / cid / part / duration）与视频标题，服务端缓存 24 小时、`force=1` 可刷新；只接受合法 bvid，链接按 `?p=N` 拼接，分P名剥 HTML 标签，非法 cid 过滤，单P视频用顶层 cid 兜底 |
| 音频代理 | `/api/widgets/bilibili_audio` 新增 `cid` 参数，按指定分P取音轨；cid 必须存在于该 bvid 的选集中（防任意 cid 取流），不传时兼容旧行为播第 1 个分P。共享解析逻辑移到 `src/utils/bilibili-view.js`，选集与音频两处同源 |
| 播放交互 | 搜索结果 → 点开某个视频 → 进入该视频的选集：播放器显示当前分P曲名、`x / 131`、上一个 / 下一个 / 播完自动下一首；歌单常驻、当前分P高亮、每页 20 首可翻页、每首可直达 B站对应分P；「返回搜索结果」回到视频列表，「停止」只停播放不清歌单 |
| 样式 | `custom.css` 新增 `.bili-playlist-bar`（返回 + 合集标题）；`custom.js` 与 `widgets.yaml` 的布局 / 结构不变 |
| 测试 | 新增 / 更新 4 个定向测试文件，**49/49 通过**，定向 ESLint 0 错误；覆盖分P解析、cid 白名单、切P播放、歌单高亮、分页、音量锁定 |

### 升级 / 兼容性

1. **必须换镜像**：`:v1.0.5`（或离线导入 `homepage-image-v1.0.5.tar`）。选集解析与歌单逻辑在镜像代码里，只改配置文件无效。
2. **必须覆盖 `custom.css`**（升级包内已含，LF）。也可备份 `custom.js` 的 `WALLPAPER_*` 后删掉 `custom.css`，重启容器由内置 skeleton 补齐。
3. **不用动**：`custom.js`、`widgets.yaml`、`settings.yaml`、`services.yaml`、**`bookmarks.yaml`**。
4. **Ctrl+F5** 强刷。
5. 自检：搜「纯音乐」→ 点第一条「百听不厌的120首纯音乐」→ 歌单应显示「01.晚星 - 逆时针向 / 02.夏恋 - Otokaze / …」共 131 首；点「02」后播放器标题与 `?cid=` 同步变化。

### 已知限制

沿用 v1.0.4：音频经 NAS 转发占用出网带宽、免登录最高约 184kbps、极少数分P无独立音轨、个别浏览器可能拦截带声音的自动播放。新增：B站 `wbi/view` 若返回风控（`-352`），选集显示「选集读取失败」，稍后点刷新即可；分P很多时歌单分页（每页 20 首）。全量 ESLint + Vitest 按此前取消未重跑，以定向测试 + 容器内链路冒烟为准。

### 发布坐标

- `:v1.0.5` = `:latest` = `:sha-29ce39c`，digest `sha256:ed7761e280e50503778a086c47c670740bc2f912c2f2bdd7d51675b20702d7bc`（Registry API 核验三标签一致，linux/amd64）
- 代码 commit `29ce39c`、git tag `v1.0.5`，分支 `dev` / `feat/bookmark-manager`
- 离线镜像 `homepage-image-v1.0.5.tar`（81 MB，sha256 `ffe0a56abfcafa4f537f832d2171293b64c63d2b21e80b4ce0e9d59516d74407`）
- 容器内冒烟：首页 200、选集 **131 个分P**（P1 晚星 / P2 夏恋 / P3 秋日私语）、B站搜索「纯音乐」19 条、第 2P 音频 `206 + audio/mp4 + Content-Range` + fMP4 `ftyp`、非法 cid 400、微博热搜 50 条 / 9 源
- 镜像内置 `custom.css` / `custom.js` sha256 与仓库三副本一致
- 发布排障：`registry.npmmirror.com` 临时 500（`team_packages` 表故障），改用 `registry.npmjs.org` 容器内构建；Docker Hub 19 MB 应用层经 daemon 代理反复 `broken pipe`，改用分块 Registry API 直传该 blob（1 MB/块）后再补推 manifest 与三个标签

---

## v1.0.4 — 2026-11-09

**定位**：按反馈一次性修好首页音乐部件的三处体验问题 —— 窗口错位、播放时歌单消失、切歌音量回弹；并把首页两栏**改成上下堆叠**（热搜在上、音乐在下，各占满整行）。组件层 + 配置层同时改动：**必须换镜像，并同步 `custom.css` / `custom.js` 两个配置文件**。

### 变更

| 模块 | 内容 |
|---|---|
| 布局修复 | 上游 `index.jsx` 的 `rightAlignedWidgets` 不含 `bilibili_music`，该部件其实是 `#widgets-wrap` 的直接子节点，被旧规则绝对定位到左上角（缩小、半透明、压住搜索框）。改法：`#information-widgets-right` 设 `display:contents` 把容器打平，所有部件统一成为 `#widgets-wrap` 的网格项，再用 `order` 固定顺序；B站部件挂在左栏还是右栏，排布结果都一致 |
| 上下堆叠 | `#widgets-wrap` 改为单列网格：搜索框 → 大号时间 → 多源热搜 → B站搜索播放依次向下，每块占满 `min(1240px, 96%)`；窄屏只收窄整体宽度，顺序不变 |
| 歌单常驻 | 点选播放后不再把结果列表替换成播放器：播放器在上、歌单在下同时显示，当前曲目高亮，可直接点其它条目切歌；播放视图的「返回结果」改为「停止」；歌单限高 245px 可滚动 |
| 音量锁定 | 原生 `<audio>` 每首歌重新挂载会回到 100%。现在用户调整一次音量 / 静音后写入 `homepage.bilibiliVolume` / `homepage.bilibiliMuted`，之后每次挂载与开始播放自动应用该值；切歌、自动下一首、刷新页面都不再回弹 |
| 分组对齐 | 上下堆叠后 `custom.js` 只测量热搜窗口作为分组卡片区的对齐基准，音乐面板变高不再把卡片区越拉越长 |
| 测试与验证 | 部件组件定向 **14/14 通过**（新增歌单常驻、点歌切歌、音量锁定 3 例）、定向 ESLint 0 错误；用真实 DOM + 无头浏览器对照验证：修复前音乐窗口 `top:8 / left:4`，修复后热搜 `top:176`、音乐 `top:448`（同宽 1240px） |

### 升级 / 兼容性

1. **必须换镜像**：`:v1.0.4`（或离线导入 `homepage-image-v1.0.4.tar`），先删 NAS 旧镜像再拉。
2. **必须同步两个配置文件**：`custom.css`、`custom.js`。`widgets.yaml`、`settings.yaml`、`services.yaml`、尤其 **`bookmarks.yaml` 不用动**。
   - 最省事：备份 `custom.js` 里自定义的 `WALLPAPER_*` 图源 → 删掉 `custom.css` + `custom.js` → 重启容器由内置 skeleton 自动补齐 → 再把自定义图源填回去。
   - 也可直接从升级包覆盖这两个文件，然后 Ctrl+F5。
3. **Ctrl+F5** 清掉浏览器缓存的旧 CSS / JS。
4. 自检：热搜在上、音乐在下；点任意结果后歌单仍在且当前项高亮；把音量调到 30% 再点「下一个」，音量仍为 30%；DOM 里没有 `iframe`。

### 已知限制

沿用 v1.0.3：音频经 NAS 转发占用出网带宽、免登录最高约 184kbps、少数视频无独立音轨、个别浏览器可能拦截带声音的自动播放。本版未引入新限制。全量 ESLint + Vitest 按此前取消未重跑，以定向测试 + 容器内链路冒烟为准。

### 发布坐标

- `:v1.0.4` = `:latest` = `:sha-b0d1eaf`，digest `sha256:c95bdefdf032489574532241b8548171e21a0e02cfa2519d0131c50e3a11e163`（Registry API 核验三标签一致，linux/amd64）
- 代码 commit `b0d1eaf`、git tag `v1.0.4`，分支 `dev` / `feat/bookmark-manager`
- 离线镜像 `homepage-image-v1.0.4.tar`（81 MB，sha256 `506492f0cab4dc3a36372da05ae0fccc2aff79aa4aa05266a5c8d0d45094ba70`）
- 容器内冒烟：首页 200、微博热搜 50 条 / 9 源、B站搜索「晴天」18 条、音频代理 `206 + audio/mp4 + Content-Range`、fMP4 `ftyp`
- 镜像内置 `custom.css` / `custom.js` sha256 与仓库三副本一致

---

## v1.0.3 — 2026-11-09

**定位**：按反馈把右侧 B站部件从「音乐区排行榜 + 视频画面」改成 **「输入关键词搜索 → 手动点选 → 只播放声音、不显示画面」**。左侧 9 源热榜、双栏布局、导航位置全部不变。组件层 + 配置层同时改动：**必须换镜像，且必须同步三个配置文件**。

> v1.0.2 条目里「B站没有公开音频流接口、未做音频流代理」的已知限制，本版已通过服务端同源代理解决。

### 变更

| 模块 | 内容 |
|---|---|
| 搜索 | `bilibili_music.js` 从音乐区排行榜改为 B站视频搜索：`api.bilibili.com/x/web-interface/wbi/search/type?search_type=video`（完整浏览器 UA 下**免登录**可用，容器内实测 `code=0` / 每页 20 条）。服务端剥离标题里的 `<em class="keyword">` 高亮标签与 HTML 实体，`bvid` 白名单校验、去重、上限 20 条，链接一律由服务端拼接；按「关键词 + 页码」独立缓存 10 分钟，手动刷新 `force=1` 可跳过（保留 60 秒最小间隔防风控） |
| 纯音频代理 | 新增 `/api/widgets/bilibili_audio`：`wbi/view` 取 `cid` → `playurl(fnval=16)` 取 DASH 音轨（免登录 3 档，自动选最高 184kbps 的 fMP4）→ 带 `Referer: https://www.bilibili.com/` **流式转发**给同源浏览器，透传 Range / 206 / Content-Range 以支持拖动进度。B站 CDN 对第三方 / 空 Referer 一律 403，所以浏览器不能直连，必须走容器代理 |
| 播放交互 | 页面里只有 `<audio controls>` + 音轨信息条 + 上一个 / 下一个 / 返回结果，**没有 iframe、没有封面、没有任何视频画面**；播放结束自动切下一首；音频加载失败给出提示；点击条目后才挂载 `<audio>`，符合浏览器自动播放策略 |
| 搜索体验 | 搜索框、最近搜索词（浏览器本地）、4 个示例关键词、结果分页（最多 10 页）、重新搜索按钮；未搜索时只显示输入提示，不请求上游、不自动出榜单 |
| 安全与隐私 | 关键词收敛（去控制字符 / 压缩空白 / ≤60 字）、页码 clamp 1–10、上游地址写死、`bvid` 白名单、CDN 域名后缀白名单（防 SSRF）、音轨地址只收 HTTPS、接口只放行 GET/HEAD；音频流由容器代理，浏览器不直连 B站 CDN，访客 IP / Referer 不暴露给 B站 |
| 兼容性 | widget key 沿用 `bilibili_music`、组件路径与 CSS 选择器不变，已部署的用户只换镜像也不会出现 `Missing`；`custom.js` 的双栏测量逻辑无需改动 |
| 配置模板 | `widgets.yaml`：`label: B站音乐`、`refreshInterval: 600000`；`custom.css` 新增搜索表单 / 最近搜索 / 分页 / 音频条样式，移除 iframe 播放器样式；三副本 sha256 一致 |
| 测试 | 新增 / 重写：搜索 API 12 例、音频代理 API 9 例、部件组件 12 例，连同 9 源热榜的 API 12 例 + 组件 9 例，本版定向 **54/54 通过**、定向 ESLint 0 错误 |

### 升级 / 兼容性

1. **必须换镜像**：`:v1.0.3`（或离线导入 `homepage-image-v1.0.3.tar`），先删 NAS 旧镜像再拉。
2. **必须同步三个配置文件**：`widgets.yaml` / `custom.js` / `custom.css`。最省事是备份 `custom.js` 的壁纸图源后删掉这三个文件，重启容器由内置 skeleton 自动补齐；**`bookmarks.yaml` 千万别删**。
3. **Ctrl+F5**。
4. 自检：
   - `/api/widgets/bilibili_music?index=4&q=%E6%99%B4%E5%A4%A9` → `query: "晴天"`、`items` ≤20、条目带 `bvid` / `rank` / `link`；
   - `/api/widgets/bilibili_audio?bvid=BV1BZbSzZEGT` → `206` 或 `200`、`Content-Type: audio/mp4`（非法 bvid 返回 400）；
   - 页面右侧显示搜索框，选中结果后出现音频控制条，DOM 里没有 `iframe`。
5. `settings.yaml` / `services.yaml` / `bookmarks.yaml` 不用动；compose 里的 `HOMEPAGE_NEWS_SOURCES` / `HOMEPAGE_NEWS_FEEDS` 仍建议删掉。

### 已知限制

- 音频流经过容器转发，播放期间会占用 NAS 的出网带宽（184kbps 档约 6 MB / 首 4 分钟曲目）；多人同时播放时按人数倍增。
- 免登录只能拿到 B站提供的 3 档 AAC 音轨（最高约 184kbps）；Hi-Res / 杜比 / 无损需要 `SESSDATA` 登录态，本版未做（也不需要账号）。
- 少数视频没有独立 DASH 音轨或已下架，会显示「音频加载失败」；换一条结果即可。
- 浏览器可能仍拦截带声音的自动播放：`<audio>` 是在用户点击后才挂载的，绝大多数浏览器会放行；万一被拦，手动点一下音频控件里的播放键。
- B站 CDN 强制校验 Referer，这是必须走服务端代理的原因；若上游改版（接口 / CDN 域名 / 签名策略），只需调整镜像里的解析与白名单，配置文件不用动。
- 全量 ESLint + Vitest 按此前取消未重跑；本版以定向测试 + 容器内真实链路冒烟为准。

### 发布坐标

- 镜像：`boyu233/homepage-bookmark-manager:v1.0.3` = `:latest` = `:sha-92da188`
- Digest：`sha256:da152802081424e2583835fab3ff126bb16dac5ece0fed9d698d380d32b4df25`（`linux/amd64`，Registry API 核验）
- 代码：commit `92da188`、git tag `v1.0.3`，分支 `dev` / `feat/bookmark-manager`
- 离线镜像：`homepage-image-v1.0.3.tar`（`docker load` 导入）

---

## v1.0.2 — 2026-11-09

**定位**：首页新增「B站音乐榜」部件（榜单 + 官方播放器内嵌播放），百度热搜与音乐榜改为左右并排；热榜部件升级为 **9 源标签切换**（百度 / 微博 / 知乎 / 头条 / 抖音 / B站热搜 + Bing / IT之家 / 少数派资讯）。组件层 + 配置层同时改动：**必须换镜像，且必须同步三个配置文件**。

### 变更

| 模块 | 内容 |
|---|---|
| 新增部件 | `bilibili_music`：服务端代理 B站音乐区排行榜（`ranking/v2?rid=3&type=all`），解析排名 / 标题 / UP主 / 时长 / 播放数 / 点赞数 / 分区；点击条目在当前页挂载 B站官方 `player.bilibili.com` iframe 播放 |
| 播放交互 | 播放器视图**替换**榜单（不叠加），带「榜单」返回、上一首 / 下一首循环切歌、在 B站打开；点击后才挂载 iframe，符合浏览器自动播放策略 |
| 多源热榜 | `news` 部件由单一百度热搜升级为 **9 源标签切换**：百度 / 微博 / 知乎 / 头条 / 抖音 / B站热搜（热榜类）+ Bing 资讯 / IT之家 / 少数派（资讯类）。工具栏单行横向滚动标签、不增加面板高度，选择记在浏览器；热榜显示排名 / 热度 / 新沸热角标，资讯显示文章发布时间。上游地址全部写死在服务端白名单，按源独立缓存，单源失败不影响其它源 |
| 首页布局 | `#information-widgets-right` 改为两列 grid：搜索框与中文时间跨整行，热搜 / 音乐各占一列；≤900px 回落单栏上下堆叠 |
| 分组对齐 | `custom.js` 同时观察两个面板，取联合外框（最小 top / 最大 bottom）写入 `--news-panel-top` / `--news-panel-height`，任一边变高都会重新对齐 |
| 安全与隐私 | 上游地址与 `rid` 写死不可配置（防 SSRF），请求只传来源 key、不传 URL；`bvid` 用 `/^BV[0-9A-Za-z]{10}$/` 校验，知乎用 URL 字符串提取 id 避免大整数精度丢失，链接一律服务端拼接或只收 http(s)；标题 / 摘要截断 + React 转义；榜单由容器代理，仅点播时浏览器才直连 B站 |
| 刷新周期 | 热榜 6 源服务端缓存 **60 秒**、资讯 3 源 **5 分钟**（按源独立 TTL）；**B站音乐榜 24 小时**（音乐区日榜按天更新）：`widgets.yaml` 的 `bilibili_music.refreshInterval: 86400000` 同时决定前端轮询与服务端缓存，TTL clamp 到 1 分钟 ~ 7 天，工具栏显示「更新于 MM/DD HH:mm」；手动刷新带 `force=1` 可跳过缓存重拉（保留 60 秒最小间隔防风控） |
| 配置模板 | `src/skeleton/` 与 `deploy/config-template/` 同步：`widgets.yaml` 新增 `bilibili_music` 段，`custom.js` / `custom.css` 更新双栏布局，三副本 sha256 校验一致；**多源标签是组件代码，不需要改 `widgets.yaml`** |
| 测试 | news API 12 例 + news 组件 10 例 + 音乐 API 10 例 + 音乐组件 9 例；本版定向 **40/40** 通过、定向 ESLint 0 错误。另用 9 个源的真实响应做过一次解析冒烟（分别 50 / 50 / 30 / 50 / 50 / 10 / 9 / 50 / 10 条） |

### 升级 / 兼容性

1. **必须换镜像**：重拉 `:v1.0.2` → 重建项目 → Ctrl+F5。只覆盖配置文件会出现 `Missing bilibili_music`。
2. **必须同步三个配置文件**：`widgets.yaml`、`custom.js`、`custom.css`。入口脚本不会覆盖已修改过的非空文件。最省事的做法：把挂载目录里这三个文件**删掉**（先备份 `custom.js` 里自定义过的 `WALLPAPER_*` 图源），重启容器，入口脚本会从镜像内置 skeleton 自动补齐 v1.0.2 版；**`bookmarks.yaml` 千万别删**。
   - 只换镜像不更配置 → 音乐部件不出现（旧 `widgets.yaml` 没有该段），首页仍是单栏热搜。
   - 只更配置不换镜像 → 页面显示 `Missing bilibili_music`。
3. `settings.yaml` / `services.yaml` / `bookmarks.yaml` 不用动；compose 里的 `HOMEPAGE_NEWS_SOURCES` / `HOMEPAGE_NEWS_FEEDS` 仍建议删掉（v1.0.1 起已失效）。
4. 自检 `/api/widgets/bilibili_music?index=4`：应返回 `boardName: "音乐榜"`、`feedNames: ["B站音乐榜"]`、`total >= 50`，条目带 `bvid` / `rank` / `link`（`https://www.bilibili.com/video/BV...`）。
5. 自检 `/api/widgets/news?index=3&source=weibo`：应返回 `sourceLabel: "微博热搜"`、`availableSources` 9 项、条目带 `rank` / `hotScore`；不带 `source` 参数时默认百度热搜。**旧镜像不认 `source` 参数会直接返回百度榜**。

### 已知限制

- 榜单依赖容器出网 `api.bilibili.com`。B站会把简写 / 自定义 UA 判为爬虫并返回 `code=-352`，因此统一使用完整 Chrome UA + 浏览器请求头（容器内实测从 `-352` 恢复为 `code: 0`、97 条）。若仍被风控或离线，显示「音乐榜暂不可用」，其余功能正常；上游失败不写缓存，下次请求会重试。
- 音乐榜默认 **24 小时**才更新一次是设计行为（日榜）；容器重启会清空内存缓存并立即重拉，工具栏刷新按钮也能提前重拉。
- 9 个来源都是各平台**未公开承诺的 Web / RSS 接口**，上游改版或加反爬会导致单个源不可用（其它源不受影响）。实测知乎网页版热榜 API 返回 401，因此改用其移动端官方 `api.zhihu.com/topstory/hot-list`；Bing 新闻 `format=rss` 已返回 HTML，因此改用必应搜索 RSS，其条目是**相关网页结果**而非新闻稿件列表。新浪系 / 百度新闻 RSS 仍是死源，未接回。
- 播放器是 B站官方 iframe，由**浏览器直连** B站，点播时会向 B站暴露访客 IP / Referer；榜单接口由容器代理，不暴露访客 IP。
- 浏览器禁止无手势自动播放，必须点一下榜单条目；部分浏览器还会拦 iframe 内自动播，此时再点播放器里的播放键即可。
- 「在 B站打开」跳视频页，不是纯音频；B站没有公开音频流接口，未做音频流代理（WBI 签名 + 防盗链 + CORS，易失效）。
- 接口是 B站未公开承诺的 Web 接口，上游改版需同步调整解析。

### 发布坐标

- 镜像：`boyu233/homepage-bookmark-manager:v1.0.2` = `:latest` = `:sha-cc55e97`
- Digest：`sha256:72395260b658a0beb17d8f58c164aa723ad6bd794c86f731acb38391dce59ceb`（`linux/amd64`，Registry API 核验）
- 代码：commit `cc55e97`、git tag `v1.0.2`，分支 `dev` / `feat/bookmark-manager`
- 离线镜像：`homepage-image-v1.0.2.tar`（`docker load` 导入）

---

## v1.0.1 — 2026-11-09

**定位**：新闻部件从「RSS 新闻聚合」改为「百度热搜榜」（纯榜单）。改的是组件代码，**必须换镜像**。

### 变更

| 模块 | 内容 |
|---|---|
| 数据源 | 改为百度热搜官方 JSON 接口 `top.baidu.com/api/board?platform=pc&tab=realtime`，服务端代理抓取；移除全部 RSS 源与并发聚合逻辑 |
| 榜单展示 | 置顶条目（↑）+ 排名 1..49（服务端上限 50 条，`limit` 默认只显示前 10 条）；前三名红/橙/黄徽标；右侧热度（如 `780.8万`）；「新 / 沸 / 热」角标；悬停显示摘要；工具栏显示榜单更新时间 |
| 更新频率 | 服务端缓存 60 秒（原 5 分钟），前端默认 60 秒自动刷新，手动刷新按钮保留 |
| 来源筛选 | 移除（只有单一榜单），不再读写 `localStorage["homepage.newsSource"]` |
| 安全 | 接口地址固定不可配置（避免 SSRF）；链接只接受 http(s)；标题/摘要由 React 转义；上游失败返回空列表 + 错误标记，不抛出 |
| 配置模板 | `src/skeleton/widgets.yaml` 与 `deploy/config-template/widgets.yaml` 同步为 `label: 百度热搜` / `limit: 10` / `refreshInterval: 60000` |

### 为什么要改

- 内置 `sina` / `sina-tech` RSS 分别在 **2018-09-23**、**2016-06-06** 之后停更，HTTP 仍返回 200；前端时间格式不带年份，看起来像「今年 9 月 23 日」。
- 百度 RSS（`civilnews` 等）是低频「焦点精选」，实测 40+ 分钟首条不变；且每条 `pubDate` 都是**抓取时刻**，按时间倒序排序时会霸占「全部」前 8 条，把真新闻挤下去，表现为「时间一直很新、内容一直不换」。
- 百度热搜榜分钟级更新，实测 1 小时内榜单顺序与条目已变化，并带真实 `updateTime`。

### 升级 / 兼容性

1. **必须换镜像**：删 NAS 旧镜像 → 重拉 `:v1.0.1`（或 `:latest`）→ 重建项目 → Ctrl+F5。只覆盖配置文件无效。
2. `custom.js` / `custom.css` **不用动**：榜单复用现有 `.news-list` / `.news-source-badge` / `.news-item-time` 样式，排名与角标颜色用内联样式，不新增 CSS 依赖。`limit` 从 8 变 10 会让窗口变高，`ResizeObserver` 会自动重测，分组卡片区对齐仍有效。
3. **旧环境变量失效**：`HOMEPAGE_NEWS_SOURCES`、`HOMEPAGE_NEWS_FEEDS`、`news.url` 不再被读取；留在 compose 里不会报错，建议删掉。
4. 建议把用户配置目录 `widgets.yaml` 的 `news` 段改成 `label: 百度热搜` / `limit: 10` / `refreshInterval: 60000`（不改也能跑，只是标题仍显示「实时新闻」、只铺 8 条、5 分钟刷新）。
5. 自检 `/api/widgets/news?index=3`：应返回 `boardName: "热搜榜"`、`feedNames: ["百度热搜"]`、`items[0].isTop: true`、条目带 `rank` / `hotScore`；若 `feedNames` 仍有「百度新闻 / 新浪国内」，说明还是 v1.0.0 镜像。

### 已知限制

- 依赖容器出网访问 `top.baidu.com`；离线或被拦截时显示「热搜暂不可用，稍后会自动重试」，其余功能正常。
- 条目链接是百度搜索结果页，不是新闻原文（与官方热搜榜行为一致）。
- 接口是百度未公开承诺的 Web 接口，上游改版需同步调整解析。

### 发布坐标

- 镜像：`boyu233/homepage-bookmark-manager:v1.0.1` = `:latest` = `:sha-390aaa3`
- Digest：`sha256:678821c624cf4f572cceb7f5ca42c7964b31a993ff9f4299e5613338ee71616d`（`linux/amd64`，Registry API 核验三个标签一致）
- 代码：commit `390aaa3`、git tag `v1.0.1`，分支 `dev` / `feat/bookmark-manager`
- 离线镜像：`homepage-image-v1.0.1.tar`（`docker load` 导入）

---

## v1.0.0 — 2026-11-07（首个定版）

**定位**：功能冻结、临时定版。可直接用于群晖 NAS 全新部署与已有部署升级。

### 已包含能力

| 模块 | 内容 |
|---|---|
| 书签管理 | 可视化编辑 + YAML 源码双模式，`/manage` 保存后即时刷新首页；写接口需登录，首页与读接口公开 |
| 鉴权 | NextAuth 4 凭据登录；`HOMEPAGE_AUTH_ENABLED` / `HOMEPAGE_AUTH_PASSWORD` / `NEXTAUTH_SECRET` / `NEXTAUTH_URL`；`HOMEPAGE_ALLOWED_HOSTS` 控制 Host 校验白名单，`HOMEPAGE_EXTERNAL_URL` / `NEXTAUTH_URL` 的 host 自动信任 |
| 搜索 | 百度 / Bing / Google / DuckDuckGo / Brave 多引擎切换，新标签打开 |
| 时间与新闻 | 中文大号加粗时间；首页常驻新闻列表（非下拉窗口），来源标签筛选、手动刷新、选择记忆 |
| 新闻来源 | 内置 `baidu` / `sina` / `ithome` / `sspai` / `sina-tech`；`HOMEPAGE_NEWS_SOURCES` 挑选内置源，`HOMEPAGE_NEWS_FEEDS` / `news.url` 自定义 RSS；服务端并发拉取、缓存、去重、排序 |
| 首页布局 | 左侧「首页」虚拟组；搜索 → 时间 → 新闻上下居中堆叠；左侧导航竖排、距顶部固定（`top: clamp(180px, 36vh, 380px)`），切换分组不跳动 |
| 分组对齐 | 非首页视图的卡片区与首页新闻窗口同起点、同高度（`--news-panel-top` / `--news-panel-height`，`ResizeObserver` 自动重测） |
| 群晖部署 | `deploy/synology-compose.yaml` 一行镜像部署；内置脱敏 `src/skeleton` 配置；入口脚本不覆盖用户已有配置；离线 tar 导入方案 |
| 浏览器扩展 | Chrome / Edge MV3，接管新标签页与启动页，仅申请 `storage` 权限，无预置地址、无遥测 |
| 脱敏 | 仓库、镜像、YAML、文档中的私有地址、标签、口令、密钥均已清除，仅保留公开演示地址与 `CHANGE_ME` 占位符 |

### 发布坐标

- 镜像：`boyu233/homepage-bookmark-manager:v1.0.0` = `:latest` = `:sha-91876c4`
- Digest：`sha256:a47d668b463b1cfc6d73056d26dd6bf27bd1bbc11f20121501ae2538116cfe16`（`linux/amd64`）
- 代码：git tag `v1.0.0`，分支 `dev` / `feat/bookmark-manager`
- 离线归档：`homepage-release-v1.0.0/`（含源码快照、定版配置、部署 YAML、离线镜像 tar、扩展、升级包、预览页、校验清单）

### 已知限制 / 注意事项

1. **配置层改动不会随镜像自动生效**：`docker-entrypoint.sh` 只在配置文件缺失/为空/与官方 baseline 一致时复制 `src/skeleton`。已有部署升级布局，必须覆盖 `custom.js` + `custom.css` 再 Ctrl+F5；组件代码改动则必须换镜像。
2. 组件代码改动（`src/pages/api/widgets/news.js`、`src/components/widgets/news/news.jsx` 等）**必须重建并更换镜像**，只覆盖配置无效。
3. 镜像仅构建 `linux/amd64`，ARM 机型需自行构建。
4. 新闻依赖容器出网拉 RSS；离线环境新闻区会停留在加载态，其余功能正常。
5. 本机无头浏览器截图不可用，布局预览以 `homepage-layout-preview.html` 与真机 Ctrl+F5 为准。
6. 上游 Homepage 的 `package.json` 版本为 `2.6.0`，与本 fork 版本号独立。

### 升级 / 回滚

- 已有部署：`homepage-panel-align.zip` 覆盖 `custom.js` + `custom.css` → Ctrl+F5；若需新版组件代码，删 NAS 旧镜像重拉 `:v1.0.0` 后重建项目。
- 回滚：YAML 的 `image` 改成 `:sha-2b2a4c3`（导航固定但未做卡片区对齐）或更早的 `:sha-4d61e9b`，重建项目。

---

## 开发阶段记录（v1.0.0 之前，未单独发版）

### 2026-11-03 — 项目起步
- fork `gethomepage/homepage`，本地部署调试；整理书签/服务/组件配置，产出第一版可视化布局。
- 发现右下角「管理书签」与「在线壁纸」按钮重叠，形成《项目完善升级方案》。

### 2026-11-04 — 鉴权、脱敏、可视化管理
- 实现书签可视化编辑与 YAML 源码双模式、原子写入与时间戳备份；`/manage` 加登录保护。
- Host 校验白名单、fail-closed 的 NextAuth 配置；修复局域网 IP 被 400 Host validation 拒绝。
- 全面脱敏：清除私有书签地址、内网 NAS 地址、标签、明文口令；GitHub 与镜像内仅保留公开演示地址。

### 2026-11-05 — 部署文档与镜像
- 生成群晖 Compose YAML 与部署方法、上线验收清单；修复 GitHub 推送历史中的残留敏感信息。
- 排查 CRLF 导致 `docker-entrypoint.sh` 启动失败、代理与 Docker Hub 推送、corepack / pnpm 下载等问题。

### 2026-11-06 — 扩展、多引擎搜索、时间、新闻
- 实现 Chrome / Edge MV3 新标签页扩展。
- 首页新增多引擎搜索、中文时间、实时新闻部件（首版为轮播 + 下拉窗口），新增 RSS 服务端代理与 `HOMEPAGE_ALLOWED_HOSTS` / `NEXTAUTH_URL` 外网访问说明。
- 镜像内置脱敏 `src/skeleton` 配置，入口脚本改为不覆盖用户自定义配置；离线 tar 与加速源方案落地。

### 2026-11-07 — 布局定版
- 新闻改为首页常驻列表 + 来源筛选，来源可通过环境变量选择（提交 `4d61e9b` / `6fb82a8`）。
- 左侧导航改为固定位置，切换分组不再上下跳动（提交 `2b2a4c3` / `463bd85`）。
- 分组卡片区与首页新闻窗口同起点同高度（提交 `91876c4` / `2b3006f`）。
- 完成全量 ESLint / 1982 用例 / 容器内构建 / 镜像 digest 核验，打 `v1.0.0` 定版并归档。
