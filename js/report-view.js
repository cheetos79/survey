// 관리 화면의 "AI 보고서" 탭.
import { DEMO } from './api.js';
import { aiAnalyze, aiStatus } from './ai.js';
import { makeDocx } from './docx.js';
import { buildMaterial, reportBlocks, resolveReport } from './report.js';
import { h, fill, fmtDateTime, toast, confirmBox, downloadBytes } from './util.js';

const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const ERRORS = {
  no_key: 'AI 열쇠가 아직 없습니다. 아래 순서대로 한 번만 넣어 주세요.',
  key_format: '넣어 둔 AI 열쇠의 모양이 맞지 않습니다. sk-ant- 로 시작하는 열쇠 전체를 다시 넣어 주세요.',
  ai_auth: 'AI 열쇠가 맞지 않거나 막혀 있습니다. 새 열쇠를 만들어 다시 넣어 주세요.',
  ai_credit: 'Claude Console 잔액이 부족합니다. 충전한 뒤 다시 해 주세요.',
  ai_busy: 'AI가 지금 붐빕니다. 1~2분 뒤에 다시 해 주세요.',
  ai_timeout: '시간 안에 끝나지 않았습니다. 다시 해 보고, 계속 그러면 "특히 보고 싶은 점"을 좁혀 주세요.',
  ai_refused: 'AI가 이 자료의 분석을 거절했습니다. 보내는 자료에 민감한 내용이 있는지 확인해 주세요.',
  ai_answer: 'AI 답이 중간에 잘렸습니다. 다시 해 주세요.',
  too_big: '글로 받은 답이 너무 많아 한 번에 보낼 수 없습니다.',
  report_limit: '하루 30번까지만 분석할 수 있습니다. 내일 다시 해 주세요.',
  network: '연결이 되지 않았습니다. 잠시 뒤 다시 해 주세요.',
};

let running = null; // { surveyId, started } 분석하는 동안만 있다
window.addEventListener('beforeunload', (event) => {
  if (running) event.preventDefault();
});

function docView(blocks) {
  const numbered = (b, cls) => h('p', { class: cls }, h('span', { class: 'r-no' }, b.no), h('span', null, b.text));
  return h('article', { class: 'card report' }, blocks.map((b) => {
    if (b.t === 'title') return h('h2', { class: 'r-title' }, b.text);
    if (b.t === 'h') return h('h3', null, h('span', { class: 'r-no' }, b.no), b.text);
    if (b.t === 'lead') return h('p', { class: 'r-lead' }, b.text);
    if (b.t === 'p') return numbered(b, `r-p l${b.level}${b.bold ? ' bold' : ''}`);
    if (b.t === 'caption') return h('p', { class: 'r-caption' }, b.text);
    if (b.t === 'note') return h('p', { class: 'meta r-note' }, b.text);
    const total = b.widths.reduce((sum, w) => sum + w, 0);
    const mid = (c) => ((b.center || []).includes(c) ? 'mid' : null);
    return h('div', { class: 'r-table' }, h('table', null,
      h('colgroup', null, b.widths.map((w) => h('col', { style: `width:${(w / total) * 100}%` }))),
      h('thead', null, h('tr', null, b.head.map((text) => h('th', null, text)))),
      h('tbody', null, b.rows.map((row) => h('tr', null, row.map((text, c) => h('td', { class: mid(c) }, text)))))));
  }));
}

function keyGuide() {
  const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
  return h('ol', { class: 'steps' },
    h('li', null, link('https://platform.claude.com/settings/keys', 'Claude Console'), '에서 열쇠(API key)를 새로 만들어 복사합니다.'),
    h('li', null, link('https://supabase.com/dashboard/project/lbwbjetnjcaiwkcfzjjo/functions/secrets', 'Supabase 비밀 값 화면'), '을 엽니다.'),
    h('li', null, 'Name 칸에 ', h('code', null, 'ANTHROPIC_API_KEY'), ', Value 칸에 복사한 열쇠를 넣고 저장합니다.'),
    h('li', null, '이 화면으로 돌아와 "다시 확인"을 누릅니다.'));
}

