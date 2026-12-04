# AGENTS.md — PresenceKit-desktop 工作入口

> 每次开始任务前必读。本文档描述本仓库根目录（本文件所在目录，可整体改名/移盘）的真实边界、当前实现和文档入口。

---

## 项目定位

PresenceKit-desktop 是 `PresenceKit` AI 陪伴系统的新桌面客户端，技术栈是 Tauri + React + TypeScript。

它目标上包含两个 view：

- 主聊天窗口：Obsidian 风格布局，Ribbon + Sidebar + ChatPanel。
- 桌宠窗口：透明、置顶、可交互的陪伴形象窗口。

当前实际状态：

- 主聊天窗口已经完成视觉迁移，并接入了部分后端通信。
- Sidebar 的花园 tab 已接入后端 `GET /garden/state`，当前是只读展示。
- Dream Sidebar 的潜意识 tab 已将 Phase 4.5 Hidden State UI 从 debug-only 入口提升为单用户只读状态面板。
- WebSocket 目前是 legacy 协议订阅层，不是最终 v1 协议实现。
- 桌宠 view 已落地在 `src/windows/pet/`：独立透明置顶窗口支持粒子、3D 和 Live2D 舞台，
  通过主窗口转发的 Tauri 事件接收状态/说话信号；鼠标躲避、靠近和拖拽由 `usePetMouse.ts` /
  `usePetRoam.ts` 驱动。它不自行连接 WebSocket。
- sensor 感知功能已嵌入 Tauri Rust 侧（`src-tauri/src/sensor/`）。
- v0.1 已冻结发布范围（原发布范围快照 `docs/release-v0.1.md` 已随 2026-12-02 删除审计移出当前树，git 历史可查）。

不在本项目范围内的事：

- 不修改 `Emerald-presence` 仓库（通常与本仓库同级），它是后端和核心数据项目。
- 不修改 `Emerald-desktop` 仓库（通常与本仓库同级），它是旧桌宠客户端。
- 不修改 `Emerald-desktopUI` 仓库（通常与本仓库同级），它是 UI 迁移参考原型，只读。
- 例外：后端 `PresenceKit/docs/contracts/three-repo/` 等跨仓契约文档允许同步修改；
  `Emerald-mobile` 仓库可读取检查，涉及同一功能的跨端改动按「三面闭环检查」执行。

---

## 开发环境

开发环境是 **Windows**（PowerShell / cmd）。命令、脚本和文档一律按 Windows 写：
`npm.cmd` / `npx.cmd`、`.bat` / `.ps1`、PowerShell 语法；不要写 bash / Linux / macOS 专用命令
（如 `rm -rf`、`export`、`.sh` 脚本）。跨平台 Node 脚本（`.mjs`）可以。

### 换行：工作区 CRLF，git 仓库 LF

- 本仓 `core.autocrlf=true`：git 里存 LF，工作区文本文件一律 **CRLF**。新建、改写文件都保持 CRLF，不要留下 LF 或混用。
- 提交前对每个要 `git add` 的文件对比 `git diff --stat -- <path>` 与 `git diff --ignore-cr-at-eol --stat -- <path>`；两者差很多说明换行被误改，先修再提交，不要把换行转换混进功能提交。
- 已知历史遗留：少数文件在 git 里本身带 CRLF/混用，不要顺手整文件归一化。
- 例外：后端 `Emerald-presence` 由 `.gitattributes` 强制工作区 **LF**（仅 `.bat` / `.cmd` 用 CRLF）。跨仓改动时按该仓规则，不要把 CRLF 写进后端文件。

### Bash 工具的 Shell 陷阱（先读再动手）

Agent 的 Bash 工具是 Windows 上的 Git Bash（POSIX 语法），不是 PowerShell，也不是真 Linux。下面这些坑已经踩过，不要重复：

