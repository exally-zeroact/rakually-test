// nencho-honnin-tome.mjs — ★本人のスマホ（meisai.html）で 配偶者「はい」・所得が空なら 申告を送らせない★
//  本物の meisai.html を 実ブラウザで開く。倉庫の口は空に差し替え（保存先は端末の中だけ）・外への通信は全部切る。
//  見る物＝①空・読めない字は 保存0回 ②0なら通って 開き直しても「0」 ③★押した直後に 欄と止めの字が 両方とも画面の中★
//  使い方：node kyuyo/tests/nencho-honnin-tome.mjs [webkit|chromium] [--waza]
//  --waza＝(ア)止めを外す (イ)字を画面の一番下へ出す … どちらも 見分けられなければ 赤
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import * as pw from 'playwright';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENG = process.argv.includes('webkit') ? 'webkit' : 'chromium', WAZA = process.argv.includes('--waza');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const JI = '配偶者の所得を入れてください（無ければ0）';
const GATE = 'if(ND.haiFusoku(declState)){ haiTomeDasu(); return; }';
const PATCH = {
  '': (u, c) => c,
  hazusu: (u, c) => c.replace(GATE, ''),
  shita: (u, c) => c.replace(GATE, "if(ND.haiFusoku(declState)){ haiTomeDasu(); document.querySelector('.nw-tome').remove(); $('nencho-err').textContent=HAI_KARA_JI; return; }"),
  furui: (u, c) => /nencho-declaration\.js$/.test(u) ? c.replace(', haiYomi: haiYomi, haiFusoku: haiFusoku', '') : c,
};
let pass = 0, fail = 0;
const T = (n, ok, m) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + ' — ' + JSON.stringify(m)); } };
const srv = http.createServer((q, s) => {
  const url = new URL(q.url, 'http://x'), m = /^\/(_\w*)(\/.*)$/.exec(url.pathname) || [0, '_', url.pathname], u = decodeURIComponent(m[2]), p = path.join(ROOT, u);
  if (/supa-config|supabase-js/.test(u)) { s.writeHead(200, { 'content-type': 'text/javascript' }); return s.end(''); }
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
  s.end(/\.js$/.test(u) ? PATCH[m[1].slice(1)](u, fs.readFileSync(p, 'utf8')) : fs.readFileSync(p));
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const O = 'http://127.0.0.1:' + srv.address().port, browser = await pw[ENG].launch();

async function hiraku(w, h, patch = '', mae) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
  await c.route('**/*', (r) => r.request().url().startsWith(O) ? r.continue() : r.abort());
  const p = await c.newPage(), U = O + '/_' + patch + '/kyuyo/meisai.html'; await p.goto(U);
  const t = await p.evaluate(async () => {
    const x = await Store.publishMeisai([{ employeeId: 'E1', name: 'a', ym: '2026-06', kind: 'monthly', data: { person: { name: 'a', net: 1 } } }]), l = await Store.listMeisaiPub(), k = x[0].token;
    await Store.meisaiSetPassword(k, l[0].initCode, 'password12'); const v = await Store.meisaiVerifyPassword(k, 'password12');
    if (Store.recordMeisaiConsent) await Store.recordMeisaiConsent(k, { deviceToken: v.deviceToken }); localStorage.setItem('meisai_dev_' + k, v.deviceToken); return k;
  });
  await p.goto(U + '?t=' + t); await p.waitForSelector('#to-nencho, #consent-go', { state: 'visible' });
  if (await p.isVisible('#consent-go')) { await p.click('#consent-go'); await p.waitForSelector('#to-nencho', { state: 'visible' }); }
  await p.evaluate((d) => {
    window.__ok = []; const moto = Store.saveNenchoDecl.bind(Store); Store.saveNenchoDecl = (a, b, y, x) => { window.__ok.push(JSON.parse(JSON.stringify(x))); return moto(a, b, y, x); };
    if (d) { const g = Store.getNenchoDecl.bind(Store); let n = 0; Store.getNenchoDecl = (...a) => n++ ? g(...a) : Promise.resolve({ ok: true, found: true, decl: d }); }
  }, mae || null);
  const akeru = async () => { await p.click('#to-nencho'); await p.waitForSelector('#nencho-save', { state: 'visible' }); };
  await akeru();
  const F = '[data-nk="haiShotoku"]', yn = (k, v) => p.click('[data-ynk="' + k + '"] [data-ynv="' + v + '"]');
  const okuru = async () => { const n = await p.evaluate(() => window.__ok.length); await p.click('#nencho-save'); await p.waitForFunction((n) => window.__ok.length > n || document.querySelector('.nw-tome') || document.querySelector('#nencho-err').textContent, n, { timeout: 5000 }); await p.waitForTimeout(150); };
  const mita = () => p.evaluate(() => {
    const q = (s) => document.querySelector(s), f = q('[data-nk="haiShotoku"]'), j = q('.nw-tome'), W = innerWidth, H = innerHeight;
    const naka = (e) => { if (!e) return false; const g = document.createRange(); g.selectNodeContents(e); const r = e.tagName === 'INPUT' ? e.getBoundingClientRect() : g.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= H && r.left >= 0 && r.right <= W; };
    return { ok: window.__ok, ran: f && f.value, ph: f && f.placeholder, aka: !!f && f.classList.contains('tome') && getComputedStyle(f).borderTopColor === 'rgb(192, 57, 43)' && (getComputedStyle(f).outlineStyle === 'none' || getComputedStyle(f).outlineColor === 'rgb(192, 57, 43)'), ji: j ? j.textContent : '', err: q('#nencho-err').textContent, sumi: !q('#nencho-saved').classList.contains('hidden'), ranNaka: naka(f), jiNaka: naka(j),
      /* 貼り付きの見出しに隠れていない・字は欄の真下・押しても ページの幅が増えない */
      ue: (() => { if (!f) return false; const r = f.getBoundingClientRect(), hd = [...document.querySelectorAll('.mhead')].find((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed'); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === f && (!hd || r.top >= hd.getBoundingClientRect().bottom); })(),
      aida: f && j ? j.getBoundingClientRect().top - f.getBoundingClientRect().bottom : null, haba: document.documentElement.scrollWidth };
  });
  return { c, p, F, yn, okuru, mita, akeru };
}
const tomatta = (m) => m.ok.length === 0 && m.ji === JI && m.aka;

if (WAZA) {
  const a = await hiraku(390, 844, 'hazusu'); await a.yn('haiEnabled', 1); await a.okuru(); const m = await a.mita();
  T('--waza 止めを外すと 空のまま 送れてしまう（歯が見分ける）', m.ok.length === 1 && !tomatta(m), m);
  const b = await hiraku(390, 844, 'shita'); await b.yn('haiEnabled', 1); await b.okuru(); const k = await b.mita();
  const err = await b.p.evaluate(() => { const r = document.querySelector('#nencho-err').getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; });
  T('--waza 字を 一番下へ出すと 画面の外（歯が見分ける）', k.err === JI && !k.jiNaka && !err, { k, err });
} else {
  for (const [w, h] of [[280, 568], [280, 653], [320, 568], [390, 844], [440, 956]]) {
    const x = await hiraku(w, h); await x.yn('haiEnabled', 1); const mae = (await x.mita()).haba; await x.okuru(); const m = await x.mita();
    T(w + '×' + h + '：空→送らない・★欄と字が 両方 画面の中・見出しに隠れない・字は欄の真下・幅が増えない★', tomatta(m) && m.ranNaka && m.jiNaka && m.ue && m.aida >= 0 && m.aida <= 24 && m.haba <= mae, { mae, m });
    if (process.env.UTSUSU) await x.p.screenshot({ path: path.join(process.env.UTSUSU, 'tome_' + w + 'x' + h + '.png') });
    await x.p.fill(x.F, '0'); let k = await x.mita(); T(w + '幅：0を打つと 字と赤枠が消える', !k.ji && !k.aka, k);
    await x.okuru(); k = await x.mita(); T(w + '幅：0→1回 送る・中身は 字の0・欄は「0」', k.ok.length === 1 && k.ok[0].haiShotoku === '0' && k.ran === '0' && k.sumi, k);
    await x.p.click('#nencho-back'); await x.akeru(); k = await x.mita(); T(w + '幅：開き直しても「0」', k.ran === '0', k.ran);
    await x.c.close();
  }
  const x = await hiraku(390, 844); await x.yn('haiEnabled', 1); let m = await x.mita();
  T('薄い字に 0が無い', m.ph === '' && m.ran === '', m);
  await x.p.fill(x.F, '48万'); await x.okuru(); m = await x.mita(); T('「48万」→送らない・打った字は残る', tomatta(m) && m.ran === '48万', m);
  await x.p.fill('[data-nk="shokibo"]', '1000'); m = await x.mita(); T('別の欄を打っても 字は残る', tomatta(m), m);
  await x.yn('kinrou', 1); m = await x.mita(); T('別の はい/いいえ で描き直しても 字と赤枠は残る', tomatta(m), m);
  await x.p.click('#nencho-back'); await x.akeru(); m = await x.mita(); T('申告画面を 開き直すと 字も赤枠も無い', !m.ji && !m.aka, m);
  await x.yn('haiEnabled', 1); await x.okuru(); await x.yn('haiEnabled', 0); m = await x.mita(); T('「いいえ」に替えると 字が消える', !m.ji, m);
  await x.okuru(); m = await x.mita(); T('「いいえ」なら 送れる', m.ok.length === 1 && m.ok[0].haiEnabled === false && m.sumi, m);
  await x.yn('haiEnabled', 1); await x.okuru(); m = await x.mita(); T('止めた時 前の「保存しました」が 残らない', m.ok.length === 1 && m.ji === JI && !m.sumi, m);
  await x.p.fill(x.F, '480,000'); await x.okuru(); m = await x.mita(); T('「480,000」→480000 で送る', m.ok.length === 2 && m.ok[1].haiShotoku === 480000 && m.ran === '480,000', m);
  await x.c.close();
  const o = await hiraku(390, 844, '', { haiEnabled: true, haiShotoku: 0 }); m = await o.mita(); T('前の版の申告（数の0）→欄は空', m.ran === '', m);
  await o.okuru(); m = await o.mita(); T('前の版の申告（数の0）→そのままは送らない', tomatta(m), m); await o.c.close();
  const f = await hiraku(390, 844, 'furui'); await f.okuru(); m = await f.mita(); T('部品が古い→送らない・「開き直してください」', m.ok.length === 0 && /画面を開き直してください/.test(m.err), m);
}
await browser.close(); srv.close();
console.log('\n[nencho-honnin-tome ' + ENG + (WAZA ? ' --waza' : '') + '] ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
