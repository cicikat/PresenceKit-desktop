# PresenceKit Desktop — Session 自恢复与 Ribbon 布局修复工单

日期：2026-12-01
目标：独立于 T5 数据迁移的客户端缺陷修复；两项分别提交、验收。
审查基线：PresenceKit-desktop `b948a42afed11f1a0e45061f3082fbff77613f04`；PresenceKit `28e2c09e2257a69594e780bc4fac7e173a158a49`。施工前核对最新 main，避免覆盖并行改动。

## D1（P1）：Reality Session 生命周期与安全恢复

### 已确认的代码事实
- `src/shared/api/sessionScope.ts:30-57` 按连接和角色缓存 grant Promise；过期拒绝但不清除，创建失败的 Promise 也继续缓存。
- `src/shared/api/authGate.ts:37-88` 将多种错误统一为重开窗口提示；明确 `session_not_found` 也未使失效缓存进入恢复流程。
- 后端 `core/session_scope.py` 的 Session TTL 为 24 小时，grant 由进程内存保存。T4 最终验收文档已记录同角色后端重启后旧窗口发送得到 404，重开才能恢复。
- `sessionScope.test.ts`、`authGate.test.ts` 刻意锁定了原有的不自动换绑、不自动重放行为。修复需修改测试契约，而非绕过测试。
- 用户现象：桌面端运行一段时间后发送显示红叹号及“暂时无法连接当前角色。请重新打开聊天窗口后再试。”；手机仍可发送、桌面仍可收消息。本次现场触发原因未核实。

### 施工要求
1. 由既有 RealitySessions/authGate 单一所有者管理生命周期；不要新增第二套 Session 缓存、旁路接口、兼容协议或全局兜底。
2. 过期且尚未派发的新操作：在角色、owner、连接、domain 均符合既有授权约束时单飞建立新 grant；并发调用合并；旧异步结果不得覆盖新 generation。
3. 对服务端明确的 `session_not_found`，仅使对应旧 grant 失效（compare-and-invalidate）；不得使较新的绑定失效。可在同一身份下恢复绑定，后续新操作可继续。当前失败发送不自动重放，保留失败气泡/草稿并允许用户显式重试。
4. 初次绑定的暂时性网络失败不得永久缓存；下一次用户操作或受控恢复可重试。禁止无限自动循环、轮询风暴。401、403、角色撤权/不可用、scope mismatch 必须保留现有 fail-closed 和鉴权处理，不得自动换绑规避拒绝。
5. 发送结果不明（超时、断网、响应丢失）必须沿既有 request_id/receipt 契约核对，不得自动重发或用新 request_id 掩盖不确定状态。旧 grant 绑定的附件、语音、视频观察等不得静默转移到新 grant；按现有合同显式失效、重新准备或提示用户。
6. 旧角色/连接的在途响应、回执及媒体不得污染当前角色。检查 Rust invoke 及 HTTP 错误是否完整保留错误码，不能靠宽泛的 404 或字符串模糊匹配恢复。
7. UI 区分恢复中、暂时断网、权限失败、发送结果不明；恢复成功无需重开窗口；失败原因应可诊断。必要时提供显式“重新连接”操作，复用原所有者。
8. 加最小脱敏诊断：命令、时间、grant 代际、剩余 TTL、错误码、是否派发、恢复结果、WS 连接状态；禁止输出 token、完整 grant ID、消息正文或媒体。

### 验收
- 过期前后虚拟时钟测试；同一角色后端真实重启，保持窗口打开；第一次明确拒绝后下一条新消息可正常发送，旧消息不自动重复。
- 初次绑定暂时失败后恢复；同角色多并发仅一次绑定；旧 grant 晚到、角色 A/B 快速切换、连接切换；新绑定不会被迟到错误清除。
- 401/403/撤权/错误 owner/domain/连接仍拒绝；跨角色历史、语音、附件、产物隔离无回归。
- POST 成功但响应丢失、断网后恢复、显式重试、手机与桌面并用；无重复 turn、无跨角色写入；依据既有 receipt 合同验证。
- 更新原 T4 验收说明及相关协议测试，只修改实际变化，不恢复旧兼容入口。记录真实运行结果，不将单测通过冒充实机验收。

## D2（P2）：工具栏/侧栏滚动与布局稳定性

