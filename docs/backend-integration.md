# docs/backend-integration.md — 后端接口与接入现状

> 本篇口径（2026-12-04 瘦身）：只保留本端接入事实——调用点、Tauri IPC、本地配置、错误与 fallback 语义、本端特有行为。接口契约正文（端点、字段、schema）以后端 `PresenceKit/docs/contracts/`（含 `three-repo/` 三仓契约目录）为唯一权威，本篇不再复制后端接口目录。
>
> 本篇头部原叠加的施工/验收记录已整段移出；移出内容曾归档于 docs/history/backend-integration-head-records.md，该归档件已随同日删除审计移出当前树，原文可由 git 历史找回。


## 只读投影的窗口内复用

桌面对今日动向、记忆摘要及创作空间读取做短期内存复用与并发去重，隐藏页不继续轮询。已有内容可先显示，再在新鲜期结束、重连或显式重试时更新；空间写入后强制回读。角色、连接配置或鉴权变化会清空旧投影，旧请求不能重新填入新代际缓存。所有请求仍走既有 API/Tauri 桥与 owner/char/realm、scope 和 revision 校验；不缓存或重放写操作，不新增 IPC、REST、WS 字段、落盘状态、管理开关或手机设置。

## 314 隔离浏览器预览（current / observe）

Windows文件poll的 `operations` 增加 `browser`，后端响应增加 `browser_tasks`。原生executor通过原grant/revision/epoch/nonce/lease/ACK处理 `action.op=browser` 和JSON query，任务冻结inspect；失联、新server epoch、任务不再列出或撤权时释放worker及Windows Job中的子进程。丢ACK不重放click，不把未知结果当完成。完整合同以相邻后端 `docs/device-file-agent-contract.md` 的314节为准。

运行前在本仓 `npm.cmd ci`，再执行 `./scripts/build-browser-sidecar.ps1 -Python <Python3.12入口>`；生成产物ignored，由Tauri资源打包到browser-workbench。无worker不广告browser能力；macOS暂不执行。worker只收最多40项/2MiB已授权文本副本，无物理路径或个人profile。虚拟loopback origin全拦截，无监听端口；可信React/Three与stdin转译支持有限React/Vite源码，不运行项目scripts、Vite插件或任意npm依赖。

复用桌面本地文件启用/暂停及具体工作区授权，拒绝无限制grant。后端沿用总闸、角色工具权限和screen视觉主备；管理面state.read提供600秒、no-store截图复核。没有新增桌面主界面、IPC或手机设置。真实Rust→Chromium、保存回读/刷新、撤权完整进程树清理和合成HTTP→真实视觉已分层通过；完整Tauri窗口→远程HTTP→VLM同链、物理故障/跨进程重启仍open。先更新后端再桌面，回滚反向；固定三仓SHA验证见后端314交付记录，未记录组合为not_verified。

## 远程 WebSocket 连接（2026-10-18，partial）

Ribbon 左上角状态点由原生 WS 的 `hello_ack` 驱动，不是本机 HTTP 探活结果。
`tokio-tungstenite` 显式启用 `native-tls`，WSS 使用系统证书校验，原有 WS/Bearer 继续可用。
缺失、空白或遗留 `ws://127.0.0.1:8080/ws/desktop` 的 websocketBase 在 Rust 加载/保存时
随 backendBase 推导：HTTP→WS、HTTPS→WSS，保留端口和反代路径前缀并追加 `/ws/desktop`。
首启和连接设置页编辑 HTTP 地址时同步默认 WS；非默认的自定义 WS 保留。保存后自动重连，
只在 hello_ack 后清除状态点；HTTP 认证测试成功仍不等于实时推送成功。
没有新增 IPC/REST/WS 字段、权限、队列或落盘文件；手机 HTTP poll/relay 无跨端行为变化。
回归及真实服务器验收状态见 docs/known-issues.md「远程后端 WebSocket 状态」条（原工单已随 2026-12-02 删除审计移出当前树，git 历史可查）。

## 292-B 远程陪玩设备采集

Windows视觉runner每10秒调用POST `/coplay/device/poll|result`（activity+sensor.write+ws.desktop），复用已有退出/stop生命周期与本地sensor、按需截图许可。连接、后端地址或授权变化后不补发旧帧；20秒一次性租约绑定服务器配置版本、角色及陪玩轮次。仅上报匹配的单个游戏、前台布尔值、存档元数据变化和可选JPEG；进程清单、标题、文件路径和存档正文不上传。Steam库路径来自后端既有coplay配置，指向用户电脑；未配置库时不推测前台窗口归属。截图只抓已确认前台游戏窗口的客户区，前后复核前台、锁屏和授权。

GET `/coplay/state.collection` 是可选状态字段；页面显示采集连接/过期及截图权限。离线不等于游戏退出；关闭客户端后无采集，也不能由云端拉起电脑进程。无新WS帧或IPC命令，手机不参与。真实游戏/锁屏/存档/云端联合验收observe，服务端完整合同见相邻后端docs/coplay-device-contract.md。

## Brief 253.6：语音感知

原 transcribe_audio 仍上传录音到 chat scope 的 POST /transcribe。新增可选 audio_perception_id；
前端内存最多保留当前一次转写 5 分钟，下一条 sendChat 仅在文本未编辑时携带该凭据，随后清除。
send_chat IPC 新增可选 audioPerceptionId，Rust 转为 POST /desktop/chat 的 audio_perception_id。
后端再校验 owner、角色、通道、文本、TTL 与单次消费；旧后端缺字段时继续只发文字。
STT 配置由管理面维护，语调仅是后端印象；不改 WS、通知、ack 或授权范围。
定向请求测试和 cargo check 通过；真实麦克风/远端 STT 联调 observe。

后端行为说明（presence 工单组「语音链路·工具泄漏·视频帧差分」，2026-10-02，**client 无代码改动**）：
`/transcribe` 合同不变（`text` 或 422）。后端现在会把「ASR 把专有名词提示当转写结果复读」的结果当作没听清，
同样返回 422 `没有识别到语音`（远程路径为「未能听清」），`useVoiceInput` / `useContinuousCallVoice` 已把 422 当正常静音，不必区分。
转写整段到齐才开始识别（本地与远程皆然），没有流式；要边说边出字需要改录音协议，三仓 open，见后端
`docs/contracts/three-repo/` 契约目录。本地引擎可在管理面切换 faster-whisper / sherpa-onnx，客户端不感知。

## 工单 264：视频电话摄像头与连续语音

工单 265：摄像头开启且后端 `video_call` 路由有效时，窗口每秒调用一次 `poll_video_call_camera`；收到一次性请求才从当前媒体轨道抓取新 JPEG 并调用 `submit_video_call_camera_frame`，挂断/换角色调用 `close_video_call_camera`。此链用于角色 `observe_video_call_camera`，与原每 4 秒周期摄像头观察并行。周期观察可每隔至少 60 秒产生主动候选，即使画面不变。周期观察使用后端 `image_presets.routes.video_call`，按需查看使用 `video_call_tool`。真实摄像头、模型及主动消息验收未完成。

Tauri `get_video_call_state` 通过 chat scope 读取 `/video-call/state`；
`observe_video_call_frame` 只上传当前 JPEG 到 `/video-call/observe`，响应的一次性
`observation_id` 最多保留 40 秒，随下一次 `send_chat` 作为 `video_observation_id`
提交。配置就绪的摄像头路由可为后端本机服务或管理员授权的私网服务。缺少有效路由时仅本地预览。通话挂断释放媒体轨道。
后端可选开启「帧差分」（管理面功能开关 `video_call_frame_diff`，默认关）：`/video-call/observe` 请求与响应形状完全不变，
客户端仍按固定周期上传；差分只在后端发生（首帧全量，之后只描述变化，写给聊天模型的描述是「底稿 + 最近几条变化」，
`[major]` 变化会作为主动候选）。按需拍照（`poll`/`result`）始终是全量描述。让客户端先做图像差分、只在显著变化时上传
（screen 路由已有的做法）是更彻底的省成本方案，**本期决定不做**，等后端差分的真实 token 对比数据再评估（open）。
连续语音的 `transcribe_audio` 仍使用 `/transcribe`；合并多段转写和输入文字时，
可随 `audio_perception_id` 传入对应的 `audio_perception_text`，由后端验证该段
确实包含在本轮消息内。文字与语音失败互不阻断。真实设备、模型和 TTS 联调为 observe。

复测修正：摄像头 `observe` 可返回 `unavailable`（模型节点或服务不可用，短暂降频）
或 `timeout`，前端显示不同状态。持续录音按有声和停顿切段，静音不上传；后端
明确返回空语音时 Tauri 转为 `NO_SPEECH`，房间不画红色错误。`send_chat`
可返回 `audio_perception_applied`，房间据此提示声学线索是否进入本轮提示构建。

## 旧 Dream 动画广播隔离（2026-09-13）

手机 `/dream/chat` → 后端 `pseudo_stream_push(profile=dream)` → desktop WS 的旧 start
有 char_id、无 domain/round_id，且 desktop transport 会写 source=reality。
因此现实 ChatPanel 的 stream-start 对带 char_id 的帧要求显式 domain=reality；
群聊、Dream 和过期角色仍拒绝。普通 owner start 无 char_id，保持兼容。
canonical message 继续使用原 scope 判断；HTTP fallback、ack 和历史无变更。
原详见 dream-isolation-2026-09-13.md（已随 2026-12-02 删除审计移出当前树，git 历史可查）；真实手机联合验收 open，见 docs/known-issues.md。


## Brief 242：统一偏好与后端设置职责（2026-09-10，见权威文档）

