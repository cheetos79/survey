// AI 보고서의 계산 부분. 화면이 없어도 돌아가므로 Node 에서 시험할 수 있다.
//   buildMaterial  설문과 응답 → AI 에게 보낼 글(이름, 주소, 연락처는 뺀다)
//   resolveReport  AI 가 준 답 → 건수와 인용을 실제 응답에서 다시 채운 보고서 내용
//   reportBlocks   보고서 내용 → 화면과 워드가 같이 쓰는 문서 조각
import { TYPES, summarize, percent, matchTargets } from './model.js';

const MIN_GROUP = 3; // 이보다 적은 소속은 누구의 답인지 짐작할 수 있어 소속별 집계에서 뺀다
const MAX_TEXTS = 400; // 문항 하나에서 AI 에게 보내는 글 답의 최대 건수

const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

// 글 답에 섞인 이름과 연락처를 가린다. 두 글자 이름은 보통 낱말과 겹칠 수 있어 가리지 않는다.
export function maskText(text, names = []) {
  let out = oneLine(text)
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[이메일]')
    .replace(/\d{6}\s*-\s*[1-8]\d{6}/g, '[주민번호]')
    .replace(/(?<!\d)0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/g, '[전화번호]')
    .replace(/(?<!\d)\d{2,6}(-\d{2,6}){2,}(?!\d)/g, (m) => (m.replace(/-/g, '').length >= 10 ? '[번호]' : m)); // 날짜는 그대로 둔다
  for (const name of names) out = out.split(name).join('[이름]');
  return out;
}

function knownNames(survey, responses) {
  const all = [...responses, ...(survey.targets || [])].map((p) => String(p.name || '').replace(/\s+/g, ''));
  return [...new Set(all)].filter((name) => name.length >= 3).sort((a, b) => b.length - a.length);
}

// 골고루 뽑아 줄인다(앞쪽 응답만 남지 않게).
function thin(list, max) {
  if (list.length <= max) return list;
  return Array.from({ length: max }, (_, i) => list[Math.floor((i * list.length) / max)]);
}

function groupsOf(survey, responses) {
  if (!survey.ask_dept) return [];
  const map = new Map();
  for (const r of responses) {
    const key = oneLine(r.dept);
    if (!key) continue;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(r);
  }
  return [...map].filter(([, list]) => list.length >= MIN_GROUP).sort((a, b) => b[1].length - a[1].length).slice(0, 40);
}

