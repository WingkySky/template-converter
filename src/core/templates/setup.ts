// 模板装配（2026-11-26）：加载内置 spec + 用户 spec → 合并 → 注册进 TEMPLATES。
// core 不读 localStorage——用户 spec 由调用方（main.ts）从 io 层读好后传入。
import type { TemplateSpec } from './spec-model';
import { mergeSpecs } from './spec-model';
import { registerSpecTemplate } from './registry';
import { aosaixSpec } from './builtin-specs/aosaix';

/** 随软件发布的内置模板 spec（不可删除，用户可同 key 覆盖） */
export const BUILTIN_SPECS: TemplateSpec[] = [aosaixSpec];

/** 注册所有启用 spec：同 key 用户覆盖内置；停用者不注册（卡片不展示、不导出） */
export function setupSpecTemplates(userSpecs: TemplateSpec[]): void {
  for (const spec of mergeSpecs(BUILTIN_SPECS, userSpecs)) {
    if (spec.enabled) registerSpecTemplate(spec);
  }
}
