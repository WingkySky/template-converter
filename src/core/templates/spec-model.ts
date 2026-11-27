// TemplateSpec 纯数据模型（2026-11-26 设计）——描述一个目标平台模板的 JSON 配置。
// 核心原则：纯数据、无函数、无 DOM/localStorage 依赖，可 JSON 序列化、可单测。
// 设计文档：docs/superpowers/specs/2026-11-26-template-config-design.md

/** 单元格值格式化策略 */
export type FormatKind = 'raw' | 'plain2' | 'amount' | 'identity';

/** 生成方式判别式（2026-11-26 统一 spec）：
 *  - builder：走原 builders 代码重建工作簿（旧 4 模板，输出字节级不变，无底版）
 *  - clone：读 source.templateFile 克隆原表填数据（新平台） */
export type Generation =
  | { mode: 'builder'; builder: 'yidao' | 'shenbianyun' | 'youyi' | 'custom' }
  | { mode: 'clone' };

/** 模板能力开关（从旧 TemplateDefinition 的 supports* 搬到 spec，纯数据） */
export interface Capabilities {
  supportsSplit: boolean;
  supportsBatchNo: boolean;
}

/** 单列规格：目标列索引 + 源字段 + 可选备源 + 格式化 */
export interface ColumnSpec {
  /** 目标表头文本（解析得到，用于展示与列定位） */
  header: string;
  /** 目标列索引（0-based，克隆模式下直接写入该列） */
  colIndex: number;
  /** 主源字段类型（name/idCard/phone/amount/note/...），空串表示未识别 */
  source: string;
  /** 备源字段：主源为空时取此字段（奥赛斯 B 列 = phone） */
  fallback?: string;
  /** 值格式化策略 */
  format?: FormatKind;
  /** 固定值列（如某些平台的批次标识） */
  staticValue?: string;
}

/** 目标平台模板的完整配置——纯数据 */
export interface TemplateSpec {
  /** 唯一标识，如 'aosaix' */
  key: string;
  /** 显示名，如 '奥赛斯' */
  name: string;
  /** 卡片展示顺序（升序）；缺省按注册顺序 */
  order?: number;
  /** 图标 key（沿用现有 icons 集合） */
  icon: string;
  /** 卡片描述 */
  desc: string;
  /** 内置 or 用户自建 */
  origin: 'builtin' | 'user';
  /** 是否启用；false 时卡片不展示、不参与导出 */
  enabled: boolean;
  /** 生成方式（必填）——决定走原 builders 还是克隆底版 */
  generation: Generation;
  /** 能力开关；缺省按 {supportsSplit:true, supportsBatchNo:false} 处理 */
  capabilities?: Capabilities;
  /** 模板文件与版式；builder 模式无底版，此字段缺省 */
  source?: {
    /** base64 编码的 xlsx 模板（内置随包，用户存本地） */
    templateFile: string;
    /** 目标 sheet，缺省取第一个 */
    sheetName?: string;
    /** 表头所在行（0-based） */
    headerRow: number;
    /** 数据起始行（0-based） */
    dataStartRow: number;
  };
  /** 列映射 */
  columns: ColumnSpec[];
  /** 保留区 */
  extras: {
    /** 是否保留表头右侧/下方的说明区 */
    keepSideNotes: boolean;
    /** 说明区定位锚点表头文本，如 '填表说明：'（缺省自动探测） */
    noteAnchor?: string;
  };
  /** 命名 */
  naming: {
    /** 形如 '{batchNo}_奥赛斯' */
    pattern: string;
    /** 无批次号时的模式 */
    fallbackPattern: string;
  };
}

/** 解析草稿——spec 的未完成态，供 UI 确认前编辑 */
export interface SpecDraft extends TemplateSpec {
  /** 每列自动识别的置信度（0~1，UI 高亮低置信列） */
  confidence: Record<number, number>;
  /** 解析告警（未识别列、合并列等） */
  warnings: string[];
}

/** 从 spec 派生 registry 需要的 headers/fieldMap（主源优先，fallback 不登记） */
export function specToFields(spec: TemplateSpec): {
  headers: string[];
  fieldMap: Record<string, string>;
} {
  const headers = spec.columns.map(c => c.header);
  const fieldMap: Record<string, string> = {};
  for (const col of spec.columns) {
    if (col.source) fieldMap[col.source] = col.header;
  }
  return { headers, fieldMap };
}

/** 合并内置与用户 spec：用户同 key 覆盖内置，再按 order 升序稳定排序 */
export function mergeSpecs(builtin: TemplateSpec[], user: TemplateSpec[]): TemplateSpec[] {
  const merged: TemplateSpec[] = [];
  const userByKey = new Map(user.map(s => [s.key, s]));
  const seen = new Set<string>();
  for (const spec of builtin) {
    merged.push(userByKey.get(spec.key) ?? spec);
    seen.add(spec.key);
  }
  for (const spec of user) {
    if (!seen.has(spec.key)) merged.push(spec);
  }
  // 无 order 者用合并后的原索引作为隐式顺序，保证同值时稳定
  return merged
    .map((spec, idx) => ({ spec, idx, sortKey: spec.order ?? idx }))
    .sort((a, b) => a.sortKey - b.sortKey || a.idx - b.idx)
    .map(x => x.spec);
}

/** 过滤出启用的 spec */
export function enabledSpecs(specs: TemplateSpec[]): TemplateSpec[] {
  return specs.filter(s => s.enabled);
}

/** 兼容 version:1 旧备份：无 generation 的 spec 补 clone（旧格式只有克隆模板）。
 * 已有 generation 的对象原样返回（引用不变），便于导入边界无侵入升级。 */
export function upgradeLegacySpec(spec: TemplateSpec): TemplateSpec {
  if ((spec as { generation?: unknown }).generation) return spec;
  return { ...spec, generation: { mode: 'clone' } };
}

/** 运行时校验一个未知对象是否为合法 TemplateSpec（导入备份用） */
export function isTemplateSpec(value: unknown): value is TemplateSpec {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (typeof v.key !== 'string' || !v.key) return false;
  if (typeof v.name !== 'string' || typeof v.icon !== 'string' || typeof v.desc !== 'string') return false;
  if (v.origin !== 'builtin' && v.origin !== 'user') return false;
  if (typeof v.enabled !== 'boolean') return false;

  // generation 判别式：决定 source/columns 的校验口径
  const gen = v.generation as { mode?: unknown; builder?: unknown } | undefined;
  if (!gen || typeof gen !== 'object') return false;
  if (gen.mode === 'builder') {
    if (!['yidao', 'shenbianyun', 'youyi', 'custom'].includes(gen.builder as string)) return false;
  } else if (gen.mode === 'clone') {
    if (!v.source || typeof v.source !== 'object') return false;
    const src = v.source as Record<string, unknown>;
    if (typeof src.templateFile !== 'string' || typeof src.headerRow !== 'number' || typeof src.dataStartRow !== 'number') return false;
  } else {
    return false;
  }

  if (!Array.isArray(v.columns)) return false;
  if (!v.extras || typeof v.extras !== 'object') return false;
  if (typeof (v.extras as Record<string, unknown>).keepSideNotes !== 'boolean') return false;
  if (!v.naming || typeof v.naming !== 'object') return false;
  const naming = v.naming as Record<string, unknown>;
  if (typeof naming.pattern !== 'string' || typeof naming.fallbackPattern !== 'string') return false;
  return true;
}
