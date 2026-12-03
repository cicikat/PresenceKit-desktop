# Desktop 测试矩阵

| 领域                      | 主要自动化                                                                                                                                                            | 覆盖与真实窗口/设备补充验收                                                               |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Chat 发送/恢复/重试       | `src/windows/chat/chatTimer.test.ts`、`chatReconciliation.test.ts`、`chatReplyFallbacks.test.ts`、`src/shared/api/conversation.test.ts`                               | timer 对账、迟到响应、重试和 turn scope；打包应用连接真实服务端、跨窗口与重启恢复仍需验收 |
| Group Chat / Dream        | `src/windows/dream/groupDreamRouting.test.ts`、`groupRoundRecovery.test.ts`、`dreamCloseTransition.test.ts`、`dreamWakeTransition.test.ts`、`replaySelection.test.ts` | round 恢复、角色路由、退梦及回放代际；真实窗口关闭和弱网恢复仍需验收                      |
| 多窗口 / UI 偏好          | `src/shared/windowCoordinator.test.ts`、`src/shared/ui/deferredModule.test.ts`                                                                                        | 窗口协调与懒加载模块生命周期；Tauri 多 WebView IPC、重启持久化仍需验收                    |
| Live2D / Pixi             | `src/shared/live2d/layout.test.ts`、`stageControls.test.ts`、`motionAdapter.test.ts`、`backgroundAssets.test.ts`                                                      | 布局、控制注册、适配和资源源；Cubism runtime、GPU、DPI/多屏与失败卸载仍需真机/桌面验收    |
| Design Mod / Satellite    | `src/shared/design-mod/lifecycle.test.ts`、`satellite.test.ts`、`snapshotTransport.test.ts`、`coordinator.test.ts`                                                    | runtime 清理、代际/快照边界；多屏、窗口 owner 和透明呈现仍需桌面验收                      |
| Device File Agent / Diary | `src-tauri/src/device_file_agent/tests.rs`、`src/shared/api/diary-sync.test.ts`                                                                                       | 文件代理 Rust 回归与前端同步行为；Rust 平台权限、持久化与真实后端仍需验收                 |

## 本轮验证记录（2026-12-03）

- `npm run build`：通过；Vite 提示有约 951.67 kB 的大 chunk 警告。
- Vitest 全量：129 个文件通过、2 个跳过；731 项通过、10 项跳过。
- TypeScript `strict: true` 类型检查、结构门禁、功能地图（10 条关键功能）、命名检查均通过。
- 差分 ESLint 门禁扫描 54 个变更源文件，通过且无新增诊断；全量 `npm run lint` 仍有 583 项存量问题（519 errors、64 warnings），不能称全仓 lint 通过。
- Rust library tests：118 项通过、1 项忽略；device-file 子集 7/7 通过。目标 Rust 文件 `rustfmt --check` 通过；全仓 `cargo fmt --all -- --check` 仍被大量未修改的存量格式差异阻断。
- GitHub Actions run [47080017934](https://github.com/cicikat/PresenceKit-desktop/actions/runs/47080017934)，提交 `50ba2fc7010fd8f116584d76b47b5669d9e2576b`：`frontend`、`rust (windows-latest)`、`rust (macos-15)` 均成功，浏览器验收通过。
- 全量本地 `cargo clippy` 与真实 Tauri 多窗口验收未完成；目标模块拆分未更改文件行数上限。`DesignModHost.tsx` 仍为 715 行，owner-heavy 文件的剩余收敛见[架构债务审计](../architecture/frontend-debt-audit.md)。

## CI 门禁与 Branch Protection

`.github/workflows/ci.yml` 的 push 触发包括 `main` 与 `feature/**`，PR 目标为 `main`。当前 CI 覆盖差分 ESLint/格式、结构、功能地图、命名、TypeScript、Vitest、Vite build，以及 Windows/macOS Rust 矩阵；浏览器验收纳入前端 job。本轮未声称完整真实 Tauri 多窗口测试通过。

已在 `main` 配置并通过 GitHub API 回读验证 Required Status Checks：`frontend`、`rust (windows-latest)`、`rust (macos-15)`。要求分支最新（strict），管理员强制执行；没有额外设置 PR review 数量或推送限制。代码仅推送至 `feature/frontend-hardening`，未推送 `main`、未合并或强推。
