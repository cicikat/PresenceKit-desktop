# PresenceKit-desktop：客户端架构拆分与防漂移门禁工单

日期：2026-12-03  
仓库：`cicikat/PresenceKit-desktop`（`Emerald-client`）  
基线：`8aae488`  
状态：待执行（按 Phase 0 → Phase 1 → Phase 2 → Phase 3 → Phase 4 顺序分 PR 推进）

---

## 0. 背景与痛点诊断

`Emerald-client` 整体目录划分已经清晰（`src/windows/{chat,room,dream,activity,pet,toy}` + `src/shared/` + `src-tauri/src/`），但最核心的入口与主交互文件已明显膨胀为巨型单体：

1. [src-tauri/src/lib.rs](src-tauri/src/lib.rs)：**4,461 行 / 203 KB**，单个文件堆砌了 **175 个 `#[tauri::command]`**（占 Rust 侧绝大部分接口），同时混杂 HTTP client 构造、session 鉴权、资源路径安全校验、zip 包安装、Room/Live2D 资产读取与业务命令转发；
2. [src-tauri/src/computer_use.rs](src-tauri/src/computer_use.rs)：**1,327 行 / 49.6 KB**，与同目录下已拆出的 `computer_use/{native,transport,vision,overlay}.rs` 并存，职责尚未收口；
3. [src/windows/chat/components/ChatPanel.tsx](src/windows/chat/components/ChatPanel.tsx)：**2,474 行 / 136.6 KB**，消息分组转换、错误分类、流式标签解析、头像组件、多布局网格计算与全套聊天状态/WS/滚动逻辑耦合在一个组件内；
4. [src/windows/room/useRoomScene.ts](src/windows/room/useRoomScene.ts)：**1,560 行 / 71.4 KB**；
5. [src/windows/dream/components/DreamPrefsPane.tsx](src/windows/dream/components/DreamPrefsPane.tsx)：**1,226 行 / 53.2 KB**（配套 `DreamTokens.css` 2,067 行）。

### 总约束（贯穿全部阶段）
- **跨仓 Rust 契约保护（必读）**：后端仓库 `Emerald-presence/tests/test_activity_contract.py` 第 185–191 行会直接用正则扫描本仓 `src-tauri/src/lib.rs` 中是否存在 `async fn <command>(`（涵盖 `activity_reading_*`、`activity_gomoku_*`、`activity_chess_*`、`activity_dream_seed_*`）。**因此拆分 `lib.rs` 时，在同步调整后端跨仓扫描测试前，必须在 `lib.rs` 保留对应的薄 `#[tauri::command] async fn ...` 转发声明，不得把声明从 `lib.rs` 直接抹掉导致跨仓契约失败。**
- **协议与仓库边界**：纯结构重构，不改动后端通信字段、WS 帧格式、Tauri command 名称及入出参签名；不修改 `Emerald-presence` / `Emerald-mobile`（若后续决定将 activity 命令声明彻底迁出 `lib.rs`，须另开协同工单同步更新 `Emerald-presence/tests/test_activity_contract.py`）。
- **Windows / CRLF 规范**：遵守 `AGENTS.md`，使用 `npm.cmd` / `npx.cmd` / `cargo`，保持工作区 CRLF，提交前对比 `git diff --stat` 与 `git diff --ignore-cr-at-eol --stat`。
- **提交规则**：按 `AGENTS.md` 默认规则，每阶段独立提交、验证并合并到 `main`。

---

## Phase 0：先立防漂移基线与窗口隔离门禁（独立 PR 0）

> **目的**：模仿主仓做法，在拆分前先用静态测试锁死“现有巨型文件只减不增”和“窗口间不交叉耦合”，防止边拆边长新债。

