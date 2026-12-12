# 桌面端入口审计与离线回归

## 边界与版本

- Windows，独立 bundle 工作区。原工作树 main 与其 origin/main 均为 8764b8f，状态净；不代表最新远端。恢复工作树的 origin/main 为 e992e68，作为基线；未联网查询标签或线上版本。
- 8764b8f → 发行提交 acb2b03（package 2.0.3）：已含 PK16C 离线 HTML/Three、角色首字、梦境阅读和 PK19 媒体修复。acb2b03 → e992e68：聊天回执和任务收件箱（f59bf44、0a99c59）、快速退出及错误凭据停止轮询（e992e68）。
- 本地待发 3386c30 基于 acb2b03，含桌宠 8d49556、通话 07ee310。先在本分支合并待发线，验证实际候选，不重复移植。禁改原树、触碰真实凭据/历史/媒体、放宽权限、安装、推送、发布和部署。

## 审计矩阵（先复现 → 逐项补红测工单 → 最小修复 → 独立验收）

|入口|要验证的用户路径|方法与优先级|
|---|---|---|
|首次连接与切换角色|无配置、错凭据、修正、切换身份后的头像与历史|P0 登录阻断或串号；React+合成 IPC|
|梦境|启动即返回、迟到回包、失败恢复|P0 锁死；React+合成 IPC|
|聊天长任务|挂起、断线、重连、卡片与实际回执、跨角色边界|P0 丢回执/重复派发，P1 重复或误标进度；真实组件与纯逻辑|
|桌宠|静态样式、关闭、重开、脚本卡住时主窗回收|P0 无法退出，P1 不透明；独立标识 WebView2，合成回环|
|通话|无模型、WebGL 不可用、Live2D 失败时保留挂断和输入|P0 整窗故障；同上|
|聊天和作品区预览|HTML/Three、长文件可读且不越权|P1 预览失效；本机离线夹具|

不重画 UI，不扩大模型/文件/网络/设备授权，不改变后端契约，不作真实用户数据或线上测试，不将自动化覆盖等同于安装升级、真实 GPU/模型或对端设备验收。

## D1 / D2 确认缺陷（候选 4b5aad8，Windows Edge 真实主窗，合成 Tauri）

复验：离线依赖齐备后设置 PLAYWRIGHT_PACKAGE_JSON 指向本地 playwright/package.json，执行 `node scripts/desktop-entry-browser.mjs`。仅绑定本机 15405、所有其他请求拦截，fixture 用合成身份、头像和历史。

1. **D1 P0：连接改到另一个角色的后端，却沿用旧角色。** 首次配置故意填错再改对，进入 A；模拟 A 的角色刷新延迟。在偏好→常规填写 B 地址和新 token 并确认，B 的 HTTP 正常，WS 暂未握手，放回旧响应。红测：B 收到 role-a 的会话申请，缓存仍 role-a，Beta 历史未加载。ChatWindow 原仅重挂 ChatPanel，未废弃旧角色请求及头像，重新发现依赖 WS。验收：成功保存后旧请求不能回填，角色未确认时不得拿旧 ID 申请，B 仅经 HTTP 即加载角色及历史；切换后旧头像/任务卡不出现。不能放宽会话鉴权或改写后端。
2. **D2 P0：独立任务已受理，主回复失败仍给整条重发。** 发送一次，模拟请求中断、主回复查询返回 failed，同一 request_id 的任务卡已持久化。红测：运行中、断网查不到进度、随后成功并收到附件，这三个状态都伴有“发送失败，点击重新发送”。按该按钮会生成新请求 ID，不能认定原操作未执行。验收：有同请求任务凭据时抑制矛盾重发，其他失败请求仍可重试；重复刷新保留一卡、一回复、一附件、一次 ACK。仅证明客户端误显入口，不推断生产端重复写入，不改变任何任务执行或后端幂等策略。

D2 红测补充：纯逻辑 `npm.cmd test -- src/windows/chat/chatTaskCards.test.ts` 8 红、3 原测试通过。防止任务收件箱比主回复回执晚到的窗口：failed 必须先核对失败后发起的收件箱查询；临时不可达只给查询，老服务确无任务接口（404/405/501）保留原本明确失败的手动重试，接单证据不可由后续网络错误撤销。前置拒绝 not_executed 且无任务证据仍可手动重试。

## 实施与验证

