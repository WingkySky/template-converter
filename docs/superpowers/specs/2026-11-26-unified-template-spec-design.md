# 统一模板 Spec 体系设计（终结双轨 + ZIP 总包备份）

- 日期：2026-11-26
- 状态：已获用户批准（方案 A：统一 spec 层 + 引擎内分发）
- 前序：`2026-11-26-template-config-design.md`（配置驱动模板系统，已落地 commit `6952668`）

## 1. 背景与问题

上一个迭代引入了配置驱动的 `TemplateSpec`，但它只覆盖新平台（奥赛斯），形成了**双轨制**：

| | 旧 4 模板（移步到岗/身边云/本公司/自定义） | 新模板（奥赛斯） |
|---|---|---|
| 定义 | 硬编码 `.ts`（`TemplateDefinition` 无 `spec`） | `TemplateSpec` 纯数据 |
| 注册 | `TEMPLATES` 静态字面量 | `registerSpecTemplate()` |
| 生成 | 原 `builders`（代码重建工作簿） | `spec-engine`（克隆底版填数据） |
| 可控 | 管理界面看不到、停不掉、备份不到 | 可停用/覆盖/备份 |
| 备份 | 无 | 独立 JSON（模板管理器内的第二入口） |

用户提出两个问题，本质是同一诉求：**终结双轨**——所有模板用同一套数据模型、同一个管理界面、同一个备份入口。

### 用户已确认的四个决策

1. **范围**：旧 4 模板全部纳入统一体系，终结双轨。
2. **基线**：守住现有导出结果的字节级一致（`npm run compare` 32 用例 / 224 产物零变化）。
3. **备份形态**：顶部「导出/导入备份」改为 **ZIP 总包**，内含知识库 Excel + 模板配置 JSON。
4. **可控边界**：旧模板可停用/启用、可改元数据（名称/图标/描述）、可随包备份；**不可改列映射**（改了会破基线）。内置不可删，删本地覆盖即恢复。

## 2. 目标 / 非目标

**目标**
- 调用方（注册表、管理界面、备份包）只看到一套 `TemplateSpec`。
- 生成层内部保留两条路径（`builder` / `clone`），但对外透明。
- 顶部一个备份入口覆盖知识库 + 全部模板配置。
- 现有 4 模板导出行为逐字节不变。

**非目标**
- 不给旧模板补 Excel 底版、不让旧模板走克隆引擎（会破基线）。
- 不开放旧模板的列映射编辑。
- 不改变 `generateOutputData` / 映射探测逻辑。

## 3. 数据模型改动（`spec-model.ts`）

### 3.1 `TemplateSpec` 增加 `generation` 判别式

```ts
export type Generation = 
  | { mode: 'builder'; builder: 'yidao'|'shenbianyun'|'youyi'|'custom' }
  | { mode: 'clone' };
```

- `generation.mode === 'builder'`：生成走原 builders，`source` 字段**缺省**（无底版）。
- `generation.mode === 'clone'`：生成走 `spec-engine`，`source` **必填**。

### 3.2 `source` 改为可选

`source?: { templateFile; sheetName?; headerRow; dataStartRow }`。
奥赛斯 spec 不变；4 个旧模板 spec 不带 `source`。

### 3.3 校验函数调整

- `isTemplateSpec`：根据 `generation.mode` 分支校验——`builder` 模式要求合法 `builder` 枚举；`clone` 模式要求 `source.templateFile/headerRow/dataStartRow` 合法（沿用现有校验）。
- **旧备份兼容**：`version:1` 的模板 JSON（spec 无 `generation`）在导入时由 `importSpecs` 补 `generation:{mode:'clone'}` 后再走 `isTemplateSpec`——保证昨天刚保存的本地配置不因升级失效。`isTemplateSpec` 本身仍严格要求 `generation`（新数据必须合规），兼容逻辑只在导入边界做。

### 3.4 内置 spec 文件

新增 4 个常量文件到 `src/core/templates/builtin-specs/`：

| 文件 | key | builder | 列映射来源 |
|---|---|---|---|
| `yidao.ts` | yidao | yidao | 原 `yidao.ts` 的 `headers` + `fieldMap` 转 `columns` |
| `shenbianyun.ts` | shenbianyun | shenbianyun | 同上 |
| `youyi.ts` | youyi | youyi | 同上 |
| `custom.ts` | custom | custom | 同上 |