1. 参照 `scripts/check-naming.mjs` 新增结构门禁脚本 `scripts/check-structure.mjs`，接入 `package.json`（如 `check:structure` 并纳入 `npm test` 或 `.github/workflows/ci.yml` 的 `frontend` job）：
   - **当前巨型文件“只减不增”行数天花板**（拆完对应 Phase 后收紧）：
     - `src-tauri/src/lib.rs` `<= 4461`
     - `src-tauri/src/computer_use.rs` `<= 1327`
     - `src/windows/chat/components/ChatPanel.tsx` `<= 2474`
     - `src/windows/room/useRoomScene.ts` `<= 1560`
     - `src/windows/dream/components/DreamPrefsPane.tsx` `<= 1226`
   - **除上述基线豁免名单外，所有新增或其余 `.ts` / `.tsx` / `.rs` 单文件不得超过 700 行**（避免拆出一个巨无霸又捏出第二个）。
   - **窗口边界禁令**：`src/windows/<A>/` 不得直接 `import` 另一个窗口 `src/windows/<B>/` 内部文件（跨窗口复用逻辑必须沉淀到 `src/shared/` 或 `src/features/`）。
   - **保留现有命名门禁**：继续执行 `npm.cmd run check:naming`（禁止硬编码角色名/id）。

---

## Phase 1：拆分 Rust 后端入口 `src-tauri/src/lib.rs` 与 `computer_use.rs`（独立 PR 1）

### 1.1 抽离基础设施辅助模块
从 `src-tauri/src/lib.rs` 前 800 行剥离非入口组装逻辑到专责模块：
- `src-tauri/src/http_client.rs`：`http_client`、`llm_http_client`、`chat_http_client`、`authorized_request`、`session_request`、`connection_key`、`safe_http_error_message`、`safe_http_error`、`require_success`（注意保留 `src/shared/api/httpError.ts` 注释约定的错误语义一致）；
- `src-tauri/src/mod_resources.rs`：主题、布局、Dream 字体、Design Mod 路径安全校验与只读文件读取（`select_mod_resource_root`、`is_safe_theme_path_part`、`canonical_design_mod_file` 等）；
- `src-tauri/src/character_package.rs`：`inspect_character_package`、`install_character_package` 及 zip 有界扫描辅助；
- `src-tauri/src/room_assets.rs`：Room 材质/屏幕/表情/动作/道具/Live2D 资产路径与读取逻辑。

### 1.2 按业务域拆分 175 个 `#[tauri::command]`
在 `src-tauri/src/commands/` 下按域拆分实现函数：
- `commands/session.rs`：`reality_connection_key`、`open_reality_session`、`desktop_wake`、视觉感知与隐藏状态只读命令；
- `commands/chat.rs`：聊天发送/重试/停止/删除/媒体/Artifact/TTS/模型路由/思考与工具循环设置/角色头像与 lorebook/jailbreak CRUD；
- `commands/dream.rs`：`dream_*`、`dream_rpg_*`、`dream_group_*`、`get_prompt_assets`、`patch_prompt_assets`；
- `commands/activity.rs`：`activity_reading_*`、`activity_gomoku_*`、`activity_chess_*`、`activity_dream_seed_*`；
- `commands/group.rs`：`group_*`、`get_meta_mode`、`patch_meta_mode`、`patch_presence_nag`、`patch_proactive_gap`；
- `commands/assets.rs`：`list_themes`、`read_theme_css`、`list_layouts`、`list_design_mods`、`list_room_*`、`list_live2d_models`、`install_character_package` 等。

> **关键兼容要求**：`lib.rs` 中保留 `tauri::Builder` 组装与各命令注册；对 `Emerald-presence/tests/test_activity_contract.py` 显式扫描的 activity 命令，在 `lib.rs` 保留一行式薄 `#[tauri::command] async fn ...` 委托给 `commands::activity::*`（其余未跨仓正则绑定的命令可直接由 `commands::*` 导出到 `tauri::generate_handler!`），确保 `lib.rs` 降至 **600 行以内**（或含薄转发声明 `<= 800` 行）。

### 1.3 收口 `src-tauri/src/computer_use.rs`
- 将 `src-tauri/src/computer_use.rs`（1,327 行）整体迁入 `src-tauri/src/computer_use/mod.rs` 并按执行器/安全闸门/截图状态拆分，消除平级 `.rs` 与子目录并存的混乱结构。

---

## Phase 2：拆分主聊天组件 `ChatPanel.tsx`（独立 PR 2）

