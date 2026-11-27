// spec-engine 测试：克隆原表填数据、fallback 主备切换、金额精度、损坏兜底
import { describe, it, expect, beforeAll } from 'vitest';
import ExcelJS from 'exceljs';
import { buildWorkbookFromSpec } from '../../../src/core/templates/spec-engine';
import type { TemplateSpec } from '../../../src/core/templates/spec-model';
import type { TemplateContext } from '../../../src/core/templates/registry';

let AOSAIX_TEMPLATE_B64: string;

/** 构造一份模拟奥塞斯模板：A1:D1 表头，F1:F4 填表说明，G1 加粗样式用于验证保真 */
beforeAll(async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  ['姓名', '手机号/身份证号', '佣金', '佣金摘要'].forEach((h, i) => { ws.getCell(1, i + 1).value = h; });
  ws.getCell('F1').value = '填表说明：';
  ws.getCell('F2').value = '1、请务必准确填写各项信息';
  ws.getCell('F3').value = '2、佣金最多支持2位小数';
  ws.getCell('F4').value = '3、单次最多发佣1000人';
  ws.getCell('F1').font = { bold: true };
  ws.getCell('A1').font = { bold: true, size: 12 };
  const buf = await wb.xlsx.writeBuffer();
  AOSAIX_TEMPLATE_B64 = Buffer.from(buf).toString('base64');
});

function makeSpec(): TemplateSpec {
  return {
    key: 'aosaix', name: '奥塞斯', icon: 'table', desc: '佣金发放模板',
    origin: 'builtin', enabled: true, generation: { mode: 'clone' },
    source: { templateFile: AOSAIX_TEMPLATE_B64, sheetName: 'Sheet1', headerRow: 0, dataStartRow: 1 },
    columns: [
      { header: '姓名', colIndex: 0, source: 'name', format: 'raw' },
      { header: '手机号/身份证号', colIndex: 1, source: 'idCard', fallback: 'phone', format: 'identity' },
      { header: '佣金', colIndex: 2, source: 'amount', format: 'plain2' },
      { header: '佣金摘要', colIndex: 3, source: 'note', format: 'raw' },
    ],
    extras: { keepSideNotes: true, noteAnchor: '填表说明：' },
    naming: { pattern: '{batchNo}_奥塞斯', fallbackPattern: '奥塞斯_转换结果_{date}' },
  };
}

function makeCtx(rows: (string | number)[][], typeToCol: Record<string, number | null>, rawRow: unknown[]): TemplateContext {
  return {
    headers: ['姓名', '手机号/身份证号', '佣金', '佣金摘要'],
    rows,
    meta: [{ fileName: 'src.xlsx', sheetName: 'Sheet1', rawRow, typeToCol }],
    batchNo: '', kb: { shangSheMap: {}, configData: { taxSources: [], platforms: [] }, taskListData: [], lastUpdated: null },
    options: { plainAmount: true },
  };
}

/** 从 __exceljsBuffer 包装里取出 ExcelJS Workbook 验证 */
async function wbFromResult(result: unknown): Promise<ExcelJS.Workbook> {
  const wrapped = result as { __exceljsBuffer: ArrayBuffer };
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(wrapped.__exceljsBuffer);
  return wb;
}

describe('buildWorkbookFromSpec', () => {
  it('克隆原表：只写 columns 命中单元格，F 列填表说明与样式不变', async () => {
    const ctx = makeCtx(
      [['张三', '', '1234.5', '6月佣金']],
      { name: 0, idCard: 1, phone: 2, amount: 3, note: 4 },
      ['张三', '', '13800138000', '1234.5', '6月佣金'],
    );
    const wb = await wbFromResult(await buildWorkbookFromSpec(makeSpec(), ctx));
    const ws = wb.getWorksheet('Sheet1')!;
    expect(ws.getCell('A2').value).toBe('张三');
    expect(ws.getCell('B2').value).toBe('13800138000'); // idCard 空 → fallback phone
    expect(ws.getCell('C2').value).toBe(1234.5);
    expect(ws.getCell('D2').value).toBe('6月佣金');
    expect(ws.getCell('F1').value).toBe('填表说明：');
    expect(ws.getCell('F2').value).toContain('请务必准确填写');
    expect(ws.getCell('F1').font?.bold).toBe(true);
    expect(ws.getCell('A1').font?.bold).toBe(true);
  });

  it('主源非空时不取 fallback', async () => {
    const ctx = makeCtx(
      [['李四', '110101199001011234', '', '']],
      { name: 0, idCard: 1, phone: 2, amount: 3, note: 4 },
      ['李四', '110101199001011234', '13800138000', '', ''],
    );
    const wb = await wbFromResult(await buildWorkbookFromSpec(makeSpec(), ctx));
    expect(wb.getWorksheet('Sheet1')!.getCell('B2').value).toBe('110101199001011234');
  });

  it('identity 格式化：去空白 + 全角数字归一 + 身份证 x→X', async () => {
    const ctx = makeCtx(
      [['王五', '１１０１０１１９９００２０２１２３ｘ', '', '']],
      { name: 0, idCard: 1, phone: 2, amount: 3, note: 4 },
      ['王五', '１１０１０１１９９００２０２１２３ｘ', '', '', ''],
    );
    const wb = await wbFromResult(await buildWorkbookFromSpec(makeSpec(), ctx));
    expect(wb.getWorksheet('Sheet1')!.getCell('B2').value).toBe('11010119900202123X');
  });

  it('plain2 金额：剥离货币符号和千分位，保留 2 位小数', async () => {
    const ctx = makeCtx(
      [['', '', '¥1,234.567', '']],
      { name: 0, idCard: 1, phone: 2, amount: 3, note: 4 },
      ['', '', '', '¥1,234.567', ''],
    );
    const wb = await wbFromResult(await buildWorkbookFromSpec(makeSpec(), ctx));
    expect(wb.getWorksheet('Sheet1')!.getCell('C2').value).toBe(1234.57);
  });

  it('staticValue 固定值列', async () => {
    const spec = makeSpec();
    spec.columns[3] = { header: '佣金摘要', colIndex: 3, source: '', staticValue: '佣金发放' };
    const ctx = makeCtx([['', '', '', '']], { name: 0 }, []);
    const wb = await wbFromResult(await buildWorkbookFromSpec(spec, ctx));
    expect(wb.getWorksheet('Sheet1')!.getCell('D2').value).toBe('佣金发放');
  });

  it('sheet 缺失时 reject 且信息可读', async () => {
    const spec = makeSpec();
    spec.source!.sheetName = '不存在的sheet';
    const ctx = makeCtx([], {}, []);
    await expect(buildWorkbookFromSpec(spec, ctx)).rejects.toThrow('不存在的sheet');
  });

  it('模板 base64 损坏时 reject', async () => {
    const spec = makeSpec();
    spec.source!.templateFile = 'not-valid-base64!!!';
    const ctx = makeCtx([], {}, []);
    await expect(buildWorkbookFromSpec(spec, ctx)).rejects.toThrow();
  });
});
