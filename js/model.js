// 문항과 응답을 다루는 계산. 화면이 없어도 돌아가므로 Node 에서 시험할 수 있다.

import { addressText } from './address.js';

export const TYPES = {
  single: '하나 고르기',
  multi: '여러 개 고르기',
  text: '짧은 글',
  long: '긴 글',
  scale: '점수',
  date: '날짜',
  address: '주소',
};

export const OTHER = '\u0000other'; // 화면 안에서만 쓰는 "기타" 표시
export const OTHER_PREFIX = '기타: ';

export const isChoice = (q) => q.type === 'single' || q.type === 'multi';

export function newId(prefix = 'q') {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return prefix + Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 8);
}

export function newQuestion(type = 'single') {
  return { id: newId('q'), type, title: '', help: '', required: true, options: [], other: false, max: 5, minLabel: '', maxLabel: '' };
}

// 저장된 문항을 빠진 칸 없이 맞춘다.
export function cleanQuestion(q) {
  const base = newQuestion(TYPES[q.type] ? q.type : 'text');
  const out = { ...base, ...q, type: base.type };
  out.title = String(out.title || '').trim();
  out.help = String(out.help || '').trim();
  out.required = Boolean(out.required);
  out.options = isChoice(out) ? uniqueLines(out.options || []) : [];
  out.other = isChoice(out) && Boolean(out.other);
  out.max = [5, 7, 10].includes(Number(out.max)) ? Number(out.max) : 5;
  out.minLabel = String(out.minLabel || '').trim();
  out.maxLabel = String(out.maxLabel || '').trim();
  return out;
}

export function uniqueLines(lines) {
  const seen = new Set();
  const out = [];
  for (const raw of lines) {
    const line = String(raw).trim();
    if (!line || seen.has(line)) continue;
    seen.add(line);
    out.push(line);
  }
  return out;
}

// 저장된 답이 "기타: ..." 인지. 선택지에 같은 글이 있으면 선택지로 본다.
export function splitOther(q, value) {
  if (typeof value !== 'string') return null;
  if ((q.options || []).includes(value)) return null;
  if (q.other && value.startsWith(OTHER_PREFIX)) return value.slice(OTHER_PREFIX.length);
  return null;
}

export function isEmptyAnswer(value) {
  if (value == null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

// 표나 엑셀 한 칸에 넣을 글
export function answerText(q, value) {
  if (isEmptyAnswer(value)) return '';
  if (Array.isArray(value)) return value.join(', ');
  if (q.type === 'address') return addressText(value);
  return String(value);
}

const norm = (text) => String(text || '').replace(/\s+/g, '').toLowerCase();

// 대상자 명단 글(한 줄에 "이름" 또는 "이름, 소속")을 목록으로
export function parseTargets(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(/[,\t]/).map((part) => part.trim());
    if (!parts[0]) continue;
    out.push({ name: parts[0].slice(0, 50), dept: (parts[1] || '').slice(0, 50) });
  }
  return out;
}

export function targetsToText(targets) {
  return (targets || []).map((t) => (t.dept ? `${t.name}, ${t.dept}` : t.name)).join('\n');
}

// 대상자 명단과 응답을 이름으로 맞춘다. 같은 이름이 여럿이면 소속이 같은 쪽을 먼저 맞춘다.
export function matchTargets(targets, responses) {
  const used = new Set();
  const missing = [];
  for (const target of targets || []) {
    const key = norm(target.name);
    const free = responses.filter((r) => !used.has(r.id) && norm(r.name) === key);
    const hit = free.find((r) => target.dept && norm(r.dept) === norm(target.dept)) || free[0];
    if (hit) used.add(hit.id);
    else missing.push(target);
  }
  const extra = responses.filter((r) => !used.has(r.id));
  return { missing, extra, matched: used.size };
}

// 같은 이름으로 두 번 이상 낸 응답의 id 모음
export function duplicateIds(responses) {
  const groups = new Map();
  for (const r of responses) {
    const key = norm(r.name);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r.id);
  }
  const out = new Set();
  for (const ids of groups.values()) if (ids.length > 1) ids.forEach((id) => out.add(id));
  return out;
}

// 문항 하나의 집계
export function summarize(q, responses) {
  const answered = responses.filter((r) => !isEmptyAnswer(r.answers && r.answers[q.id]));
  if (isChoice(q)) {
    const counts = new Map((q.options || []).map((option) => [option, 0]));
    const others = [];
    for (const r of answered) {
      const value = r.answers[q.id];
      for (const item of Array.isArray(value) ? value : [value]) {
        if (counts.has(item)) counts.set(item, counts.get(item) + 1);
        else others.push({ name: r.name, dept: r.dept, text: String(item).startsWith(OTHER_PREFIX) ? String(item).slice(OTHER_PREFIX.length) : String(item) });
      }
    }
    const rows = [...counts].map(([label, count]) => ({ label, count }));
    if (others.length || q.other) rows.push({ label: '기타', count: others.length });
    return { kind: 'choice', answered: answered.length, rows, others };
  }
  if (q.type === 'scale') {
    const max = q.max || 5;
    const rows = Array.from({ length: max }, (_, i) => ({ label: String(i + 1), count: 0 }));
    let sum = 0;
    let n = 0;
    for (const r of answered) {
      const value = Number(r.answers[q.id]);
      if (!Number.isFinite(value)) continue;
      sum += value;
      n += 1;
      if (rows[value - 1]) rows[value - 1].count += 1;
    }
    return { kind: 'scale', answered: n, rows, average: n ? sum / n : null };
  }
  return {
    kind: 'text',
    answered: answered.length,
    items: answered.map((r) => ({ name: r.name, dept: r.dept, text: answerText(q, r.answers[q.id]) })),
  };
}

export const percent = (count, total) => (total ? Math.round((count / total) * 1000) / 10 : 0);
