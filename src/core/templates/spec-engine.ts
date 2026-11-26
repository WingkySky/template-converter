// spec-engine（2026-11-26 设计）—— 通用模板引擎：读 TemplateSpec + 模板文件，克隆原表填数据。
// 保真红线：只写 columns 命中单元格的 value，样式/说明区/合并单元格/列宽一律不碰。
// 设计文档：docs/superpowers/specs/2026-11-26-template-config-design.md
import ExcelJS from 'exceljs';
import type { TemplateSpec, ColumnSpec, FormatKind, Generation } from './spec-model';
import type { TemplateContext } from './registry';
import type { WorkbookLike } from '../export/zip';
import { sanitizeAmount, cleanValue } from '../clean/values';
import { buildYidaoWorkbook, buildShenbianyunWorkbookCore, buildYouyiWorkbook, buildGenericWorkbook } from '../export/builders';
import { generateConfigSheet, generateTaskListSheet } from '../kb/task';
import type { Cell } from '../../types';

/** builder 模式：转发原 builders，参数逐一照抄旧 4 个 .ts（compare 基线命门，禁止改动） */
function buildFromBuilder(builder: Extract<Generation, { mode: 'builder' }>['builder'], ctx: TemplateContext): Promise<WorkbookLike> {
  switch (builder) {
    case 'yidao':
      return Promise.resolve(buildYidaoWorkbook(ctx.headers, ctx.rows));
    case 'shenbianyun':
      return buildShenbianyunWorkbookCore(ctx.headers, ctx.rows, ctx.batchNo, {
        plainAmount: ctx.options.plainAmount,
      });
    case 'youyi':
      // deps 形参在 builders.ts 标为 types.KB，实参为 core/kb/model 的 KB（运行时同源）——沿用旧 as never
      return Promise.resolve(buildYouyiWorkbook(ctx.headers, ctx.rows, {
        kb: ctx.kb, generateConfigSheet, generateTaskListSheet,
      } as never));
    case 'custom':
      return Promise.resolve(buildGenericWorkbook(ctx.headers, ctx.rows));
  }
}

/** 按格式化策略处理单元格值；返回 ExcelJS 可写值（金额写 number，其余写 string） */
function formatValue(raw: Cell, format: FormatKind | undefined, sourceType: string): string | number {
  if (format === 'plain2' || format === 'amount') {
    const cleaned = sanitizeAmount(raw);
    if (cleaned === '') return '';
    const n = Number(cleaned);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : cleaned;
  }
  if (format === 'identity') return cleanValue(raw, 'idCard');
  // raw：沿用现有清洗口径（对姓名/身份证等敏感字段去空白），但按主源类型清洗
  if (['name', 'idCard', 'phone', 'bankCard'].includes(sourceType)) return cleanValue(raw, sourceType);
  return raw == null ? '' : String(raw);
}

/** 取某列的值：主源 → fallback → staticValue
 * 注意坐标系：ctx.rows 是 generateOutputData 产出的目标顺序数组（值已在 colIndex 位），
 * 主源直接按 colIndex 取；只有 fallback 才回到 meta.rawRow + typeToCol[fallback] 取源值。 */
function resolveCellValue(
  col: ColumnSpec,
  row: TemplateContext['rows'][number],
  meta: TemplateContext['meta'][number] | undefined,
): Cell {
  if (col.staticValue != null) return col.staticValue;
  if (!col.source && !col.fallback) return '';

  let value: Cell = row[col.colIndex];

  // fallback：主源为空时，从该行的 rawRow + typeToCol[fallback] 取（不改 generateOutputData）
  if ((value == null || String(value).trim() === '') && col.fallback && meta) {
    const fbIdx = meta.typeToCol[col.fallback];
    if (fbIdx != null) value = meta.rawRow?.[fbIdx] as Cell;
  }
  return value;
}

/** 读 spec 克隆原表并写入数据行；返回与现有导出管线同构的 WorkbookLike */
export async function buildWorkbookFromSpec(
  spec: TemplateSpec,
  ctx: TemplateContext,
): Promise<WorkbookLike> {
  // 统一 spec 分发：builder 走原 builders（输出零变化），clone 走下方克隆引擎
  if (spec.generation.mode === 'builder') {
    return buildFromBuilder(spec.generation.builder, ctx);
  }
  const source = spec.source;
  if (!source) throw new Error(`模板「${spec.name}」缺少模板文件配置，无法克隆生成`);
  let buffer: ArrayBuffer;
  try {
    const bytes = Buffer.from(source.templateFile, 'base64');
    buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  } catch {
    throw new Error(`模板「${spec.name}」的 base64 数据损坏，无法解码`);
  }

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as ExcelJS.Buffer);
  } catch (err) {
    throw new Error(`模板「${spec.name}」文件损坏或不是有效 xlsx：${(err as Error).message}`);
  }

  const ws = source.sheetName
    ? wb.getWorksheet(source.sheetName)
    : wb.worksheets[0];
  if (!ws) throw new Error(`模板「${spec.name}」中找不到工作表「${source.sheetName}」`);

  ctx.rows.forEach((row, rowIdx) => {
    const excelRow = source.dataStartRow + rowIdx + 1;
    const meta = ctx.meta[rowIdx];
    for (const col of spec.columns) {
      const value = resolveCellValue(col, row, meta);
      const cell = ws.getCell(excelRow, col.colIndex + 1);
      cell.value = formatValue(value, col.format, col.source) as ExcelJS.CellValue;
    }
  });

  const out = await wb.xlsx.writeBuffer();
  return { __exceljsBuffer: out } as WorkbookLike;
}
