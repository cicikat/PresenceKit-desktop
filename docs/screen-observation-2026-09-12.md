# 角色按需截图：Desktop 差异入口

跨仓协议、后端请求链、隐私边界和共同测试结论统一维护在后端报告：
[`PresenceKit/docs/modules/companion/screen-observation-2026-09-12.md`](https://github.com/cicikat/PresenceKit/blob/main/docs/modules/companion/screen-observation-2026-09-12.md)。

本仓只记录 Desktop 专属内容：

- Tauri/Rust 截图采集、授权开关和 IPC：查 [`frontend-structure.md`](frontend-structure.md) 与
  [`backend-integration.md`](backend-integration.md)。
- 客户端协议正文：查 [`protocol-v0.md`](protocol-v0.md)。
- 当前 Windows/真实 Tauri 验收状态：查 [`runtime-acceptance-matrix.md`](runtime-acceptance-matrix.md)
  和 [`known-issues.md`](known-issues.md)。

不要在本文件复制后端或手机端的 payload、TTL、观测字段和测试数字。
