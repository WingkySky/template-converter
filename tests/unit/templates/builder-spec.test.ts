// builder 模式 spec 测试（2026-11-26 统一 spec）：旧 4 模板的 spec 必须走原 builders，
// 输出逐字节不变——此处断言 buildWorkbookFromSpec 与原 builder 返回同一对象（纯转发）。
import { describe, it, expect } from 'vitest';
import type { TemplateContext } from '../../../src/core/templates/registry';
import type { TemplateSpec } from '../../../src/core/templates/spec-model';
import { buildWorkbookFromSpec } from '../../../src/core/templates/spec-engine';
import { yidaoSpec } from '../../../src/core/templates/builtin-specs/yidao';
import { shenbianyunSpec } from '../../../src/core/templates/builtin-specs/shenbianyun';
import { youyiSpec } from '../../../src/core/templates/builtin-specs/youyi';
import { customSpec } from '../../../src/core/templates/builtin-specs/custom';
import { buildYidaoWorkbook, buildShenbianyunWorkbookCore, buildYouyiWorkbook, buildGenericWorkbook } from '../../../src/core/export/builders';
import { generateConfigSheet, generateTaskListSheet } from '../../../src/core/kb/task';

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

const builderCalls: Array<[string, TemplateSpec, (ctx: TemplateContext) => unknown | Promise<unknown>]> = [
  ['yidao', yidaoSpec, ctx => buildYidaoWorkbook(ctx.headers, ctx.rows)],
  ['shenbianyun', shenbianyunSpec, ctx => buildShenbianyunWorkbookCore(ctx.headers, ctx.rows, ctx.batchNo, { plainAmount: ctx.options.plainAmount })],
  ['youyi', youyiSpec, ctx => buildYouyiWorkbook(ctx.headers, ctx.rows, { kb: ctx.kb, generateConfigSheet, generateTaskListSheet } as never)],
  ['custom', customSpec, ctx => buildGenericWorkbook(ctx.headers, ctx.rows)],
];

describe('builder 模式 spec（旧 4 模板）', () => {
  for (const [name, spec, callOriginal] of builderCalls) {
    it(`${name}: generation 为 builder，buildWorkbookFromSpec 转发原 builder 输出`, async () => {
      expect(spec.generation).toEqual({ mode: 'builder', builder: name });
      expect(spec.source).toBeUndefined();
      const ctx = makeCtx();
      const viaSpec = await buildWorkbookFromSpec(spec, ctx);
      const direct = await callOriginal(ctx);
      // builder 每次新建 workbook，断言深度相等（内容逐字段一致）
      expect(viaSpec).toStrictEqual(direct);
    });
  }

  it('命名模式派生自 spec，与原 buildFileName 逐字一致', () => {
    expect(yidaoSpec.naming).toEqual({ pattern: '{batchNo}_移步到岗', fallbackPattern: '移步到岗_转换结果_{date}' });
    expect(shenbianyunSpec.naming).toEqual({ pattern: '{batchNo}_身边云', fallbackPattern: '身边云_转换结果_{date}' });
    expect(youyiSpec.naming).toEqual({ pattern: '本公司_转换结果_{date}', fallbackPattern: '本公司_转换结果_{date}' });
    expect(customSpec.naming).toEqual({ pattern: '自定义_转换结果_{date}', fallbackPattern: '自定义_转换结果_{date}' });
  });

  it('capabilities 与原 supports* 一致，custom 显示名保留旧值', () => {
    expect(yidaoSpec.capabilities).toEqual({ supportsSplit: true, supportsBatchNo: true });
    expect(shenbianyunSpec.capabilities).toEqual({ supportsSplit: true, supportsBatchNo: true });
    expect(youyiSpec.capabilities).toEqual({ supportsSplit: true, supportsBatchNo: false });
    expect(customSpec.capabilities).toEqual({ supportsSplit: true, supportsBatchNo: false });
    expect(customSpec.name).toBe('自定义模版');
  });
});
