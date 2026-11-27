// 统一 spec 端到端（2026-11-26）：5 个内置 spec 全部注册、可构建、命名与原定义逐字一致
import { describe, it, expect, beforeAll } from 'vitest';
import { setupSpecTemplates, BUILTIN_SPECS } from '../../../src/core/templates/setup';
import { TEMPLATES, getTemplate, buildWorkbookForTemplate, buildFileNameForTemplate, type TemplateContext } from '../../../src/core/templates/registry';

function makeCtx(): TemplateContext {
  return {
    headers: ['姓名', '身份证', '手机号', '开户银行', '银行卡号', '税前金额'],
    rows: [['张三', '110101199001011234', '13800138000', '工商银行', '6222000000000001', '1234.50']],
    meta: [{ fileName: 'x.xlsx', sheetName: 'Sheet1', rawRow: [], typeToCol: {} }],
    batchNo: 'B001',
    kb: { shangSheMap: {}, configData: { taxSources: [], platforms: [] }, taskListData: [], lastUpdated: null },
    options: { plainAmount: true },
  };
}

beforeAll(() => { setupSpecTemplates([]); });

describe('5 个内置 spec 统一注册', () => {
  it('BUILTIN_SPECS 含 4 旧 + 奥塞斯，顺序与旧 TEMPLATES 一致', () => {
    expect(BUILTIN_SPECS.map(s => s.key)).toEqual(['yidao', 'shenbianyun', 'youyi', 'custom', 'aosaix']);
    expect(Object.keys(TEMPLATES)).toEqual(['yidao', 'shenbianyun', 'youyi', 'custom', 'aosaix']);
  });

  it('每个 key 都有 spec 且可构建 WorkbookLike', async () => {
    for (const spec of BUILTIN_SPECS) {
      expect(getTemplate(spec.key).spec).toBe(spec);
      const wb = await buildWorkbookForTemplate(spec.key, makeCtx());
      expect(wb).toBeTruthy();
    }
  });

  it('旧 4 模板命名与原 buildFileName 逐字一致（含批次号/无批次号）', () => {
    const ctx = makeCtx();
    expect(buildFileNameForTemplate('yidao', 'xlsx', ctx)).toBe('B001_移步到岗.xlsx');
    expect(buildFileNameForTemplate('shenbianyun', 'xlsx', ctx)).toBe('B001_身边云.xlsx');
    expect(buildFileNameForTemplate('youyi', 'xlsx', ctx)).toMatch(/^本公司_转换结果_\d{8}\.xlsx$/);
    expect(buildFileNameForTemplate('custom', 'xlsx', ctx)).toMatch(/^自定义_转换结果_\d{8}\.xlsx$/);
    const noBatch = { ...ctx, batchNo: '' };
    expect(buildFileNameForTemplate('yidao', 'xlsx', noBatch)).toMatch(/^移步到岗_转换结果_\d{8}\.xlsx$/);
    expect(buildFileNameForTemplate('custom', 'xlsx', noBatch)).toMatch(/^自定义_转换结果_\d{8}\.xlsx$/);
  });

  it('停用内置 spec 后从 TEMPLATES 消失，再启用恢复', () => {
    const youyi = BUILTIN_SPECS.find(s => s.key === 'youyi')!;
    setupSpecTemplates([{ ...youyi, enabled: false }]);
    expect(TEMPLATES['youyi']).toBeUndefined();
    setupSpecTemplates([]);
    expect(TEMPLATES['youyi']).toBeTruthy();
  });
});
