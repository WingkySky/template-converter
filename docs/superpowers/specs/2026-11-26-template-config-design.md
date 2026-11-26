# 配置驱动模板系统（TemplateSpec）设计

日期：2026-11-26 · 状态：已与用户确认方案（brainstorming 产出）

## 1. 背景与问题

工具现有 4 个目标模版（移步到岗 / 身边云 / 本公司 / 自定义）全部**硬编码**：
每个平台一个 `.ts` 文件实现 `TemplateDefinition`，在 `src/core/templates/registry.ts` 注册一行，
UI 层 `src/ui/steps/template.ts` 的 `CARD_ICONS` 还要加图标映射。加一个平台 = 改 3 处代码 + 重新打包。

2026-11-26 用户接入新平台「奥赛斯」（`佣金发放-佣金账户模板.xls`），并提出演进诉求：
「随着合作平台不断增多，把通用的东西抽象出来，往后直接给到 Excel 表格就能自动适应格式添加进软件，
并且不同平台的模版是可控制的。」

**核心结论**：把模板从代码驱动改为**配置驱动**。模板定义抽成纯数据 `TemplateSpec`，
代码只保留一个通用引擎读取 spec 构建工作簿。新平台 = 一份 spec，零代码改动。

## 2. 用户需求（2026-11-26 逐项确认）

| 决策点 | 用户选择 | 含义 |
|---|---|---|
| 模板接入方式 | **解析 + 人工确认** | 上传平台空白模板 → 系统解析表头并智能预填字段映射 → 用户确认/微调后保存。不追求全自动。 |
| 配置存储 | **内置 + 本地覆盖** | 官方模板随软件发布，用户新增/修改的存 localStorage，可导出备份给同事（复用知识库备份模式）。 |
| 解析深度 | **完全克隆原表** | 以上传的模板 Excel 为底版，只往数据区填值，最大程度保真样式/说明行/合并单元格。 |
| 奥赛斯 B 列「手机号/身份证号」 | **优先身份证号** | 有身份证填身份证，没有才用手机号。 |
| 奥赛斯 D 列「佣金摘要」 | **映射备注字段** | 取源数据的 note 列填入。 |

### 奥赛斯模板实测结构

`佣金发放-佣金账户模板.xls`（文件头 `PK`，实为 xlsx；openpyxl 需复制为 .xlsx 后读取）。
单 sheet `Sheet1`，4 行 × 6 列：

| 列 | 第 1 行 | 第 2–4 行 |
|---|---|---|
| A | 姓名 | （数据区） |
| B | 手机号/身份证号 | （数据区） |
| C | 佣金 | （数据区） |
| D | 佣金摘要 | （数据区） |
| F | 填表说明： | 1、请务必准确填写… / 2、佣金最多支持2位小数 / 3、单次最多发佣1000人… |

特殊性：① B 列是**合并列**（两个源字段争一列）；② F 列是**侧边说明区**，需在克隆时原样保留；
③ C 列金额最多 2 位小数（`format: plain2`）。

## 3. 方案选型（已确认）

| 方案 | 做法 | 加新平台 | 结论 |
|---|---|---|---|
| **A 配置驱动（采纳）** | 模板定义抽成 JSON `TemplateSpec`，代码只留一个通用引擎；奥赛斯做第一份外部 spec | 丢 Excel + 界面确认 → 生成 spec，零代码 | ✅ 真正实现"给 Excel 自动接入" |
| B 注册表增强 | 保留 `TemplateDefinition`，给每项加 `templateFile`/`layout` 字段，buildWorkbook 通用化 | 写 `.ts` + 注册（现状） | ❌ 只是把硬编码挪位置 |
| C DSL/引擎 | 定义模板描述语言，支持条件列/派生字段/校验规则 | 写 DSL 配置 | ❌ 当前平台量级过度设计 |

## 4. 架构总览

### 4.1 分层与依赖（遵守现有 core/ui/io 分层规则）

