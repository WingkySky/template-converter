// 模板管理器 UI（2026-11-26）：上传平台模板 → 解析预填 → 人工确认保存；列表管理（停用/删除/备份）。
// 事件委托 data-action，无内联 onclick（沿用 UI 规范）。
import { byId, escapeHTML, delegateAction } from './dom';
import { icon } from './icons';
import { parseTemplateFile } from '../core/templates/spec-parser';
import { registerSpecTemplate, TEMPLATES } from '../core/templates/registry';
import { BUILTIN_SPECS, allSpecs } from '../core/templates/setup';
import { COL_TYPE_LABELS } from '../core/mapping/column-detect';
import { loadUserSpecs, saveUserSpec, deleteUserSpec } from '../io/template-storage';
import { exportBackupBundle, importSpecs } from '../io/template-transfer';
import type { SpecDraft, TemplateSpec } from '../core/templates/spec-model';

let currentDraft: SpecDraft | null = null;
let editingKey: string | null = null;
let onSaved: (() => void) | null = null;

/** 可自选的模板卡片图标（均为 icons.ts 已有条目） */
const ICON_CHOICES = ['table', 'rocket', 'cloud', 'users', 'edit', 'folder', 'package', 'target', 'file', 'book'];

/** 把解析异常转成可操作的提示，而不是抛一堆英文技术细节 */
export function parseErrorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/不是有效 xlsx|损坏|Cannot read|Invalid|Corrupt|zip|End of stream/i.test(raw)) {
    return `文件无法读取。请确认：① 是有效的 Excel 文件；② 老式 .xls 请先另存为 .xlsx；③ 文件未加密。\n\n技术信息：${raw}`;
  }
  if (/没有工作表|为空/.test(raw)) {
    return `${raw}\n\n请确认模板至少有一张工作表，且前 30 行内写有字段表头。`;
  }
  return `解析失败：${raw}\n\n若模板前 30 行内没有「一行一列的字段名」行（例如全是说明文字），请整理后再上传。`;
}

/** 渲染一个 spec 草稿的确认表（列名 / 字段下拉 / fallback / 置信度） */
function draftFormHTML(draft: SpecDraft): string {
  const cols = draft.columns.map((col, i) => {
    const opts = Object.entries(COL_TYPE_LABELS).map(([v, label]) =>
      `<option value="${escapeHTML(v)}" ${v === col.source ? 'selected' : ''}>${escapeHTML(label)}</option>`).join('');
    const fbOpts = ['', ...Object.keys(COL_TYPE_LABELS).filter(k => k)]
      .map(v => `<option value="${escapeHTML(v)}" ${v === (col.fallback || '') ? 'selected' : ''}>${v ? escapeHTML(COL_TYPE_LABELS[v] || v) : '— 无 —'}</option>`).join('');
    const lowConf = (draft.confidence[i] ?? 1) < 0.8;
    return `<tr class="${lowConf ? 'tm-lowconf' : ''}">
      <td>${escapeHTML(col.header)}${lowConf ? ` <span class="tm-badge">待确认</span>` : ''}</td>
      <td><select data-role="source" data-idx="${i}">${opts}</select></td>
      <td><select data-role="fallback" data-idx="${i}">${fbOpts}</select></td>
    </tr>`;
  }).join('');
  return `<table class="tm-table"><thead><tr><th>模板列</th><th>对应字段</th><th>备选字段（主字段为空时用）</th></tr></thead><tbody>${cols}</tbody></table>
    ${draft.warnings.length ? `<div class="tm-warnings">${draft.warnings.map(w => `<div>· ${escapeHTML(w)}</div>`).join('')}</div>` : ''}`;
}