- **路径用正斜杠盘符形式**：`/d/ai/<仓库名>/...`。不要在 Bash 里写 `C:\Users\10434...` 这类会话展示用的路径，也不要写带反斜杠的盘符路径，更不要用 `$var` 拼路径：反斜杠会被吃掉，变成 `D:aiEmerald-client` 这类不存在的路径。直接写字面路径。
- **`/tmp` 实际是 `/d/tmp`**，不是系统临时目录。临时脚本放 `/d/tmp/`，用完删除；放进仓库的临时文件必须删掉，不要提交。
- **Python 是 Windows 版，不认 Git Bash 路径**：传给 `python3` 的脚本里不要写绝对路径（会被改写成带反斜杠的盘符路径，触发转义错误或 FileNotFoundError）；先 `cd /d/ai/<仓库名>`，脚本里只用相对路径。
- **不要在命令行或 heredoc 里内联含反斜杠转义（换行符转义、盘符路径）或中文的 Python/sed**：反斜杠和编码会被 shell 改写。改成用 Write 工具写脚本文件，再运行 `python3 -X utf8 /d/tmp/xxx.py`；运行前先 Grep 检查脚本里没有被改写的路径或转义。
- **多行编辑前先查换行**：`git ls-files --eol <文件>`。Edit 工具的多行匹配失败时，先怀疑 CRLF/LF 混用；脚本里先把 CRLF 统一成 LF 再替换，改完再按本仓约定写回。
- **文件必须是 UTF-8**。读到整段乱码多半是被按 GBK 写入过，先 `iconv -f GBK -t UTF-8` 验证，再重写，不要照乱码继续改。
- **失败先看路径，不要原样重试**：先 `pwd` / `ls` 确认命令实际落在哪里，再换写法。

---

## 协作约定（Claude / Codex 共用）

**默认提交与合并（用户指令，2026-11-26）：** 除非用户明确要求只提交、不合并或暂停交付，提交默认包含 push 并合并到 main，无需再次询问。测试失败、CI 未绿、设备未验收或独立审查待完成不阻止合并；必要时使用仓库允许的管理员合并，不擅自修改分支保护或强推覆盖他人提交。测试仍按影响面执行并如实记录，未运行不写 PASS，不通过删测或降低断言掩盖失败。合并不等于验收通过，不授权生产部署或正式发布；本条优先于旧的等待绿灯或审查后合并规则。

本节同步 `CLAUDE.md` 的协作规则，使 Codex 在默认读取本 `AGENTS.md` 时也获得同一施工约定：

1. 用中文回复；默认自主推进、替用户拍板，仅未获授权的删数据、改契约、对外发布等不可逆决策需要确认。用户已拍板或已授权的事项不重复询问、不复述选项；缺少必要信息时集中提问一次，并继续做不依赖答案的部分；自检中的“确认”不是向用户请求批准。
2. 先按本文件「任务关注点」定位，不够时再查 `ARCHITECTURE.md`，然后精确检索；检索排除 `node_modules/`、`dist/`、`src-tauri/gen/`、`src-tauri/target/`。
3. 多个独立交付物一次性批量输出，并标明可并行项与前置依赖。
4. 代码、脚本和文档不得写盘符绝对路径，统一相对仓库根（仓库可整体改名/移盘）；`start-dev.bat` 用 `%~dp0`。
5. 本机密钥仅放在 gitignore 文件（`config/client.local.json`）；提交的仅为 `*.example.*` 占位文件。
6. 小步 commit：每张施工单完成当前实现与验证后及时独立 commit；若仍有真实窗口、设备或 release 验收未完成，必须在工单和已知问题中保留明确的 open/partial 状态，不得把静态检查冒充完整验收。

---

## 必读文档

