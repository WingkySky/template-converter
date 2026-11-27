# 统一模板 Spec 体系（终结双轨 + ZIP 总包）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 终结双轨——旧 4 模板也转成 `TemplateSpec`（`generation.mode:'builder'`，生成仍走原 builders），所有模板共用单一注册入口、单一管理界面、单一 ZIP 备份入口；现有导出字节级不变。

**Architecture:** 5 个 Task，按依赖排序：
- Task 1: `spec-model` 加 `generation`/`capabilities`，`source` 可选，校验分支 + version:1 兼容辅助；
- Task 2: 4 个旧模板内置 spec + `spec-engine` builder 模式分发（原 builders 一行不改）；
- Task 3: `registry` 收敛为单一注册入口（`TEMPLATES` 空初始化）+ `setup` 装配 5 内置 spec + compare driver 补 setup；
- Task 4: ZIP 总包备份（jszip 提直接依赖、kb-transfer 抽 buildKBWorkbook、template-transfer 改 v2、顶部按钮接线）；
- Task 5: 管理界面统一列表 + builder 模式编辑限制 + 全量回归。

**Tech Stack:** TypeScript / Vitest / ExcelJS 4.4.0 / xlsx(SheetJS) / jszip 3.10.1 / tsx（compare 基线工具）。设计依据：`docs/superpowers/specs/2026-11-26-unified-template-spec-design.md`。

**红线（全程有效）:**
1. `npm run compare` 32 用例 / 224 产物逐字节一致——builder 模式调原 builders 的参数逐一对照旧 `.ts`，不改一行逻辑；
2. 任一时刻 compare 挂了立即停，定位到具体 builder，不得重录基线；
3. 用户 spec 的旧 JSON（version:1，无 `generation`）导入时必须补 `generation:'clone'` 后保存，不能丢；
4. 不新增 npm 包（jszip 已在依赖树，仅提为直接依赖）；
5. 内置 spec 停用记录仍以 `origin:'builtin'` 存本地、不进备份。

---

### Task 1: spec-model 扩展（generation / capabilities / 可选 source）

**Files:**
- Modify: `src/core/templates/spec-model.ts`
- Test: `tests/unit/templates/spec-model.test.ts`（追加）

- [ ] **Step 1.1: 写失败测试**

追加到 `tests/unit/templates/spec-model.test.ts`：

```ts
describe('generation 判别式', () => {
  it('builder 模式 spec 无 source 也合法；clone 模式无 source 非法', () => {
    const base = makeAosaixSpec();
    const builderSpec = { ...base, generation: { mode: 'builder', builder: 'yidao' }, source: undefined };
    expect(isTemplateSpec(builderSpec)).toBe(true);
    expect(isTemplateSpec({ ...base, generation: { mode: 'clone' }, source: undefined })).toBe(false);
  });
  it('非法 builder 名被拒', () => {
    expect(isTemplateSpec({ ...makeAosaixSpec(), generation: { mode: 'builder', builder: 'bogus' } })).toBe(false);
  });
  it('缺 generation 的 spec 被拒（新数据必须合规）', () => {
    const { generation: _g, ...legacy } = makeAosaixSpec();
    expect(isTemplateSpec(legacy)).toBe(false);
  });
});
describe('version:1 兼容辅助', () => {
  it('upgradeLegacySpec 给无 generation 的 spec 补 clone', () => {
    const { generation: _g, ...legacy } = makeAosaixSpec();
    const upgraded = upgradeLegacySpec(legacy);
    expect(upgraded.generation).toEqual({ mode: 'clone' });
    expect(isTemplateSpec(upgraded)).toBe(true);
  });
});
```

- [ ] **Step 1.2: 确认红灯**

`npx vitest run tests/unit/templates/spec-model.test.ts 2>&1 | tail -10` → 因 `generation` 不在模型/函数不存在而失败。

- [ ] **Step 1.3: 实现**

