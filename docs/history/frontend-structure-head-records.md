# docs/frontend-structure.md 头部施工记录（归档）

> 2026-12-02 文档轻修：以下内容原位于 `docs/frontend-structure.md` 标题与正文（入口节）之间，整段移入此处保留；现行正文见 [docs/frontend-structure.md](../frontend-structure.md)。移入时仅相对链接目标加了 `../` 前缀以保持可达，正文文字逐字未改。

---

## 视频通话可视化编辑器（2026-10-01，partial）

通话窗口的「编辑模式」（底栏 🛠；3D 下即 `placementMode`，Live2D 下为 `live2dEdit`，外壳统一叫 `editMode`）
把画面分成三层调：

1. **光照**：决定立体感与方向（明暗交界、轮廓光、阴影）。环境光 / 主光 / 角色补光为固定三盏，另可加至多 4 盏
   附加灯（平行/点/聚光，`lights.extra`），可开阴影（`lights.shadows`，默认关，吃帧率）。
2. **画面调色（grade）**：决定整体色调与质感（曝光/色调映射/色温/色调/饱和/对比/暗部提亮/暗角/泛光），
   与模型和场景无关，`settings.grade`，默认关（关闭时画面与未调色一致，不创建 EffectComposer）。
3. **材质**：通用 toon 绑定仍由 `<model>.materials.json` 配置；TV v02/v03 另有编辑模式「角色材质」实验切换、分类配色和本机预设，见 `room-cel-materials.md`。

外观预设（Look）把 光照 + 调色 打成命名预设，5 个内置只读 + 用户预设，按 `sceneFile` 记忆（`lookByScene`），
切场景时自动套用。

面板结构（`src/windows/room/`）：`EditorPanel.tsx`（工具条：移动/旋转/缩放 + X/Y/Z 轴锁；四组对象清单：
人物/场景/道具/光照，选中项内联参数；外观预设 `LookSection`；画面调色 `GradeSection`；键位说明）。
面板只在编辑模式挂载，退出即卸载。对象模型/选中态在 `sceneOutline.ts`（`EditableId`，单一真相），
附加灯与 helper 在 `extraLights.ts`，调色 pass 在 `gradePass.ts`（`GradeRenderer`），纯数学在
`shared/room/gradeConfig.ts`，预设在 `shared/room/lookPresets.ts`。
摆放模式下 settings→scene 的同步 effect 被暂停，所以面板对光/道具/人物/预设的修改走
`useRoomScene` 的 `applyLightPatch` / `applyPropPatch` / `applyCharacterPatch` / `applyLookSettings`
直接写 three 对象并镜像进 settings。Live2D 下支持调色与原生表情/动作预览（`ColorMatrixFilter`，曝光/色调映射/暗角/泛光不支持并置灰）。
灯光参数不再在偏好页（`CallSettingsPage`）重复提供。仅本机渲染与 `room.settings` 偏好，无后端/手机改动。
真实 Tauri 窗口目检未完成，见 `known-issues.md` 与 `../cc-tasks/room-visual-editor.md`。

## 主动视频来电窗口（2026-09-27，partial）

主窗口收到匹配当前角色的 `video_call_invite` 后打开独立来电窗口。该窗口按邀请的 `char_id` 读取角色头像；拒绝立即结束本地窗口并异步回执，超时关闭带销毁兜底。接通成功后通知主窗口打开 Room。真实 Tauri 窗口和后端回执待复测，见 `../cc-tasks/2026-09-27-video-call-invite-window.md`。

## 主聊天链跳过/失败后的等待气泡（2026-09-21）

ChatPanel 底部角色待机框由 pending 请求或空 `message_stream_start` 派生。
HTTP 空回复立即结算本地请求并结束对应空流；最后一条本地请求失败或结算后丢掉无主空流等待。
无本地请求的主动空流 8 秒后收起。右下角宿主 `⋯` 菜单提供刷新页面，重载当前 WebView。

## 发送与重试（2026-09-16，partial）

2026-11-15：失败或未收到回复且保留本地草稿时，ChatPanel 显示可点击的红色感叹号。
点击以新请求 ID 重发，停止旧轮询、复用原用户气泡并保留新草稿；成功移除提示。
恢复查询仍不自动重发。浏览器回归通过，真实安装版窗口验收 open；详见 [对账契约](../chat-correlation.md)。

ChatPanel 提交附件时立即清空输入区，快照随原用户气泡保存；失败显示重试按钮，
复用该气泡，不重建用户消息、不覆盖随后编辑的草稿。成功释放附件重试数据。
允许并行发送：每条本地用户气泡独立等待和重试，不共享发送槽；同一条消息不能重复提交。
streamDisplay 仅补全白名单内联样式的流式尾部，renderInlineStyled 安全渲染，
保留 WS/canonical 对账及原有叙事标签展示。公告使用语义 i18n key 显示 v1.1.0。
验收见 `../cc-tasks/2026-09-16-chat-send-retry-render.md`。

## YOU 头像右对齐（2026-09-13）

ChatPanel transcript 始终保留左右 28px 内边距。YOU 头像是用户行内 36px 的 flex
子项，已自行占位；显示头像时不再额外增加右侧 28px 留白。开关与头像存储不变。
浏览器夹具在 1280/800px 验证对称边距、头像贴齐行尾且无横向溢出，并完成截图目检。
真实 Tauri 窗口验收仍 open。