| 任务类型 | 必读文档 |
|---|---|
| 「任务关注点」表定位不到时 | `ARCHITECTURE.md` |
| 改聊天窗口、Ribbon、Sidebar、样式 | `docs/frontend-structure.md` |
| 改后端通信、协议、Tauri IPC | `docs/backend-integration.md` |
| 整理或修改三仓接口、跨端设置/观测、调用链 | 后端 `PresenceKit/docs/contracts/three-repo/`；本仓细节仍见 `docs/backend-integration.md` |
| 改记忆 / 潜意识 / hidden state UI | `docs/modules/companion/memory.md` |
| 改 Dream HUD / 梦境状态展示 | `docs/modules/dream/dream-hud.md` |
| 改桌宠窗口、模型舞台或鼠标互动 | `docs/modules/pet/pet-window-reference.md` |
| 创建/修改 Design Mod、Host API、primitive、native surface | `docs/modules/design-mod/design-mod-authoring.md`；运行时内部同读 `docs/modules/design-mod/design-mods.md` |
| 改 Layout Registry / 布局排布 / Theme Mod | `docs/modules/design-mod/layout-mods.md`（改 Theme Mod 时同读 `docs/modules/design-mod/ui-mods.md`） |
| 改系统边界或跨 pipeline 行为 | `docs/modules/design-mod/design-constraints.md` |
| 导入 Live2D / Room 模型 | `docs/user-guides/` 下对应导入指南 |
| 查 bug、技术债、迁移缺口 | `docs/known-issues.md` |

后端系统本身的细节以 `Emerald-presence` 仓库（通常与本仓库同级）的 `AGENTS.md` 和它的 `ARCHITECTURE.md` / `docs/` 为准。
在 Codex / Claude Code Windows 沙箱中运行 build、pytest、跨仓 git 或浏览器验证时，若遇到 EPERM、
dubious ownership、代理或端口类环境错误，先阅读后端 `PresenceKit` 仓库的 `docs/modules/system/dev-environment.md`
（下方强制规则 10、11 为常见情况速查）。

---

## 当前目录结构

```text
src/
├── main.tsx
├── features/
│   ├── app/            # AppRoot 编排壳与 ChatWindow（应用级状态与聊天布局）
│   ├── dream/          # Dream 视觉 token 库（已停止扩展）
│   └── onboarding/     # 引导门与 token 初始设置
├── windows/
│   ├── activity/       # 全屏活动空间：阅读、五子棋、国际象棋、梦种
│   ├── chat/           # 主聊天布局、Ribbon、Sidebar 和聊天面板
│   ├── diary-detail/   # 单篇日记独立 Webview 窗口
│   ├── dream/          # 正式 Dream overlay、HUD、潜意识只读面板
│   ├── pet/            # 透明置顶桌宠、模型/粒子舞台和鼠标互动
│   ├── presence-nag/   # 单实例存在感提醒透明窗口
│   ├── room/           # 视频通话场景：3D/Live2D 舞台与 VN 对话呈现
│   └── toy/            # 玩耍模式：硬件状态和独立聊天界面
├── shared/
│   ├── api/
│   │   ├── backend.ts
│   │   ├── types.ts
│   │   └── ws.ts
│   ├── avatars/store.ts
│   ├── state/store.ts
│   ├── theme/globals.css
│   └── character/ chat/ computer-use/ design-mod/ diary/ dream/ i18n/ images/ layout/ live2d/ pet/ room/ room3d/ ui/ voice/ window/（按域拆分的共享模块，详见 docs/frontend-structure.md）
src-tauri/
├── src/lib.rs
├── tauri.conf.json
└── capabilities/default.json
```

---

## 任务关注点

