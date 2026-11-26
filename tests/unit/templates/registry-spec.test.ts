// registry spec 衔接测试：注册 spec 模板、命名渲染、无 spec 走原分支
import { describe, it, expect, beforeEach } from 'vitest';
import { TEMPLATES, getTemplate, registerSpecTemplate, buildWorkbookForTemplate, renderNaming } from '../../../src/core/templates/registry';
import { setupSpecTemplates } from '../../../src/core/templates/setup';
import type { TemplateSpec } from '../../../src/core/templates/spec-model';
import type { TemplateContext } from '../../../src/core/templates/registry';

// 统一 spec 后 TEMPLATES 是空容器，测试内先装内置 spec
setupSpecTemplates([]);

const MINI_XLSX_B64 = ''; // 命名/派生测试不构建工作簿，留空即可

function makeSpec(overrides: Partial<TemplateSpec> = {}): TemplateSpec {
  return {
    key: 'testplat', name: '测试平台', icon: 'table', desc: '测试',
    origin: 'user', enabled: true, generation: { mode: 'clone' },
    source: { templateFile: MINI_XLSX_B64, headerRow: 0, dataStartRow: 1 },
    columns: [
      { header: '姓名', colIndex: 0, source: 'name' },
      { header: '金额', colIndex: 1, source: 'amount', format: 'plain2' },
    ],
    extras: { keepSideNotes: false },
    naming: { pattern: '{batchNo}_测试平台', fallbackPattern: '测试平台_转换结果_{date}' },
    ...overrides,
  };
}

function makeCtx(batchNo = ''): TemplateContext {
  return {
    headers: ['姓名', '金额'], rows: [], meta: [], batchNo,
    kb: { shangSheMap: {}, configData: { taxSources: [], platforms: [] }, taskListData: [], lastUpdated: null },
    options: { plainAmount: true },
  };
}

describe('renderNaming', () => {
  it('有批次号用 pattern，无批次号用 fallbackPattern', () => {
    expect(renderNaming(makeSpec().naming, makeCtx('B001'), '测试平台')).toBe('B001_测试平台');
    expect(renderNaming(makeSpec().naming, makeCtx(''), '测试平台')).toMatch(/^测试平台_转换结果_\d{8}$/);
  });

  it('pattern 支持 {name} 和 {date}', () => {
    const spec = makeSpec({ naming: { pattern: '{name}-{date}-{batchNo}', fallbackPattern: '{name}' } });
    expect(renderNaming(spec.naming, makeCtx('X'), '测试平台')).toMatch(/^测试平台-\d{8}-X$/);
  });
});

describe('registerSpecTemplate', () => {
  it('注册后 getTemplate 返回由 spec 派生的 headers/fieldMap 与命名方法', () => {
    const spec = makeSpec();
    registerSpecTemplate(spec);
    const tpl = getTemplate('testplat');
    expect(tpl.headers).toEqual(['姓名', '金额']);
    expect(tpl.fieldMap).toEqual({ name: '姓名', amount: '金额' });
    expect(tpl.spec).toBe(spec);
    expect(tpl.supportsBatchNo).toBe(true);
    expect(tpl.buildFileName(makeCtx('B001'))).toBe('B001_测试平台');
  });

  it('fallback 列不进 fieldMap', () => {
    const spec = makeSpec({
      columns: [
        { header: '姓名', colIndex: 0, source: 'name' },
        { header: '身份', colIndex: 1, source: 'idCard', fallback: 'phone' },
      ],
    });
    registerSpecTemplate(spec);
    expect(getTemplate('testplat').fieldMap).toEqual({ name: '姓名', idCard: '身份' });
  });

  it('旧 4 模板已纳入统一 spec，fieldMap/headers 派生结果与原定义一致', () => {
    expect(getTemplate('yidao').headers).toEqual(['姓名', '身份证', '手机号', '开户银行', '银行卡号', '税前金额']);
    expect(getTemplate('yidao').fieldMap).toEqual({
      name: '姓名', idCard: '身份证', phone: '手机号', bankName: '开户银行', bankCard: '银行卡号', amount: '税前金额',
    });
    expect(getTemplate('yidao').spec?.generation).toEqual({ mode: 'builder', builder: 'yidao' });
    expect(getTemplate('yidao').supportsBatchNo).toBe(true);
    expect(getTemplate('youyi').supportsBatchNo).toBe(false);
  });

  it('重复注册同 key 覆盖旧定义', () => {
    registerSpecTemplate(makeSpec({ name: '旧' }));
    registerSpecTemplate(makeSpec({ name: '新' }));
    expect(getTemplate('testplat').name).toBe('新');
  });
});

describe('buildWorkbookForTemplate 分发', () => {
  it('builder 模式的旧模板仍走原 builders（yidao 工作簿可构建）', async () => {
    const wb = await buildWorkbookForTemplate('yidao', makeCtx());
    expect(wb).toBeTruthy();
  });
});
