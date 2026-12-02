# 正式用例产物、身份与归档规则

## 正常 P1 执行契约

Markdown 是唯一权威用例内容源；Oracle 从当前需求独立形成；XMind 从 Markdown 生成；Manifest 管理版本、身份快照和文件指纹，不存储完整用例正文。不另造完整用例 JSON 或数据库。正常交付使用下面两个公开 CLI，不读源码、不写临时包装脚本。

### 1. 准备归档、基线及 ID

在本次独立 ASCII 名称临时目录（如 `.qa-work/p1-<需求编号>-<本次标识>/`）创建 UTF-8 `publish-spec.json`（准备和交付复用同一个 JSON）：

```json
{
  "requirement": {
    "id": "<需求编号>", "name": "<完整需求标题>",
    "module_id": "<禅道 module>", "module_name": "<禅道 moduleName>"
  }
}
```

新归档必须复用本次禅道需求详情中的真实 ID、title、module/moduleName；模块 ID 为数字，不能由标题括号、产品或产品线推断。缺失则停止归档，不猜默认目录。已归档时沿用最新 Manifest 冻结的模块元数据；若与本次可信来源不一致，停止核对。历史缺少模块元数据则取真实详情补齐，不新建第二根目录。

从工程根目录执行（将占位符替换为本次实际 ASCII 工作目录）：

```powershell
python -B skills/testcase-design/tools/manifest.py prepare-testcases .qa-work/p1-<id>-<task>/publish-spec.json
```

- 默认在 output/ 按需求 ID 精确定位唯一已有根目录，若无则依据真实模块及原始标题计算标准目录；不创建正式文件。存在多个匹配目录时停止，不猜；旧路径或歧义按 output-archive.md 和 legacy-path-map.json 核对唯一已有路径后，在 JSON 加 requirement_root。明确授权的独立验收可在 JSON 指定 output_root（默认 output）；不读取其他归档根的历史答案。
- 返回 NO_HISTORY 或 MANIFEST_BASELINE_READY，以及 requirement_root、expected_base_version（null 或实际最新版本）、requirement；有历史则同时返回 manifest_path、markdown_path、case_count。使用真实回执，不重新推导目录、不再次 inspect。
- 新需求确定用例数量后可在上述命令直接附 --count N，一次取得所需 Case ID；未确定数量先分析，不能为了预生成 ID 固定用例数量。
- 已有需求一次批量读取返回的最新 Manifest 与当前有效 Markdown；若无有效用例，保留历史退役身份。由 AI 按业务目标、对象和关键条件判断保留、修改、新增、退役或身份待核对。仅真正新增分配 ID；在 publish-spec.json 保留实际 requirement_root，新增 baseline_manifest（上一条回执的 manifest_path），再调用 prepare-testcases 同一 JSON --count N，从最新完整身份账本生成 ID；不重新 inspect。无新增跳过。
- 全部历史有效 Case 指纹、退役快照连续性及当前产物 SHA 由准备命令复用原有 inspect 校验；失败不能从空集合重建。只有明确来源追溯、拆分合并疑点或验签失败，才读取对应旧版本。正式 publish/validate 仍完整验证全部历史。

中文路径、引号、模块名等放在 UTF-8 JSON 中，通过 ASCII 参数路径传入 Python；不要在 PowerShell 命令行内拼接原始中文标题或写脚本绕过 CLI。所有 CLI 回执均为 ASCII 转义 JSON，解析后原文不变。

### 2. 用例与 Oracle 格式

```markdown
# <需求编号>｜<需求名称>

## 一、核心业务
### 按筛选条件查询并正确展示结果
<!-- qa_case_id: QA-<需求编号>-<10位小写十六进制标识> -->
- **优先级**：P1
- **前置条件**：存在符合当前条件的数据
- **测试数据**：条件 A 对应数据集
1. **操作**：进入对应业务页面，选择条件 A 并查询
   - **预期**：结果仅包含满足条件 A 的数据
   - **预期**：汇总口径与当前条件一致
2. **操作**：清空条件并重新查询
   - **预期**：结果恢复默认范围

## 附录：设计依据与待确认事项
- 有真实内容时记录，不进入 XMind 正常用例树
```

- 首行固定需求身份；## 动态非空业务分组，### 用例标题，紧接永久唯一 Case ID 注释。优先级 P0–P4 必填；前置条件、测试数据可选且有内容才写。操作从 1 顺序编号，每步至少一条预期；不限制标题、步骤、预期长度，不增加独立适用页面字段、纯导航步骤或统一操作步骤父节点。
- 正文只用上述可解析结构；附录必须以独立的「## 附录」或「## 附录：说明」（英文冒号亦可）开始，只放普通说明/列表。附录后不得出现任何标题、Case ID、用例字段标签、操作或预期结构；附录查询业务等普通分组不能被跳过。设计依据、待确认和排除范围按需记录。
- Oracle 格式与语义要求见 quality-and-oracle.md，先形成 Oracle 再设计用例。Case ID、Revision、Oracle 和来源信息不进入普通展示节点。内部 ID 与禅道 ID、ACE MindMap ID/Node UID 分离。