- 2a07b6b：主窗在首次引导时即订阅连接变化，先清旧身份和角色资产缓存，阻断旧请求回填。切换后立即 HTTP 发现新角色，不依赖 WS 恢复。沿用原凭据验证、输入版本和会话授权逻辑。
- f1a8a46：任务卡和主回复的送达判断分离。同一请求有独立任务时不提供整轮重发；主回复 failed 要等失败后发起的任务查询。尚不明确时只可刷新进度。仅缓存当前角色/连接的请求标识，不存正文或令牌。服务器未实现任务接口时兼容原明确失败的手动重试。未更改 Rust 权限、后端/移动端契约或任务执行器。
- 本机离线回归（生产前端 f1a8a46）：指定匹配的 v1 夹具后，完整 Vitest **966 通过 / 10 跳过**（164 文件通过 / 2 跳过）；认证/身份定向 29、任务与回执定向 37 均计入全量。生产 tsc + Vite 通过，保留上游 chunk >500 kB 提示。结构门禁 695 文件，命名、feature-map 通过；对 e992e68 的 ESLint 增量门禁 24 TS 文件无新增诊断，不代表全仓 lint 清零。
- Edge 完整 React 模拟 IPC：从未配置起步，错凭据不保存，提交中改输入后旧验证成功也不覆盖，新值进入 A 并显示头像历史；延迟的 A 角色响应和旧授权 401 不污染 B，B 无 WS 也能建立正确角色会话，旧头像/历史/任务卡清除。收件箱 503 期间只查进度，运行中 → 暂不可查 → 已完成，无整轮重发，重复推送保留一回复/一附件/一次匹配 ACK。B 的任务接口 404 时保留明确失败的手动重试。原角色首字和无图、错图、组合字符，梦境快速返回、超时恢复、失败后重试、重载和认证 401/429 退避回归通过。
- 真实 React 两入口 + 已打包的离线预览 worker（SHA256 81954F4809C5C0478867DAC4CE06707AFEF613C928B1FC3996B05AD5505C0BD1，入口脚本临时副本只替换 worker 路径）：与编译/全套测试并跑首轮触发夹具 10 秒超时，页面实际回退原内容。无放宽超时或改动渲染代码，其他前端作业结束后重跑通过：Three 首帧 6310 像素，点击改变 4565；聊天 HTML 点击、脚本失败长文滚到底、撤权阻断恢复，宿主外部请求 0。此项为真实 worker + Edge 适配器，不等同于 Tauri 预览链路；单次超时保留观察，不宣称彻底解决冷启动。

离线复验（依赖和本地协议夹具预先可用）：

```powershell
# PLAYWRIGHT_PACKAGE_JSON 为本机 Playwright 的 package.json。
# PRESENCEKIT_PROTOCOL_FIXTURES 指向配套后端 tests/protocol_fixtures/v1，本次使用 fa06e641。
npm.cmd run check:structure
npm.cmd run check:naming
npm.cmd run check:feature-map
npm.cmd run lint:regressions -- e992e68
npm.cmd test -- --maxWorkers=2
npm.cmd run build
node scripts/character-avatar-browser.mjs
node scripts/desktop-recovery-browser.mjs
node scripts/desktop-entry-browser.mjs
# 需已构建 browser-sidecar/runtime/space-preview.exe 及配套依赖
node scripts/space-preview-real-entry.mjs
```

## Windows release 独立标识回归

- 同一台机器、同一份本地重建 exe，SHA256 BD5EACA2D29215593B8A2E454CD42447E12AA39565F5837107295724D560E516，生产前端 AppRoot-4W_-Ai7X.js。仅测试标识，Tauri 生产 CSP；独立用户目录，合成回环 HTTP，WS 不握手，设备感知、按需屏幕和相机关闭。不是 NSIS 安装/升级试验，不对正式程序运行。
- `scripts/desktop-entry-native.mjs`（678d561）完整走 WebView2 → Tauri → Rust → 模拟 HTTP。首启空令牌，错误凭据一次拒绝、改对后加载历史；请求头、授权和角色校验通过。主回复 503、查询 failed、任务已受理，刷新 503 再成功，无整轮重发，1 次发送 / 1 次有效 ACK / 1 张卡 / 1 份附件。偏好切换到第二个 HTTP 地址，WS 未连通也得到新角色及历史，旧任务和历史不再出现。
- 复用上一轮桌宠/通话脚本，只换测试标识。Live2D 初始化失败、3D 禁用 WebGL、3D 上下文丢失三组全部通过：通话回退头像，重试保留输入，挂断和快速进出可用；宠窗透明无底纹、关闭重开、暂停子窗脚本后主窗仍能收掉它、主窗关闭后进程退出成功。缺失模型使用现有兜底；未验证有效 GLB 和 Cubism 资产实际渲染、其他驱动、朋友电脑、系统线程整体失去响应，不改变资源分发或安全策略。

仅在隔离工作区运行。脚本将覆盖下面专用测试标识中的合成配置。Playwright 需本机可用，启动前关闭同标识的测试进程。

```powershell
$env:TAURI_CONFIG='{"identifier":"com.presencekit.entryfixture20261213"}'
cargo build --offline --locked --jobs 2 --manifest-path src-tauri/Cargo.toml --release --features tauri/custom-protocol --bin tauri-app
node scripts/desktop-entry-native.mjs
$smoke=(Get-Content scripts/pet-release-smoke.mjs -Raw -Encoding UTF8).Replace('com.presencekit.petfixture20261213','com.presencekit.entryfixture20261213')
New-Item -ItemType Directory -Force .tmp | Out-Null
[IO.File]::WriteAllText((Join-Path $PWD '.tmp/pet-release-smoke.mjs'),$smoke,[System.Text.UTF8Encoding]::new($false))
node .tmp/pet-release-smoke.mjs
cargo test --offline --locked --jobs 2 --manifest-path src-tauri/Cargo.toml --release --features tauri/custom-protocol --lib -- client_config:: background_auth:: commands::chat_delivery:: commands::chat::reply_focus_tests:: --test-threads=1
```

Rust release 定向测试 12 通过、111 未选（配置/认证退避、会话回执和引用序列化），保留已有未用 import / 测试辅助方法警告。未运行真实服务、模型、相机、屏幕采集、真实聊天或设备文件操作，未安装或发布。