每个 spec 的 `columns` 由 `headers`+`fieldMap` 机械转换：`{ header: fieldMap[type], colIndex: i, source: type }`（按 headers 顺序）。虽然 builder 模式不读 `columns`，但保留它们让 spec 自描述、且 `specToFields()` 派生结果与旧 `TemplateDefinition` 一致。
`supportsSplit` / `supportsBatchNo` 从旧定义搬到 spec 的 `capabilities` 字段（新增，可选，默认 `split:true, batchNo:false`）。
`naming`（逐一核对旧 `buildFileName`，输出必须一致）：
- `yidao`：`pattern:'{batchNo}_移步到岗'`，`fallbackPattern:'移步到岗_转换结果_{date}'`
- `shenbianyun`：`pattern:'{batchNo}_身边云'`，`fallbackPattern:'身边云_转换结果_{date}'`
- `youyi`：`pattern:'本公司_转换结果_{date}'`，`fallbackPattern:'本公司_转换结果_{date}'`（无 batchNo 分支）
- `custom`：`pattern:'自定义_转换结果_{date}'`，`fallbackPattern:'自定义_转换结果_{date}'`（注意：卡片显示名 `name` 是「自定义模版」，但旧代码用 `FILE_NAME='自定义'` 常量命名文件——两者不同，spec 里 `name` 保留「自定义模版」、`naming` 写死「自定义」）
`capabilities`：`yidao/shenbianyun/youyi/custom` 全部 `supportsSplit:true`；`supportsBatchNo` 仅 `yidao/shenbianyun` 为 `true`。

### 3.5 旧模板 `.ts` 文件瘦身

`yidao.ts` / `shenbianyun.ts` / `youyi.ts` / `custom.ts` 四个文件**删除**（其元数据/命名已被 spec 取代，生成函数直接由 `builders.ts` 提供）。`registry.ts` 不再 import 它们。

## 4. 生成引擎（`spec-engine.ts`）

`buildWorkbookFromSpec(spec, ctx)` 增加分发：

```ts
if (spec.generation.mode === 'builder') {
  return buildFromBuilder(spec.generation.builder, ctx); // 调原 builders，一行不改
}
// 原 clone 逻辑不变
```

`buildFromBuilder` 内部是既有 4 个 builder 的显式 switch（签名各异，不能用多态统一）：

| builder | 调用 |
|---|---|
| yidao | `buildYidaoWorkbook(ctx.headers, ctx.rows)` |
| shenbianyun | `buildShenbianyunWorkbookCore(ctx.headers, ctx.rows, ctx.batchNo, {...})` |
| youyi | `buildYouyiWorkbook(ctx.headers, ctx.rows, {kb, generateConfigSheet, generateTaskListSheet})` |
| custom | `buildGenericWorkbook(ctx.headers, ctx.rows)` |

依赖参数与当前 4 个模板 `.ts` 里的 `buildWorkbook` 完全一致——**纯搬运，不改调用参数**。

## 5. 注册表收敛（`registry.ts`）

- `TEMPLATES` 从静态 4 项改为**空对象**。
- `registerSpecTemplate()` 成为唯一注册入口，从 spec 派生所有字段（含 `capabilities` → `supportsSplit/supportsBatchNo`）。
- `TemplateDefinition.spec` 从可选改为必填（所有模板都有 spec）。
- `TemplateContext` 不变。

**compare 驱动器的硬约束（已核实）**：`tests/tools/legacy-driver.mjs` 的 `getLegacy()` 直接 `import('../../src/core/templates/registry')` 拿 `TEMPLATES`，**不调用** `setupSpecTemplates`。因此 `TEMPLATES` 改为空初始化后，必须在 `legacy-driver.mjs` 的 `getLegacy()` 里、`import registry` 之后补一次 `await import('../../src/core/templates/setup').then(m => m.setupSpecTemplates([]))`（只装内置 spec，输出与旧静态定义一致）。同理 `tests/unit/templates/registry-spec.test.ts` / `aosaix-integration.test.ts` 若依赖静态 4 项，需在测试内先调 setup。实施时以 `npm run compare` 全绿、521+ 单测全绿为准。

## 6. 可控管理层（`setup.ts` / `template-storage.ts` / `template-manager.ts`）

- `BUILTIN_SPECS` 从 `[aosaixSpec]` 扩为 5 项（4 旧 + 奥赛斯）。
- `setupSpecTemplates(userSpecs)`：`mergeSpecs(BUILTIN_SPECS, userSpecs)` 后，只对 `enabled` 的 spec 调 `registerSpecTemplate()`。停用的 spec 不注册 → 卡片不显示、不参与导出。
- 管理界面列表数据源统一为 `mergeSpecs(BUILTIN_SPECS, loadUserSpecs())`，旧模板出现在列表里。
- **可控边界**：对旧模板（`generation.mode==='builder'`）隐藏字段映射确认入口；编辑时只允许改 `name/icon/desc/enabled`。保存时从原 spec 继承 `columns/generation/naming/capabilities`，防止列映射被篡改。
- 内置 spec 的停用仍记在 `origin:'builtin'` 的本地覆盖里，导出备份时过滤掉（沿用现有语义）。

