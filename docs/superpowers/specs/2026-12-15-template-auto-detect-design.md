# 平台模板自动识别增强设计

日期：2026-12-15 · 状态：方案已与用户逐节确认（brainstorming 产出，待用户审阅文档）

## 1. 背景与问题

2026-11-26 的配置驱动改造把模板收敛为 `TemplateSpec` + 克隆引擎，上传新平台模板后由 `spec-parser` 预填字段映射，用户确认后保存。实际使用中发现：用户上传 `个人批量付款试算模板.xlsx` 后，草稿出现 7 个完全相同的「表头」，字段无法匹配。

**实测根因**（用当前 `parseTemplateFile` 直接跑该文件复现）：

- 该工作簿只有一张表 `个人批量付款试算模版`，有效区域 A1:G2。
- A1:G1 是合并单元格，内容为 4 行说明文字（「单批次最大支持12000条订单……」）。
- 真正表头在 A2:G2：`试算订单号（非必填）/收款人姓名（必填）/身份证号（必填）/个人银行卡号（非必填）/试算金额（元，必填）/手机号（非必填）/备注（非必填）`。
- 第 3 行起为空，没有示例数据行。
- 当前 `rowsFromWorkbook` 对合并区逐列取值，ExcelJS 会把主单元格的值复制到从属单元格；`smartDetectTable` 的前 30 行打分把第 1 行判为表头。
- 解析器输出 `headerRow: 0`、`dataStartRow: 1`，7 列全部是同一段说明文字，其中 1 列被误判为 `note`，其余 6 列未识别，`keepSideNotes: false`。

这不是字段字典的问题，而是**表头行定位被说明区欺骗**。

## 2. 已确认的需求边界

| 决策点 | 用户选择 | 含义 |
|---|---|---|
| 保真标准 | **版式保真** | 表头、说明区、合并单元格、列宽、字体、数字格式全部保留，只往数据区写值；不追求二进制一致。 |
| 确认流程 | **保留人工确认** | 上传后仍进入草稿页逐列核对，识别只负责把预填做准，低置信列标「待确认」。 |
| A 列「试算订单号」 | **当不识别列留空** | 与身边云内置模板的「商户订单号」一致，`source` 为空，导出时不填值；不新增字段类型。 |
| 增强范围 | **通用识别增强** | 跳过合并说明区/标题行、表头打分防长文本欺骗、剥离括注与单位、支持无数据行空白模板；不动核心字段体系与 224 产物基线。 |
| 实现方案 | **A 模板专用表头探测** | 只在 `spec-parser` 侧加探测与归一化层，`smartDetectTable` 不动。 |

明确不做：字节级保真、LLM 语义匹配、手动指定表头行、多工作表选择、列映射拖拽、字段字典扩容。这些要么做不到，要么当前不需要，要么应另立计划。

## 3. 方案选型

| 方案 | 做法 | 取舍 | 结论 |
|---|---|---|---|
| **A 模板专用探测（采纳）** | 在 `spec-parser` 增加 `header-probe`，用 ExcelJS 结构信息定位表头，归一化后送现有 `detectColumnMapping` | 改动集中在解析入口；`smartDetectTable`、字段字典、clone 引擎、注册表全部不动；compare 基线零风险 | ✅ |
| B 改 `smartDetectTable` 通用打分 | 把合并/长文本惩罚塞进老函数 | 一处改动所有入口受益，但该函数是 compare 32 用例 / 224 产物的直接依赖，破线风险高 | ❌ |
| C 语义 / LLM 匹配 | 用模型识别「试算金额」等别名 | 不可离线确定性测试，成本高；用户已选择别名留空，别名字典够用 | ❌ |

## 4. 架构与组件

### 4.1 新增 `src/core/templates/header-probe.ts`

纯函数模块，无 DOM / localStorage 依赖。输入 `ExcelJS.Worksheet` + 行数组，输出：

```ts
interface HeaderProbeResult {
  headerRowIndex: number;      // 0-based
  headerRow: string[];         // 原文表头，用于草稿展示
  skippedRows: number[];       // 被跳过的说明/标题行
  warnings: string[];
}
```

评分规则（前 30 行）：

1. 整行被单个合并区域覆盖 → 直接排除表头候选，记为说明行。
2. 同一文本重复填充到该行多数列 → 直接排除，避免合并区复制值冒充多个字段。
3. 单元格含换行或长度超过 30 字 → 降权。
4. 短文本、独立非空单元格数量、字段关键词命中数 → 加权。关键词复用 `COL_KEYWORDS`，不新增字段类型、不扩容字段字典；该模板的「试算金额」「收款人姓名」在去括注后已能被现有关键词命中。
5. 无候选（全部行都像说明文字）→ 抛中文错误，不回退到第一行。

### 4.2 表头归一化 `normalizeHeader(text)`

用于匹配，不用于展示：

- 全角括号统一为半角；去除「（必填）」「（非必填）」「（元）」「(元)」等括注与单位。
- 合并连续空白，去掉首尾空白。
- 保留原文字段名写入 `ColumnSpec.header`，草稿里看到的仍是模板原文。

