# Markdown WOPI Editor

一个面向 Cloudreve（WOPI 协议）的 Markdown 编辑器：React + Radix UI 外壳、Monaco 编辑内核、Yjs 实时协作、KaTeX 数学渲染，支持大纲、预览、草稿保护与文件锁生命周期管理。

> 本项目只实现 WOPI 编辑器侧的应用；文件存储、权限与锁的权威实现由宿主（Cloudreve）提供。

## 特性

- **编辑体验**：Monaco（VS Code 同款内核），Markdown 高亮、原生查找替换、撤销/重做、自动换行、双向预览定位。
- **实时协作**：Yjs + y-websocket + y-monaco，同一文件多人同房间协作；服务端统一持锁、串行保存，服务端校验身份与读写权限。
- **预览**：Markdown + 代码高亮 + KaTeX 公式。渲染期会规范化两类常见失败：段落中间的 `$$…$$`、以及 `$ … $` 收尾符前带空格的写法（代码块与行内代码不受影响，`$5 和 $10` 这类金额不会被误判）。
- **数学友好的语法高亮**：Monaco 内置 markdown 语法会把行内不等号（例如 `$a_1<a_2$`、`-1<y_{k+1}<y_k<1`）当成 HTML 标签开头，而这类行往往整行没有 `>`，标签态就一路带到文件尾，导致其后所有标题失去着色。我们对那条规则加了“同一行必须存在 `>` 才进入标签态”的前瞻守卫（见 `client/src/markdown-grammar-guard.js`），真正的内联 HTML 仍然正常高亮。
- **草稿保护**：断网、休眠、会话过期或误关页签时，正文保存在浏览器本机草稿（`localStorage`，按文件隔离），可下载或重开后恢复。
- **恢复与冲突**：服务端持久化 CRDT journal；当云端被外部修改时进入只读并暂停写入，界面上可“下载当前内容”“查看冲突并合并”（逐块选本地/云端，合并结果经同一把锁与串行保存写回）或“以云端为准重载”。
- **锁生命周期**：显式退出即等真实 UNLOCK 确认后才返回成功；保存失败不会跳过解锁；UNLOCK 失败会保留自有锁值并退避重试；异常断网保留宽限期；仍有协作者时不误解锁。
- **界面**：0 圆角主壳、细分隔线、低强调图标入口；支持仅编辑 / 分栏 / 仅预览、窄屏抽屉大纲、明暗主题跟随宿主或系统。
  响应式用两个独立阈值：容器 <760px 时大纲转为抽屉，但**预览栏一直保留到 <520px** 才默认收成仅编辑（此前两者共用 760，中等宽度窗口会在没有任何提示的情况下丢掉预览栏）。

## 补全范围（编辑器定位）

本项目是 Markdown 编辑器，不是代码编辑器；补全按“够用且可解释”的边界实现，不做会不断累积特例的伪 LSP。

- **文内补全**：`](#…)` 标题锚点（含同名消歧与层级路径）、`[text][label]` 引用式链接（取自本文定义）、围栏语言（取自预览实际支持的语言）、`$…$`/`$$…$$` 内的 KaTeX 命令与环境。
- **代码块内**：只用两类来源——该围栏语言对应 grammar 自带的词汇，以及同一文档、同一语言其它代码块中已出现的标识符。单一代码路径，不按语言写分支、不维护人工词表或按语言片段库。
- **不做伪 LSP**：类型、签名、`.` 之后的成员补全与诊断都需要真正的语言服务，本项目不自行近似。若将来确需代码智能，应整体引入上游组件（例如按设置启用 Monaco 的 TypeScript worker），而不是在本仓库内逐层堆轻量特例。

## 架构

```
Cloudreve ──form POST(access_token)──▶ /wopi/edit (shim)
                                        │ 建立 128-bit sid，token 只留在服务端私密状态
                                        ▼
                              /static/monaco-editor.html#s=<sid>
                                        │
        Monaco + Yjs ◀──WebSocket /collab/<roomKey>──▶ 服务端房间（单写锁 + CRDT）
                                        │
                              GetFile / PutFile / LOCK / REFRESH_LOCK / UNLOCK
                                        ▼
                                    Cloudreve WOPI
```

