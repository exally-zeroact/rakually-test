/* mikire-zen.mjs — ★細いスマホ（280・320・横向き）で 見切れ 0★（ホーム・請求書・給与）
 * =============================================================================
 * ★なぜ（2026-12-07 司さん「見切れはどんなサイズのスマホでも」）★
 *   280〜440px と 横向きを 2つの ブラウザで 全画面 数えたら 75件 出た（12-08 MIKIRE-ALL）。
 *   直した 所が ★黙って 戻らない★ように、★直した 所を 名前で 開いて★ 数え直す。
 *   （全部の 押し回しは 重いので repo に 置かない＝ここは ★直した 所の 名簿★だけ）
 *
 * ★数える物（どれか 1つでも 在れば 赤）★
 *   はみ出し（頁が 横に 動く）／画面の 外に 出た 物／字が 箱で 切れる（… を 含む）／
 *   見本の字（placeholder）が 欄より 長い／短い 値が 欄で 切れる／選ぶ欄の 字が 切れる／
 *   欄の 中が 16px 未満／ボタンの 字が はみ出す・2行に 割れる／1字ずつ 縦に 割れる
 * ★数えない 物（決めて 許す・訳つき）★
 *   ・横に 動かす 表の 中＝請求書の 明細（.lines-scroll）・給与の 台帳（#view-cho）＝★表は 縮めず 横に 動かす★ と 決めた 所
 *   ・長い 名前の …＝★title に 全部の 名前が 在る 時だけ★（請求書の 一覧 .iv-name）
 *   ・中に 部品（<span class="kugiri"> や <wbr>）を 持つ ボタン＝★決めた 所で 2行に 折る★ 長い 文の ボタン
 *
 * ★字体は 2つの 形で 測る（12-17）★ 字体（Noto Sans JP・DM Mono）は display=optional＝客の 端末で ★届いた 形 と 届かない 形の どちらも 出る★。
 *   前は どちらで 測るかが 走りごとに 揺れた（同じ 木で 赤3→赤9）。⇒ ［字体あり］（CSS の optional を block に 替えて 届くまで 待つ）と
 *   ［字体なし］（fonts.gstatic.com を 断る）を ★毎回 両方★ 数える。字体が 届かなかった［字体あり］は 未測定。
 * ★段（--bu）★ 押す前の 網の 1段 180秒に 収める為に 4つに 分ける
 *   1＝ログインの 札（ホーム・請求書・給与）／2＝給与の 中／3＝請求書の 中／4＝ホームの 中
 * ★書かない★＝倉庫へ 書く 通信は 全部 その場で 偽の 返事（試験の 倉庫は ログインと 読むだけ）
 * ★未測定★＝playwright が 借りられない・入れない 時（0件＝合格 とは 書かない・exit 2）
 *
 * 使い方: node tests/mikire-zen.mjs --self-test（わざと 切った 見本で 赤に なるか・ci.yml の 段）
 *         node tests/mikire-zen.mjs --bu=1〜4
 */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SELF = process.argv.includes('--self-test');
const BU_KAZU = 4;
const HABA = [{ width: 280, height: 740 }, { width: 320, height: 740 }, { width: 568, height: 320 }];
const LONG = 'ながいなまえのテスト株式会社サンプル商事ホールディングス東日本支店営業部';