后端设置归属、effective state、管理面入口和跨仓边界统一维护在
[`PresenceKit/docs/modules/autonomy/feature-control-settings-and-models.md`](https://github.com/cicikat/PresenceKit/blob/main/docs/modules/autonomy/feature-control-settings-and-models.md)。
本文件只保留 Desktop 调用后端时实际需要的 endpoint、字段、错误和 fallback；Desktop 的
本地设置归属口径见 AGENTS.md「设置控制面文档」（原 `settings-control-audit.md` 已随 2026-12-02 删除审计移出当前树，git 历史可查）。

Brief 242 的 Desktop 当前结论：模型方案、角色模型/资源绑定、对话风格、思考、工具循环、
段落兜底和后端权限由管理面提供；本地外观、截图同意、语音播放和陪玩现场控制仍由 Desktop
负责。不要在本节复制后端开关表或完整 UI 设计。


## API 思考存档与回合读取（Brief 244，2026-09-11）

桌面新增 shared/api/turnReasoning.ts 的 loadTurnReasoning(turnId)，经 invokeGated
调用 Tauri load_turn_reasoning({ turnId })。Rust 使用配置中的标准 desktop Bearer，
http_client() 显式 no_proxy 和 15 秒超时；GET /chat/turns/{turn_id}/reasoning 要求
memory.read，不需要也不申请 admin token。回合 ID 作为 URL path segment 编码。
响应保留 turn_id、available、entries；每次调用保留 seq/call_id/created_at/preset/model/
protocol/status/reasoning_chars/parts，parts 含 source/text，不覆盖为最后一次调用。
HTTP 错误仅透传状态码：401 接入原 authGate，403/404/503 分别展示权限不足、版本不支持、
稍后重试；空记录不代表模型没有思考，允许手动重新读取。没有自动轮询或新增落盘。
canonical turn_id 来自 send_chat 成功响应或历史显式字段，msg_id 仅对账；
缺 canonical ID 的 WS-only、历史、主动/Dream/Stage 消息不推测关联。
admin-only /observability/llm-reasoning 列表/详情仍属于管理员全局归档，本客户端不调用。
2026-09-17 只读复核：后端 chat_log._parse_day 已返回可信 assistant 元数据的可选 turn_id，
且有 test_chat_log_turn_id.py 测试源码；本次未运行后端测试或确认部署，真实重启恢复仍 open。
用户指定仅修改本仓；后端修复要求原见 ../cc-tasks/244-history-turn-id-backend-handoff.md（已随删除审计移出当前树，git 历史可查）。
前端已验证带显式 ID 的历史恢复，不按时间或正文猜测关联。展示为每次回复一个旁白，
本地显示开关不新增 IPC 或 REST 契约。详情及跨仓总账待同步项原见 brief-244-reasoning.md（已随 2026-12-02 删除审计移出当前树，git 历史可查）。

2026-09-11 展示补充：本机发送中的 WS 首段可先保留思考入口，但只有 HTTP canonical
turn_id 就绪后才允许 load_turn_reasoning。展开后空记录每 2 秒重读、最多 30 次；关闭
停止定时器并忽略迟到结果。无新增 HTTP/IPC/WS 字段，不扩大 memory.read scope。
详情与后端总账待同步项原见 ui-refinements-2026-09-11.md（已随 2026-12-02 删除审计移出当前树，git 历史可查）。

本文档记录本仓当前和 `PresenceKit` 的连接方式。三仓接口总账见
`PresenceKit/docs/contracts/three-repo/`（三仓契约目录，原 three-repo-interface-catalog 已拆入此处）；桌面消息细节统一见
`docs/protocol-v0.md`。

群梦 `POST /group/{id}/dream/enter` 的预期 409 返回 `detail.code`、`detail.message` 与 `detail.retryable`。客户端按 code 分支，任一 409 后刷新一次 state；`GROUP_DREAM_ALREADY_ACTIVE` 刷新到 active 时接续既有群梦。此 HTTP 契约不新增 WebSocket 帧，5xx 正文不透传到 WebView。

---

## 后端来源

后端项目：`PresenceKit` 仓库（通常与本仓库同级）

关键后端文件：

| 功能 | 后端文件 |
|---|---|
| FastAPI 管理服务和 WS 路由 | `admin/admin_server.py` |
| 桌宠 WS 连接管理 | `channels/desktop_ws.py` |
| 桌宠 channel fallback | `channels/desktop.py` |
| HTTP 对话入口 | `admin/routers/chat.py` |
| 短期历史接口 | `admin/routers/memory.py` |
| 花园状态接口 | `admin/routers/garden.py` |
| 情绪状态接口 | `admin/routers/mood.py` |
| 活动状态接口 | `admin/routers/activity.py` |
| 日记只读接口 | `admin/routers/diary.py` |
| 聊天日志只读接口 | `admin/routers/chat_log.py` |
| 感知接口 | `admin/routers/sensor.py` |

默认服务地址：`http://127.0.0.1:8080`

## 客户端本地配置

P-02 之后，本仓 的后端连接配置从本地配置文件读取。仓库提供模板：

```text
config/client.example.json
```

本机覆盖文件为：

```text
config/client.local.json
```

`config/client.local.json` 已加入 `.gitignore`，不要提交真实 admin token。也可跳过手改 JSON：客户端内
偏好 → 系统设置 页提供了可视化编辑（backendBase / websocketBase / token 三字段 + 测试连接 + 保存），
详见下方「HTTP：连接设置页」一节。文件不存在或字段缺失时，客户端使用当前兼容默认值：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `backendBase` | `http://127.0.0.1:8080` | Rust Tauri command 访问后端 HTTP 的 base URL，不包含末尾 `/` |
| `websocketBase` | 从 `backendBase` 推导 | 空白/缺失/遗留本机默认值跟随后端；自定义地址保留；legacy `token` query 会被移除 |
| `adminToken` | 当前本地开发默认 token | 仅 Rust 侧读取，用于 HTTP / WebSocket Bearer header，不透传给前端日志 |
| `sensorConfig.enabled` | `true` | 是否启动 Tauri 内嵌 sensor runner |
| `sensorConfig.windowSeconds` | `30` | sensor 聚合窗口长度 |
| `sensorConfig.tickSeconds` | `5` | sensor 采样/推送 tick |
| `sensorConfig.sensorVersion` | `emerald-client-rust-1.0` | sensor 版本标识 |

兼容说明：旧的 AppData `sensor_config.json` 仍可作为 sensor 兼容配置来源；新的 `config/client.local.json` 优先级更高，并同时覆盖 HTTP base、WS base、admin token 和 sensor 配置。

Rust/Tauri HTTP client 统一显式禁用代理并设置超时：普通请求 15 秒，chat / wake / Dream 等 LLM 路径 120 秒。使用共享安全错误处理（`safe_http_error`）的受保护路径按后端 SEC-AUTH-2 语义区分错误：401（token 无效）返回 `HTTP 401: 认证失败，请检查本地 token 配置`；403（token 有效但 scope 不足）返回 `HTTP 403: token 权限不足（缺少 scope，检查该 token 的 profile 是否为 desktop）：<detail>`，detail 为后端透传的所需 scope；429（认证失败限速）返回 `HTTP 429: 认证失败次数过多，来源 IP 已被临时限制，稍后重试`。以上文案均不包含 token 值。

---

## 当前客户端调用点

| 客户端文件 | 调用 |
|---|---|
| `src/shared/api/backend.ts` | `sendChat()`、`loadGardenState()`、`loadDiaryList()`、`loadDiaryEntry()`、`loadSensorRealtime()`、`getPromptAssets()`、`patchPromptAssets()` |
| `src/shared/api/chat-settings.ts` | `getChatSettings()`、`setChatMode()`、`setChatStyle()`、`setChatMultiMessage()`，由偏好面板「其他」tab 的 `ChatSettingsSection` 调用 |
| `src/shared/api/ws.ts` | `wsClient.connect()`、通过 Tauri commands / events 完成 legacy WS 收发 |
| `src/shared/state/toolStatusOverlay.ts` | 内存态 `tool_status` 队列；仅覆盖动向 NOW，不写 StateEngine、timeline 或本地偏好 |
| `src/shared/design-mod/presenters/` | 统一 Sidebar Status/Flow/Garden/Diary presenter；复用 Tauri API、共享 mood/activity poller，不新增后端接口 |
| `src-tauri/src/ws_bridge.rs` | 原生 WS 连接、Bearer header、URL 清洗与前端事件桥接 |
| `src-tauri/src/lib.rs` + `src-tauri/src/commands/` | `send_chat`、`load_garden_state`、`load_diary_list`、`load_diary_entry`、`get_prompt_assets`、`patch_prompt_assets`、头像 / Dream 背景文件 commands、Dream 字体目录扫描、主题 / 布局 Mod manifest 与 CSS 扫描（command 注册在 lib.rs，实现已按域拆分到 commands/ 与各子系统模块） |
| `src/windows/chat/components/ChatPanel.tsx` | 启动历史、发送消息、订阅 WS 主动消息 |
| `src/windows/chat/components/Ribbon.tsx` | 读取 WS 连接状态 |
| `src/windows/chat/components/SubGarden.tsx` | 消费 `GardenPresenter` 展示花园状态 |
| `src/windows/chat/components/SubDiary.tsx` | 消费 `DiaryPresenter` 展示日记列表并调用独立详情窗口 |
| `src/windows/chat/components/SubStatus.tsx` / `SubFlow.tsx` | 消费 `StatusPresenter` / `FlowPresenter`；不自行建立 HTTP、WS 或 sensor 轮询 |
| `src/features/app/ChatWindow.tsx` | Chat 偏好「世界」页读取并保存 Reality Prompt Assets |
| `src/shared/api/connectionSettings.ts` | `getTokenStatus()`、`testBackendAuth()`、`verifySavedToken()`、`saveClientConfig()`，由引导门禁与偏好面板「系统设置」调用 |
| `src-tauri/src/client_config.rs` | `get_token_status`、`test_backend_auth`、`verify_saved_token`、`save_client_config` |

---

## HTTP：连接设置页（偏好 → 系统设置）

桌面端不再要求手改 `config/client.local.json` 才能配置后端连接：偏好面板新增「系统设置」tab（编号 0，
`ConnectionSettingsPage`），提供 backendBase / websocketBase / token 三个字段与「测试连接」「保存」两个按钮。

- **Token 不回显明文**：`load_public_client_config` 一直不返回 token；这里新增的 `get_token_status`
  只返回 `{configured, prefix}`（prefix 为已保存 token 的前 8 位），页面上 token 输入框永远从空白开始，
  只用于填写新值，留空保存即保留原值不变。
- **测试连接** 用输入框里的候选值（而非已保存值）调 `test_backend_auth(backendBase, adminToken)` →
  Rust reqwest GET `{backendBase}/auth/whoami`（该端点零 scope 依赖，任意有效 token 可调，见后端仓
  `docs/security.md`）。成功显示 `{label, scopes}`；401 显示「token 无效」，其余走通用 HTTP 状态码文案。
- **保存** 调 `save_client_config(backendBase, websocketBase, adminToken?)`，写回
  `local_config_candidates()` 中第一个已存在的文件（都不存在则用 `app_config_dir()`，自动建目录），
  读→JSON 层面 merge→原子写（先写 `.tmp` 再 `rename`），只覆盖这三个字段，文件内其他自定义键保持不变。
  Token 字段为空则不写入 `adminToken` 键，即不改动磁盘上已有的值。
- **即时生效范围**：HTTP 请求每次都经 Rust `load_client_config()` 重新读文件，保存后无需重启即可生效；
  WebSocket 在保存成功后自动用重新读取的有效配置调用 `wsClient.reconnect(url)`，页面保留手动重试入口。
- 前端页面在改动 token 前会弹一次确认对话框（仅当输入框非空、确实要覆盖已保存 token 时触发）。

---

## HTTP：生成后段落兜底开关（偏好 → 系统设置）

`OutputSegmentEnforceSettingsPage` 只展示普通运行时开关与后端返回的有效长度阈值，不承载 Prompt
检视信息。请求集中在 `src/shared/api/outputSegmentEnforce.ts`，并通过 Tauri command 访问后端：

```text
页面挂载 → invoke("get_output_segment_enforce_settings")
  → Rust GET /output-segment-enforce

用户切换 → invoke("update_output_segment_enforce_settings", { enabled })
  → Rust PUT /output-segment-enforce { "enabled": bool }
```

两条 Rust 请求均复用本地 Bearer token、`http_client().no_proxy()` 与统一 HTTP 错误处理。PUT 不提交
`min_len`，因此桌面开关不会覆盖管理面板或配置文件中设置的阈值；响应直接回写 `{enabled, min_len}`。

---

## HTTP：Reality Prompt Assets 设置

Chat 偏好「世界」页只管理 Reality Prompt Assets，不复用 Dream 设置接口。

读取路径：

```text
PromptAssetsSettings mount
  → getPromptAssets()
  → invoke("get_prompt_assets")
  → Rust reqwest GET http://127.0.0.1:8080/settings/prompt-assets
```

保存路径：

```text
PromptAssetsSettings 用户修改
  → patchPromptAssets(patch)
  → invoke("patch_prompt_assets", patch)
  → Rust reqwest PATCH http://127.0.0.1:8080/settings/prompt-assets
  → 使用响应 active 回写局部状态
```

GET 响应：

响应字段：`characters` / `lorebooks` / `jailbreaks`（各项为 `{id, label, kind}`）与 `active`（`active_character`、`enabled_lorebooks`、`enabled_jailbreaks`）；字段契约以后端 feature-control 文档为准（见 Brief 242 节链接）。

客户端兼容旧版字符串数组与新版 `{ id, label, kind }` 数组；UI 展示 `label`，保存时仅提交 GET 返回列表中存在的角色卡 `id`、世界书 `id` 和破限 `id`，不展示后端文件路径。GET / PATCH 均由 Rust 读取 admin token，并使用 `reqwest.no_proxy()`。

角色卡头像上传在 Chat 世界页先复用客户端 `AvatarCropper` 裁剪为 256 × 256 PNG，再由 Tauri `upload_character_avatar` POST `/settings/characters/{char_id}/avatar`。客户端只依赖该 endpoint 的请求/响应语义；后端物理落盘位置以 backend 的 data-taxonomy 与 DataPaths 为准，客户端不得依赖。

---

## HTTP：用户发送消息

当前真实路径：

```text
ChatPanel.send()
  → sendChat(message, replyTo?)
  → invoke("send_chat", { message, replyTo? })
  → Rust reqwest POST http://127.0.0.1:8080/desktop/chat
```

`send_chat` 的本地错误以字符串返回。连接建立失败、等待 HTTP 响应超时、
请求中断和响应读取失败分别返回 `CHAT_CONNECT_FAILED`、`CHAT_RESPONSE_TIMEOUT`、
`CHAT_REQUEST_INTERRUPTED` 和 `CHAT_RESPONSE_UNREADABLE`，由共享前端 API 翻译。
主聊天与附件入口通过 `X-Presence-Chat-Request` 发送稳定请求 ID。后端 HTTP、工具活动、stream start 和 canonical WS 用同一 ID 关联，增量仍用 msg_id。客户端发出前在本机按后端地址与角色记录未结算 ID，重启或重连后用 `GET /desktop/chat/requests/{request_id}` 对账；兼容读取旧版仅按后端地址保存的 ID。

主聊天的 HTTP 503 可用 `detail=upstream_quota_exhausted` 表明主模型额度拒绝且没有可用回复。对应的 `failed` 回执可带 `error_code=upstream_quota_exhausted`，聊天气泡仍保留原文，重发按钮提示模型额度不足。旧服务或其他失败回执沿用普通失败提示。

HTTP 中断后在后台只读查询，查询失败保留内部未知状态。completed 与正文可用性分离：缺 result 时保留 canonical ID 并自动补读近期历史，按显式 turn_id 去重。完整 canonical 回复到达后结算请求。failed、interrupted_unknown、unknown 和 not_executed 都保留手动重发入口，需本地仍有草稿，按钮点击后使用新 ID。后台对账始终只读。

running/连接中断的未知请求由 ChatReceiptPolling 有界退避跟踪：1 秒起、最多 15 秒间隔并带 jitter，观察最多 90 秒且请求年龄不超过 12 分钟；独立截止计时覆盖挂起 GET。终态或完整 WS 回复停止自动查询，迟到 HTTP 不降级已呈现状态。卸载、角色及连接配置切换使旧查询失效；API 合并同 scope/request_id 在途 GET，并在支持 Web Locks 时协调多个 WebView。完整规则及降级边界见 [聊天恢复契约](contracts/chat-correlation.md)。

旧客户端的无请求头调用及手机合同保持兼容，无新增设置、scope、IPC 或持久服务端状态。先部署后端 WS 所有权修复，再更新桌面端；旧桌面仍使用原恢复提示及手动查询。真实 Windows/Tauri 断网、快速重启及 OrangeVPS 联调仍 open；Gmail 生产验收不在 307 范围。

请求：

```json
{
  "message": "今天好累"
}
```

右键引用回复（cc-tasks/36，对齐 PresenceKit Brief 98 §2）时额外携带 `reply_to`：

```json
{
  "message": "今天好累",
  "reply_to": {
    "text": "被引用的角色气泡原文，客户端截断至 200 字",
    "ts": 1752900000.0
  }
}
```

`reply_to` 可选；`ts` 为该气泡消息的 epoch 秒时间戳（v0.1 未做逐段时间戳，取整条消息时间戳）。旧后端忽略该字段，退化为普通消息，不报错。

引用回复彻底解法第一步（2026-12-03）：引用在三端只走结构化 `reply_to`，`message` 永远是用户纯净正文。带附件发送同理：`uploadDocument(..., replyTo?)` → `invoke("upload_document", { ..., replyTo? })`，Rust 以 multipart 文本字段 `reply_to`（JSON 字符串，形状同上 `{text, ts, message_id}`）转发给 `POST /upload/ingest`，不再把引用前缀拼进 message。历史侧：`GET /chat-log/{date}` 的 entry 新增结构化 `reply_to` sidecar（`{text, ts, message_id?, author?, verification_status}`），`entry.user` 为后端投影的纯净正文；桌面 `entriesToMsgs` 经 `chatHistory.historyReplyTo` 把 sidecar 映射到消息的 `replyTo` 并用既有引用卡片渲染，不再从正文解析任何引用前缀。旧 entry 无 sidecar 时不渲染引用卡片。

后端实际返回：

```json
{
  "reply": "……",
  "emotion": "gentle",
  "turn_id": "assistant-correlation-id",
  "msg_id": "assistant-correlation-id"
}
```

客户端声明并消费：

```ts
interface ChatResponse {
  reply: string;
  emotion: string;
  turn_id?: string;
  msg_id?: string;
}
```

assistant correlation ID 已对齐：`HTTP turn_id = HTTP msg_id = WS channel_message.msg_id = WS message_segments.msg_id`。ChatPanel 优先按 `msg_id` 对账 HTTP/WS 回复；content hash 仅作为旧后端未返回 `msg_id` 或异常路径的 fallback。

`channel_message` 可额外带 `sticker?: { kind: 'sticker'; emotion: string; data_url: string }`。这是后端表情包副作用的 live payload：`content` 可以为空，客户端以 `data_url` 渲染图片气泡，`emotion` 用作无障碍文本；短期历史暂不持久化该字段。

`channel_message` 与 `POST /desktop/chat` 回包还可带有界 `artifacts[]`：`id`、`filename`、`mime`、`size`、`download_url`，可预览时加 `preview_url`。不含正文与绝对路径。ChatPanel 在第一条气泡渲染文件卡；下载走 Tauri `download_chat_artifact`（保存对话框 + Bearer GET `/chat/artifacts/{id}`），预览走 `preview_chat_artifact`（CSP 沙箱 iframe，`sandbox=""`）。历史 `GET /chat-log/{date}` 已持久化并返回 artifacts 元数据；桌面启动与翻页在首个展示分段恢复文件卡，也支持纯文件回合。手机已有文件卡 UI，后台 pending 队列补全仍为 observe。

`POST /desktop/wake` 有 assistant reply 时同样返回 `turn_id` / `msg_id`，并遵循相同 correlation ID 约束。

旧 v1 方案的 WS `user_message` 设想已降级为 post-v0.1 roadmap，见 [protocol-v0.md](protocol-v0.md)；当前 HTTP 路径为正式契约。

---

## HTTP：历史记录

ChatPanel 启动和按日懒加载只通过 Tauri `load_chat_log_dates` / `load_chat_log_day`
读取后端 `/chat-log/*`。Brief 72 已删除无调用者的 `/memory/{user_id}/short-term`
兼容 bridge 和 `bot_user_id` 配置；桌面客户端不会从该路径读取历史或将用户 ID 放入请求。
前端不传 admin token，Rust 从本地配置读取 `ADMIN_TOKEN` 并作为 Bearer header 调用当前
保留的 Tauri HTTP commands。

---

## HTTP：加载花园状态

当前真实路径：

```text
Sidebar garden tab
  → SubGarden mount
  → loadGardenState()
  → invoke("load_garden_state")
  → Rust reqwest GET http://127.0.0.1:8080/garden/state
```

后端要求 Bearer token：

```http
Authorization: Bearer <admin_token>
```

当前 token 由 Rust 侧 `src-tauri/src/client_config.rs` 从本地配置读取；前端 `src/shared/api/backend.ts` 不再保存或传递 `ADMIN_TOKEN`。后端协议未变，仍要求 Bearer token。

后端文件：

- `PresenceKit` 仓库（通常与本仓库同级）的 `admin\routers\garden.py`
- 同仓库的 `core\garden\manager.py`
- 同仓库的 `docs\garden.md`

返回结构：

`slots[]`（每槽含 `slot_key`、`flower_id`、`name`、`en_name`、`stage`、`growth`、`stage_min`、`stage_max`、`stage_progress`、`mood_keys`、`last_watered`）与 `harvest_count`、`vase_count`；字段契约以后端 `admin/routers/garden.py` 实现为准。

客户端目前每 30 秒轮询一次，只读展示：

- 五个花槽。
- 当前阶段和阶段进度条。
- bloom 标签。
- `harvest_count` / `vase_count` 暂未在 UI 中展开为详情。

---

## HTTP：五类观测面板

成长、视觉、支出、群聊仲裁和记忆摘要已迁入 PresenceKit 管理面板的“观测”分类。桌面客户端不再代理
这些管理端 GET 请求，也不再在聊天 Ribbon 暴露运维入口。

---

## HTTP：加载日记列表

当前真实路径：

```text
Sidebar diary tab
  → SubDiary mount
  → loadDiaryList()
  → invoke("load_diary_list")
  → Rust reqwest GET http://127.0.0.1:8080/diary/list
```

后端要求 Bearer token。后端 endpoint 是客户端的数据来源 authority；日记的物理路径以 backend 的 data-taxonomy 与 DataPaths 为准，客户端不得依赖。

返回结构：

`entries[]`（`date`、`title`、`emotion`）与 `count`；字段契约以后端 `admin/routers/diary.py` 实现为准。

`emotion` 字段当前统一返回 `null`，客户端已预留 UI，等待后端扩展（见 `docs/known-issues.md`）。

---

## HTTP：加载单篇日记

当前真实路径：

```text
SubDiary 点击 entry
  → loadDiaryEntry(date)
  → invoke("load_diary_entry", { date })
  → Rust reqwest GET http://127.0.0.1:8080/diary/{date}
```

`date` 格式 `YYYY-MM-DD`；文件不存在返回 404；格式错误返回 422。

返回结构：

`date`、`title`、`emotion`、`body`；字段契约以后端 `admin/routers/diary.py` 实现为准。

`body` 是 strip 掉首行 `# ` heading 后的剩余正文，保留 `##` 子标题和段落结构，原样 markdown 文本。

后端文件：`PresenceKit` 仓库（通常与本仓库同级）的 `admin\routers\diary.py`

---

## HTTP：加载聊天日志日期列表

当前真实路径：

```text
ChatPanel mount
  → loadChatLogDates()
  → invoke("load_chat_log_dates")
  → Rust reqwest GET http://127.0.0.1:8080/chat-log/dates
  ← { dates: ["2026-05-16", "2026-05-15", ...], count: N }
```

后端要求 Bearer token。后端 endpoint 是客户端的数据来源 authority；聊天日志的物理路径、兼容读取和归档策略以 backend 的 data-taxonomy 与 DataPaths 为准，客户端不得依赖。接口路径不含 QQ 号；客户端不持有或推导该内部标识。

**重要**：接口路径不含 QQ 号。`owner_qq` 由后端从 `config.yaml` 的 `scheduler.owner_id` 字段读取，客户端零 QQ 知识。

返回结构：

`dates[]`（倒序日期字符串）与 `count`；字段契约以后端 `admin/routers/chat_log.py` 实现为准。

---

## HTTP：加载单日聊天日志

当前真实路径：

```text
ChatPanel 启动或滚顶触发
  → loadChatLogDay(date)
  → invoke("load_chat_log_day", { date })
  → Rust reqwest GET http://127.0.0.1:8080/chat-log/{date}
  ← { date, entries: [...], raw_fallback: bool }
```

`date` 格式 `YYYY-MM-DD`；文件不存在返回 404；格式错误返回 422；文件无法解析任何条目时 `raw_fallback: true`，entries 为空。

返回结构：

`date`、`entries[]`（每条含 `time`、`user`、`assistant`、`ts`、`turn_id`，及结构化 `reply_to` sidecar，见「HTTP：用户发送消息」节）、`raw_fallback`；字段契约以后端 `admin/routers/chat_log.py` 实现为准。

`ts` 是秒级 Unix 时间戳，`turn_id` 是该轮 canonical correlation ID。客户端用
`ts` 推进 `/desktop/wake` 的 `last_seen` 游标，并优先用 `turn_id` 对账历史回放和
WebSocket 消息；`time` 仅用于旧响应兼容和显示。assistant-only trigger turn 的
`user` 为空字符串，客户端仍渲染 assistant 消息。

后端文件：`PresenceKit` 仓库（通常与本仓库同级）的 `admin\routers\chat_log.py`

---

## HTTP：获取情绪状态

当前真实路径：

```text
loadMoodState()
  → invoke("load_mood_state")
  → Rust reqwest GET http://127.0.0.1:8080/mood/state
```

后端要求 Bearer token。数据源：`core/memory/mood_state.py load()`，返回持久化的情绪状态（两轮漂移才切换，非即时检测值）。

后端文件：`PresenceKit` 仓库（通常与本仓库同级）的 `admin\routers\mood.py`、`core\memory\mood_state.py`

返回结构：

`current`、`intensity`、`previous`、`updated_at`、`pending`；字段契约以后端实现为准。

前端映射：`src/shared/state/mood-mapping.ts` `backendMoodToFrontend(current)` 将后端 token 转成 7 个中文 Mood 之一。

---

## HTTP：获取活动状态

当前真实路径：

```text
loadActivityState()
  → invoke("load_activity_state")
  → Rust reqwest GET http://127.0.0.1:8080/activity/current
```

后端要求 Bearer token。调用 `core.activity_manager.get_current()`，必要时自动切换到新活动（15-45 分钟随机间隔）。

后端文件：`PresenceKit` 仓库（通常与本仓库同级）的 `admin\routers\activity.py`、`core\activity_manager.py`

返回结构：

`id`、`text`、`arc`、`started_at`、`next_switch_at`、`thinking_about_eligible`；字段契约以后端实现为准。

注：`id` 字段后端 state 文件中未存储，当前返回 `null`；`text` 是中文活动描述。

---

## HTTP：上传 sensor 实时快照

调用方:**本仓 内嵌 sensor 模块**(Tauri Rust 侧
`src-tauri/src/sensor/`,Phase 2f 实施)。

```text
本仓 (Tauri Rust sensor 模块)
  → POST http://127.0.0.1:8080/sensor/realtime
```

后端要求 Bearer token：

```http
Authorization: Bearer <admin_token>
```

请求体为嵌套 `input` / `focus` 结构（**不要展平**）：顶层含 `window_seconds`（int 1–300，客户端固定推 30）、`ts`（float，推送时 unix 秒）、`sensor_version`（str，本端取值 `emerald-client-rust-1.0`）；`input` 含 `keystrokes`、`mouse_clicks`、`mouse_distance_px`、`idle_seconds`（均 int ≥ 0）；`focus` 含 `app`（进程名，可空）、`title_hint`（已清洗窗口标题，可空，后端兜底截断 >80 字符）、`switch_count`（int ≥ 0）。响应为 `{ok, received_at}`。字段契约以后端 `admin/routers/sensor.py` 实现为准；本端清洗规则如下。

`title_hint` 清洗规则在 Tauri Rust sensor 模块的 `title_sanitizer` 内实现,后端信任客户端清洗结果。约定:

- 浏览器：只保留域名（`github.com`，不保留完整 URL）
- 编辑器：只保留文件名（`ChatPanel.tsx`，不保留完整路径）
- 聊天软件、Other、未知应用、Explorer / Office / PDF / 压缩工具：直接置空字符串
- 黑名单关键词（密码、银行、医疗等）整条置空

后端文件：`PresenceKit` 仓库（通常与本仓库同级）的 `admin\routers\sensor.py`、`core\memory\realtime_state.py`

---

## HTTP：读取 sensor 实时快照

调用方：**本仓 主进程**（SubStatus 轮询消费）。

```text
本仓 SubStatus
  → loadSensorRealtime()
  → Rust load_sensor_realtime
  → GET http://127.0.0.1:8080/sensor/realtime
```

后端要求 Bearer token。无快照时当前后端直接返回 `{ "_no_data": true }`。客户端 Rust command 使用 `reqwest.no_proxy()`；为兼容旧后端，404、JSON `null`、空对象 `{}`，以及 `input` / `focus` / `window_seconds` 缺失或为 `null` 的旧式响应也统一映射为 `{ "_no_data": true }`。TypeScript 消费侧仍会校验完整结构，校验不通过时静默降级为 mood 派生信号，不能让 HTTP 200 的残缺响应进入渲染。

无数据时(sensor 模块未启动或刚重启,例如 本仓 还在启动中)响应:

```json
{
  "_no_data": true
}
```

有数据时响应：

有数据时响应含 `ts`、`stale_seconds`、`presence`、`continuous_at_desk_seconds`、`sensor_version`、`window_seconds`、`input{}`、`focus{}`（结构同 POST 请求体），字段契约以后端实现为准；本端消费规则见下文 presence 派生与累积规则。

`presence` 派生规则：

| `idle_seconds` 区间 | `presence` |
|---|---|
| < 60 | `active` |
| 60 ≤ idle < 300 | `idle` |
| ≥ 300 | `away` |

无数据时不覆盖 StateEngine；其默认 `presence` 仍为 `active`。

`continuous_at_desk_seconds` 累积规则：

- 由后端 `realtime_state` 在每次 POST 接收时维护，重启清零
- 当 `idle_seconds < 300` 时累加本次 `window_seconds`
- 当 `idle_seconds ≥ 300` 时清零（视为用户离开）
- 当后端发现两次 POST 间隔 > 120s 时保守重置(视为 sensor 模块中断过,例如 本仓 被关闭)
- 本仓 重启或后端重启均清零,无持久化

`stale_seconds` 是后端算的"距上次 POST 多少秒",SubStatus 用这个判断 sensor 模块是否还在采集（>90 秒视为掉线，UI 静默降级）。

后端文件：`PresenceKit` 仓库（通常与本仓库同级）的 `admin\routers\sensor.py`、`core\memory\realtime_state.py`

> `sensor_aware` 触发器默认关闭，后端 `config.yaml` 设置
> `scheduler.sensor_aware.enabled: true` 才生效，重启服务后 scheduler 启动日志会打出 `ENABLED` 确认。

---

## HTTP：视觉观察生产者（Windows）

调用方：`src-tauri/src/sensor/visual.rs`。本地默认关闭；Chat 偏好「系统设置」的
`VisualPerceptionSettingsPage` 通过 Tauri command 保存本机开关与 1–60 分钟采样间隔。

```text
采样 tick
  → GET /perception/visual/config（Bearer desktop token + sensor.write）
  → 本地 opt-in 检查 → 锁屏/无桌面会话检查
  → 主屏截取（仅内存）→ dHash 比对
  → 仅显著变化：内存 JPEG（长边 <= 1280）
  → POST /perception/visual multipart { image, source=screen }
```

- 预检失败或 `enabled=false` 按关闭处理，**不截图**；服务端不会向客户端返回视觉模型地址或密钥。
- 截屏、缩放、哈希和 JPEG 编码都不落盘；稳定画面只被内存比对，不会周期性上传。
- 上传响应为 `{ accepted, processing }`；`processing=false`、锁屏跳过和失败均只更新本地设置页状态/计数，避免把图片或错误细节写入日志。
- 后端同一 `screen` source 有 5 分钟冷却，客户端不将此冷却当作上传定时器。

### 存储语义与 stale 阈值（GET /sensor/realtime）

POST /sensor/realtime 是**单字典内存覆盖**，无 source 分桶、最后写入者赢；重启后端清零，无持久化。快照可另含 `screen` 字段（手机端来源）。后端 `sensor_aware` 触发器（`core/scheduler/sensor_events.py`）硬编码 **90 秒** stale 阈值，超过则返回空事件列表；客户端 SubStatus 跟齐：`stale_seconds > 90` 时切回 mood 派生算法。PC 端 `sensor_version` 取值 `emerald-client-rust-1.0`，安卓端为 `android_accessibility_1.0`。

**meta 行格式**：`> emotion:xxx intensity:N turn_id:xxx [trigger:xxx]`（`>` 开头，parser 跳过整行）。`trigger:xxx` 字段仅在 scheduler 触发的回复中存在，语义为触发源名（如 `morning_greeting`、`diary_check`），客户端目前不消费该字段。

---

## WebSocket 与桌面协议

当前正式协议为 v0.1（legacy 冻结版）。WS 消息全集、连接语义、9 类 desktop action allowlist、HTTP `/desktop/chat` 与 WS 回复的对账契约，以及未排期的 v1 roadmap，统一以 [protocol-v0.md](protocol-v0.md) 为权威。

本文件只记录 HTTP/Tauri 接入细节，不再复制协议定义，避免双份文档漂移。ChatPanel 的回复去重、fallback、早到 segments 与 TTL 规则见 [chat-correlation.md](contracts/chat-correlation.md)。

---
  ## Diary presentation contract

  `/diary/list` and `/diary/{date}` are presentation-only views. The backend
  keeps the `## 今日事件` section for prompt and search consumers, but does
  not return it to the desktop client. `title`, `feeling`, and the legacy
  `body` compatibility field are derived from `## 今日感受`; unheaded legacy
  files are treated as one feeling block. Empty feelings are rendered through
  the localized `diary.noFeeling` empty state.

  ## Tauri IPC Commands

注册于 `src-tauri/src/lib.rs`，实现已按域拆分到 `src-tauri/src/commands/` 与各子系统模块（`sensor/`、`computer_use/`、`device_file_agent/` 等）。

| Command | 方向 | 说明 |
|---|---|---|
| `native_ws_connect()` | 前端 → Rust → 后端 | 使用本地 admin token 建立带 Bearer header 的原生 WebSocket |
| `native_ws_send(connection_id, message)` | 前端 → Rust → 后端 | 发送既有 legacy WS payload，不改变消息协议 |
| `native_ws_disconnect()` | 前端 → Rust → 后端 | 关闭当前原生 WebSocket |
| `send_chat(message, reply_to?)` | 前端 → Rust → 后端 | POST `/desktop/chat`；`reply_to` 可选，右键引用回复时携带 `{text, ts}`（cc-tasks/36） |
| `load_garden_state()` | 前端 → Rust → 后端 | GET `/garden/state`；Rust 侧读取 admin token |
| `load_diary_list()` | 前端 → Rust → 后端 | GET `/diary/list`；Rust 侧读取 admin token |
| `load_diary_entry(date)` | 前端 → Rust → 后端 | GET `/diary/{date}`；Rust 侧读取 admin token |
| `load_chat_log_dates()` | 前端 → Rust → 后端 | GET `/chat-log/dates`，路径不含 QQ；Rust 侧读取 admin token |
| `load_chat_log_day(date)` | 前端 → Rust → 后端 | GET `/chat-log/{date}`，路径不含 QQ；Rust 侧读取 admin token |
| `load_mood_state()` | 前端 → Rust → 后端 | GET `/mood/state`；Rust 侧读取 admin token |
| `load_activity_state()` | 前端 → Rust → 后端 | GET `/activity/current`；Rust 侧读取 admin token |
| `load_sensor_realtime()` | 前端 → Rust → 后端 | GET `/sensor/realtime`；Rust 侧读取 admin token，无数据统一返回 `_no_data` |
| `get_prompt_assets()` | 前端 → Rust → 后端 | GET `/settings/prompt-assets`；读取 Reality 角色卡、世界书、破限可用项和当前启用项 |
| `patch_prompt_assets(active_character, enabled_lorebooks, enabled_jailbreaks)` | 前端 → Rust → 后端 | PATCH `/settings/prompt-assets`；保存 Reality Prompt Assets 启用项并返回最新 `active` |
| `load_hidden_state_debug()` | 前端 → Rust → 后端 | GET `/debug/user-hidden-state`；只读返回 Phase 4.5 潜意识状态，并只读参考 `/dream/settings.display.physiological_arousal` 控制开发者字段显隐 |
| `action_minimize_window()` | 前端 → Rust | 执行 `minimize_window`，最小化当前 Tauri 窗口 |
| `action_open_url(url)` | 前端 → Rust | 执行 `open_url`，使用 `tauri-plugin-opener` 打开 URL |
| `action_show_notify(title, text)` | 前端 → Rust | 执行 `show_notify`，当前用 dialog fallback 展示 |
| `action_media_play_pause()` | 前端 → Rust | 执行 `media_play_pause`，Windows 发送媒体键，非 Windows stub log |
| `presence_nag(text, avatar)` | 前端 → Rust | 更新并显示单实例 `presence-nag` 置顶窗口；action type、`ws.ts` case 与 command 名保持一致 |
| `presence_nag_close_all()` | 前端 → Rust | 强制隐藏存在感弹窗；由 Esc、全部关闭入口和关闭设置调用 |
| `save_avatar(role, image_b64)` | 前端 → Rust | 保存 PNG 到 `app_data_dir()/avatars/`；头像和 Dream 日间 / 夜间背景共用 |
| `load_avatar(path)` | 前端 → Rust | 读取头像或 Dream 背景并返回 data URL |
| `read_avatars_json()` | 前端 → Rust | 读取头像和 Dream 日间 / 夜间背景配置；旧 `dream_background` 字段由前端兼容为夜间背景 |
| `write_avatars_json(json)` | 前端 → Rust | 写头像和 Dream 日间 / 夜间背景配置 |
| `list_dream_fonts()` | 前端 → Rust | packaged 优先扫描 `resource_dir/fonts`，debug/dev 回退源码 `public/fonts/`；目录不可用时报明确错误 |
| `list_themes()` | 前端 → Rust | debug / `npm run tauri dev` 只扫描 `public/themes/*/theme.json`；release / 安装包只扫描 `resource_dir/themes/*/theme.json`；原样返回 manifest，由前端校验 token 契约；缺失当前模式目录时报错，不跨模式 fallback |
| `read_theme_css(id, file)` | 前端 → Rust | 与 `list_themes()` 共用同一主题根；读取 `themes/<id>/<file>` 的磁盘 mod CSS；仅允许单级 id、同目录 `.css` 文件，并经 canonical 路径校验拒绝绝对路径、穿越和 symlink 逃逸；CSS 文本仍由前端 `inspectThemeCss()` 安检 |
| `list_layouts()` | 前端 → Rust | debug / `npm run tauri dev` 只扫描 `public/layouts/*/layout.json`；release / 安装包只扫描 `resource_dir/layouts/*/layout.json`；原样返回 manifest；缺失当前模式目录时报错，不跨模式 fallback |
| `read_layout_css(id, file)` | 前端 → Rust | 与 `list_layouts()` 共用同一布局根；读取 `layouts/<id>/<file>` 的磁盘 mod CSS；仅允许单级 id、同目录 `.css` 文件，并经 canonical 路径校验拒绝绝对路径、穿越和 symlink 逃逸；CSS 文本仍由前端 `inspectThemeCss()` 安检 |
| `list_design_mods()` | 前端 → Rust | debug 只扫描 `public/design-mods/*/mod.json`；release 只扫描 `resource_dir/design-mods/*/mod.json`；与文本和资源读取共用同一 design-mod 根，缺失当前模式目录时报错，不跨模式 fallback |
| `read_design_mod_file(id, file)` | 前端 → Rust | 读取当前 design-mod 包内的 UTF-8 manifest/entry/style/theme/layout 文本；只允许安全相对路径，canonical 校验拒绝绝对路径、穿越和 symlink 逃逸，单文件上限 10MB |
| `read_design_mod_asset(id, file)` | 前端 → Rust | 读取当前 design-mod `assets/` 下的图片、字体、纹理、shader 或二进制资源，返回 MIME + base64 供前端生成 Blob URL；与 `read_design_mod_file()` 共用根和路径校验，单文件上限 10MB |
| `ensure_design_satellites(mod_id, generation, surface_specs)` | 主 WebView → Rust | 异步 command；按 v2 manifest 校验并幂等创建当前 Mod 的透明 Halo/紧凑 Island，避免 Windows WebView2 在同步 command 中创建 WebView 的 deadlock；窗口 URL 固定为 `window=design-satellite`，使用主窗口 owner，物理屏幕 px 布局，不访问后端 |
| `update_design_satellite_bounds(generation, bounds)` | 主 WebView → Rust | 更新已注册 surface 的物理屏幕 bounds；旧 generation 或未注册 id 拒绝，主窗口 move/resize/scale 事件仍由 Rust 重新计算为权威布局 |
| `set_design_satellites_visible(generation, visible)` | 主 WebView → Rust | 按 generation 成组 show/hide；主窗口隐藏、覆盖、最小化、Mod 切换和退出时不留下任务栏残留 |
| `destroy_design_satellites(generation)` | 主 WebView → Rust | 幂等销毁当前 generation 的全部 surface；旧 generation 请求不影响新 Mod |
| `design_satellite_ready(generation, surface_id, label)` | satellite WebView → Rust → 主 WebView | 校验安全 label 与当前注册表后通知主窗口回放最新 snapshot |
| `design_satellite_command(generation, surface_id, command, params, correlation_id, label)` | satellite WebView → Rust → 主 WebView | 只转发已注册 surface 的白名单桥接消息；主窗口 dispatch 后以 correlation ack 回传，surface 不直接触达业务 API |
| `get_design_satellite_capabilities()` | 前端 → Rust | 返回当前平台的 native satellite 能力集合与 `supported` / `experimental` / `unavailable` 状态；选择器和宿主 diagnostics 共用，不触达后端 |
| `dream_get_settings()` | 前端 → Rust → 后端 | GET `/dream/settings`；读取 Dream 上下文、`display.physiological_arousal` 与后端管理的 Scenario injection mode |
| `dream_update_settings(..., jailbreak_preset, display)` | 前端 → Rust → 后端 | PATCH `/dream/settings`；桌面命令透传现有 Dream 字段；`scenario_injection_mode` 由后端管理面保存，当前不在客户端设置命令中暴露 |
| `dream_group_enter/chat/exit(group_id, ...)` | 前端 → Rust → 后端 | POST `/group/{id}/dream/enter|send|exit`；群梦 send 返回 `{round_id,status}`，角色回复走 WS |
| `dream_group_get_state/get_settings(group_id)` | 前端 → Rust → 后端 | GET `/group/{id}/dream/state|settings`；state 含 roster、逐角色 char_tension、blocks_chat，以及用于 WS 漏帧/重连恢复的 `round_status`（`idle|running|failed|timed_out`）和 `last_round_error` |
| `dream_group_update_settings(group_id, ...)` | 前端 → Rust → 后端 | PATCH `/group/{id}/dream/settings`；透传世界、世界书、边界、群默认与 per-char 破限 |
| `dream_list_worlds/presets()` | 前端 → Rust → 后端 | GET `/dream/worlds|presets`；为单/群 Dream 设置提供可选项，不暴露文件路径 |
| `dream_cast_world(body?)` / `dream_enter(..., cast)` | 前端 → Rust → 后端 | 单人沙盒封面按世界版本与角色保存选角，只发送开场和特质引用及可选出演方式。旧后端沿用原选角。见后端 `docs/contracts/three-repo/world-casting.md` |
| `dream_list_scenarios()` | 前端 → Rust → 后端 | GET `/dream/scenarios`；剧本模式用返回的标题、ID 和 user/legacy 来源渲染下拉框，不再手填文件名 |
| `get_chat_settings()` | 前端 → Rust → 后端 | 顺序 GET `/chat-mode` + `/chat-style` + `/chat-multi-message`，合并为 `{ mode, style, multi_message }` 返回 |
| `set_chat_mode(mode)` | 前端 → Rust → 后端 | PUT `/chat-mode`，`mode` 取值 `"chat"` \| `"roleplay"` |
| `set_chat_style(style)` | 前端 → Rust → 后端 | PUT `/chat-style`，`style` 取值 `"chat"` \| `"roleplay"` |
| `set_chat_multi_message(enabled)` | 前端 → Rust → 后端 | PUT `/chat-multi-message`，`enabled` 布尔 |
| `load_ui_prefs()` | 前端 → Rust | 读 `app_config_dir()/ui-preferences.json` 全文，不存在返回 `"{}"`；无后端参与，纯本地文件 |
| `save_ui_prefs(contents)` | 前端 → Rust | 原子写（临时文件 + rename）`app_config_dir()/ui-preferences.json`；`contents` 是前端整份 uiPreferences Map 的 JSON 序列化 |
| `greet(name)` | 前端 → Rust | Tauri 模板遗留，当前未使用 |

HTTP command 必须使用：

```rust
reqwest::Client::builder()
    .no_proxy()
```

### 经期日期

桌面端通过 Tauri command `load_period_date`、`set_period_date(lastPeriodDate)`、`clear_period_date`
调用后端 `GET`、`PUT`、`DELETE /period`。接口不接收 uid；后端从可信 scheduler owner 配置解析。

普通 HTTP client 设置 15 秒超时；chat / wake / Dream 等 LLM 请求使用 120 秒超时。

当前 `send_chat`、`load_garden_state`、`load_diary_list`、`load_diary_entry`、`load_chat_log_dates`、`load_chat_log_day`、`get_prompt_assets`、`patch_prompt_assets` 和 `load_hidden_state_debug` 已符合这条规则。

Client Auth Sync（R9 / SEC-AUTH-1）已同步的受保护调用点：

- `POST /desktop/wake`、启动时 `POST /desktop/activate`
- `POST /upload/ingest`
- `POST /dream/enter`、`POST /dream/chat`、`POST /dream/exit`
- `GET /dream/state`、`GET /dream/settings`、`PATCH /dream/settings`
- `POST /group/{id}/dream/enter|send|exit`、`GET /group/{id}/dream/state|settings`、`PATCH /group/{id}/dream/settings`、`GET /dream/worlds|presets`

当前未发现客户端调用点：`POST /desktop/deactivate`、`POST /agent/think`。未为它们新增业务调用。

已实施:`load_sensor_realtime`,SubStatus 通过 Tauri command 消费 GET `/sensor/realtime`,Rust 侧 reqwest client 使用 `.no_proxy()`。即使 sensor 采集(POST)与消费(GET)同在 Tauri Rust 进程内,数据仍绕后端,保持后端作为 single source of truth。

---

## Tauri 权限

文件：`src-tauri/capabilities/default.json`

当前允许：

```json
[
  {"url": "http://127.0.0.1:8080/*"},
  {"url": "ws://127.0.0.1:8080/*"}
]
```

虽然 HTTP 实际走 Rust reqwest，不走 plugin-http fetch，但权限文件仍保留了本机后端范围。

---

## 后端 fallback

WS 不可用时，后端可能启用自己的兼容投递 fallback；客户端不读取后端内部队列或落盘文件。
客户端只依赖已记录的 HTTP/WS endpoint、correlation 字段、错误码和降级语义。fallback 的物理实现
以 backend channels 实现、data-taxonomy 与 DataPaths 为准，客户端不得依赖。

---

## 接口变更时要同步

修改以下内容时必须同步本文档：

- `src/shared/api/types.ts`
- `src/shared/api/ws.ts`
- `src/shared/api/backend.ts`
- `src-tauri/src/lib.rs`
- `PresenceKit/channels/desktop_ws.py`
- `PresenceKit/admin/routers/chat.py`
- `PresenceKit/admin/routers/memory.py`
- `PresenceKit/admin/routers/garden.py`
- `PresenceKit/admin/routers/diary.py`
- `PresenceKit/admin/routers/chat_log.py`
- `PresenceKit/admin/routers/sensor.py`
- `PresenceKit/core/memory/realtime_state.py`

---

## HTTP：读取 Dream 模式状态

当前真实路径：

```text
DreamWindow
  → useDreamState()
  → dreamGetState()
  → Tauri invoke("dream_get_state")
  → Rust reqwest GET http://127.0.0.1:8080/dream/state
```

Scenario / Mirror 状态 UI 只消费 `/dream/state`，显示位置是 Dream 偏好窗口的“世界”页。
它不新增后端接口、WebSocket 或 progress 写回。Scenario 前端优先读取 `state.scenario`，
并兼容同名平铺字段；Mirror 前端优先读取 `state.mirror_core`，并兼容 `state.mirror`。
单人 Scenario state 还可返回冻结的 `scenario_injection_mode` 和正文无关的
`projection` budget/status metadata；客户端不得把 projection 内容或 authored 剧本文件
当作 Reality prompt 或本地运行时真值。设置变更在 active Dream 中不切换当前模式。

世界页的“入梦模式”复用现有 `POST /dream/enter`：

```json
{
  "dream_mode": "scenario",
  "script_id": "prison_demo"
}
```

Mirror 入梦只提交模式，不提交 `script_id`：

```json
{
  "dream_mode": "mirror"
}
```

客户端提供 `sandbox` / `scenario` / `mirror` 三个同级按钮。选择值保存在本地 UI 偏好中，
并由 `DreamWindow.handleEnter()` 在下一次入梦时提交；梦境进行中不可切换。

- 只有 `state.dream_mode ?? state.mode` 为 `scenario` 时显示 Scenario dev 信息。
- 只有 `state.dream_mode ?? state.mode` 为 `mirror` 时显示 Mirror dev 信息。
- 缺失字段显示 `—`。
- `ending_state === "completed"` 只显示完成状态，不自动关闭 Dream。
- `last_progress_signal`、`satisfied_streak`、`last_matched_exit_signs` 和
  `last_blocked_events` 仅用于只读 dev/debug 展示；stage transition 由后端负责。
- Mirror dev 信息可显示 `version`、`source`、`snapshot_buckets` 和 `symbolic_hints`；客户端
  不读取 hidden_state、不计算 bucket、不写回 Mirror 状态。

### Dream exit handoff（Brief 170）

`DreamWindow` records an observed single-user `dream_id` while the backend is
`DREAM_ACTIVE` or `DREAM_EXIT_REQUESTED`. It closes the window only when that
same observed Dream reaches `DREAM_CLOSING`, `REALITY_AFTERGLOW`, or
`REALITY_CHAT`; opening the window while the backend is already in Reality
therefore remains an entry/replay surface. The HTTP `exit_accepted` callback
and the state poll share a one-shot close guard, and `useDreamChat()` installs
the final canonical reply before invoking it.

Reality WS messages received while Dream is open remain parked in `ChatPanel`.
The existing transition effect flushes them once when `dreamActive` becomes
false; this handoff does not synthesize `desktop_wake` or another proactive
reply. Backend `/dream/exit` and duplicate `/dream/wake` responses expose
`already_closed` and preserve the first close metadata.

### HTTP：只读 Dream archive 回放

DreamSceneCard 通过 dream_scene_action 发送选项，场景卡允许时可手动保存。回放页按服务端给出的自动或手动存档另开分支，只读档显示原因。字段及失效语义见 PresenceKit 的 docs/contracts/three-repo/world-casting.md。

DreamCasting 与 CastMenu 经 dream_cast_world 提交已选纯文本和读取可用世界。dream_enter 可携带本场选角。详见 PresenceKit 的 docs/contracts/three-repo/world-casting.md。

DreamReplaySidebar 选中单场后，DreamRecallAccess 通过 dream_recall_access 单独预览、确认或撤销旧梦回忆。权限与降级见 PresenceKit 的 docs/contracts/three-repo/dream-recall-access.md。

DreamWindow 的 Dream Sidebar 回放 tab 使用以下只读链路：

```text
DreamReplaySidebar / DreamWindow
  → dreamListArchive() / dreamGetArchive()
  → Tauri invoke("dream_list_archive" / "dream_get_archive")
  → Rust reqwest Client.no_proxy() + Bearer desktop token
  → GET /dream/archive[/{dream_id}]
```

列表请求带有受限的 `offset`、`limit` 和可选 `char_id`；详情的 `dream_id`、`char_id` 在 Rust 侧先做 ASCII allowlist 校验，避免用户输入成为路径片段。客户端只读取后端已经过滤好的 archive 元数据和 `role/content/ts`；assistant 详情额外带有后端由 canonical narrative parser 派生的 `segments`、`segmented_content`，解析失败时使用原文和固定 fallback 标记。客户端不读取本机 Dream 文件，也不把回放消息写入当前聊天、StateEngine、WS 去重或 TTS。选中详情后由 DreamWindow 将主 Dream transcript 切换为只读视图；详情请求的旧响应会被客户端请求序号丢弃。

`src/shared/api/dream-replay.ts` 对旧字段、空列表、部分损坏响应做 fail-closed 归一化；详情只保留 `user` / `assistant`，过滤 tool 和空内容，并严格校验 segment type/text，非法 projection 回落原文。`src/windows/dream/dreamMessage.ts` 是 live final、group canonical envelope 与 replay 共用的纯映射 helper；回放只把已完成 segments 交给现有 `DreamChatPanel`，不触发增量解析、动画、WS、TTS 或发送。此 UI 属于用户回放，不是 Dream debug/运维面；后者继续由 Presence 后端管理面提供。

### `flow_entries` / `char_tension`（backend Brief 25 §2、§3 P2）

`GET /dream/state` 现在额外返回：

`flow_entries: [{ts, kind, summary}]`（上限 10 条）与 `char_tension`、`yexuan_tension`（废弃别名）；字段契约以后端实现为准。

- `flow_entries`：后端规则驱动生成（零额外 LLM 调用），FIFO 上限 10 条，`/dream/enter` 时清空。
  `DreamSidebar.tsx` 的 `getBackendFlowEntries()` 直接消费，展示最近 5 条、最新在上，带相对时间；
  为空（旧后端 / 梦刚开始）时回退到本地派生的 3 条固定文案。
- `char_tension` 是新名字；`yexuan_tension` 是迁移期双发的废弃别名，会在过渡窗口结束后从响应里
  移除。客户端一律读 `char_tension ?? yexuan_tension`（`DreamSidebar.tsx`、`DreamControlBar.tsx`），
  过渡期结束、后端确认停止双发后再删掉 `?? yexuan_tension` 分支和 `dream-types.ts` 里的
  `yexuan_tension` 字段。

### 五子棋/象棋对手枚举更名（backend Brief 25 §3 P2）

`yexuan_ai` → `character_ai`（`GomokuOpponent`/`ChessOpponent`，`shared/api/activity-api.ts`）。
后端在读路径做旧值归一化（旧存档 `yexuan_ai` 就地改写），响应始终返回新值——客户端因此完全不需要
识别旧字符串，只需统一用 `AI_OPPONENT = 'character_ai'` 常量发送/比较（`GomokuPage.tsx`、
`ChessPage.tsx`）。

### Activity 长请求与 Reading UID 归属（Activity P0 hardening）

Activity 的普通 state/page/turn-page/move/legal-moves 和书库请求继续使用默认 HTTP
超时。可能同步触发后端 LLM 或摘要 reflow 的 Reading/Gomoku/Chess `chat`、`comment`
和 `close` 则通过 Rust 的独立长请求 helper（120 秒）发送，并保留相同 Bearer 鉴权、
HTTP 错误处理与 JSON 返回形状。

Reading 的 `page`、`turnPage`、`close` 和 `chat` 参数支持可选 `uid`。未传时后端仍按
默认 owner 处理，现有页面无需增加 UID 控件；传入时该值会随 Tauri 请求转发，使后端按
`uid + char_id + session_id` 精确加载，不跨用户目录扫描。

### Dream Seed 活动

活动空间的“梦境预构”页通过 `shared/api/activity-api.ts::dreamSeedApi` 调用四个 Tauri
command，Rust 侧统一携带 desktop token 转发到后端：

| 前端调用 | Tauri command | 后端接口 |
|---|---|---|
| `start()` | `activity_dream_seed_start` | `POST /activity/dream_seed/start` |
| `state()` | `activity_dream_seed_state` | `GET /activity/dream_seed/state` |
| `chat({session_id,message})` | `activity_dream_seed_chat` | `POST /activity/dream_seed/chat` |
| `close(session_id)` | `activity_dream_seed_close` | `POST /activity/dream_seed/close` |

`state()` 用于进入页面时恢复未关闭会话，并只返回 seed 的短预览，不返回活动 transcript。
`close()` 可能同步执行 LLM 提炼，因此 Rust 使用 120 秒长请求 client。`success=false` 表示
当前对话不足以提炼，客户端保留 session 并允许继续商量；成功时 `seed_text` 会在下一次
Dream entry 被后端一次性消费。

### 角色名去硬编码（backend Brief 25 §1/§3 P0，client cc-tasks/15 §G）

客户端不再有任何硬编码的「叶瑄」字面量（`npm run check:naming` 守门）。展示名统一走
`shared/activeCharacter.ts` 的 `getActiveCharacterName()`，数据源是 `GET /get_prompt_assets`
（Tauri IPC `get_prompt_assets` → 后端 prompt-assets）里 `characters[].label` 按
`active.active_character` 查到的角色标签，详见 `docs/frontend-structure.md` 的
「activeCharacter」小节。


## P0–P2 设置接口（2026-07-13）

常规设置可切换全局模型路由，保存后回读，重新聚焦或手动刷新可同步手机端的选择。角色卡单独绑定优先。

新增 persona 接口：GET/PUT /settings/model-routing、GET/POST /settings/tts-desktop、POST /tts/synthesize；均经 Tauri command 调用。管理端另有 /model-presets/bootstrap 和 /settings/feature-flags。完整权限与降级边界以后端 feature-control 文档为准（见上文 Brief 242 节链接）；原 settings-control-audit.md 已随 2026-12-02 删除审计移出当前树。
## 本地文件 Agent IPC（device_file_agent）

设置页「本地文件 Agent」的 Tauri command 面：`device_file_status`、
`device_file_mode`、`device_file_pick`、`device_file_grant`（逐 grant 写开关 /
撤销）、`device_file_unrestricted`、`device_file_default_write`（全局默认写
开关，落盘于本地 grants.json 的 settings，默认开）、`device_file_grant_note`
（编辑 grant 备注）、`device_file_undo_local`、`device_file_undo_task`、
`device_file_clear`。grant 备注（`note`，最长 200 字）随 poll 载荷的
`grants[]` 上报后端，角色侧授权列表据此知道每个地址对应什么；旧版
grants.json 无此字段时按空备注加载。授权按当前连接 binding 过滤，连接
变更时启动与轮询会把既有 grant 的 binding 迁移到当前连接，授权不会因
换后端 / 换 token 丢失。

## Runtime diagnostics and window ownership (Brief 60)

No backend endpoint, queue or Presence setting is added. Local diagnostics are
disabled by default and retain frame/long-task, Tauri command timing, heap and
satellite sample/send/drop/payload counters only in the desktop process.
Pausing a surface changes transport cadence only and preserves WS/HTTP message
semantics, acknowledgements, TTLs and StateEngine ownership.

## Client-visible regression closure (Brief 61)

No backend contract is changed. `getPetWindowState` reads the existing native
window label and `setPetWindowVisible` continues to use the existing
ensure/show/destroy commands through the coordinator. Token onboarding adds no
IPC command; its timeout and cancellation boundary is local to the React
gate.

## 管理面板入口边界

桌面不再提供打开后端管理面板的入口或本地转发服务。原 open_admin_panel、
admin_bridge_status、stop_admin_bridge IPC 及原生 listener 已移除；连接配置保存不再操作 bridge。
后端管理服务、认证和手机行为不变。聊天附件统一从一个文件选择器选取，仍使用既有
图片/文档分类、大小限制及上传/发送接口，未合并后端协议。

## Design satellite teardown (Brief 62)

`destroy_current_design_satellites()` is a main-WebView-to-Rust command. It
atomically clears the registered Design Mod owner and closes every current
satellite before acknowledging the previous generation and close count. The
desktop host awaits that acknowledgement before restoring the configured
theme/layout and removing React portals. It does not call backend HTTP, WS, or
change a backend/mobile settings contract.

## Design satellite content rect (Brief 64)

Native surface layout is desktop-local Rust geometry. The calculation first
establishes the unexpanded content bounds, expands only the physical `bounds`
with `visualBleed` (or legacy `margin` for compatibility), then applies
`contentInset` inward to produce `content_rect`. Satellite snapshots therefore
expose an outer window rectangle and a content rectangle that never includes
visual bleed. No HTTP, WebSocket, queue, or mobile contract is added.
## RPG Dream 客户端接口

桌面端通过 Tauri bridge 调用 `/dream/capabilities`、`/dream/rpg/state`、`/dream/rpg/transcript`、`/dream/rpg/turn` 与 `/dream/rpg/corrections`。RPG 回合请求携带新的 `request_id`、`lane` 和 `expected_scene_revision`；客户端不会回退到普通 `/dream/chat`。transcript 的 `items/next_before` 与兼容字段会在 `rpg-normalization.ts` 归一化后用于恢复只读分栏，`partial_read` 会保留并展示恢复提示。
## Agent Runtime 浏览器任务退役（Brief 72）

后端总账将旧 `/agent-runtime-browser/*` 和 observability 路由列为 OpenAPI-deprecated
compatibility：它们只在已发布客户端仍有调用时保留。Brief 72 的桌面客户端已删除 Browser
Runtime shared API、Tauri command、`bot_user_id` 配置和所有任务写入/观测入口；不会直接请求
这些路径。后端 `/settings/agent-runtime-browser*` 是当前唯一的 admin policy、worker、
allowlist、提交和 receipt 面；后端仓应在确认已发布客户端完成迁移后自行移除 compatibility
routes。本仓不会由角色切换、刷新或重启后的旧内存恢复、确认或执行浏览器任务，也不会泄露
凭据、cookie、profile、文件路径、完整 URL/query、页面正文或原始参数。Brief 71 的真实
Tauri/Chromium 生命周期验收仍为历史 `partial/open` 记录，不能作为恢复客户端桥接的理由。

## Mobile typography alignment (2026-09-09)

Backend mobile HTTP/poll add optional display_text for hl/big/sm, referencing this client's inlineStyle.tsx behavior. Existing desktop channel_message/message_segments and UI rendering are unchanged. Mobile canonical reply/content remains plain for old clients, notifications, TTS and dedup. The backend catalog records real-device visual verification and plain-history style loss as observe/roadmap respectively.


## 桌面聊天交互修复（2026-09-10，partial）

实现与跨仓边界原见 `docs/chat-usability-2026-09-10.md`（已随 2026-12-02 删除审计移出当前树，git 历史可查）。聊天/上传使用 600 秒总等待与 15 秒连接预算；桌宠创建/销毁采用 async command；子页面懒加载独立 Suspense。
界面新增不透明度、情绪色条/标签开关；附件先暂存后发送，用户与角色均可引用。真实窗口/慢请求验收及历史引用恢复仍 open；跨仓总账同步待后端仓处理。

### 附件草稿 IPC（2026-09-10）

- upload_document 保持 filePath/message 旧参数兼容；新增可选 attachments 数组，每项为 filePath 或 dataB64（二选一）与 filename。不包含本地预览数据。
- preview_chat_attachment(filePath) 仅本地读取图片，返回 data URL；不联网、不落盘。图片 10MB，文档 5MB，类型白名单在 Rust 校验。
- upload_document 一次组装 multipart files/message/channel=desktop，调用现有 POST /upload/ingest，Bearer/chat scope 和 HTTP/WS msg_id 去重保持原样。剪贴板图片仅点击发送后离开客户端。
- 后端当前不接受文档与图片混合、多个文档；桌面草稿提前拦截。最多 10 张图为本地批次限制。
- 上传引用为 message 中的明确附言；文本引用仍使用原 reply_to。历史 API 没有引用字段，历史恢复 open。（此条已被 2026-12-03 引用回复彻底解法第一步取代：上传引用改走结构化 reply_to 表单字段，历史 entry 新增 reply_to sidecar 并已恢复渲染，见上文「HTTP：用户发送消息」节。）
## 2026-09-11：角色头像设置入口恢复

偏好「角色与对话」的 `CurrentCharacterAvatar` 复用 `get_character_avatar` /
`upload_character_avatar`，裁剪后上传 256 × 256 PNG；HTTP 路径、persona scope 和 Rust
no_proxy 桥接不变。成功后失效 prompt-assets 缓存并发送 activeCharacter avatar revision，
驱动 Chat/Dream 既有头像刷新。角色切换取消未提交裁剪；已经发出的上传始终写入原目标
charId。界面页 HER/YOU 后备头像仍使用本地 avatarStore，不混用后端角色头像。
浏览器以 IPC mock 验证，真实后端与手机设备同步为 open（原记录见 git 历史中的 `ui-polish-2026-09-11.md`）。


## Proactive history and inline display (2026-09-11)

current: talk_owner stamps the trigger write envelope; autonomy is conversational. The existing capture/slow pipeline records assistant-only history and trigger-aware memory with existing provenance. No candidate signal is represented as a user message. New trigger event-log blocks have timestamps and the reader handles assistant-only entries and canonical turn_id. The canonical ledger keeps inline display markup separately from sanitized memory text. /chat-log/{date} adds optional assistant_display_text by scope and turn ID; desktop replays it through the existing inline renderer with plain-text fallback. No new store, scope, notification or ack policy.

Validation: 48 related regressions plus 3 focused persistence/reload tests passed; desktop TypeScript and production build passed. observe: native desktop restart/phone rendering has not been tested; mobile optional styled history consumption remains roadmap. Historical stripped styles and previously unrecorded proactive messages cannot be reconstructed.


## Character thinking voice (2026-09-11)

The backend adds character_voice and voice_preview to /settings/thinking (persona), managed in the admin panel. Existing /chat/turns/{turn_id}/reasoning, parts and canonical ID semantics are unchanged. Desktop still renders original provider-returned reasoning; no post-processing narration or new IPC/WS payload. The prompt requests first-person character voice with stable mood variants; provider compliance is observe. See backend `docs/modules/companion/thinking-voice.md`.
# 单聊订阅隔离（2026-09-11）

普通聊天与视频通话在消费 WS 前过滤 round_id、非 reality source/domain、非当前 char_id。
stream_start 保留后端既有 source；后续 delta/end 按已接受 msg_id 更新。
未标元数据的 legacy 单聊仍兼容，群聊订阅与原有 ack 不变。验收边界见
原 `docs/client-fixes-2026-09-11.md`（已随 2026-12-02 删除审计移出当前树，git 历史可查）。

## 工具链与动作旁白（2026-09-12，partial）

桌面工具时间线消费既有 `tool_activity.status` 与可选 `summary`，折叠时仍保留汇总状态。历史中的旧 `entry_kind=narration` 工具回声由 `historyToolActivity.ts` 投影为名称与未知结果，不渲染截断参数/结果；相同 event_id 的结构化记录优先。后端 `core/tool_activity.py` → `action_trace.finalize_display` → `conversation_control.tool_display` → `/chat-log/{date}` 已保存并回读成败状态；本次不新增 REST/WS/IPC 字段，无跨端影响。
新增 tool_activity WS 展示事件；字段为 event_id、chain_id、char_id、source=reality、
origin=chat|autonomy、tool_name、status、ts。status 为 running/success/error/unknown/pending_confirmation。
无 ack、不进发言/TTS、不携带参数结果；ChatPanel 按角色过滤、按调用去重、同链连接。
历史 /chat-log 增加可选 entry_kind=narration 和 tool_activity；近期工具回执复用既有 30 条 action_trace，
与同 event_id 旧旁白对账。设置 chat.toolActivityVisible 仅控制本地展示，默认 true。
实现、验证及原生/手机 open 边界原见 docs/tool-activity-2026-09-12.md（已随 2026-12-02 删除审计移出当前树，git 历史可查）。


## 按需截图三端接入（2026-09-12，partial）

原详见仓库 `docs/screen-observation-2026-09-12.md`（已随 2026-12-02 删除审计移出当前树，git 历史可查）。后端 `observe_user_screen` 通过独立 HTTP poll/result 请求活跃电脑或手机的新截图，UUID/凭据绑定、20 秒 TTL、30 秒设备新鲜度和本地授权均参与门控；图像只在内存中处理。

管理面提供全局开关、effective state 与 `/perception/screen/status` 无正文观测；电脑视觉观察页、手机系统配置页各有独立本地授权，默认关闭。全局开启时自主工具继承启用，显式工具禁用优先；角色消息继续走原通知/免打扰链路。桌面 IPC 新增可选 onDemandEnabled；手机使用专用 screen_observation 通道与无障碍 worker，不改 mobile poll/ack/relay。

实现及构建/定向测试通过，真实双设备、锁屏、OEM 后台及 VLM/消息联合验收保持 open。管理面既有国际化测试 3 项失败保持 open，详见施工记录，不能将静态检查作为真实设备验收。

## Life records additive contract (2026-09-12)

Backend /life-records/capabilities and /settings/life-records expose recognition_routes by category. Record recognition_description/recognition_format/recognition_route are server-owned optional JSON fields; owner/scope/revision/operation_id and existing channels are unchanged. Desktop edits connections and switches through admin; native records UI remains roadmap. Mobile consumes descriptions separately from user notes. See backend `docs/modules/companion/life-records.md` for precedence and incomplete device/OCR verification.


## Chat tool category discovery (2026-09-13)

The shared backend Path C now starts with authorized nonempty category gateways.
Selecting a category loads its concrete schemas for the next model request;
discovery never executes business actions or emits tool activity/confirmation.
Existing backend tool permissions, character overrides, model tool presets, MCP
authorization and confirmation gates remain authoritative. No native setting,
permission, REST/WS/IPC field, poll/ack/TTL, notification or relay change is needed.
Tool Loop configuration stays in the admin panel. Its max_steps budget receives
at most nine additional category-discovery rounds under the same total_timeout_s.
The existing state.read /observability/runtime-signals endpoint exposes aggregate
tool_loop_discovery counters and schema counts. No new persistent state.
Native devices and real model gateway verification remain observe; backend
mocked regressions do not claim device acceptance. Design and validation:
backend `docs/modules/tools/tool-discovery.md` and `docs/contracts/three-repo/`.

## 9.17 本仓 HTTP 关联修正

send_chat、upload_document 与 desktop_wake 返回的显式 turn_id 统一挂接到回复；传输 msg_id
只用于对账。HTTP/WS/IPC 契约、scope、ack、TTL 与后端生成保持原值，未修改其他仓库。
固定本机会话角色仍需后端显式作用域（原交接单已随删除审计移出当前树，git 历史可查）。

## 本机 Room 模型资源

`list_room_assets` 扫描角色与场景 GLB；`room_assets_location` 返回用户可放置模型的
本机 room 目录；`read_room_asset` 仅接受 `character|scene` 与单个 `.glb` 文件名，
按开发期 `public/room/` 或发行版 `app_local_data_dir/room/` 优先、打包资源兜底读取。
Room 与 Pet 舞台通过相同命令加载，文件内容不经后端 HTTP。设置页定时重扫；
选择只保存文件名，场景×角色的机位站位仍由本机 `RoomSettings.perPlacement` 管理。

## Opt-in Room screen playback (2026-10-10)

New local IPC `read_room_screen_config(fileName)` and `read_room_screen_map(fileName,mapName)` read from the selected GLB origin, enforce canonical containment and size/PNG limits. No REST/WS or backend authorization changes. Screen resources are data, only PNG files beside GLB. Absent/invalid binding retains original material. Runtime acceptance pending.

## Room sentence/audio ownership (2026-10-10)

Room uses isolated callDirectiveLayers; legacy Pet directive storage is unchanged. Baseline and sentence expiration are independent. CallSpeechPlan merges canonical msg_id with segments, waits at most 150ms for metadata and preserves turn order; metadata alone never creates speech. Audio start/end owns TTS performance; text mode owns VN performance. Late cues only attach to unique exact normalized text; unavailable metadata falls back to whole-message speech. Queues and metadata are bounded. Character change/unmount cancels old generation. Live2D receives a caller-injected directive getter; its default remains legacy behavior. No new backend WS fields, persisted mood or mobile actions. Actual Tauri/audio acceptance remains pending.
### 桌面内部 character://behavior

新增 Tauri 跨窗口呈现通知，不改变服务器 REST/WS 或 send_chat 参数。所有通知含 kind、独立 id、捕获的 charId、epoch 毫秒 at。request-start/end 来自 sendChat；end 可含 msgId/text/emotion，失败 end 仅释放请求。audio-start/end 来自 VoiceMessageBar 实际 HTMLAudioElement 播放成功及 pause/ended/error/卸载，另含 scene、可选 msgId。每次重播有新 id；结束只释放自身，角色切换清理。

优先级：有效音频/文本 speaking > 请求或空流 thinking > 有效情绪/normal。等待与丢失结束有 TTL，表最多 128 项；时间参数集中在 behaviorParameters.ts。音频关联回复结束后不重启该回复的文本计时。仅 StateEngine mood、HTTP emotion、有效 perform.expression 提供情绪，不推测文本关键词。stream start 严格核对单角色 reality 范围，delta/end 必须已注册；Pet 转发保留 scope/关联字段，Dream/群聊不驱动该层。


## 工单284当前合同

Reality 活动对话由同一 owner/char 的 canonical turn sink 落盘，使用原有脱敏、来源与回合去重。阅读、棋局和 Minecraft 保留独立交互界面；回复只由调用窗口消费，不进行全局主聊天伪流转播。结构化棋步、页面正文、文件和工具回执不批量转换成聊天消息。Dream 隔离不变。

活动请求可携带 request_id，重试须复用同一值；返回 turn_id、msg_id、request_id、source_ref。配置 owner 是服务端身份，客户端不能用 uid 切换用户。新状态使用 revision 比较写入，旧快照拒绝覆盖；state_events 保留实际状态变化。活动对话的 canonical event 携带 activity_record 引用，派生记忆可通过源 event 回到完整分页记录。旧局部 transcript 可原地查询，不自动导入历史或增加指标。

GET /activity/records（state.read）默认仅列来源元数据；指定 source_ref 才读取原文。query_activity_records 使用 dispatcher 身份；未指定引用时关键词/时间查询跨当前身份的活动原文。概要是 revision 绑定的分段摘录，标注 coverage/pending，回复发送后构建；失败保留原文，后续对话或关闭重试。canonical 撤回也遮蔽已关联的局部召回，并使旧概要失效。

表达状态 has_signal=false 表示无短时信号，区别于明确 neutral。来源 turn/source_at/version/expires_at 可观测，最多30分钟且只读不续期；旧固定 mood 不转成新余韵。prompt 的 expression_afterglow 是可裁剪层，prompt_eligible 表示资格，实际注入以 prompt 观测为准。没有新增模型情绪检测、随机活动或成长等级控制开关。

## Shared Avatar motion catalog (2026-10-11)

Local IPC read_shared_motion_config reads the fixed character/motions/library.json from the
live room assets first and bundled assets second, checks canonical containment and a 256KiB
UTF-8 limit. Motion bytes reuse read_room_motion_file and its 20MB GLB limit. No new REST/WS,
authorization, performance field, ack or backend setting. Existing message_segments.perform
feeds Room's scoped sentence timeline and then the existing motion player; camera interaction
is a local explicit entry, not a newly supported backend action. Native acceptance is open.

## Room text subtitle ownership (2026-10-11)

Room reads existing get_desktop_tts and get_tts_auto_play together. Audio owns subtitles only
when enabled and video_call are both true; otherwise the existing text VN presenter owns them.
Existing local and Tauri desktop-tts-settings / tts-auto-play-settings events refresh both reads.
No new backend or IPC contract, payload, permission, persistence or mobile behavior.

## 主窗口标题栏图钉（2026-10-13，partial）

MainWindowFrame 位于主窗口 RoleRoot 外层；关闭 main 原生 decorations，自绘标题栏按图钉、最小化、最大化/还原、关闭排列。
原聊天页偏好左侧图钉已移除；WindowPinButton 迁至 shared/window，采用经典斜图钉，读取原生置顶状态、不落盘。
main capability 仅新增标题栏需要的 start-dragging、minimize、toggle-maximize、close；沿用 set-always-on-top。
标题栏支持拖动与双击最大化，resize 同步还原图标；内容容器约束 fixed overlay，Room/Dream/引导和错误页面在标题栏下方。
独立 Pet/日记/来电/satellite 保留原窗口装饰；无 REST/WS、后端或手机设置变更，无跨端影响。
真实 Windows 置顶遮挡、拖动/双击、边缘缩放、Win+方向键贴靠与发行包验收仍 open；自绘最大化按钮未实现原生悬停 Snap Layout 菜单。
原工单 window-pin-2026-10-13.md 已随 2026-12-02 删除审计移出当前树，git 历史可查。

## Live2D 本地背景 IPC（2026-10-24）

- `list_live2d_backgrounds()` → `Array<{file:string,label:string}>`，file 为目录相对路径（`/` 分隔），label 保留文件名/子目录。
- `read_live2d_background({file:string})` → 图片 data URL；不返回任意本机文件，不上传资源。
- 开发目录为 `public/live2d/backgrounds`，发行资源目录为 `live2d/backgrounds`。PNG/JPG/JPEG/WebP，最多 2000 项、4 层子目录、单文件最多 32 MiB；规范路径必须仍在背景目录内。拒绝越界、绝对路径与非图片扩展名，跳过符号链接。
- 设置 `bgImage` 使用 `/live2d/backgrounds/<逐段URL编码路径>`，旧自定义 URL 保持兼容。主设置页及通话编辑页进入/打开下拉自动扫描，无手填路径/刷新按钮。
- 桌宠沿用 `pet://prefs` 的 `windowScale` / `live2dZoom` 字段；窗口尺寸 0.5–2 倍、Live2D 缩放上限 8，pet capability 新增 `core:window:allow-set-size`。不是后端 capability 或手机设置。

无 REST/WS 或后端管理面变更，无跨端影响。

## 294 生成图产物
既有 artifacts[] 支持可选 kind=image 和 image/png、image/jpeg、image/webp。沿原即时回复/推送/历史链路保留元数据，旧文本卡片兼容；chat scope 与会话/角色授权不变。使用固定id的原产物端点带鉴权加载，不拼接带token的图片URL。显示缩略图、放大和失败重试，25MiB有界传输。
桌面使用 preview_chat_image IPC 返回data URL，下载使用原保存对话框；手机复用ChatImage全屏缩放，saveChatImage(name,mime,bytes) 经AppSettingsStore/PlatformSettingsChannel/MainActivity通道调用系统ACTION_CREATE_DOCUMENT保存二进制图片，不新增存储权限或后台服务。模型密钥、默认连接、角色白名单与用户prompt约束由后端管理面统一配置，客户端不复制设置。真实图像服务/原生窗口/真机保存器验收为observe。

## 301 CU-01 Windows 本机执行器

主窗口 Tauri IPC 提供 `computer_use_windows`、`computer_use_open`、`computer_use_status` 和 `computer_use_control`。授权初始关闭，保存于当前客户端进程，持续 30–900 秒。选择窗口时使用枚举返回的身份标识，选择整个桌面时使用显式 `{kind: "desktop"}`。状态包含范围、剩余时间、任务与步骤数。暂停会清除当前帧，恢复需要重新观察。Ctrl+Shift+F12 结束会话，任务期间本机键鼠操作暂停执行。

原生执行器只接受绑定设备、会话、任务、递增序号及最新帧的步骤。输入后重新观察，`changed` 表示画面或前台窗口发生变化，业务目标仍需调用方验证。坐标使用画面内 [0, 1) 的比例，UIA ID 随帧分配并在执行前重读。JPEG 只在内存中保留，状态 IPC 不含图片和控件文本。CU-01 的步骤入口仅供 Rust 调用，跨仓传输由 CU-03 接入。

## 301 CU-02 UIA 与私网视觉定位

`Observation` 带窗口身份、物理尺寸、DPI、截图版本和时间、JPEG 尺寸与 UIA 控件。目标可用 `{kind:"element", id}` 或 `{kind:"visual", description}`。描述先匹配唯一 UIA 名称，缺失时通过单独配置的私网 Chat Completions 模型定位。模型只返回归一化坐标或不确定；坐标执行前重新校验原画面、前台和窗口边界。

JPEG 最长边 1280、模型请求上限 2 MiB、18 秒、100 输出 token；原图和模型凭据只由原生调用路径消费。模型网络请求禁用代理、重定向和公网上游。观察元数据不含图片。

## 301 CU-03 桌面授权轮询

`computer_use_open` 增加活跃 `charId` 入参。桌面 Rust 用现有 Bearer 配置连接 `POST /computer-use/poll`、`POST /computer-use/result`。本机授权初次同步后绑定后端实例。步骤与设备、会话、任务、序号、nonce、帧、TTL 绑定，客户端刷新最长 4 秒租约。连接中断、角色变化、后台任务取消或租约过期会丢弃对应执行权，回执不自动重发。步骤发放等待外部授权窗口进入前台。

服务器只接收 JPEG 尺寸、窗口状态和 UIA 观察摘要。独立视觉连接参数仅传给已匹配的 Rust 执行器。密码控件的名称和内容不进入 UIA 摘要；这不影响授权范围内的输入能力。

## 301 CU-04 授权与桌宠控制

`computer_use_backend_status` 是主窗口的只读状态入口。Windows 主窗口可授权或修改执行控制；桌宠 IPC 仅可读取本机状态与停止。主窗口检测到角色切换即撤销本机授权。Ctrl+Shift+F11 在授权窗口内暂停或恢复，Ctrl+Shift+F12 停止。

## 302 CU-05 云端视觉

`computer_use_open` 可接收 `cloudVision`。新版后端以状态的 `transport_mode` 声明能力，桌面在 `cloud_proxy` 时展示默认不勾选的授权。授权绑定当前本机会话，轮询发送 `cloud_vision`。旧后端缺少能力字段时使用原轮询请求；旧桌面与新后端仍可使用 UIA 和私网模型。

Rust 优先匹配 UIA。私网定位沿用旧连接格式，默认总请求 18 秒；云端分发只含 `{"mode":"cloud_proxy"}`，由 Rust 向配置的 PresenceKit 后端 `POST /computer-use/vision/locate`。请求体为原始 `image/jpeg`，`X-Computer-Use-Lease` 绑定设备、会话、任务、实例 epoch、nonce、序号、帧版本及目标槽。拖拽起点槽为 0，终点为 1。模型连接、密钥和描述由后端提供；桌面只消费坐标或分类错误。

云端步骤预算最多 35 秒，服务器默认 25 秒推理，桌面另留最多 3 秒用于上传和收包，两次拖拽定位共用桌面的同一步请求预算。私网仍为 22 秒步骤预算。云端发图前复查前台和画面摘要，定位期间持续检查本机会话与租约，执行前再次截取并核对摘要、范围和期限。普通观察帧仍要求 24 秒内开始处理；成功走云端定位的帧额外允许最多 28 秒等待，并须通过画面重验。

## 303 AGENT-04 Windows 会话提示

聊天与桌宠经 `computer_use_agent_status` 读取后端 `GET /computer-use/agent-session`。旧后端没有该状态端点时沿用本机任务状态。操作摘要来自阶段与动作类型，设备和模型原始内容不进入此 IPC。停止通过本机 `computer_use_control` 关闭授权并走现有关闭轮询。

`computer_use_open` 的可选 `scope` 缺省时绑定当前外部前台应用；PresenceKit 自身在前台时选择窗口 Z 序最前的可见外部应用。默认入口使用 600 秒上限，高级选项仍接受既有范围与时间。状态提示为每块显示器创建不可聚焦、点击穿透、请求排除捕获的 Tauri 窗口。父会话在外部窗口前台时接收物理 Esc。Ctrl+Shift+F12 继续用于紧急停止。

AGENT-05 在真实隔离运行测得后端短暂阻塞超过原先 2 秒请求上限。传输请求上限调整为 3.2 秒，设备执行仍受原有本机 4 秒租约约束。

AGENT-06B 在会话状态中增加 `question`、`can_resume`、`resume_until`。聊天与桌宠展示具体等待原因及可恢复状态。`computer_use_agent_control` 复用当前桌面凭据调用同一父会话的暂停、继续或取消。预算暂停时「继续本任务」续授执行预算，等待用户时通过聊天答复。

AGENT-06C 使用现有设备轮询中的 `agent_cue` 驱动各显示器的边缘提示。`active` 覆盖规划和操作间隙，`weak` 用于等待或暂停。Esc、紧急停止和桌宠停止立即撤销本地执行权，再以绑定设备的 `stop_agent` 关闭轮询取消同一父会话。

AGENT-06D 仅在 `visual_verify_supported` 协商后下发 `verify_visual`。此步骤只读取已匹配的后置帧，使用原 `X-Computer-Use-Lease` 和 JPEG 云端入口。Rust 核对授权、帧摘要与前台，在收到 `verified` 后重新检查画面并发送普通观察回执。截图未授权、模型异常或状态不确定时不执行替代输入。


313 ambient: the room opens a Reality session using the configured desktop profile and sends only relative camera brightness or mixed microphone level to /sensor/ambient. No image, audio or transcript is included in that request.

File intent hardening: every command must carry the backend's frozen `operation_intent=inspect|search|read|edit|create`. The executor rejects missing/unknown intent and task intent changes; inspect/search/read cannot create/patch/undo or touch the write journal, regardless of grant write permission. Create cannot patch/undo. Deploy the backend first, roll back the desktop first; new desktop plus old backend fails closed. No mobile, IPC, settings or WebSocket field changes.
313 B: Poll additionally advertises atomic operations `list_dir/stat/find_name/search_text/read_page`. These commands reuse the file lease/ACK route; no new HTTP or IPC route is added. `action.query` carries strict bounded JSON options for these operations. Deploy the updated backend first (legacy backends reject unknown poll fields); a new backend rejects missing operations with `unsupported_operation`. Directory/name operations only inspect metadata; content search requires `content_search=true`. Root-relative paths, stable snapshot cursors and truncation accompany results. No mobile executor or new settings are introduced. See backend `docs/device-file-agent-contract.md` for limits and rollback.

## 工单331：多格式聊天附件（2026-11-16）

`POST /upload/ingest` 新增 CSV/TSV、XLSX、PDF、PPTX、JSON/JSONL、YAML、HTML、XML、日志及常用代码文本。TXT/MD/DOCX与既有图片、语音入口继续保留。桌面TS/Rust/选择器与手机Dart/Android MIME同步；后缀校验不依赖操作系统上报的MIME。附件提示右侧可关闭，关闭不删除已选附件。

保持单文档5MB、图片10MB、单文档不与图片混传、正文50万字符上限。Bearer/chat scope、session、request_id、trusted_user_text、media_refs、历史、重试、poll/ack和WS字段不变。全文复用资料库与read_document，不新增设置开关、权限或状态库，资料库既有只读观测继续适用。

CSV按行保留空单元格、引号与换行；XLSX保留工作表和单元格地址，数字/日期以底层值呈现，公式以原文呈现且不执行；PPTX按页序提取正文和表格；PDF逐页提取文字。文档内图片、图表、PDF扫描页与版面尚无自动视觉识别，混合PDF对无文字页标记未读；全无文字返回422 `document_needs_ocr`，提示上传页面图片或转换为可搜索PDF。容器超限返回422 `document_container_too_large`；无效、加密或空正文返回既有 `file_parse_failed`。旧DOC/XLS/PPT需要转换；图片/语音继续走已有识别链。

observe：真实安装版桌面、手机文件提供器/真机上传和真实模型阅读效果尚未验收；本地HTTP入口与浏览器IPC夹具分别验证各自边界，不能作为真实设备或生产验收。


## 2026-11-27：单轮删除与服务端停止

Reality 聊天新增 Session-scoped `/conversation/state`、精确 turn delete 与 execution/request stop；WS `conversation_changed` 只做无正文 revision 提示。前台 2s state 补校准独立于原 ACK/seq/history_index，删除按 canonical turn_id 屏蔽迟到 history/WS/HTTP，恢复重读已加载旧日页。停止只保留安全已见前缀为显示记录，不写普通记忆，不保证上游停止计费或撤回已完成工具动作。

后台查询在当前会话的 executions 中标记 background。桌面端保留请求身份，释放等待提示，按 recent_results 与历史版本主动核对完成结果。query_ 轮次按用户发送时间显示问题，按完成时间显示回信。停止保留用户输入，删除隐藏整轮。

桌面 `shared/api/conversation.ts` → allowlisted Tauri `conversation_request`；右键确认删除，输入区停止与独立删除记录列表/详情/恢复/repair。`chat.recovery` 为 desktop profile 专用，手机 profile 不含。手机 `ConversationControl` → BackendClient，长按确认删除、输入区停止，仍 final-only WS，无恢复 API/UI。权限、归档、失败与 CAS 状态以后端为真；没有新增本地能力开关。

## 2026-12-03：对话顺序层 Phase C（桌面刷新收敛与原位对账）

`/conversation/state` 新增可选 `history_revision`（仅 turn 提交/删除/恢复/停止落盘等真实历史变更时递增，后端 Phase A）；桌面 `ConversationControls` 优先比对该计数决定是否重拉历史，`revision` 的 queued/running/committing 抖动不再触发整页刷新。旧后端未下发 `history_revision` 时回退经 Tauri allowlist 新增的 `mutations` action 拉 `GET /conversation/mutations?after=<revision>`，按 kind/state 分类（`turn_deleted`/`turn_restored`/`turn_committed`/`turn_stopped`、legacy `execution_state` 的 stopped 与他人 completed 算历史变更，本端在飞请求的 churn 不算）。本端处于 sending/processing 时真实变更延后到发送周期结束（不推进基线，后续轮询自动重检）。WS `channel_message` 新增可选 `turn_id`，桌面收到即绑定 canonical turn 并注册历史去重。历史消息 id 改为确定性稳定 id（turnId/requestId/chain_id/(日期,条目,分段)），刷新对账走纯函数 `src/windows/chat/chatHistoryMerge.ts`：未落盘气泡与实时回复按因果序原位插回，已被历史覆盖或早于最新历史锚点的旧工具链不再尾部重推。字段均为可选新增，旧后端/旧客户端互通不变。

补记（GPT 评审对接）：后端 `/chat-log` 的 `order()` 把工具条目排在整轮合并条目前（[tool, turn] 紧邻），桌面历史渲染不得照接口顺序直出。`entriesToMsgs` 拆分 user/assistant 后走同模块纯函数 `groupToolsIntoTurns`，按 `turn_id`（工具条目取 `tool_activity.turn_id`）把工具链插回同轮 user 之后、assistant 之前；未答轮次以条目级 `user_turn_id` 作只读分组键（保持独立字段、永不升为规范 `turn_id`，评审方案 1）；无归组的 autonomy 工具保持独立位置不动。

观测：后端 executions/state/mutations 与 desktop archive。自动化覆盖 scoped 请求、真实取消、迟到/重连过滤、长按菜单；desktop 隔离组件浏览器验收不等于 native/双设备/真实模型验收。未安装新包、未生产部署。旧无可靠来源的 facts/identity 不做猜测批量删除，恢复向量待既有 missing-projection 修复，Dossier 源恢复后需重算。


---

## v5 第二批：能力状态与创作空间端点（2026-12-05）

后端契约（权威）：后端仓 `docs/contracts/three-repo/desktop-v5-studio-and-capabilities.md`
（后端 main `c3786665`）。桌面经新增 Tauri command（`src-tauri/src/commands/studio.rs`，
reqwest `no_proxy()` + Bearer）转发，前端 API 层为 `src/shared/api/capabilities.ts` 与
`src/shared/api/studio.ts`；全部端点接受 `char_id` 查询参数，缺省当前角色。

| 端点 | Tauri command | scope | 桌面消费方 |
| --- | --- | --- | --- |
| `GET /capabilities/mcp` | `load_mcp_capabilities` | state.read | 「一起做事」首页 McpStatusGrid（只展示 name/display_name/category/connected/tool_count） |
| `GET /spaces`、`GET/PATCH/DELETE /spaces/{id}` | `list/get/update/delete_studio_space` | chat | StudioWindow 空间栏与画布 |
| `POST /spaces/{id}/items`、`PATCH/DELETE /spaces/{id}/items/{item_id}` | `add/update/delete_studio_item` | chat | MuseCanvas（note/widget/file 的 PATCH 强制 `expected_revision`，冲突 409 `revision_conflict`） |
| `GET /spaces/{id}/items/{item_id}/file` | `read_studio_space_file` | chat | MuseCanvas `file` 卡片预览（后端 `core.studio_spaces.read_file_item` 已就绪，`admin/routers/studio.py` 待补路由暴露） |
| `GET /studio/library` | `load_studio_library` | memory.read | ArtifactLibraryView / PickExistingModal |
| `GET /studio/self-item?path=` | `load_studio_self_item` | memory.read | self 文件正文查看（穿越 403、保留名 404） |

后端未部署到当前环境时，上述界面呈现诚实未接入态（错误 + 重试），不放假数据。

## 私密空间只读记忆与今日事件

src/shared/api/privateSpace.ts 通过 load_private_memories、load_today_moments 两个 Tauri command 调用现有后端记忆只读接口和今日动向投影。路由、scope 与响应权威见 PresenceKit 仓库 docs/contracts/three-repo/desktop-v5-studio-and-capabilities.md。

前端从已取得的 Reality grant 传入 owner_id、char_id；invokeGated 冻结 session/connection，返回前再次核对代际。Rust 复用 no_proxy HTTP client、Bearer 与 session_request；记忆响应只投影摘要、ID 与发生时间，情绪及 raw facts 不跨 IPC。角色、部署切换后的旧响应丢弃，断开/缺路由显示独立空态与重试，不回读旧情绪时间线。

原后端能力与设置归属不变，管理面继续提供既有只读记忆观测；手机尚不消费该桌面 UI。本机封面复用 save_avatar/load_avatar/read_avatars_json/write_avatars_json 的形状，仅新增已知 role 与 JSON 槽 private_cover；无 REST/WS 写入、后台服务或 relay 变动。

## 废弃玩耍模式的桌面边界

ToyWindow、ToyChatPanel/ToyRibbon/ToySidebar、本地 playMode 开关及自动开窗订阅已删除。
玩耍专用 shared/api/hardware.ts、HardwareStatus/Device 类型和 hardware_get_devices / hardware_connect
Tauri 命令一并删除；后端 /hardware 服务及管理面、受控工具不变。legacy toy_invite 仍作为已知
action 返回成功 ack，仅执行无副作用的兼容确认，不再发布前端事件；梦境邀请等相邻动作不变。
手机设置、relay 与消息契约没有改动。

桌面不再注册 create_studio_space 或提供 POST /spaces 创建入口。空间创建/发布的产品归属为角色，
用户保留已有空间的整理修改；后端创建 REST 仍存在，角色工具尚待注册联调，不能把 REST 可用视为角色已可创建。

## 气泡心情

POST /v1/chat/moods 使用 chat 与 X-Presence-Session。读取传 turns（最多 64 个稳定轮 ID），返回 rows 和 palette。写入传 turn、服务端 anchor、version、op、emoji（空串撤销）。409 刷新，conversation_changed 的 mood 只刷新当前态，断线重读。无锚点不操作。
