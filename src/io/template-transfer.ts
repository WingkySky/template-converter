// io 层：用户模板 spec 的导出/导入备份（复用知识库备份模式，JSON 文件）。
import { isTemplateSpec, type TemplateSpec } from '../core/templates/spec-model';
import { loadUserSpecs, saveUserSpec } from './template-storage';

/** 导出全部用户 spec 为 JSON 备份文件 */
export function exportSpecs(): void {
  // 只导出真正的用户模板；内置 spec 的停用覆盖（origin='builtin'）不进备份，
  // 避免导入到别的浏览器时被当成用户模板、且保留内置可回滚语义
  const specs = loadUserSpecs().filter(s => s.origin === 'user');
  if (!specs.length) {
    alert('没有可导出的用户模板配置');
    return;
  }
  const blob = new Blob([JSON.stringify({ version: 1, specs }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `模板配置备份_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/** 从 JSON 备份导入用户 spec（增量：同 key 覆盖，其余保留） */
export function importSpecs(jsonStr: string): number {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    alert('JSON 格式错误，无法解析');
    return 0;
  }
  const list = (parsed as { specs?: unknown[] })?.specs;
  if (!Array.isArray(list)) {
    alert('备份格式不正确，缺少 specs 字段');
    return 0;
  }
  const valid = list.filter(isTemplateSpec);
  if (!valid.length) {
    alert('备份中没有有效的模板配置');
    return 0;
  }
  valid.forEach(s => saveUserSpec({ ...s, origin: 'user' }));
  return valid.length;
}
