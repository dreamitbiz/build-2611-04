/* 브라우저에 실제로 띄워 화면이 그려지는지 본다 — node test/smoke.browser.js
 * 규칙 테스트가 다 통과해도 app.js 오타 하나면 빈 화면이 된다. playwright 가 없으면 건너뛴다. */
'use strict';
var http = require('http'), fs = require('fs'), path = require('path');
var chromium;
try { chromium = require('playwright').chromium; }
catch (e) { console.log('playwright 가 없어 화면 연기 테스트를 건너뜁니다.'); process.exit(0); }
var ROOT = path.join(__dirname, '..');
var MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
var srv = http.createServer(function (q, s) {
  var p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  fs.readFile(p, function (e, b) { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); s.end(b); });
});
var passed = 0, failed = 0;
function ok(c, label, d) { if (c) passed++; else { failed++; console.log('  X ' + label + (d ? '  ' + d : '')); } }
srv.listen(0, async function () {
  var base = 'http://127.0.0.1:' + srv.address().port + '/';
  var br = await chromium.launch(); var pg = await br.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  var errs = []; pg.on('pageerror', function (e) { errs.push(e.message); });
  try {
    await pg.goto(base);
    // 3D 예제는 처음부터 그려진다
    var px = await pg.evaluate(function () { var c = document.getElementById('c3d'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, n = 0; for (var i = 0; i < d.length; i += 16) if (d[i] < 200 || d[i + 1] < 200) n++; return n; });
    ok(px > 2000, '3D 예제 곡면이 그려진다', px);
    ok(/측정 격자 7×6/.test(await pg.textContent('#info3')), '3D 예제는 측정 격자 그대로', await pg.textContent('#info3'));

    await pg.click('#btn-sample');
    await pg.waitForSelector('#ts polyline', { timeout: 10000 });
    ok(await pg.isVisible('#s-sync'), '동기화 영역이 열린다');
    ok(await pg.$$eval('.fcard', function (t) { return t.length; }) === 2, '파일 카드 2개');
    var cards = await pg.textContent('#files');
    ok(/50 Hz/.test(cards) && /200 Hz/.test(cards), '샘플링 주기를 읽는다');
    ok(/파일 머리말/.test(cards) && /파일의 시간 열/.test(cards), '시작 시각 근거를 보인다');
    var lagV = +(await pg.inputValue('.lagrow input[data-k="lag"]'));
    ok(Math.abs(lagV - 0.42) < 0.02, '지연 자동 추정 ≈ 0.42초', lagV);
    ok(/교차상관 r=/.test(await pg.textContent('#lag-rows')), '추정 근거(r) 표시');
    ok(await pg.$$eval('#lagchart polyline', function (t) { return t.length; }) >= 3, '보정 전후 세 선');
    ok(await pg.$$eval('#ts polyline', function (t) { return t.length; }) >= 4, '겹친 시계열 4채널');
    ok(await pg.$$eval('#ts circle.omark', function (t) { return t.length; }) === 1, '센서 튐 하나가 이상치로 표시된다');
    var st = await pg.textContent('#stat-table');
    ok(/보간값/.test(st) && /마스트_좌/.test(st), '통계표와 보간값 구분');
    ok(/0\.4\d*초\(교차상관/.test(await pg.textContent('#summary')), '요약 문장에 지연', (await pg.textContent('#summary')).slice(0, 160));

    // 전처리: Z축 영점 0.5초 → 평균이 0 가까이
    var row = pg.locator('#pre-table tr', { hasText: 'Acc_Z' });
    await row.locator('input[data-k="zeroSec"]').fill('0.5');
    await row.locator('input[data-k="zeroSec"]').dispatchEvent('change');
    ok(/영점/.test(await pg.textContent('#stat-table')), '전처리 내역이 통계표에 남는다');
    // 직접 지연 입력
    await pg.fill('.lagrow input[data-k="lag"]', '0');
    await pg.dispatchEvent('.lagrow input[data-k="lag"]', 'change');
    ok(/직접 입력/.test(await pg.textContent('#offsets')), '직접 넣은 지연은 직접 입력으로 표시');
    await pg.click('.lagrow button[data-act="est"]');
    ok(/교차상관/.test(await pg.textContent('#offsets')), '다시 추정');

    var dl = pg.waitForEvent('download'); await pg.click('#btn-xlsx'); var f = await dl;
    ok(/\.xlsx$/.test(f.suggestedFilename()), '엑셀 내보내기', f.suggestedFilename());
    var dl2 = pg.waitForEvent('download'); await pg.click('#btn-csv'); var f2 = await dl2;
    ok(/\.csv$/.test(f2.suggestedFilename()), 'CSV 내보내기');

    // 3D: 동기화 결과 → 산점
    await pg.selectOption('#src3', 'sync');
    ok(/측정점/.test(await pg.textContent('#info3')), '동기화 결과로 3D 산점');
    await pg.selectOption('#src3', 'sample');
    var before = await pg.evaluate(function () { return document.getElementById('c3d').toDataURL(); });
    await pg.locator('#c3d').scrollIntoViewIfNeeded();
    var box = await pg.locator('#c3d').boundingBox();
    await pg.mouse.move(box.x + 300, box.y + 200); await pg.mouse.down(); await pg.mouse.move(box.x + 420, box.y + 240); await pg.mouse.up();
    ok(before !== await pg.evaluate(function () { return document.getElementById('c3d').toDataURL(); }), '끌면 3D 가 돈다');
    var dl3 = pg.waitForEvent('download'); await pg.click('#btn-png'); var f3 = await dl3;
    ok(/\.png$/.test(f3.suggestedFilename()), 'PNG 저장');

    // 360px 폭에서 가로 넘침 없음
    await pg.setViewportSize({ width: 360, height: 800 });
    var over = await pg.evaluate(function () {
      var W = document.documentElement.clientWidth, bad = [];
      document.querySelectorAll('main *').forEach(function (el) {
        var r = el.getBoundingClientRect(); if (!r.width) return;
        for (var p = el.parentElement; p; p = p.parentElement) { var ox = getComputedStyle(p).overflowX; if (ox === 'auto' || ox === 'scroll' || ox === 'hidden') return; }
        if (r.right > W + 1) bad.push((el.id || el.className || el.tagName) + ':' + Math.round(r.right));
      });
      return bad.slice(0, 5);
    });
    ok(!over.length, '360px 에서 가로 넘침 없음', over.join(', '));

    await pg.goto(base + 'guide.html');
    ok(/교차상관/.test(await pg.textContent('main')), '사용법 페이지');
  } catch (e) { failed++; console.log('  X 예외: ' + e.message); }
  ok(!errs.length, '페이지 오류 없음', errs.join(' | '));
  await br.close(); srv.close();
  console.log('\n화면 통과 ' + passed + ' · 실패 ' + failed);
  process.exit(failed ? 1 : 0);
});
