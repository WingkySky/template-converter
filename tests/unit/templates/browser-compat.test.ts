// 浏览器兼容回归（2026-11-26）：曾因 spec-parser/spec-engine 直接用 Node 全局 Buffer，
// 导致浏览器上传模板时报 "Buffer is not defined"。Node 测试环境自带 Buffer 所以 539 个单测全绿也抓不到。
// 本文件用两道防线：① base64 工具在移除 Buffer 后仍可用；② 模板链路源码不再引用 Buffer 且行为上走 btoa/atob。
// 注：ExcelJS 的 Node 实现内部依赖 Buffer.isBuffer / Buffer.from，无法在 Node 里整段模拟浏览器 bundle，
// 因此完整链路的功能验证仍由 spec-parser.test / spec-engine.test / aosaix-integration.test 承担。
import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { arrayBufferToBase64, base64ToArrayBuffer } from '../../../src/core/templates/base64';
import { parseTemplateFile } from '../../../src/core/templates/spec-parser';
import { buildWorkbookFromSpec } from '../../../src/core/templates/spec-engine';
import type { TemplateSpec } from '../../../src/core/templates/spec-model';
import type { TemplateContext } from '../../../src/core/templates/registry';

const FIXTURE = path.resolve(__dirname, '../../fixtures/templates/aosaix.xls');
const SRC_DIR = path.resolve(__dirname, '../../../src/core/templates');

function fixtureBuffer(): ArrayBuffer {
  const buf = fs.readFileSync(FIXTURE);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

afterEach(() => vi.unstubAllGlobals());

describe('base64 工具', () => {
  it('编码结果与 Node Buffer 一致', () => {
    const src = new Uint8Array([0, 1, 2, 253, 254, 255]).buffer;
    expect(arrayBufferToBase64(src)).toBe(Buffer.from(new Uint8Array(src)).toString('base64'));
  });

  it('超过 32KB 分块编码后往返一致', () => {
    const src = new Uint8Array(70000);
    for (let i = 0; i < src.length; i++) src[i] = i % 256;
    const roundTrip = new Uint8Array(base64ToArrayBuffer(arrayBufferToBase64(src.buffer)));
    expect(roundTrip).toEqual(src);
  });

  it('移除全局 Buffer 后仍能编解码', () => {
    vi.stubGlobal('Buffer', undefined);
    const src = new Uint8Array([72, 101, 108, 108, 111]).buffer;
    const encoded = arrayBufferToBase64(src);
    expect(encoded).toBe('SGVsbG8=');
    expect(new Uint8Array(base64ToArrayBuffer(encoded))).toEqual(new Uint8Array([72, 101, 108, 108, 111]));
  });
});

describe('模板链路不再依赖 Node Buffer（回归防护）', () => {
  it('spec-parser / spec-engine / base64 源码中不含 Buffer 标识符', () => {
    for (const file of ['spec-parser.ts', 'spec-engine.ts', 'base64.ts']) {
      const source = fs.readFileSync(path.join(SRC_DIR, file), 'utf-8');
      // 排除 ExcelJS.Buffer 类型断言（编译期擦除，浏览器无影响），只查运行时 Buffer.xxx(...) 调用
      expect(source, `${file} 不应调用 Node Buffer`).not.toMatch(/(?:^|[^\w.])Buffer\s*[.[(]/);
    }
  });

  it('上传模板编码走 btoa，克隆导出解码走 atob', async () => {
    const btoaSpy = vi.spyOn(globalThis, 'btoa');
    const draft = await parseTemplateFile(fixtureBuffer());
    expect(btoaSpy).toHaveBeenCalled();
    expect(draft.source!.templateFile).toBeTruthy();
    btoaSpy.mockRestore();

    const atobSpy = vi.spyOn(globalThis, 'atob');
    const { confidence: _c, warnings: _w, ...spec } = draft;
    const ctx: TemplateContext = {
      headers: ['姓名', '手机号/身份证号', '佣金', '佣金摘要'],
      rows: [['张三', '110101199001011234', 1234.57, '6月佣金']],
      meta: [{
        fileName: 'src.xlsx', sheetName: 'Sheet1',
        rawRow: ['张三', '110101199001011234', 1234.57, '6月佣金'],
        typeToCol: { name: 0, idCard: 1, amount: 2, note: 3 },
      }],
      batchNo: 'B001',
      kb: { shangSheMap: {}, configData: { taxSources: [], platforms: [] }, taskListData: [], lastUpdated: null },
      options: { plainAmount: true },
    };
    const result = await buildWorkbookFromSpec(spec as TemplateSpec, ctx);
    expect(atobSpy).toHaveBeenCalled();
    const out = (result as { __exceljsBuffer?: ArrayBuffer | Uint8Array }).__exceljsBuffer;
    expect(out).toBeTruthy();
    expect(out!.byteLength).toBeGreaterThan(0);
    atobSpy.mockRestore();
  });
});