/** 渲染编辑视图：只改展示元数据，不动列映射/生成逻辑（保 compare 基线） */
function editFormHTML(spec: TemplateSpec): string {
  const iconOpts = ICON_CHOICES.map(k =>
    `<option value="${escapeHTML(k)}" ${k === spec.icon ? 'selected' : ''}>${escapeHTML(k)}</option>`).join('');
  return `<div class="tm-guide tm-guide-draft">
      <div class="tm-guide-title">编辑展示信息</div>
      <div>名称和图标只影响卡片显示；导出文件名仍按模板原有命名规则生成。列映射与生成逻辑不可在此修改。</div>
    </div><div class="tm-fields">
      <label>显示名称 <input id="tm-name" class="tm-input" value="${escapeHTML(spec.name)}"></label>
      <label>卡片描述 <input id="tm-desc" class="tm-input" value="${escapeHTML(spec.desc)}"></label>
      <label>图标 <select id="tm-icon" class="tm-input">${iconOpts}</select></label>
    </div>`;
}

/** 上移/下移：交换相邻两项的 order，两份都作为本地覆盖写回 */
function moveSpec(key: string, delta: -1 | 1): void {
  const specs = allSpecs(loadUserSpecs());
  const idx = specs.findIndex(s => s.key === key);
  const other = specs[idx + delta];
  if (idx < 0 || !other) return;
  const currentOrder = specs[idx].order ?? idx;
  const otherOrder = other.order ?? idx + delta;
  saveUserSpec({ ...specs[idx], order: otherOrder });
  saveUserSpec({ ...other, order: currentOrder });
  render();
  onSaved?.();
}

/** 渲染列表视图（内置 + 用户，统一 allSpecs 合并：用户同 key 覆盖内置） */
function listHTML(): string {
  const user = loadUserSpecs();
  const specs = allSpecs(user);
  const rows = specs.map((spec, idx) => {
    const isUser = spec.origin === 'user';
    const isOverridden = !isUser && user.some(s => s.key === spec.key);
    return `<div class="tm-row">
      <div class="tm-row-main">
        <strong>${escapeHTML(spec.name)}</strong>
        <span class="tm-key">${escapeHTML(spec.key)}</span>
        <span class="tm-tag ${spec.enabled ? 'on' : 'off'}">${spec.enabled ? '启用' : '停用'}</span>
        <span class="tm-tag">${isUser ? '本地' : '内置'}</span>
      </div>
      <div class="tm-row-actions">
        <button class="btn btn-secondary btn-sm tm-icon-btn" title="上移" ${idx === 0 ? 'disabled' : ''} data-action="tmMoveUp" data-key="${escapeHTML(spec.key)}">↑</button>
        <button class="btn btn-secondary btn-sm tm-icon-btn" title="下移" ${idx === specs.length - 1 ? 'disabled' : ''} data-action="tmMoveDown" data-key="${escapeHTML(spec.key)}">↓</button>
        <button class="btn btn-secondary btn-sm" data-action="tmEdit" data-key="${escapeHTML(spec.key)}">编辑</button>
        <button class="btn btn-secondary btn-sm" data-action="tmToggle" data-key="${escapeHTML(spec.key)}">${spec.enabled ? '停用' : '启用'}</button>
        ${isOverridden ? `<button class="btn btn-secondary btn-sm" data-action="tmReset" data-key="${escapeHTML(spec.key)}">恢复默认</button>` : ''}
        ${isUser ? `<button class="btn btn-red btn-sm" data-action="tmDelete" data-key="${escapeHTML(spec.key)}">删除</button>` : ''}
      </div>
    </div>`;
  }).join('');
  return `<div class="tm-list">${rows || '<div class="tm-empty">暂无模板</div>'}</div>
    <div class="tm-tools">
      <button class="btn btn-secondary btn-sm" data-action="tmExport">${icon('download', 13)} 导出备份</button>
      <label class="btn btn-secondary btn-sm tm-import">${icon('upload', 13)} 导入备份
        <input type="file" accept=".json" data-action="tmImportFile" hidden></label>
    </div>`;
}