```
用户上传平台模板 Excel
        │
        ▼
core/templates/spec-parser.ts   ← 解析表头/说明行/样例，智能预填映射（纯逻辑）
        │  产出 TemplateSpec 草稿
        ▼
ui/template-manager.ts          ← 人工确认/微调列映射，保存
        │
        ├──► io/template-storage.ts   localStorage：内置 spec + 用户 spec（本地覆盖）
        └──► io/template-transfer.ts  导出/导入备份（复用 kb-transfer 模式）
                    │
                    ▼
core/templates/spec-engine.ts   ← 通用引擎：读 spec + 模板文件 → 构建工作簿
        │      buildWorkbookFromSpec(spec, ctx)
        ▼
core/templates/registry.ts      ← 统一 TemplateDefinition，spec 化为其中一种实现
        │
        ▼
builders / export 管线（现有，基本不动）
```

### 4.2 TemplateSpec 数据模型（纯 JSON，可序列化）

```ts
/** 目标平台模板的完整配置——纯数据，无函数、无 DOM 依赖 */
interface TemplateSpec {
  key: string;            // 唯一标识，如 'aosaix'
  name: string;           // 显示名，如 '奥赛斯'
  icon: string;           // 图标 key（沿用现有 icons 集合）
  desc: string;           // 卡片描述
  origin: 'builtin' | 'user';   // 内置 or 用户自建（内置不可删除，可被本地同 key 覆盖）
  enabled: boolean;             // 是否启用；false 时卡片不展示、不参与导出（内置可停用，不可删除）

  // —— 模板文件与版式 ——
  source: {
    templateFile: string; // base64 编码的 xlsx 模板（内置模板随包，用户模板存本地）
    sheetName?: string;   // 目标 sheet，缺省取第一个
    headerRow: number;    // 表头所在行（0-based），奥赛斯 = 0
    dataStartRow: number; // 数据起始行（0-based），奥赛斯 = 1
  };

  // —— 列映射 ——
  columns: ColumnSpec[];

  // —— 保留区 ——
  extras: {
    keepSideNotes: boolean;   // 是否保留表头右侧/下方的说明区（奥赛斯 F 列 = true）
    noteAnchor?: string;      // 说明区定位锚点表头文本，如 '填表说明：'（缺省自动探测）
  };

  // —— 命名 ——
  naming: {
    pattern: string;      // 形如 '{batchNo}_奥赛斯' / '{name}_转换结果_{date}'
    fallbackPattern: string; // 无批次号时的模式
  };
}

/** 单列规格 */
interface ColumnSpec {
  header: string;          // 目标表头文本（解析得到，用于展示与列定位）
  colIndex: number;        // 目标列索引（0-based，克隆模式下直接写入该列）
  source: string;          // 主源字段类型（name/idCard/phone/amount/note/...）
  fallback?: string;       // 备源字段：主源为空时取此字段（奥赛斯 B 列 = phone）
  format?: 'raw' | 'plain2' | 'amount' | 'identity';  // 值格式化策略
  staticValue?: string;    // 固定值列（如某些平台的批次标识）
}

/** 解析草稿——spec 的未完成态，供 UI 确认前编辑 */
interface SpecDraft extends TemplateSpec {
  confidence: Record<number, number>;  // 每列自动识别的置信度（UI 高亮低置信列）
  warnings: string[];                  // 解析告警（如未识别列、合并单元格）
}
```

### 4.3 通用引擎（spec-engine.ts）

`buildWorkbookFromSpec(spec, ctx)` 步骤：

1. **加载底版**：`spec.source.templateFile` base64 → ArrayBuffer → ExcelJS `Workbook.load`；
2. **定位 sheet**：按 `source.sheetName`（缺省第一个）；
3. **保留说明区**：若 `extras.keepSideNotes`，记录说明区单元格范围（解析期已算好，写入时跳过这些列）；
4. **逐行写入**：从 `dataStartRow` 起，对每条输出行 `row`，遍历 `spec.columns`：
   - **主源按 `row[col.colIndex]` 直接取**（`ctx.rows` 是 `generateOutputData` 产出的目标顺序数组，
     值已填在对应列位，不是源数据行）；主源空才回退；
   - 按 `format` 处理（`plain2` → 2 位小数金额清洗；`identity` → 身份证/手机号归一）；
   - 写入 `worksheet.getCell(dataRowIdx, colIndex + 1)`；
