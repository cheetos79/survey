// 카카오 우편번호 검색 창. "주소 찾기"를 누를 때만 불러온다.
import { h } from './util.js';

const SRC = 'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';
let loading = null;

function load() {
  if (window.kakao && window.kakao.Postcode) return Promise.resolve();
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = h('script', { src: SRC, async: true });
      const stop = () => {
        loading = null;
        script.remove();
        reject(new Error('postcode'));
      };
      const timer = setTimeout(stop, 10000);
      script.addEventListener('load', () => {
        clearTimeout(timer);
        if (window.kakao && window.kakao.Postcode) resolve();
        else stop();
      });
      script.addEventListener('error', () => {
        clearTimeout(timer);
        stop();
      });
      document.head.append(script);
    });
  }
  return loading;
}

// 고른 주소 자료를 돌려준다. 그냥 닫으면 null, 불러오지 못하면 예외.
export async function findAddress() {
  await load();
  return new Promise((resolve) => {
    const box = h('div', { class: 'postcode-box' });
    const close = h('button', { type: 'button', class: 'btn small' }, '닫기');
    const dialog = h('dialog', { class: 'dialog postcode', 'aria-label': '주소 찾기' },
      h('div', { class: 'card-head' }, h('h2', null, '주소 찾기'), close), box);
    const done = (data) => {
      dialog.close();
      dialog.remove();
      resolve(data);
    };
    close.addEventListener('click', () => done(null));
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      done(null);
    });
    document.body.append(dialog);
    dialog.showModal();
    new window.kakao.Postcode({ oncomplete: done, width: '100%', height: '100%' }).embed(box, { autoClose: false });
  });
}