- `server.js`：HTTP 入口、shim、会话（sid）与 WOPI 上游调用、`/api/doc|save|status|keepalive|unlock|resolve`。
- `collaboration.cjs`：房间、Yjs 协议、journal 持久化、锁获取/续期/释放、退休与重试。
- `server-state.cjs`：宿主文件元数据到内部状态的映射。
- `client/src/workbench/`：React 外壳（Toolbar/Outline/RecoveryBar/StatusBar/Dialog）与 `session.js`（单一 Monaco/Y.Doc/Provider 生命周期）。
- `client/src/`：预览管线（Worker）、草稿存储、Markdown 分析、图片粘贴、主题跟随等。

## 快速开始

要求：Node.js ≥ 20（开发用 24），npm。

```bash
npm ci
npm run build     # 先跑测试，再构建前端，最后校验入口资源
PORT=3001 BASE_URL=http://127.0.0.1:3001 npm start
```

可用环境变量：

| 变量 | 说明 | 默认 |
|---|---|---|
| `PORT` | 监听端口 | `3001` |
| `BIND` | 绑定地址 | `127.0.0.1` |
| `BASE_URL` | 对外基址，用于 Origin 校验与 discovery | 由请求 Host 推断 |
| `ALLOWED_ORIGINS` | 允许的额外来源，逗号分隔 | 空 |
| `COLLAB_DATA_DIR` | 协作 journal 与私密会话恢复记录目录（必须持久挂卷） | `./.runtime/rooms` |
| `COLLAB_SAVE_MS` | 自动保存延迟 | `1000` |
| `COLLAB_GRACE_MS` | 断线宽限期 | `15000` |
| `LOCK_REFRESH_MS` | 锁续期间隔 | `240000` |
| `MOCK=1` | 脱离宿主用内置 mock 文稿自测（含 LOCK/REFRESH_LOCK/UNLOCK/PUT 全套锁语义） | 关闭 |
| `MOCK_FILE` | `MOCK=1` 时读写的样本文件路径 | 镜像内 `/app/mock-data.md`；源码运行为 `./mock-data.md` |

## Docker 部署

镜像为多阶段构建：构建阶段跑 `npm ci` → `npm run build`（含全部测试与入口资源校验）→ `npm prune --omit=dev`；运行阶段只带生产依赖、`server.js`/`server-state.cjs`/`collaboration.cjs`、构建产物 `static/` 与 mock 样本，以非 root 用户 `node` 运行，暴露 3001，journal 默认写在 `/data/rooms`。

### 预构建镜像（GHCR，双架构）

推 `main`、发 release、或手动 dispatch 时，CI 会把镜像发到 GHCR（公开包，无需登录）。镜像是 **linux/amd64 + linux/arm64 双架构的一个 manifest list**（`docker pull` 会自己挑），因此 Apple Silicon / ARM 小主机可直接跑。

```bash
# 直连 GHCR（海外网络）
docker pull ghcr.io/gsagentorg/markdown-wopi:latest
docker pull ghcr.io/gsagentorg/markdown-wopi:sha-<短 sha>   # 锁定具体构建

# 国内 / GHCR 直连不通时走 NJU 镜像站（只换前缀）
docker pull ghcr.nju.edu.cn/gsagentorg/markdown-wopi:latest
podman pull ghcr.nju.edu.cn/gsagentorg/markdown-wopi:latest
```

tag 规则：`main`、`latest`（仅默认分支）、`sha-<短 sha>`；发 GitHub Release 时额外打 semver tag（当前尚未建 release）。PR 只构建不推送。