5. **返回 WorkbookLike**（与现有 `buildWorkbookForTemplate` 同构，export 管线无需改动）。

**保真红线**：引擎只写 `columns` 命中的单元格，其余单元格（样式、说明行、合并单元格、列宽）一律不碰。
这是"完全克隆原表"的核心保证。

### 4.4 解析预填（spec-parser.ts）

`parseTemplateFile(arrayBuffer): SpecDraft` 纯逻辑：

1. ExcelJS 加载 → 取目标 sheet → 定位表头行（默认第 1 行，可被 UI 覆盖）；
2. 读取表头文本数组 + 每列前 N 行样例值；
3. 复用现有 `core/mapping/column-detect.ts` 的列类型推断：
   - 单列命中关键词 → `source`；
   - 表头含多个身份词（如「手机号/身份证号」）→ 拆为 `source: idCard, fallback: phone`，
     记入 `warnings` 提示用户确认主次；
   - 金额列 → `format: plain2`（或用户确认）；
   - 未识别列 → `source: ''`，`confidence` 低，UI 高亮要求人工指定；
4. 探测说明区：表头行右侧/下方若出现「填表说明」「说明」等锚点 → `extras.keepSideNotes = true`，
   记录 `noteAnchor`；
5. 产出 `SpecDraft`，置信度与告警随草稿返回，UI 据此渲染确认界面。

**不追求全自动**：解析结果一律作为草稿，必须经用户在确认界面过目/微调后保存。低置信列强制人工确认。

### 4.5 存储与可控性（io 层）

- `template-storage.ts`：`localStorage` key `template-specs-v1`，结构
  `{ specs: Record<string, TemplateSpec>, version: number }`；
  - 读：内置 spec（随包，编译期常量）+ 用户 spec（本地）合并，**用户同 key 覆盖内置**；
  - 写：仅写用户 spec，内置 spec 不可改（保证官方模板可回滚——删掉本地覆盖即恢复）；
  - 用户可**停用**任一 spec（内置除外）：`enabled: false` 时卡片不展示、不导出。
- `template-transfer.ts`：导出/导入全部用户 spec（JSON），复用 `io/kb-transfer.ts` 的文件保存/读取模式。
- 内置 spec 随软件发布：`src/core/templates/builtin-specs/` 下放 JSON（或 ts 常量），
  奥赛斯模板文件 base64 一并内置。
- **单文件构建影响**：`build:single` 会把内联的 `dist-single/index.html` 重新打包，
  内置 spec 的 base64 模板文件会增大体积（奥赛斯模板约 9 KB → base64 约 12 KB，可忽略）。
  单文件模式下 localStorage 按文件来源隔离，与挂网版本的用户 spec 互不相通——
  这与现有知识库行为一致，不做特殊处理。

### 4.6 UI 变更

- `src/ui/steps/template.ts`：
  - 卡片渲染从 `TEMPLATES` 改为读合并后的 spec 列表；`CARD_ICONS` 保留为图标兜底表，
    spec 自带 `icon` 优先；
  - 新增「+ 添加平台模板」入口 → 进入模板管理器；
- `src/ui/template-manager.ts`（新文件）：
  - 上传平台模板 Excel → 调 `parseTemplateFile` → 展示 `SpecDraft` 确认表
    （列名 / 目标字段下拉 / 主源 / fallback / 置信度高亮）；
  - 用户确认 → 保存 spec；列表展示内置 + 用户模板（启用/停用、编辑、删除、导出备份）；
  - 全部走 `data-action` 事件委托，无内联 onclick（沿用 UI 规范）。

### 4.7 与现有 generateOutput 的衔接（关键）

`generateOutputData`（`src/core/generate/generate-output.ts`）现按 `tpl.fieldMap` + `tpl.headers`
做源→目标映射。**spec 化后统一为 `TemplateDefinition` 的一种实现**：

