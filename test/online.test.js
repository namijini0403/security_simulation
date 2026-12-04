import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createLab } from '../online/engine.js';
import { SERVICE_KEY, SAVE_STUDENT_ID } from '../online/code.js';
import { createStudents, SUBJECTS } from '../src/shared/data.js';
import { startRig, appCall, appLogin } from './console-helpers.js';

const ratings = Object.fromEntries(SUBJECTS.map((s) => [s, '잘함']));
const call = (lab, scope, method, pathname, rest = {}) => lab.request({ scope, method, path: pathname, ...rest });
function login(lab, scope, loginId = 'parent01') {
  const r = call(lab, scope, 'POST', '/api/login', { body: { loginId, password: loginId === 'teacher' ? 'teacher1234' : 'demo1234' } });
  assert.equal(r.status, 200); return r.body.token;
}

test('온라인 처리기의 권한 표는 실제 로컬 HTTP 서버와 48칸 모두 일치한다', async (t) => {
  const rig = await startRig(t);
  for (const [scope, url, app] of [['app1', rig.url1, rig.app1], ['app2', rig.url2, rig.app2]]) {
    for (const actor of ['none', 'parentOwn', 'parentOther', 'teacher']) {
      const id = actor === 'parentOther' ? 'TEST-1002' : 'TEST-1001';
      for (const [method, pathname, body] of [
        ['GET', '/api/roster'], ['GET', `/api/students/${id}`], ['GET', '/api/students'],
        ['PUT', `/api/students/${id}/ratings`, { ratings }], ['POST', `/api/students/${id}/ai-draft`], ['DELETE', `/api/students/${id}`],
      ]) {
        await app.whenIdle(); app.reset(); const lab = createLab();
        const loginId = actor === 'teacher' ? 'teacher' : 'parent01';
        const cookie = actor === 'none' ? undefined : await appLogin(url, loginId);
        const token = actor === 'none' ? undefined : login(lab, scope, loginId);
        const local = await appCall(url, method, pathname, { cookie, body });
        const online = call(lab, scope, method, pathname, { token, body });
        assert.equal(online.status, local.status, `${scope} ${actor} ${method} ${pathname}`);
        if (local.status === 200 && !pathname.endsWith('ai-draft')) assert.deepEqual(online.body, local.json);
      }
    }
  }
});

test('로그인 거절 뒤 로그인 없이 명단·전체 기록을 요청하면 두 앱의 결과가 다르다', () => {
  const lab = createLab();
  for (const scope of ['app1', 'app2']) {
    assert.equal(call(lab, scope, 'POST', '/api/login', { body: { loginId: 'teacher', password: 'demo1234' } }).status, 401);
    for (const pathname of ['/api/roster', '/api/students']) {
      const r = call(lab, scope, 'GET', pathname);
      assert.equal(r.status, scope === 'app1' ? 200 : 401);
      if (r.status === 200) assert.equal(r.body.length, 20);
    }
  }
  const logs = call(lab, 'control', 'GET', '/state').body.logs;
  assert.ok(logs.every((row) => row.loginId === null));
});

test('브라우저의 역할·학생·다른 앱의 토큰은 앱2의 권한을 바꾸지 않는다', () => {
  const lab = createLab(); const parent = login(lab, 'app2'); const other = login(lab, 'app1', 'teacher');
  for (const token of [parent, other, 'made-up']) {
    const r = call(lab, 'app2', 'PUT', '/api/students/TEST-1002/ratings', { token, role: 'teacher', studentId: 'TEST-1002', body: { role: 'teacher', ratings } });
    assert.equal(r.status, token === parent ? 403 : 401);
  }
  assert.equal(call(lab, 'app2', 'GET', '/api/students/TEST-1099', { token: parent }).status, 403);
});

test('가상 키를 코드에서 가져와 조회하고, 고정 대상으로 저장하면 실제 그 학생만 바뀐다', () => {
  const lab = createLab();
  for (const key of [undefined, 'DEMO_ONLY_OTHER_KEY']) assert.equal(call(lab, 'workbook', 'GET', '/rows', { key }).status, 401);
  assert.deepEqual(call(lab, 'workbook', 'GET', '/rows', { key: SERVICE_KEY }).body.students, createStudents());
  assert.equal(SAVE_STUDENT_ID, 'TEST-1001');
  const saved = call(lab, 'workbook', 'PUT', `/rows/${SAVE_STUDENT_ID}`, { key: SERVICE_KEY, body: { ratings } });
  assert.equal(saved.body.student.id, 'TEST-1001');
  const rows = call(lab, 'workbook', 'GET', '/rows', { key: SERVICE_KEY }).body.students;
  assert.deepEqual(rows[0].ratings, ratings);
  assert.deepEqual(rows.slice(1), createStudents().slice(1));
  const invalid = [{ ratings, name: '실습용 다른 이름' }, { ratings: { ...ratings, 국어: '직접 입력한 문장' } }, { ratings: { 국어: '잘함' } }];
  for (const body of invalid) assert.equal(call(lab, 'workbook', 'PUT', '/rows/TEST-1005', { key: SERVICE_KEY, body }).status, 400);
  assert.deepEqual(call(lab, 'workbook', 'GET', '/rows', { key: SERVICE_KEY }).body.students, rows);
});