`src/core/templates/spec-model.ts`：
- 加 `export type Generation = { mode:'builder'; builder:'yidao'|'shenbianyun'|'youyi'|'custom' } | { mode:'clone' }`；
- 加 `export interface Capabilities { supportsSplit: boolean; supportsBatchNo: boolean }`；
- `TemplateSpec` 加 `generation: Generation`、`capabilities?: Capabilities`，`source?` 改为可选；
- `isTemplateSpec` 按 `generation.mode` 分支：builder 模式校验 `builder` 枚举；clone 模式要求 `source.templateFile/headerRow/dataStartRow`（沿用现有校验）；
- 加 `export function upgradeLegacySpec(value: TemplateSpec): TemplateSpec`——缺 `generation` 时补 `{mode:'clone'}`，已有则原样返回。

- [ ] **Step 1.4: 绿灯 + 回归**

`npx vitest run tests/unit/templates/spec-model.test.ts 2>&1 | tail -8` 全绿；`npm run typecheck` 干净（现有 `aosaixSpec` 需补 `generation: {mode:'clone'}`）。

---

### Task 2: 旧模板内置 spec + spec-engine builder 模式

**Files:**
- Create: `src/core/templates/builtin-specs/yidao.ts`、`shenbianyun.ts`、`youyi.ts`、`custom.ts`
- Modify: `src/core/templates/spec-engine.ts`
- Test: `tests/unit/templates/builder-spec.test.ts`（新建）

- [ ] **Step 2.1: 写失败测试**

新建测试，先用 ExcelJS/xlsx 造最小 rows，对 4 个旧 spec 分别调 `buildWorkbookFromSpec(spec, ctx)`，断言：
- 返回的 `WorkbookLike` 有内容（非 `__exceljsBuffer` 即 xlsx buffer）；
- 与直接调对应 builder（`buildYidaoWorkbook` 等）的输出**字节一致**（buffer 对比）。

```ts
const cases = [
  ['yidaoSpec', buildYidaoWorkbook],
  // ... shenbianyun / youyi / custom
] as const;
for (const [spec, fn] of cases) {
  expect(await buildWorkbookFromSpec(spec, ctx)).toEqual(await fn(ctx.headers, ctx.rows));
}
```

（shenbianyun/youyi 的 deps 按旧 `.ts` 原样传入，`plainAmount:false`、`kb: loadKB()`）

- [ ] **Step 2.2: 确认红灯**

`npx vitest run tests/unit/templates/builder-spec.test.ts` → 缺 spec 文件与 builder 分发。

- [ ] **Step 2.3: 写 4 个内置 spec**

从现有 `src/core/templates/{yidao,shenbianyun,youyi,custom}.ts` 逐一搬运元数据，产出 `builtin-specs/*.ts`。示例（yidao）：

```ts
import type { TemplateSpec } from '../spec-model';
export const yidaoSpec: TemplateSpec = {
  key: 'yidao', name: '移步到岗', icon: 'rocket', desc: '简洁模版，6列核心信息（保留模版结构）',
  origin: 'builtin', enabled: true,
  generation: { mode: 'builder', builder: 'yidao' },
  capabilities: { supportsSplit: true, supportsBatchNo: true },
  columns: [
    { header: '姓名', colIndex: 0, source: 'name' },
    { header: '身份证', colIndex: 1, source: 'idCard' },
    { header: '手机号', colIndex: 2, source: 'phone' },
    { header: '开户银行', colIndex: 3, source: 'bankName' },
    { header: '银行卡号', colIndex: 4, source: 'bankCard' },
    { header: '税前金额', colIndex: 5, source: 'amount' },
  ],
  naming: { pattern: '{batchNo}_移步到岗', fallbackPattern: '移步到岗_转换结果_{date}' },
};
```

