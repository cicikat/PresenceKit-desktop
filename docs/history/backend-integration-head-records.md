# docs/backend-integration.md 头部施工/验收记录（归档）

> 2026-12-02 文档轻修：以下内容原位于 `docs/backend-integration.md` 的现行正文标题之前，整段移入此处保留；现行正文见 [docs/backend-integration.md](../backend-integration.md)。移入时仅相对链接目标加了 `../` 前缀以保持可达，正文文字逐字未改。

---

## T5-ID 角色身份（2026-12-01）

后端是角色语法与存在性的权威，Session 的 char_id 保留 exact Unicode ID；owner、
session/request opaque ID、grant 生命周期和重放/撤权规则保持。日记目录绑定移除
ASCII-only 过滤，只保留 IPC 空值/长度/原字节边界；computer-use 长度上限对齐
128 UTF-8 bytes。没有客户端别名、拼音化、归一化或新的身份缓存。

Rust 日记配置序列化/URI query 往返与 TypeScript A→B→A 回归覆盖中文、组合字符和
带点 ID，返回不匹配角色的 grant 仍拒绝。后端拒绝首尾空白、路径/设备/共享命名空间
冲突及等价 ID，wire schema 不变。客户端未改绑定的本地日记目录，也未迁移/清空
用户 manifest；单元测试只使用合成配置。未生产部署、发布或代替原生窗口/设备验收。

本机全量前端 680 passed；Rust 117 passed、4 个既有 ignored；production build 通过。
后端/桌面/手机当前精确 SHA 的协议组合验证另行记录，不沿用旧协议矩阵结论。

## T4 Reality Session 接入（2026-11-24，partial）

T4.1（2026-11-27）：录音开始捕获现有 RealitySessions 的 grant/epoch；单次与连续录音
均带冻结身份，缓存提交核验角色、连接、授权、Session 和请求先后。A→B→A、迟到/逆序返回
不会写入当前语音回执。连续通话各分段携带本地 scope，发送前拒绝异 scope 的分段。
配置保存通过原生事件通知所有 WebView，避免另一窗口保留连接变更前的工作。
没有新增后端 HTTP 字段、设置或持久数据；三仓回执、request_id、共享 poll/ACK 保持原合同。
旧实现三项失败已复现；测试和构建记录随交付保留，真实语音/UI 验收单列，不等于正式发布。

共享 `invokeGated` 为 Reality 相关聊天、上传、转写、wake、历史、思考、产物和摄像头命令
发现能力并绑定 grant；Rust IPC 接收 `sessionId` 与不透明 `connectionKey`，实际 HTTP
携带 `X-Presence-Session`，连接变化时拒绝旧 grant。凭据不进入 grant 或前端连接标识。
缓存按角色及连接区分。2026-12-01：尚未派发的新操作在过期后单飞续建；临时绑定失败不永久缓存。
Rust 明确返回 `HTTP 404: session_not_found` 时 compare-and-invalidate 对应旧代际，下一次新操作重新绑定；
当前操作不重放。401/403、角色撤权与 scope 不匹配仍拒绝；新 grant 必须保持原 owner。
冻结的媒体 scope 不迁移；未知 POST 结果继续原 request_id/receipt 对账，不因恢复换 ID 自动发送。
明确未准入的发送标记未执行，并显示自然语言提示；原持久聊天回执继续使用。

本地定向测试、前端构建和 Rust 构建通过，隔离真实模型对话可见。
2026-11-26 已用同一运行时代码的真实 Tauri 窗口补齐：合成 A 历史、思考、产物预览与下载，
下载 PNG 哈希匹配；切换 B 后 A 内容消失，并以实际 B grant 核对 A 产物 404、媒体 410、
显式 A 历史 403、A 思考 available=false。后端重启后旧 Session 404，界面提示重开；
重新开窗建立新 grant 并恢复历史。断网恢复只有回执 GET，没有聊天 POST 自动重发。
资料为隔离 fixture，通过正式 capture/artifact/reasoning 存储入口预置，不是本轮模型生成。
后端必须与已接入客户端配套升级，旧无 Session 客户端不兼容。完整记录在相邻后端
`docs/refactors/t4-02-final-acceptance.md`。PR #14 已合并，后端媒体补丁 #41 已合并；
本轮文档同步不改变协议或运行时，无新增设置。手机真机 NOT RUN、独立审查未记录，整体仍 partial；未部署/正式发布。

桌面本地文件 Agent 通过 `POST /device-file-agent/poll`、`POST /device-file-agent/result` 使用桌面 scoped token。独立于 GUI Computer Use。命令绑定 workspace 与 grant revision，写回执断线后按原身份续传。主窗口 IPC `device_file_unrestricted` 控制按连接绑定、默认关闭的全盘文本授权及其读写权限。该授权允许模型临时处理任务所需的绝对路径和摘录。

> 2026-10-25：情绪 v3 保留明确表达 ABI；avatar 来源校验及验收边界见 [情绪接入合同](../affective-engine-integration.md)。

## 引用精确锚点（F6）

角色头像启动恢复见 [avatar-startup-recovery.md](../avatar-startup-recovery.md)：ChatWindow 在
WS connected 后重读 prompt-assets 与角色头像；既有 IPC/REST 字段、scope 和落盘结构不变。

280 长文档：现有 `/upload/ingest`、Bearer/chat scope 和 media_refs 不变。后端保存 TXT/MD/DOCX 完整解析正文，角色可分页回读并用分块概要/进度接续。422 的既有 `{code,message}` 新增 `document_text_too_large`（解析正文超过50万字符）与 `document_archive_failed`；不把保存失败当成功。旧 DOC 请转换为 DOCX。桌面无新设置/工具权限/消息协议，真实上传与模型效果仍 observe。

桌面/手机 reply_to 新增可选 message_id，由已绑定 turn_id 与 user/assistant 作者组成。后端核验作者、原文和完整带时区时间；旧 text+ts 标为未经核验，不能精确展开。角色工具 read_message_context 可查上/下最多10条保留现实消息；遗忘、跨角色或不存在的锚点不可用。分段气泡引用整条原始消息。构建/回归不代表真实设备或模型验收。
