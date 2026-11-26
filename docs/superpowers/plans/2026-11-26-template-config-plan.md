# 配置驱动模板系统（TemplateSpec）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把模板从代码驱动改为配置驱动——定义纯数据 `TemplateSpec`，加一个通用引擎读 spec 克隆原表填数据；新平台接入 = 上传模板 Excel + 界面确认映射，零代码；奥赛斯做第一份 spec。

**Architecture:** 5 个 Task，按依赖排序：
- Task 1 定义 `TemplateSpec`/`ColumnSpec`/`SpecDraft` 类型（纯类型，零行为）；
- Task 2 实现 spec-engine（读 spec + 模板文件 → WorkbookLike，含 fallback/format/保真）；
- Task 3 实现 spec-parser（上传 Excel → 预填字段映射草稿 + 告警）；
- Task 4 实现 io 层（内置+本地覆盖存储、导出导入备份）与 registry 衔接（spec 派生 headers/fieldMap，无 spec 走原分支）；
- Task 5 UI 接线（模板卡片读 spec 列表、模板管理器上传/确认/编辑/停用/备份）+ 奥赛斯内置 spec + 端到端冒烟。

**Tech Stack:** TypeScript / Vitest / ExcelJS 4.4.0 / xlsx(SheetJS) / tsx（compare 基线工具）。设计依据：`docs/superpowers/specs/2026-11-26-template-config-design.md`。

**红线（全程有效）:**
1. 现有 4 个模板行为字节级不变：无 spec 的 `TemplateDefinition` 一律走原 builders 分支；
2. `npm run compare` 32 用例 × 各模式全绿才可发布；
3. spec 引擎只写 `columns` 命中单元格，说明区/样式/合并单元格绝不覆盖；
4. 解析草稿必须经用户确认才保存，低置信列强制人工指定；
5. 不引入新 npm 依赖（ExcelJS/SheetJS 已在依赖中）。

---

### Task 1: 类型定义（spec-model.ts）

**Files:**
- Create: `src/core/templates/spec-model.ts`
- Test: `tests/unit/templates/spec-model.test.ts`（类型守卫与派生函数）

- [ ] **Step 1.1: 定义 TemplateSpec 纯数据接口**

按 spec §4.2 定义 `TemplateSpec` / `ColumnSpec` / `SpecDraft` / `FormatKind`。要点：
- `source.templateFile` 为 base64 字符串；`headerRow`/`dataStartRow` 为 0-based；
- `columns[].fallback` 可选；`format` 为 `'raw'|'plain2'|'amount'|'identity'`；
- `enabled: boolean` 必有；`origin: 'builtin'|'user'`；
- 全部为可 JSON 序列化的纯数据（无函数、无 DOM 类型）。

- [ ] **Step 1.2: 写派生函数 specToDefinitionFields**

```ts
/** 从 spec 派生 registry 需要的 headers/fieldMap（主源优先，fallback 不登记） */
export function specToFields(spec: TemplateSpec): {
  headers: string[];
  fieldMap: Record<string, string>;
}
```
`fieldMap` 只登记每个 column 的 `source`（跳过空 source）；`fallback` 不进 fieldMap。

- [ ] **Step 1.3: 写失败测试**

```ts
describe('specToFields', () => {
  it('奥赛斯 spec 派生 4 列 headers，fieldMap 只登记主源不含 fallback', () => {
    const spec = makeAosaixSpec();
    const f = specToFields(spec);
    expect(f.headers).toEqual(['姓名', '手机号/身份证号', '佣金', '佣金摘要']);
    expect(f.fieldMap).toEqual({ name: '姓名', idCard: '手机号/身份证号', amount: '佣金', note: '佣金摘要' });
    expect(f.fieldMap).not.toHaveProperty('phone');
  });
});
```

- [ ] **Step 1.4: 跑测试确认失败→实现→通过**

`npm test -- tests/unit/templates/spec-model.test.ts`

---

### Task 2: spec-engine（克隆原表填数据）

**Files:**
- Create: `src/core/templates/spec-engine.ts`
- Test: `tests/unit/templates/spec-engine.test.ts`

- [ ] **Step 2.1: 写失败测试（保真 + fallback + 精度）**