其余 3 个按同一模式：
- `shenbianyun`：`headers`/`fieldMap` 从旧文件逐字搬运（注意"商户订单号（非必填）"与"任务ID（条件必填）"两列无源字段 → `source:''`），`capabilities:{supportsSplit:true,supportsBatchNo:true}`，命名同上模式；
- `youyi`：17 列按旧 fieldMap 顺序搬，`capabilities:{supportsSplit:true,supportsBatchNo:false}`，`naming:{pattern:'本公司_转换结果_{date}',fallbackPattern:'本公司_转换结果_{date}'}`；
- `custom`：`headers:['姓名','身份证','手机号','开户银行','银行卡号','税前金额','备注']`（读旧 custom.ts 确认），`capabilities:{supportsSplit:true,supportsBatchNo:false}`，命名用"自定义_转换结果_{date}"。

- [ ] **Step 2.4: spec-engine 加 builder 分发**

`buildWorkbookFromSpec` 开头：

```ts
if (spec.generation.mode === 'builder') {
  return buildFromBuilder(spec.generation.builder, ctx);
}
```

`buildFromBuilder` 内部 switch，**参数逐一照抄旧 `.ts`**（这是 compare 红线）：

```ts
function buildFromBuilder(builder: BuilderKind, ctx: TemplateContext): Promise<WorkbookLike> {
  switch (builder) {
    case 'yidao': return Promise.resolve(buildYidaoWorkbook(ctx.headers, ctx.rows));
    case 'shenbianyun': return buildShenbianyunWorkbookCore(ctx.headers, ctx.rows, ctx.batchNo,
      { plainAmount: ctx.options.plainAmount });
    case 'youyi': return Promise.resolve(buildYouyiWorkbook(ctx.headers, ctx.rows,
      { kb: ctx.kb, generateConfigSheet, generateTaskListSheet } as never));
    case 'custom': return Promise.resolve(buildGenericWorkbook(ctx.headers, ctx.rows));
  }
}
```

- [ ] **Step 2.5: 绿灯 + 回归**

`npx vitest run tests/unit/templates/builder-spec.test.ts` 全绿；`npm run typecheck` 干净。

---

### Task 3: registry 收敛 + setup 装配 + compare driver 补 setup

**Files:**
- Modify: `src/core/templates/registry.ts`、`src/core/templates/setup.ts`、`tests/tools/legacy-driver.mjs`
- Delete: `src/core/templates/{yidao,shenbianyun,youyi,custom}.ts`
- Test: `tests/unit/templates/registry-spec.test.ts`、`tests/unit/templates/aosaix-integration.test.ts`（追加/调整）

- [ ] **Step 3.1: 写失败测试**

在 `registry-spec.test.ts` 追加：
- `TEMPLATES` 在 setup 前为空对象；
- `setupSpecTemplates([])` 后 5 个内置 spec 全部注册（`yidao/shenbianyun/youyi/custom/aosaix`）；
- 停用的内置 spec 不注册（本地覆盖 `enabled:false`）；
- `registerSpecTemplate` 派生的 `supportsBatchNo/supportsSplit` 与 spec.capabilities 一致。

- [ ] **Step 3.2: 确认红灯**

`npx vitest run tests/unit/templates/registry-spec.test.ts` → `TEMPLATES` 仍静态 4 项。

- [ ] **Step 3.3: registry 收敛**

- `TEMPLATES` 改为 `export const TEMPLATES: Record<string, TemplateDefinition> = {}`；
- 删 4 个旧模板文件的 import；
- `TemplateDefinition.spec` 从 `spec?` 改为 `spec: TemplateSpec`；
- `registerSpecTemplate` 从 `spec.capabilities ?? {supportsSplit:true,supportsBatchNo:false}` 派生两个 supports 字段；`buildWorkbook` 统一调 `buildWorkbookFromSpec(spec, ctx)`；`buildFileName` 仍用 `renderNaming`。

- [ ] **Step 3.4: setup 装配 5 内置**

