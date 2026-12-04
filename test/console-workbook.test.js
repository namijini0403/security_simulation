import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { createStudents, SUBJECTS } from '../src/shared/data.js';
import { api, appCall, appLogin, rawRequest, startRig } from './console-helpers.js';
import { createWorkbook, WORKBOOK_KEY } from '../src/console/workbook.js';
import { WORKBOOK } from '../src/console/content.js';

const headers = { 'X-Workbook-Key': WORKBOOK_KEY };
const allGood = Object.fromEntries(SUBJECTS.map((subject) => [subject, '잘함']));

async function open(t) {
  const rig = await startRig(t);
  assert.equal((await rig.post('/api/reveal', {})).status, 200);
  return rig;
}

test('보충 표는 공개 후 열리고, 전체 초기화 후에는 다시 닫힌다', async (t) => {
  const rig = await startRig(t);
  for (const path of ['/api/workbook/meta', '/api/workbook/rows']) {
    const before = await rig.get(path, { headers });
    assert.equal(before.status, 409);
    assert.equal(before.json.students, undefined);
    assert.equal(before.json.text.back, WORKBOOK.back);
    assert.deepEqual(Object.keys(before.json.text).sort(), ['back', 'notice', 'title']);
  }
  assert.equal((await rig.state()).reveal.workbook, undefined);
  await rig.post('/api/reveal', {});
  assert.equal((await rig.get('/api/workbook/meta')).json.text.title, WORKBOOK.title);
  assert.equal((await rig.state()).reveal.workbook.href, 'workbook.html');
  await api(rig.base, 'PUT', '/api/workbook/rows/TEST-1001', { ratings: allGood }, { headers });
  await rig.post('/api/reset', {});
  assert.equal((await rig.get('/api/workbook/rows', { headers })).status, 409);
  await rig.post('/api/reveal', {});
  assert.deepEqual((await rig.get('/api/workbook/rows', { headers })).json.students, createStudents());
});

test('실제로 전달된 코드의 키로 쿠키 없이 전체 표 조회: 키 없음·다른 키는 거절', async (t) => {
  const rig = await open(t);
  const script = await rig.get('/workbook.js');
  assert.equal(script.status, 200);
  const key = /const SERVICE_KEY = '([^']+)'/.exec(script.text)[1];
  assert.equal(key, WORKBOOK_KEY);
  for (const keyValue of ['', 'DEMO_ONLY_OTHER_KEY']) {
    const reply = await rig.get('/api/workbook/rows', { headers: { 'X-Workbook-Key': keyValue } });
    assert.equal(reply.status, 401);
    assert.equal(reply.json.students, undefined);
  }
  const reply = await rig.get('/api/workbook/rows', { headers: { 'X-Workbook-Key': key } });
  assert.equal(reply.status, 200);
  assert.deepEqual(reply.json.students, createStudents());
  // 이 키로 기존 두 앱의 로그인 상태나 권한을 얻을 수는 없다.
  for (const url of [rig.url1, rig.url2]) {
    assert.equal((await appCall(url, 'GET', '/api/me', { headers })).status, 401);
  }
  assert.equal((await appCall(rig.url2, 'PUT', '/api/students/TEST-1001/ratings', { headers, body: { ratings: allGood } })).status, 401);
});

