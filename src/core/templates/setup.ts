// 模板装配（2026-11-26 统一 spec）：加载内置 spec + 用户 spec → 合并 → 注册进 TEMPLATES。
// core 不读 localStorage——用户 spec 由调用方（main.ts）从 io 层读好后传入。
import type { TemplateSpec } from './spec-model';
import { mergeSpecs } from './spec-model';
import { clearTemplates, registerSpecTemplate } from './registry';
import { yidaoSpec } from './builtin-specs/yidao';
import { shenbianyunSpec } from './builtin-specs/shenbianyun';
import { youyiSpec } from './builtin-specs/youyi';
import { customSpec } from './builtin-specs/custom';
import { aosaixSpec } from './builtin-specs/aosaix';

/** 随软件发布的内置模板 spec（不可删除，用户可同 key 覆盖）
 *  顺序即卡片展示顺序，与旧静态 TEMPLATES 一致，aosaix 排最后 */
export const BUILTIN_SPECS: TemplateSpec[] = [
  yidaoSpec, shenbianyunSpec, youyiSpec, customSpec, aosaixSpec,
];

/** 合并后的完整 spec 列表（内置 + 用户覆盖），供管理界面统一展示 */
export function allSpecs(userSpecs: TemplateSpec[]): TemplateSpec[] {
  return mergeSpecs(BUILTIN_SPECS, userSpecs);
}

/** 注册所有启用 spec：先清空再全量注册；同 key 用户覆盖内置；停用者不注册（卡片不展示、不导出） */
export function setupSpecTemplates(userSpecs: TemplateSpec[]): void {
  clearTemplates();
  for (const spec of allSpecs(userSpecs)) {
    if (spec.enabled) registerSpecTemplate(spec);
  }
}
