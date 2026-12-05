# PresenceKit-desktop：v5 Everyday Life 界面重构、Muse 创作空间与多模式梦境工单

日期：2026-12-05  
仓库：`cicikat/PresenceKit-desktop`（`Emerald-client`，协同涉及 `Emerald-presence` 新增用户侧契约）  
视觉与交互真值：[PresenceKit_v5_Everyday_Life.html](file:///d:/ai/Emerald-client/cc-tasks/PresenceKit_v5_Everyday_Life.html)  
前置基线：遵循 [scripts/check-structure.mjs](../scripts/check-structure.mjs) 与 [scripts/check-naming.mjs](../scripts/check-naming.mjs) 门禁

---

## 0. 工单核心目标与「防偷懒硬门禁」

本次改造不是“换一套 CSS 颜色”，而是把客户端从“偏工具表单 + 零散侧栏”升级为 **v5 Everyday Life** 结构：
- **主外壳极简原生化**：去掉浏览器式顶栏；左轨顶部改为用户个人徽标（名字首字 / 自定义图片）；左侧栏统一支持“再点一次当前按钮即收起，再点展开”。
- **生活信息收敛**：日记、陪伴花园、共同记忆收进「私密空间（Only Us）」；主对话保持纯粹与「今天的动向」。
- **新增「创作空间（Muse Studio）」**：以角色 `self` 空间 + `chat_artifacts` + 互动页面为底座，做成角色给你搭东西、双方共创的自由画布（如共同记账本、学习板），**不做 B 端工单/权限监控后台**。
- **「一起做事」接入 MCP 可视化状态**：用亮起/灰暗卡片直观表达外部能力是否已连接。
- **「梦境（DreamWindow）」多模式舞台化**：保持全屏独立沉浸窗口，去掉外露工程文字与模式栏，把呈现模式切换（纯文字 / Live2D 沉浸表演 / 预留 3D 与视频）放进「梦境偏好设置」。

### 六条反偷懒红线（违反任一条即判定该阶段验收失败）

1. **禁止“只换皮不换骨”**：不得只改 `src/shared/theme/globals.css` 颜色变量，却保留旧 `Ribbon` 十几个混杂图标、旧深绿大侧栏或旧顶栏占位。
2. **禁止“拆坏现有核心链路”**：`ChatPanel` 的消息对账、`turn_id` 关联、断线恢复、流式渲染、附件/artifact 预览、群聊、`StateEngine`、`uiPreferences`、`activeCharacter`、`DesignModHost`/`LayoutHost`、`useLive2DStage`/`ThreeCallStage` 及 `src-tauri/` 通信桥**必须完整保留**，严禁照着原型 HTML 重写假聊天组件。
3. **禁止“在前端复刻管理面或造假开关”**：不得新增/保留角色主动行为参数表、工具拒绝矩阵、模型路由、隐私策略下拉框等后端管理面内容；没有后端真实字段的设置一律不写。
4. **禁止“硬编码角色名或裸写中文”**：所有新增可见文案必须走 `src/shared/i18n/` 语义 key（注意 `zh-CN.ts` / `en-US.ts` 在 `scripts/check-structure.mjs` 中分别有 `698` / `699` 行上限，新域文案须拆独立子字典再聚合导入）；角色称呼必须走 `getActiveCharacterName()`。
5. **禁止“未对接真实接口却用静态假数组充数”**：涉及后端新能力（MCP 只读状态、Muse 创作空间作品/空间存取）必须按本工单 Phase 3A 先立后端接口契约，无接口时页面只能呈现诚实的未配置/空态，不得把写死的 JSON 假数据提交为“已完成”。
6. **禁止“用静态编译代替界面验收”**：每个 UI 阶段除跑通静态检查与测试外，必须在真实运行环境中截图/检查桌面宽屏、窄屏及日/夜两套色调；未执行真实窗口/真机验证时必须在交付中明确标 `open/partial`，不得谎称全量视觉验收通过。

### 结构门禁提醒（硬约束）

- **单文件上限**：新增或普通 `.ts` / `.tsx` / `.rs` 文件严禁超过 **600 行**（`scripts/check-structure.mjs` `DEFAULT_LIMIT = 600`）；`ChatPanel.tsx` 不得超过 **450 行**，`DreamWindow.tsx` 只减不增（`<= 793`）。
- **窗口隔离禁令**：`src/windows/<A>/` 严禁直接 `import` `src/windows/<B>/` 的文件；跨窗口复用组件（如 `VnBubble`、场景壳、卡片原子）必须先下沉到 `src/shared/`，跨窗口编排放在 `src/features/app/`。
- **跨仓边界**：后端 `Emerald-presence` 接口新增需另开后端协同工单并同步 `PresenceKit/docs/contracts/three-repo/`，不得在本仓静默假设接口存在。

---

## Phase 0：客户端外壳、视觉 Token 与可收起左轨（纯前端，可立即启动）

> **目标**：先搭好 v5 的桌面主壳与视觉基线，不等待后端新接口，也不破坏现有业务功能。

### 0.1 主题 Token 与双色调体系
- **改动位置**：`src/shared/theme/globals.css` 及内置默认主题（同步检查 `src/shared/theme/registry.ts`）。
- **要求**：
  - 将内置默认日间主题对齐 v5 暖纸色调（表面 `#f5f3ee` / 纸面 `#faf9f6` / 副栏 `#eceae2` / 深森左轨 `#343e39` / 墨色 `#353a36` / 细边框 `#dce0d5`），夜间主题对齐 v5 深森护眼色调（`#1c231e` / `#181e1a` / `#232c26`）。
  - 保留原有 CSS 变量名（`--paper`、`--paper-2`、`--ink`、`--forest`、`--on-forest` 等），确保现有 `DesignMod`、棋盘、花园与图表颜色不崩溃。
  - **禁止**保留全局顶部面包屑栏或浏览器式导航条；主工作区直接贴顶铺满。

### 0.2 左轨 `Ribbon.tsx` 重塑与用户个人徽标
- **改动位置**：`src/windows/chat/components/Ribbon.tsx`、`src/features/app/ChatWindow.tsx`、新增用户徽标偏好模块（`src/shared/userEmblem.ts` 或并入 `uiPreferences` + `avatars/store.ts`）。
- **要求**：
  1. **左上角个人徽标**：替换静态 Logo 图标。支持用户在本地填写称呼（默认显示名字第一个字符，未填回退 `P`）或上传自定义图片（通过 `uiPreferences` + 头像存储持久化），点击可直接打开轻量编辑弹窗。
  2. **左轨主导航精简与分组**：
     - `SPACE`：对话（`chat`）、创作空间（`studio`，Phase 3B 就绪前可暂挂入口提示或同步启用）；
     - `OUR LIFE`：私密空间（`private`）；
     - `PLAY`：一起做事（`activity`）、入梦（`dream`）；
     - 底部：实时连接状态轻点（在线/重连/断开）、独立桌宠开关、客户端设置、日/夜切换（保留帮助入口移入设置或底部轻入口，不挤占主轨）。
     - **严禁在左轨放置视频通话按钮**；视频通话入口仅保留在 `ChatPanel` 头部与来电邀请流。
     - **群聊 / 玩耍模式**：保留入口能力，收入「对话」顶部切换或「一起做事」/底部条件展示，不让主轨重新膨胀成十几个孤立图标。
  3. **“再点一次收起侧栏”统一交互**：
     - 在「对话」「创作空间」「私密空间」视图中，点击当前已激活的左轨图标立即收起对应侧栏，再点一次恢复展开；
     - 侧栏内部右上角保留 `«` 收起按钮；收起后在主区域左上角展示轻量的 `▸` 展开按钮。
     - 持久化状态继续走 `uiPreferences`（`chat.sidebarOpen.<layoutId>` 等），不丢原有 `LayoutHost` 声明式布局兼容。

### 0.3 对话副栏精简（只留「今天的动向」）
- **改动位置**：`src/windows/chat/components/Sidebar.tsx`、`src/windows/chat/components/SubFlow.tsx`、`src/features/app/ChatWindow.tsx`。
- **要求**：
  - 主对话视图下的左侧副栏仅保留「今天的动向」（`SubFlow` 按 v5 暖灰时间线 + 一句话摘录重排版），去掉原先塞在对话副栏里的深绿背景与工程师感 telemetry `TELEMETRY · 持续状态信号` 卡片。
  - 原 `diary`、`garden` 迁入 Phase 1「私密空间」；原 `SubStatus` 若有用户确实需要感知的关键状态（如陪玩/连接状态），只保留必要轻提示或放入「私密空间/设置」，不以调试数值墙形式留在聊天旁。
  - 确保 `SidebarCapability` 与 `DesignModHost` / `SidebarPresenters` 的官方能力契约不被破坏。

### 0.4 Phase 0 退场与验收门禁
- 退场检查：主对话界面无顶栏面包屑、左轨无视频通话按钮、左轨无独立的日记/花园/状态按钮、点击当前左轨图标能收起侧栏。
- 运行 `check:naming`、`check:structure`、`tsc`、`npm test`、`npm run build`。

---

## Phase 1：「私密空间（Only Us）」整合生活记录、日记与花园（纯前端，可与 Phase 0 串行直落）

> **目标**：把原本散在左轨各处的私人记录整合成独立的一级「私密空间」视图，并保持 100% 真实数据源接入。

### 1.1 新建 `src/windows/private/` 窗口模块
- 文件拆分建议（遵守单文件 `<= 600` 行 & 禁止跨窗口直引）：
  - `src/windows/private/PrivateSpaceWindow.tsx`（二级左侧栏 + 视图切换 + 收起状态联动）
  - `src/windows/private/components/MemoriesSection.tsx`（共同记忆汇总 + 一句话便签）
  - `src/windows/private/components/GardenScene.tsx`（v5 全画幅花园场景 + 五个情绪花圃只读查看）
  - 日记组件复用：`src/shared/diary/SubDiary.tsx` 已在 `shared/diary/`，可在此基础上新增信纸阅读样式视图（并保留点击跳转独立 `DiaryDetailWindow` 的既有能力）。
- **数据对齐红线**：
  - **私人日记**：必须消费现有 `presenters.diary` / `/diary/list` 与 `/diary/{date}`，处理好空状态、`emotion` 为空兜底与翻页。
  - **陪伴花园**：必须消费现有 `presenters.garden` / `GET /garden/state`，保留只读性质。
  - **共同记忆 / 生活记录**：先接入现有短期/日记/花园可用只读摘要；**若纪念日/生活记录台账后端尚无对应桌面接口，必须在 UI 中显示诚实的“暂无记录”或只展示已有数据源字段，严禁伪造固定日期卡片**。

---

## Phase 2：「一起做事」重构与 MCP 可视化卡片

> **前置划分**：纯活动页换皮（2.1）可先做；MCP 可视化卡片（2.2）**强依赖后端协同接口**，先走静态空/未接入态兜底或等后端接口就绪后联调。

### 2.1 `ActivityWindow` 视觉对齐（纯前端）
- 改动 `src/windows/activity/ActivityWindow.tsx` 与 `ActivityHomePage.tsx`：
  - 去掉旧 `.workspace-toolbar` 生硬工具条感，统一到 v5 暖纸卡片网格；
  - 完整保留 `ReadingPage`、`GomokuPage`、`ChessPage`、`DreamSeedPanel` 的现有路由与 `src/shared/api/activity-api.ts` 契约，**不得修改任何 activity command 名称与字段形状**（保护后端 `tests/test_activity_contract.py`）。

### 2.2 后端协同（`Emerald-presence`）：新增桌面只读 MCP 状态端点
- **现状核查结论**：后端 `admin/routers/settings_mcp.py` 下 `/settings/mcp` 全部依赖 `require_scopes("admin")`，而桌面端普通 token 不具备也不得申请 `admin` 权限。
- **后端需求**：
  - 新增桌面只读、脱敏投影接口（如 `GET /capabilities/mcp`，`state.read` 或 `chat` scope）：仅返回当前启用/连接的 MCP 服务列表摘要（`name`、`display_name`、`category`、`connected: bool`、`tool_count: int`），**严禁返回 server URL、headers、token、原始命令或管理员配置细节**。
  - 同步补充对应后端单测及 `PresenceKit/docs/contracts/three-repo/` 契约登记。

### 2.3 前端 MCP 状态卡片接入
- 新增 `src/shared/api/capabilities.ts`（走 Tauri command，Rust `reqwest` 显式 `no_proxy`）与 `McpStatusGrid.tsx`。
- 视觉规则严格对齐 v5 原型：
  - `connected === true`：白底卡片 + 柔和阴影 + 绿点「已连接」；
  - `connected === false`：灰底虚线框 + 降低透明度 + 灰点「未启动」；
  - **只展示状态，不在卡片里放 URL/命令编辑或管理面开关**。

---

## Phase 3：Muse 风格「创作空间（Studio）」—— 后端契约先行 + 前端画布落地

> **核心原则**：先把“高自由度空间 + 放入已有内容 + 新建交互网页/表格”的后端真值接口立住，前端再接，杜绝假空间、假记账本。

### 3A. 后端协同契约单（`Emerald-presence`）
基于现有 `core/agent_runtime/`、`self` 角色自主空间（`self_list/read/create/update/...`）与 `chat_artifacts`，需在后端协同设计并落地以下 3 组桌面正式接口（均按冻结的 `owner + char_id + realm=reality` 隔离，不走 `/observability/*` 管理面审计端点）：

1. **创作空间 CRUD 与元素编排接口**
   - `GET /spaces` / `POST /spaces` / `PATCH /spaces/{space_id}` / `DELETE /spaces/{space_id}`：管理角色与用户共创的空间元数据（名称、布局类型、更新时间）。
   - `GET /spaces/{space_id}` / `POST /spaces/{space_id}/items` / `PATCH /spaces/{space_id}/items/{item_id}` / `DELETE /spaces/{space_id}/items/{item_id}`：
     - 支持元素类型：引用已有产物（`artifact_ref`）、引用 `self` 笔记/工具（`self_ref`）、引用日记/记忆摘要（`diary_ref`）、便签（`note`）、以及**角色创建的受控交互小组件/网页**（HTML artifact 或结构化共写数据如清单/记账表）。
     - 若支持“共同记账本”类双方共写表格，数据修改走后端版本校验（`expected_revision` 防并发覆盖）。
2. **用户侧作品库与 `self` 可展示清单接口**
   - `GET /studio/library`：返回当前角色产出的可预览 `chat_artifacts`（HTML 交互网页、图片、文档）及允许向用户展示的 `self` 空间文件/小工具目录与安全正文读取（`GET /studio/self-item`），排除内部审计/配置/路径信息。
3. **「今天的动向」人话摘要接口（供 Phase 0.3 对话副栏升级）**
   - `GET /moments/today`（或扩展现有 flow 投影）：汇总角色今日的日记、空间更新、作品完成等语义化动态，替代偏工程视角的原始信号流。

### 3B. 前端 Muse 创作空间实现（`src/windows/studio/`）
- 新建 `src/windows/studio/`：
  - `StudioWindow.tsx`（左侧可收起空间栏 + 顶部操作 + 主画布）
  - `components/MuseCanvas.tsx`（高自由度卡片网格：支持互动表格/清单组件、HTML 交互页卡片、便签、图片卡）
  - `components/PickExistingModal.tsx`（从 `/studio/library` 与日记中勾选放入当前空间）
  - `components/CreateSpaceModal.tsx`（新建空间或发起对话让角色搭建初稿）
  - `components/ArtifactLibraryView.tsx`（「全部作品与产物」平铺浏览与一键放入空间）
- **安全渲染硬规则**：
  - 角色生成的 HTML 交互网页/小组件在空间卡片内展开预览时，**必须复用现有隔离沙盒机制**（参照 `ChatPanelView.tsx` 的 `sandbox=""` 或经过安全评审的受控沙盒容器），严禁直接 `dangerouslySetInnerHTML` 注入主文档，防止脚本逃逸访问 Tauri IPC。
- **防回归红线**：
  - 界面中不得出现 `task_id`、步骤编号列表、文件移动审批流、或工具权限拒绝矩阵。

---

## Phase 4：「梦境（DreamWindow）」多模式沉浸舞台重构

> **目标**：把“纯文字模式”和“Live2D 沉浸式表演模式”落地到现有 `DreamWindow`，并为 3D 空间与视频生成预留舞台接口，不改动后端入梦与对话状态机。

### 4.1 解耦公共演出组件（遵守跨窗口隔离）
- 检查 `src/windows/room/VnBubble.tsx` 与 `useVnPresenter.ts`：如需在 Dream Live2D 表演模式复用视觉小说对话演出气泡，**必须先将其抽离至 `src/shared/vn/`（或 `src/shared/ui/`）**，同时让 `RoomWindow` 与 `DreamWindow` 引用同一份共享组件，严禁 `windows/dream/` 直接 `import` `windows/room/`。

### 4.2 独立全屏沉浸壳与去噪
- 改动 `src/windows/dream/DreamWindow.tsx`（注意控制行数 `<= 793` 并尽量拆分下降）：
  - 全屏覆盖进入独立梦境感；
  - 顶栏保留极简悬浮左标题（梦境场景名）与右三按钮（`潜意识与回放` 抽屉开关、`⚙ 梦境设置`、`醒来 ✕`）；
  - **严禁**把「纯文字 / Live2D / 3D / 视频」模式切换条直接摆在梦境主舞台顶部；
  - 清除所有工程说明、状态机术语或内部调试措辞；
  - 将 `DreamSidebar` / `DreamStatusSidebar` / `SubHiddenStatePanel` / `DreamReplaySidebar` 整合进右侧默认收起的「潜意识与回放」抽屉，平时不遮挡表演。

### 4.3 呈现模式接入 `DreamPrefsPane` 与双舞台实现
- 在 `DreamPrefsPane.tsx` 增加 **「呈现模式」** 选择器，持久化至 `uiPreferences`（`dream.presentationMode`，默认 `'live2d'` 或 `'text'`）：
  - `text`（`DreamTextStage.tsx`）：v5 静谧长文/小说阅读排版，承接现有 `DreamChatPanel` 与 `RpgDreamPanel`；
  - `live2d`（`DreamLive2DStage.tsx`）：铺开 Dream 背景图 + `useLive2DStage` 角色居中舞台 + 底部半透明视觉小说演出框与直接输入框。通过 `/dream/state` 现有的 `emotion_label` 驱动表情/动作映射；无 Live2D 模型资源时自动优雅降级为文字/背景态，不报红错；
  - `three` / `video`：在偏好选择器中作为「即将支持」清晰呈现（选中时舞台给出柔和的未开放提示并可一键回切），后续接入 `ThreeCallStage` 或视频流时只需新增对应 Stage Renderer，无需重写入梦状态机。

---

## Phase 5：客户端专属偏好收口 & 全量清理验收

1. **偏好面板收口**：对照 `src/windows/chat/components/preferences/preferencesInfoArchitecture.ts`，确保设置页仅承载桌面本机与外观偏好（连接状态 + 管理面板快捷跳转、个人徽标、主题/字体/背景、本机文件工作区/视觉感知开关、语音与独立桌宠），不与后端管理面板抢状态。
2. **遗留代码清理**：清理迁移后废弃的旧侧栏样式与无用图标，更新 `ARCHITECTURE.md`、`docs/frontend-structure.md`、`docs/backend-integration.md`（并对照 `scripts/check-structure.mjs` 检查是否可进一步收紧行数上限）。
3. **最终验证清单**（每阶段独立执行并如实记录结果）：
   ```powershell
   npm.cmd run check:naming
   npm.cmd run check:structure
   npx.cmd tsc --noEmit
   npm.cmd test
   npm.cmd run build
   cargo check --locked --manifest-path src-tauri/Cargo.toml
   cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
   ```
   - **视觉与交互核对清单**（逐项对照 [PresenceKit_v5_Everyday_Life.html](file:///d:/ai/Emerald-client/cc-tasks/PresenceKit_v5_Everyday_Life.html)）：
     - [ ] 左上角个人徽标支持名字首字与自定义图片切换，无硬编码名称；
     - [ ] 无浏览器式顶栏，主区贴顶铺满；
     - [ ] 左轨无视频通话按钮；再点一次激活的左轨按钮可收起/展开侧栏；
     - [ ] 日记、花园、共同记忆收在「私密空间」且均读真实接口；
     - [ ] 「一起做事」展示 MCP 亮/灰真实连接态（非 admin 接口、非写死状态）；
     - [ ] 「创作空间」实现高自由度空间与安全沙盒交互组件，无 B 端工单/审批后台残留；
     - [ ] 「梦境」保持全屏沉浸无工程文字，模式切换在「梦境偏好设置」内，支持纯文字与 Live2D 舞台无缝切换；
     - [ ] 聊天消息发送、历史恢复、`turn_id` 思考读取、附件与 artifact 预览、桌宠独立窗口及 `DesignModHost` 回归全部正常；
     - [ ] 若仅通过静态/无头预览验证、未做真实 Tauri 桌面窗 + 真实后端联调，必须在交付与 `docs/known-issues.md` 中明确保留 `open/partial` 状态。
