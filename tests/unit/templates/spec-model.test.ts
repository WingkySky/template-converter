// TemplateSpec 纯数据模型 + 派生/合并纯函数测试（2026-11-26 设计）
import { describe, it, expect } from 'vitest';
import {
  specToFields, mergeSpecs, enabledSpecs, isTemplateSpec, upgradeLegacySpec, type TemplateSpec,
} from '../../../src/core/templates/spec-model';

function makeAosaixSpec(overrides: Partial<TemplateSpec> = {}): TemplateSpec {
  return {
    key: 'aosaix',
    name: '奥赛斯',
    icon: 'table',
    desc: '佣金发放模板',
    origin: 'builtin',
    enabled: true,
    generation: { mode: 'clone' },
    source: { templateFile: 'base64placeholder', sheetName: 'Sheet1', headerRow: 0, dataStartRow: 1 },
    columns: [
      { header: '姓名', colIndex: 0, source: 'name', format: 'raw' },
      { header: '手机号/身份证号', colIndex: 1, source: 'idCard', fallback: 'phone', format: 'identity' },
      { header: '佣金', colIndex: 2, source: 'amount', format: 'plain2' },
      { header: '佣金摘要', colIndex: 3, source: 'note', format: 'raw' },
    ],
    extras: { keepSideNotes: true, noteAnchor: '填表说明：' },
    naming: { pattern: '{batchNo}_奥赛斯', fallbackPattern: '奥赛斯_转换结果_{date}' },
    ...overrides,
  };
}

describe('specToFields', () => {
  it('奥赛斯 spec 派生 4 列 headers，fieldMap 只登记主源不含 fallback', () => {
    const f = specToFields(makeAosaixSpec());
    expect(f.headers).toEqual(['姓名', '手机号/身份证号', '佣金', '佣金摘要']);
    expect(f.fieldMap).toEqual({
      name: '姓名', idCard: '手机号/身份证号', amount: '佣金', note: '佣金摘要',
    });
    expect(f.fieldMap).not.toHaveProperty('phone');
  });

  it('跳过空 source 列，headers 仍保留该列', () => {
    const spec = makeAosaixSpec({
      columns: [
        { header: '姓名', colIndex: 0, source: 'name' },
        { header: '未知列', colIndex: 1, source: '' },
      ],
    });
    const f = specToFields(spec);
    expect(f.headers).toEqual(['姓名', '未知列']);
    expect(f.fieldMap).toEqual({ name: '姓名' });
  });
});

describe('mergeSpecs / enabledSpecs', () => {
  it('按 order 升序排列，无 order 者保持原相对顺序', () => {
    const a = { ...makeAosaixSpec(), key: 'a', order: 2 };
    const b = { ...makeAosaixSpec(), key: 'b', order: 0 };
    const c = { ...makeAosaixSpec(), key: 'c' };
    const d = { ...makeAosaixSpec(), key: 'd', order: 1 };
    expect(mergeSpecs([a, b, c, d], []).map(s => s.key)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('用户覆盖记录带 order 时按新顺序展示', () => {
    const builtin = [{ ...makeAosaixSpec(), key: 'a', order: 1 }];
    const user = [{ ...makeAosaixSpec(), key: 'a', order: 0, name: '改名' }];
    expect(mergeSpecs(builtin, user)[0].name).toBe('改名');
    expect(mergeSpecs(builtin, user)[0].order).toBe(0);
  });

  it('用户同 key 覆盖内置；停用的 spec 不出现在启用列表', () => {
    const builtin = [makeAosaixSpec()];
    const user = [{ ...makeAosaixSpec(), enabled: false, name: '奥赛斯-改' }];
    const merged = mergeSpecs(builtin, user);
    expect(merged.find(s => s.key === 'aosaix')?.name).toBe('奥赛斯-改');
    expect(merged).toHaveLength(1);
    expect(enabledSpecs(merged).some(s => s.key === 'aosaix')).toBe(false);
  });

  it('不同 key 并存，用户 spec 排在后面', () => {
    const builtin = [makeAosaixSpec()];
    const user = [makeAosaixSpec({ key: 'newplat', name: '新平台', origin: 'user' })];
    const merged = mergeSpecs(builtin, user);
    expect(merged.map(s => s.key)).toEqual(['aosaix', 'newplat']);
    expect(enabledSpecs(merged)).toHaveLength(2);
  });
});

describe('isTemplateSpec', () => {
  it('校验必备字段，缺字段/错误类型返回 false', () => {
    expect(isTemplateSpec(makeAosaixSpec())).toBe(true);
    expect(isTemplateSpec({ key: 'x' })).toBe(false);
    expect(isTemplateSpec(null)).toBe(false);
    expect(isTemplateSpec({ ...makeAosaixSpec(), columns: 'bad' })).toBe(false);
    expect(isTemplateSpec({ ...makeAosaixSpec(), source: {} })).toBe(false);
  });
});

describe('generation 判别式（2026-11-26 统一 spec）', () => {
  it('builder 模式无 source 合法；clone 模式无 source 非法', () => {
    const base = makeAosaixSpec();
    const builderSpec = { ...base, generation: { mode: 'builder', builder: 'yidao' }, source: undefined };
    expect(isTemplateSpec(builderSpec)).toBe(true);
    expect(isTemplateSpec({ ...base, generation: { mode: 'clone' }, source: undefined })).toBe(false);
  });
  it('非法 builder 名被拒', () => {
    expect(isTemplateSpec({ ...makeAosaixSpec(), generation: { mode: 'builder', builder: 'bogus' } })).toBe(false);
  });
  it('缺 generation 的 spec 被拒（新数据必须合规）', () => {
    const { generation: _g, ...legacy } = makeAosaixSpec();
    expect(isTemplateSpec(legacy)).toBe(false);
  });
});

describe('upgradeLegacySpec（version:1 兼容）', () => {
  it('给无 generation 的旧 spec 补 clone，已有 generation 的原样返回', () => {
    const { generation: _g, ...legacy } = makeAosaixSpec();
    const upgraded = upgradeLegacySpec(legacy as TemplateSpec);
    expect(upgraded.generation).toEqual({ mode: 'clone' });
    expect(isTemplateSpec(upgraded)).toBe(true);
    const current = makeAosaixSpec();
    expect(upgradeLegacySpec(current)).toBe(current);
  });
});