export function buildMaterial(survey, responses) {
  const named = survey.identity !== 'anonymous';
  const targets = named ? survey.targets || [] : [];
  const names = knownNames(survey, responses);
  const groups = groupsOf(survey, responses);
  const texts = new Map(); // 답 번호 → { q, text }
  const stats = [];
  const notes = [];
  const lines = [];
  let usable = false;

  const rate = targets.length ? percent(matchTargets(targets, responses).matched, targets.length) : null;
  lines.push(`설문 제목: ${oneLine(survey.title)}`);
  if (survey.intro) lines.push(`안내 글: ${oneLine(survey.intro)}`);
  lines.push(`응답: ${responses.length}명${targets.length ? ` (대상 ${targets.length}명, 응답률 ${rate}%)` : ''}`);
  lines.push(named ? '이름을 받은 설문' : '이름을 받지 않은 설문');
  if (survey.ask_dept && groups.length < 2) notes.push(`응답이 ${MIN_GROUP}명 이상인 소속이 둘이 안 되어 소속별 비교는 하지 않음.`);

  const addTexts = (no, list) => {
    const kept = thin(list, MAX_TEXTS);
    if (kept.length < list.length) {
      notes.push(`문항 ${no}의 글 답은 ${list.length}건 가운데 고르게 뽑은 ${kept.length}건만 분석함.`);
      lines.push(`글 답 ${list.length}건 가운데 ${kept.length}건만 실음`);
    }
    for (const raw of kept) {
      const text = maskText(raw, names);
      if (!text) continue;
      const id = texts.size + 1;
      texts.set(id, { q: no, text });
      lines.push(`[${id}] ${text}`);
    }
  };

  (survey.questions || []).forEach((q, i) => {
    const no = i + 1;
    const s = summarize(q, responses);
    const stat = { no, title: oneLine(q.title), type: q.type, label: TYPES[q.type] || '', answered: s.answered };
    lines.push('', `문항 ${no}. (${stat.label}) ${stat.title}`, `답한 사람 ${s.answered}명`);
    if (q.type === 'address') {
      lines.push('주소는 개인정보라 싣지 않음');
      notes.push(`문항 ${no}: 주소라서 분석에 쓰지 않음.`);
    } else if (s.kind === 'choice' || s.kind === 'scale') {
      if (s.answered) usable = true;
      const unit = s.kind === 'scale' ? '점' : '';
      stat.rows = s.rows.map((row) => ({ label: row.label + unit, count: row.count, percent: percent(row.count, s.answered) }));
      if (s.kind === 'scale') {
        stat.max = q.max || 5;
        stat.average = s.average == null ? null : Math.round(s.average * 100) / 100;
        lines.push(`평균 ${stat.average ?? '-'}점 (${stat.max}점 만점${q.minLabel ? `, 1점은 ${oneLine(q.minLabel)}` : ''}${q.maxLabel ? `, ${stat.max}점은 ${oneLine(q.maxLabel)}` : ''})`);
      }
      if (q.type === 'multi') lines.push('여러 개를 고를 수 있어 비율 합이 100%를 넘을 수 있음');
      for (const row of stat.rows) lines.push(`${row.label}: ${row.count}명 (${row.percent}%)`);
      if (s.kind === 'choice' && s.others.length) {
        lines.push('기타로 적은 답');
        addTexts(no, s.others.map((o) => o.text));
      }
      if (groups.length >= 2) {
        lines.push('소속별');
        for (const [dept, list] of groups) {
          const g = summarize(q, list);
          const detail = g.kind === 'scale'
            ? `평균 ${g.average == null ? '-' : Math.round(g.average * 100) / 100}점`
            : g.rows.filter((row) => row.count).map((row) => `${row.label} ${row.count}명 (${percent(row.count, g.answered)}%)`).join(', ');
          lines.push(`${dept} ${g.answered}명: ${detail}`);
        }
      }
    } else if (q.type === 'date') {
      if (s.answered) usable = true;
      const count = new Map();
      for (const item of s.items) count.set(item.text, (count.get(item.text) || 0) + 1);
      stat.rows = [...count].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([label, n]) => ({ label, count: n, percent: percent(n, s.answered) }));
      for (const row of stat.rows) lines.push(`${row.label}: ${row.count}명`);
    } else {
      if (s.answered) usable = true;
      addTexts(no, s.items.map((item) => item.text));
    }
    stats.push(stat);
  });

  return { text: lines.join('\n'), usable, texts, stats, notes, responses: responses.length, targets: targets.length, rate };
}

/* ---------- AI 답 다듬기 ---------- */
const str = (value, max = 600) => oneLine(value).slice(0, max);
const list = (value, max) => (Array.isArray(value) ? value : []).slice(0, max);

// 글 속의 "숫자+단위" 가운데 보낸 자료에 없는 것을 찾는다.
export function unknownNumbers(texts, material) {
  const known = new Set((material.replace(/^\[\d+\]/gm, '').match(/\d+(?:\.\d+)?/g) || []).map(Number));
  const out = new Set();
  for (const text of texts) {
    for (const m of String(text).matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(%|퍼센트|명|점|건)/g)) {
      if (!known.has(Number(m[1].replace(/,/g, '')))) out.add(m[1] + m[2]);
    }
  }
  return [...out];
}

export function resolveReport(raw, survey, material, focus = '') {
  const numbers = new Set(material.stats.map((s) => s.no));
  const strings = (value, max) => list(value, max).map((v) => str(v)).filter(Boolean);
  const content = {
    version: 1,
    title: oneLine(survey.title),
    named: survey.identity !== 'anonymous',
    responses: material.responses,
    targets: material.targets,
    rate: material.rate,
    stats: material.stats,
    focus: str(focus, 500),
    headline: str(raw?.headline),
    key_points: strings(raw?.key_points, 6),
    findings: list(raw?.findings, 8)
      .map((f) => ({ title: str(f?.title, 120), detail: str(f?.detail), questions: list(f?.question_numbers, 20).filter((n) => numbers.has(n)) }))
      .filter((f) => f.title || f.detail),
    themes: list(raw?.themes, 40).map((t) => {
      const ids = [...new Set(list(t?.answer_ids, 5000))].filter((id) => material.texts.get(id)?.q === t?.question_number);
      return {
        question: t?.question_number,
        title: str(t?.title, 120),
        summary: str(t?.summary),
        count: ids.length,
        quotes: [...new Set(ids.map((id) => str(material.texts.get(id).text, 160)))].slice(0, 2), // 같은 문장은 한 번만
      };
    }).filter((t) => t.count && t.title).sort((a, b) => a.question - b.question || b.count - a.count),
    group_notes: strings(raw?.group_notes, 6),
    actions: list(raw?.actions, 8)
      .map((a) => ({ title: str(a?.title, 200), reason: str(a?.reason), priority: ['높음', '보통', '낮음'].includes(a?.priority) ? a.priority : '보통' }))
      .filter((a) => a.title),
    limits: strings(raw?.limits, 6),
    notes: material.notes,
  };
  const prose = [content.headline, ...content.key_points, ...content.group_notes, ...content.limits,
    ...content.findings.flatMap((f) => [f.title, f.detail]), ...content.themes.flatMap((t) => [t.title, t.summary]),
    ...content.actions.flatMap((a) => [a.title, a.reason])];
  content.unknown = unknownNumbers(prose, material.text);
  return content;
}