用户现象：空间充裕时下半部分偶发向上错一格，并出现难看的粗横线，手动滚动后恢复。尚无截图、DOM 尺寸和所用主题/布局信息，不能确认是最左 Ribbon 还是旁边内容栏。

候选入口：`src/windows/chat/components/Ribbon.tsx`、`src/shared/theme/globals.css`（`.chat-ribbon__scroll`、`.chat-ribbon__footer`）、`ChatWindow.tsx`、`Sidebar.tsx`、`LayoutHost.tsx` 及当前主题/布局覆盖。全局已有 border-box；不要误诊为缺少全局 box-sizing。工具栏全局 CSS 中滚动条先设 thin 后设 none，属于待核对样式归属，并非已证实根因。

1. 先复现并定位实际发生滚动/位移的节点。记录正常和异常时 root/header/footer 的 bounding rect、scrollTop、scrollHeight、clientHeight、activeElement、缩放、viewport 与可选按钮状态；定位粗横线的实际 DOM 或绘制来源。
2. 覆盖窗口 resize、最小化恢复、长时运行、焦点切换/键盘 Tab、主题/布局切换、玩耍模式开关、角色状态更新、显示器 DPI/缩放变化。若实际是内容侧栏，另查 SubFlow/SubStatus/SubDiary/SubGarden 的滚动所有权及内容更新。
3. 保持上方可滚动、底部按钮固定的现有意图（若用户指的是 Ribbon）。空间充裕时上方不得出现可滚动位移；空间不足才滚动，底部保持可见且可键盘访问。确定单一滚动所有者，必要时校正 flex/min-height/尺寸和分隔线不收缩；只在溢出消失且确有陈旧偏移时归零，避免每次轮询强制滚动。
4. 不允许仅隐藏粗线、全局 overflow:hidden、定时强制 scrollTop=0 或硬编码窗口像素高度遮盖根因；不要新增主题兼容层。收敛重复样式须确保设计 Mod 和布局覆盖仍符合合同。
5. 浏览器回归：足够高度时 scrollHeight/clientHeight（允许小数像素误差）、scrollTop、footer 位置稳定；窄窗滚动可用；放大后不残留滚动；各分隔线厚度正常；状态变化时无位移。真实 Tauri/WebView 在 Windows 下至少复验正常与异常触发条件，浏览器测试不能替代实机结果。

## 范围及交付
- D1、D2 独立提交/PR，优先 D1；不涉及 T5 数据迁移、历史重写、数据库备份机制变更或其他架构改造。
- 输出：根因证据、修改文件与行号、实际运行的测试命令与结果、尚未复现项、实机验收情况。若 D2 无法复现，先交付诊断证据，不做猜测性大改。

## D1 施工记录（2026-12-01，partial）

- 核对远端 main 仍为 b948a42；默认 TLS fetch 失败，单命令 schannel fetch 成功。
- 根因：RealitySessions 缓存已拒绝 Promise 及过期 grant，authGate 把明确失效一并转换为重开提示；并发连接查询还会误把同角色首次绑定的 generation 变化视为身份变化。
- 原所有者中增加过期续建、临时失败释放、owner 校验、compare-and-invalidate；分离身份与 grant 代际，迟到结果不更新当前绑定。冻结语音仍拒绝新代际，当前失败发送不重放。
- Rust open_reality_session 使用 no-proxy HTTP、whoami 能力发现与原签发入口；safe_http_error 仅保留明确 session_not_found 的精确 404 字符串。没有放宽 404 恢复范围，没有新增 IPC/REST/WS schema。
- 后端 core/session_scope.py 仍是 24h 进程内 grant；管理面无新配置/落盘状态/权限。手机 SessionScope、BackendClient 维持原冻结身份和不重放行为，本次未修改手机。原 request_id/receipt 与媒体授权合同不变。
- 诊断仅记录命令、时间、代际、TTL、HTTP 状态、是否派发与绑定/失效结果，不含 token、grant ID、正文或媒体。WS 关联状态及恢复中/断网独立视觉展示仍 open。
- 定向命令 `npm.cmd test -- src/shared/api/sessionScope.test.ts src/shared/api/authGate.test.ts`：21 tests PASS，覆盖过期边界/并发、临时失败、401/403、错 domain/角色/连接/owner、迟到绑定失败、精确失效、无自动重放、冻结媒体拒绝。全套及构建最终结果见后续交付记录。
- 真实后端重启、POST 成功响应丢失、断网、Windows/Tauri、手机桌面并用未运行，均 open；单测不代表这些场景通过。未操作生产服务、未部署或发布。

