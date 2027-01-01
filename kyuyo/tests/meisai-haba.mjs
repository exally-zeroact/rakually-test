// meisai-haba.mjs — ★従業員のスマホ（meisai.html）の 8画面が どの幅でも 見切れ0★
//  物差し＝tests/_mikire-miru.mjs（会社側の mikire-zen と 同じ物）。mikire-zen は meisai.html を 開かない＝ここで 数える。
//  倉庫の口は空に差し替え（保存先は端末の中だけ）・外への通信は全部切る＝字体は 代わりの字（DM Mono も 代わりの等幅も 1字0.6em）。
//  8画面とも 押して進む 本物の道で 出す（sc-bad は 鍵の無いリンク・sc-login は 同意の「今はしない」）。class の付け外しはしない。
//  使い方：node kyuyo/tests/meisai-haba.mjs [webkit|chromium] [--waza]
//  --waza＝直しの CSS を 1つずつ 外して 赤になるか・画面が1つ出ない/0通りが 赤になるか
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { borrow, launch } from '../../scripts/_borrow-playwright.mjs';
import { MIRU } from '../../tests/_mikire-miru.mjs';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENG = process.argv.includes('chromium') ? 'chromium' : 'webkit', WAZA = process.argv.includes('--waza');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const GAMEN = ['sc-bad', 'sc-setup', 'sc-login', 'sc-consent', 'sc-list', 'sc-furikomi', 'sc-nencho', 'sc-view'];
const HABA = [[280, 740], [320, 740], [360, 740], [390, 740], [440, 740], [568, 320]];
const NA = 'ながいなまえのテスト山田 太郎左衛門之助', KAISHA = 'ながいなまえのテスト株式会社サンプル商事ホールディングス東日本支店営業部', GAKU = '12,345,678', PW = 'password12';

/* わざと 壊す 形＝[探す字, 替える字] が 1つでも 当たらなければ 空振り＝赤 */
const KOWASU = {
  chijimanai: [['.nw-in{flex:0 1 auto;min-width:0;', '.nw-in{flex:0 0 auto;'], ['@media (max-width:319px){.nw-in .finput.num{width:128px;}}', '']],
  hosoi: [['.nw-in .finput.num{min-width:128px;}', ''], ['.nw-in .finput.num{width:128px;}', '.nw-in .finput.num{width:96px;}']],
  naoshi: [['margin-left:6px}', 'margin-left:6px;white-space:nowrap}']],
};
const karaburi = [];
const kowasu = (na, c) => (KOWASU[na] || []).reduce((s, [a, b]) => { if (!s.includes(a)) karaburi.push(na + '：' + a); return s.replace(a, b); }, c);

let pass = 0, fail = 0;
const T = (n, ok, m) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (m ? ' — ' + m : '')); } };
const srv = http.createServer((q, s) => {
  const url = new URL(q.url, 'http://x'), m = /^\/_(\w*)(\/.*)$/.exec(url.pathname) || [0, '', url.pathname], u = decodeURIComponent(m[2]), p = path.join(ROOT, u);
  if (/supa-config|supabase-js/.test(u)) { s.writeHead(200, { 'content-type': 'text/javascript' }); return s.end(''); }
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
  s.end(/meisai\.html$/.test(u) ? kowasu(m[1], fs.readFileSync(p, 'utf8')) : fs.readFileSync(p));
});

/* 年末調整の 行＝打つ所が 行の中に 収まる・「円」「人」が 欄の 横に 居る（札の 余白に 食い込むだけだと MIRU は 気づかない） */
function GYOU() {
  const out = [];
  for (const g of document.querySelectorAll('#sc-nencho .nw-row')) {
    const r = g.getBoundingClientRect(), n = g.querySelector('.nw-in').getBoundingClientRect(), q = g.querySelector('.nw-q'), f = g.querySelector('input'), u = g.querySelector('.nw-unit');
    if (n.right > r.right + 1 || n.left < q.getBoundingClientRect().right - 1) out.push({ k: '行から出る', t: q.textContent.slice(0, 16), n: Math.round(n.right) + '>' + Math.round(r.right) });
    if (f && u) { const a = f.getBoundingClientRect(), b = u.getBoundingClientRect(); if (b.top > a.bottom || b.left < a.right - 1) out.push({ k: '円が下に落ちる', t: q.textContent.slice(0, 16), n: '' }); }
  }
  return out;
}