// api(fn, params): 비밀번호를 붙여 저장소 함수를 부른다.  getPw(): 지금 비밀번호
export function reportTab(survey, responses, { api, getPw }) {
  const box = h('div', { class: 'ai' }, h('p', { class: 'loading' }, '불러오는 중입니다.'));
  const material = buildMaterial(survey, responses);
  let reports = [];
  let status = { ready: false, error: null };
  let shown = 0;
  let message = '';
  let focus = '';

  async function load() {
    const [list, state] = await Promise.all([api('admin_reports', { p_id: survey.id }), aiStatus()]);
    reports = list.ok ? list.reports : [];
    status = state.ok ? state : { ready: false, error: state.error };
    if (!list.ok) message = '지난 보고서를 불러오지 못했습니다. 새로 고침을 눌러 주세요.';
    render();
  }

  async function start() {
    running = { surveyId: survey.id, started: Date.now() };
    message = '';
    render();
    try {
      const answer = await aiAnalyze({ pw: getPw(), surveyId: survey.id, material: material.text, focus });
      if (!answer.ok) {
        message = ERRORS[answer.error] || '분석하지 못했습니다. 잠시 뒤 다시 해 주세요.';
        if (['no_key', 'key_format'].includes(answer.error)) status = { ready: false, error: answer.error };
        return;
      }
      const content = resolveReport(answer.report, survey, material, focus);
      const saved = await api('admin_report_save', { p_id: survey.id, p_model: answer.model, p_content: content });
      if (!saved.ok) message = '보고서를 저장하지 못했습니다. 지금 화면에서 워드로 내려받아 두세요.';
      reports.unshift({ id: saved.ok ? saved.id : null, model: answer.model, content, created_at: saved.ok ? saved.created_at : new Date().toISOString() });
      shown = 0;
      toast('AI 보고서를 만들었습니다.');
    } finally {
      running = null;
      render();
    }
  }

  function controls() {
    if (running && running.surveyId === survey.id) {
      const clock = h('strong', null, '0초');
      const started = running.started;
      const timer = setInterval(() => {
        if (!clock.isConnected || !running) clearInterval(timer);
        else clock.textContent = `${Math.round((Date.now() - started) / 1000)}초`;
      }, 1000);
      return h('section', { class: 'card notice' }, h('h2', null, 'AI가 분석하고 있습니다'), h('p', null, '보통 1분 안에 끝납니다. 끝날 때까지 이 창을 닫지 마세요. 지난 시간 ', clock));
    }
    if (!responses.length) return h('section', { class: 'card notice' }, h('h2', null, '아직 응답이 없습니다'), h('p', null, '응답이 들어오면 AI 보고서를 만들 수 있습니다.'));
    if (!material.usable) return h('section', { class: 'card notice' }, h('h2', null, 'AI로 분석할 내용이 없습니다'), h('p', null, '주소만 받는 설문은 개인정보라서 AI에게 보내지 않습니다. 결과는 엑셀로 내려받아 쓰세요.'));

    const input = h('textarea', { rows: 2, maxLength: 500, value: focus, placeholder: '예: 소속별로 만족도가 어떻게 다른지' });
    input.addEventListener('input', () => { focus = input.value; });
    const go = h('button', { type: 'button', class: 'btn primary' }, reports.length ? '다시 분석하기' : 'AI 분석 시작');
    go.disabled = !status.ready || Boolean(running);
    go.addEventListener('click', start);
    const recheck = h('button', { type: 'button', class: 'btn' }, '다시 확인');
    recheck.addEventListener('click', async () => {
      recheck.disabled = true;
      message = '';
      await load();
      toast(status.ready ? 'AI 열쇠가 준비됐습니다.' : '아직 열쇠를 찾지 못했습니다.');
    });
    return h('section', { class: 'card' },
      h('h2', null, 'AI로 결과 분석하기'),
      h('p', { class: 'meta' }, '집계 숫자와 글로 받은 답을 Claude(Anthropic)에 보내 보고서 초안을 받습니다. 이름 칸과 주소, 3명 미만 소속의 집계는 보내지 않습니다. 글 속의 연락처와 응답자 이름(세 글자 이상)은 가리지만 빠질 수 있으니, 보내기 전에 아래 자료를 확인해 주세요.'),
      DEMO ? h('p', { class: 'banner' }, '연습 화면에서는 AI를 부르지 않고, 미리 써 둔 견본을 보여 줍니다.') : null,
      status.ready
        ? h('label', { class: 'field' }, h('span', { class: 'field-label' }, '특히 보고 싶은 점 (비워도 됨)'), input)
        : h('div', { class: 'banner warn' }, h('p', null, ERRORS[status.error] || 'AI 서버 상태를 확인하지 못했습니다. 잠시 뒤 다시 확인해 주세요.'), ['no_key', 'key_format'].includes(status.error) ? keyGuide() : null),
      h('div', { class: 'head-actions' }, status.ready ? go : recheck),
      h('details', null, h('summary', null, 'AI에게 보내는 자료 보기'), h('pre', { class: 'material' }, material.text)));
  }

  function reportArea() {
    const report = reports[shown];
    if (!report) return null;
    const blocks = reportBlocks(report.content, fmtDateTime(report.created_at));
    const word = h('button', { type: 'button', class: 'btn primary' }, '워드로 내려받기');
    word.addEventListener('click', () => {
      const name = `AI보고서_${String(report.content.title).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40)}_${fmtDateTime(report.created_at).slice(0, 10).replace(/-/g, '')}.docx`;
      downloadBytes(name, makeDocx(blocks, blocks[0].text), WORD);
      toast('워드 파일을 만들었습니다.');
    });
    const remove = h('button', { type: 'button', class: 'btn danger-text' }, '지우기');
    remove.addEventListener('click', async () => {
      const yes = await confirmBox({ title: '이 보고서를 지울까요?', body: '지운 보고서는 되돌릴 수 없습니다. 응답은 그대로 남습니다.', okText: '지우기', danger: true });
      if (!yes) return;
      if (report.id != null) {
        const result = await api('admin_report_delete', { p_report_id: report.id });
        if (!result.ok) {
          toast('지우지 못했습니다.');
          return;
        }
      }
      reports.splice(shown, 1);
      shown = 0;
      toast('지웠습니다.');
      render();
    });
    const pick = h('select', { 'aria-label': '보고서 고르기' }, reports.map((r, i) => h('option', { value: String(i), selected: i === shown }, `${fmtDateTime(r.created_at)} (응답 ${r.content.responses}명)`)));
    pick.addEventListener('change', () => {
      shown = Number(pick.value);
      render();
    });
    const gap = responses.length - report.content.responses;
    return h('div', null,
      h('div', { class: 'report-bar' }, pick, h('span', { class: 'grow' }), word, remove),
      gap ? h('p', { class: 'banner warn' }, `이 보고서는 응답 ${report.content.responses}명일 때 만든 것입니다. 지금은 ${responses.length}명입니다.`) : null,
      docView(blocks));
  }

  function render() {
    fill(box, message ? h('p', { class: 'banner warn', role: 'alert' }, message) : null, controls(), reportArea());
  }

  load().catch((error) => {
    console.error(error);
    fill(box, h('p', { class: 'banner warn' }, '불러오지 못했습니다. 새로 고침을 눌러 주세요.'));
  });
  return box;
}
