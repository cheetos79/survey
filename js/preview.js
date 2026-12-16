// 설문을 만드는 동안 직원이 볼 화면을 그려 보인다. 응답 화면과 같은 모양(css)을 쓰고, 눌리지는 않는다.
import { h } from './util.js';
import { cleanQuestion, isChoice } from './model.js';
import { deadlineBadge } from './ui.js';

const box = (placeholder) => h('input', { type: 'text', placeholder });

function answerArea(q) {
  if (isChoice(q)) {
    const items = [...q.options, ...(q.other ? ['기타'] : [])];
    if (!items.length) return h('p', { class: 'q-help' }, '선택지를 적으면 여기에 나옵니다.');
    return h('div', { class: 'choices' }, items.map((text, i) => h('div', { class: 'choice' },
      h('input', { type: q.type === 'multi' ? 'checkbox' : 'radio' }), h('span', { class: 'choice-text' }, text),
      q.other && i === items.length - 1 ? h('input', { type: 'text', class: 'other-input', placeholder: '직접 적기' }) : null)));
  }
  if (q.type === 'scale') {
    return h('div', { class: 'scale' },
      h('div', { class: `scale-items n${q.max}` }, Array.from({ length: q.max }, (_, i) => h('div', { class: 'scale-item' }, h('span', null, String(i + 1))))),
      q.minLabel || q.maxLabel ? h('div', { class: 'scale-ends' }, h('span', null, q.minLabel), h('span', null, q.maxLabel)) : null);
  }
  if (q.type === 'address') {
    return h('div', { class: 'address' }, h('div', { class: 'address-zip' }, box('우편번호'), h('span', { class: 'btn primary' }, '주소 찾기')), box('주소'), box('상세주소 (동, 호수까지)'));
  }
  if (q.type === 'long') return h('textarea', { rows: 3 });
  return h('input', { type: q.type === 'date' ? 'date' : 'text' });
}

// draft: 만들기 화면이 고치고 있는 설문
export function previewView(draft) {
  const named = draft.identity !== 'anonymous';
  const field = (label) => h('div', { class: 'field' }, h('span', { class: 'field-label' }, label, h('span', { class: 'req' }, ' *')), box(''));
  return h('div', { class: 'preview-in', inert: true },
    h('div', { class: 'card head' },
      h('h1', null, draft.title.trim() || '설문 제목'),
      draft.intro.trim() ? h('p', { class: 'intro' }, draft.intro.trim()) : null,
      draft.deadline ? h('p', { class: 'badges' }, deadlineBadge({ deadline: draft.deadline })) : null),
    named || draft.ask_dept ? h('div', { class: 'card q' }, h('div', { class: 'field-row' }, named ? field('이름') : null, draft.ask_dept ? field('소속') : null)) : null,
    draft.questions.map((raw, i) => {
      const q = cleanQuestion(raw);
      return h('div', { class: 'card q', 'data-q': raw.id },
        h('h2', { class: 'q-title' }, h('span', { class: 'q-no' }, String(i + 1)), h('span', null, q.title || '질문을 적어 주세요', q.required ? h('span', { class: 'req' }, ' *') : null)),
        q.help ? h('p', { class: 'q-help' }, q.help) : null,
        answerArea(q));
    }),
    h('div', { class: 'submit-bar' }, h('span', { class: 'btn primary big' }, '제출하기')));
}