`BUILTIN_SPECS = [yidaoSpec, shenbianyunSpec, youyiSpec, customSpec, aosaixSpec]`（顺序即卡片展示顺序，与旧 TEMPLATES 一致，aosaix 排最后）。
`setupSpecTemplates(userSpecs)` 内先 `for (const k of Object.keys(TEMPLATES)) delete TEMPLATES[k]` 清空，再按 `mergeSpecs` 结果注册 enabled spec。

- [ ] **Step 3.5: compare driver 补 setup（关键）**

`tests/tools/legacy-driver.mjs` 的 `getLegacy()` 里，在 `const registryMod = await import(...)` 之后加：

```js
const { setupSpecTemplates } = await import('../../src/core/templates/setup');
setupSpecTemplates([]); // 只装内置 spec，输出与旧静态定义一致
```

- [ ] **Step 3.6: 删除旧模板文件**

确认无其他引用（已核实只有 registry import）后删除 `src/core/templates/{yidao,shenbianyun,youyi,custom}.ts`。

- [ ] **Step 3.7: 全量回归（最高优先级）**

`npm run typecheck` 干净 → `npx vitest run tests/unit/templates/` 全绿 → `npm run compare 2>&1 | tail -5` **32 用例 / 224 产物零差异**。
若 compare 有差异：**立即停**，diff 到具体 builder，不得重录基线。

---

### Task 4: ZIP 总包备份

**Files:**
- Modify: `package.json`（jszip 提直接依赖）、`src/io/kb-transfer.ts`、`src/io/template-transfer.ts`、`src/ui/steps/kb-panel.ts`、`index.html`
- Test: `tests/unit/io/bundle-transfer.test.ts`（新建）

- [ ] **Step 4.1: 写失败测试**

新建测试（jsdom 环境或 mock Blob/URL.createObjectURL）：
- `exportBackupBundle()` 产出的 zip 解压后含 `知识库备份_*.xlsx` 和 `模板配置.json`；
- `模板配置.json` 的 `version` 为 2，用户 spec 完整（含 base64）；
- `handleBundleImport` 对 zip 分发到两个 import；对旧 xlsx/json 仍走原路径；
- `importSpecs` 吃 version:1 JSON 时给 spec 补 `generation:{mode:'clone'}`。

- [ ] **Step 4.2: 确认红灯**

`npx vitest run tests/unit/io/bundle-transfer.test.ts` → 函数不存在。

- [ ] **Step 4.3: 依赖 + kb-transfer 抽取**

`package.json` dependencies 加 `"jszip": "^3.10.1"`（已在 node_modules/lock，无需 npm install）。
`kb-transfer.ts` 把 `exportKBToExcel()` 的工作簿构建抽成 `export function buildKBWorkbook(): XLSX.WorkBook | null`（知识库空返回 null），`exportKBToExcel()` 改为调它并 `XLSX.writeFile`——原行为不变。

- [ ] **Step 4.4: template-transfer 实现 ZIP 总包**

```ts
import JSZip from 'jszip';
export async function exportBackupBundle(): Promise<void> {
  const zip = new JSZip();
  const wb = buildKBWorkbook();
  if (wb) zip.file(`知识库备份_${dateStr}.xlsx`, XLSX.write(wb, { type:'array', bookType:'xlsx' }));
  const specs = loadUserSpecs().filter(s => s.origin === 'user');
  if (specs.length) zip.file('模板配置.json', JSON.stringify({ version:2, specs }, null, 2));
  if (!wb && !specs.length) { alert('知识库和模板配置都为空，无需备份'); return; }
  const blob = await zip.generateAsync({ type:'blob' });
  // 触发下载 全量备份_YYYYMMDD.zip
}
export async function handleBundleImport(event: Event): Promise<void> {
  const file = ...;
  if (file.name.endsWith('.zip')) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    for (const [name, entry] of Object.entries(zip.files)) {
      if (entry.dir) continue;
      const data = await entry.async('arraybuffer');
      if (/知识库备份.*\.xlsx$/.test(name)) importKBFromWorkbook(XLSX.read(data, {type:'array'}));
      else if (name.endsWith('模板配置.json')) { const n = importSpecs(await entry.async('string')); ... }
    }
    alert('全量备份导入完成');
  } else {
    handleKBImport(event); // 兼容旧 xlsx/json
  }
}
```