已实测（2026-11-13）：`ghcr.io` 在本机直连与经代理都是 TLS `unexpected eof`（`api.github.com` 同时可通 ⇒ 缺的是 `ghcr.io` 出口，不是 ACL）；换 `ghcr.nju.edu.cn` 前缀后 `podman pull` **真实拉到并跑通 MOCK 自检**（healthz 200、CheckFileInfo、attach、save 200、unlock 204、他人重新加锁 200）。注意 **NJU 只镜像了 ghcr，没有 dockerhub**（`docker.nju.edu.cn` 返 403），所以基础镜像仍得走 `registry.cn-hangzhou.aliyuncs.com/arm64m/*` 或直接 docker.io（本机实测可拉）。

一个別当 bug 的现象：`podman image inspect ... --format '{{json .Config.Healthcheck}}'` 拉到本地会是 `null`，而 registry 里的 config blob **确实带 `Healthcheck`**（amd64/arm64 两份都验过）⇒ 这是 podman 不消费镜像内 HEALTHCHECK，不是发布物坏了；容器健康检查请用编排层（compose/systemd）或 `podman run --health-cmd`。

```bash
# 构建（CI 用默认 registry；国内网络可换镜像源）
docker build -t markdown-wopi:local .
docker build --build-arg NPM_REGISTRY=https://registry.npmmirror.com -t markdown-wopi:local .

# 运行：journal 必须挂卷，否则重启即丢协作恢复数据
docker run -d --name wopi-md-editor \
  -p 127.0.0.1:3001:3001 \
  -e BASE_URL=https://<你的编辑器域名> \
  -e ALLOWED_ORIGINS=https://<你的 Cloudreve 域名> \
  -v wopi-md-editor-data:/data \
  markdown-wopi:local
```

只绑定 `127.0.0.1`，对外经反向代理或隧道（frp/nginx）暴露；`BASE_URL` 必须与浏览器实际访问的 scheme/host/port 一致，否则 Origin 校验与 discovery 里的 `urlsrc` 会对不上。

不带宿主的自检（镜像内已含 `mock-data.md`）：

```bash
docker run -d --name wopi-mock -p 127.0.0.1:18081:3001 -e MOCK=1 -v wopi-mock-data:/data markdown-wopi:local
curl -s localhost:18081/healthz                                   # ok
curl -s localhost:18081/mock/wopi/files/1                         # CheckFileInfo
curl -si -X POST 'localhost:18081/wopi/edit?WOPISrc=http%3A%2F%2F127.0.0.1%3A3001%2Fmock%2Fwopi%2Ffiles%2F1' \
     --data-urlencode 'access_token=mock' | grep -i location       # 303，且不含 access_token
# 用上一步 #s= 后的 sid：
curl -s localhost:18081/api/doc/<sid> | head -c 200                # canWrite:true
curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:18081/api/save/<sid>    # 200
curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:18081/api/unlock/<sid>  # 204
curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:18081/mock/wopi/files/1 \
     -H 'X-WOPI-Override: LOCK' -H 'X-WOPI-Lock: outside'         # 200 ⇒ 锁确实已释放
```

注意 `WOPISrc` 要写**容器内**地址（`127.0.0.1:3001`），不是宿主映射端口——服务端是自己去回连宿主的。

两个实测坑：

- **podman 默认 OCI 格式会丢掉 `HEALTHCHECK`**（构建时警告 `HEALTHCHECK is not supported for OCI image format`，`podman image inspect` 里 `Healthcheck` 为 `<nil>`）。要保留就 `podman build --format docker`，或改用编排层的健康检查；`docker build` 不受影响。
- 镜像约 629 MB（含 Monaco/KaTeX 等生产依赖与构建产物）。

### 生产部署（容器）

现成样例：[`infra/compose.example.yaml`](infra/compose.example.yaml)（拷走改名 `compose.yaml`，填尖括号项）。上线四步：

