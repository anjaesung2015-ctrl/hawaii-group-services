const test = require('node:test');
const assert = require('node:assert');
const { app } = require('../server');

test('화면 파일과 health를 내보낸다', async () => {
  const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    for (const p of ['/', '/app.js', '/data.js', '/logic.js', '/sw.js', '/figures.js', '/i18n/mn.js', '/manifest.json', '/icon-192.png']) {
      const r = await fetch(base + p); assert.strictEqual(r.status, 200, p);
    }
    assert.deepStrictEqual(await (await fetch(base + '/api/health')).json(), { ok: true });
    assert.strictEqual((await fetch(base + '/api/today')).status, 404); // 예전 비서 API는 없어짐
  } finally { srv.close(); }
});