```ts
describe('buildWorkbookFromSpec', () => {
  it('克隆原表：只写 columns 命中单元格，F 列填表说明与样式不变', async () => {
    const spec = makeAosaixSpec();  // templateFile 为测试用最小 xlsx base64
    const ctx = makeCtx({ rows: [['张三', /*idCard*/ '', '1234.5', '6月佣金']], meta: [...] });
    const wb = await buildWorkbookFromSpec(spec, ctx);
    const ws = wb.getWorksheet('Sheet1');
    expect(ws.getCell('F1').value).toBe('填表说明：');
    expect(ws.getCell('F2').value).toContain('请务必准确填写');
    expect(ws.getCell('A2').value).toBe('张三');
    expect(ws.getCell('B2').value).toBe('110101...');  // fallback 取到 phone
    expect(ws.getCell('C2').value).toBe(1234.5);
  });

  it('fallback 主源非空时不取备源', async () => { /* ... */ });
  it('plain2 金额保留 2 位小数、无浮点误差', async () => { /* ... */ });
  it('模板文件 base64 损坏时 reject 且信息可读', async () => { /* ... */ });
});
```

- [ ] **Step 2.2: 实现 buildWorkbookFromSpec**

```ts
export async function buildWorkbookFromSpec(
  spec: TemplateSpec, ctx: TemplateContext
): Promise<WorkbookLike>
```
步骤（严格按 spec §4.3）：
1. `Buffer.from(spec.source.templateFile, 'base64')` → `new ExcelJS.Workbook().xlsx.load(buf)`；
2. `spec.source.sheetName ? wb.getWorksheet(name) : wb.worksheets[0]`，缺失则 throw 可读错误；
3. `ctx.rows.forEach((row, i) => { const excelRow = spec.source.dataStartRow + i + 1; ... })`；
4. 每列：`const meta = ctx.meta[i]`，**主源值 = `row[col.colIndex]`**（`ctx.rows` 是 generateOutputData
   的目标顺序输出，值已在对应列位；不是源数据行，切勿用 typeToCol 索引它）；
   空则取 `meta.rawRow[meta.typeToCol[fallback]]`；按 `format` 处理：
   - `raw` → String；
   - `plain2`/`amount` → `sanitizeAmount`（复用 `core/clean/values`）；
   - `identity` → `cleanValue(val, 'idCard')`（现有身份证归一）；
5. `ws.getCell(excelRow, col.colIndex + 1).value = 处理后值`；
6. 返回 wb（WorkbookLike 形状与 registry 期望对齐，必要时 as 转换）。

**保真保证**：全程只调用 `getCell(r, c).value =`，不碰 `mergeCells`/样式/`eachRow`。

- [ ] **Step 2.3: 跑测试全绿**

`npm test -- tests/unit/templates/spec-engine.test.ts`

---

### Task 3: spec-parser（上传 Excel → 预填草稿）

**Files:**
- Create: `src/core/templates/spec-parser.ts`
- Test: `tests/unit/templates/spec-parser.test.ts`

- [ ] **Step 3.1: 写失败测试（奥赛斯模板实测）**

```ts
describe('parseTemplateFile', () => {
  it('奥赛斯模板：解析出 4 列，B 列拆为 idCard 主 + phone fallback 并给告警', async () => {
    const buf = fs.readFileSync('tests/fixtures/templates/aosaix.xls');
    const draft = await parseTemplateFile(buf);
    expect(draft.columns.map(c => c.header)).toEqual(['姓名', '手机号/身份证号', '佣金', '佣金摘要']);
    expect(draft.columns[1].source).toBe('idCard');
    expect(draft.columns[1].fallback).toBe('phone');
    expect(draft.extras.keepSideNotes).toBe(true);
    expect(draft.warnings.some(w => w.includes('手机号/身份证号'))).toBe(true);
  });
});
```

- [ ] **Step 3.2: 实现 parseTemplateFile**