## 梦境广播隔离（2026-09-13）

ChatPanel 用 shared/api/realityMessageScope 的独立 stream 判定拒绝旧 Dream/活动动画；
拒绝的 start 不注册 msg_id，后续 delta/end 不修改现实气泡、加载态或通知。
此边界不依赖本机是否打开 Dream overlay。canonical 与历史路径不变。
实现、测试与实机 open 项见 dream-isolation-2026-09-13.md。

## 聊天交互修整（2026-09-11，partial）

最新覆盖见 ui-refinements-2026-09-11.md：ActivityWindow 不再由 AppRoot 全屏挂载，
改由 ChatWindow 主区域懒加载，不使用 ActivityRibbon。ChatPanel 在活动/群聊期间保持挂载。
DesignModHost 的 nativePage 与 DesignMountsSuspended 只调整局部视图，不改变 Host API。
Ribbon 支持活动/群聊选中和二次点击退出；图标区无滚动条，仍可滚动。
透明度作用于 Bubble 底色；TurnReasoningPanel 在 canonical ID 就绪前保持展开状态，
有界自动刷新，移除重读按钮。AppearancePreview 用隔离 token 绘制实时预览，Chat/Dream 共用。
偏好第 4 类为“测试”；Dream 色彩页提供共用主题选择，布局依旧隔离。

## Brief 244：回复间思考旁白（2026-09-11，partial）

ChatPanel 使用 reasoningAnchors 按 canonical turnId 标识每次回复，仅在第一个已完成
assistant 分段前渲染 TurnReasoningPanel；后续分段不会重复入口。旁白在聊天流中央，
浅底按钮“展开思考”默认收起，展开只显示“{角色名}的内心活动：”及按原顺序拼接的全部正文。
角色名订阅 activeCharacter，正文是纯文本，不展示任何模型/调用/来源/协议元数据。
ReasoningDisplaySettings 位于 PreferencesPanel 的角色与对话页，shared/reasoningDisplay.ts
通过 uiPreferences 持久化 chat.reasoningVisible（默认 true），关闭卸载旁白、停止新增查询。
缓存与在途请求仍按 turn_id、单会话隔离，失败和空结果可重试，不持久化思考正文。
显式历史 turn_id 能恢复入口；后端解析已实现，部署与真实恢复联调仍 open，详见 brief-244-reasoning.md。

## 偏好与视觉小说式舞台（2026-09-11，partial）

角色与对话页新增 `CurrentCharacterAvatar`，订阅当前角色和头像 revision，复用
`AvatarCropper` 裁为 256px PNG，经既有 `uploadCharacterAvatar` 保存；取消、角色切换
和卸载释放 object URL。读取忽略过期响应，上传锁定裁剪目标角色，失败保留裁剪供重试。
这是真正的角色头像；界面页 HER/YOU 是本地外观后备头像。

`ActivityAppearanceSettings` 与 `CurrentCharacterStatus` 使用 `SettingsSections.css`
统一横向行、控件宽度、只读值换行和标题操作栏。
自由合成 1.2 在单 WebView 内排布 Ribbon、主聊天舞台和可滚动信息卡；窄于 760px
将信息卡移到聊天下方。虚实连线与鼠标/键盘焦点响应不接管输入或拖动；使用 ResizeObserver
和被动 scroll listener，卸载全部释放。花园/日记保留完整官方错误/重试界面。
验证与 open 项见 `ui-polish-2026-09-11.md`。


## Brief 242：统一偏好与后端设置职责（2026-09-10，见权威文档）

后端设置归属、effective state 和管理面入口见
[`PresenceKit/docs/modules/autonomy/feature-control-settings-and-models.md`](https://github.com/cicikat/PresenceKit/blob/main/docs/modules/autonomy/feature-control-settings-and-models.md)。
本文件只描述 React/Tauri 的实际组件、状态和本地持久化；Desktop 设置边界与验收见
[`settings-control-audit.md`](../settings-control-audit.md)，跨仓映射见
[`PresenceKit/docs/contracts/three-repo/`](https://github.com/cicikat/PresenceKit/tree/main/docs/contracts/three-repo)。

Desktop 保留本地外观、截图同意、语音播放、陪玩现场控制和窗口状态；模型方案、角色模型/资源
绑定、思考、工具循环、段落兜底和后端权限由管理面提供。不要在本文件重复后端设置表或验收数字。


## 偏好 IA 与 ChatWindow controller（2026-07-30）

Chat 偏好仍是 modal；顶层分类为「常规、模型、能力与权限、界面、角色与对话、桌宠与互动、高级」。`preferencesInfoArchitecture.ts` 是供 tab bar 与纯逻辑测试使用的小型归类契约，不是动态设置 schema。

Activity 偏好只保留「外观」和「调试」。其日间 / 夜间主题继续以 `ThemePicker slot="day"` / `slot="night"` 复用 Chat 的全局 theme registry。`ComputerOperationSafetySettings` 位于 Chat「能力与权限」，保留 `get_meta_mode` / `patch_meta_mode`。`ChatWindow` 将外观、桌宠和导航状态分别委托给 `src/windows/chat/hooks/` 下的三个 controller hook。

本文档描述 `src/` 内当前 React/Tauri 前端实现。它记录的是实际代码状态，不是目标方案。

---
