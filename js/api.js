// 저장소 함수 부르기. 주소에 ?demo 가 붙으면 이 브라우저 안의 연습 자료만 쓴다.
import { API_URL, API_KEY } from './config.js';
import { demoCall, demoReset } from './demo.js';

export const DEMO = typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo');

// 결과는 항상 { ok: true, ... } 또는 { ok: false, error: '이름' } 모양이다.
export async function call(fn, params = {}) {
  if (DEMO) return demoCall(fn, params);
  let res;
  try {
    res = await fetch(`${API_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: API_KEY },
      body: JSON.stringify(params),
    });
  } catch {
    return { ok: false, error: 'network' };
  }
  if (!res.ok) return { ok: false, error: 'server', status: res.status };
  try {
    const body = await res.json();
    return body && typeof body === 'object' ? body : { ok: false, error: 'server' };
  } catch {
    return { ok: false, error: 'server' };
  }
}

export function resetDemo() {
  demoReset();
}
