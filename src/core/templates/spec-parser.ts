// spec-parser（2026-11-26 设计）—— 上传平台模板 Excel → 预填字段映射草稿。
// 纯逻辑：无 DOM/localStorage 依赖，ExcelJS 加载 buffer 后读表头/样例/说明区，
// 复用现有 detectColumnMapping 识别列类型；结果一律为草稿，必须经 UI 人工确认。
// 设计文档：docs/superpowers/specs/2026-11-26-template-config-design.md
import ExcelJS from 'exceljs';
import type { Row, Rows, Cell } from '../../types';
import { detectColumnMapping } from '../mapping/column-detect';
import { smartDetectTable } from '../parser/table-detect';
import type { SpecDraft, ColumnSpec, FormatKind } from './spec-model';
import { arrayBufferToBase64 } from './base64';

/** 说明区锚点关键词（表头行右侧/下方） */
const NOTE_ANCHOR_RE = /填表说明|填写说明|注意事项|说明[:：]?$/;
/** 表头含多个身份词 → 合并列 */
const MULTI_IDENTITY_RE = /手机号.*身份证|身份证.*手机号/;

/** ArrayBuffer → Rows（ExcelJS 读取，保留原始值） */
function rowsFromWorkbook(wb: ExcelJS.Workbook): Rows {
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const rows: Rows = [];
  ws.eachRow({ includeEmpty: false }, row => {
    const cells: Row = [];
    for (let c = 1; c <= ws.columnCount; c++) cells.push(row.getCell(c).value as Cell);
    rows.push(cells);
  });
  return rows;
}

/** 探测说明区锚点：表头行右侧及下方 12 行内出现「填表说明」等字样 */
function detectNoteAnchor(allRows: Rows, headerRowIdx: number): { keep: boolean; anchor?: string } {
  const scanTo = Math.min(allRows.length, headerRowIdx + 13);
  for (let r = headerRowIdx; r < scanTo; r++) {
    for (const cell of allRows[r] || []) {
      const s = String(cell ?? '').trim();
      if (s && NOTE_ANCHOR_RE.test(s)) return { keep: true, anchor: s };
    }
  }
  return { keep: false };
}

/** 列类型 → 默认格式化策略 */
function defaultFormat(type: string): FormatKind {
  if (type === 'amount' || type === 'amountTotal') return 'plain2';
  if (type === 'idCard') return 'identity';
  return 'raw';
}

/** 上传的模板文件 buffer → 解析草稿（含预填映射、置信度、告警） */
export async function parseTemplateFile(arrayBuffer: ArrayBuffer): Promise<SpecDraft> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(arrayBuffer as ExcelJS.Buffer);
  } catch (err) {
    throw new Error(`模板文件解析失败（不是有效 xlsx）：${(err as Error).message}`);
  }

  const ws = wb.worksheets[0];
  if (!ws) throw new Error('模板文件中没有工作表');

  const allRows = rowsFromWorkbook(wb);
  if (!allRows.length) throw new Error('模板文件为空');

  // 表头行探测：沿用现有 smartDetectTable（前 30 行打分选表头）
  const { headerRow, headerRowIndex } = smartDetectTable(allRows);
  const dataRows = allRows.slice(headerRowIndex + 1).filter(r => r.some(c => String(c ?? '').trim() !== ''));
  const mapping = detectColumnMapping(headerRow, dataRows);

  const columns: ColumnSpec[] = [];
  const confidence: Record<number, number> = {};
  const warnings: string[] = [];

  headerRow.forEach((cell, ci) => {
    const header = String(cell ?? '').trim();
    if (!header) return; // 空列不进入 columns（说明区在表头行有文字，单独处理）

    // 说明区锚点列：不映射为数据列
    if (NOTE_ANCHOR_RE.test(header)) return;

    const detected = mapping.cols[ci]?.type || '';
    let source = detected;
    let fallback: string | undefined;
    let conf = detected ? 1 : 0;

    // 合并列：表头含「手机号/身份证号」→ 主源 idCard + fallback phone
    if (MULTI_IDENTITY_RE.test(header) || (detected === 'idCard' && /(?:手机|电话)/.test(header))) {
      source = 'idCard';
      fallback = 'phone';
      conf = 0.6;
      warnings.push(`列「${header}」含多个身份字段，已按「优先身份证号、缺失用手机号」预填，请在确认界面核对`);
    }

    if (!source) {
      warnings.push(`列「${header}」未识别字段类型，请在确认界面手动指定`);
    }

    columns.push({
      header,
      colIndex: ci,
      source,
      ...(fallback ? { fallback } : {}),
      format: defaultFormat(source),
    });
    confidence[columns.length - 1] = conf;
  });

  const note = detectNoteAnchor(allRows, headerRowIndex);
  if (note.keep) {
    warnings.push(`检测到填表说明区（锚点「${note.anchor}」），导出时将原样保留`);
  }

  const templateFile = arrayBufferToBase64(arrayBuffer);

  return {
    key: '',
    name: '',
    icon: 'table',
    desc: '',
    origin: 'user',
    enabled: true,
    generation: { mode: 'clone' },
    source: {
      templateFile,
      sheetName: ws.name,
      headerRow: headerRowIndex,
      dataStartRow: headerRowIndex + 1,
    },
    columns,
    extras: { keepSideNotes: note.keep, ...(note.anchor ? { noteAnchor: note.anchor } : {}) },
    naming: { pattern: '{batchNo}_{name}', fallbackPattern: '{name}_转换结果_{date}' },
    confidence,
    warnings,
  };
}
