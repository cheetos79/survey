// 결과 화면: 문항별 집계, 소속별 비교, 응답 목록, 미응답자, AI 보고서.
import { h, clear, fill, fmtDateTime, toast, confirmBox, copyText, downloadBytes } from './util.js';
import { TYPES, answerText, matchTargets, duplicateIds, summarize, percent } from './model.js';
import { buildWorkbook, fileName } from './export.js';
import { reportTab } from './report-view.js';
import { badge, button, deadlineBadge, moreMenu } from './ui.js';
import { FEW, comparable, crosstab, deptGroups } from './depts.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// 새로 고쳐도 보던 탭과 고른 소속이 남게 한다.
const view = { survey: null, tab: 'summary', dept: null };

const empty = (title, ...body) => h('section', { class: 'card notice' }, h('h2', null, title), body);

function who(item, named) {
  const parts = [named ? item.name : '', item.dept].filter(Boolean);
  return parts.length ? h('span', { class: 'who' }, parts.join(' · ')) : null;
}

/* ---------- 문항별 집계 ---------- */
// base: 소속을 골랐을 때 견줄 전체 비율. 막대 위에 세로줄로 표시한다.
function barRows(rows, total, base) {
  return h('div', { class: 'bars' }, rows.map((row) => {
    const p = percent(row.count, total);
    const all = base ? base.get(row.label) || 0 : null;
    return h('div', { class: 'bar-row' },
      h('span', { class: 'bar-label' }, row.label),
      h('div', { class: 'bar-track' },
        h('div', { class: 'bar-fill', style: `width:${p}%` }),
        all == null ? null : h('i', { class: 'bar-mark', style: `left:${all}%`, title: `전체 ${all}%` })),
      h('span', { class: 'bar-num' }, `${row.count}명 (${p}%)`));
  }));
}

function textList(items, named) {
  if (!items.length) return h('p', { class: 'meta' }, '아직 적은 사람이 없습니다.');
  const LIMIT = 5;
  const line = (item) => h('li', null, who(item, named), h('span', null, item.text));
  const list = h('ul', { class: 'answers' }, items.slice(0, LIMIT).map(line));
  if (items.length <= LIMIT) return list;
  const more = h('button', { type: 'button', class: 'btn small' }, `모두 보기 (${items.length}건)`);
  more.addEventListener('click', () => {
    list.append(...items.slice(LIMIT).map(line));
    more.remove();
  });
  return h('div', null, list, more);
}

function questionCards(survey, responses, all) {
  const named = survey.identity !== 'anonymous';
  const filtered = responses !== all;
  return survey.questions.map((q, i) => {
    const s = summarize(q, responses);
    const whole = filtered && comparable(q) ? summarize(q, all) : null;
    const base = whole ? new Map(whole.rows.map((row) => [row.label, percent(row.count, whole.answered)])) : null;
    let body;
    if (s.kind === 'choice') {
      body = [barRows(s.rows, s.answered, base), s.others.length ? h('div', { class: 'others' }, h('p', { class: 'meta' }, '기타로 적은 내용'), textList(s.others, named)) : null];
    } else if (s.kind === 'scale') {
      const scaleBase = base && new Map([...base].map(([label, p]) => [`${label}점`, p]));
      body = [
        h('p', { class: 'average' }, '평균 ', h('strong', null, s.average == null ? '-' : s.average.toFixed(2)), ` / ${q.max || 5}점`,
          whole && whole.average != null ? h('span', { class: 'meta' }, ` 전체는 ${whole.average.toFixed(2)}점`) : null),
        barRows(s.rows.map((row) => ({ ...row, label: `${row.label}점` })), s.answered, scaleBase),
      ];
    } else body = [textList(s.items, named)];
    return h('section', { class: 'card' },
      h('h2', { class: 'q-title' }, h('span', { class: 'q-no' }, String(i + 1)), h('span', null, q.title)),
      h('p', { class: 'meta' }, `${TYPES[q.type] || ''} · 답한 사람 ${s.answered}명${q.type === 'multi' ? ' · 여러 개를 고를 수 있어 비율 합이 100%를 넘을 수 있습니다' : ''}`),
      body);
  });
}

function deptPanel(groups, total, pick) {
  const max = groups[0].responses.length;
  const row = (key, label, count) => {
    const on = view.dept === key;
    return h('button', {
      type: 'button', class: `dept${view.dept && !on ? ' off' : ''}`, 'aria-pressed': String(on), onclick: () => pick(on ? null : key),
    }, h('span', { class: 'dept-name' }, label), h('i', { style: `width:${percent(count, max)}%` }), h('em', null, String(count)));
  };
  return h('aside', { class: 'card depts' },
    h('h2', null, '소속'),
    h('p', { class: 'meta' }, '누르면 그 소속만 봅니다'),
    h('div', { class: 'dept-list' }, groups.map((g) => row(g.key, g.label, g.responses.length))),
    view.dept ? h('button', { type: 'button', class: 'btn small', onclick: () => pick(null) }, `전체 ${total}명 보기`) : null);
}