1. **填两个必填项**：`BASE_URL`（浏览器实际访问的 scheme/host/port，必须完全一致）与 `ALLOWED_ORIGINS`（Cloudreve 站点地址）；对外只绑 `127.0.0.1:3001`，公网经你自己的反向代理或隧道暴露（反代/隧道配置属部署方环境，仓库不携带，必需项见下节）。
2. **起服务并自检**：`docker compose up -d`（podman 用 `podman-compose up -d`），然后
   ```bash
   curl -s localhost:3001/healthz                                   # ok
   curl -s localhost:3001/hosting/discovery | grep -c '<app '        # 必须是 1
   ```
   第二条不是形式：同一份 discovery 里多声明一个 net-zone，Cloudreve 就会多建一个同名编辑器条目。
3. **在 Cloudreve 后台只导入一次**：删掉历史重复的 WOPI 应用条目 → 导入 `<BASE_URL>/hosting/discovery` → 把 `md`/`markdown` 的默认应用指向新建的那条。每次导入都生成**新 uuid**，所以重复导入会累积条目，默认应用也需要重新指。
4. **升级与回滚都是换 tag**：把 `image:` 改成 `:sha-<短 sha>` 再 `up -d`。**别删数据卷** —— `/data/rooms` 里是协作 journal，丢了未落盘的协作内容就回不来。

两个容易踩的点：

- `WOPI_APP_NAME`（discovery 里的展示名）与 `WOPI_NET_ZONE` 是**导入时**写进 Cloudreve 数据库的；改了环境变量必须回后台**重新导入**才生效，光重启服务不会改已存的条目。
- 镜像内的 `HEALTHCHECK` 只在 Docker 侧生效；podman 不消费它，compose 样例里已显式写了一份 `healthcheck:`，直接用那份。

## CI

两个互相独立的 workflow（刻意不揉在一个文件里）：

| 文件 | 触发 | 做什么 |
|---|---|---|
| `.github/workflows/test.yml` | push 到 `main`、所有 PR | checkout → Node 24（npm 缓存）→ `npm ci` → `npm test` → `npm run build`（含入口资源校验） |
| `.github/workflows/docker.yml` | 同上路径过滤；另加 `release: published` 与 `workflow_dispatch` | `build` 矩阵 amd64/arm64 各自原生 runner（arm64 用 `ubuntu-24.04-arm`，不可用时自动装 QEMU），每架构先推 `:tmp-<full sha>-<arch>`；PR 只构建不推。`merge` 用内置 `GITHUB_TOKEN` + `buildx imagetools create` 合成双架构 manifest list 到正式 tag，再拉回来断言两个平台与 `HEALTHCHECK` 仍在 |

CI 里 `npm ci` 用 `--registry=https://registry.npmjs.org --replace-registry-host=always`，这样 lockfile 里的镜像源地址不影响公共 runner。测试工作流不上传构建产物；镜像只发 GHCR（发布方式与坑见上节）。

## 接入 Cloudreve

可以挂在站点根，也可以挂在子路径下（`https://<域名>/<前缀>/`）。`BASE_URL` 原样决定一切：

```bash
BASE_URL=https://wopi.example.com:3443/markdown     # 子路径部署
ALLOWED_ORIGINS=https://wopi.example.com:3443       # 只比 origin，路径会被忽略
```

反向代理的两种写法都支持（后端会按 `BASE_URL` 的前缀自己挂载，也接受被剥掉前缀的转发）。挂到子路径时最少要这几项：

```nginx
location /markdown/ {
    proxy_pass http://127.0.0.1:3001/;            # 结尾带 / = 剥前缀；不带也行（后端自己剥）
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;       # /collab 走 WebSocket，缺了打不上
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 300s;                      # 必须 > 240s 心跳，否则协作频道被闲置掐断
}
```

写法 B 的失败形态值得记住：如果跑的是不认识前缀的旧镜像，`/markdown/hosting/discovery` 会返回 **`{"ok":false}`**（我们的 404），而不是 nginx 的 HTML 404 —— 看到这个 JSON 就说明请求已经打到应用、只是前缀没被认。

上线后自检：

```bash
curl -s https://wopi.example.com:3443/markdown/healthz                       # ok
curl -s https://wopi.example.com:3443/markdown/hosting/discovery | grep -c '<app '   # 必须是 1
```

