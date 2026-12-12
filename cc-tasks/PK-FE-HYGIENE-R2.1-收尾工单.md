# PK-FE-HYGIENE-R2.1 --- 三端收尾工单

-   日期：2026-12-06
-   仓库：`cicikat/PresenceKit-desktop`、`cicikat/PresenceKit-mobile`、`cicikat/PresenceKit`
-   建议分支：`codex/pk-fe-hygiene-r2.1-closeout`
-   性质：最小修复与 CI 验收，不是新一轮架构重构

## 目标

R2 已分别合并到三个仓库。Desktop 当前对应 CI 全绿；Mobile
有生命周期测试接口错误及 Flutter 验证阻断项；Admin
有静态资源版本不一致，且 Loader 行为测试没有接入 CI。

本工单只修复这些收尾问题，恢复真实测试能力，并区分本轮回归与历史债务。

## 全局约束

1.  开始前记录三个仓库当前 `main` SHA、工作区状态及 R2 合并状态。
2.  不改变 UI、交互、业务行为、API 契约、数据和配置。
3.  不继续拆分已通过的 Desktop 群聊组件；不做顺手重构。
4.  不得通过跳过测试、删断言、放宽全局阈值或屏蔽 lint 制造绿色 CI。
5.  对每个失败记录复现命令、错误位置、基线对比、归因和修复。
6.  三个仓库分别提交、分别验证。不得直接向 `main` 强推。

------------------------------------------------------------------------

## A. Desktop

仓库：<https://github.com/cicikat/PresenceKit-desktop>

