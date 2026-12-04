# PresenceKit-desktop 文档索引

> 结构规则见 [STRUCTURE.md](STRUCTURE.md)：按「模块归属 × 生命周期」组织，现行文档只进 modules/contracts/user-guides 与 docs 根入口层。

## 入口级（docs 根）

| 文档 | 内容 |
|---|---|
| [backend-integration.md](backend-integration.md) | 后端接口的本端接入：调用点、本地配置、IPC、错误与 fallback 语义（接口契约正文以后端为准） |
| [protocol-v0.md](protocol-v0.md) | 桌面 wire 协议 v0.1（冻结版）唯一权威：WS 消息全集、action allowlist、HTTP/WS 对账 |
| [frontend-structure.md](frontend-structure.md) | 前端结构指南：窗口、组件、状态所有权 |
| [known-issues.md](known-issues.md) | 已知问题与技术债（活文档，只记可证未解决条目） |
| [character-performance-baseline.md](character-performance-baseline.md) | 角色性能基线（CA-00，partial；匿名结构夹具基线） |
| [STRUCTURE.md](STRUCTURE.md) | 本仓文档结构规则 |

## 契约（contracts/）

见 [contracts/README.md](contracts/README.md)：角色包格式、回复对账、TV screen 数据契约。

## 模块（modules/）

| 模块 | 文档包 |
|---|---|
| avatar（角色表现与 Live2D） | [modules/avatar/README.md](modules/avatar/README.md) |
| room（视频通话房间） | [modules/room/README.md](modules/room/README.md) |
| dream（梦境） | [modules/dream/README.md](modules/dream/README.md) |
| pet（桌宠窗口） | [modules/pet/README.md](modules/pet/README.md) |
| design-mod（Design Mod / 主题 / 布局） | [modules/design-mod/README.md](modules/design-mod/README.md) |
| companion（记忆与情绪·本端边界） | [modules/companion/README.md](modules/companion/README.md) |
| chat（聊天） | [modules/chat/README.md](modules/chat/README.md) |
| quality（测试与验收） | [modules/quality/README.md](modules/quality/README.md) |

## 使用者指南（user-guides/）

| 文档 | 内容 |
|---|---|
| [user-guides/live2d-model-import-guide.md](user-guides/live2d-model-import-guide.md) | Live2D 模型导入指南 |
| [user-guides/room-model-import-guide.md](user-guides/room-model-import-guide.md) | Room 模型导入指南 |

## 仓根入口

`AGENTS.md`（施工入口）、`ARCHITECTURE.md`（当前架构总览）、`README.md` / `README.zh-CN.md`（门面）、`CLAUDE.md`（协作约定镜像）。
