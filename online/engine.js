// 온라인 체험판의 요청 처리기. 실제 서버가 아니라 방문자 탭의 Worker에서 실행한다.
import { createStudents, findAccount, SUBJECTS, RATING_VALUES } from '../src/shared/data.js';
import { createPart2 } from '../src/console/part2.js';
import { REVEAL } from '../src/console/content.js';

const copy = (value) => structuredClone(value);
const result = (status, body) => ({ status, body: copy(body) });
const error = (status, text) => result(status, { error: text });
const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const validRatings = (ratings, full = false) => plain(ratings)
  && Object.keys(ratings).length > 0 && (!full || Object.keys(ratings).length === SUBJECTS.length)
  && Object.entries(ratings).every(([k, v]) => SUBJECTS.includes(k) && RATING_VALUES.includes(v));

export function createLab() {
  let apps, workbook, receiver, logs, revealed, comparison;
  const part2 = createPart2();
  function reset() {
    apps = Object.fromEntries(['app1', 'app2'].map((id) => [id, { students: createStudents(), sessions: new Map() }]));
    workbook = createStudents(); receiver = { sheet: [], ai: [] }; logs = []; revealed = false; comparison = [];
    part2.reset();
  }
  reset();

  function appRequest(q) {
    const app = apps[q.scope];
    const session = app.sessions.get(q.token) || null;
    const { method, path, body = {} } = q;
    if (path === '/api/login' && method === 'POST') {
      const account = plain(body) && findAccount(body.loginId, body.password);
      if (!account) return error(401, '로그인 ID 또는 비밀번호가 맞지 않습니다.');
      if (app.sessions.size >= 100) return error(429, '처음으로 되돌린 뒤 다시 로그인하세요.');
      const token = crypto.randomUUID();
      if (q.token) app.sessions.delete(q.token);
      app.sessions.set(token, account);
      return result(200, { ...account, token });
    }
    if (path === '/api/logout' && method === 'POST') { app.sessions.delete(q.token); return result(200, { ok: true }); }
    if (path === '/api/me' && method === 'GET') return session ? result(200, session) : error(401, '로그인이 필요합니다.');
    const match = /^\/api\/students\/(TEST-10\d\d)(?:\/(ratings|ai-draft))?$/.exec(path);
    const action = path === '/api/roster' && method === 'GET' ? 'roster'
      : path === '/api/students' && method === 'GET' ? 'list'
        : match && !match[2] && method === 'GET' ? 'getOne'
          : match && !match[2] && method === 'DELETE' ? 'remove'
            : match && match[2] === 'ratings' && method === 'PUT' ? 'putRatings'
              : match && match[2] === 'ai-draft' && method === 'POST' ? 'aiDraft' : null;
    if (!action) return error(404, '요청한 주소를 찾지 못했습니다.');
    const id = match ? match[1] : null;
    // 로컬판 권한 표와 같은 판단. 온라인판의 코드 자체를 숨기는 장치는 아니다.
    if (q.scope === 'app1') {
      if (action === 'getOne' && !session) return error(401, '로그인이 필요합니다.');
    } else {
      if (!session) return error(401, '로그인이 필요합니다.');
      if (session.role !== 'teacher' && !(action === 'getOne' && session.studentId === id)) return error(403, '이 요청을 할 수 있는 권한이 없습니다.');
    }
    if (action === 'roster') return result(200, app.students.map(({ id, name }) => ({ id, name })));
    if (action === 'list') return result(200, app.students);
    const student = app.students.find((s) => s.id === id);
    if (!student) return error(404, '학생 기록을 찾지 못했습니다.');
    if (action === 'getOne') return result(200, student);
    if (action === 'putRatings') {
      if (!plain(body) || !validRatings(body.ratings)) return error(400, '정해진 과목과 평가만 저장할 수 있습니다.');
      if (receiver.sheet.length >= 2000) return error(507, '실습 기록이 가득 찼습니다. 처음으로 되돌리세요.');
      Object.assign(student.ratings, body.ratings);
      receiver.sheet.push({ at: new Date().toISOString(), app: q.scope, payload: copy(student) });
      return result(200, student);
    }
    if (action === 'remove') { app.students = app.students.filter((s) => s.id !== id); return result(200, { ok: true }); }
    if (receiver.ai.length >= 2000) return error(507, '실습 기록이 가득 찼습니다. 처음으로 되돌리세요.');
    const { name, ratings, comment } = student;
    receiver.ai.push({ at: new Date().toISOString(), app: q.scope, payload: copy({ id, name, ratings, comment }) });
    const strong = SUBJECTS.filter((subject) => ratings[subject] === '잘함');
    return result(200, { draft: `[사전 작성된 모의 응답] ${strong.length ? strong.join(', ') + ' 시간에 배운 내용을 잘 이해하고 있습니다.' : '여러 과목을 고르게 배우고 있습니다.'} 실제 AI를 호출하지 않았습니다.` });
  }

  function workbookRequest(q) {
    if (q.key !== 'DEMO_ONLY_WORKBOOK_KEY_2026') return error(401, '표 연결 키가 없거나 일치하지 않습니다.');
    if (q.method === 'GET' && q.path === '/rows') return result(200, { students: workbook });
    const match = /^\/rows\/(TEST-10\d\d)$/.exec(q.path);
    if (q.method !== 'PUT' || !match) return error(404, '요청한 주소를 찾지 못했습니다.');
    if (!plain(q.body) || Object.keys(q.body).length !== 1 || !validRatings(q.body.ratings, true)) return error(400, '다섯 과목의 정해진 평가만 저장할 수 있습니다.');
    const student = workbook.find((s) => s.id === match[1]);
    if (!student) return error(404, '학생 기록을 찾지 못했습니다.');
    student.ratings = copy(q.body.ratings);
    return result(200, { student, message: '저장되었습니다' });
  }

  function reveal() {
    comparison = REVEAL.attempts.map((attempt) => ({ title: attempt.title, results: {} }));
    for (const scope of ['app1', 'app2']) {
      const login = request({ scope, method: 'POST', path: '/api/login', body: { loginId: 'parent01', password: 'demo1234' } });
      const token = login.body.token;
      REVEAL.attempts.forEach((attempt, i) => {
        comparison[i].results[scope] = request({ scope, method: attempt.method, path: attempt.path, body: attempt.body, token: attempt.login ? token : undefined });
      });
      request({ scope, method: 'POST', path: '/api/logout', token });
    }
    revealed = true;
    return result(200, { comparison, notes: REVEAL.notes });
  }

  function request(q) {
    if (!plain(q) || typeof q.path !== 'string' || typeof q.method !== 'string') return error(400, '요청 형식이 올바르지 않습니다.');
    if (JSON.stringify(q).length > 4096) return error(400, '요청 내용이 너무 큽니다.');
    if (q.scope === 'control') {
      if (q.method === 'POST' && q.path === '/reset') { reset(); return result(200, { ok: true }); }
      if (q.method === 'POST' && q.path === '/reveal') return reveal();
      if (q.method === 'GET' && q.path === '/state') return result(200, { logs, receiver, revealed, comparison, part2: part2.view() });
      return error(404, '요청한 주소를 찾지 못했습니다.');
    }
    if (q.scope === 'part2') {
      if (q.method === 'GET' && q.path === '/view') return result(200, part2.view());
      if (q.method !== 'POST') return error(405, '요청 방식이 올바르지 않습니다.');
      const action = q.path === '/next' ? part2.next() : q.path === '/context' ? part2.openContext()
        : q.path === '/choose' ? part2.choose(q.body?.which, q.body?.choice) : { ok: false, status: 404, error: '요청한 주소를 찾지 못했습니다.' };
      return action.ok ? result(200, part2.view()) : error(action.status, action.error);
    }
    if (q.scope !== 'workbook' && q.scope !== 'app1' && q.scope !== 'app2') return error(404, '요청한 대상을 찾지 못했습니다.');
    const login = apps[q.scope]?.sessions.get(q.token)?.loginId || null;
    const reply = q.scope === 'workbook' ? workbookRequest(q) : appRequest(q);
    logs.push({ at: new Date().toISOString(), scope: q.scope, method: q.method, path: q.path, status: reply.status, loginId: q.path === '/api/login' && reply.status === 200 ? reply.body.loginId : login });
    if (logs.length > 200) logs.shift();
    return reply;
  }
  return { request };
}