| 任务类型 | 重点位置 |
|---|---|
| UI / 样式 | `src/windows/chat/components/`、`src/shared/theme/globals.css` |
| 前端状态 | `src/shared/state/store.ts` |
| WebSocket / HTTP 包装 | `src/shared/api/` |
| Tauri IPC / 后端 HTTP 桥 | `src-tauri/src/lib.rs` |
| Tauri 权限 / 窗口配置 | `src-tauri/tauri.conf.json`、`src-tauri/capabilities/default.json` |
| 头像本地存储 | `src/shared/avatars/store.ts` + `src-tauri/src/lib.rs` |
| sensor 感知(键鼠/焦点窗口) | `src-tauri/src/sensor/` |
| 潜意识 / hidden state 只读展示 | `src/windows/dream/components/SubHiddenStatePanel.tsx` + `src/shared/api/backend.ts` |
| 活动空间 | `src/windows/activity/` + `src/shared/api/activity-api.ts` |
| 视频通话房间 | `src/windows/room/` + `src/shared/room/` |
| 日记详情独立窗口 | `src/windows/diary-detail/` + `src/windows/chat/components/SubDiary.tsx` |

---

## 强制规则

1. TypeScript 当前不是严格类型化项目，功能迁移优先；必要时可以用 `any` / `unknown`，但要加 `// TODO: type`。
2. 不要简单改文件后缀。`.jsx` 到 `.tsx` 必须真正改造类型、导入和运行方式。
3. WebSocket / 后端通信必须集中在 `src/shared/api/`，不要把协议细节散进组件。
4. 本地状态修改必须走 `StateEngine`，不要在多个组件里复制一份 mood / activity / presence 真值。
5. 桌宠窗口和聊天窗口未来必须共享同一份 engine 状态；如果拆成 Tauri 多窗口，需要明确 IPC / store 同步方案。
6. 所有出站 HTTP 请求必须显式禁用代理。Rust 侧用 `reqwest::Client::builder().no_proxy()`。
7. 不要用浏览器原生 `fetch` 直接打后端 HTTP；CORS 和代理规则都不稳定。HTTP 走 Tauri command。
8. 浏览器原生 WebSocket API 不读系统代理环境变量，当前可以直接连 `ws://127.0.0.1:8080/ws/desktop`。
9. 跨仓修改边界见「项目定位 → 不在本项目范围内的事」（含总账文档例外），超出范围才需用户明确授权。
10. 沙箱中 `npm run build` 若因 `node_modules/.vite-temp` 写入报 `EPERM`，这是环境权限问题；
    对原命令申请权限后重跑（仅限沙箱场景），不能只跑 `tsc` 就宣称 build 通过。
11. 跨仓 git 遇到 `dubious ownership` 时使用单命令参数
    `git -c safe.directory=<仓库根> ...`，不要擅自修改全局 git 配置。
12. 新增或修改用户可见文案必须通过 `src/shared/i18n/` 的语义 i18n key；禁止在组件中继续写死中文。`legacy.ts` 仅用于兼容迁移前的既有文案，不得向其中追加新功能文案。

---

## 后端连接信息

当前实际后端：

- 后端项目：`Emerald-presence` 仓库（通常与本仓库同级）
- 默认管理服务：`http://127.0.0.1:8080`
- WebSocket：`ws://127.0.0.1:8080/ws/desktop`
- HTTP 对话：`POST http://127.0.0.1:8080/desktop/chat`
- 短期历史：`GET http://127.0.0.1:8080/memory/{user_id}/short-term`
- 花园状态：`GET http://127.0.0.1:8080/garden/state`
- 潜意识状态：`GET http://127.0.0.1:8080/debug/user-hidden-state`，经 Tauri `load_hidden_state_debug` 只读转发；显隐开发者字段时只读参考 `/dream/settings` 的 `display.physiological_arousal`

协议状态：

- 后端当前实际 WS 协议是 v0.1 冻结的 legacy 集合；消息全集、字段、ack/nack 语义和 action allowlist 以 `docs/protocol-v0.md` 为唯一权威，不要依据本入口文件中的简写自行扩展。
- v1 目标协议文档目前在旧项目：`Emerald-desktop` 仓库（通常与本仓库同级）的 `docs/desktop-client-protocol.md`。
- 后端 `PresenceKit/docs/contracts/desktop-client-protocol.md` 是后端侧的桌面协议契约篇，正文仍以本仓 `docs/protocol-v0.md` 为唯一权威；`desktop-client-plan.md` 不存在，不要按旧路径假定存在。