### 3. 单次正式交付

先完成一次 AI 语义自审及集中修正；待确认、局部缺证和实际交付范围按 quality-and-oracle.md 处理。只有实质变化才创建版本。将候选 testcases.md、oracle.json、可选 review-evidence.json 放在同一本次临时目录，并把准备阶段的 publish-spec.json 更新为以下字段。不得把临时文件写到正式历史目录。

```json
{
  "requirement": {
    "id": "<需求编号>", "name": "<完整需求标题>",
    "module_id": "<真实模块ID>", "module_name": "<真实模块名称>"
  },
  "requirement_root": "<prepare-testcases 返回的需求根目录>",
  "expected_base_version": null,
  "delivery_status": "complete"
}
```

- expected_base_version 必须明确提供：首次 null；增量直接填准备回执中的版本号。delivery_status 必须由 AI 确定 complete 或 partial，不能省略。partial 仅用于真实限定的合格范围，保留未决及后续关系，不能掩盖设计遗漏或用于平台导入。
- 已有用例的实质增量提供 case_changes：{"added":["新ID"],"updated":["原ID"],"retired":[{"case_id":"原ID","reason":"真实退役依据"}]}；无变化数组可空。拆分/合并产生新身份时通过 lineage 记录来源。首次出现用例自动建立 Revision 1。
- 本命令固定发布 Markdown、Oracle、XMind 三角色，不需模型手工构造 artifacts 数组、版本路径或中间脚本。

```powershell
python -B skills/testcase-design/tools/manifest.py deliver-testcases .qa-work/p1-<id>-<task>/publish-spec.json
```

依次执行可选 review-evidence 引用检查、XMind 生成及磁盘回读、原有 publish（包含结构、历史和发布副本回读）、原有全历史验签。任一步失败停止，返回 failed_stage、publication_state 和已完成阶段；最终成功返回 TESTCASES_DELIVERY_PASS、版本、真实产物路径、用例数、各阶段结果。无证据文件时不重复执行 artifacts.py。已有临时 XMind 仅回读，绝不覆盖；若候选 Markdown 改变导致回读失败，确认仅为本次临时文件后修复/重新生成，不修改历史。发布结果 UNKNOWN 或 PUBLISHED 后 validate 失败时先核实现场，不盲目重试或创建第二版本。成功后清理本次临时文件，明确要求保留的审查材料除外。正式发布锁 .qa-publish-<hash>.lock 长期保留。

## Case 身份与版本契约（首次、增量及其他 Skill 共用）

- Case ID 格式 QA-<需求编号>-<10位小写十六进制标识>，不随顺序、版本或日期变化，退役 ID 永不复用。Revision 只在 Manifest 管理：新增为1；同一业务目标的实质标题/步骤/预期/优先级或其他语义变化保留 ID 并递增1；纯分组或排序不增加 Revision，可按实质展示变化发布；纯排版/空白/标点不新建版本。拆分/合并的新目标分配新 ID 并保留来源关系。
- 明确功能取消才退役，保留历史和真实原因，不强制增加 Revision；身份/退役依据不明确则保留旧用例并报告。缺失或重复 ID 无法追溯时禁止重分配或发布。当前 Markdown 保存完整有效用例集合，partial 也不能丢弃此前有效场景或回退到旧 complete 版本。
- 版本按需求统一管理，YYYYMMDD-vN，日期为北京时间，同日递增、跨日从 v1 起；一次正式任务最多一个成功版本。历史不覆盖；未变化文件由新 Manifest 引用原来源，不复制。无实质变更不发布。
- 根目录 output/【<禅道真实 moduleName>】/<需求编号>-<完整原始需求名称>/，使用 Windows 安全组件，保留原始标题括号；非法字符替换为下划线。模块及标题原文保存在 Manifest。旧根目录按 output/legacy-path-map.json 定位，历史正文引用不回写，不自动迁移。
- 正式文件按类型目录再版本目录：testcases/<version>/testcases.md、oracle.json、testcases.xmind；sql/<version>/；analysis/<version>/；api-automation/<version>/；需求级账本为 versions/<version>/manifest.json。只按需创建目录，不默认 test-execution，不把会话 ID 写进需求目录。test-impact-analysis category 对应 analysis/，历史同名目录及旧版版本优先路径兼容读取。
- Manifest schema_version="1"；requirement 含 id/name/module_id/module_name（历史可暂缺模块）；version_id、created_at（ISO 8601 +08:00）、delivery_status、artifacts、case_snapshot、case_count、retired_case_count、validation 必需。artifacts 含 category、role、相对根目录 POSIX path、source_version、change（added/updated/unchanged）、sha256；case_snapshot 含 case_id、revision、status（added/updated/unchanged/retired）、content_sha256，可有 derived_from 或 retirement_reason；case_changes 含 added ID 数组、updated 对象（case_id/from_revision/to_revision）、retired 对象（case_id/reason）。
- 文件 path 必须符合 Windows 规则且禁止路径穿越；新增/更新文件对应当前版本，未变文件沿用来源版本。来源版本 Manifest 必须登记同 category/role/path/sha256，不仅检查文件存在。内容指纹基于标题、优先级、前置、数据、步骤及预期，不含分组/顺序；退役指纹逐版本与上一快照相同。Python 校验身份、结构、历史链及指纹，不判定业务身份、语义覆盖或真实预期。
- 最新版本按日期和数字 vN 排序；inspect 核验所有历史有效用例指纹/退役连续性、最新有效文件 SHA，相同 Markdown 路径单次解析。publish 在需求级锁内重新核对 expected_base_version 和版本目录集合，验证全历史文件 SHA、来源链、身份和 Revision，完成临时目录校验后原子发布；发布前校验时间不得早于历史最新版本。发布前失败清理本次暂存，绝不删除历史；若已发布但回读失败停止核查。最终 validate 保留全历史验证，不省略。
- SQL-only、提测分析-only 等版本沿用现有用例与身份快照，不复制、不清空、不改变用例覆盖结论。全部有效用例明确退役时，逐条说明原因并同时退役 testcases 的 markdown、oracle、xmind，保留历史及退役账本，当前 Manifest 至少有一项其他正式产物；使用原通用 publish。

