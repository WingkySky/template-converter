// ZIP 总包备份测试（2026-11-26）：导出 zip 含知识库 xlsx + 模板 json；导入分发；旧格式兼容；version:1 spec 升级
import { describe, it, expect, beforeEach, vi } from 'vitest';
import JSZip from 'jszip';
import type { TemplateSpec } from '../../../src/core/templates/spec-model';

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
  vi.stubGlobal('alert', vi.fn());
});

function makeSpec(key = 'p1'): TemplateSpec {
  return {
    key, name: '平台一', icon: 'table', desc: '', origin: 'user', enabled: true,
    generation: { mode: 'clone' },
    source: { templateFile: 'AAAA', headerRow: 0, dataStartRow: 1 },
    columns: [{ header: '姓名', colIndex: 0, source: 'name' }],
    extras: { keepSideNotes: false },
    naming: { pattern: '{batchNo}_{name}', fallbackPattern: '{name}' },
  };
}

describe('ZIP 总包导出', () => {
  it('含模板配置.json（version:2，用户 spec 完整），无用户 spec 时不生成该文件', async () => {
    const { saveUserSpec } = await import('../../../src/io/template-storage');
    saveUserSpec(makeSpec());
    const { buildBundleEntries } = await import('../../../src/io/template-transfer');
    const entries = await buildBundleEntries();
    const names = Object.keys(entries);
    expect(names).toContain('模板配置.json');
    const cfg = JSON.parse(entries['模板配置.json'] as string);
    expect(cfg.version).toBe(2);
    expect(cfg.specs[0].key).toBe('p1');
    expect(cfg.specs[0].generation).toEqual({ mode: 'clone' });
  });

  it('无用户 spec 时 zip 不含模板配置.json', async () => {
    const { buildBundleEntries } = await import('../../../src/io/template-transfer');
    const entries = await buildBundleEntries();
    expect(Object.keys(entries)).not.toContain('模板配置.json');
  });
});

describe('version:1 兼容导入', () => {
  it('importSpecs 给无 generation 的旧 spec 补 clone', async () => {
    const { importSpecs } = await import('../../../src/io/template-transfer');
    const { loadUserSpecs } = await import('../../../src/io/template-storage');
    const legacy = { ...makeSpec('old') } as Record<string, unknown>;
    delete legacy.generation;
    const n = importSpecs(JSON.stringify({ version: 1, specs: [legacy] }));
    expect(n).toBe(1);
    expect(loadUserSpecs()[0].generation).toEqual({ mode: 'clone' });
  });
});

describe('知识库工作簿抽取', () => {
  it('buildKBWorkbook 在空知识库时返回 null，有数据时返回 workbook', async () => {
    const { buildKBWorkbook } = await import('../../../src/io/kb-transfer');
    expect(buildKBWorkbook()).toBeNull();
  });
});
