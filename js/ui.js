// 여러 화면이 같이 쓰는 조각: 버튼, 배지, 응답률 고리, 더보기 메뉴, 불러오는 모양, 비밀번호 칸.
import { h, toast } from './util.js';

export class AuthError extends Error {}

// 버튼 동작을 감싸 오류가 화면을 멈추지 않게 한다.
export const guard = (fn) => async (...args) => {
  try {
    await fn(...args);
  } catch (error) {
    if (error instanceof AuthError) return;
    console.error(error);
    toast('처리하지 못했습니다. 잠시 뒤 다시 해 주세요.');
  }
};

export const badge = (text, kind) => h('span', { class: `badge ${kind || ''}` }, text);
export const button = (text, onClick, kind) => h('button', { type: 'button', class: `btn ${kind || ''}`, onclick: guard(onClick) }, text);

// 글로 적은 그림을 요소로 바꾼다. 안에 사람이 적은 글을 넣지 않는다.
function svg(markup) {
  const box = document.createElement('template');
  box.innerHTML = markup;
  return box.content.firstElementChild;
}

export const successCheck = () => svg('<svg class="success" viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="32" pathLength="1"/><path d="M22 37l10 10 19-21" pathLength="1"/></svg>');

/* ---------- 상태 배지 ---------- */
const DAY = 86400e3;
const dayOf = (value) => {
  const d = new Date(value);
  return Math.round(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / DAY);
};

// 마감까지 남은 날. 3일 안이면 색을 바꾼다.
export function deadlineBadge({ open = true, deadline }, now = new Date()) {
  if (!open || (deadline && new Date(deadline) <= now)) return badge('마감', 'muted');
  if (!deadline) return badge('받는 중', 'ok');
  const left = dayOf(deadline) - dayOf(now);
  return badge(left <= 0 ? '오늘 마감' : `마감 ${left}일 전`, left <= 3 ? 'warn' : 'ok');
}

/* ---------- 응답률 고리 ---------- */
// 대상자 명단이 있으면 응답률, 없으면 응답한 사람 수만 보여 준다.
export function ring(matched, targets, count) {
  if (!targets) return h('div', { class: 'ring plain' }, h('span', null, `${count}명`));
  const p = Math.min(100, Math.round((matched / targets) * 100));
  return h('div', { class: 'ring', role: 'img', 'aria-label': `응답률 ${p}%` },
    svg(`<svg viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="24"/>${p ? `<circle class="v" cx="28" cy="28" r="24" pathLength="100" stroke-dasharray="${p} 100"/>` : ''}</svg>`),
    h('span', null, `${p}%`));
}

/* ---------- 더보기 메뉴 ---------- */
let openMenu = null;
function closeMenu(focus) {
  if (!openMenu) return;
  const { trigger, panel } = openMenu;
  openMenu = null;
  panel.hidden = true;
  trigger.setAttribute('aria-expanded', 'false');
  if (focus) trigger.focus();
}
if (typeof document !== 'undefined') {
  document.addEventListener('click', (event) => {
    if (openMenu && !openMenu.box.contains(event.target)) closeMenu(false);
  });
  window.addEventListener('hashchange', () => closeMenu(false));
}

// items: [{ label, href 또는 onClick, newTab, danger }]. 빈 값은 건너뛴다.
export function moreMenu(items, label = '더보기') {
  const entries = items.filter(Boolean).map((item) => {
    const look = { class: item.danger ? 'danger' : '', role: 'menuitem', tabIndex: -1 };
    return item.href
      ? h('a', { ...look, href: item.href, ...(item.newTab ? { target: '_blank', rel: 'noopener' } : {}) }, item.label)
      : h('button', { ...look, type: 'button', onclick: guard(item.onClick) }, item.label);
  });
  const panel = h('div', { class: 'menu', role: 'menu', hidden: true }, entries);
  const trigger = h('button', { type: 'button', class: 'btn icon', 'aria-label': label, 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, '⋯');
  const box = h('div', { class: 'more' }, trigger, panel);
  trigger.addEventListener('click', () => {
    const was = openMenu && openMenu.box === box;
    closeMenu(false);
    if (was) return;
    panel.hidden = false;
    panel.classList.remove('up');
    if (panel.getBoundingClientRect().bottom > window.innerHeight - 8) panel.classList.add('up');
    trigger.setAttribute('aria-expanded', 'true');
    openMenu = { box, trigger, panel };
    entries[0].focus({ preventScroll: true });
  });
  panel.addEventListener('click', () => closeMenu(false));
  box.addEventListener('keydown', (event) => {
    if (!openMenu || openMenu.box !== box) return;
    const at = entries.indexOf(document.activeElement);
    if (event.key === 'Escape') closeMenu(true);
    else if (event.key === 'ArrowDown') entries[(at + 1) % entries.length].focus();
    else if (event.key === 'ArrowUp') entries[(at - 1 + entries.length) % entries.length].focus();
    else if (event.key === 'Tab') {
      closeMenu(false);
      return;
    } else return;
    event.preventDefault();
  });
  return box;
}

/* ---------- 불러오는 동안, 누른 동안 ---------- */
export function skeleton(cards = 3) {
  const bar = (width) => h('div', { class: 'sk', style: `width:${width}%` });
  return h('div', { class: 'skeleton', 'aria-busy': 'true' }, h('span', { class: 'sr' }, '불러오는 중입니다.'),
    Array.from({ length: cards }, () => h('div', { class: 'card', 'aria-hidden': 'true' }, bar(46), bar(78), bar(30))));
}

// 버튼을 잠그고 진행을 보여 준다. 돌려준 함수를 부르면 원래대로 돌아온다.
export function busy(el, text) {
  const before = el.textContent;
  el.disabled = true;
  el.replaceChildren(h('span', { class: 'spinner', 'aria-hidden': 'true' }), text);
  return () => {
    el.disabled = false;
    el.textContent = before;
  };
}

/* ---------- 비밀번호 칸 ---------- */
let fieldNo = 0;
export function passwordInput(label, autocomplete) {
  const id = `pw-${(fieldNo += 1)}`;
  const input = h('input', { id, type: 'password', autocomplete, maxLength: 72, required: true });
  const toggle = h('button', { type: 'button', class: 'btn', 'aria-label': '비밀번호 보기' }, '보기');
  toggle.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggle.textContent = show ? '숨기기' : '보기';
    toggle.setAttribute('aria-label', show ? '비밀번호 숨기기' : '비밀번호 보기');
    input.focus();
  });
  return { input, el: h('div', { class: 'field' }, h('label', { class: 'field-label', for: id }, label), h('div', { class: 'pw' }, input, toggle)) };
}
