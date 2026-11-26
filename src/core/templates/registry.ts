// 模版注册表（2026-11-26 统一 spec）——TEMPLATES 为空容器，由 setup.ts 装配所有内置 spec。
// 所有模板（含旧 4 个）都是 TemplateSpec，spec.generation 决定走 builder 还是 clone。
// buildFileName 返回不含扩展名的文件名主体，扩展名由 buildFileNameForTemplate 统一追加。
import type { Rows, OutputRowMeta } from '../../types';
import type { KB } from '../kb/model';
import type { WorkbookLike } from '../export/zip';
import type { TemplateSpec } from './spec-model';
import { specToFields } from './spec-model';
import { buildWorkbookFromSpec } from './spec-engine';
import { getTodayStr } from '../export/naming';

/** 模版构建上下文（调用方从 state 构造；core 不读 state） */
export interface TemplateContext {
  headers: string[];
  rows: Rows;
  meta: OutputRowMeta[];
  batchNo: string;
  kb: KB;
  options: { plainAmount: boolean };
  templateFile?: ArrayBuffer | Uint8Array;
}

/** 单个目标模版的注册表条目 */
export interface TemplateDefinition {
  key: string;
  name: string;
  icon: string;
  desc: string;
  headers: string[];
  fieldMap: Record<string, string>;
  buildWorkbook(ctx: TemplateContext): Promise<WorkbookLike>;
  buildFileName(ctx: TemplateContext): string;
  supportsSplit: boolean;          // 跟随通用拆分
  supportsBatchNo: boolean;        // 是否参与批次号命名
  /** 所有模板都有 spec（2026-11-26 统一）——generation 决定生成路径 */
  spec: TemplateSpec;
}

// 模版注册表：空容器，由 setupSpecTemplates() 装配（所有模板均为 spec 驱动）
export const TEMPLATES: Record<string, TemplateDefinition> = {};

/** 按 key 查模版定义 */
export function getTemplate(key: string): TemplateDefinition {
  return TEMPLATES[key];
}

/** 查表分发：构建目标模版工作簿 */
export async function buildWorkbookForTemplate(key: string, ctx: TemplateContext): Promise<WorkbookLike> {
  return getTemplate(key).buildWorkbook(ctx);
}

/** 查表分发：目标模版导出文件名（ext 为不带点的扩展名） */
export function buildFileNameForTemplate(key: string, ext: string, ctx: TemplateContext): string {
  return `${getTemplate(key).buildFileName(ctx)}.${ext}`;
}

/** 按命名模式渲染文件名主体：{batchNo}/{name}/{date} 占位符替换 */
export function renderNaming(naming: TemplateSpec['naming'], ctx: TemplateContext, templateName: string): string {
  const pattern = ctx.batchNo ? naming.pattern : naming.fallbackPattern;
  return pattern
    .replace(/\{batchNo\}/g, ctx.batchNo)
    .replace(/\{name\}/g, templateName)
    .replace(/\{date\}/g, getTodayStr());
}

/** 把一个 TemplateSpec 注册为 TemplateDefinition（2026-11-26 配置驱动） */
export function registerSpecTemplate(spec: TemplateSpec): void {
  const { headers, fieldMap } = specToFields(spec);
  TEMPLATES[spec.key] = {
    key: spec.key,
    name: spec.name,
    icon: spec.icon,
    desc: spec.desc,
    headers,
    fieldMap,
    spec,
    async buildWorkbook(ctx) {
      return buildWorkbookFromSpec(spec, ctx);
    },
    buildFileName(ctx) {
      return renderNaming(spec.naming, ctx, spec.name);
    },
    supportsSplit: spec.capabilities?.supportsSplit ?? true,
    supportsBatchNo: spec.capabilities?.supportsBatchNo ?? spec.naming.pattern.includes('{batchNo}'),
  };
}

/** 清空注册表（setup 重装时用） */
export function clearTemplates(): void {
  for (const key of Object.keys(TEMPLATES)) delete TEMPLATES[key];
}