```ts
export async function parseTemplateFile(arrayBuffer: ArrayBuffer): Promise<SpecDraft>
```
步骤（严格按 spec §4.4）：
1. ExcelJS 加载 → 第一张 sheet → 表头行默认 0（可被 UI 覆盖）；
2. 读表头文本 + 每列前 12 行非空样例；
3. 复用 `detectColumnMapping(header, samples)`（`core/mapping/column-detect`）推断列类型；
4. 表头含 ≥2 个身份词（`手机号.*身份证|身份证.*手机号`）→ 拆主源 `idCard` + `fallback: phone`，
   `warnings.push('列「X」含多个身份字段，已按优先身份证预填，请确认')`；
5. 金额列 → `format: 'plain2'`；未识别列 → `source: ''` + `confidence` 低 + warning；
6. 探测说明区：表头行右侧/下方 12 行内出现 `填表说明|说明|注意` → `keepSideNotes = true` 并记 `noteAnchor`；
7. 打包成 `SpecDraft`：key/name 留空待用户填，`source.templateFile` 为输入 buffer 的 base64。

- [ ] **Step 3.3: 跑测试全绿**

`npm test -- tests/unit/templates/spec-parser.test.ts`

---

### Task 4: io 层 + registry 衔接

**Files:**
- Create: `src/io/template-storage.ts`
- Create: `src/io/template-transfer.ts`
- Modify: `src/core/templates/registry.ts`（`TemplateDefinition` 加可选 `spec`；新增 `registerSpecTemplate`/`getAllTemplates`；导出合并逻辑纯函数供 io 调用）
- Test: `tests/unit/templates/registry-spec.test.ts`、`tests/unit/io/template-storage.test.ts`

- [ ] **Step 4.1: 写失败测试（合并覆盖 + 派生 + 无 spec 走原分支）**

```ts
describe('合并 spec', () => {
  it('用户同 key 覆盖内置；停用的 spec 不出现在启用列表', () => {
    const builtin = [makeAosaixSpec()];
    const user = [{ ...makeAosaixSpec(), enabled: false, name: '奥赛斯-改' }];
    const merged = mergeSpecs(builtin, user);
    expect(merged.find(s => s.key === 'aosaix').name).toBe('奥赛斯-改');
    expect(enabledSpecs(merged).some(s => s.key === 'aosaix')).toBe(false);
  });
  it('无 spec 的 TemplateDefinition headers/fieldMap 与现状逐字节一致', () => { /* ... */ });
});
```

- [ ] **Step 4.2: 实现 io/template-storage.ts**

```ts
const KEY = 'template-specs-v1';
export function loadUserSpecs(): TemplateSpec[]      // localStorage 读 + schemaVersion 校验，损坏返回 []
export function saveUserSpec(spec: TemplateSpec): void
export function deleteUserSpec(key: string): void    // 删本地覆盖 → 恢复内置
export function mergeSpecs(builtin: TemplateSpec[], user: TemplateSpec[]): TemplateSpec[]
export function enabledSpecs(specs: TemplateSpec[]): TemplateSpec[]
```
注：`mergeSpecs`/`enabledSpecs` 为纯函数，放 `core/templates/spec-model.ts` 更合适（core 无 storage 依赖）；io 层只做 localStorage 读写。按此调整文件归属。

- [ ] **Step 4.3: 实现 io/template-transfer.ts**

复用 `io/kb-transfer.ts` 的 `saveFile`/文件选择模式：
```ts
export async function exportSpecs(specs: TemplateSpec[]): Promise<void>  // 导出 JSON
export async function importSpecs(file: File): Promise<TemplateSpec[]>   // 校验 schema 后返回
```

- [ ] **Step 4.4: registry 衔接**

```ts
export interface TemplateDefinition {
  // 现有字段全部保留
  spec?: TemplateSpec;   // 新增：有 spec 者优先走引擎
}
export function registerSpecTemplate(spec: TemplateSpec): void {
  const { headers, fieldMap } = specToFields(spec);
  TEMPLATES[spec.key] = {
    key: spec.key, name: spec.name, icon: spec.icon, desc: spec.desc,
    headers, fieldMap, spec,
    async buildWorkbook(ctx) { return buildWorkbookFromSpec(spec, ctx); },
    buildFileName(ctx) { return renderNaming(spec.naming, ctx); },
    supportsSplit: true, supportsBatchNo: spec.naming.pattern.includes('{batchNo}'),
  };
}
```
`buildWorkbookForTemplate`/`buildFileNameForTemplate` 主分发函数**不改**——它们只调 `getTemplate(key)` 的方法，spec 模板把自己注册进去即可。
`renderNaming` 按 pattern 替换 `{batchNo}`/`{name}`/`{date}`（date 用现有 `getTodayStr()`）。

