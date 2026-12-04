import { createLab } from './engine.js';
const lab = createLab();
self.addEventListener('message', (event) => {
  const { id, request } = event.data;
  try { self.postMessage({ id, response: lab.request(request) }); }
  catch { self.postMessage({ id, response: { status: 500, body: { error: '요청을 처리하지 못했습니다. 처음으로 되돌린 뒤 다시 시도하세요.' } } }); }
});
