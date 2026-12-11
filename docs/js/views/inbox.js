import { call } from '../api.js';
import { state, userName, TAGS } from '../store.js';
import { $, esc, ago } from '../util.js';
import { icon } from '../icons.js';
import { bindSaveBtns, saveBtn } from '../bookmarks.js';
import { tSys, t, builtIn } from '../i18n.js';

const KIND_ICON = { post: 'chat', project: 'check', item: 'folder' };

export async function view(query) {
  const root = $('#view');
  const d = await call('inbox.data');
  const tab = ['mentions', 'saved', 'confirm'].includes(query.get('tab')) ? query.get('tab') : 'mentions';
  const unread = d.mentions.filter((m) => !m.read).length;
  const tabs = [['mentions', t('提到我的'), unread], ['saved', t('我的收藏'), 0], ['confirm', t('待确认公告'), d.confirm.length]];
  root.innerHTML = `
    <div class="narrow">
      <div class="page-head"><div><h1>${t('收件匣')}</h1><p class="muted">${t('谁找过我、我收藏了什么、哪些公告还没确认。')}</p></div></div>
      <div class="chips">${tabs.map(([k, l, n]) => `<a class="chip ${k === tab ? 'active' : ''}" href="#/inbox?tab=${k}">${l}${n ? ` <b class="chip-n">${n}</b>` : ''}</a>`).join('')}</div>
      <div class="card rows">${{ mentions, saved, confirm }[tab](d)}</div>
    </div>`;

  root.querySelectorAll('[data-notif].unread').forEach((a) => a.addEventListener('click', () => {
    call('notifications.read', { ids: [a.dataset.notif] }).catch(() => {});
  }));
  bindSaveBtns(root, () => view(query));
}

const row = (href, ic, title, sub, extra = '', cls = '', attrs = '') => `
  <div class="row-line ${cls}">
    <a class="row-main ${cls}" href="#${esc(href)}" ${attrs}><span class="row-ic">${icon(ic, 17)}</span><span class="grow"><b>${esc(title)}</b><small class="muted">${sub}</small></span></a>${extra}
  </div>`;

function mentions(d) {
  if (!d.mentions.length) return `<div class="empty">${t('还没有人提到你。同事在帖子、留言或项目里打 @你的名字，就会出现在这里。')}</div>`;
  return d.mentions.map((m) => row(m.link || '/discussion', 'user', m.text, ago(m.createdAt), '', m.read ? '' : 'unread', `data-notif="${esc(m.id)}"`)).join('');
}

function saved(d) {
  if (!d.bookmarks.length) return `<div class="empty">${t('还没有收藏。在帖子、项目或资料旁边按「收藏」，就会留在这里，只有你自己看得到。')}</div>`;
  return d.bookmarks.map((b) => row(b.link, KIND_ICON[b.kind], builtIn(b).title,
    `${esc(b.kind === 'post' ? TAGS[b.sub]?.label || t('讨论区') : tSys(b.sub))} · ${esc(userName(b.authorId))} · ${ago(b.at)}`, saveBtn(b.kind, b.refId, false))).join('');
}

function confirm(d) {
  if (!d.confirm.length) return `<div class="empty">${t('没有需要确认的公告。')}</div>`;
  return d.confirm.map((p) => row('/post/' + p.id, 'bell', p.title, `${esc(userName(p.authorId))} · ${ago(p.createdAt)}`)).join('');
}
