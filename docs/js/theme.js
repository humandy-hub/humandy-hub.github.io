/**
 * 外观：日间（day）/ 夜间（dark）。
 * 第一次打开跟随电脑的设定；按过切换钮之后就记住选择（存在浏览器）。
 * index.html 里有一小段程式在页面画出来之前就套用，避免闪一下白底。
 */
const KEY = 'hh_theme';

export function currentTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'dark' ? '#111113' : '#f6f5f1';
}

export function toggleTheme() {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(KEY, next); } catch { /* 忽略 */ }
  applyTheme(next);
  window.dispatchEvent(new CustomEvent('theme:change', { detail: next }));
  return next;
}

// 没有手动选过的话，电脑切换深浅色时跟着变
try {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch { /* 忽略 */ }
    if (!saved) applyTheme(e.matches ? 'dark' : 'light');
  });
} catch { /* 旧浏览器 */ }