---

## 启动方式

```bash
# 纯前端开发
npm run dev

# Tauri 桌面应用开发
npm run tauri dev

# 生产构建
npm run tauri build

# Agent 验证（Windows，npm/npx 用 .cmd 后缀）：前端和 Rust 分开检查
npx.cmd tsc --noEmit
npm.cmd run build
cd src-tauri
cargo check
```

GitHub Actions `ci.yml` 会在 main 的 push / PR 覆盖同套前端检查，以及 Windows 上的 `cargo check`。

Vite 固定端口是 `1420`，见 `vite.config.ts`。
Tauri 开发启动通过 `scripts/tauri-dev-server.mjs` 守护 Vite：若 1420 已是本项目 Vite 则复用，若被其他服务占用则等待释放，不因端口冲突瞬间退出命令行。

---

## 测试约定

- 前端纯逻辑测试用 vitest，`npm test` 运行；测试文件与被测文件同级、同名加 `.test.ts` 后缀（例如 `activity-api.ts` → `activity-api.test.ts`），不使用 `__tests__/` 目录。
- 不引入 jsdom 或组件测试栈；只测纯函数/纯逻辑。若某文件的顶层 import 链会触碰 `window`/`localStorage`（如 `ws.ts` 经 `presenceNag`/`activeCharacter` 引到 `uiPreferences.ts`），把要测的纯函数拆到独立、无副作用 import 的模块（如 `wsActionParams.ts`）里，再测那个模块。
- `src/shared/api/activity-api.ts` 的 Tauri command 名称和请求/响应字段形状，是本仓对 Emerald-presence `tests/test_activity_contract.py` 的己方权威锁定：改字段名或 command 名时 `npm test` 必须能感知到。

## 文档维护约定

- 改接口、协议、IPC command 时，同步更新 `docs/backend-integration.md`。
- 改窗口结构、状态流、组件职责时，同步更新 `ARCHITECTURE.md` 和 `docs/frontend-structure.md`。
- 继续迁移旧桌宠或原型 UI 时，同步更新 `ARCHITECTURE.md` 的「迁移关系」和 `docs/frontend-structure.md` 的对应窗口章节。
- 发现未修问题，先记到 `docs/known-issues.md`，标明影响、证据和建议修复方向。


## 文档规范

文档结构与写法执行 `docs/STRUCTURE.md`（与后端同口径），硬规则：

- 文档按「模块归属 × 生命周期」存放：现行专题进 `docs/modules/<模块>/`，本端契约进 `docs/contracts/`，使用者指南进 `docs/user-guides/`；`docs/` 根只放入口级文档（`backend-integration.md`、`protocol-v0.md`、`frontend-structure.md`、`known-issues.md`、索引与结构说明）。
- 现行篇禁止头部追加施工/验收记录；过程产物（验收、交付、审计、已完成工单）不进现行文档区，结论沉淀后原文直接删（git 历史可考古）。
- 同一契约只在一处有权威版：与后端重复的接口契约以后端 `PresenceKit/docs/contracts/` 为唯一权威，本仓只记本端调用点与指针；桌面 wire 协议真值在本仓 `docs/protocol-v0.md`。
- 搬家必须留指针（写明新路径与日期）；指针是过渡件，合入 main 后下一轮清理可删，删前先清全部引用。
- `docs/known-issues.md` 只保留可证未解决条目，已完成/已修复直接删。
- 跨仓引用用 GitHub 绝对链接或「仓库名 + 路径」文本，不用跨仓相对路径。

## 设置控制面文档

修改模型路由、TTS、scheduler、relay、thinking、tool loop 或高级功能开关时，设置归属与验收口径以现行代码及后端 feature-control 文档为准（原 `docs/settings-control-audit.md` 已随 2026-12-02 删除审计移出当前树，git 历史可查），不得把配置字段存在写成已有 UI。