/* ★物差し★（ブラウザの 中で 走る）。返す＝[{ k: 種類, t: 字, n: 数 }] */
export function MIRU() {
  const de = document.documentElement, vw = de.clientWidth, out = [];
  const YURUSU_HYO = '.lines-scroll, #view-cho';
  const cv = document.createElement('canvas').getContext('2d');
  const haba = (s, cs) => { cv.font = [cs.fontStyle, cs.fontWeight, cs.fontSize, cs.fontFamily].join(' '); return cv.measureText(s).width + (parseFloat(cs.letterSpacing) || 0) * s.length; };
  const ji = (el) => ((/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) ? (el.placeholder || el.id || '') : el.textContent) || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  const na = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.classList.length ? '.' + Array.from(el.classList).slice(0, 2).join('.') : '');
  const nuke = (k, el, n) => out.push({ k, t: ji(el), n, s: na(el) + (el.parentElement ? ' < ' + na(el.parentElement) : '') });
  const jibun = (el) => Array.from(el.childNodes).filter((x) => x.nodeType === 3).map((x) => x.textContent).join('').trim();
  for (const el of document.querySelectorAll('body *')) {
    if (/^(SCRIPT|STYLE)$/.test(el.tagName)) continue;
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    const cs = getComputedStyle(el); if (cs.visibility !== 'visible' || cs.display === 'none') continue;
    if (el.closest(YURUSU_HYO)) continue;
    /* 画面の 外（自分で 横に 動く 箱の 中は 除く） */
    if ((r.right > vw + 1 || r.left < -1) && (jibun(el) || /^(BUTTON|INPUT|SELECT|A)$/.test(el.tagName))) {
      let a = el.parentElement, kiru = false;
      while (a && a !== document.body) { const ac = getComputedStyle(a); if (/auto|scroll|hidden|clip/.test(ac.overflowX)) { kiru = true; break; } a = a.parentElement; }
      if (!kiru) nuke('画面の外', el, 'L' + Math.round(r.left) + ' R' + Math.round(r.right) + ' 幅' + vw);
    }
    /* 字が 箱で 切れる（… を 含む）。★title に 全部 在る 時だけ 許す★ */
    const t = jibun(el);
    if (t && !/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(el.tagName)) {
      const kakusu = /hidden|clip/.test(cs.overflowX) || cs.textOverflow === 'ellipsis';
      if (kakusu && el.scrollWidth > el.clientWidth + 1 && !(el.title && el.title.trim() === el.textContent.trim())) nuke('字が切れる', el, el.clientWidth + '<' + el.scrollWidth);
    }
    /* 1字ずつ 縦に 割れる */
    if (!el.children.length) { const tt = (el.textContent || '').trim(), f = parseFloat(cs.fontSize) || 12;
      if (tt.length >= 2 && r.width < f * 1.6 - 1e-9 && r.height > f * 2.4 + 1e-9) nuke('縦に割れる', el, Math.round(r.width) + 'x' + Math.round(r.height)); }
    /* 欄 */
    if ((el.tagName === 'INPUT' && /^(text|email|password|search|tel|url|number|)$/.test(el.type)) || el.tagName === 'TEXTAREA') {
      const naka = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      if (el.placeholder && haba(el.placeholder, cs) > naka + 1) nuke('見本の字', el, Math.round(naka) + '<' + Math.round(haba(el.placeholder, cs)));
      if (el.tagName === 'INPUT' && el.value && el.value.length <= 12 && el.type !== 'password' && haba(el.value, cs) > naka + 1) nuke('値が切れる', el, el.value);
      if (naka < 16) nuke('欄が潰れる', el, Math.round(naka));
    }
    /* ★透明に して 札（.sel-show＝字を 折り返して 見せる）の 上に 重ねた 選ぶ欄は 札の 方を 数える★（給与の 銀行・12-08）。札が 無い 透明は 今まで通り 数える */
    const fudaAri = el.tagName === 'SELECT' && parseFloat(cs.opacity) === 0 && el.parentElement && Array.from(el.parentElement.children).some((x) => x !== el && x.classList.contains('sel-show') && x.getBoundingClientRect().width >= 1);
    if (el.tagName === 'SELECT' && !fudaAri && el.selectedIndex >= 0 && el.options[el.selectedIndex]) {
      const naka = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0), s = el.options[el.selectedIndex].text;
      if (haba(s, cs) > naka + 1 + (cs.appearance === 'none' ? 0 : -18)) nuke('選ぶ字が切れる', el, s.slice(0, 14));
    }
    /* ボタン */
    if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button') {
      if (el.tagName === 'BUTTON' && el.scrollWidth > el.clientWidth + 1) nuke('ボタンの字がはみ出す', el, el.clientWidth + '<' + el.scrollWidth);
      else if (el.textContent.trim()) { const rg = document.createRange(); rg.selectNodeContents(el); const tr = rg.getBoundingClientRect();
        if (tr.width && (tr.right > r.right + 1 || tr.left < r.left - 1)) nuke('ボタンの字がはみ出す', el, 'R' + Math.round(tr.right) + '>' + Math.round(r.right)); }
      const tt = (el.textContent || '').trim();
      if (!el.children.length && tt.length >= 2) {
        const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 14) * 1.4;
        const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
        if (r.height > pad + lh * 1.9) nuke('ボタンが2行に割れる', el, Math.round(r.width) + 'x' + Math.round(r.height));
      }
    }
  }
  const over = de.scrollWidth - de.clientWidth;
  if (over > 1) out.push({ k: 'はみ出し', t: 'html', n: over + 'px' });
  return out;
}

