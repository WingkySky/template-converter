// 本公司内置 spec（2026-11-26 统一 spec）——元数据从旧 youyi.ts 逐字搬移。
// generation.mode='builder'：生成仍走 buildYouyiWorkbook，输出字节级不变。
import type { TemplateSpec } from '../spec-model';

export const youyiSpec: TemplateSpec = {
  key: 'youyi',
  order: 2,
  name: '本公司',
  icon: 'users',
  desc: '详细模版（保留配置表和任务清单）',
  origin: 'builtin',
  enabled: true,
  generation: { mode: 'builder', builder: 'youyi' },
  capabilities: { supportsSplit: true, supportsBatchNo: false },
  // 17 列按旧 headers 逐字搬移；无源字段的列 source 留空
  columns: [
    { header: '出错信息', colIndex: 0, source: '' },
    { header: '平台', colIndex: 1, source: '' },
    { header: '商社编号', colIndex: 2, source: 'shangSheId' },
    { header: '姓名', colIndex: 3, source: 'name' },
    { header: '身份证号码', colIndex: 4, source: 'idCard' },
    { header: '性别', colIndex: 5, source: 'gender' },
    { header: '任务清单', colIndex: 6, source: '' },
    { header: '税源地', colIndex: 7, source: '' },
    { header: '工种', colIndex: 8, source: '' },
    { header: '手机号码', colIndex: 9, source: 'phone' },
    { header: '账号', colIndex: 10, source: 'bankCard' },
    { header: '银行名称', colIndex: 11, source: 'bankName' },
    { header: '银行所属地', colIndex: 12, source: 'location' },
    { header: '税前金额', colIndex: 13, source: 'amount' },
    { header: '个税金额', colIndex: 14, source: '' },
    { header: '商业保险', colIndex: 15, source: '' },
    { header: '备注', colIndex: 16, source: 'note' },
  ],
  extras: { keepSideNotes: false },
  naming: { pattern: '本公司_转换结果_{date}', fallbackPattern: '本公司_转换结果_{date}' },
};
