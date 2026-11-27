// 自定义模版内置 spec（2026-11-26 统一 spec）——元数据从旧 custom.ts 逐字搬移。
// generation.mode='builder'：生成仍走 buildGenericWorkbook，输出字节级不变。
// 注意：卡片显示名是「自定义模版」，但导出文件名用旧常量「自定义」（写在 naming 里）。
// 动态列映射（showCustomMappingUI/genCustom）在 UI 层运行时注入 headers，spec.columns 留空。
import type { TemplateSpec } from '../spec-model';

export const customSpec: TemplateSpec = {
  key: 'custom',
  order: 3,
  name: '自定义模版',
  icon: 'edit',
  desc: '自由定义列名和顺序',
  origin: 'builtin',
  enabled: true,
  generation: { mode: 'builder', builder: 'custom' },
  capabilities: { supportsSplit: true, supportsBatchNo: false },
  columns: [],
  extras: { keepSideNotes: false },
  naming: { pattern: '自定义_转换结果_{date}', fallbackPattern: '自定义_转换结果_{date}' },
};