/* ★ci.yml の 段★＝--self-test 1回・--bu=1〜4 が 1回ずつ・--bu 無し 0・|| と if: と continue-on-error 無し */
export function ciNoDan(yml) {
  const ng = [], kazu = {}; let self = 0;
  const L = String(yml).split(/\r?\n/);
  L.forEach((l, i) => {
    if (!/mikire-zen\.mjs/.test(l)) return;
    const naka = l.replace(/(^|\s)#.*$/, '');
    if (!/mikire-zen\.mjs/.test(naka)) return;
    if (!/^\s*(-\s+)?run:\s*node /.test(naka)) { ng.push((i + 1) + '行目 run: node で 走らせていない'); return; }
    if (/\|\||;|\becho\b/.test(naka)) ng.push((i + 1) + '行目 || ; echo が 在る');
    for (let j = i + 1; j < L.length && !/^\s*-\s/.test(L[j]); j++) if (/^\s*(if:|continue-on-error)/.test(L[j])) ng.push((i + 1) + '行目の 段に if:／continue-on-error');
    for (let j = i - 1; j >= 0 && j > i - 3; j--) { if (/^\s*-\s/.test(L[j]) && /^\s*-\s+(if:|continue-on-error)/.test(L[j])) ng.push((i + 1) + '行目の 段に if:'); if (/^\s*-\s/.test(L[j])) break; }
    let hakaru = 0;
    for (const seg of naka.split(/&&/)) {
      if (!/mikire-zen\.mjs/.test(seg)) continue;
      if (/--self-test/.test(seg)) { self++; continue; }
      hakaru++; const m = /--bu=(\d+)/.exec(seg); const k = m ? m[1] : '無し'; kazu[k] = (kazu[k] || 0) + 1;
    }
    if (hakaru > 1) ng.push((i + 1) + '行目に 測る 走りが ' + hakaru + '本（180秒に 当たる）');
  });
  for (let i = 1; i <= BU_KAZU; i++) if (kazu[i] !== 1) ng.push('--bu=' + i + ' が ' + (kazu[i] || 0) + '回');
  if (kazu['無し']) ng.push('--bu 無しの 走りが ' + kazu['無し'] + '回');
  Object.keys(kazu).filter((k) => k !== '無し' && !(+k >= 1 && +k <= BU_KAZU)).forEach((k) => ng.push('名簿に 無い --bu=' + k));
  if (self !== 1) ng.push('--self-test の 走りが ' + self + '回');
  return ng;
}

let BU = null;
if (!SELF) {
  const a = process.argv.filter((x) => /^-+bu/i.test(x));
  const m = a.length === 1 && /^--bu=([1-9])$/.exec(a[0]);
  if (!m || +m[1] > BU_KAZU) { console.error('★--bu=1〜' + BU_KAZU + ' を 1つ 付けてください（' + (a.join(' ') || '無し') + '）＝何も 走らせずに 止めます★'); process.exit(1); }
  BU = +m[1];
}

let borrow, pwLaunch;
try { ({ borrow, launch: pwLaunch } = await import('../scripts/_borrow-playwright.mjs')); }
catch (e) { console.log('🟡 ★未測定★ playwright を 借りる 道具が 読めない … ' + (e && e.message)); process.exit(2); }

if (SELF) {
  console.log('\n[mikire-zen] ★自己確認★');
  let ng = 0;
  const say = (nm, good) => { if (!good) ng++; console.log('  ' + (good ? '✓' : '✗') + ' ' + nm + (good ? '' : '  ★思っていたのと 違う★')); };
  const yml = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  const ciNg = ciNoDan(yml);
  say('★ci.yml に --self-test 1回・--bu=1〜' + BU_KAZU + ' が 1回ずつ★' + (ciNg.length ? '（' + ciNg.join('／') + '）' : ''), ciNg.length === 0);
  const R4 = 'run: node tests/mikire-zen.mjs --bu=4';
  for (const [na, y] of [['段4を 消す', yml.replace(R4, 'run: node -e 0')], ['|| true', yml.replace(R4, R4 + ' || true')], ['self-test を 消す', yml.replace('node tests/mikire-zen.mjs --self-test && ', '')], ['--bu 無しで 全部', yml.replace(R4, 'run: node tests/mikire-zen.mjs')]]) {
    say('★わざと 壊した ci.yml（' + na + '）は 捕まる★', y !== yml && ciNoDan(y).length > 0);
  }
  const wk = await borrow('mikire-zen', 'webkit');
  if (!wk) { console.log('🟡 ★未測定★ playwright を 借りられない'); process.exit(2); }
  const b = await pwLaunch('mikire-zen', wk);
  const pg = await (await b.newContext({ viewport: { width: 280, height: 600 } })).newPage();
  const S = '<style>body{margin:0;font:14px sans-serif}</style>';
  const MIHON = [
    ['字が切れる', '<span style="display:inline-block;width:40px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">山田 太郎さん</span>', true],
    ['字が切れる（title に 全部 在れば 許す）', '<span title="山田 太郎さん" style="display:inline-block;width:40px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">山田 太郎さん</span>', false],
    ['見本の字', '<input style="width:80px;font-size:16px" placeholder="パスワード（6文字以上）">', true],
    ['値が切れる', '<input style="width:40px;font-size:16px" value="特別賞与">', true],
    ['欄が潰れる', '<input style="width:20px;padding:0 6px;font-size:16px">', true],
    ['選ぶ字が切れる', '<select style="width:90px;font-size:16px;-webkit-appearance:none;appearance:none"><option>総合振込（ふつうはこちら）</option></select>', true],
    ['選ぶ字が切れる（透明でも 札が 無ければ 赤）', '<div style="position:relative;width:90px"><select style="width:90px;font-size:16px;opacity:0;-webkit-appearance:none;appearance:none"><option>選んでいません（CR+LFで作ります）</option></select></div>', true],
    ['折り返す 札を 重ねた 選ぶ欄は 許す', '<div style="position:relative;width:120px"><span class="sel-show" style="display:block;font-size:16px">選んでいません（CR+LFで作ります）</span><select style="position:absolute;inset:0;width:100%;height:100%;opacity:0;font-size:16px"><option>選んでいません（CR+LFで作ります）</option></select></div>', false],
    ['ボタンが2行に割れる', '<button style="width:50px;font-size:14px;line-height:17px;padding:4px">ログアウト</button>', true],
    ['縦に割れる', '<div style="display:flex;width:60px"><b style="flex:1">ながい見出し</b><small style="width:13px;font-size:10px">使う人</small></div>', true],
    ['はみ出し', '<div style="width:283px;height:10px"></div>', true],
    ['画面の外', '<div style="position:relative"><button style="position:absolute;left:250px;width:60px">保存</button></div>', true],
    ['横に 動かす 表（.lines-scroll）は 許す', '<div class="lines-scroll" style="overflow-x:auto;width:260px"><div style="width:600px"><input style="width:590px" placeholder="品名"></div></div>', false],
    ['決めた 所で 折る ボタン（中に 部品）は 許す', '<button style="width:120px;font-size:14px">この賞与を確定<span style="display:inline-block">（年調・台帳に反映）</span></button>', false],
    ['何も 無い 頁', '<p>ふつうの 字</p><button style="padding:8px 12px">保存</button>', false],
  ];
  for (const [na, html, aka] of MIHON) {
    await pg.setContent(S + html); const r = await pg.evaluate(MIRU);
    const k = na.replace(/（.*$/, '');
    const hit = aka ? r.some((x) => x.k === k) : r.length === 0;
    say((aka ? '★わざと 切った「' + na + '」は 赤★' : '「' + na + '」は 0') + '（' + (r.map((x) => x.k + ' ' + x.n).join('／') || '0件') + '）', hit);
  }
  await b.close();
  if (ng) { console.log('\n★自己確認 ' + ng + '件 おかしい★'); process.exit(1); }
  console.log('  ★' + (5 + MIHON.length) + '通り ぜんぶ 思った通り★');
  process.exit(0);
}

/* ── ここから 実ブラウザ ── */
const { hairu, toziru, osu, kagiAru } = await import('./_hairu.mjs');
if (!(await kagiAru(ROOT))) { console.log('  — ★この repo（本番）には 試験の 鍵が 無いので ここでは 測れません★（テスト線で 測っています）'); process.exit(0); }
const wk = await borrow('mikire-zen', 'webkit');
if (!wk) { console.log('🟡 ★未測定★ playwright を 借りられない（0件＝合格 とは 書かない）'); process.exit(2); }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const srv = http.createServer((rq, rs) => {
  let p = path.join(ROOT, decodeURIComponent(rq.url.split('?')[0]));
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!fs.existsSync(p)) { rs.writeHead(404); rs.end('x'); return; }
  rs.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
  /* ［字体あり］＝optional のままだと 100ms で 諦めて 揺れる＝block に 替えて 必ず 届いた 形を 測る */
  if (JI === 'ari' && /fonts-google\.css$/.test(p)) { rs.end(fs.readFileSync(p, 'utf8').replace(/font-display:\s*optional/g, 'font-display: block')); return; }
  rs.end(fs.readFileSync(p));
});
await new Promise((r) => srv.listen(0, r));
const ORIGIN = 'http://localhost:' + srv.address().port;
const b = await pwLaunch('mikire-zen', wk);
let JI = 'ari';
const JI_NA = { ari: '［字体あり］', nashi: '［字体なし］' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let akai = 0, mihakari = 0, mita = 0;

async function atarashii() {
  const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, serviceWorkers: 'block' });
  /* ★倉庫へ 書かない★＝読む（GET）・ログイン・get_ の 関数 以外は その場で 偽の 返事 */
  await ctx.route('**/*', async (route) => {
    const rq = route.request(), u = rq.url(), m = rq.method();
    if (JI === 'nashi' && /^https:\/\/fonts\.gstatic\.com\//.test(u)) return route.abort();
    if (u.startsWith(ORIGIN) || m === 'GET' || m === 'HEAD' || m === 'OPTIONS' || /\/auth\/v1\/token/.test(u) || /\/rest\/v1\/rpc\/get_/.test(u)) return route.continue();
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': rq.headers()['origin'] || '*', 'access-control-allow-credentials': 'true', 'content-type': 'application/json' }, body: '[]' });
  });
  await ctx.addInitScript(() => { window.print = () => {}; window.open = () => null; });
  const pg = await ctx.newPage(); pg.on('dialog', (d) => d.dismiss().catch(() => {}));
  return pg;
}
async function hakaru(pg, na0, haba = HABA) {
  const na = JI_NA[JI] + na0;
  await pg.evaluate(() => document.fonts.ready);
  /* ★「例」の字の分を 先に 読ませてから 確かめる★（12-17 ログインの 札は「例」が 無く 分けた字体の その分が 読まれず 未測定2 だった）。
     読めなければ 字体の 口に 届いていない＝未測定 のまま */
  if (JI === 'ari') await pg.evaluate(() => document.fonts.load('16px "Noto Sans JP"', '例').catch(() => null));
  if (JI === 'ari' && !(await pg.evaluate(() => document.fonts.check('16px "Noto Sans JP"', '例')))) { console.log('  🟡 ' + na + ' … ★未測定★（字体が 届かない）'); mihakari++; return; }
  for (const vp of haba) {
    await pg.setViewportSize(vp); await pg.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); await sleep(80);
    const r = await pg.evaluate(MIRU); mita++;
    const nm = vp.width + (vp.height < 400 ? 'x' + vp.height + '（横）' : '');
    if (r.length) { akai++; console.log('  ✗ ' + na + ' 幅' + nm + ' … ' + r.length + '件'); r.slice(0, 6).forEach((x) => console.log('       ★' + x.k + '★ 「' + x.t + '」 ' + x.n + '  ' + (x.s || ''))); }
    else console.log('  ✓ ' + na + ' 幅' + nm);
  }
  await pg.setViewportSize({ width: 360, height: 740 });
}
async function oshite(pg, sel, na) {
  const ok = await pg.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; e.click(); return true; }, sel);
  if (!ok) { console.log('  🟡 ' + na + ' … ★未測定★（' + sel + ' が 無い）'); mihakari++; }
  await sleep(500); return ok;
}
async function jiDeOsu(pg, sel, re, na) {
  const ok = await pg.evaluate(([s, r]) => { const e = Array.from(document.querySelectorAll(s)).find((x) => new RegExp(r).test(x.textContent) && x.getClientRects().length); if (!e) return false; e.click(); return true; }, [sel, re]);
  if (!ok) { console.log('  🟡 ' + na + ' … ★未測定★（「' + re + '」の ' + sel + ' が 無い）'); mihakari++; }
  await sleep(500); return ok;
}
async function haitta(pg, url, matsu, na) {
  const h = await hairu(pg, ORIGIN + url, matsu); await toziru(pg);
  const ok = await pg.evaluate(() => { const e = document.getElementById('loginEmail'); return !(e && e.offsetParent); });
  if (!h.haitta || !ok) { console.log('  🟡 ' + na + ' … ★未測定★（入れなかった）'); mihakari++; return false; }
  await sleep(800); await toziru(pg); return true;
}
/* 長い 名前を 入れる（見せるだけ・保存しない）。title が 元の 名前なら title も 替える */
async function nagaiNamae(pg, sel) {
  return pg.evaluate(([s, L]) => { let n = 0; document.querySelectorAll(s).forEach((e) => { if (e.title && e.title === e.textContent) e.title = L; e.textContent = L; n++; }); return n; }, [sel, LONG]);
}

