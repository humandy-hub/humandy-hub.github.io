import { esc } from './util.js';

/*
 * 仪表板用的小图表。每一块都是连结，点下去看明细；滑过 / 键盘移到会显示数值。
 * 颜色只放在图形上，文字一律用一般文字颜色；每个颜色旁边都有文字和数字（不靠颜色分辨）。
 */

/** 圆环 + 图例。segs: [{ label, n, cls, href }] */
export function donut(segs, center, sub) {
  const total = segs.reduce((a, s) => a + s.n, 0);
  const R = 44;
  const C = 2 * Math.PI * R;
  const shown = segs.filter((s) => s.n);
  const gap = shown.length > 1 ? 2.5 : 0; // 每段之间留白
  let at = 0;
  const arcs = shown.map((s) => {
    const len = (s.n / total) * C;
    const out = `<a href="${s.href}" data-tip="${esc(s.label)}: ${s.n}" aria-label="${esc(s.label)}: ${s.n}"><circle class="arc ${s.cls}" cx="60" cy="60" r="${R}" stroke-dasharray="${Math.max(1, len - gap).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-at).toFixed(2)}" transform="rotate(-90 60 60)"/></a>`;
    at += len;
    return out;
  }).join('');
  return `
    <div class="donut">
      <svg viewBox="0 0 120 120" role="img" aria-label="${esc(sub)}">
        <circle class="arc-bg" cx="60" cy="60" r="${R}"/>${arcs}
        <text x="60" y="60" class="donut-n" text-anchor="middle">${esc(center)}</text>
        <text x="60" y="76" class="donut-s" text-anchor="middle">${esc(sub)}</text>
      </svg>
      <div class="donut-legend">${segs.map((s) => `<a href="${s.href}"><i class="${s.cls}"></i><span>${esc(s.label)}</span><b>${s.n}</b><small>${total ? Math.round((s.n / total) * 100) : 0}%</small></a>`).join('')}</div>
    </div>`;
}

/** 横条（每人一列，可以叠两段）。rows: [{ head(html), label, href, parts:[{ n, cls, label }] }] */
export function hbars(rows) {
  const max = Math.max(1, ...rows.map((r) => r.parts.reduce((a, p) => a + p.n, 0)));
  return `<div class="hbars">${rows.map((r) => {
    const sum = r.parts.reduce((a, p) => a + p.n, 0);
    const tip = `${r.label}: ${r.parts.filter((p) => p.n).map((p) => `${p.label} ${p.n}`).join(' · ') || 0}`;
    return `<a class="hbar" href="${r.href}" data-tip="${esc(tip)}"><span class="hbar-head">${r.head}</span>
      <span class="hbar-track"><span class="hbar-fill" style="width:${((sum / max) * 100).toFixed(1)}%">${r.parts.filter((p) => p.n).map((p) => `<i class="${p.cls}" style="flex:${p.n}"></i>`).join('')}</span></span><b>${sum}</b></a>`;
  }).join('')}</div>`;
}

/** 直条（单一颜色）。cols: [{ label, tip, n, href }] */
export function columns(cols) {
  const max = Math.max(1, ...cols.map((c) => c.n));
  return `<div class="vcols">${cols.map((c) => `
    <a class="vcol" href="${c.href}" data-tip="${esc(c.tip)}: ${c.n}" aria-label="${esc(c.tip)}: ${c.n}"><span class="vcol-n">${c.n || ''}</span><span class="vcol-track"><i style="height:${c.n ? Math.max(4, (c.n / max) * 100) : 0}%"></i></span><small>${esc(c.label)}</small></a>`).join('')}</div>`;
}

let tip = null;
const hide = () => { if (tip) tip.hidden = true; };
window.addEventListener('hashchange', hide);

/** root 里有 data-tip 的图形：滑过 / 键盘移到时显示数值 */
export function bindTips(root) {
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'tip tip-float';
    document.body.appendChild(tip);
  }
  hide();
  const put = (x, y) => {
    tip.hidden = false;
    tip.style.left = Math.max(8, Math.min(x + 12, innerWidth - tip.offsetWidth - 8)) + 'px';
    tip.style.top = Math.max(8, y - 34) + 'px';
  };
  root.querySelectorAll('[data-tip]').forEach((el) => {
    el.addEventListener('mousemove', (e) => { tip.textContent = el.dataset.tip; put(e.clientX, e.clientY); });
    el.addEventListener('mouseleave', hide);
    el.addEventListener('focus', () => { if (!el.matches(':focus-visible')) return; const b = el.getBoundingClientRect(); tip.textContent = el.dataset.tip; put(b.left + b.width / 2, b.top); });
    el.addEventListener('blur', hide);
  });
}