将 `src/windows/chat/components/ChatPanel.tsx`（2,474 行）压减至 **<= 450 行**，职责拆解如下：

1. **纯转换与渲染辅助函数外提**（`src/windows/chat/utils/` 或同级模块）：
   - 将 `splitReply`、`mainLayoutGrid`、`truncateForPreview`、`truncateForReplyTo`、`normalizeForDedup`、`todayStr`、`formatDateCN`、`classifyHistoryError`、`entriesToMsgs`、`dividerMsg`、`iconForFilename`、`pruneStalePendingSegments` 迁出 `ChatPanel.tsx`（并与现有 `chatHistoryMerge.ts`、`chatReconciliation.ts` 对齐去重）；
   - 为抽出的纯函数补齐 Vitest 单测。
2. **独立 UI 子组件拆分**（`src/windows/chat/components/`）：
   - `StreamTagBox.tsx` + `renderStreamingContent.tsx`（流式工具/状态标签渲染）；
   - `ChatAvatar.tsx`（含 `BreathingAvatar`）；
   - `ChatMessageList.tsx`（虚拟/滚动锚点列表、置底按钮、日期分割线、气泡列表渲染）；
   - `ChatComposerBar.tsx`（输入区、附件草稿、回复引用条、发送/中止控制）。
3. **状态与副作用 Hook 拆分**（`src/windows/chat/hooks/`）：
   - `useChatHistorySync.ts`（历史加载、`history_revision` 门控刷新、回合工具链重排）；
   - `useChatStreamAndWs.ts`（WS 事件订阅、分段 reveal、超时/重连与 receipt 轮询协调）；
   - `ChatPanel.tsx` 仅负责组合 Hooks 与渲染骨架。

---

## Phase 3：拆分 `useRoomScene.ts` 与 `DreamPrefsPane.tsx`（独立 PR 3）

1. **`src/windows/room/useRoomScene.ts`（1,560 行）**：
   - 按 Three.js 场景生命周期拆出：`roomSceneSetup.ts`（场景/灯光/材质加载）、`roomCharacterRig.ts`（角色模型与动作/表情绑定）、`useRoomCamera.ts`（相机预设与视角切换）、`useRoomInteraction.ts`（点击命中与物品交互），主 Hook 降至 **<= 450 行**。
2. **`src/windows/dream/components/DreamPrefsPane.tsx`（1,226 行）**：
   - 按配置分组拆为独立子面板（如 `DreamAppearanceSection.tsx`、`DreamWorldAssetsSection.tsx`、`DreamBehaviorSection.tsx`），主面板仅负责表单协调与保存状态；
   - 核对并清理 `DreamTokens.css`（2,067 行）中重复或未被引用的旧 token 与样式片段。

---

## Phase 4：收紧结构门禁并完成 CI 闭环（可并入 Phase 3 或独立 PR 4）

1. 更新 `scripts/check-structure.mjs`：
   - 将已拆文件的行数天花板全面收紧（例如：`src-tauri/src/lib.rs <= 800`、`src-tauri/src/commands/*.rs <= 500`、`src/windows/chat/components/ChatPanel.tsx <= 450`、`src/windows/room/useRoomScene.ts <= 450`、`src/windows/dream/components/DreamPrefsPane.tsx <= 400`，其余普通业务 TS/TSX/RS 文件 `<= 600`）；
   - 若确认不存在合理例外，全面禁止无豁免的大文件反弹。
2. 确认 `.github/workflows/ci.yml` 的 `frontend`（含 `check:naming`、`check:structure`、`tsc --noEmit`、`npm test`、`npm run build`）与 `rust`（`cargo check --locked`、`cargo test --locked --lib`）双端全绿。

---

## 验收命令清单（每阶段必跑并如实记录）

```powershell
npm.cmd run check:naming
npm.cmd run check:structure
npx.cmd tsc --noEmit
npm.cmd test
npm.cmd run build
cargo check --locked --manifest-path src-tauri/Cargo.toml
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
```
（若本地同级存在 `Emerald-presence`，在 Phase 1 完成后建议顺跑一次 `python -m pytest -q tests/test_activity_contract.py` 验证跨仓 Rust 合同未破坏。）