最终本地验证：`npm.cmd test` 122 files / 679 tests PASS；`npm.cmd run build` PASS（既有 chunk size 警告）。未改 Rust，未重跑 cargo check。

## D2 诊断记录（2026-12-01，open，无跨端影响）

- `node scripts/session-ribbon-browser.mjs`：实际 Ribbon + globals.css，headless Windows Edge，DPR=1，隔离页面，无真实后端/用户数据。
- 1000×900：scrollTop=0，scrollHeight/clientHeight=733/733，footer y=745，三条分隔线均 1px。
- 1000×430：滚动区 458/263，滚动后 scrollTop=195，footer y=275；键盘 Tab 可访问。两条上部分隔线被 flex 压为 0px，底部分隔线 1px，是相邻现象，不是所述粗线证据。
- 恢复 1000×900、关闭玩耍按钮后：733/733、scrollTop=0、footer y=745、分隔线 1px；页面错误为空。原始 rect、activeElement、viewport、DPR 在 ignored `.tmp/ribbon-layout-evidence.json`，可运行脚本重新生成。
- 未复现粗横线、宽裕高度下错位；没有猜测修改 Ribbon/CSS。真实主题/布局、内容侧栏、长时运行、最小化恢复、多显示器 DPI、Windows Tauri 均未覆盖，保持 open。

## D2 后续定位与修复（2026-12-01，current / 其余场景 observe）

- 用户补充：横杠是“进入梦境”按钮，移入鼠标或上滑迅速恢复。以下证据更新首轮未复现结论；上滑导致恢复的精确事件序列未单独定位，不推断为滚动缓存故障。
- 根因：DreamEntryButton 常驻 Ribbon，但它的全部 CSS 在 DreamTokens.css，而该文件仅由懒加载的 DreamWindow 导入。ChatWindow 的 onDreamIntent 在 pointerenter/focus/pointerdown 时预加载该模块，所以移入鼠标后样式才补齐。
- 红灯证据：`node scripts/dream-entry-browser.mjs` 在旧实现 EXIT 1；cold-before-intent 按钮 16×6px、内部图标 0×0px，after-hover-preload 变为 38×38px / 14×14px。截图中的横杠就是无样式原生 button 的边框；原始证据在 ignored `.tmp/dream-entry-before-{evidence.json,cold.png,warm.png}`。首轮只量滚动容器，漏掉了这个入口的冷加载尺寸。
- 修复：原样移动入口 CSS 及 reduced-motion 规则到 DreamEntryButton.css，由按钮组件直接导入。不提前加载完整梦境页面，不改变 Ribbon 滚动/布局、按钮尺寸或主题覆盖，不隐藏异常或定时归零。历史混合换行的 DreamTokens.css 仅删改目标片段，未整文件归一化。
- 绿灯：同一脚本中冷加载、悬停预加载、430px 窄窗滚动、恢复900px、键盘焦点、激活、玩耍按钮变化、celadon-tea/presence-glass 主题、减少动态效果、冷刷新均保持 38×38px / 14×14px；cold-before-intent 不请求 DreamWindow/DreamTokens。宽裕时 scrollTop=0、footer y=745 稳定。证据 `.tmp/dream-entry-evidence.json` 与截图可重复生成。
- 相邻回归 `node scripts/session-ribbon-browser.mjs` PASS。`npm.cmd run build` PASS（既有 chunk size 警告）；产物中入口规则随 AppRoot CSS 加载，DreamWindow CSS 不再持有入口规则。
- Windows 原生：用 computer-use 检查已运行的真实 Tauri 开发窗口（localhost:1420），初始可见正常圆形入口；Ctrl+R 后不触碰入口，页面恢复时入口仍正常；在入口区域上滑后保持正常。没有发送聊天、进入梦境或修改生产配置。仅证明本次开发窗口刷新/上滑，不能替代正式安装包、长时运行、最小化恢复、多显示器 DPI 或真实入梦业务验收。
- 纯 CSS 归属修复，无新增设置/落盘/IPC/REST/WS、权限或跨端影响；并行 Rust/Session 测试改动未纳入此单。