- [ ] **Step 4.5: 跑测试 + compare 基线**

`npm test -- tests/unit/templates/registry-spec.test.ts tests/unit/io/template-storage.test.ts`
`npm run compare` —— 必须全绿（现有 4 模板零变化）。

---

### Task 5: UI 接线 + 奥赛斯 spec + 端到端

**Files:**
- Modify: `src/ui/steps/template.ts`（卡片读合并 spec 列表；新增「+ 添加平台模板」入口）
- Create: `src/ui/template-manager.ts`（上传/确认/编辑/停用/删除/备份）
- Create: `src/core/templates/builtin-specs/aosaix.json`（奥赛斯 spec + 模板 base64）
- Modify: `src/main.ts`（装配模板管理器 init 与事件委托）
- Modify: `src/style.css`（模板管理器样式）
- Test: `tests/e2e/aosaix-smoke.test.ts`（可选，或用 IAB 手动冒烟）

- [ ] **Step 5.1: 生成奥赛斯内置 spec 数据**

从 `C:/Users/Ifesco/Desktop/佣金发放-佣金账户模板.xls` 读 base64，按 spec §5 的 JSON 结构写入
`src/core/templates/builtin-specs/aosaix.json`。测试样例复制到 `tests/fixtures/templates/aosaix.xls`。

- [ ] **Step 5.2: 模板卡片读 spec 列表**

`src/ui/steps/template.ts` 的 `showTemplateStep()`：数据源从 `TEMPLATES` 改为
`Object.values(TEMPLATES).filter(t => !t.spec || t.spec.enabled)`；图标 `t.spec?.icon ?? CARD_ICONS[key] ?? 'table'`；
新增「+ 添加平台模板」按钮 `data-action="openTemplateManager"`。

- [ ] **Step 5.3: 模板管理器 UI**

`src/ui/template-manager.ts`，事件委托规范（无内联 onclick）：
- `uploadTemplate`：文件 input → `arrayBuffer()` → `parseTemplateFile` → 渲染 SpecDraft 确认表；
- 确认表：每列 `header` + `source` 下拉（现有 ColType 选项）+ `fallback` 下拉 + 置信度标记；
  B 列类合并列高亮告警；
- `saveSpec`：用户填 key/name → `saveUserSpec` → `registerSpecTemplate` → 刷新模板卡片；
- 列表：内置 + 用户 spec，支持停用/启用（内置不删）、编辑、删除（仅用户）、导出备份、导入备份；
- 全部经 `delegateAction` 挂在管理器容器上。

- [ ] **Step 5.4: main.ts 装配 + 样式**

`src/main.ts` 调 `initTemplateManager()`；`src/style.css` 补管理器面板样式（沿用现有 CSS 变量/组件形态）。

- [ ] **Step 5.5: 全量回归**

```bash
npm run typecheck      # tsc --noEmit 零错误
npm test               # 全部单测全绿（原 475+ 新增）
npm run compare        # 32 用例基线零变化
npm run build          # 构建成功
```
IAB 冒烟：打开 dev server → 上传奥赛斯模板 → 确认映射 → 导入一份样例数据 → 导出 →
核对 F 列填表说明保留、B 列身份证优先/手机号兜底、C 列金额 2 位小数、文件名含批次号。

- [ ] **Step 5.6: 提交**

按项目规范 commit（docs + code 分开或合并，遵循现有习惯）。

---

## 交付检查清单

- [ ] `npm run typecheck` 零错误
- [ ] `npm test` 全绿
- [ ] `npm run compare` 基线零变化
- [ ] `npm run build` + `npm run build:single` 成功
- [ ] 奥赛斯端到端冒烟通过（说明区保真、fallback 生效、金额精度、命名）
- [ ] 现有 4 模板行为零变化
- [ ] 设计文档与实施计划均入库