## 7. ZIP 总包备份（`io/`）

### 7.1 依赖

`jszip` 已在依赖树中（传递依赖），提升为 `package.json` 直接依赖。

### 7.2 导出（`exportBackupBundle()`）

1. 生成知识库 Excel：复用 `exportKBToExcel()` 的工作簿构建，但改为返回 `ArrayBuffer` 而非直接下载（抽出 `buildKBWorkbook(): XLSX.WorkBook`）。
2. 收集模板配置：`loadUserSpecs().filter(s => s.origin==='user')` → JSON `{version:2, specs}`（版本从 1 升 2，标记含 generation 字段）。
3. JSZip 打包：`知识库备份_YYYYMMDD.xlsx` + `模板配置.json`，下载 `全量备份_YYYYMMDD.zip`。
4. 知识库为空时仍可导出（只含模板配置），任一为空不阻断。

### 7.3 导入（`handleBundleImport(event)`）

- 识别 `.zip`：解压后按文件名/内容探测 `知识库备份*.xlsx` 与 `模板配置.json`，分别调用 `importKBFromWorkbook(wb)` 与 `importSpecs(json)`。
- **兼容旧入口**：`.xlsx` / `.xls` → 原 `handleKBImport` 路径；`.json` → 原 JSON 导入路径。不破坏存量备份。
- `index.html` 的 `kb-import-input` accept 增加 `.zip`；`kb-panel.ts` 的 `kb-btn-import` → `handleBundleImport`，`kb-btn-export` → `exportBackupBundle`。
- `importSpecs` 兼容 `version:1`：`specs` 里缺少 `generation` 的条目补 `generation:{mode:'clone'}` 再校验保存。
- 模板管理器内原有的 `tmExport`/`tmImportFile` 保留（单独备份模板仍然有用），但导出统一走 version 2 格式。

## 8. 测试策略

**新增单测**
- `spec-model`：新 spec 校验（`builder`/`clone` 分支）、旧格式拒绝、`capabilities` 派生。
- `spec-engine`：builder 模式 4 个 builder 各一例，断言返回 `WorkbookLike` 且内容与原 builder 一致（复用 compare 产物或直接对比 buffer）。
- `registry`：空初始化 + 全量注册；停用 spec 不进 `TEMPLATES`；`spec` 必填。
- `io`：ZIP 导出含两个文件、导入正确分发、旧 xlsx/json 兼容、`version:1` 旧模板 JSON 兼容（如决定保留）。
- 端到端：5 个内置 spec 全部能构建并命名。

**回归红线**
- `npm run typecheck` 干净。
- `npm test` 全绿（现有 521 + 新增）。
- `npm run compare` **32 用例 / 224 产物逐字节一致**——这是"守住基线"的硬指标。
- `npm run build` + `build:single` 成功。

## 9. 影响文件清单

| 文件 | 改动 |
|---|---|
| `src/core/templates/spec-model.ts` | 加 `generation`/`capabilities`，`source` 可选，校验分支 |
| `src/core/templates/spec-engine.ts` | builder 模式分发 |
| `src/core/templates/registry.ts` | `TEMPLATES` 空初始化、spec 必填、capabilities 派生 |
| `src/core/templates/setup.ts` | `BUILTIN_SPECS` 扩为 5 项、清空后注册 |
| `src/core/templates/builtin-specs/*.ts` | 新增 4 个旧模板 spec |
| `src/core/templates/{yidao,shenbianyun,youyi,custom}.ts` | 删除（若 compare 引用则改为 re-export spec） |
| `src/io/kb-transfer.ts` | 抽出 `buildKBWorkbook()` |
| `src/io/template-transfer.ts` | version 2、ZIP 总包导出/导入 |
| `src/ui/template-manager.ts` | 统一列表、builder 模式编辑限制 |
| `src/ui/steps/kb-panel.ts` | 顶部按钮接 ZIP 入口 |
| `index.html` | import accept 加 `.zip` |
| `package.json` | jszip 提为直接依赖 |
| `tests/` | 新增上述单测与端到端 |

## 10. 风险与兜底

1. **compare 基线被破**：最高优先级风险。builder 模式必须原样调用现有 builders，参数逐一对照旧 `.ts`；一旦 compare 有差异立即停，定位到具体 builder。
2. **循环依赖**：`spec-engine` 引入 builders 后，builders 是否反向依赖 registry？已确认 builders 只依赖 `types/kb/clean`，无环。
3. **ZIP 兼容性**：导入时先探测文件类型再分发，任何一步失败给出明确提示，不静默吞错。
4. **本地覆盖语义**：内置 spec 停用记录仍以 `origin:'builtin'` 存本地、不进备份，删除本地记录即恢复官方版。
