# contracts — 本仓契约

跨模块/本端对外的现行契约。同一契约只在这里有一份权威版，其他位置只留指针；与后端重复的接口契约以后端 `PresenceKit/docs/contracts/` 为唯一权威，本目录不复制后端接口目录。

| 文档 | 内容 |
|---|---|
| [character-package-contract.md](character-package-contract.md) | `.ptchar` 角色包格式契约 v1（CA-01） |
| [chat-correlation.md](chat-correlation.md) | ChatPanel HTTP/WS 回复对账契约（v0.1） |
| [tv-screen-contract.md](tv-screen-contract.md) | TV screen sidecar 数据契约 v1 |

桌面 wire 协议（v0.1 冻结版）的唯一权威是 [docs/protocol-v0.md](../protocol-v0.md)（后端多篇契约按此路径引用，故不迁入本目录）。
