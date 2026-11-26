// io/template-storage 测试：localStorage 读写用户 spec、schema 校验、损坏兜底
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadUserSpecs, saveUserSpec, deleteUserSpec } from '../../../src/io/template-storage';
import type { TemplateSpec } from '../../../src/core/templates/spec-model';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
});

function makeSpec(key = 'p1', name = '平台一'): TemplateSpec {
  return {
    key, name, icon: 'table', desc: '', origin: 'user', enabled: true,
    generation: { mode: 'clone' },
    source: { templateFile: 'AAAA', headerRow: 0, dataStartRow: 1 },
    columns: [{ header: '姓名', colIndex: 0, source: 'name' }],
    extras: { keepSideNotes: false },
    naming: { pattern: '{batchNo}_{name}', fallbackPattern: '{name}' },
  };
}

describe('template-storage', () => {
  it('空存储返回空数组', () => {
    expect(loadUserSpecs()).toEqual([]);
  });

  it('save 后 load 返回保存的 spec', () => {
    saveUserSpec(makeSpec());
    expect(loadUserSpecs()).toEqual([makeSpec()]);
  });

  it('同 key 再次 save 覆盖', () => {
    saveUserSpec(makeSpec('p1', '旧'));
    saveUserSpec(makeSpec('p1', '新'));
    const specs = loadUserSpecs();
    expect(specs).toHaveLength(1);
    expect(specs[0].name).toBe('新');
  });

  it('delete 后 load 不再包含该 spec', () => {
    saveUserSpec(makeSpec('p1'));
    saveUserSpec(makeSpec('p2'));
    deleteUserSpec('p1');
    expect(loadUserSpecs().map(s => s.key)).toEqual(['p2']);
  });

  it('损坏数据返回空数组不抛错', () => {
    store.set('template-specs-v1', '{ broken json');
    expect(loadUserSpecs()).toEqual([]);
  });

  it('非法 spec（缺字段）被过滤掉', () => {
    store.set('template-specs-v1', JSON.stringify({ specs: [{ key: 'bad' }, makeSpec('good')], version: 1 }));
    expect(loadUserSpecs().map(s => s.key)).toEqual(['good']);
  });
});
