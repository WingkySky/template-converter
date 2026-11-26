// io 层：用户模板 spec 的 localStorage 读写（2026-11-26 设计）。
// 内置 spec 随包发布、不写本地；用户新增/覆盖的 spec 存这里，删本地记录即恢复官方版。
import { isTemplateSpec, type TemplateSpec } from '../core/templates/spec-model';

const KEY = 'template-specs-v1';

/** 读取用户 spec；JSON 损坏或字段非法时跳过坏数据返回其余，全坏返回空数组 */
export function loadUserSpecs(): TemplateSpec[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { specs?: unknown[]; version?: number };
    if (!parsed || !Array.isArray(parsed.specs)) return [];
    return parsed.specs.filter(isTemplateSpec);
  } catch {
    return [];
  }
}

/** 保存单个用户 spec（同 key 覆盖） */
export function saveUserSpec(spec: TemplateSpec): void {
  const specs = loadUserSpecs().filter(s => s.key !== spec.key);
  specs.push(spec);
  localStorage.setItem(KEY, JSON.stringify({ version: 1, specs }));
}

/** 删除用户 spec（同 key 记录消失后，若存在内置同 key spec 则自动恢复） */
export function deleteUserSpec(key: string): void {
  const specs = loadUserSpecs().filter(s => s.key !== key);
  localStorage.setItem(KEY, JSON.stringify({ version: 1, specs }));
}
