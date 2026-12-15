// 模板管理器 UI 回归：接入引导可见 + 解析错误提示可读（2026-11-26 用户反馈）
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { parseErrorText } from '../../../src/ui/template-manager';

describe('parseErrorText', () => {
  it('把损坏/格式错误转成可操作的中文提示', () => {
    const msg = parseErrorText(new Error('模板文件解析失败（不是有效 xlsx）：Cannot read properties'));
    expect(msg).toContain('另存为 .xlsx');
    expect(msg).toContain('未加密');
  });

  it('空文件提示补充表头要求', () => {
    const msg = parseErrorText(new Error('模板文件为空'));
    expect(msg).toContain('前 30 行内写有字段表头');
  });

  it('未知错误保留原始信息', () => {
    const msg = parseErrorText(new Error('某个罕见错误'));
    expect(msg).toContain('某个罕见错误');
  });
});

describe('管理器列表视图', () => {
  let els: Map<string, Record<string, unknown>>;
  let docClickHandlers: Array<(e?: unknown) => void>;
  let store: Map<string, string>;

  beforeEach(() => {
    els = new Map();
    docClickHandlers = [];
    store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    });
    vi.stubGlobal('alert', vi.fn());
    const makeEl = (id = '') => {
      const e: Record<string, unknown> = {
        id, innerHTML: '', value: '', dataset: {},
        classList: { add: vi.fn(), remove: vi.fn(), contains: vi.fn(() => false), toggle: vi.fn() },
        listeners: new Map<string, Array<(e?: unknown) => void>>(),
        addEventListener(type: string, fn: (e?: unknown) => void) {
          const arr = (this.listeners as Map<string, Array<(e?: unknown) => void>>).get(type) || [];
          arr.push(fn);
          (this.listeners as Map<string, Array<(e?: unknown) => void>>).set(type, arr);
        },
        querySelectorAll: () => [],
      };
      let currentId = id;
      Object.defineProperty(e, 'id', {
        get: () => currentId,
        set: v => { currentId = v; els.set(v, e); },
      });
      if (id) els.set(id, e);
      return e;
    };
    vi.stubGlobal('document', {
      // stub 不解析 innerHTML 字符串，需为管理器动态节点自动建桩
      getElementById: (id: string) => {
        if (!els.has(id) && ['tm-body', 'tm-foot', 'tm-name', 'tm-desc', 'tm-icon'].includes(id)) els.set(id, makeEl(id));
        return els.get(id) ?? null;
      },
      createElement: () => makeEl(),
      body: { appendChild: vi.fn() },
      addEventListener: (type: string, fn: (e?: unknown) => void) => {
        if (type === 'click') docClickHandlers.push(fn);
      },
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  /** 触发管理器内某个 data-action 的点击委托 */
  function clickAction(action: string, key = ''): void {
    const overlay = els.get('tm-overlay');
    const listeners = overlay?.listeners as Map<string, Array<(e?: unknown) => void>> | undefined;
    const actionEl = { dataset: { action, key } };
    for (const handler of listeners?.get('click') || []) {
      handler({ target: { closest: () => actionEl } });
    }
  }

  async function openManager(): Promise<void> {
    const { initTemplateManager } = await import('../../../src/ui/template-manager');
    initTemplateManager();
    clickAction('tmClose'); // 复位模块内的编辑态
    expect(docClickHandlers).toHaveLength(1);
    docClickHandlers[0]({ target: { closest: (sel: string) => sel === '[data-action="openTemplateManager"]' ? {} : null } });
  }

  function savedSpecs(): Array<Record<string, unknown>> {
    const raw = store.get('template-specs-v1');
    return raw ? (JSON.parse(raw).specs as Array<Record<string, unknown>>) : [];
  }

  it('上传区展示格式与表头要求引导', async () => {
    // 动态 import 确保拿到 stub 后的 document
    const { initTemplateManager } = await import('../../../src/ui/template-manager');
    initTemplateManager();
    // 模拟点击「添加平台模板」入口，触发 open() → render()
    expect(docClickHandlers).toHaveLength(1);
    docClickHandlers[0]({ target: { closest: (sel: string) => sel === '[data-action="openTemplateManager"]' ? {} : null } });
    const bodyHTML = String(els.get('tm-body')?.innerHTML ?? '');
    expect(bodyHTML).toContain('接入新平台模板');
    expect(bodyHTML).toContain('表头可在前 30 行');
    expect(bodyHTML).toContain('另存为 .xlsx');
  });

  it('可改内置模板的显示名/描述/图标，且仍为内置覆盖（可恢复）', async () => {
    await openManager();
    clickAction('tmEdit', 'aosaix');
    // stub 的 tm-name/tm-desc/tm-icon 在 getElementById 时才建桩
    (document.getElementById('tm-name') as unknown as { value: string }).value = '奥塞斯-改名';
    (document.getElementById('tm-desc') as unknown as { value: string }).value = '新描述';
    (document.getElementById('tm-icon') as unknown as { value: string }).value = 'rocket';
    clickAction('tmSaveEdit');

    const saved = savedSpecs().find(s => s.key === 'aosaix')!;
    expect(saved.name).toBe('奥塞斯-改名');
    expect(saved.desc).toBe('新描述');
    expect(saved.icon).toBe('rocket');
    expect(saved.origin).toBe('builtin');
    expect(String(els.get('tm-body')?.innerHTML)).toContain('恢复默认');
  });

  it('上移交换相邻模板的 order，恢复默认后内置版本回退', async () => {
    await openManager();
    clickAction('tmMoveUp', 'aosaix');
    let specs = savedSpecs();
    expect(specs.find(s => s.key === 'aosaix')?.order).toBe(3);
    expect(specs.find(s => s.key === 'custom')?.order).toBe(4);

    clickAction('tmReset', 'aosaix');
    specs = savedSpecs();
    expect(specs.find(s => s.key === 'aosaix')).toBeUndefined();
    expect(specs.find(s => s.key === 'custom')?.order).toBe(4);
  });

  it('列表提供编辑与上下移入口，末位下移按钮禁用', async () => {
    await openManager();
    const html = String(els.get('tm-body')?.innerHTML ?? '');
    expect(html).toContain('data-action="tmEdit"');
    expect(html).toContain('data-action="tmMoveUp"');
    expect(html).toContain('data-action="tmMoveDown"');
    expect(html).toContain('disabled');
  });
});
