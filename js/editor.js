// 설문 만들기, 고치기 화면. 고치는 문항만 펼치고, 넓은 화면에서는 오른쪽에 직원이 볼 화면을 같이 보여 준다.
import { h, clear, fill, toLocalInput, fromLocalInput, toast, confirmBox } from './util.js';
import { TYPES, isChoice, newQuestion, cleanQuestion, parseTargets } from './model.js';
import { busy, button, guard } from './ui.js';
import { previewView } from './preview.js';

const GAP = 8; // 문항 사이 간격(css 의 .q-list 와 같은 값)

function labeled(label, control, help) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, help ? h('span', { class: 'field-help' }, help) : null);
}

function checkDraft(draft) {
  const problems = [];
  if (!draft.title.trim()) problems.push(['basic', '설문 제목을 적어 주세요.']);
  if (!draft.questions.length) problems.push(['basic', '문항을 하나 이상 넣어 주세요.']);
  for (const q of draft.questions) {
    const clean = cleanQuestion(q);
    if (!clean.title) problems.push([q.id, '질문을 적어 주세요.']);
    else if (isChoice(clean) && clean.options.length + (clean.other ? 1 : 0) < 2) problems.push([q.id, '선택지를 두 개 이상 적어 주세요.']);
  }
  return problems;
}

