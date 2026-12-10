import { call } from './api.js';
import { state } from './store.js';
import { toast } from './util.js';
import { icon } from './icons.js';
import { t } from './i18n.js';

const isSaved = (kind, id) => state.bookmarks.has(kind + ':' + id);

const inner = (saved, label) => icon('bookmark', 15, saved ? 'ic-solid' : '') + (label ? ` <span>${saved ? t('已收藏') : t('收藏')}</span>` : '');

/** 收藏按钮。kind：post / project / item。label=false 时只显示图示 */
export function saveBtn(kind, id, label = true) {
  const saved = isSaved(kind, id);
  return `<button type="button" class="${label ? 'btn btn-ghost btn-sm' : 'icon-btn small'} save-btn ${saved ? 'saved' : ''}" data-save="${kind}:${id}" data-label="${label ? 1 : ''}" aria-pressed="${saved}" title="${saved ? t('取消收藏') : t('收藏')}">${inner(saved, label)}</button>`;
}

/** 让 root 里的收藏按钮可以按。onChange(saved, key) 可选 */
export function bindSaveBtns(root, onChange) {
  root.querySelectorAll('[data-save]').forEach((b) => b.addEventListener('click', async () => {
    const key = b.dataset.save;
    const [kind, refId] = key.split(':');
    b.disabled = true;
    try {
      const { saved } = await call('bookmarks.toggle', { kind, refId });
      state.bookmarks[saved ? 'add' : 'delete'](key);
      b.classList.toggle('saved', saved);
      b.setAttribute('aria-pressed', saved);
      b.title = saved ? t('取消收藏') : t('收藏');
      b.innerHTML = inner(saved, b.dataset.label);
      toast(saved ? t('已收藏，在「收件匣」可以找到') : t('已取消收藏'));
      onChange?.(saved, key);
    } catch (e) { toast(e.message, 'error'); }
    b.disabled = false;
  }));
}
