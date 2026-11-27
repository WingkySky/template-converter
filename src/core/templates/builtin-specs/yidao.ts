// 移步到岗内置 spec（2026-11-26 统一 spec）——元数据从旧 yidao.ts 逐字搬移。
// generation.mode='builder'：生成仍走 buildYidaoWorkbook，输出字节级不变。
import type { TemplateSpec } from '../spec-model';

export const yidaoSpec: TemplateSpec = {
  key: 'yidao',
  order: 0,
  name: '移步到岗',
  icon: 'rocket',
  desc: '简洁模版，6列核心信息（保留模版结构）',
  origin: 'builtin',
  enabled: true,
  generation: { mode: 'builder', builder: 'yidao' },
  capabilities: { supportsSplit: true, supportsBatchNo: true },
  columns: [
    { header: '姓名', colIndex: 0, source: 'name' },
    { header: '身份证', colIndex: 1, source: 'idCard' },
    { header: '手机号', colIndex: 2, source: 'phone' },
    { header: '开户银行', colIndex: 3, source: 'bankName' },
    { header: '银行卡号', colIndex: 4, source: 'bankCard' },
    { header: '税前金额', colIndex: 5, source: 'amount' },
  ],
  extras: { keepSideNotes: false },
  naming: { pattern: '{batchNo}_移步到岗', fallbackPattern: '移步到岗_转换结果_{date}' },
};
