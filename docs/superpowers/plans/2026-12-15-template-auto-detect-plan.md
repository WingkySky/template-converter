# 平台模板自动识别增强实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 上传平台模板后正确定位表头行（可被合并说明区/标题行遮挡），归一化列名后预填映射；说明区自动跳过并保留；版式保真由现有 clone 引擎承担，不改。

**Architecture:** 4 个 Task，按依赖排序：
- Task 1: `header-probe.ts`（合并区还原读行、表头打分探测、`normalizeHeader`）+ 单测；
- Task 2: `spec-parser.ts` 接线（探测替代 smartDetectTable、归一化匹配、说明区/告警/多 sheet）+ 新夹具 + parser 测试扩充；
- Task 3: 模板管理器上传引导与错误提示文案；
- Task 4: 保真测试 + 全量回归（typecheck / 单测 / compare 32 用例 224 产物 / build:single）。

**Tech Stack:** TypeScript / Vitest / ExcelJS 4.4.0 / tsx。设计依据：`docs/superpowers/specs/2026-12-15-template-auto-detect-design.md`。

**红线（全程有效）:**
1. `smartDetectTable`、`COL_KEYWORDS` 主体、`detectColumnMapping`、clone/builder 分发、注册表、备份格式一行不改；
2. `npm run compare` 32 用例 / 224 产物逐格一致，挂了立即停，不得重录基线；
3. 新夹具为 `tests/fixtures/templates/personal-payment-trial.xlsx`，`.gitignore` 需补 `!tests/fixtures/templates/*.xlsx` 豁免；
4. 不新增 npm 包。

---

### Task 1: header-probe 模块

**Files:**
- Create: `src/core/templates/header-probe.ts`
- Test: `tests/unit/templates/header-probe.test.ts`

- [x] **Step 1.1: 写失败测试**（构造合成 workbook：合并说明行 + 第 2 行表头 + 无数据；断言 `headerRowIndex=1`、`skippedRows=[0]`、`normalizeHeader('试算金额（元，必填）')==='试算金额'`；全部为说明文字时报错）

- [x] **Step 1.2: 确认红灯**

- [x] **Step 1.3: 实现**：`rowsFromWorksheetWithMerges`（`cell.isMerged` 从属格置空）、`probeHeaderRows`（前 30 行打分：整行合并排除、同值重复排除、含换行或 >30 字降权、独立非空格数与关键词命中加权）、`normalizeHeader`（去「必填/选填/单位/元」类括注、全角括号与空白归一）。找不到候选抛「未能定位表头行」。

- [x] **Step 1.4: 绿灯 + typecheck**

### Task 2: spec-parser 接线 + 夹具

**Files:**
- Modify: `src/core/templates/spec-parser.ts`
- Copy: `tests/fixtures/templates/personal-payment-trial.xlsx`（来自用户桌面文件，原文件不动）
- Modify: `.gitignore`（补 xlsx 豁免）
- Test: `tests/unit/templates/spec-parser.test.ts`（追加）

- [x] **Step 2.1: 写失败测试**（新夹具：`headerRow=1`、`dataStartRow=2`、7 列、映射 name/idCard/bankCard/amount/phone/note + 订单号留空、`keepSideNotes=true`、无数据行告警；奥塞斯旧用例不变）

- [x] **Step 2.2: 确认红灯**

- [x] **Step 2.3: 实现**：`parseTemplateFile` 改用 `rowsFromWorksheetWithMerges` + 探测结果；归一化表头送 `detectColumnMapping`，展示保留原文；说明区探测扩到跳过行；多 sheet 告警。

- [x] **Step 2.4: 绿灯 + typecheck**

### Task 3: UI 文案

**Files:**
- Modify: `src/ui/template-manager.ts`
- Test: `tests/unit/ui/template-manager.test.ts`（如涉及断言文案则同步）

- [x] **Step 3.1**: 上传引导改为「表头可在前 30 行，系统自动跳过说明区；右侧/下方说明文字会原样保留」；`parseErrorText` 兜底不再把「整理成标准表格」当第一建议。

- [x] **Step 3.2**: 相关单测绿。

### Task 4: 保真测试 + 全量回归

**Files:**
- Test: `tests/unit/templates/template-fidelity.test.ts`（新建）

- [x] **Step 4.1**: 用新夹具 spec 生成一次输出，逐项比对合并区域、列宽、行高、字体、数字格式、说明区与表头文字；数据从第 3 行写入、A 列为空。

- [x] **Step 4.2**: `npm run typecheck` / `npm test` 全绿 / `npm run compare`（沙箱下用临时副本去掉两行 `rmSync` 后 `npx tsx` 运行，跑完删副本）/ `npm run build:single` 成功。

- [x] **Step 4.3**: 提交。
