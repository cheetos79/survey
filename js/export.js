// 결과를 엑셀 파일로 묶는다. 시트는 응답, 집계, (명단이 있으면) 미응답자.
import { makeXlsx } from './xlsx.js';
import { answerText, isChoice, matchTargets, summarize } from './model.js';
import { fmtDateTime } from './util.js';
import { splitAddress } from './address.js';

const HEAD = { bold: true, fill: '1F3A5F', color: 'FFFFFF', align: 'center', border: 'thin', wrap: true };
const CELL = { border: 'thin', wrap: true };
const MID = { border: 'thin', align: 'center' };
const TITLE = { bold: true };
const RATIO = { border: 'thin', fmt: '0.0%' };

export function buildSheets(survey, responses) {
  const named = survey.identity !== 'anonymous';
  const questions = survey.questions || [];
  const sheets = [];

  const head = ['번호', '제출 시각'];
  const widths = [6, 17];
  if (named) { head.push('이름'); widths.push(11); }
  if (survey.ask_dept) { head.push('소속'); widths.push(15); }
  questions.forEach((q, i) => {
    if (q.type === 'address') {
      for (const part of ['우편번호', '주소', '상세주소']) head.push(`${i + 1}. ${q.title} (${part})`);
      widths.push(10, 44, 24);
      return;
    }
    head.push(`${i + 1}. ${q.title}`);
    widths.push(q.type === 'long' ? 40 : q.type === 'scale' || q.type === 'date' ? 12 : 24);
  });
  const rows = [head.map((v) => ({ v, s: HEAD }))];
  responses.forEach((r, i) => {
    const row = [{ v: i + 1, s: MID }, { v: fmtDateTime(r.updated_at || r.submitted_at), s: MID }];
    if (named) row.push({ v: r.name, s: CELL });
    if (survey.ask_dept) row.push({ v: r.dept, s: CELL });
    for (const q of questions) {
      const value = r.answers ? r.answers[q.id] : null;
      if (q.type === 'address') {
        const { zip, base, detail } = splitAddress(value);
        row.push({ v: zip, s: MID }, { v: base, s: CELL }, { v: detail, s: CELL });
        continue;
      }
      row.push(q.type === 'scale' && typeof value === 'number' ? { v: value, s: MID } : { v: answerText(q, value), s: CELL });
    }
    rows.push(row);
  });
  sheets.push({ name: '응답', cols: widths, rows, freeze: { rows: 1, cols: 2 + (named ? 1 : 0) }, filter: true, titles: true });

  const sum = [[{ v: survey.title, s: TITLE }], [`응답 ${responses.length}명`], []];
  questions.forEach((q, i) => {
    const s = summarize(q, responses);
    sum.push([{ v: `${i + 1}. ${q.title}`, s: TITLE }]);
    if (s.kind === 'text') {
      sum.push([`적은 사람 ${s.answered}명 (내용은 응답 시트에 있음)`]);
    } else {
      sum.push([{ v: '항목', s: HEAD }, { v: '응답 수', s: HEAD }, { v: '비율', s: HEAD }]);
      for (const row of s.rows) {
        sum.push([{ v: row.label, s: CELL }, { v: row.count, s: MID }, { v: s.answered ? row.count / s.answered : 0, s: RATIO }]);
      }
      if (s.kind === 'scale') sum.push([{ v: '평균', s: CELL }, { v: s.average == null ? '' : Math.round(s.average * 100) / 100, s: MID }, { v: '', s: CELL }]);
      sum.push([`답한 사람 ${s.answered}명${q.type === 'multi' ? ' (여러 개를 고를 수 있어 비율 합이 100%를 넘을 수 있음)' : ''}`]);
    }
    sum.push([]);
  });
  sheets.push({ name: '집계', cols: [44, 10, 10], rows: sum, portrait: true });

  const targets = survey.targets || [];
  if (named && targets.length) {
    const { missing, extra } = matchTargets(targets, responses);
    const list = [[{ v: '이름', s: HEAD }, { v: '소속', s: HEAD }, { v: '구분', s: HEAD }]];
    for (const t of missing) list.push([{ v: t.name, s: CELL }, { v: t.dept, s: CELL }, { v: '미응답', s: MID }]);
    for (const r of extra) list.push([{ v: r.name, s: CELL }, { v: r.dept, s: CELL }, { v: '명단과 맞지 않는 응답', s: MID }]);
    sheets.push({ name: '미응답자', cols: [12, 18, 22], rows: list, freeze: { rows: 1 }, portrait: true });
  }
  return sheets;
}

export function buildWorkbook(survey, responses) {
  return makeXlsx(buildSheets(survey, responses));
}

export function fileName(survey, now = new Date()) {
  const title = String(survey.title || '설문').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
  const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  return `설문결과_${title}_${day}.xlsx`;
}

export { isChoice };