/* ---------- 소속별 비교 ---------- */
function compareTab(survey, responses, groups, open) {
  const list = survey.questions.map((q, i) => ({ q, no: i + 1 })).filter(({ q }) => comparable(q));
  if (!list.length) return empty('견줄 문항이 없습니다', h('p', null, '선택 문항이나 점수 문항이 있으면 소속별로 견줄 수 있습니다.'));
  const shade = (p) => `background:color-mix(in srgb, var(--brand) ${Math.round(p * 0.46)}%, #fff)`;
  return h('div', null,
    h('p', { class: 'meta compare-help' }, `칸의 숫자는 그 소속에서 고른 사람의 비율이고, 많을수록 진합니다. 소속 이름을 누르면 그 소속만 자세히 봅니다. ${FEW}명이 안 되는 소속은 한 사람의 답에 크게 흔들려 흐리게 보입니다.`),
    list.map(({ q, no }) => {
      const t = crosstab(q, groups, responses);
      const scale = q.type === 'scale';
      const cells = (row) => [
        h('td', null, `${row.n}명`),
        scale ? h('td', { class: row.key && row.key === t.lowest ? 'lowest' : '' }, h('strong', null, row.average == null ? '-' : row.average.toFixed(2)), row.key && row.key === t.lowest ? h('small', null, '가장 낮음') : null) : null,
        row.cells.map((p) => h('td', { style: shade(p) }, `${p}%`)),
      ];
      return h('section', { class: 'card' },
        h('h2', { class: 'q-title' }, h('span', { class: 'q-no' }, String(no)), h('span', null, q.title)),
        h('div', { class: 'cross-wrap' }, h('table', { class: 'cross' },
          h('thead', null, h('tr', null, h('th', null, '소속'), h('th', null, '답한 사람'), scale ? h('th', null, '평균') : null, t.columns.map((name) => h('th', null, scale ? `${name}점` : name)))),
          h('tbody', null,
            h('tr', { class: 'whole' }, h('th', { scope: 'row' }, '전체'), cells(t.total)),
            t.rows.map((row) => h('tr', { class: row.n < FEW ? 'few' : '' },
              h('th', { scope: 'row' }, h('button', { type: 'button', class: 'cross-dept', onclick: () => open(row.key) }, row.label)), cells(row)))))));
    }));
}

