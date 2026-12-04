# UI 执行报告及证据归档

需求结束时先核对正式清单、最后 case-final、实际执行状态与断点；确认执行器停止、任务锁释放后调用归档程序。完整终态才生成本版本的正式报告；中断保留原任务日志，不把 PENDING 转成通过。未知操作须按长生命周期协议对账；明确 UNRESOLVED_SKIP 的操作保留在报告中，受影响断言不得判通过，其他独立场景继续。用户忽略不覆盖原始 FAIL/UNCONFIRMED。

## 使用

在项目根运行（路径按实际任务替换）：

```text
python skills/ui-automation/tools/archive_execution.py --requirement "<需求目录>" --case-version YYYYMMDD-vN --archive-version YYYYMMDD-vN --journal "<已结束的任务/events.jsonl>" --details "<本次脱敏执行详情.json>"
```

输入 details 为 AI 依据实际执行记录整理的 JSON，包含 requirement_id、case_version、journal_sha256、evidence_reviewed、evidence_quality（合成试验明确 SYNTHETIC_TEST_ONLY，调用方声明不构成真实环境证明）、limitations、token_usage 和以稳定 Case ID 为键的 cases。每个 case 含 actions、observed、scope；用户明确忽略整条时可填 disposition=IGNORE 和 disposition_reason；缩小独立断言验收范围时填 assertion_dispositions（断言ID到用户确认理由）。不得编造操作、结果、用户授权或耗时。归档使用冻结的全量断言，不允许由 details 选择性隐藏断言。未具备实际证据的断言按原因 BLOCKED/MANUAL/UNCONFIRMED。

输出位于需求目录 ui-execution/YYYYMMDD-vN/，两份集中报告和 evidence/；P1 Manifest 及用例不变，已有版本不覆盖。报告区分实际执行结果、用户最终处置及限定验收范围；原始 FAIL 后用户忽略仍展示原状态、原日志行及关联回执。共享前置允许复用，但不得代替独立结果。历史归档只读保留；旧日志没有冻结计划时不得重新发布新版正式报告。正式证据使用短编号命名，原 SHA256 与来源留在 JSON。

证据目录只允许已核查、脱敏且允许在本地正式产物保留的文件；不自动采集或回传截图、业务行值、请求原文或认证材料。工具仅进行身份、哈希、记录一致性与文件复制，不能判定证据语义真实性，也不替代业务判定、D13 或独立验收。 evidence_reviewed 仅表示调用方已完成合规复核；程序不会识别任意文本中的敏感值，也不会自动脱敏。不得将未经实际审查的文件标记为已审查。正式需求的实际执行仍必须依据执行协议；离线报告测试不是真实页面测试。

## 新任务证据采集与抽查

新任务在正式执行前调用 freeze-plan，冻结本次 P1 manifest_sha256、case_version、全部 case_id/revision 及 AI 从正式预期拆分的适用 assertions ID（每条至少一个，不含 case-final）。不要将业务分析交给程序，不为简单用例增加虚构断言。具体命令见 [长生命周期执行](long-lived-execution.md)。

操作与回读使用 evidence_scope：role=action 为当前用例/断言的操作；role=shared 只表示共享前置；role=result 仅允许预先声明且与实测回执匹配的明确只读断言：DOM `interact` 的 `assert`（`observationScope=local/page`）或受限 `options` 状态检查，以及 `canvas-probe` 的 `selection:{mode:"state",click:false}` 选择状态回读。正式结果不得携带 operation_id / operation_state，适配器实际回执必须为 ASSERTION_MATCHED、OPTION_STATES_CONFIRMED 或 SELECTION_STATE_OBSERVED 对应的只读类型，且其动作数明确为 0、其他动作计数也为 0。实际点击/提示回执即使重新标记来源也不能支持 PASS。日志 SHA 仅用于一致性核对，不证明具备写权限的主体没有整体重写日志。预期结构仅允许 `{interaction:{matches:true}}` 或 `{canvas:{selection:{count?,rowCount?,all?}}}`。`control-probe`、Canvas 定位/列/几何计数、READY、动作次数及共享前置只能作为探索/操作证据，不能作为独立结果证据。执行器返回 observation_id，checkpoint 引用对应实际回执；同用例跨独立断言、跨用例的结果不能借用。需要验证不出现的状态时使用明确的正向匹配布尔结果或实际数量。缺证保留真实阻塞，用户忽略用 reason=USER_EXCLUDED 和 assertion_dispositions，保留原始 FAIL/UNCONFIRMED。实际复验更新同一断言 checkpoint，历史记录不覆盖。每个冻结断言终态后才填写 case-final 汇总。程序核对清单、归属、实测回执、预期结构匹配、未知操作与汇总一致性；不能保证 AI 的业务拆分语义完备或用户声明真伪，仍须人工抽查。正式报告必须使用当前任务 events.jsonl；额外附件只可来自其 reviewed-evidence/ 子目录，先实际脱敏审核再放入，不要求每条用例建文件。保留历史证据原貌，不补造。