`importSpecs` 里对每条 spec 先 `upgradeLegacySpec(s)` 再校验保存。

- [ ] **Step 4.5: UI 接线**

`index.html` 的 `kb-import-input` accept 改 `.xlsx,.xls,.json,.zip`；
`kb-panel.ts`：import 改 `exportBackupBundle, handleBundleImport`，`kb-btn-export` → `exportBackupBundle`，`kb-import-input` change → `handleBundleImport`。

- [ ] **Step 4.6: 绿灯 + 回归**

`npx vitest run tests/unit/io/bundle-transfer.test.ts` 全绿；`npm run typecheck` 干净；`npm run compare` 仍零差异。

---

### Task 5: 管理界面统一 + 全量回归

**Files:**
- Modify: `src/core/templates/setup.ts`（导出合并后的 spec 列表）、`src/ui/template-manager.ts`、`src/ui/steps/template.ts`
- Test: 端到端（新建 `tests/unit/templates/unified-integration.test.ts`）

- [ ] **Step 5.1: 写失败测试**

新建测试断言：5 个内置 spec 全部可被 `setupSpecTemplates` 注册、`buildWorkbookForTemplate` 对 5 个 key 都能产出 WorkbookLike、`buildFileNameForTemplate` 对 4 个旧 key 的命名与旧 `buildFileName` 逐字一致。

- [ ] **Step 5.2: 确认红灯**

`npx vitest run tests/unit/templates/unified-integration.test.ts` → 缺导出/注册不全。

- [ ] **Step 5.3: setup 导出统一列表**

`export function allSpecs(userSpecs: TemplateSpec[]): TemplateSpec[] { return mergeSpecs(BUILTIN_SPECS, userSpecs); }`；`template-manager.ts` 的列表数据源改用它（替换 `[...BUILTIN_SPECS, ...user]`）。

- [ ] **Step 5.4: builder 模式编辑限制**

`draftFormHTML` 只在 `generation.mode==='clone'` 时显示列映射表；builder 模式显示只读提示"内置模板的列映射由平台格式固定，不可修改"。保存时对 builder 模式 spec 强制从 `BUILTIN_SPECS` 取回 `columns/generation/naming/capabilities`，只保留用户在界面改的 `name/icon/desc/enabled`。

- [ ] **Step 5.5: 模板卡片数据源**

`template.ts` 的 `TEMPLATES` 遍历已经天然覆盖 5 个内置（setup 注册后），无需改代码；确认 `CARD_ICONS` 兜底 `tpl.spec?.icon` 即可（现有代码已支持）。

- [ ] **Step 5.6: 全量回归（发布闸门）**

```bash
npm run typecheck        # 干净
npm test                 # 全绿（现有 521 + 新增）
npm run compare          # 32 用例 / 224 产物零差异
npm run build            # 成功
npm run build:single     # 成功，dist-single/index.html 更新
```

- [ ] **Step 5.7: 浏览器冒烟**

启动 dev server，确认：模板步骤显示 5 个卡片（含奥塞斯）；管理界面列出 5 个内置；顶部导出产生 zip，导入 zip 能还原。

---

### 交付检查清单

- [ ] 5 个内置 spec 全部注册、管理界面可见
- [ ] 旧 4 模板 `generation.mode==='builder'`，走原 builders
- [ ] `npm run compare` 224 产物零变化
- [ ] ZIP 总包导出/导入可用，兼容旧单文件备份
- [ ] 工作日志更新 `.workbuddy/memory/2026-11-26.md`