/* 8画面を 本物の道で 1回 通し、出た所で 幅だけ 変えて 測る。返す＝[{ sc, na, w, h, r }] */
async function tooru(browser, O, patch, haba) {
  const c = await browser.newContext({ viewport: { width: 390, height: 740 }, isMobile: true, hasTouch: true }), out = [];
  await c.route('**/*', (r) => r.request().url().startsWith(O) ? r.continue() : r.abort());
  const p = await c.newPage(), U = O + '/_' + patch + '/kyuyo/meisai.html'; p.setDefaultTimeout(8000);
  const deru = (sc) => p.waitForSelector('#' + sc, { state: 'visible' });
  const hakaru = async (sc, na) => {
    await deru(sc);
    for (const [w, h] of haba) {
      await p.setViewportSize({ width: w, height: h });
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); await p.waitForTimeout(sc === 'sc-view' ? 150 : 50);
      const ima = await p.evaluate((g) => ({ w: document.documentElement.clientWidth, sc: g.filter((i) => getComputedStyle(document.getElementById(i)).display !== 'none') }), GAMEN);
      const r = await p.evaluate(MIRU); if (sc === 'sc-nencho') r.push(...await p.evaluate(GYOU));
      if (ima.w !== w || ima.sc.join() !== sc) r.push({ k: '測る画面が違う', t: ima.sc.join(), n: '幅' + ima.w });
      out.push({ sc, na, w, h, r });
    }
    await p.setViewportSize({ width: 390, height: 740 });
  };
  try {
    await p.goto(U); await hakaru('sc-bad', '鍵の無いリンク');
    const k = await p.evaluate(async ([na, kaisha]) => {
      const gyou = ['基本給', '役職手当', '通勤手当'].map((l) => ({ label: l, value: 12345678, amount: 12345678 }));
      const person = { name: na, company: kaisha, kintai: [], shikyu: gyou, kojo: gyou, net: 12345678 }, D = (x) => ({ person, ...x });
      const x = await Store.publishMeisai([
        { employeeId: 'E1', name: na, ym: '2026-12', kind: 'monthly', data: D({ naoshi: { at: '2026-12-22T12:00:00' } }) },
        { employeeId: 'E1', name: na, ym: '2026-12', kind: 'bonus', data: D({ naoshi: { at: '2026-12-22T12:00:00' } }) },
        { employeeId: 'E1', name: na, ym: '2026-12', kind: 'gensen', data: D({ gensenHtml: '<html><head></head><body><div class="gensen">票</div></body></html>' }) }]);
      return { t: x[0].token, c: (await Store.listMeisaiPub())[0].initCode };
    }, [NA, KAISHA]);
    await p.goto(U + '?t=' + k.t + '&c=' + k.c); await deru('sc-setup');
    await p.fill('#setup-pw', PW); await p.fill('#setup-pw2', PW + 'x'); await p.click('#setup-go'); await p.waitForFunction(() => document.querySelector('#setup-err').textContent);
    await hakaru('sc-setup', 'はじめての設定・違う字の知らせ');
    await p.fill('#setup-pw2', PW); await p.click('#setup-go'); await hakaru('sc-consent', '電子交付の同意');
    await p.click('#consent-no'); await deru('sc-login'); await p.fill('#login-pw', 'chigau-password'); await p.click('#login-go'); await p.waitForFunction(() => document.querySelector('#login-err').textContent);
    await hakaru('sc-login', 'ログイン・違う時の知らせ');
    await p.fill('#login-pw', PW); await p.click('#login-go'); await deru('sc-consent'); await p.click('#consent-go');
    await hakaru('sc-list', '一覧・未読・直し・8桁');

    await p.click('#to-furikomi'); await hakaru('sc-furikomi', '自分の情報・空');
    for (const [a, v] of Object.entries({ zip: '150-0001', address: '東京都渋谷区ながい町名1-2-3 ながい名前のマンション101', furiBankName: 'ながい名前の銀行', furiBankNo: '1234', furiBranchName: 'ながい名前の支店', furiBranchNo: '123', furiAccount: '1234567', furiKana: 'ﾔﾏﾀﾞ ﾀﾛｳｻﾞｴﾓﾝﾉｽｹ' })) await p.fill('[data-pk="' + a + '"]', v);
    await p.click('#furi-save'); await p.waitForSelector('#furi-saved', { state: 'visible' }); await hakaru('sc-furikomi', '自分の情報・入れて保存した後');
    await p.click('#furi-back'); await deru('sc-list');

    await p.click('#to-nencho'); await deru('sc-nencho');
    for (let i = 0; i < 20; i++) {   // 「はい」を 全部（押すと 条件つきの 行が 増える）
      const key = await p.evaluate(() => { const e = [...document.querySelectorAll('[data-ynk]')].find((x) => !x.querySelector('[data-ynv="1"]').classList.contains('on')); return e ? e.dataset.ynk : ''; });
      if (!key) break; await p.click('[data-ynk="' + key + '"] [data-ynv="1"]');
    }
    const ran = await p.evaluate(() => ({ dete: [...document.querySelectorAll('#nencho-wiz [data-nk], #nencho-wiz [data-ynk]')].length, zen: NenchoDecl.FIELDS.length, iie: document.querySelectorAll('#nencho-wiz [data-ynv="0"].on').length,
      utsu: [...document.querySelectorAll('#nencho-wiz input[data-nk]')].map((f) => [f.dataset.nk, f.parentElement.querySelector('.nw-unit').textContent]), erabu: [...document.querySelectorAll('#nencho-wiz select')].map((f) => [f.dataset.nk, [...f.options].sort((a, b) => b.text.length - a.text.length)[0].value]) }));
    if (ran.dete !== ran.zen || ran.iie) throw new Error('年末調整の 行が 全部 出ていない ' + ran.dete + '/' + ran.zen);
    for (const [a, v] of ran.erabu) await p.selectOption('[data-nk="' + a + '"]', v);
    for (const [a, u] of ran.utsu) await p.fill('[data-nk="' + a + '"]', u === '円' ? GAKU : '12');
    await hakaru('sc-nencho', '年末調整・全部「はい」・8桁');
    await p.click('#nencho-save'); await p.waitForSelector('#nencho-saved', { state: 'visible' }); await hakaru('sc-nencho', '年末調整・申告した後');
    await p.fill('[data-nk="haiShotoku"]', ''); await p.click('#nencho-save'); await p.waitForSelector('.nw-tome', { state: 'visible' }); await hakaru('sc-nencho', '年末調整・配偶者の所得が空で止めた形');
    await p.click('#nencho-back'); await deru('sc-list');

    await p.click('#dlist .drow'); await deru('sc-view'); await p.waitForSelector('#ps-loading', { state: 'hidden' }); await hakaru('sc-view', '明細の紙');
  } catch (e) { out.ochita = String((e && e.message) || e).split('\n')[0]; }
  await c.close(); return out;
}