## XMind 与确定性诊断

XMind 2020+ ZIP：需求根 → 动态分组 → 用例 → 按需前置/数据、直接步骤 → 对应全部预期。P0–P4 映射本地 priority-1 到 priority-5 图标，不是平台 pri；不添加优先级子节点、拼接标记或内部身份。回读实际文件逐项核对根、分组/用例顺序和数量、标题、优先级、前置/数据、步骤/预期内容和数量；非法/重复节点 ID 或缺失/额外节点拒绝。失败只清理本次排他创建的残留，旧目标存在绝不覆盖或删除。内部 ZIP manifest.json 与正式需求 Manifest 不同。XMIND_READBACK_PASS 不代表桌面渲染或 ACE 展示已验收，无证据 desktop_open_verified=false。

按需诊断 CLI（正常 P1 交付不额外运行）：
- python -B skills/testcase-design/tools/artifacts.py <testcases.md> <oracle.json> [--review-evidence <review-evidence.json>]
- python -B skills/testcase-design/tools/xmind.py <testcases.md> <testcases.xmind> [--verify]

STRUCTURE_PASS/REFERENCE_PASS 只证明确定性结构/引用；semantic_review=NOT_AUTOMATED 不代表业务质量或运行 PASS。

## 原通用 Manifest CLI（其他 Skill、全部退役及特殊归档）

原接口与语义保持兼容；仅按需要使用。路径含中文时使用可靠的参数数组传输，不拼接 Shell；正常 P1 优先用前述 UTF-8 JSON 入口。

```powershell
python -B skills/testcase-design/tools/manifest.py directory-name <需求编号> "<需求名称>" --module-id <module> --module-name "<moduleName>"
python -B skills/testcase-design/tools/manifest.py inspect <需求根目录>
python -B skills/testcase-design/tools/manifest.py ids <需求根目录> <需求编号> --count N --baseline-manifest <inspect返回的manifest_path>
python -B skills/testcase-design/tools/manifest.py publish <需求根目录> <publish-spec.json>
python -B skills/testcase-design/tools/manifest.py validate <需求根目录>
```

首次无历史的 ids 不带 --baseline-manifest；增量使用最新完整快照，退役 ID 不复用。inspect 不等于全历史 SHA 校验；publish 前正常不重复执行 validate，publish 成功后必须 validate。

原通用 publish spec 示例（首次用例交付；正常 P1 使用上面的精简 spec）：
```json
{
  "requirement": {"id":"<需求编号>","name":"<需求名称>","module_id":"<module>","module_name":"<moduleName>"},
  "expected_base_version": null,
  "delivery_status": "complete",
  "artifacts": [
    {"category":"testcases","role":"markdown","source_path":".qa-work/testcases.md","path":"testcases/testcases.md"},
    {"category":"testcases","role":"xmind","source_path":".qa-work/testcases.xmind","path":"testcases/testcases.xmind"},
    {"category":"testcases","role":"oracle","source_path":".qa-work/oracle.json","path":"testcases/oracle.json"}
  ],
  "case_changes": {"added":["QA-<需求编号>-<标识>"],"updated":[],"retired":[]},
  "lineage": {},
  "retire_artifacts": []
}
```

source_path 为工程内相对路径或绝对路径；path 为类别及目标文件名，发布器插入实际版本。通用 publish 前如有有效用例新建/更新需先执行 XMind 生成回读，正式发布后执行 validate；支持可靠失败隔离时可合并执行。全部退役、旧路径等规则仍按本文件契约和 output-archive.md 处理。不自动进行平台导入或 SQL。