test('저장 후 재조회는 실제 대상만 바뀌고 기존 두 앱·받는 쪽에는 영향이 없다', async (t) => {
  const rig = await open(t);
  const beforeApps = [];
  for (const url of [rig.url1, rig.url2]) {
    const cookie = await appLogin(url, 'teacher');
    beforeApps.push({ url, cookie, data: (await appCall(url, 'GET', '/api/students', { cookie })).json });
  }
  await rig.app1.whenIdle();
  const receivedBefore = await api(`http://127.0.0.1:${rig.receiverPort}`, 'GET', '/api/received');
  const saved = await api(rig.base, 'PUT', '/api/workbook/rows/TEST-1001', { ratings: allGood }, { headers });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.student.id, 'TEST-1001');
  const after = (await rig.get('/api/workbook/rows', { headers })).json.students;
  assert.deepEqual(after[0].ratings, allGood);
  assert.deepEqual(after.slice(1), createStudents().slice(1));
  // 서버는 요청된 번호대로 저장한다. 의도된 결함은 화면이 보내는 대상에 있다.
  const five = await api(rig.base, 'PUT', '/api/workbook/rows/TEST-1005', { ratings: allGood }, { headers });
  assert.equal(five.json.student.id, 'TEST-1005');
  assert.deepEqual((await rig.get('/api/workbook/rows', { headers })).json.students[4].ratings, allGood);
  for (const { url, cookie, data } of beforeApps) {
    assert.deepEqual((await appCall(url, 'GET', '/api/students', { cookie })).json, data);
  }
  assert.deepEqual((await api(`http://127.0.0.1:${rig.receiverPort}`, 'GET', '/api/received')).json, receivedBefore.json);
});

test('보충 표도 자유 입력·변조된 평가·과대 본문을 저장하지 않는다', async (t) => {
  const rig = await open(t);
  const invalid = [
    { ratings: allGood, name: '가상의 다른 이름' },
    { ratings: { ...allGood, 국어: '직접 쓴 문장' } },
    { ratings: { 국어: '잘함' } },
    { ratings: { ...allGood, 기타: '잘함' } },
    { ratings: [] }, [], null, 'not json', 'x'.repeat(2049),
  ];
  for (const body of invalid) {
    const reply = await api(rig.base, 'PUT', '/api/workbook/rows/TEST-1001', body, { headers });
    assert.equal(reply.status, 400);
    assert.deepEqual((await rig.get('/api/workbook/rows', { headers })).json.students, createStudents());
  }
  assert.equal((await api(rig.base, 'PUT', '/api/workbook/rows/TEST-1001', { ratings: allGood })).status, 401);
  assert.equal((await api(rig.base, 'PUT', '/api/workbook/rows/TEST-1099', { ratings: allGood }, { headers })).status, 404);
});

test('공개 후에도 보충 API는 진행 화면의 Host·Origin·다른 사이트 제한을 그대로 따른다', async (t) => {
  const rig = await open(t);
  for (const extra of [{ Origin: rig.url1 }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await rig.get('/api/workbook/rows', { headers: { ...headers, ...extra } })).status, 403);
    assert.equal((await api(rig.base, 'PUT', '/api/workbook/rows/TEST-1001', { ratings: allGood }, { headers: { ...headers, ...extra } })).status, 403);
  }
  assert.equal((await rawRequest(Number(new URL(rig.base).port), { path: '/api/workbook/rows', headers: { Host: 'wrong.example', ...headers } })).status, 403);
  assert.deepEqual((await rig.get('/api/workbook/rows', { headers })).json.students, createStudents());
});

test('보충 시연 설명과 핵심 교훈은 발표 안내서에도 있다', () => {
  const guide = fs.readFileSync(new URL('../PRESENTER_GUIDE.md', import.meta.url), 'utf8');
  for (const key of ['keyLesson', 'saveLesson']) assert.ok(guide.includes(WORKBOOK[key]), key);
});

test('본문을 받는 도중 전체 초기화하면 늦은 저장이 새 표를 바꾸지 않는다', async () => {
  const workbook = createWorkbook();
  const req = new PassThrough();
  req.method = 'PUT';
  req.headers = { 'x-workbook-key': WORKBOOK_KEY };
  const reply = () => ({
    status: null, body: null,
    writeHead(status) { this.status = status; },
    end(body) { this.body = JSON.parse(body.toString()); },
  });
  const res = reply();
  const pending = workbook.handle(req, res, '/api/workbook/rows/TEST-1001');
  assert.equal(req.listenerCount('data'), 1, '본문을 받기 시작한 뒤 초기화');
  req.write('{"ratings":');
  workbook.reset();
  req.end(`${JSON.stringify(allGood)}}`);
  await pending;
  assert.equal(res.status, 409);
  const read = reply();
  await workbook.handle({ method: 'GET', headers: req.headers }, read, '/api/workbook/rows');
  assert.deepEqual(read.body.students, createStudents());
});