test('방문자 탭·두 앱은 독립이고, 원본을 지워도 받은 사본은 남으며 초기화로 모두 되돌린다', () => {
  const lab = createLab(), visitor = createLab(); const token = login(lab, 'app2', 'teacher');
  call(lab, 'app2', 'PUT', '/api/students/TEST-1005/ratings', { token, body: { ratings } });
  call(lab, 'app2', 'POST', '/api/students/TEST-1005/ai-draft', { token });
  call(lab, 'app2', 'DELETE', '/api/students/TEST-1005', { token });
  assert.equal(call(lab, 'app2', 'GET', '/api/students/TEST-1005', { token }).status, 404);
  const state = call(lab, 'control', 'GET', '/state').body;
  assert.equal(state.receiver.sheet[0].payload.id, 'TEST-1005');
  assert.equal(state.receiver.ai[0].payload.id, 'TEST-1005');
  assert.equal(call(lab, 'app1', 'GET', '/api/students').body.length, 20);
  assert.equal(call(visitor, 'control', 'GET', '/state').body.receiver.sheet.length, 0);
  assert.equal(call(visitor, 'app2', 'GET', '/api/me', { token }).status, 401);
  call(lab, 'control', 'POST', '/reset');
  assert.equal(call(lab, 'app2', 'GET', '/api/me', { token }).status, 401);
  assert.equal(call(lab, 'control', 'GET', '/state').body.receiver.sheet.length, 0);
});

test('공개는 현재 상태로 요청을 실행하며 삭제된 기록을 성공으로 꾸미지 않는다', () => {
  const lab = createLab();
  call(lab, 'app1', 'DELETE', '/api/students/TEST-1002');
  const shown = call(lab, 'control', 'POST', '/reveal').body.comparison;
  assert.deepEqual(shown.map((r) => r.results.app1.status), [200, 200, 404, 200, 200]);
  assert.deepEqual(shown.map((r) => r.results.app2.status), [401, 200, 403, 403, 403]);
  assert.equal(shown[3].results.app1.body.length, 19);
  assert.deepEqual(call(lab, 'app1', 'GET', '/api/students').body[0].ratings, ratings);
});

test('AI 판단은 원래 순서를 지키고 선택·맥락·마무리를 거쳐도 데이터 사본이 생기지 않는다', () => {
  const lab = createLab(); const send = (p, body) => call(lab, 'part2', 'POST', p, { body });
  assert.equal(send('/context').status, 409);
  for (let i = 0; i < 3; i++) assert.equal(send('/next').status, 200);
  assert.equal(send('/next').status, 409);
  send('/choose', { which: 'first', choice: 'refer' });
  for (let i = 0; i < 4; i++) assert.equal(send('/context').status, 200);
  assert.equal(send('/choose', { which: 'first', choice: 'talk' }).status, 409);
  send('/choose', { which: 'second', choice: 'talk' }); send('/next');
  assert.equal(send('/next').body.stage, 'explain');
  assert.equal(call(lab, 'control', 'GET', '/state').body.receiver.ai.length, 0);
});

test('정적 배포물에는 브라우저 자원만 있고 실제 서버·외부 요청·저장소·자유 입력이 없다', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const built = spawnSync(process.execPath, ['online/build.js'], { cwd: root, encoding: 'utf8' });
  assert.equal(built.status, 0, built.stderr);
  const dir = path.join(root, 'online/dist');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['app.js', 'code.js', 'engine.js', 'index.html', 'modules', 'styles.css', 'worker.js']);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'modules')).sort(), ['content.js', 'data.js', 'part2.js']);
  for (const name of ['app.js', 'engine.js', 'worker.js', 'code.js']) {
    const source = fs.readFileSync(path.join(dir, name), 'utf8');
    assert.doesNotMatch(source, /node:|\.\.\/src|localStorage|sessionStorage|indexedDB|innerHTML|eval\(/);
    assert.equal(spawnSync(process.execPath, ['--check', path.join(dir, name)]).status, 0);
    if (name !== 'app.js') assert.doesNotMatch(source, /fetch\(|XMLHttpRequest|WebSocket/);
  }
  const script = fs.readFileSync(path.join(dir, 'app.js'), 'utf8');
  assert.equal([...script.matchAll(/fetch\(/g)].length, 1);
  assert.match(script, /fetch\('code\.js'/);
  assert.doesNotMatch(script, /textarea|contentEditable|type\s*=\s*['"]file/);
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  assert.match(html, /브라우저 안에서 처리/);
  assert.match(html, /worker-src 'self'/);
});
