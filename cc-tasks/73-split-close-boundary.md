# 73 拆分收口边界补漏

- [x] 禁止 shared/windows 导入 features；将现有梦境按钮和 token 样式移入 shared，保持行为与样式不变。
- [x] structure、TypeScript、生产构建通过；梦境/语音 7 文件 24 项测试通过；隔离 fixture 的 6 种反向引用均拒绝，合法 features 组合与恢复通过。
- [ ] 真实 Tauri 完整正文、拖拽上传和语音交互验收（open；静态验证不能替代）。

无跨端影响；只调整桌面内部依赖方向。配套后端拆分收口漏洞修补工单（2026-12-04）。
