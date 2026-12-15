// header-probe（2026-12-15 设计）—— 平台模板上传专用表头探测。
// 背景：不少平台模板第一行是合并的说明区/标题行，真实表头在后续行；且无示例数据行，
// 现有 smartDetectTable 的关键词打分会被长说明文本欺骗（详见
// docs/superpowers/specs/2026-12-15-template-auto-detect-design.md）。
// 约束：只服务 spec-parser 上传链路；smartDetectTable / COL_KEYWORDS 主体一行不改。
import ExcelJS from 'exceljs';
import type { Row, Rows, Cell } from '../../types';
import { COL_KEYWORDS } from '../mapping/column-detect';

/** 探测结果：headerRow 保留模板原文（展示用），匹配用归一化文本 */
export interface HeaderProbeResult {
  headerRowIndex: number;
  headerRow: Row;
  skippedRows: number[];
}

/**
 * 读取工作表为完整行矩阵，并把合并区从属单元格还原为空。
 * ExcelJS 会把合并主格的值复制到每个从属格，直接逐列读会把一段说明伪装成多列表头。
 */
export function rowsFromWorksheetWithMerges(ws: ExcelJS.Worksheet): Rows {
  const rows: Rows = [];
  const colCount = Math.max(ws.columnCount, 1);
  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const cells: Row = [];
    for (let c = 1; c <= colCount; c++) {
      const cell = row.getCell(c);
      // ExcelJS 合并从属格 type 为 Merge(1)（主格保留真实值类型）；
      // 内存新建与从文件加载的 isMerged 行为不一致，按 type 判定才可靠。
      cells.push(cell.type === 1 ? null : (cell.value as Cell));
    }
    rows.push(cells);
  }
  return rows;
}

/**
 * 表头归一化：剥离「必填/选填/单位/元」类括注、去空白。用于字段匹配，不用于展示。
 * 只剥含义明确的括注（必填/选填/单位/币种/元），保留「(含税)」等业务括注。
 */
export function normalizeHeader(text: string): string {
  let s = String(text ?? '');
  s = s.replace(/[（(]([^（）()]*)[）)]/g, (full, inner: string) =>
    /必填|选填|单位|币|^元/.test(String(inner)) ? '' : full
  );
  return s.replace(/\s+/g, '').trim();
}

function cellScore(value: Cell): { score: number; nonEmptyHit: boolean } {
  const raw = String(value ?? '').trim();
  if (!raw) return { score: 0, nonEmptyHit: false };
  const norm = normalizeHeader(raw);
  if (!norm) return { score: 0, nonEmptyHit: false };

  // 长文本 / 多行文本 → 说明区信号，重罚
  let score = raw.includes('\n') || raw.length > 30 ? -3 : 0;
  // 字段关键词命中（复用现有字典，不新增字段类型）
  let hits = 0;
  for (const re of Object.values(COL_KEYWORDS)) {
    if (re.test(norm)) hits++;
  }
  score += hits * 2;
  // 独立短文本字段格 → 表头信号
  if (norm.length <= 12) score += 1;
  return { score, nonEmptyHit: true };
}

/** 判定一行是否「表头候选被排除」：整行同值重复（合并复制）或单个长文本说明格 */
function isExcludedAsNoteRow(row: Row): boolean {
  const nonEmpty = row.filter(c => String(c ?? '').trim() !== '');
  if (nonEmpty.length === 0) return false;
  if (nonEmpty.length >= 2) {
    const first = String(nonEmpty[0]).trim();
    return nonEmpty.every(c => String(c ?? '').trim() === first);
  }
  const only = String(nonEmpty[0]).trim();
  return only.includes('\n') || only.length > 15;
}

/**
 * 前 30 行内定位表头行。说明区/标题行记入 skippedRows；找不到候选时抛中文错误，
 * 绝不静默回退到第一行。
 */
export function probeHeaderRow(allRows: Rows): HeaderProbeResult {
  const scanEnd = Math.min(allRows.length, 30);
  let bestIdx = -1;
  let bestScore = 0;

  for (let i = 0; i < scanEnd; i++) {
    const row = allRows[i] || [];
    if (isExcludedAsNoteRow(row)) continue;
    let score = 0;
    let nonEmptyCount = 0;
    for (const cell of row) {
      const r = cellScore(cell);
      score += r.score;
      if (r.nonEmptyHit) nonEmptyCount++;
    }
    if (nonEmptyCount >= 2) score += 1;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  if (bestIdx < 0) {
    throw new Error('未能定位表头行，请确认模板前 30 行内存在字段行（一行一列的列名）');
  }

  const skippedRows: number[] = [];
  for (let i = 0; i < bestIdx; i++) {
    const row = allRows[i] || [];
    if (row.some(c => String(c ?? '').trim() !== '')) skippedRows.push(i);
  }

  return { headerRowIndex: bestIdx, headerRow: allRows[bestIdx] || [], skippedRows };
}