/** 管理器内容区渲染 */
function render(): void {
  const body = byId('tm-body');
  const foot = byId('tm-foot');
  if (!body || !foot) return;
  if (currentDraft) {
    body.innerHTML = `<div class="tm-guide tm-guide-draft">
        <div class="tm-guide-title">核对字段映射</div>
        <div>系统已预填映射，请逐列确认「对应字段」；标「待确认」的列识别把握较低。不需要导出的列选「— 不识别 —」。</div>
      </div><div class="tm-fields">
        <label>平台标识 <input id="tm-key" class="tm-input" placeholder="如 aosaix" value="${escapeHTML(currentDraft.key)}"></label>
        <label>显示名称 <input id="tm-name" class="tm-input" placeholder="如 奥塞斯" value="${escapeHTML(currentDraft.name)}"></label>
      </div>${draftFormHTML(currentDraft)}`;
    foot.innerHTML = `<button class="btn btn-primary" data-action="tmSave">${icon('check', 14)} 保存模板</button>
      <button class="btn btn-secondary" data-action="tmBack">返回列表</button>`;
  } else if (editingKey) {
    const spec = allSpecs(loadUserSpecs()).find(s => s.key === editingKey);
    if (spec) {
      body.innerHTML = editFormHTML(spec);
      foot.innerHTML = `<button class="btn btn-primary" data-action="tmSaveEdit">${icon('check', 14)} 保存修改</button>
        <button class="btn btn-secondary" data-action="tmCancelEdit">取消</button>`;
      return;
    }
    editingKey = null;
  }
  if (!currentDraft) {
    body.innerHTML = `<div class="tm-guide">
        <div class="tm-guide-title">接入新平台模板</div>
        <div>上传平台提供的空白模板，系统自动识别表头并预填字段映射，确认后保存即可使用。</div>
        <div class="tm-guide-sub">表头可在前 30 行任意位置，系统自动跳过合并说明区/标题行并原样保留；一列一个字段。支持 .xlsx（老式 .xls 请先另存为 .xlsx）。</div>
      </div><div class="tm-tools">
        <label class="btn btn-primary btn-sm tm-import">${icon('upload', 13)} 上传平台模板 Excel
          <input type="file" accept=".xlsx,.xls" data-action="tmUploadFile" hidden></label>
      </div>${listHTML()}`;
    foot.innerHTML = `<button class="btn btn-secondary" data-action="tmClose">关闭</button>`;
  }
}

function open(): void {
  currentDraft = null;
  editingKey = null;
  const overlay = byId('tm-overlay');
  if (overlay) overlay.classList.remove('hidden');
  render();
}

function close(): void {
  const overlay = byId('tm-overlay');
  if (overlay) overlay.classList.add('hidden');
  currentDraft = null;
  editingKey = null;
}

/** 从确认表读取用户对草稿的修改 */
function collectDraft(): void {
  if (!currentDraft) return;
  const keyInput = byId('tm-key') as HTMLInputElement | null;
  const nameInput = byId('tm-name') as HTMLInputElement | null;
  if (keyInput) currentDraft.key = keyInput.value.trim();
  if (nameInput) currentDraft.name = nameInput.value.trim();
  byId('tm-body')?.querySelectorAll<HTMLSelectElement>('select[data-role]').forEach(sel => {
    const idx = Number(sel.dataset.idx);
    const col = currentDraft!.columns[idx];
    if (!col) return;
    if (sel.dataset.role === 'source') col.source = sel.value;
    else col.fallback = sel.value || undefined;
  });
}