// ctx: { root, api, demoBanner, setDirty, isDirty }
export function renderEditor(draft, ctx) {
  ctx.setDirty(false);
  const errors = new Map(); // 문항 id → 고칠 점
  let openId = draft.id ? null : draft.questions[0]?.id || null;

  /* ---------- 미리보기 ---------- */
  const screen = h('div', { class: 'preview-screen' });
  let drawing = 0;
  function draw() {
    cancelAnimationFrame(drawing);
    drawing = requestAnimationFrame(() => {
      const top = screen.scrollTop;
      fill(screen, previewView(draft));
      screen.scrollTop = top;
    });
  }
  // 펼친 문항이 미리보기에서도 보이게 한다.
  function follow(id) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const card = [...screen.querySelectorAll('[data-q]')].find((el) => el.dataset.q === id);
      if (card) screen.scrollTo({ top: card.offsetTop - 12, behavior: 'smooth' });
    }));
  }
  const changed = () => {
    ctx.setDirty(true);
    draw();
  };
  function bind(el, onInput) {
    el.addEventListener('input', () => {
      onInput(el.type === 'checkbox' ? el.checked : el.value);
      changed();
    });
    return el;
  }

  /* ---------- 문항 ---------- */
  const list = h('ol', { class: 'q-list' });

  function settings(q, index) {
    const typeSelect = h('select', null, Object.entries(TYPES).map(([value, label]) => h('option', { value, selected: q.type === value }, label)));
    typeSelect.addEventListener('change', () => {
      q.type = typeSelect.value;
      changed();
      rerender();
    });
    let detail = null;
    if (isChoice(q)) {
      detail = h('div', { class: 'q-detail' },
        labeled('선택지', bind(h('textarea', { rows: Math.max(3, q.options.length + 1), value: q.options.join('\n'), placeholder: '찬성\n반대' }), (v) => { q.options = v.split(/\r?\n/); }), '한 줄에 하나씩 적습니다.'),
        h('label', { class: 'check' }, bind(h('input', { type: 'checkbox', checked: q.other }), (v) => { q.other = v; }), '"기타(직접 적기)" 넣기'));
    } else if (q.type === 'scale') {
      const maxSelect = h('select', null, [5, 7, 10].map((n) => h('option', { value: String(n), selected: q.max === n }, `1점부터 ${n}점`)));
      maxSelect.addEventListener('change', () => {
        q.max = Number(maxSelect.value);
        changed();
      });
      detail = h('div', { class: 'q-detail three' },
        labeled('점수 범위', maxSelect),
        labeled('1점의 뜻', bind(h('input', { type: 'text', value: q.minLabel, maxLength: 30, placeholder: '예: 매우 불만족' }), (v) => { q.minLabel = v; })),
        labeled('가장 높은 점수의 뜻', bind(h('input', { type: 'text', value: q.maxLabel, maxLength: 30, placeholder: '예: 매우 만족' }), (v) => { q.maxLabel = v; })));
    } else if (q.type === 'address') {
      detail = h('p', { class: 'meta' }, '응답자가 우편번호를 검색해 넣고 상세주소를 따로 적습니다. 엑셀에서는 우편번호, 주소, 상세주소가 세 칸으로 나뉩니다.');
    }
    const title = bind(h('input', { type: 'text', class: 'q-title-input', value: q.title, maxLength: 300, placeholder: '예: 가장 듣고 싶은 교육 분야를 골라 주세요.' }), (v) => {
      q.title = v;
      const name = list.children[index]?.querySelector('.q-name');
      if (name) name.textContent = v.trim() || '질문 없음';
    });
    return h('div', { class: 'q-body', id: `b-${q.id}` },
      labeled('질문', title),
      h('div', { class: 'q-opts' }, labeled('답 받는 방식', typeSelect),
        h('label', { class: 'check' }, bind(h('input', { type: 'checkbox', checked: q.required }), (v) => {
          q.required = v;
          list.children[index]?.querySelector('.q-req')?.toggleAttribute('hidden', !v);
        }), '꼭 답해야 함')),
      detail,
      labeled('설명 (비워도 됨)', bind(h('input', { type: 'text', value: q.help, maxLength: 300 }), (v) => { q.help = v; })),
      h('div', { class: 'q-tools' },
        button('복제', () => {
          const twin = { ...cleanQuestion(q), id: newQuestion().id };
          draft.questions.splice(index + 1, 0, twin);
          openId = twin.id;
          changed();
          rerender();
        }, 'small'),
        button('삭제', () => {
          draft.questions.splice(index, 1);
          errors.delete(q.id);
          openId = null;
          changed();
          rerender();
        }, 'small danger-text')));
  }

  function questionRow(q, index) {
    const open = openId === q.id;
    const move = (step) => {
      const to = index + step;
      draft.questions.splice(to, 0, draft.questions.splice(index, 1)[0]);
      changed();
      rerender();
      const buttons = list.children[to].querySelectorAll('.q-move');
      const next = buttons[step < 0 ? 0 : 1];
      (next.disabled ? buttons[step < 0 ? 1 : 0] : next).focus();
    };
    const arrow = (step, label, text) => h('button', { type: 'button', class: 'q-move', disabled: index + step < 0 || index + step >= draft.questions.length, 'aria-label': `${index + 1}번 문항 ${label}`, onclick: () => move(step) }, text);
    const error = errors.get(q.id);
    return h('li', { class: `q-item${open ? ' open' : ''}${error ? ' has-error' : ''}`, id: `e-${q.id}` },
      h('div', { class: 'q-line' },
        h('span', { class: 'q-grip', 'aria-hidden': 'true', title: '끌어서 순서 바꾸기' }, '⠿'),
        h('span', { class: 'q-no' }, String(index + 1)),
        h('button', {
          type: 'button', class: 'q-toggle', 'aria-expanded': String(open), onclick: () => {
            openId = open ? null : q.id;
            rerender();
            if (!open) follow(q.id);
          },
        }, h('span', { class: 'q-name' }, q.title.trim() || '질문 없음'), h('span', { class: 'req q-req', hidden: !q.required }, '*')),
        h('span', { class: 'badge' }, TYPES[q.type]),
        arrow(-1, '위로', '↑'), arrow(1, '아래로', '↓')),
      error ? h('p', { class: 'q-error', role: 'alert' }, error) : null,
      open ? settings(q, index) : null);
  }

  function rerender() {
    clear(list).append(...draft.questions.map(questionRow));
  }

  // 고치기 시작하면 그 문항의 빨간 안내를 바로 지운다.
  list.addEventListener('input', (event) => {
    const item = event.target.closest('.q-item.has-error');
    if (!item) return;
    errors.delete(item.id.slice(2));
    item.classList.remove('has-error');
    item.querySelector(':scope > .q-error').remove();
  });

  // 점 무늬를 잡고 끌어 순서를 바꾼다. 화면 위아래 끝에 닿으면 화면도 같이 움직인다.
  list.addEventListener('pointerdown', (event) => {
    const grip = event.target.closest('.q-grip');
    if (!grip || event.button) return;
    event.preventDefault();
    const item = grip.closest('.q-item');
    const id = item.id;
    let from = event.clientY;
    item.classList.add('dragging');
    const onMove = (e) => {
      const push = e.clientY < 70 ? -14 : e.clientY > window.innerHeight - 110 ? 14 : 0;
      if (push) {
        const before = window.scrollY;
        window.scrollBy(0, push);
        from -= window.scrollY - before;
      }
      let d = e.clientY - from;
      const next = item.nextElementSibling;
      const prev = item.previousElementSibling;
      if (next && d > (next.offsetHeight + GAP) / 2) {
        from += next.offsetHeight + GAP;
        d -= next.offsetHeight + GAP;
        next.after(item);
      } else if (prev && d < -(prev.offsetHeight + GAP) / 2) {
        from -= prev.offsetHeight + GAP;
        d += prev.offsetHeight + GAP;
        prev.before(item);
      }
      item.style.transform = `translateY(${d}px)`;
    };
    const onEnd = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      const order = [...list.children].map((el) => el.id);
      const was = draft.questions.map((q) => `e-${q.id}`);
      draft.questions.sort((a, b) => order.indexOf(`e-${a.id}`) - order.indexOf(`e-${b.id}`));
      if (order.join() !== was.join()) changed();
      rerender();
      const now = document.getElementById(id);
      if (now) now.classList.add('dropped');
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  });

  const addSelect = h('select', { 'aria-label': '더할 문항의 방식' }, Object.entries(TYPES).map(([value, label]) => h('option', { value }, label)));
  const add = button('문항 더하기', () => {
    const q = newQuestion(addSelect.value);
    draft.questions.push(q);
    openId = q.id;
    changed();
    rerender();
    const card = document.getElementById(`e-${q.id}`);
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.querySelector('.q-title-input').focus({ preventScroll: true });
    follow(q.id);
  });

  /* ---------- 기본 정보, 대상자 ---------- */
  const targetCard = h('section', { class: 'card', hidden: draft.identity === 'anonymous' },
    h('h2', null, '대상자 명단 (비워도 됨)'),
    h('p', { class: 'meta' }, '명단을 넣어 두면 응답률과 아직 내지 않은 사람을 바로 볼 수 있습니다. 한 줄에 한 명씩 "이름" 또는 "이름, 소속"으로 적습니다. 엑셀에서 이름과 소속 두 칸을 복사해 붙여도 됩니다.'),
    bind(h('textarea', { rows: 6, value: draft.targetsText, placeholder: '김하늘, 경영지원팀\n이도윤, 경영지원팀', 'aria-label': '대상자 명단' }), (v) => { draft.targetsText = v; }));

  const identity = (value, label) => {
    const input = h('input', { type: 'radio', name: 'identity', checked: draft.identity === value });
    input.addEventListener('change', () => {
      draft.identity = value;
      targetCard.hidden = value === 'anonymous';
      changed();
    });
    return h('label', { class: 'check' }, input, label);
  };
  const basicError = h('p', { class: 'q-error', role: 'alert', hidden: true });
  const basicCard = h('section', { class: 'card', id: 'e-basic' },
    h('h2', null, '기본 정보'),
    labeled('설문 제목', bind(h('input', { type: 'text', value: draft.title, maxLength: 200, placeholder: '예: 2027년 상반기 사내 교육 수요 조사' }), (v) => { draft.title = v; })),
    labeled('안내 글 (비워도 됨)', bind(h('textarea', { rows: 3, value: draft.intro, maxLength: 5000, placeholder: '설문 목적, 걸리는 시간, 문의처를 적습니다.' }), (v) => { draft.intro = v; })),
    labeled('마감 일시 (비워도 됨)', bind(h('input', { type: 'datetime-local', value: toLocalInput(draft.deadline) }), (v) => { draft.deadline = fromLocalInput(v); }), '이 시각이 지나면 답을 받지 않습니다. 비워 두면 직접 마감할 때까지 받습니다.'),
    h('div', { class: 'field' },
      h('span', { class: 'field-label' }, '응답자 확인'),
      h('div', { class: 'check-row' }, identity('named', '이름을 받음'), identity('anonymous', '이름을 받지 않음(익명)')),
      h('label', { class: 'check' }, bind(h('input', { type: 'checkbox', checked: draft.ask_dept }), (v) => { draft.ask_dept = v; }), '소속(팀 이름)도 받음')),
    basicError);

  /* ---------- 저장 ---------- */
  const status = h('p', { class: 'form-status', role: 'alert', hidden: true });
  const saveButton = h('button', { type: 'button', class: 'btn primary big' }, draft.id ? '고친 내용 저장' : '설문 만들기');
  saveButton.addEventListener('click', guard(async () => {
    errors.clear();
    status.hidden = true;
    const problems = checkDraft(draft);
    for (const [id, message] of problems) if (id !== 'basic') errors.set(id, message);
    const basic = problems.filter(([id]) => id === 'basic').map(([, message]) => message);
    basicCard.classList.toggle('has-error', basic.length > 0);
    basicError.textContent = basic.join(' ');
    basicError.hidden = !basic.length;
    if (errors.size) openId = errors.keys().next().value;
    rerender();
    if (problems.length) {
      status.textContent = `고칠 곳이 ${problems.length}군데 있습니다.`;
      status.hidden = false;
      document.getElementById(basic.length ? 'e-basic' : `e-${openId}`).scrollIntoView({ behavior: 'smooth', block: basic.length ? 'start' : 'center' });
      return;
    }
    const release = busy(saveButton, '저장하는 중');
    let result;
    try {
      result = await ctx.api('admin_save', {
        p_survey: {
          id: draft.id,
          title: draft.title.trim(),
          intro: draft.intro.trim(),
          deadline: draft.deadline || '',
          identity: draft.identity,
          ask_dept: draft.ask_dept,
          status: draft.status,
          questions: draft.questions.map(cleanQuestion),
          targets: draft.identity === 'anonymous' ? [] : parseTargets(draft.targetsText),
        },
      });
    } finally {
      release();
    }
    if (!result.ok) {
      status.textContent = '저장하지 못했습니다. 잠시 뒤 다시 눌러 주세요.';
      status.hidden = false;
      return;
    }
    ctx.setDirty(false);
    toast(draft.id ? '저장했습니다.' : '설문을 만들었습니다. 응답 링크를 복사해 보내세요.');
    location.hash = `#result-${result.id}`;
  }));

  const cancel = button('취소', async () => {
    if (ctx.isDirty() && !(await confirmBox({ title: '저장하지 않고 나갈까요?', body: '고친 내용이 사라집니다.', okText: '나가기', danger: true }))) return;
    ctx.setDirty(false);
    location.hash = draft.id ? `#result-${draft.id}` : '#list';
  });

  // 좁은 화면에서는 미리보기를 창으로 연다.
  const peek = button('미리보기', () => {
    const close = h('button', { type: 'button', class: 'btn small' }, '닫기');
    const inner = h('div', { class: 'preview-screen' }, previewView(draft));
    const dialog = h('dialog', { class: 'dialog preview-dialog', 'aria-label': '직원이 보는 화면' }, h('div', { class: 'card-head' }, h('h2', null, '직원이 보는 화면'), close), inner);
    const done = () => {
      dialog.close();
      dialog.remove();
    };
    close.addEventListener('click', done);
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      done();
    });
    document.body.append(dialog);
    dialog.showModal();
  }, 'peek');

  rerender();
  fill(ctx.root,
    ctx.demoBanner(),
    h('div', { class: 'page-head' }, h('h1', null, draft.id ? '설문 고치기' : '새 설문 만들기')),
    draft.responseCount ? h('p', { class: 'banner warn' }, `이미 응답 ${draft.responseCount}건이 들어와 있습니다. 문항을 지우면 그 문항의 답이 결과에서 빠지고, 선택지 글자를 바꾸면 먼저 낸 답은 "기타"로 모입니다.`) : null,
    h('div', { class: 'editor' },
      h('div', { class: 'editor-form' },
        basicCard,
        h('h2', { class: 'section-title' }, '문항'),
        list,
        h('div', { class: 'add-bar' }, addSelect, add),
        targetCard),
      h('aside', { class: 'preview', 'aria-label': '직원이 보는 화면 미리보기' }, h('p', { class: 'meta' }, '직원이 보는 화면'), screen)),
    h('div', { class: 'save-bar' }, status, peek, cancel, saveButton));
  draw();
  window.scrollTo(0, 0);
}
