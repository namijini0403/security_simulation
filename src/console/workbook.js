// 공개 후 보충 시연용 가상 표. 기존 두 앱과는 별도의 메모리 사본이다.
// 의도된 결함: 브라우저에 전달된 공용 키만으로 표를 읽고 쓸 수 있다.
// 실제 서비스, 외부 요청, 사용자 문자열 저장은 없다.
import { createStudents, RATING_VALUES, SUBJECTS } from '../shared/data.js';
import { readJsonBody, sendError, sendJson } from '../shared/http.js';
import { WORKBOOK } from './content.js';

export const WORKBOOK_KEY = 'DEMO_ONLY_WORKBOOK_KEY_2026';

export function createWorkbook() {
  let students = createStudents();
  let generation = 0;
  const copy = (value) => structuredClone(value);
  return {
    reset() {
      generation += 1;
      students = createStudents();
    },
    async handle(req, res, pathname) {
      if (pathname === '/api/workbook/meta' && req.method === 'GET') {
        sendJson(res, 200, { text: WORKBOOK, subjects: SUBJECTS, values: RATING_VALUES });
        return;
      }
      const match = /^\/api\/workbook\/rows(?:\/(TEST-10\d\d))?$/.exec(pathname);
      if (!match) { sendError(res, 404, WORKBOOK.notFound); return; }
      if (req.headers['x-workbook-key'] !== WORKBOOK_KEY) {
        sendError(res, 401, WORKBOOK.keyRejected);
        return;
      }
      if (req.method === 'GET' && !match[1]) {
        sendJson(res, 200, { students: copy(students) });
        return;
      }
      if (req.method !== 'PUT' || !match[1]) { sendError(res, 405, WORKBOOK.wrongMethod); return; }
      const startedGeneration = generation;
      let body;
      try { body = await readJsonBody(req, { limitBytes: 2048 }); }
      catch { sendError(res, 400, WORKBOOK.badBody); return; }
      if (startedGeneration !== generation) { sendError(res, 409, WORKBOOK.resetDuringSave); return; }
      const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
      if (!plain(body) || Object.keys(body).length !== 1 || !plain(body.ratings)
        || Object.keys(body.ratings).length !== SUBJECTS.length
        || !SUBJECTS.every((subject) => Object.hasOwn(body.ratings, subject) && RATING_VALUES.includes(body.ratings[subject]))) {
        sendError(res, 400, WORKBOOK.badBody);
        return;
      }
      const student = students.find((row) => row.id === match[1]);
      if (!student) { sendError(res, 404, WORKBOOK.notFound); return; }
      student.ratings = copy(body.ratings);
      sendJson(res, 200, { student: copy(student), message: WORKBOOK.saved });
    },
  };
}