/** 初始化：注入 DOM + 绑定事件委托 */
export function initTemplateManager(onSavedCallback?: () => void): void {
  onSaved = onSavedCallback ?? null;
  if (byId('tm-overlay')) return; // 幂等
  const overlay = document.createElement('div');
  overlay.id = 'tm-overlay';
  overlay.className = 'modal-overlay hidden';
  overlay.innerHTML = `<div class="modal-box tm-modal">
    <div class="modal-head"><span class="modal-title">平台模板管理</span>
      <button class="btn btn-secondary btn-sm" data-action="tmClose">✕</button></div>
    <div class="modal-body" id="tm-body"></div>
    <div class="modal-foot" id="tm-foot"></div>
  </div>`;
  document.body.appendChild(overlay);

  delegateAction(overlay, 'click', {
    tmClose: close,
    tmBack: () => { currentDraft = null; editingKey = null; render(); },
    tmEdit: el => { editingKey = el.dataset.key || ''; render(); },
    tmCancelEdit: () => { editingKey = null; render(); },
    tmSaveEdit: () => {
      const key = editingKey;
      if (!key) return;
      const spec = allSpecs(loadUserSpecs()).find(s => s.key === key);
      if (!spec) return;
      const name = (byId('tm-name') as HTMLInputElement | null)?.value.trim() || '';
      const desc = (byId('tm-desc') as HTMLInputElement | null)?.value.trim() ?? spec.desc;
      const iconKey = (byId('tm-icon') as HTMLSelectElement | null)?.value || spec.icon;
      if (!name) { alert('显示名称不能为空'); return; }
      saveUserSpec({ ...spec, name, desc, icon: iconKey }); // origin 保持 builtin，仍是内置覆盖
      editingKey = null;
      render();
      onSaved?.();
    },
    tmMoveUp: el => moveSpec(el.dataset.key || '', -1),
    tmMoveDown: el => moveSpec(el.dataset.key || '', 1),
    tmReset: el => { deleteUserSpec(el.dataset.key || ''); render(); onSaved?.(); },
    tmSave: () => {
      collectDraft();
      if (!currentDraft) return;
      if (!currentDraft.key || !currentDraft.name) { alert('请填写平台标识和显示名称'); return; }
      if (!/^[a-z0-9_-]+$/.test(currentDraft.key)) { alert('平台标识只能用小写字母、数字、下划线或连字符（如 aosaix）'); return; }
      // 空字符串是合法的「不识别」，只有 undefined/null 才是未填
      if (currentDraft.columns.some(c => c.source == null)) { alert('请为所有列指定对应字段（不需要的列选「不识别」）'); return; }
      const { confidence: _c, warnings: _w, ...spec } = currentDraft;
      const nextOrder = Math.max(-1, ...allSpecs(loadUserSpecs()).map(s => s.order ?? 0)) + 1;
      const fullSpec = { ...spec, order: spec.order ?? nextOrder } as TemplateSpec;
      saveUserSpec(fullSpec);
      registerSpecTemplate(fullSpec);
      close();
      onSaved?.();
    },
    tmToggle: el => {
      const key = el.dataset.key || '';
      const spec = loadUserSpecs().find(s => s.key === key);
      if (spec) { saveUserSpec({ ...spec, enabled: !spec.enabled }); render(); onSaved?.(); return; }
      // 内置 spec 的停用状态记在本地覆盖里（origin 仍为 builtin，避免被当作用户模板导出）
      const builtin = BUILTIN_SPECS.find(s => s.key === key);
      if (builtin) { saveUserSpec({ ...builtin, enabled: !builtin.enabled }); render(); onSaved?.(); }
    },
    tmDelete: el => { deleteUserSpec(el.dataset.key || ''); render(); onSaved?.(); },
    tmExport: () => { void exportBackupBundle(); },
  });

  delegateAction(overlay, 'change', {
    tmUploadFile: async el => {
      const input = el as HTMLInputElement;
      const file = input.files?.[0];
      if (!file) return;
      try {
        currentDraft = await parseTemplateFile(await file.arrayBuffer());
        render();
      } catch (err) {
        alert(parseErrorText(err));
      } finally {
        input.value = '';
      }
    },
    tmImportFile: el => {
      const input = el as HTMLInputElement;
      const file = input.files?.[0];
      if (!file) return;
      file.text().then(json => {
        const n = importSpecs(json);
        if (n) { alert(`成功导入 ${n} 个模板配置`); render(); onSaved?.(); }
      }).catch(err => {
        alert(`导入备份失败：${err instanceof Error ? err.message : String(err)}`);
      }).finally(() => { input.value = ''; });
    },
  });

  // 打开入口：模板步骤里的「+ 添加平台模板」按钮
  document.addEventListener('click', e => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-action="openTemplateManager"]')) open();
  });
}