for (const ji of ['ari', 'nashi']) {
JI = ji; console.log('\n  ── ' + JI_NA[JI] + ' ──');
if (BU === 1) {
  for (const [na, url] of [['ホーム', '/index.html'], ['請求書', '/seikyu/index.html'], ['給与', '/kyuyo/index.html']]) {
    const pg = await atarashii();
    await pg.goto(ORIGIN + url, { waitUntil: 'domcontentloaded' });
    try { await pg.waitForSelector('#loginPass', { state: 'visible', timeout: 20000 }); }
    catch (e) { console.log('  🟡 ' + na + ' ログインの 札 … ★未測定★（出なかった）'); mihakari++; await pg.close(); continue; }
    await sleep(400); await hakaru(pg, na + ' ログインの 札');
    await pg.close();
    /* ★再設定の 札の 3つの 知らせ（PWRESET-HITO）★＝メールの リンクの 形（偽の 券）で 開く。/auth/v1/user だけ 偽の 返事。出なければ 赤 */
    for (const [ji3, sel, moji] of [['つながらない', '#loginResetErr', 'つながりませんでした。'], ['変えられない', '#loginErr', 'このリンクでは変えられませんでした。'], ['まだ分からない', '#loginResetErr', '変わったか、まだ分かりません。']]) {
      const p3 = await atarashii(), n3 = na + ' 再設定「' + ji3 + '」';
      const hito = '00000000-0000-4000-8000-00000000000a', b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), ima = Math.floor(Date.now() / 1000);
      const ken = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: hito, exp: ima + 3600, iat: ima, role: 'authenticated' }) + '.c2ln';
      await p3.route(/\/auth\/v1\/user/, (route) => {
        const rq = route.request();
        if (rq.method() === 'OPTIONS') return route.continue();
        if (ji3 === 'つながらない') return route.abort();
        if (rq.method() === 'PUT') return undefined;   /* 返事が 来ない まま */
        return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify({ id: hito, aud: 'authenticated', role: 'authenticated', email: 'link@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }) });
      });
      /* 30秒 待って 出る 字は、その 待ちだけ 縮める */
      await p3.addInitScript(() => { const s = window.setTimeout; window.setTimeout = function (f, ms, ...a) { return s.call(window, f, ms === 30000 ? 300 : ms, ...a); }; });
      let deta = false;
      try {
        await p3.goto(ORIGIN + url + '?pwreset=1#access_token=' + ken + '&expires_at=' + (ima + 3600) + '&expires_in=3600&refresh_token=r&token_type=bearer&type=recovery', { waitUntil: 'domcontentloaded' });
        await p3.waitForSelector('#loginNew', { state: 'visible', timeout: 20000 });
        if (ji3 !== 'つながらない') {
          await p3.waitForFunction(() => Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k)), null, { timeout: 10000 });
          /* 別の タブで 別の 人が 入った 形＝しまって ある 券の 人を 替える */
          if (ji3 === '変えられない') await p3.evaluate(() => { const k = Object.keys(localStorage).find((x) => /^sb-.+-auth-token$/.test(x)), s = JSON.parse(localStorage.getItem(k)); s.user.id = '00000000-0000-4000-8000-00000000000b'; localStorage.setItem(k, JSON.stringify(s)); });
          await p3.fill('#loginNew', 'abcdef12'); await p3.click('#btnSetPass');
        }
        await p3.waitForFunction(([s, m]) => { const e = document.querySelector(s); return !!(e && e.getClientRects().length && e.textContent.startsWith(m)); }, [sel, moji], { timeout: 10000 });
        deta = true;
      } catch (e) { console.log('  ✗ ' + JI_NA[JI] + n3 + ' … ★知らせが 出ない★ ' + String((e && e.message) || e).split('\n')[0].slice(0, 90)); akai++; }
      if (deta) await hakaru(p3, n3, [...HABA, { width: 360, height: 740 }, { width: 390, height: 740 }, { width: 440, height: 740 }]);
      await p3.close();
    }
  }
}
if (BU === 2) {
  const pg = await atarashii();
  if (await haitta(pg, '/kyuyo/index.html', '.bn[data-scr="scr-list"]', '給与')) {
    const tab = async (s) => { const o = await osu(pg, '.bn[data-scr="' + s + '"]'); if (!o.oseta) { console.log('  🟡 給与 ' + s + ' … ★未測定★（押せない）'); mihakari++; } await sleep(600); await toziru(pg); return o.oseta; };
    if (await tab('scr-input')) {
      await hakaru(pg, '給与 入力（頭の帯・名前の行）');
      if (await oshite(pg, '.ic-detail', '給与 詳細 ▾')) await hakaru(pg, '給与 入力 詳細 ▾ の 行');
      if (await nagaiNamae(pg, '#input-list .acc-nm')) await hakaru(pg, '給与 入力 長い 名前');
      if (await oshite(pg, '.imode[data-imode="bonus"]', '給与 賞与')) {
        await toziru(pg);
        const ok = await pg.evaluate(() => { const i = document.querySelector('[data-bsaddl]'); if (!i) return false; i.value = '特別賞与'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; });
        if (ok) await oshite(pg, '[data-bsadd]', '給与 ＋支給');
        await hakaru(pg, '給与 賞与 ＋支給 の 行');
        await oshite(pg, '.imode[data-imode="monthly"]', '給与 月次');
      }
    }
    if (await tab('scr-list')) {
      await hakaru(pg, '給与 一覧（4つの 切り替え）');
      if (await jiDeOsu(pg, '.seg-b', '^集計$', '給与 集計')) await hakaru(pg, '給与 集計');
      if (await jiDeOsu(pg, '.seg-b', '^年末調整$', '給与 年末調整')) {
        await hakaru(pg, '給与 年末調整');
        /* 12-25 名前の 横の 釦「年調の申告入力 ▾」が 2行に 割れた。倉庫に 居る 人の 名前の 長さに 頼らず ここで 長くして 測る */
        if (await nagaiNamae(pg, '#view-nen div:has(> [data-ntoggle]) > b')) await hakaru(pg, '給与 年末調整 長い 名前', [280, 320, 360, 390, 440].map((width) => ({ width, height: 740 })));
        else { console.log('  🟡 給与 年末調整 長い 名前 … ★未測定★（人の 札が 無い）'); mihakari++; }
      }
    }
    if (await tab('scr-print')) await hakaru(pg, '給与 印刷（月を 選ぶ）');
    if (await tab('scr-furikomi')) {
      await hakaru(pg, '給与 振込');
      if (await oshite(pg, '#furi-fold', '給与 振込 取り込めなかった時 ▾')) await hakaru(pg, '給与 振込 取り込めなかった時');
    }
    if (await tab('scr-settings')) await hakaru(pg, '給与 設定（支給日）');
    /* ★別の 人に 替わった 幕（KYUYO-HITO）★＝ホームと 同じ 合図（もう1枚の タブから BroadcastChannel）。長い 方の 字（送りが 落ちた 後の 1文つき）で 測る */
    const tab2 = await pg.context().newPage(); await tab2.goto(ORIGIN + '/js/auth.js');
    const aizu = await tab2.evaluate(() => {
      const k = Object.keys(localStorage).find((x) => /^sb-.+-auth-token$/.test(x)); if (!k) return false;
      const s = JSON.parse(localStorage.getItem(k)); s.user = Object.assign({}, s.user, { id: '00000000-0000-4000-8000-00000000000b', email: 'betsu@example.com' });
      new BroadcastChannel(k).postMessage({ event: 'SIGNED_IN', session: s }); return true;
    });
    const deta = aizu && await pg.waitForFunction(() => { const m = document.getElementById('hito-maku'), h = document.getElementById('hito-hiraku'); return !!(m && h && h.getClientRects().length && /別の メールで/.test(m.textContent)); }, null, { timeout: 10000 }).then(() => true, () => false);
    if (deta) {
      await pg.evaluate(() => { const d = document.querySelector('#hito-maku > div'); if (!/送っている途中/.test(d.textContent)) d.textContent += '送っている途中でした。前のメールで入り直して、確定と Web公開を見直してください。'; });
      await hakaru(pg, '給与 別の 人の 幕', [...HABA, { width: 360, height: 740 }, { width: 390, height: 740 }, { width: 440, height: 740 }]);
    } else { console.log('  ✗ ' + JI_NA[JI] + '給与 別の 人の 幕 … ★幕が 出ない★' + (aizu ? '' : '（ログインの 券が 無い）')); akai++; }
    await tab2.close();
  }
  await pg.close();
}
if (BU === 3) {
  const pg = await atarashii();
  if (await haitta(pg, '/seikyu/index.html', '.bn[data-scr]', '請求書')) {
    const tab = async (s) => { const o = await osu(pg, '.bn[data-scr="' + s + '"]'); if (!o.oseta) { console.log('  🟡 請求書 ' + s + ' … ★未測定★（押せない）'); mihakari++; } await sleep(600); await toziru(pg); return o.oseta; };
    if (await tab('scr-set')) {
      await hakaru(pg, '請求書 設定 取引先');
      if (await nagaiNamae(pg, '.pt-co-name, .pt-co-sub')) await hakaru(pg, '請求書 設定 取引先 長い 名前');
      if (await oshite(pg, '.pt-co-hd', '請求書 取引先を 開く')) await hakaru(pg, '請求書 取引先の 中（この取引先の紙・紙の細かい設定）');
      if (await oshite(pg, '#b-pt-tpl-open', '請求書 取引先の 紙を 変える')) await hakaru(pg, '請求書 取引先の 紙を 選ぶ 部品');
      if (await oshite(pg, '.set-seg-b[data-setseg="jisha"]', '請求書 自社情報')) await hakaru(pg, '請求書 自社情報（口座）');
      if (await oshite(pg, '.set-seg-b[data-setseg="tpl"]', '請求書 テンプレート')) {
        await pg.evaluate(() => document.querySelectorAll('#scr-set details').forEach((d) => { d.open = true; }));
        await sleep(300); await hakaru(pg, '請求書 テンプレート（番号の形・締めの並び・消費税の一言）');
      }
    }
    if (await tab('scr-list')) {
      await hakaru(pg, '請求書 一覧');
      if (await nagaiNamae(pg, '.iv-name')) await hakaru(pg, '請求書 一覧 長い 名前');
      /* ★入金の かぶせ★（12-21 SLIM-BC＝入金は 入力から 一覧の カードの［入金］へ 移した） */
      if (await oshite(pg, '#list-body [data-pay]', '請求書 一覧の［入金］')) { await hakaru(pg, '請求書 入金（かぶせ）'); await oshite(pg, '#b-pay-back', '請求書 入金を 閉じる'); }
    }
    if (await tab('scr-edit')) {
      await pg.evaluate(() => { const i = document.querySelector('#lines-body td.l-c-name input'); if (i) i.value = '室外機オーバーホール'; });
      await hakaru(pg, '請求書 入力（明細の 品名）');
    }
  }
  await pg.close();
}
if (BU === 4) {
  const pg = await atarashii();
  if (await haitta(pg, '/index.html', '.bn-i[data-go]', 'ホーム')) {
    await hakaru(pg, 'ホーム');
    if (await oshite(pg, '.tile[data-go="scr-data"], .bn-i[data-go="scr-data"]', 'ホーム 共有データ')) {
      await hakaru(pg, 'ホーム 共有データ 会社');
      if (await oshite(pg, '.tab[data-tab="pt"]', 'ホーム 取引先') && await oshite(pg, '#pt-add', 'ホーム 取引先を追加')) await hakaru(pg, 'ホーム 取引先の 欄');
    }
    /* ★別の 人に 替わった 幕（HOME-HITO）★＝もう1枚の タブから supabase の 合図（BroadcastChannel）で 別の id の 人を 届ける＝onAuthStateChange を 通る 本物の 道。出なければ 赤 */
    const tab2 = await pg.context().newPage(); await tab2.goto(ORIGIN + '/js/auth.js');
    const aizu = await tab2.evaluate(() => {
      const k = Object.keys(localStorage).find((x) => /^sb-.+-auth-token$/.test(x)); if (!k) return false;
      const s = JSON.parse(localStorage.getItem(k)); s.user = Object.assign({}, s.user, { id: '00000000-0000-4000-8000-00000000000b', email: 'betsu@example.com' });
      new BroadcastChannel(k).postMessage({ event: 'SIGNED_IN', session: s }); return true;
    });
    const deta = aizu && await pg.waitForFunction(() => { const m = document.getElementById('hito-maku'), h = document.getElementById('hito-hiraku'); return !!(m && h && h.getClientRects().length && /別の メールで/.test(m.textContent)); }, null, { timeout: 10000 }).then(() => true, () => false);
    if (deta) await hakaru(pg, 'ホーム 別の 人の 幕', [...HABA, { width: 360, height: 740 }, { width: 390, height: 740 }, { width: 440, height: 740 }]);
    else { console.log('  ✗ ' + JI_NA[JI] + 'ホーム 別の 人の 幕 … ★幕が 出ない★' + (aizu ? '' : '（ログインの 券が 無い）')); akai++; }
    await tab2.close();
  }
  await pg.close();
}

}
await b.close(); srv.close();
console.log('\n  段 ' + BU + ' ／ 見た ' + mita + '通り ／ ★赤 ' + akai + '★ ／ 🟡未測定 ' + mihakari);
if (mita === 0) { console.log('  ✗ ★見た 通りが 0＝何も 測って いない★'); akai++; }
/* 未測定は 字で 出す（sumaho-haba と 同じ 扱い＝赤には しない）。見た 通りが 0 は 赤 */
process.exit(akai ? 1 : 0);