/* ---------- 문서 조각 ---------- */
// { t: 'title' | 'h' | 'lead' | 'p' | 'caption' | 'table' | 'note' } 의 목록. p 의 level 은 1(가.) 또는 2(1)).
const LETTERS = '가나다라마바사아자차카타파하';

export function reportBlocks(content, madeAt) {
  const out = [{ t: 'title', text: `${content.title} 결과 보고` }];
  let section = 0;
  const heading = (text) => out.push({ t: 'h', no: `${(section += 1)}.`, text });
  const items = (texts) => texts.forEach((text, i) => out.push({ t: 'p', level: 1, no: `${LETTERS[i % LETTERS.length]}.`, text }));

  heading('조사 개요');
  items([
    `응답: ${content.responses}명${content.targets ? ` (대상 ${content.targets}명, 응답률 ${content.rate}%)` : ''}`,
    `방식: 온라인 설문, 문항 ${content.stats.length}개, ${content.named ? '이름을 받음' : '이름을 받지 않음'}`,
    `분석 기준 시각: ${madeAt}`,
  ]);

  heading('결론');
  if (content.headline) out.push({ t: 'lead', text: content.headline });
  items(content.key_points);

  if (content.findings.length) {
    heading('주요 결과');
    content.findings.forEach((f, i) => {
      out.push({ t: 'p', level: 1, no: `${LETTERS[i % LETTERS.length]}.`, text: f.title || f.detail, bold: Boolean(f.title) });
      if (f.title && f.detail) out.push({ t: 'p', level: 2, no: '1)', text: `${f.detail}${f.questions.length ? ` (문항 ${f.questions.join(', ')})` : ''}` });
    });
  }

  if (content.themes.length) {
    heading('글로 받은 의견');
    for (const no of [...new Set(content.themes.map((t) => t.question))]) {
      const stat = content.stats.find((s) => s.no === no);
      out.push({ t: 'caption', text: `문항 ${no}. ${stat ? stat.title : ''}` });
      out.push({
        t: 'table',
        head: ['주제', '건수', '내용', '실제 답변'],
        widths: [20, 8, 36, 36],
        center: [1],
        rows: content.themes.filter((t) => t.question === no).map((t) => [t.title, `${t.count}건`, t.summary, t.quotes.join(' / ')]),
      });
    }
  }

  if (content.group_notes.length) {
    heading('소속별 차이');
    items(content.group_notes);
  }

  if (content.actions.length) {
    heading('제안');
    out.push({ t: 'table', head: ['제안', '이유', '우선순위'], widths: [38, 48, 14], center: [2], rows: content.actions.map((a) => [a.title, a.reason, a.priority]) });
  }

  const cautions = [...content.limits, ...content.notes];
  if (content.unknown && content.unknown.length) cautions.push(`본문에 나온 숫자 ${content.unknown.join(', ')}: 집계 자료에서 찾지 못해 확인 필요.`);
  if (cautions.length) {
    heading('유의할 점');
    items(cautions);
  }

  out.push({ t: 'note', text: 'AI가 쓴 초안이므로 보고 전에 숫자와 표현 확인 필요. [추정]은 자료에서 짐작한 내용임.' });

  const counted = content.stats.filter((s) => s.rows && s.rows.length);
  if (counted.length) {
    out.push({ t: 'h', no: '붙임.', text: '문항별 집계', appendix: true });
    for (const s of counted) {
      out.push({ t: 'caption', text: `문항 ${s.no}. ${s.title} (답한 사람 ${s.answered}명${s.average != null ? `, 평균 ${s.average}점` : ''})` });
      out.push({ t: 'table', head: ['항목', '응답 수', '비율'], widths: [60, 20, 20], center: [1, 2], rows: s.rows.map((row) => [row.label, `${row.count}명`, `${row.percent}%`]) });
    }
  }
  return out;
}
