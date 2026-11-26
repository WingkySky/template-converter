// io 层：用户模板 spec 的导出/导入备份（2026-11-26 统一 spec + ZIP 总包）。
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { isTemplateSpec, upgradeLegacySpec, type TemplateSpec } from '../core/templates/spec-model';
import { loadUserSpecs, saveUserSpec } from './template-storage';
import { buildKBWorkbook, importKBFromWorkbook, handleKBImport } from './kb-transfer';

function dateStr(): string {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
}

/** 构建备份包内的文件条目（纯数据，便于单测）：知识库 xlsx ArrayBuffer + 模板配置 JSON 字符串 */
export async function buildBundleEntries(): Promise<Record<string, ArrayBuffer | string>> {
  const entries: Record<string, ArrayBuffer | string> = {};
  const kbWb = buildKBWorkbook();
  if (kbWb) entries[`知识库备份_${dateStr()}.xlsx`] = XLSX.write(kbWb, { bookType: 'xlsx', type: 'array' });
  const specs = loadUserSpecs().filter(s => s.origin === 'user');
  if (specs.length) entries['模板配置.json'] = JSON.stringify({ version: 2, specs }, null, 2);
  return entries;
}

/** 导出全部数据为 ZIP 总包：知识库.xlsx + 模板配置.json */
export async function exportBackupBundle(): Promise<void> {
  const entries = await buildBundleEntries();
  if (!Object.keys(entries).length) {
    alert('知识库和模板配置都为空，无需备份');
    return;
  }
  const zip = new JSZip();
  for (const [name, data] of Object.entries(entries)) zip.file(name, data);
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `全量备份_${dateStr()}.zip`;
  a.click();
  URL.revokeObjectURL(url);
}

/** 导入备份：zip 走总包分发；旧 xlsx/json 走原知识库导入路径 */
export async function handleBundleImport(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  if (!file.name.toLowerCase().endsWith('.zip')) {
    handleKBImport(event); // 兼容旧单文件备份
    input.value = '';
    return;
  }
  try {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    let kbDone = false, specCount = 0;
    for (const [name, entry] of Object.entries(zip.files)) {
      if (entry.dir) continue;
      if (/知识库备份.*\.xlsx$/i.test(name)) {
        const wb = XLSX.read(await entry.async('array'), { type: 'array' });
        importKBFromWorkbook(wb);
        kbDone = true;
      } else if (/模板配置\.json$/i.test(name)) {
        specCount = importSpecs(await entry.async('string'), true);
      }
    }
    alert(`全量备份导入完成${kbDone ? '（知识库已还原）' : '（未找到知识库文件）'}${specCount ? `，模板配置 ${specCount} 个` : ''}`);
  } catch (err) {
    console.error('导入全量备份失败:', err);
    alert('导入全量备份失败：' + (err as Error).message);
  }
  input.value = '';
}

/** 从 JSON 备份导入用户 spec（增量：同 key 覆盖，其余保留）
 *  @param silent 为 true 时跳过 alert（ZIP 总包内统一汇报结果） */
export function importSpecs(jsonStr: string, silent = false): number {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    if (!silent) alert('JSON 格式错误，无法解析');
    return 0;
  }
  const list = (parsed as { specs?: unknown[] })?.specs;
  if (!Array.isArray(list)) {
    if (!silent) alert('备份格式不正确，缺少 specs 字段');
    return 0;
  }
  // version:1 旧格式：spec 无 generation，补 clone 再校验
  const valid = list.map(v => upgradeLegacySpec(v as TemplateSpec)).filter(isTemplateSpec);
  if (!valid.length) {
    if (!silent) alert('备份中没有有效的模板配置');
    return 0;
  }
  valid.forEach(s => saveUserSpec({ ...s, origin: 'user' }));
  return valid.length;
}
