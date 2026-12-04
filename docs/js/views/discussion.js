import { call } from '../api.js';
import { state, user, userName, canManage, isAdmin, TAGS } from '../store.js';
import { $, esc, avatar, ago, fmt, renderBody, modal, confirmBox, toast, attachMentions } from '../util.js';
import { upNextCard, startCountdowns } from './calendar.js';

const FILTERS = [['all', '全部'], ['qa', 'Q&A'], ['sharing', 'Sharing'], ['announcement', 'Announcement']];

function tagChip(tag) {
  const t = TAGS[tag];
  return t ? `<span class="tag ${t.cls}">${t.label}</span>` : '';
}

export async function list(query) {
  const tag = query.get('tag') || 'all';
  const view = $('#view');
  const [posts, upcoming] = await Promise.all([call('posts.list', { tag }), call('events.upcoming', { limit: 3 })]);
  view.innerHTML = `
    <div class="layout-2">
      <section>
        <button class="composer" id="new-post">${avatar(state.me, 36)}<span>写点什么…（提问、分享、公告）</span></button>
        <div class="chips">
          ${FILTERS.map(([k, l]) => `<a class="chip ${k === tag ? 'active' : ''}" href="#/discussion${k === 'all' ? '' : '?tag=' + k}">${l}</a>`).join('')}
        </div>
        <div class="post-list">
          ${posts.length ? posts.map(postCard).join('') : '<div class="empty">这里还没有帖子，来发第一篇吧！</div>'}
        </div>
      </section>
      <aside class="side">
        ${upNextCard(upcoming)}
        <div class="card side-card">
          <h4>东西该放哪里？</h4>
          <ul class="rules">
            <li>💬 需要别人回复 → <b>讨论区</b></li>
            <li>📁 以后要找、要下载 → <b>资料库</b></li>
            <li>✅ 要负责人、阶段、结论 → <b>项目</b></li>
            <li>📅 有日期 → <b>日历</b></li>
          </ul>
        </div>
      </aside>
    </div>`;
  startCountdowns(view);
  $('#new-post').addEventListener('click', () => postForm());
}

function postCard(p) {
  const a = user(p.authorId);
  return `
    <a class="card post-card ${p.pinned ? 'pinned' : ''}" href="#/post/${p.id}">
      <div class="post-meta">${avatar(a, 34)}
        <div><b>${esc(userName(p.authorId))}</b> <span class="muted">· ${ago(p.createdAt)}</span> ${tagChip(p.tag)} ${p.pinned ? '<span class="pin">📌 置顶</span>' : ''}</div>
      </div>
      <h3>${esc(p.title)}</h3>
      <p class="excerpt">${esc(p.body)}</p>
      <div class="post-foot muted">💬 ${p.commentCount} 则留言 ${p.commentCount ? '· 最后活动 ' + ago(p.lastActivityAt) : ''}</div>
    </a>`;
}

export function postForm(post) {
  const editing = !!post;
  const tags = Object.entries(TAGS).filter(([k]) => k !== 'announcement' || canManage());
  modal({
    title: editing ? '编辑帖子' : '发帖',
    wide: true,
    submitText: editing ? '保存' : '发布',
    body: `
      <label>类型
        <select name="tag">${tags.map(([k, t]) => `<option value="${k}" ${(post?.tag || 'sharing') === k ? 'selected' : ''}>${t.label}</option>`).join('')}</select>
      </label>
      <p class="hint" id="tag-hint"></p>
      <label>标题<input name="title" maxlength="150" required value="${esc(post?.title || '')}"></label>
      <label>内容<textarea name="body" rows="8" placeholder="打 @ 可以提到同事">${esc(post?.body || '')}</textarea></label>`,
    onMount(form) {
      attachMentions(form.body, () => state.users);
      const hint = () => {
        const h = { qa: '提问：有人回答后可以继续追问。', sharing: '分享心得、文章、好用的工具。', announcement: '公告：会通知所有人，并寄 email。' };
        $('#tag-hint', form).textContent = h[form.tag.value] || '';
      };
      form.tag.addEventListener('change', hint);
      hint();
    },
    async onSubmit(form) {
      const data = { tag: form.tag.value, title: form.title.value, body: form.body.value };
      if (!data.title.trim()) throw new Error('请填写标题');
      if (editing) {
        await call('posts.update', { id: post.id, ...data });
        toast('已保存');
        detail(post.id);
      } else {
        const p = await call('posts.create', data);
        toast('已发布');
        location.hash = '/post/' + p.id;
      }
    },
  });
}

