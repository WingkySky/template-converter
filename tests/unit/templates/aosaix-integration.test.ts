// 奥塞斯端到端集成测试：内置 spec 注册 → generateOutputData → spec-engine 导出 → 核对保真
import { describe, it, expect, beforeAll } from 'vitest';
import type { Rows, OutputRowMeta } from '../../../src/types';
import type { KB } from '../../../src/core/kb/model';
import { aosaixSpec } from '../../../src/core/templates/builtin-specs/aosaix';
import { setupSpecTemplates } from '../../../src/core/templates/setup';
import { TEMPLATES, getTemplate, buildWorkbookForTemplate } from '../../../src/core/templates/registry';
import { generateOutputData } from '../../../src/core/generate/generate-output';
import type { SourceDataEntry } from '../../../src/state';
import ExcelJS from 'exceljs';

const KB_EMPTY: KB = { shangSheMap: {}, configData: { taxSources: [], platforms: [] }, taskListData: [], lastUpdated: null };

beforeAll(() => { setupSpecTemplates([]); });

async function wbFromResult(result: unknown): Promise<ExcelJS.Workbook> {
  const wrapped = result as { __exceljsBuffer: ArrayBuffer };
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(wrapped.__exceljsBuffer);
  return wb;
}

describe('奥塞斯内置 spec 集成', () => {
  it('注册后 TEMPLATES 含 aosaix，派生命名含批次号', () => {
    expect(TEMPLATES['aosaix']).toBeTruthy();
    expect(getTemplate('aosaix').name).toBe('奥塞斯');
    expect(getTemplate('aosaix').headers).toEqual(['姓名', '手机号/身份证号', '佣金', '佣金摘要']);
    expect(getTemplate('aosaix').supportsBatchNo).toBe(true);
    expect(getTemplate('aosaix').buildFileName({
      headers: [], rows: [], meta: [], batchNo: 'B001', kb: KB_EMPTY, options: { plainAmount: true },
    })).toBe('B001_奥塞斯');
  });

  it('完整链路：源数据 → 生成 → 导出，身份证优先、fallback 手机号、金额 2 位、说明区保留', async () => {
    // 源表：姓名 / 身份证 / 手机号 / 税前金额 / 备注
    const sourceRows: Rows = [
      ['张三', '110101199001011234', '13800138000', '¥1,234.567', '6月佣金'],
      ['李四', '', '13900139000', '2000', '7月佣金'],   // 身份证空 → fallback 手机号
    ];
    const typeToCol = { name: 0, idCard: 1, phone: 2, amount: 3, note: 4 };
    const sourcesData: SourceDataEntry[] = [{
      dataRows: sourceRows,
      typeToCol,
      source: { id: 's1', type: 'excel-sheet', fileName: '源.xlsx', sheetName: 'Sheet1', rows: sourceRows, selected: true, analysis: null },
    }];
    const gen = generateOutputData({
      targetTemplate: 'aosaix',
      sourcesData,
      sources: sourcesData.map(d => d.source),
      kb: KB_EMPTY,
    });
    expect(gen.headers).toEqual(['姓名', '手机号/身份证号', '佣金', '佣金摘要']);
    expect(gen.rows).toHaveLength(2);

    const ctx = {
      headers: gen.headers, rows: gen.rows, meta: gen.meta, batchNo: 'B001',
      kb: KB_EMPTY, options: { plainAmount: true },
    };
    const wb = await wbFromResult(await buildWorkbookForTemplate('aosaix', ctx));
    const ws = wb.getWorksheet('Sheet1')!;

    // 身份证优先
    expect(ws.getCell('B2').value).toBe('110101199001011234');
    // 第二行：身份证空 → fallback 手机号
    expect(ws.getCell('B3').value).toBe('13900139000');
    // 金额 2 位小数，货币符号/千分位剥离
    expect(ws.getCell('C2').value).toBe(1234.57);
    expect(ws.getCell('C3').value).toBe(2000);
    // 备注
    expect(ws.getCell('D2').value).toBe('6月佣金');
    // 说明区原样保留
    expect(ws.getCell('F1').value).toBe('填表说明：');
    expect(ws.getCell('F2').value).toContain('请务必准确填写');
    expect(ws.getCell('F4').value).toContain('1000人');
  });

  it('generateOutputData 的 hasIdentity 门禁不误杀（姓名+身份证齐全）', () => {
    const sourceRows: Rows = [['张三', '110101199001011234', '', '100', '']];
    const gen = generateOutputData({
      targetTemplate: 'aosaix',
      sourcesData: [{ dataRows: sourceRows, typeToCol: { name: 0, idCard: 1, amount: 3 }, source: { id: 's', type: 'x', fileName: 'f', sheetName: 's', rows: sourceRows, selected: true, analysis: null } }],
      sources: [], kb: KB_EMPTY,
    });
    expect(gen.rows).toHaveLength(1);
  });
});
