# docs/modules/companion/memory.md — 记忆与潜意识 UI 边界

本文记录 本仓 内与记忆、潜意识状态、hidden state 观察相关的前端边界。后端记忆系统本体仍以 `PresenceKit` 仓库（通常与本仓库同级）为准。

---

## Phase 4.5 潜意识状态面板

Phase 4.5 的 User Hidden State Debug UI 已从 debug-only 入口提升为单用户可访问的「潜意识」状态面板。

入口：

- Dream 窗口左侧 Ribbon 的「潜意识」按钮。
- Dream Sidebar tab key：`subconscious`。
- 组件：`src/windows/dream/components/SubHiddenStatePanel.tsx`，由 `src/windows/dream/DreamWindow.tsx` 挂载。

数据路径：

```text
DreamWindow subconscious tab
  → SubHiddenStatePanel
  → loadHiddenStateDebug()
  → Tauri load_hidden_state_debug
  → GET /debug/user-hidden-state
```

开发者字段显隐：

- `load_hidden_state_debug` 会只读参考 `GET /dream/settings`。
- 当 `display.physiological_arousal === true` 时，面板显示 sensitivity / touch_need / schema / decay 等更细信息。
- 该开关与 Dream 状态页「隐藏状态 · 生理唤醒」共用同一 display flag。

---

## 常态展示字段

开发者模式关闭时，面板常态展示：

| 字段 | UI 文案 |
|---|---|
| `embodied_ease` | 身体放松度 |
| `body_memory` | 身体记忆线索 |
| `dream_snapshot` | 梦境读取到的状态 |
| `last_update_source` | 最近来源 |

`body_memory` 为空时显示「暂无身体记忆线索」。

---

## 只读约束

潜意识面板只读：

- 不提供编辑按钮。
- 不提供滑块或手动保存。
- 不提供 reset。
- 不调用 hidden state 写接口。
- 不直接调用 integrator。
- 不直接调用 `save_hidden_state`。
- 不直接修改 JSON。

本轮没有新增写接口。Hidden state raw 数值、source 和 dream snapshot bucket 只显示在 UI 中，不注入 Reality prompt、Dream prompt、memory，也不新增 Phase 7 afterglow soft hint。

## 私密空间的记忆概括与今天动向

- 共同记忆通过 shared/api/privateSpace.ts 读取后端中期摘要及情景记忆概括，仅保留摘要、发生时间及稳定引用。日记 feeling、角色情绪和焦点时间线不再作为记忆条目来源。
- 正式「今天的动向」读取后端今日事件投影，呈现标题、短描述、时间与日记/作品/空间来源；不读旧 FlowPresenter 的情绪/焦点台账。Design Mod 表面 ID 保留，旧 presenter API 未移除。
- 两种读取均冻结 Reality grant 的 owner、角色与连接代际；切角色、连接变更、重连及可见性恢复会重读，过期响应不得进入新视图。无数据、未部署和读取失败不退回情绪接口。
- 一句话便签只摘取真实日记首句，上限 90 字；记忆计数与日记计数各用自己的数据源。
- 封面为桌面本地外观：点击横幅选择图片，6:1 手动定位/缩放，确认生成 1800×300 PNG；取消不写盘，保存失败保留原图。沿用 avatars 目录与 avatars.json 的独立 private_cover 槽，不改角色头像、聊天背景或 Dream 背景。重启由 AvatarStore 回读，固定渐变遮罩只参与绘制，不烘焙进照片。
- 后端契约以 PresenceKit 仓库 docs/contracts/three-repo/desktop-v5-studio-and-capabilities.md 为准。手机当前未消费这两块桌面视图，没有新增移动端控制项或权限。