export async function detail(id) {
  const view = $('#view');
  const { post: p, comments } = await call('posts.get', { id });
  const mine = p.authorId === state.me.id;
  view.innerHTML = `
    <div class="narrow">
      <a href="#/discussion" class="back">← 讨论区</a>
      <article class="card post-full">
        <div class="post-meta">${avatar(user(p.authorId), 40)}
          <div><b>${esc(userName(p.authorId))}</b><br><span class="muted small">${fmt.full(p.createdAt)}${p.updatedAt !== p.createdAt ? ' · 已编辑' : ''}</span></div>
          <div class="post-tags">${tagChip(p.tag)} ${p.pinned ? '<span class="pin">📌 置顶</span>' : ''}</div>
        </div>
        <h1>${esc(p.title)}</h1>
        <div class="body">${renderBody(p.body, state.users)}</div>
        <div class="post-actions">
          ${canManage() ? `<button class="btn btn-ghost btn-sm" id="pin">${p.pinned ? '取消置顶' : '📌 置顶'}</button>` : ''}
          ${mine || isAdmin() ? '<button class="btn btn-ghost btn-sm" id="edit">编辑</button><button class="btn btn-ghost btn-sm danger-text" id="del">删除</button>' : ''}
        </div>
      </article>
      <h3 class="section-title">${comments.length} 则留言</h3>
      <div class="comments">
        ${comments.map((c) => `
          <div class="comment" id="c-${c.id}">
            ${avatar(user(c.authorId), 32)}
            <div class="comment-main">
              <div><b>${esc(userName(c.authorId))}</b> <span class="muted small">${ago(c.createdAt)}</span>
                ${c.authorId === state.me.id || isAdmin() ? `<button class="link-btn small danger-text" data-del="${c.id}">删除</button>` : ''}</div>
              <div class="body">${renderBody(c.body, state.users)}</div>
            </div>
          </div>`).join('')}
      </div>
      <form class="card comment-form" id="cform">
        ${avatar(state.me, 32)}
        <div class="grow">
          <textarea name="body" rows="3" placeholder="写留言…（打 @ 可以提到同事）"></textarea>
          <div class="right"><button class="btn btn-primary btn-sm" type="submit">留言</button></div>
        </div>
      </form>
    </div>`;

  const form = $('#cform');
  attachMentions(form.body, () => state.users);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = form.body.value.trim();
    if (!body) return;
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      await call('comments.create', { parentType: 'post', parentId: p.id, body });
      await detail(p.id);
      window.scrollTo(0, document.body.scrollHeight);
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });
  view.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox('确定删除这则留言？', '删除'))) return;
    await call('comments.delete', { id: b.dataset.del });
    detail(p.id);
  }));
  $('#pin')?.addEventListener('click', async () => {
    await call('posts.pin', { id: p.id, pinned: !p.pinned });
    detail(p.id);
  });
  $('#edit')?.addEventListener('click', () => postForm(p));
  $('#del')?.addEventListener('click', async () => {
    if (!(await confirmBox('确定删除这篇帖子？（管理员可以从资料表找回）', '删除'))) return;
    await call('posts.delete', { id: p.id });
    toast('已删除');
    location.hash = '/discussion';
  });
}
