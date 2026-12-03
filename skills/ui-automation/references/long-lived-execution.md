# UI 自动化｜长生命周期执行与复用

## 1. 默认流程

用户明确要求 UI 自动化或能力验证时，按 SKILL、execution-contract、real-environment-preflight 先确认任务与授权。优先复用当前执行环境已有、已获准的长生命周期 Playwright 执行器；同一批次仅绑定一个目标 Page，不以每个操作新建连接。不重复技术探索；只有能力缺失、连接失效或运行环境改变才定向排查。执行器不是业务规则，其他 Agent 可用等效工具，不要求安装某一 Agent。

GPT 环境优先使用现有 WebCodex 长生命周期 Node.js 执行通道；DSH Playwright MCP 是可选执行器，不是前置依赖。该选择不扩大浏览器权限，不以备用通道绕过工具或数据限制。

## 2. WebCodex 可选适配

本适配只用于当前环境实际提供这些工具时，普通 Skill 不依赖专有工具名。按运行时 Schema 获取 Project 与 Session 的真实引用；不要硬编码历史 Job、PID、路径或连接地址。

1. 已有 Job：用 observe_jobs 核对存活和上一条回执，确认仍属于该任务及授权页面后续用；不要重复启动。没有可复用 Job 时，用 run_process（executable=node，interactive=true，明确有限 timeout_secs）启动一次任务级 Node 进程。优先使用工程内已验证 JS，Playwright 依赖按环境解析；上一轮本机 CLI 附带的 playwright-core 可用，不等于所有机器均已安装。
2. Node 进程在合规授权的浏览器通道内仅初始化一次 Browser/Context/Page，并保留引用。禁止逐步骤 connectOverCDP、强制激活窗口、自动登录、自动批准调试提示。专用或显式授权的通道未确定时先停止真实接入；不得把混用敏感浏览器直接交给通用 CDP。具体 Chrome 授权见 playwright-cdp-connection.md。
3. 以 readline 读取逐行命令；每条命令复用同一 Page 调用工程内 JS；仅返回请求序号、状态、脱敏原因码、必要布尔值/数量、操作次数、耗时。不提供任意 eval、任意脚本执行入口，不记录认证、原始页面、完整 URL 或业务数据。操作前核对目标与权限；业务断言仍由 AI 使用独立预期判断。
4. write_job_input 向同一 job_id 发送一条命令（稳定唯一 input_id、末尾换行）；observe_jobs 按已返回的 observation_token 等待/读取回执。先确认上一条实际结果，再发下一条有副作用的指令。未知结果不得换 ID 重发；按工具契约观察或使用完全相同的 input_id 和数据对账。禁止无限轮询、无限重试。
5. 连接失效先观察 Job/进程状态；确需重建时才在既有授权内重新建立一次，重新核验绑定。进程和 Job 生命周期有限，跨对话及 Runner 重启续接尚无验证，不承诺永久连接。
6. 批次完成主动关闭 stdin（write_job_input close=true），确认退出和资源释放；只释放本任务创建的资源，不关闭外部 Chrome 或用户其他页签。不得遗留无限期后台执行器。

## 2.1 GPT 固定连接入口

- 现有 Chrome 授权会话统一使用 `skills/ui-automation/tools/session-cli.cjs`，内部由 `tools/session.cjs` 唯一持有 Browser。仅在真实环境准入、目标授权和数据边界满足后启动。首次启动前核查当前任务是否已有可用 Job；不要在旧 Job 尚未确证终态时新建。通过 WebCodex run_process 使用 node、参数为该入口的工程相对路径、interactive=true；`timeout_secs` 必须覆盖本批次预计完整执行时间，任务提前结束时主动 EOF，不因单个步骤、用户补充或对话轮次结束而关闭；若预计更久，按工具允许上限设置。启动只调用一次 `connectOverCDP('chrome')`，等待首条 CONNECTED 回执，若出现 Chrome 原生授权由用户手动批准一次；不要因等待回执而重新发起。严禁直接连接默认 HTTP 调试端口作为自动回退。
- 保存本次实际 job_id 与最新 observation_token，后续全部通过 write_job_input 在同一 Job 中逐行发送 JSON，并用 observe_jobs 获取结果；每条输入使用独立且稳定的 input_id。回执包含 pid、seq、connect_attempts、connected、bound，正常批次 connect_attempts 必须始终为 1。用户补充环境识别条件、命令失败、页签不唯一、定位/断言失败、工具观察超时都不是重连理由。仅当原连接确实终止且需要重新开展授权测试时，说明原因后再开启一个新的批次；不得自动重新拉起。
- 命令：status（当前连接状态）；bind / bind-environment（按运行时授权 origin、environment 与唯一可见 identity 绑定当前 ERP Page；bind-environment 可提供已授权 origin；pageMarkers 可省略，不得要求目标模块或业务 Tab 已打开；多 Page 歧义时可提供中性页面标记，仍歧义则 BLOCKED）；navigate（使用绑定的 origin、identity。新任务计划提供 `workspaceReset:{tabSelector,closeSelector}` 和目标模块 search：精确目标页签存在则点击其内部关闭图标并确认消失，不存在则跳过，之后始终全局搜索打开目标模块。关闭不唯一/未确认即停止。全局搜索仅搜索模块名，旧搜索文本可替换；后续 steps[].level 为 business-tab/page-menu/detail-tab 等，并继续核对 parentReady 父容器、子 scope 与独立 ready 状态）；stop 或输入 EOF（批次结束后断开，不关闭外部 Chrome）。
- 只在明确任务结束、用户主动停止或连接/权限确实失效时关闭本批次；不是每条命令结束就 close，也不是每次回复或用户补充条件就重建。有限 Job 超时、Runner 重启、跨对话存活仍受实际运行环境限制。停止后核对终态；不遗留无限期后台进程，不宣称永久免授权。
- 环境识别优先使用用户确认的页面可见环境标签，联合已获准域名、身份与目标页面验证；主题颜色和窗口标题只辅助，禁止仅根据域名字符串或某个业务模块标题推定环境。公司特定标识仅保留本地实施证据，不写入通用 JS。不得为了环境识别自动切换环境或勾选未知配置。
- 初次目标绑定：若运行时授权 origin 未保存在本地配置，不猜测或回写真实域名；`bind-environment` 可在同一已授权 Browser 会话内，仅凭精确环境 input 值和唯一可见身份元素识别当前 ERP Page，不要求当前业务模块/Tab 与测试目标一致。可选 pageMarkers 仅用于多个候选 Page 的中性区分；歧义/无匹配即 BLOCKED，不激活浏览器页签、不切换、不重连。成功绑定后再次绑定只检查原 Page，不自动改选其他页签。

## 3. 复用与沉淀

优先复用现有已验证候选及本地 recipes；仅针对失效点探索。实际值匹配用于已获准环境/导航标记，probe 返回计数和有限结构，不返回原始页面数据。需要修订已绑定会话中的候选时，按 [控件与 Canvas](controls-and-canvas.md) 的 reload-capability 契约操作，不另建连接。

## 4. 证据边界

历史真实会话已验证一次连接、多次指令、目标绑定及部分导航；既有合成环境另有外部 Chrome 保持存活的断开证据。当前版本真实 CDP 断开专项仍 NOT_VERIFIED，不把 STOPPED 或进程退出单独作为外部 Chrome 安全断开的证明。结束时应核对 connected=false、终态、外部浏览器及原页签保持存活；DETACH_UNVERIFIED 或非零退出须如实报告，不自动重连或关闭外部浏览器。跨对话复用、办公互不干扰和正式敏感环境隔离未完成验收。