## 当前阶段：每个小功能都要做三面闭环检查

现在这个阶段，凡新增、删除或修改的功能涉及设置项、落盘状态、IPC/REST/WS 契约或跨端行为，都必须执行跨仓闭环检查，不能因为改动很小而跳过。
纯样式、布局、文案、本仓内部重构可免，但需在提交或交付说明中写明「无跨端影响」：

1. 查后端管理面板：功能是否需要设置开关、默认值、effective state、只读观测、审计记录；新增落盘状态、trace、队列或台账时，观测端点必须同单提供。
2. 查桌面设置面，并回查手机：是否已有对应功能设置、能力检查、权限/降级提示；手机消费同一功能时还要检查 Flutter/Android 设置、后台服务和 relay，不把后端配置字段误当成客户端 UI。
3. 查原调用链和相邻功能：从触发器/输入 → 后端 router/pipeline → queue/WS → Tauri IPC/React 或 mobile channel → UI/通知，核对鉴权 scope、字段、关联键、去重、ack、TTL、锁、生命周期和 fallback，确认不会让原调用链失效或误伤其他功能。
4. 为原路径和相邻路径补最小回归测试；未做全的部分按「文档维护约定」记入 `docs/known-issues.md`；涉及跨仓接口时同步后端 `PresenceKit/docs/contracts/three-repo/` 对应契约篇，明确 `open`/`roadmap`/`observe`。

三仓施工均适用本规则；文档同步按「文档维护约定」执行，协议变更另需更新 `docs/protocol-v0.md`。

## 能力控制面边界

后端是能力配置、effective state 和权限闸门的唯一真实来源。桌面端只展示桌面可消费的设置、上报连接/能力状态，并执行用户确认后的本地动作；不要在前端复制后端权限逻辑，也不要把本地开关当成后端总开关。新增能力按“后端 capability 与观测 → 管理面板控制 → REST/WS 契约 → 桌面设置/降级提示”顺序接入。


## 面向用户的界面（每次动工前必读）

- 把桌面和手机前端当作用户每天使用的产品来做。每次改动都检查主页面在首次打开、刷新、等待回复、断线重连和失败时的观感。保持画面整洁、好看、自然，沿用周围的排版、色彩和控件。
- 聊天区按真实聊天呈现。刷新后续上真实对话。等待时优先用安静的视觉提示。应用生成的提示不能冒充用户或角色发言。
- 用户直接看到的主页面禁止出现工程术语、测试或调试信息、内部状态和编号、原始错误、技术状态角标及防御性措辞。诊断信息留在日志、管理面板或专用诊断入口。默认界面只提供用户当下需要知道的事和能做的操作。
- 用日常语言写短句，读起来像人与人说话。删掉硬邦邦的状态标签、套话、重复提示和要求用户替程序查结果的按钮。确实需要用户处理时，说明发生了什么和下一步能做什么。
产品体验原则与修改边界

桌面端与移动端的主界面应优先服务真实用户的交互体验，而非开发者调试需求。
- 禁止把内部请求 ID、技术状态、错误码、恢复机制等直接呈现为聊天消息。
- 保留用户需要感知的功能状态，例如消息发送进度、失败反馈、工具活动及连接状态，以自然、简洁、不破坏沉浸感的方式呈现。
- 不允许为改善视觉表现而擅自删除现有功能、交互入口或重要状态反馈。
- 修改必须遵守任务指定范围。不得以统一视觉规范为理由重构无关组件。
- 如认为其他 UI 有必要调整，先报告问题及建议，不得直接修改。
- 用户主界面不应成为系统调试面板，但也不得为了沉浸感隐瞒真实故障。
- 任何 UI 修改都应验证功能回归，尤其是聊天顺序、历史恢复、工具活动和错误重试。
## UI consistency

每次新增或修改 UI，必须与周围 UI 的布局、控件、字体、颜色和间距保持统一，优先复用既有组件，不要自造风格。