其余接入步骤（导入 discovery、Cloudreve 侧配置）见下。

## 图标与 `favIconUrl`

入口图标是 `client/assets/icon/`（tracked）：`icon-16/32/48/64/192/512.png` + `favicon.ico`（16/32/48/64 四档合在一个 .ico 里）。构建时 `client/build.mjs` 把它们搬进 `static/` 根，`finalize-build.mjs` 将模板里的占位 `<link rel="icon" href="data:,">` 换成四条**相对**链接（16/32/shortcut .ico/apple-touch），因此子路径部署下浏览器解析出的地址天然带前缀（实测解析为 `<前缀>/static/icon-16.png` 等）。

`/hosting/discovery` 的 `<app>` 同时带 `favIconUrl="<BASE_URL>/icon-64.png"`，Cloudreve 导入时把它原样存成 viewer 的 `icon` 字段（隔离实例实测：导入一次得 1 条，`display_name='Markdown Editor'`、`icon='…/mdedit/icon-64.png'`）。

改图标只需替换 `client/assets/icon/` 里的文件；改 `favIconUrl` 或展示名后必须回 Cloudreve 后台**重新导入**才生效（导入时落库）。

## 测试

```bash
npm test        # 单元/集成：单元 + 真实 HTTP 替身 + 锁生命周期 + MOCK 宿主 + 预览/草稿/主题/语法守卫
npm run build   # 测试 + 构建 + 入口资源校验
```

测试覆盖了：双写者单锁与串行保存、只读与越权拒绝、断线合并、journal 恢复、外部修改阻塞与三方合并端点（含失败保持 blocked、多协作者广播、独立 GetFile 与 Size 字节一致）、显式退出/异常断网/注销失败/并发 attach、MOCK 宿主的锁生命周期、公式渲染、未闭合围栏诊断、Monaco 语法守卫、草稿清理与恢复策略。行级三方合并另有 `client/merge-core.test.mjs` 纯函数单测（双侧/单侧/增/删/空 base/CRLF）。

## 安全与边界

- WOPI `access_token` 仅在服务端使用：恢复记录默认存于 `COLLAB_DATA_DIR/sessions/`，目录 0700、记录原子替换且 0600，拒绝非本用户文件、符号链接和不安全权限。不写入日志、不返回前端、不进入浏览器 URL/localStorage；前端仍只拿随机 sid。此目录现在包含有效凭据，备份与卷访问必须同样私密，不得入库或公开挂载。
- 后端重启后，同一个 sid 可在原始绝对期限内恢复；每次 HTTP/WS attach 都重新调用宿主 CheckFileInfo 校验当前权限。已过期的明确 TTL 不会被补成新的一小时；未给 TTL/给 0 保留原有一次性一小时上限，且所有会话总寿命不超过最初创建起 12 小时。过期或不合法的磁盘记录启动时及每分钟清理。
- 房间 journal 保存 CRDT epoch 与本方锁意图。重启先刷新已知本方锁；只有宿主明确返回锁丢失（409）才尝试用同一锁值重新 LOCK，绝不采用对方回显的锁。缺失快照、损坏 journal、CRDT 身份丢失或云端分歧时安全拒绝/只读，不能自动重建正文再合并旧客户端而造成重复或覆盖。
- 浏览器恢复前同步 flush 本机草稿，最多 5 次单飞恢复尝试，退避 1/2/4/8 秒；只有协议同步成功才重置预算。成功时复用原 Monaco/Y.Doc，通过 Yjs 状态向量合并，不全文替换、不整页 reload。401/403/404/410 停止自动恢复；网络/5xx/冲突不误标为 token 过期。耗尽预算后保留正文和下载能力，须从宿主重开；本机存储不可用/额度不足时既有提示与下载兜底仍然适用。
- 此恢复仅适用于本版本建立且私密状态完整的会话；升级前的纯内存 sid 不可恢复。单进程、同一持久目录是前提；原子替换不等于断电事务保证，强杀进程测试不代表电源故障、多实例或真实宿主全权限验收。
- 单个房间只持一把宿主锁；保存走服务端串行化，浏览器不直接整文覆盖。
- 单进程部署；多实例、跨账号/团队/分享权限组合、真实长 TTL 与撤权、IME 全设备矩阵尚未完整验收。
- 对外部署建议置于反向代理后并启用 HTTPS，仅暴露必要路由。

