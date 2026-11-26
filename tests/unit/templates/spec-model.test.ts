// TemplateSpec 纯数据模型 + 派生/合并纯函数测试（2026-11-26 设计）
import { describe, it, expect } from 'vitest';
import {
  specToFields, mergeSpecs, enabledSpecs, isTemplateSpec, type TemplateSpec,
} from '../../../src/core/templates/spec-model';

function makeAosaixSpec(overrides: Partial<TemplateSpec> = {}): TemplateSpec {
  return {
    key: 'aosaix',
    name: '奥赛斯',
    icon: 'table',
    desc: '佣金发放模板',
    origin: 'builtin',
    enabled: true,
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
