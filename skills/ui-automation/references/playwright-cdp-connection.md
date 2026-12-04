# Playwright｜连接现有 Chrome（CDP）

本文件仅说明已授权 Chrome 的连接方式。执行器选择与会话生命周期以 [长生命周期执行与复用](long-lived-execution.md) 为准；不因 CDP 可连接就获得浏览器级数据或其他页签访问授权。

## 连接

- 按当前已安装 Playwright 的实际支持情况使用 Chrome channel：`chromium.connectOverCDP('chrome')`；选用 Playwright MCP 时可按其实际 Schema 使用 `--cdp-endpoint=chrome`，不为连接失败自动切换 HTTP endpoint 或扩展。
- 用户在 `chrome://inspect/#remote-debugging` 确认远程调试设置并人工批准 Chrome 原生授权。授权可能随新调试会话再次出现，不自动点击授权。
- 只检查调试元数据存在性、端口监听与连接状态，不读取或输出完整 WebSocket 路径、认证材料或业务数据。
- 整个任务使用同一长生命周期执行器；首次匹配失败留在原会话定向核对，不为每个操作重新连接。

## 目标绑定与失败处理

- 按用户授权的环境、origin（已知时）、可见身份和中性应用标记唯一识别目标 Page；不要求目标模块预先打开，不用活动页签/第一项/域名颜色单独判定。
- 异步筛选使用 for...of 或显式等待，不使用 Array.find(async ...)。
- 连接失效、目标缺失/歧义、身份不符、目标权限拒绝分别报告；不得以连接故障推断业务 FAIL。初始 403 仅在本次用户明确说明允许时按导航规则尝试目标模块。
- 不自动登录、切换账号、激活其他页签或关闭外部 Chrome。只在任务结束时断开本任务连接并核对回执。
- Extension relay 为可选备用连接方式；仅获准且确需使用时按 [扩展排查](playwright-extension-troubleshooting.md) 定向处理，不因主路径失败自动回退。

参考：https://playwright.dev/mcp/configuration/browser-extension 。Chrome 授权说明：https://developer.chrome.com/blog/chrome-devtools-mcp-debug-your-browser-session 。

历史连接成功不等于当前版本断开、办公互不干扰或业务执行验收通过。