### 4.3 `spec-parser.ts` 接线

- `rowsFromWorkbook` 读取时按 `worksheet.model.merges` 把从属单元格还原为空，只保留主单元格值。此改动仅作用于模板上传解析，不影响其他入口。
- 用 `header-probe` 的结果替代 `smartDetectTable`：`source.headerRow = headerRowIndex`，`source.dataStartRow = headerRowIndex + 1`。
- 说明区探测范围扩到「表头上方被跳过的行」以及表头右侧/下方 12 行；保留现有 `NOTE_ANCHOR_RE`，并补一个「长文本 + 合并/多行」的无锚点说明区判据。
- `detectColumnMapping` 接收归一化后的表头行和数据行。无数据行时按纯表头关键词匹配，`confidence` 整体下调并给出告警。
- 空 `source` 列（如「试算订单号」）仍进入 `columns`，供用户在草稿里核对或手动指定。

### 4.4 UI 文案

模板管理器上传引导从「模板要求：第一行是表头」改为「表头可在前 30 行，系统自动跳过说明区；右侧/下方说明文字会原样保留」。错误提示同步更新，不再建议用户「整理成标准表格再上传」作为第一选择。

### 4.5 不动的部分

`smartDetectTable`、`COL_KEYWORDS` 主体、`COL_TYPE_LABELS`、`spec-engine` 的 clone/builder 分发、`registry`、`setup`、备份格式、卡片排序逻辑。版式保真继续由 `buildWorkbookFromSpec` 的 clone 路径承担：整本工作簿加载后只写 `columns` 命中单元格的值，样式/说明区/合并单元格/列宽一律不碰。

## 5. 数据流

```text
上传 xlsx
  → ExcelJS.load
  → rowsFromWorkbook（合并区从属格还原为空）
  → headerProbe（前 30 行打分，跳过说明行）
  → normalizeHeader（去括注/单位）
  → detectColumnMapping（归一化表头 + 数据行或空数据）
  → SpecDraft（原文表头 + 预填 source + confidence + warnings）
  → 用户在草稿页逐列确认
  → saveUserSpec
  → buildWorkbookFromSpec（clone：从第 3 行起写值）
  → 输出文件（版式与原模板一致）
```

对这份模板的预期解析结果：

| 项 | 预期 |
|---|---|
| `headerRow` | 1（0-based，即 Excel 第 2 行） |
| `dataStartRow` | 2（0-based，即 Excel 第 3 行） |
| `columns` 数量 | 7 |
| 映射 | 试算订单号 → 空；收款人姓名 → name；身份证号 → idCard；个人银行卡号 → bankCard；试算金额 → amount；手机号 → phone；备注 → note |
| `warnings` | 跳过第 1 行说明区并保留；无数据行，映射仅按表头推断；未识别列请人工核对 |
| `keepSideNotes` | true |

## 6. 异常处理

- 定位不到表头：抛「未能定位表头行，请确认模板前 30 行内存在字段行」，不静默用第一行。
- 多工作表：仍解析第一张，并在告警里提示「只解析第一张工作表」。
- 空数据行：不是错误，只降置信度并给出上述告警。
- 合并单元格重复值：不计入字段命中，避免说明区伪装成多列表头。
- 老式 `.xls`：保留现有「请另存为 .xlsx」提示。
- 金额列格式干扰：列类型只按表头文本判定，不按表头单元格的数字格式判定；该模板 D2/E2/G2 的货币格式不会把银行卡号或备注误判成金额。

## 7. 测试与验收

### 7.1 测试

- 新增夹具 `tests/fixtures/templates/personal-payment-trial.xlsx`，从用户桌面文件复制，原文件不动。
- 新增 `tests/unit/templates/header-probe.test.ts`：覆盖合并说明行、长文本行、无数据行、双行表头兼容、全部为说明文字时报错。
- 扩充 `tests/unit/templates/spec-parser.test.ts`：对这份模板断言 `headerRow=1`、7 列、上述映射与告警、`keepSideNotes=true`。
- 新增保真测试：用该 spec 生成一次输出，逐项比对模板与结果的合并区域、列宽、行高、字体、数字格式、说明区与表头文字；数据从第 3 行开始写入。
- UI 文案改动若涉及 `template-manager.test.ts`，只断言提示文字，不动映射行为。

### 7.2 回归闸门

- `npm run typecheck` 干净。
- `npm test` 全量通过。
- `npm run compare`：32 用例 / 224 产物逐格一致，输出快照一致。
- `npm run build:single` 成功。

### 7.3 验收标准

上传 `个人批量付款试算模板.xlsx` 后，草稿正确显示第 2 行表头与 7 列映射，说明区保留提示可见；确认保存后导入数据导出，输出文件与原模板肉眼一致，仅数据区发生变化，A 列保持空白。

## 8. 范围外

字节级一致、LLM 语义识别、新增「订单号」字段类型、手动指定表头行、多工作表选择、列映射拖拽、对 `smartDetectTable` 的通用改造。若后续出现新失败样本，另立设计文档处理。
