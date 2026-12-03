# 控件与 Canvas 候选能力

## 调用及复用
在已授权的固定 session-cli.cjs Job 完成 bind 后调用。真实环境按既有准入、独立预期与数据边界执行；不得把候选或合成测试当作业务 PASS。优先查本地 config/ui-control-recipes.json，按其真实证据状态复用。工程能力只接受调用者确认的参数化选择器及非敏感期望，不自动获取或输出原始业务/认证内容。

- control-probe: selectors 为有限的控件结构选择器列表，只返回可见数量及必要结构。实际值只对明确获准的环境/筛选控件按预期匹配。
- interact: plan 包含 kind、scope、target（selector，可选精确 text）、pageMarkers、timeoutMs。fill/date 使用 value 与可选 commit（blur/Enter/Tab），只支持可编辑日期；只读日期使用 open/select 的可见日期面板快捷项与独立起止值。任意日历范围需另行验证，不能强制赋值。
- open/select: popup 必须准确唯一；已有 popup 需 popupOwner 证明归属，select 需要精确 option 与非空 expected markers。通过独立条件行和操作符/取值结构区分，不按第一个/最后一个下拉盲选。禁用项拒绝点击。
- close: scope 与 popup.selector 一致，popupTitle 为弹窗内精确标题选择器和 text，target 为该弹窗的无持久化关闭/取消按钮。只有目标关闭后才 READY；不关闭其他弹层。
- query: 明确 target.text、before（筛选预期）、busy（可观测的加载开始/结束标识）、expected（结果区域状态）；先监听 busy 再点击，未观察开始/完成即 BLOCKED，不自动重复查询。READY 只代表操作状态，不证明业务数据正确。若加载标识不可靠，定向寻找可信证据；不要靠固定 sleep 或已有表格断言成功。
- canvas-probe: plan.scope、canvas、pageMarkers、labels（最多12个已知表头）、scan（布尔）。仅在唯一可见画布内检查几何与明确允许的 columns/column 元数据，scan=true 时本地计算像素线候选。返回几何、匹配数量、候选边界，不返回像素、原始表头列表、行值或应用状态。几何候选不能证明列/行定位、可点单元格或下钻。新增有限滚动及严格列区间计算候选，见下节；单元格行身份、数据读取和实际下钻仍未实现/现场验证，严禁盲选或直接拼路由。
- reload-capability: 仅 name=navigation/controls/canvas + 工程固定文件的实际 SHA256。修改可信候选并通过相关回归后，在原已绑定会话显式加载；匹配失败/无效导出不替换现有函数、不重连。禁止任意路径/代码、未经验证的模块或利用该入口绕过授权。session 本体修改需下一正常批次，不自动重建。

## 当前证据
已验证真实灰度只读日期面板打开及快捷项设置、起止日期回读、通用查询弹窗打开；普通下拉选择、查询完成、指定弹窗关闭仍待真实复验。Canvas 真实唯一容器已观测，初版几何/列匹配在独立 Chrome 合成组件上通过，实际滚动/点击/下钻尚未验收。当前不提升整阶段为正式能力。


## Canvas 滚动及列区间候选（第三阶段）

- 同一 canvas-probe 命令支持 plan.op=inspect（默认）、scroll、column。沿用 scope、canvas、pageMarkers、labels、scan 及绑定守卫。scroll/column 的 scroll.selector 必须由实际控件探查确认，且唯一位于目标表格容器内，不匹配外部页面滚动区。
- scroll: scroll.axis=x/y、scroll.delta 为非零整数且绝对值不超过4000 CSS px；明确可滚动的 DOM 容器执行一次原生 scrollTo，回读实际偏移确认成功。边界无需重复滚动。RTL、自绘滚动条、非原生滚动容器、状态变化或偏移不符明确阻断；不模拟强制拖拽，不改变业务配置。
- column: scan=true，column 为已知精确列名，scroll.selector 指向实际横向滚动区。只支持已确认顺序、可用宽度、无隐藏列、左固定前缀或无固定列的布局；累计宽度减实际滚动偏移得到预计列区间，与真实画布两个像素边界交叉核对。视口/总宽度不一致、列重名、裁剪、内部边界不符、右固定或滚动状态变化则 BLOCKED，不用同宽列猜测或默认行高。返回相对画布的列区间，不是单元格定位或可点击性证据。
- 列几何与滚动已有单元及独立 Chromium 合成证据；真实目标滚动和列定位仍待实测，不得据此直接执行任何业务下钻。
