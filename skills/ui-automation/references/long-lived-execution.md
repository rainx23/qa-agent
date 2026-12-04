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

优先复用现有已验证候选及本地 recipes；缺失或失效时在原会话内自主定向探索、组合可用操作，必要时经相关验证修订受控能力模块以完成当前任务。一次性操作不要求正式沉淀；有明确复用价值时才提炼。当前固定 CLI 不支持任意脚本注入，不能假装已有通用临时 JS 入口或绕过原有权限/数据边界。实际值匹配用于已获准环境/导航标记，probe 返回计数和有限结构，不返回原始页面数据。需要修订已绑定会话中的候选时，按 [控件与 Canvas](controls-and-canvas.md) 的 reload-capability 契约操作，不另建连接。

## 4. 证据边界

历史真实会话已验证一次连接、多次指令、目标绑定及部分导航；既有合成环境另有外部 Chrome 保持存活的断开证据。当前版本真实 CDP 断开专项仍 NOT_VERIFIED，不把 STOPPED 或进程退出单独作为外部 Chrome 安全断开的证明。结束时应核对 connected=false、终态、外部浏览器及原页签保持存活；DETACH_UNVERIFIED 或非零退出须如实报告，不自动重连或关闭外部浏览器。跨对话复用、办公互不干扰和正式敏感环境隔离未完成验收。

## 5. 任务断点候选（B6）

- 正常需求执行使用 `node skills/ui-automation/tools/session-cli.cjs --task-id <唯一任务ID>`，任务预算覆盖完整需求（例如 7200 秒，按工具实际上限调整），与连接/单次操作超时分开。记录位于 Git 忽略的 `.qa-work/ui-execution/<任务ID>/events.jsonl`，不存原始指令、业务值或页面内容。
- 正式需求开始前按 P1 manifest 与 Markdown/Oracle 拆出全部适用独立断言，调用 `freeze-plan` 一次：`{action:"freeze-plan",plan:{manifest_sha256,case_version,cases:[{case_id,revision:"1",assertions:["a1","a2"]}]}}`。不含 case-final；冻结后不改变清单，不因实际失败而删除断言。诊断和公共控件探索可不冻结，但不能发布正式报告。新任务只用本次任务目录。
- 可能改变 UI 状态的命令（含真实 hover）提供唯一 operation_id，写入意图后执行，回执落盘；只读 assert/options、控件探针可在未知操作期间继续。已冻结任务的每次写动作必须带有效归属，不能省略；已冻结任务为正式证据添加 `evidence_scope:{role:"action",case_id,revision,assertion_id}`；共同前置仅 `{role:"shared"}`；独立结果仅允许预先声明且与实测回执匹配的明确只读断言：DOM `interact` 的 `assert`（`observationScope=local/page`）或受限 `options` 状态检查，以及 `canvas-probe` 的 `selection:{mode:"state",click:false}` 选择状态回读。独立结果不带 operation_id / operation_state，实际回执须为对应的只读结果类型且明确零动作，不能将点击回执改名作为只读结果。预期结构仅允许 `{interaction:{matches:true}}` 或 `{canvas:{selection:{count?,rowCount?,all?}}}`。control-probe、Canvas 定位/列/几何计数、READY、动作次数及共享前置不能作为独立结果证据。local 在唯一 scope 内匹配。回执生成 observation_id 后填写 checkpoint 的 case_id/revision/assertion_id/status/evidence_ref/observation_ids/reason。冻结断言必须逐项终态，不能省略；最后 case-final 仅汇总，不替代断言。具体见 [报告归档](report-archive.md)。
- 任务和固定 CLI 使用实际 CDP target 的本工程独占租约；同一 Page 不允许第二任务操作，不影响其他独立 Page。任务锁使用短原子恢复保护及持有者令牌；如果异常退出恰好遗留 acquisition guard，保持拒绝，人工核实守卫所属进程终态后才清理该守卫，不盲删锁。不同工程/客户端通用 CDP 或其他工具不受此本地租约约束，不能替代 D13。
- 中断先确认旧 Job 终态，以原任务ID加 --resume，重新绑定原 Page 与环境，读取 resume-state；历史未包含目标租约指纹的任务不强行迁移。未知操作期间只读核对不会自动解除阻断。需要确认式恢复时，执行前为明确可比较的 DOM 状态操作附 `recovery:{before:{action:"interact",plan:{kind:"assert",observationScope:"local",scope,target,pageMarkers,expected:[...]}},after:{action:"interact",plan:{kind:"assert",observationScope:"local",scope,target,pageMarkers,expected:[...]}}}`，相同目标和作用域；执行器先确认 before 成立、after 不成立并保存两个实际回执及哈希。中断后分别重跑原两条只读计划，附 reconcile_operation_id 和 reconcile_outcome（before=CONFIRMED_NOT_APPLIED；after=CONFIRMED_APPLIED）。随后 reconcile 指定原 operation_id、outcome、匹配的 observation_id 和相反状态不匹配的 opposite_observation_id。无预先状态证据、不同目标、假路径、无关观察不能确认。此确认只证明所声明 UI 状态，不证明后端副作用未发生；涉及持久化操作不得据此盲重试。
- 无法可靠对账时用 `{action:"reconcile",operation_id,outcome:"UNRESOLVED_SKIP",reason:"UNVERIFIED_STATE"}`，保留未确认，标记受影响断言，继续独立项，不重放相同动作或同一受阻断言的动作。新动作摘要使用 action_hash_version=4：已知控件/导航依据实际操作参数生成身份，验证条件与纯等待参数不参与；定位字段仅纳入实际消费字段（点击目标 value 不参与，标题文本按实际匹配规则归一）；关闭弹窗身份包含弹窗选择器及独立标题核验，避免共用关闭按钮的不同弹窗互相阻断；其他 Canvas 操作保留目标及动作参数并剔除已知纯验证字段，不对任意不同定位表达式作语义等价保证。恢复和归档拒绝未知版本、冻结清单外归属及不合法的 v3/v4 写动作。旧版未知动作的身份无法可靠转换时，不继续无法区分的写动作（保留只读观察和报告），不要通过另起任务规避；v4 可识别的独立目标继续。不是自动恢复页面或复杂调度平台；使用已知原语继续其他独立测试。
- 完成时主动关闭输入、核对终态和断开证据。历史无任务 ID 的入口仅保留为诊断兼容路径；不将工程回归视为真实中断恢复或独立验收。

- 真实需求执行的批次完成指全量清单已逐项执行或确有不可执行理由，非某个技术能力完成或一次进度回复。局部阻断记录后继续同一任务内其他可执行项；只有全量收尾、全局共同阻断、用户主动停止或实际平台强制中断才释放任务连接。强制中断保留真实PENDING及续接点，不伪造终态，不为保持后台运行而无限延长连接。