## 目录结构

```
server.js               HTTP/shim/WOPI 上游（含 MOCK 宿主的锁语义）
collaboration.cjs       房间、Yjs、journal、锁生命周期、冲突合并
server-state.cjs        宿主元数据映射
client/src/             前端源码（预览、草稿、分析、语法守卫、主题、图片）
client/workbench/       React 外壳与构建入口
test/                   集成、锁生命周期与 MOCK 宿主测试
mock-data.md            MOCK=1 自测样本
Dockerfile              多阶段镜像（构建阶段跑测试，运行阶段非 root）
.github/workflows/      test.yml 与 docker.yml
infra/compose.example.yaml 容器编排示例（反代/隧道配置属部署方环境，不入库）
```


## 为什么不用现成方案

这个项目的目标很窄：**在 Cloudreve 的原生文件上实时协作编辑同一个 `.md`，同时不破坏宿主权限与文件锁，也不丢内容**。按这个目标逐项比对过现有方案：

| 方案 | 符合的部分 | 不满足的部分 |
|---|---|---|
| [Cloudreve 内置 Markdown 编辑器](https://docs.cloudreve.org/usage/file-apps) | 原生读写宿主文件、遵循宿主权限与锁、零部署 | 无实时协作；无草稿恢复、外部改动冲突处理、公式/大纲增强 |
| [HedgeDoc](https://hedgedoc.org/)（原 CodiMD） | 开源、自托管、实时协作成熟，含演示模式与图表 | 文档存放在自己的库里，不是宿主文件；没有 WOPI，权限与文件锁需另做桥接 |
| OnlyOffice / Collabora Online（WOPI 套件） | WOPI 原生、协作成熟 | 面向 OOXML/ODF，Markdown 不是其格式；无 Markdown 预览、大纲与数学渲染 |
| HackMD / Vrite / StackEdit 等 | 编辑体验成熟 | 独立编辑器或 SaaS，无 WOPI、无宿主文件语义 |

结论：协作强的（HedgeDoc）不接 WOPI，WOPI 强的（Office 套件）不做 Markdown。给 HedgeDoc 写 WOPI 适配在理论上可行，但工作量与本实现同量级，且要改它的存储与权限假设。

因此本项目只做补缺口的那一层：**WOPI 会话与锁、服务端串行保存、CRDT 协作、草稿与冲突恢复**，编辑体验则复用成熟组件（Monaco、Yjs、KaTeX）。

## Roadmap

- [x] **VSCode 式冲突编辑器**（`external-file-changed` 的完整解决流程）— 已在分支 `feature/conflict-editor` 实现并验证，见 issue #1；**尚未发布到线上**
      三方内容：base＝房间创建时写入的不可变 `ancestor.bin`（老房间没有该文件时退回 journal 快照，并在 UI 里明确说明只能整篇取舍）、ours＝本机恢复稿、theirs＝当前云端。逐块接受（左取右）后合并结果仍通过服务端锁与串行保存写回；同时保留“全部用云端 / 全部用恢复稿 / 分别下载”。
- [x] 冲突解决后自动解除只读并恢复协作写入（重新拉取 `/api/doc` 权限并重连 provider）。
- [ ] 草稿的可见管理（按文件列出、清理、导出）。
- [ ] 更长的会话与真实 TTL 验收，以及休眠/唤醒场景。
- [ ] 多实例部署与房间归属（当前单进程）。

## License

尚未指定许可证。仓库当前为 public，在未加 LICENSE 前默认**保留所有权利**（可看不可用）。要开放使用请先补一份许可证。
