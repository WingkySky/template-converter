// 身边云内置 spec（2026-11-26 统一 spec）——元数据从旧 shenbianyun.ts 逐字搬移。
// generation.mode='builder'：生成仍走 buildShenbianyunWorkbookCore，输出字节级不变。
import type { TemplateSpec } from '../spec-model';

export const shenbianyunSpec: TemplateSpec = {
  key: 'shenbianyun',
  order: 1,
  name: '身边云',
  icon: 'cloud',
  desc: '付款模版（保留说明行、批次号行和表头）',
  origin: 'builtin',
  enabled: true,
  generation: { mode: 'builder', builder: 'shenbianyun' },
  capabilities: { supportsSplit: true, supportsBatchNo: true },
  // 9 列按旧 headers 逐字搬移；前两列（商户订单号/任务ID）源数据无对应字段，source 留空
  columns: [
    { header: '商户订单号（非必填）', colIndex: 0, source: '' },
    { header: '任务ID（条件必填）', colIndex: 1, source: '' },
    { header: '收款人姓名（必填）', colIndex: 2, source: 'name' },
    { header: '身份证号（必填）', colIndex: 3, source: 'idCard' },
    { header: '收款账号（条件必填）', colIndex: 4, source: 'bankCard' },
    { header: '付款金额（元，必填）', colIndex: 5, source: 'amount' },
    { header: '手机号（必填）', colIndex: 6, source: 'phone' },
    { header: '备注（非必填）', colIndex: 7, source: 'note' },
    { header: '自定义备注（非必填）', colIndex: 8, source: '' },
  ],
  extras: { keepSideNotes: false },
  naming: { pattern: '{batchNo}_身边云', fallbackPattern: '身边云_转换结果_{date}' },
};
