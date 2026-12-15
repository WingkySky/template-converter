// 版式保真测试（2026-12-15 自动识别增强）：用「个人批量付款试算模板」夹具走完整链路，
// 验证 clone 引擎输出与上传模板在合并/列宽/行高/字体/数字格式/说明区/表头上逐项一致，
// 数据只落在表头下一行，且「试算订单号」列（source 为空）保持空白。
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { parseTemplateFile } from '../../../src/core/templates/spec-parser';
import { buildWorkbookFromSpec } from '../../../src/core/templates/spec-engine';
import type { TemplateSpec } from '../../../src/core/templates/spec-model';
import type { TemplateContext } from '../../../src/core/templates/registry';

const FIXTURE = path.resolve(__dirname, '../../fixtures/templates/personal-payment-trial.xlsx');

function loadFixture(): ArrayBuffer {
  const buf = fs.readFileSync(FIXTURE);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

async function wbFrom(buffer: ArrayBuffer | ExcelJS.Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as ExcelJS.Buffer);
  return wb;
}

/** 递归按 key 排序后序列化，避免 JSON key 顺序差异造成误报 */
function canon(value: unknown): string {
  if (value == null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canon).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canon(v)}`).join(',')}}`;
}

function cellSnapshot(ws: ExcelJS.Worksheet, r: number, c: number): Record<string, string | null> {
  const cell = ws.getCell(r, c);
  return {
    v: cell.value == null ? null : String(cell.value),
    f: cell.font ? canon(cell.font) : null,
    n: cell.numFmt ?? null,
    fill: cell.fill ? canon(cell.fill) : null,
    align: cell.alignment ? canon(cell.alignment) : null,
  };
}

describe('个人批量付款试算模板：版式保真', () => {
  it('输出与模板在结构/样式/说明区上逐项一致，数据从第 3 行写入且 A 列为空', async () => {
    const draft = await parseTemplateFile(loadFixture());
    const spec: TemplateSpec = {
      ...draft,
      key: 'personal-payment-trial',
      name: '个人批量付款试算',
    } as TemplateSpec;

    const ctx: TemplateContext = {
      headers: spec.columns.map(c => c.header),
      rows: [['', '张三', '11010119900101123X', '6222020200112233333', '1234.5', '13800138000', '试算备注']],
      meta: [{ fileName: 'src.xlsx', sheetName: 'Sheet1', rawRow: [], typeToCol: {} }],
      batchNo: 'B001',
      kb: { shangSheMap: {}, configData: { taxSources: [], platforms: [] }, taskListData: [], lastUpdated: null },
      options: { plainAmount: true },
    };
    const out = await buildWorkbookFromSpec(spec, ctx);
    const outWb = await wbFrom((out as { __exceljsBuffer: ExcelJS.Buffer }).__exceljsBuffer);
    const tplWb = await wbFrom(loadFixture());

    const tpl = tplWb.worksheets[0];
    const ws = outWb.worksheets[0];

    // sheet 名与合并区一致
    expect(ws.name).toBe(tpl.name);
    expect(JSON.stringify(ws.model.merges)).toBe(JSON.stringify(tpl.model.merges));

    // 列宽 / 行高一致
    for (let c = 1; c <= tpl.columnCount; c++) {
      expect(ws.getColumn(c).width).toBe(tpl.getColumn(c).width);
    }
    for (let r = 1; r <= tpl.rowCount; r++) {
      expect(ws.getRow(r).height).toBe(tpl.getRow(r).height);
    }

    // 说明区（A1）与表头（第 2 行）文字及样式一致
    for (let c = 1; c <= tpl.columnCount; c++) {
      expect(cellSnapshot(ws, 1, c)).toEqual(cellSnapshot(tpl, 1, c));
      expect(cellSnapshot(ws, 2, c)).toEqual(cellSnapshot(tpl, 2, c));
    }
    expect(String(ws.getCell('A1').value)).toContain('单批次最大支持12000条订单');
    expect(String(ws.getCell('B2').value)).toBe('收款人姓名（必填）');

    // 数据行：第 3 行起写入；A 列（试算订单号，source 空）保持空白
    expect(ws.getCell('A3').value == null || String(ws.getCell('A3').value) === '').toBe(true);
    expect(ws.getCell('B3').value).toBe('张三');
    expect(ws.getCell('C3').value).toBe('11010119900101123X');
    expect(ws.getCell('D3').value).toBe('6222020200112233333');
    expect(ws.getCell('E3').value).toBe(1234.5);
    expect(ws.getCell('F3').value).toBe('13800138000');
    expect(ws.getCell('G3').value).toBe('试算备注');
    // 模板原有区域之外没有多余数据
    expect(ws.rowCount).toBe(tpl.rowCount + 1);
  });
});