/* 合否＝途中で止まらない・8画面とも 全部の幅で 測った・見切れ0。足りない物を 字で 返す */
function hantei(out, haba) {
  const ng = []; if (out.ochita) ng.push('途中で止まった＝' + out.ochita); if (!out.length) ng.push('見た通りが 0');
  for (const g of GAMEN) for (const [w, h] of haba) if (!out.some((x) => x.sc === g && x.w === w && x.h === h)) ng.push(g + ' 幅' + w + ' が 出ていない');
  for (const x of out) for (const y of x.r) ng.push(x.sc + '［' + x.na + '］幅' + x.w + ' ' + y.k + '「' + y.t + '」' + y.n);
  return ng;
}

const type = await borrow('meisai-haba', ENG), browser = await launch('meisai-haba', type, undefined, ENG);
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const O = 'http://127.0.0.1:' + srv.address().port;
if (WAZA) {
  const H = [HABA[0]], moto = await tooru(browser, O, '', H), aka = (o, sc) => o.filter((x) => x.sc === sc).flatMap((x) => x.r);
  T('土台＝直した形は 途中で止まらず sc-nencho と sc-list が 280幅で 0', !moto.ochita && !aka(moto, 'sc-nencho').length && !aka(moto, 'sc-list').length, hantei(moto, H).join('／'));
  for (const [na, sc, k, iu] of [['chijimanai', 'sc-nencho', 'はみ出し', '欄が縮まない 前の形'], ['hosoi', 'sc-nencho', '値が切れる', '欄を96pxまで細くした形'], ['naoshi', 'sc-list', 'はみ出し', '「直しが入りました」が折れない 前の形']]) {
    const o = await tooru(browser, O, na, H); T('--waza ' + iu + 'は 赤（' + sc + '・' + k + '）', !o.ochita && aka(o, sc).some((x) => x.k === k), o.ochita || JSON.stringify(aka(o, sc)));
  }
  T('--waza 壊す字が 全部 当たった（空振り0）', !karaburi.length, karaburi.join('／'));
  const kirei = GAMEN.map((sc) => ({ sc, na: '', w: 280, h: 740, r: [] }));
  T('--waza 全部 出て 0なら 合格／画面が1つ出ない・0通り・途中で止まる は 赤', !hantei(kirei, H).length && hantei(kirei.slice(1), H).length === 1 && hantei([], H).length > 0 && hantei(Object.assign([...kirei], { ochita: 'x' }), H).length === 1);
} else {
  const out = await tooru(browser, O, '', HABA);
  for (const x of out) T(x.sc + '［' + x.na + '］' + x.w + '×' + x.h, !x.r.length, x.r.slice(0, 6).map((y) => '★' + y.k + '★「' + y.t + '」' + y.n + ' ' + (y.s || '')).join('／'));
  const ng = hantei(out.map((x) => ({ ...x, r: [] })), HABA); if (out.ochita) ng.unshift('途中で止まった＝' + out.ochita);
  T('8画面とも 全部の幅で 測った（見た ' + out.length + '通り）', !ng.length, ng.join('／'));
}
await browser.close(); srv.close();
console.log('\n[meisai-haba ' + ENG + (WAZA ? ' --waza' : '') + '] ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
