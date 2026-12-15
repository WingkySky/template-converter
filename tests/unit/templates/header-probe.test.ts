// header-probe 测试：合并说明区/标题行遮挡表头时的行定位与表头归一化
import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { rowsFromWorksheetWithMerges, probeHeaderRow, normalizeHeader } from '../../../src/core/templates/header-probe';

const NOTE_TEXT = '单批次最大支持12000条订单。\n试算订单号纯数字并且唯一，禁止重复。\n付款金额保留两位小数，四舍五入。\n备注字段最大限制20字。';
const HEADERS = [
  '试算订单号（非必填）',
  '收款人姓名（必填）',
  '身份证号（必填）',
  '个人银行卡号（非必填）',
  '试算金额（元，必填）',
  '手机号（非必填）',
  '备注（非必填）',
];

function buildTrialWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('个人批量付款试算模版');
  ws.mergeCells('A1:G1');
  ws.getCell('A1').value = NOTE_TEXT;
  HEADERS.forEach((h, i) => { ws.getCell(2, i + 1).value = h; });
  return wb;
}

describe('rowsFromWorksheetWithMerges', () => {
  it('合并区从属单元格还原为空，不把主格值复制到每列', () => {
    const rows = rowsFromWorksheetWithMerges(buildTrialWorkbook().worksheets[0]);
    const nonEmpty = rows[0].filter(c => String(c ?? '').trim() !== '');
    expect(nonEmpty).toHaveLength(1);
    expect(String(rows[0][0])).toContain('单批次最大支持12000条订单');
  });
});

describe('probeHeaderRow', () => {
  it('合并说明行被跳过，第 2 行识别为表头', () => {
    const rows = rowsFromWorksheetWithMerges(buildTrialWorkbook().worksheets[0]);
    const res = probeHeaderRow(rows);
    expect(res.headerRowIndex).toBe(1);
    expect(res.skippedRows).toContain(0);
    expect(String(res.headerRow[1])).toBe('收款人姓名（必填）');
  });

  it('首行即表头的普通模板不受影响', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('S');
    ws.getRow(1).values = [null, '姓名', '身份证号', '手机号', '金额'];
    ws.getRow(2).values = [null, '张三', '110101199001011234', '13800138000', '123.45'];
    const res = probeHeaderRow(rowsFromWorksheetWithMerges(ws));
    expect(res.headerRowIndex).toBe(0);
    expect(res.skippedRows).toHaveLength(0);
  });

  it('全部行都像说明文字时抛中文错误', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('S');
    ws.mergeCells('A1:D1');
    ws.getCell('A1').value = '这是一段很长的说明文字，没有任何字段定义，只是备注与注意事项。';
    ws.mergeCells('A2:D2');
    ws.getCell('A2').value = '第二段说明，同样是注意事项而非表头，用于验证探测失败路径。';
    const rows = rowsFromWorksheetWithMerges(ws);
    expect(() => probeHeaderRow(rows)).toThrow(/未能定位表头行/);
  });
});

describe('normalizeHeader', () => {
  it('剥离必填/单位类括注并去空白', () => {
    expect(normalizeHeader('试算金额（元，必填）')).toBe('试算金额');
    expect(normalizeHeader('个人银行卡号（非必填）')).toBe('个人银行卡号');
    expect(normalizeHeader('收款人姓名(必填)')).toBe('收款人姓名');
    expect(normalizeHeader('  备 注 （非必填） ')).toBe('备注');
  });

  it('不误删业务括注（含税等）', () => {
    expect(normalizeHeader('应发金额(含税)')).toBe('应发金额(含税)');
    expect(normalizeHeader('手机号')).toBe('手机号');
  });
});
