# Playwright Extension｜连接故障排查

## 1. 错误含义

扩展连接页显示 **Failed to connect to MCP relay: Connection timeout**，表示扩展尚未与 Playwright MCP 本地 WebSocket relay 建立会话。此时尚未进入目标页签选择及 Allow 授权步骤；不要误判为 ERP 登录失效，也不要反复点击 Allow。

## 2. 最小诊断

只核对连接层信息，不读取 Cookie、Token、业务页面正文：

1. 检查实际 Playwright MCP 进程是否存活、是否带 --extension。
2. 检查 relay 实际监听地址和端口；记录 IPv4/IPv6 loopback 是否可达。
3. 只提取 connect.html 查询参数中 mcpRelayUrl 的协议、主机和端口；必须剔除路径 UUID、token、client 参数，不输出完整 URL。
4. 区分 relay 未启动、地址族不匹配、连接页过期、扩展未安装/未启用、协议版本不匹配。

## 3. IPv4/IPv6 地址族不匹配

如果 relay 仅监听 ::1，而扩展所在浏览器无法访问该 IPv6 loopback，连接页会出现上述超时。Playwright 上游 issue #41180 记录了相同错误：生成的 relay URL 使用 ws://[::1]:<port>/... 时连接超时；设置 NODE_OPTIONS=--dns-result-order=ipv4first 后生成 ws://127.0.0.1:<port>/... 并成功连接。该 issue 的复现环境是 WSL2 到 Windows Edge；在其他环境中必须先用实际监听地址和连接结果确认，不可直接宣称根因相同。

DSH MCP Manager 的 stdio server 配置支持 env 字段（官方文档：packages/mcp/mcp-manager/README.md），可在对应 Playwright server 条目下设置：

    env:
      NODE_OPTIONS: "--dns-result-order=ipv4first"

变更后必须重启 DSH/MCP，使子进程继承新环境；旧 connect.html URL 对应旧 relay，应使用重启后新生成的连接页。随后核验新 relay 是否监听 127.0.0.1、连接页是否能加载页签授权列表。

## 4. 授权步骤

只有当连接页成功连接 relay 并显示 client 请求及页签列表后，才由用户选择目标页签并点击 Allow。连接页仍显示 relay timeout 时，不应要求用户尝试 Allow。


仅在本次确实使用扩展且已获授权时排查；历史配置尝试不证明当前连接成功。
