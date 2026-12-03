# UI Automation｜基础建设

状态：候选能力，尚未接入全局自动路由；仅由用户显式触发。

## 使用与结构

- [Skill 入口](SKILL.md)、[执行协议](references/execution-contract.md)、[真实环境准入](references/real-environment-preflight.md)：任务范围、证据和安全边界。
- [导航规则](references/browser-navigation.md)：模块关闭重开、跨模块及逐层导航。
- [长生命周期执行](references/long-lived-execution.md)、[CDP 连接说明](references/playwright-cdp-connection.md)：复用同一任务级会话，结束断开。
- [候选能力与测试](candidates/README.md)、[控件与 Canvas](references/controls-and-canvas.md)：导航、控件、Canvas 几何及对应测试。
- 可选的本地导航/控件 recipes 不分发；真实业务标识、环境值与定位证据仅保留在本地。运行时使用用户授权的实际配置，不依赖历史报告。

## 阶段状态

已有真实证据覆盖环境绑定、跨模块关闭重开、部分业务 Tab、普通操作符、日期快捷选择、指定弹窗打开/关闭、查询加载生命周期、Canvas 实际行列与横纵滚动、一条委托点击下钻入口及明细日期回读，以及正常断开与进程退出。完整明细维度导航、普通多选、明细分组承接、业务断言、其他模块适配和数据安全隔离专项仍待验。阶段工程回归 119/119 PASS（117 项单测与 2 项独立 Chromium 合成集成）；最新查询短加载修复为工程证据，未单独在 ERP 复验。

工程候选测试通过不代表正式能力晋升；P1 自动解析、批量执行器、业务结果归档尚未实现。历史探索原型与过程报告不作为运行依赖。

## 原则

质量优先、快速执行、低 Token、跨 Agent 复用。首次探索后复用定位及操作，失效时定向排查；业务预期由 AI 独立核对。仅在已授权范围内执行，不读取认证材料、不操作无关页签、不进行未经授权的持久化写入。正式真实环境接入须满足数据和权限边界。