/* ---------- 응답 목록 ---------- */
function responsesTab(survey, responses, all, ctx, reload) {
  const named = survey.identity !== 'anonymous';
  const twice = named ? duplicateIds(all) : new Set();
  const cut = (text, n) => (text.length > n ? `${text.slice(0, n)}…` : text);
  const head = h('tr', null,
    h('th', null, '번호'), h('th', null, '제출 시각'),
    named ? h('th', null, '이름') : null,
    survey.ask_dept ? h('th', null, '소속') : null,
    survey.questions.map((q, i) => h('th', { title: q.title }, `${i + 1}. ${cut(q.title, 16)}`)));
  const width = 2 + (named ? 1 : 0) + (survey.ask_dept ? 1 : 0) + survey.questions.length;

  const detail = (r, no) => h('tr', { class: 'detail' }, h('td', { colSpan: width }, h('div', { class: 'detail-in' },
    h('dl', null, survey.questions.map((q, i) => [
      h('dt', null, `${i + 1}. ${q.title}`),
      h('dd', null, answerText(q, r.answers ? r.answers[q.id] : null) || h('span', { class: 'meta' }, '답하지 않음')),
    ])),
    button('이 응답 지우기', async () => {
      const yes = await confirmBox({ title: '이 응답을 지울까요?', body: `${named ? r.name : `${no}번`} 응답이 지워지고 되돌릴 수 없습니다.`, okText: '지우기', danger: true });
      if (!yes) return;
      const result = await ctx.api('admin_delete_response', { p_response_id: r.id });
      toast(result.ok ? '지웠습니다.' : '지우지 못했습니다.');
      await reload();
    }, 'small danger-text'))));

  const rows = responses.map((r) => {
    const no = all.indexOf(r) + 1;
    const toggle = h('button', { type: 'button', class: 'unfold', 'aria-expanded': 'false', 'aria-label': `${no}번 응답 전체 보기` }, String(no));
    const row = h('tr', { class: 'line' },
      h('td', { class: 'num' }, toggle),
      h('td', { class: 'nowrap' }, fmtDateTime(r.updated_at || r.submitted_at)),
      named ? h('td', { class: 'nowrap' }, r.name, twice.has(r.id) ? badge('같은 이름', 'warn') : null) : null,
      survey.ask_dept ? h('td', { class: 'nowrap' }, r.dept) : null,
      survey.questions.map((q) => h('td', null, cut(answerText(q, r.answers ? r.answers[q.id] : null), 40))));
    let panel = null;
    row.addEventListener('click', () => {
      if (String(window.getSelection())) return; // 글자를 끌어 고르는 중이면 펼치지 않는다
      if (panel) {
        panel.remove();
        panel = null;
      } else {
        panel = detail(r, no);
        row.after(panel);
      }
      row.classList.toggle('open', Boolean(panel));
      toggle.setAttribute('aria-expanded', String(Boolean(panel)));
    });
    return row;
  });
  return h('div', null,
    twice.size ? h('p', { class: 'banner warn' }, '같은 이름으로 두 번 이상 낸 응답이 있습니다. 다른 기기에서 다시 냈거나 이름이 같은 사람일 수 있으니 확인한 뒤 필요 없는 쪽을 지우세요.') : null,
    h('p', { class: 'meta compare-help' }, '줄을 누르면 답 전체를 볼 수 있습니다.'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table' }, h('thead', null, head), h('tbody', null, rows))));
}

/* ---------- 미응답자 ---------- */
function missingTab(survey, responses) {
  const targets = survey.targets || [];
  if (survey.identity === 'anonymous') return empty('익명 설문은 미응답자를 알 수 없습니다', h('p', null, '이름을 받지 않아 누가 냈는지 확인할 수 없습니다.'));
  if (!targets.length) {
    return empty('대상자 명단이 없습니다',
      h('p', null, '설문 고치기에서 대상자 명단을 넣으면 아직 내지 않은 사람이 여기에 나옵니다.'),
      h('a', { class: 'btn', href: `#edit-${survey.id}` }, '명단 넣으러 가기'));
  }
  const { missing, extra } = matchTargets(targets, responses);
  const names = (list) => h('ul', { class: 'people' }, list.map((p) => h('li', null, h('strong', null, p.name), p.dept ? h('span', { class: 'who' }, p.dept) : null)));
  return h('div', null,
    h('section', { class: 'card' },
      h('div', { class: 'card-head' },
        h('h2', null, `아직 내지 않은 사람 ${missing.length}명`),
        missing.length ? button('이름 복사', async () => toast((await copyText(missing.map((p) => p.name).join(', '))) ? '미응답자 이름을 복사했습니다.' : '복사하지 못했습니다.'), 'small') : null),
      missing.length ? names(missing) : h('p', { class: 'meta' }, '명단의 모든 사람이 냈습니다.')),
    extra.length ? h('section', { class: 'card' },
      h('h2', null, `명단과 맞지 않는 응답 ${extra.length}건`),
      h('p', { class: 'meta' }, '명단에 없는 이름이거나, 이름을 다르게 적었거나, 같은 사람이 두 번 낸 경우입니다.'),
      names(extra)) : null);
}

/* ---------- 화면 전체 ---------- */
// ctx: { root, api, getPw, demoBanner, surveyLink, copyLink, setStatus }
export function renderResult(survey, responses, reload, ctx) {
  const named = survey.identity !== 'anonymous';
  const targets = survey.targets || [];
  const match = named && targets.length ? matchTargets(targets, responses) : null;
  const last = responses.reduce((max, r) => (max > (r.updated_at || '') ? max : r.updated_at || ''), '');
  const link = ctx.surveyLink(survey.id);
  const groups = survey.ask_dept ? deptGroups(responses) : [];
  const split = groups.length > 1;

  if (view.survey !== survey.id) Object.assign(view, { survey: survey.id, tab: 'summary', dept: null });
  if (!split || !groups.some((g) => g.key === view.dept)) view.dept = null;

  const tabs = [
    ['summary', '문항별 집계'],
    split ? ['compare', '소속별 비교'] : null,
    ['responses', `응답 목록 ${responses.length}`],
    ['missing', match ? `미응답자 ${match.missing.length}` : '미응답자'],
    ['ai', 'AI 보고서'],
  ].filter(Boolean);
  if (!tabs.some(([name]) => name === view.tab)) view.tab = 'summary';

  const body = h('div', { class: 'tab-body' });
  const tabBar = h('div', { class: 'tabs', role: 'tablist' });

  const linkBox = () => {
    const input = h('input', { type: 'text', readOnly: true, value: link, 'aria-label': '응답 링크' });
    input.addEventListener('focus', () => input.select());
    return h('div', { class: 'link-row' }, input, button('링크 복사', () => ctx.copyLink(survey.id), 'primary'));
  };
  const noAnswers = () => h('section', { class: 'card first-link' },
    h('h2', null, '아직 응답이 없습니다'),
    h('p', { class: 'meta' }, survey.open ? '아래 링크를 메일이나 메신저로 보내세요. 로그인 없이 바로 답할 수 있습니다.' : '지금은 답을 받지 않는 상태입니다. 링크를 열면 마감 안내가 나옵니다.'),
    linkBox());

  // 다시 그린 뒤에도 누르던 소속에 초점이 남게 한다.
  const pick = (key) => {
    const before = view.dept;
    view.dept = key;
    show(view.tab);
    const at = groups.findIndex((g) => g.key === (key ?? before));
    const el = body.querySelectorAll('.dept')[at];
    if (!el) return;
    el.focus({ preventScroll: true });
    const strip = el.parentElement;
    strip.scrollLeft = el.offsetLeft - strip.offsetLeft - 40;
  };

  function content(name) {
    if (name === 'missing') return missingTab(survey, responses);
    if (name === 'ai') return reportTab(survey, responses, { api: ctx.api, getPw: ctx.getPw });
    if (!responses.length) return noAnswers();
    if (name === 'compare') {
      return compareTab(survey, responses, groups, (key) => {
        view.dept = key;
        show('summary');
        tabBar.scrollIntoView({ block: 'nearest' });
      });
    }
    const group = groups.find((g) => g.key === view.dept);
    const shown = group ? group.responses : responses;
    const notice = group ? h('p', { class: 'banner filter' }, h('span', null, h('strong', null, group.label), ` ${shown.length}명만 보는 중입니다.${name === 'summary' ? ' 막대 위 세로줄은 전체 비율입니다.' : ''}`),
      h('button', { type: 'button', class: 'btn small', onclick: () => pick(null) }, '전체 보기')) : null;
    const main = name === 'responses' ? responsesTab(survey, shown, responses, ctx, reload) : h('div', { class: 'summary' }, questionCards(survey, shown, responses));
    if (!split || name === 'responses') return h('div', null, notice, main);
    return h('div', { class: 'with-depts' }, deptPanel(groups, responses.length, pick), h('div', null, notice, main));
  }

  function show(name) {
    view.tab = name;
    for (const el of tabBar.children) {
      const on = el.dataset.tab === name;
      el.setAttribute('aria-selected', String(on));
      el.tabIndex = on ? 0 : -1;
    }
    clear(body).append(content(name));
  }

  for (const [name, label] of tabs) {
    const tab = h('button', { type: 'button', class: 'tab', role: 'tab' }, label);
    tab.dataset.tab = name;
    tab.addEventListener('click', () => show(name));
    tabBar.append(tab);
  }
  tabBar.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const at = tabs.findIndex(([name]) => name === view.tab);
    const next = (at + step + tabs.length) % tabs.length;
    show(tabs[next][0]);
    tabBar.children[next].focus();
  });

  const tile = (label, value, sub) => h('div', { class: 'tile' }, h('span', { class: 'tile-label' }, label), h('strong', null, value), sub ? h('span', { class: 'tile-sub' }, sub) : null);
  const lastText = fmtDateTime(last);

  fill(ctx.root,
    ctx.demoBanner(),
    h('div', { class: 'page-head' },
      h('div', { class: 'page-title' }, h('h1', null, survey.title),
        h('p', { class: 'badges' }, deadlineBadge(survey), badge(named ? '실명' : '익명'), survey.deadline ? h('span', { class: 'meta' }, `마감 ${fmtDateTime(survey.deadline)}`) : null)),
      h('div', { class: 'head-actions' },
        button('링크 복사', () => ctx.copyLink(survey.id), responses.length ? 'primary' : ''),
        button('엑셀 내려받기', () => {
          if (!responses.length) {
            toast('아직 응답이 없어 내보낼 내용이 없습니다.');
            return;
          }
          downloadBytes(fileName(survey), buildWorkbook(survey, responses), XLSX);
          toast('엑셀 파일을 만들었습니다.');
        }),
        moreMenu([
          { label: '새로 고침', onClick: reload },
          { label: '응답 화면 열어 보기', href: link, newTab: true },
          { label: '고치기', href: `#edit-${survey.id}` },
          survey.status === 'open' && !survey.open ? null : { label: survey.status === 'open' ? '마감하기' : '다시 열기', onClick: () => ctx.setStatus(survey.id, survey.status === 'open' ? 'closed' : 'open') },
        ], '이 설문의 다른 작업'))),
    responses.length ? h('div', { class: 'tiles' },
      tile('응답', `${responses.length}명`, match ? `대상 ${targets.length}명 중 ${percent(match.matched, targets.length)}%` : null),
      match ? tile('미응답', `${match.missing.length}명`) : null,
      tile('마지막 응답', lastText.slice(11), lastText.slice(0, 10))) : null,
    tabBar,
    body);
  show(view.tab);
}