PR：[#52](https://github.com/cicikat/PresenceKit-desktop/pull/52)

审计时 PR #52 对应 CI 已通过，群聊职责拆分、纯逻辑抽离和测试覆盖达到 R2
目标。

-   [ ] 记录当前 `main` SHA，确认 PR #52 的改动仍在主线。
-   [ ] 确认 PR #52 对应 CI
    状态；若当前主线有后续失败，只报告与本工单相关的变化。
-   [ ] 不修改 Desktop 源码。只有发现可复现、明确由 R2
    引入且尚未修复的回归时，才允许提交最小修复。

**验收：** 无新回归则标记 `NO-CHANGE / ACCEPTED`，不创建无意义的收尾
PR。

------------------------------------------------------------------------

## B. Mobile

仓库：<https://github.com/cicikat/PresenceKit-mobile>

PR：[#38](https://github.com/cicikat/PresenceKit-mobile/pull/38)

### B1. 修复生命周期测试 Fake

文件：`test/shell_route_view_lifecycle_test.dart`

真实接口是方法：

``` dart
String requireAdminToken();
```

Fake 当前错误地实现成 getter：

``` dart
String Function() get requireAdminToken => () => 'test-token';
```

改为：

``` dart
@override
String requireAdminToken() => 'test-token';
```

-   [ ] 检查 Fake 的其他成员是否也符合真实接口。
-   [ ] 不为迁就 Fake 而修改生产接口。
-   [ ] 保留懒创建、复用、释放、幂等释放、释放后重新创建等生命周期断言。

### B2. 清理拆分后静态问题

-   [ ] 检查 `lib/pages/shell/shell_host.dart`，删除确认未使用的
    `../../models/screen_context.dart` import。
-   [ ] `lib/widgets/theme_sheet_parts.dart` 中公开 Widget 构造函数补充
    `super.key`。
-   [ ] 修复本轮拆分引入的 dangling library doc comment 等 lint。
-   [ ] 不改变 Widget 外观、参数语义或主题行为。

### B3. 修复 Flutter 验证阻断项

审计发现 `lib/services/api/backend_transport.dart:123` 有
`List<String>?` 与 `String?` 类型不匹配，阻断
`flutter analyze`，导致后续 Flutter
测试无法完整执行。该问题此前已存在，需先与 R2 前基线核实。

-   [ ] 对比 R2 前提交，确认错误是否为历史问题。
-   [ ] 检查字段协议、上游数据和下游调用者，按真实语义做最小类型修复。
-   [ ]
    若字段本来是多值，保留多值语义并修正错误的下游类型；若协议要求单值，明确选择规则并保持兼容。
-   [ ] 不得仅用 `.toString()`
    将列表转成字符串来绕过类型检查，除非协议明确要求且有测试证明。
-   [ ] 增加或修正该类型边界的针对性测试。
-   [ ] 在提交说明中标明这是历史阻断项，不归因于 R2。

### B4. 修复结构门禁历史基线不一致

审计时测得：

  -----------------------------------------------------------------------------------------
  文件                                                实际行数                 当前门禁记录
  ---------------------------------- ------------------------- ----------------------------
  `lib/widgets/chat/composer.dart`                         690   未设精确历史上限，通用上限
                                                                                        650

  `lib/widgets/chat_widgets.dart`                           12                  当前记录 10
  -----------------------------------------------------------------------------------------

-   [ ] 对比 R2 前基线，确认这两个文件属于既有债务，而非本轮新增膨胀。
-   [ ]
    若确认是历史债务，在结构门禁中为这两个文件分别设置**精确文件级冻结上限**（按当前实测行数），注明只允许缩小、不允许增长。
-   [ ] 不放宽全局 650 行上限，不新增目录级宽泛豁免。
-   [ ] 若基线对比证明不是历史问题，则修复实际超限，不得以豁免掩盖。
-   [ ] 本工单不要求为了行数目标重构
    Composer；若需要拆分，另立专项工单。

### B5. 验证

``` bash
flutter analyze
flutter test
```

-   [ ] `flutter analyze` 通过。
-   [ ] `flutter test` 全量通过，包含生命周期测试和结构门禁。
-   [ ] 重新运行仓库 CI 中的 Android 构建 / instrumented Job。
-   [ ] 环境限制导致无法执行的项目必须标记 `NOT RUN`，不能写成 PASS。

------------------------------------------------------------------------

## C. Admin

仓库：<https://github.com/cicikat/PresenceKit>

PR：[#142](https://github.com/cicikat/PresenceKit/pull/142)

### C1. 同步静态资源版本

`admin/static/js/core.js` 当前定义：

``` javascript
const ADMIN_UI_FRAGMENT_VERSION = 'fe-hygiene-r2-s5';
```

审计发现 `admin/static/index.html` 中以下资源仍使用旧版本
`admin-topbar-font-v2`：

-   `/static/i18n.js`

-   `/static/js/admin-page-registry.js`

-   `/static/js/sandbox-tasks.js`

-   [ ] 将上述资源版本参数同步为 `fe-hygiene-r2-s5`。

-   [ ] 检查 `assert_admin_fragment_version_consistent()`
    涉及的资源清单，确认无其他相关遗漏。

-   [ ] 不全局替换无关资源的版本号，不删除缓存版本参数。

### C2. 将 Loader 测试接入 CI

测试文件：`tests/admin_users_loader_check.cjs`

该测试覆盖缓存复用、在途请求去重、force
refresh、失败重试。审计时文件存在，但 `.github/workflows/tests.yml`
没有执行它。

在合适的 architecture Job 中加入：

``` bash
node tests/admin_users_loader_check.cjs
```

-   [ ] 确保该命令在 CI 中真实执行，断言失败会使 Job 失败。
-   [ ] 保留现有 `admin_architecture_gate.cjs` 和浏览器契约测试。

### C3. 验证

``` bash
node tests/admin_users_loader_check.cjs
node tests/admin_architecture_gate.cjs
python -m pytest -q tests/test_sandbox_observability_ui.py
```

随后运行仓库现有 CI 全部 Job。

-   [ ] Loader 测试通过且有 CI 执行记录。
-   [ ] 架构门禁、资源版本测试、浏览器契约测试通过。
-   [ ] Offline Evals 保持通过。
-   [ ] 全量 pytest 的失败项逐一分类；只有经 R2 前基线复现的失败才能标记
    `PRE-EXISTING`。
-   [ ] 本轮新增失败必须清零。不得把所有失败笼统归为历史问题。

------------------------------------------------------------------------

## D. 跨仓库验收

  ----------------------------------------------------------------------------------------------------------------
  仓库                                必须满足
  ----------------------------------- ----------------------------------------------------------------------------
  Desktop                             R2 既有 CI 保持通过；无新回归；无不必要源码改动

  Mobile                              analyze、全量 Flutter tests、Android 对应 Job 通过

  Admin                               Loader
                                      测试、架构门禁、资源版本测试、浏览器契约测试通过；全量测试失败项有基线证据
  ----------------------------------------------------------------------------------------------------------------

每个仓库分别提交，保留独立 diff 和 CI 链接。

## E. Agent 最终报告格式

``` text
PK-FE-HYGIENE-R2.1 收尾报告

1. 仓库与提交
- Desktop：起始 SHA / 最终 SHA
- Mobile：起始 SHA / 最终 SHA
- Admin：起始 SHA / 最终 SHA

2. 修复内容
- Mobile：Fake 接口、静态问题、类型阻断项、结构门禁基线
- Admin：资源版本、Loader 测试 CI 接入
- Desktop：NO-CHANGE 或具体回归修复

3. 测试证据
- Desktop CI
- Mobile flutter analyze
- Mobile flutter test
- Mobile Android Job
- Admin Loader test
- Admin architecture gate
- Admin 资源版本测试
- Admin browser contract
- Admin full pytest
- Offline Evals

4. 遗留问题
逐项列出问题、是否由 R2 引入、基线证据、当前影响和后续处理建议。

5. 最终结论
PASS / PARTIAL / BLOCKED
是否建议关闭 PK-FE-HYGIENE-R2
仍需阻止验收的问题
```

## F. 关闭条件

只有同时满足以下条件，才允许关闭 R2：

1.  Desktop 既有成果保持通过。
2.  Mobile 新增测试和静态问题修复，Flutter 验证真实通过。
3.  Admin 资源版本修复，Loader 测试已接入 CI 并真实执行。
4.  本轮新增失败清零。
5.  历史遗留失败有可复核的基线证据和明确记录。
6.  没有通过跳过测试、放宽全局门禁或删除断言掩盖问题。

若仍有环境限制或无法归因的失败，结论必须为 `PARTIAL` 或
`BLOCKED`，不能强行关闭。

**本工单完成后，停止 PK-FE-HYGIENE-R2 相关扩张性重构。** Composer
等历史债务如需进一步拆分，另立专项工单。