- `registry.ts` 的 `TemplateDefinition` 增加可选 `spec?: TemplateSpec` 字段；
- `getTemplate(key)` 返回的对象，其 `headers`/`fieldMap` **由 spec 派生**：
  - `headers = spec.columns.map(c => c.header)`；
  - `fieldMap = Object.fromEntries(spec.columns.map(c => [c.source, c.header]))`；
  - `fallback` 列（`idCard` + `phone` 争一列）在 `fieldMap` 中只登记主源 `idCard`
    （保证 `generateOutputData` 现有的 `hasIdentity` 检查照常工作）；
    `phone` 的兜底**不在 generateOutputData 阶段处理**，而在 `spec-engine` 写入阶段：
    当主源单元格为空时，从该行的 `OutputRowMeta.rawRow` + `typeToCol.phone` 取手机号补入
    （`ctx.meta` 已携带这两个字段，无需改 generateOutputData）；
- `buildWorkbook(ctx)`：有 `spec` → 走 `buildWorkbookFromSpec(spec, ctx)`；
  无 `spec`（现有 4 个）→ 走原 `builders` 分支，**行为逐字节不变**；
- `buildFileName(ctx)`：有 `spec` → 按 `naming.pattern` 渲染；无 → 原逻辑。

这样现有 4 个模板零改动、compare 基线零变化；新平台全走 spec 通道。

## 5. 奥赛斯 spec（第一份外部 spec）

```json
{
  "key": "aosaix",
  "name": "奥赛斯",
  "icon": "table",
  "desc": "佣金发放模板（保留填表说明）",
  "origin": "builtin",
  "source": {
    "templateFile": "<base64 xlsx>",
    "sheetName": "Sheet1",
    "headerRow": 0,
    "dataStartRow": 1
  },
  "columns": [
    { "header": "姓名", "colIndex": 0, "source": "name", "format": "raw" },
    { "header": "手机号/身份证号", "colIndex": 1, "source": "idCard", "fallback": "phone", "format": "identity" },
    { "header": "佣金", "colIndex": 2, "source": "amount", "format": "plain2" },
    { "header": "佣金摘要", "colIndex": 3, "source": "note", "format": "raw" }
  ],
  "extras": { "keepSideNotes": true, "noteAnchor": "填表说明：" },
  "naming": { "pattern": "{batchNo}_奥赛斯", "fallbackPattern": "奥赛斯_转换结果_{date}" }
}
```

## 6. 错误处理与红线

1. **迁移红线**：现有 4 个模板行为字节级不变——`npm run compare` 32 用例 × 各模式全绿才可发布；
   无 spec 的 `TemplateDefinition` 一律走原分支，不改一行。
2. **保真红线**：spec 引擎只写 `columns` 命中单元格；说明区、样式、合并单元格绝不覆盖。
3. **人工确认红线**：解析草稿必须经用户确认才保存，低置信列强制人工指定，不静默落盘。
4. **覆盖可回滚**：用户覆盖内置 spec 后，删除本地记录即恢复官方版本；内置 spec 不可删除。
5. **异常兜底**：模板文件损坏 / base64 解码失败 / sheet 缺失 → UI 报错并保留原文件，不生成半成品。
6. **金额精度**：`plain2` 与现有 `sanitizeAmount` 同口径，避免浮点误差。

## 7. 测试策略

- `spec-engine` 单测：克隆保真（说明区/样式不被覆盖）、fallback 列主备切换、plain2 精度；
- `spec-parser` 单测：奥赛斯模板解析出正确 4 列 + keepSideNotes + idCard/phone 合并列告警；
- `registry` 单测：spec 派生 headers/fieldMap 正确，无 spec 模板走原分支；
- 回归：`npm run test`（现有 475+ 全绿）、`npm run compare`（基线零变化）、
  `npm run build` + 奥赛斯端到端冒烟（上传模板→确认→导出→核对说明区保留）。

## 8. 非目标（YAGNI）

- 不做 DSL / 条件列 / 派生字段引擎（方案 C）；
- 不做全自动免确认接入；
- 不做云端模板市场（本地备份足够，未来有需求再扩展 io 层）；
- 不改现有 4 个模板的任何行为。
