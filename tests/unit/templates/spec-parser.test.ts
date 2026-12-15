// spec-parser 测试：上传平台模板 Excel → 预填字段映射草稿
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { parseTemplateFile } from '../../../src/core/templates/spec-parser';

const FIXTURE = path.resolve(__dirname, '../../fixtures/templates/aosaix.xls');
const TRIAL = path.resolve(__dirname, '../../fixtures/templates/personal-payment-trial.xlsx');

function loadFixture(): ArrayBuffer {
  const buf = fs.readFileSync(FIXTURE);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

function loadTrial(): ArrayBuffer {
  const buf = fs.readFileSync(TRIAL);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

describe('parseTemplateFile', () => {
  it('奥塞斯模板：解析出 4 列，B 列拆为 idCard 主 + phone fallback 并给告警', async () => {
    const draft = await parseTemplateFile(loadFixture());
    expect(draft.columns.map(c => c.header)).toEqual(['姓名', '手机号/身份证号', '佣金', '佣金摘要']);
    expect(draft.columns[1].source).toBe('idCard');
    expect(draft.columns[1].fallback).toBe('phone');
    expect(draft.extras.keepSideNotes).toBe(true);
    expect(draft.extras.noteAnchor).toBe('填表说明：');
    expect(draft.warnings.some(w => w.includes('手机号/身份证号'))).toBe(true);
    expect(draft.source!.headerRow).toBe(0);
    expect(draft.source!.dataStartRow).toBe(1);
    expect(draft.source!.templateFile).toBeTruthy();
  });

  it('空列（F 列说明区）不进入 columns', async () => {
    const draft = await parseTemplateFile(loadFixture());
    expect(draft.columns.every(c => c.header.trim() !== '')).toBe(true);
    expect(draft.columns).toHaveLength(4);
  });

  it('损坏的文件 buffer 抛出可读错误', async () => {
    const bad = new Uint8Array([1, 2, 3]).buffer;
    await expect(parseTemplateFile(bad)).rejects.toThrow(/不是有效|无法|损坏|失败/);
  });

  it('个人批量付款试算模板：表头在第 2 行，说明区跳过并保留', async () => {
    const draft = await parseTemplateFile(loadTrial());
    expect(draft.source!.headerRow).toBe(1);
    expect(draft.source!.dataStartRow).toBe(2);
    expect(draft.columns).toHaveLength(7);
    expect(draft.columns.map(c => c.source)).toEqual(['', 'name', 'idCard', 'bankCard', 'amount', 'phone', 'note']);
    // 展示保留模板原文，不丢括注
    expect(draft.columns[0].header).toBe('试算订单号（非必填）');
    expect(draft.columns[4].header).toBe('试算金额（元，必填）');
    expect(draft.extras.keepSideNotes).toBe(true);
    expect(draft.warnings.some(w => w.includes('说明区'))).toBe(true);
    expect(draft.warnings.some(w => w.includes('没有数据行'))).toBe(true);
  });
});
