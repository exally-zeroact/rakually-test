/* hizuke-ui.mjs — ★明細の「日付」の 列に 打った 字が 消えないか★を 客と 同じ道で 押して 確かめる（Z4・2026-12-26）
 * =============================================================================
 * ★前の 穴★ 会社が「日付」の 列を 足すと、入力欄だけが ln.date に 書き、読む所・保存・紙は ln.extra['日付'] を 見ていた
 *   ＝打った 日付が 保存で 黙って 消えた（「行き先」等の 他の 足した 列は 残る）。
 *
 * 見る事（★期待値は 手で 書いた 字★・対照に「行き先」）
 *   1. 設定で 列を 足す → 打つ → 保存 → 倉庫 → 開き直した 欄 → 紙の その列の マス → 直して 保存 → 倉庫
 *   2. 複製（一覧の 釦）／前回の写し（同じ 相手を 選ぶ）／見積→請求（釦）で 両方 写り、写し元は 変わらない
 *   3. 合計は 日付の 有無で 変わらない（税抜き 1,000→1,100／税込み 1,000→1,000 うち 税 90）
 *
 * 使い方: node seikyu/tests/hizuke-ui.mjs
 *         node seikyu/tests/hizuke-ui.mjs --self-test   （直す前の姿に 戻して 赤が 出るかを見る）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const require_ = createRequire(pathToFileURL(path.join(ROOT, 'package.json')));
let JSDOM;
try { ({ JSDOM } = require_('jsdom')); }
catch { console.log('★jsdom が要ります（npm install）。飛ばせません（SKIPを緑と呼ばない）。'); process.exit(1); }

const SELF = process.argv.includes('--self-test');
let pass = 0, fail = 0, hizukeAka = 0;
const ok = (v, m) => { if (!v) throw new Error(m || 'false'); };
const eq = (a, b, m) => { if (a !== b) throw new Error((m ? m + ': ' : '') + 'ほしい ' + b + ' / 出た ' + a); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** 成り立つまで 待つ（最長 3秒）。成り立たなければ 訳を 言って 赤 */
const matsu = async (f, m) => {
  for (let i = 0; i < 60; i++) { const v = await f(); if (v) return v; await sleep(50); }
  throw new Error(typeof m === 'function' ? m() : m);
};
const MADO = [];
const tojiru = () => { while (MADO.length) { try { MADO.pop().close(); } catch { /* 閉じられなくても 次へ */ } } };
const T = async (n, f) => {
  try { await f(); pass++; console.log('  ✓ ' + n); }
  catch (e) {
    fail++; const m = String(e && e.message);
    if (/^日付：/.test(m)) hizukeAka++;
    console.log('  ✗ ' + n + ' — ' + m);
  } finally { tojiru(); }
};

const FILE = path.join(ROOT, 'seikyu/index.html');
const APP = path.join(ROOT, 'seikyu/js/seikyu-app.js');

/* 窓の 立て方は tpl-kiku-ui.mjs の boot と 同じ（倉庫の 中身を 読む為に sb も 返す） */
async function boot(appSrc, tane) {
  tane = tane || {};
  const html = fs.readFileSync(FILE, 'utf8');
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), {
    runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/seikyu/index.html',
  });
  const win = dom.window, doc = win.document;
  MADO.push(win);
  win.fetch = () => Promise.reject(new Error('no net'));
  win.alert = () => {}; win.confirm = () => true; win.scrollTo = () => {}; win.print = () => {};
  win.URL.createObjectURL = () => 'blob:fake';
  win.open = () => ({ document: { write() {}, close() {} }, focus() {}, print() {}, close() {} });
  const errs = [];
  win.addEventListener('error', (e) => errs.push(String(e.message || e)));
  const src = fs.readFileSync(path.join(ROOT, 'tests/fake-supa.js'), 'utf8');
  const m = { exports: {} };
  new Function('module', 'exports', src)(m, m.exports);
  const orgData = Object.assign({ yago: '合同会社Rakunally', invoiceNo: 'T9000000000009' }, tane.org || {});
  win.__mkSb = () => m.exports.createFakeSupa({
    uid: 'u1',
    tables: {
      pay_org: [{ account_id: 'u1', data: orgData, updated_at: '2026-08-01T00:00:00Z' }],
      pay_partners: [
        { id: 'pt_a', account_id: 'u1', sort: 0, data: Object.assign({ name: 'A株式会社', keisho: '御中' }, tane.ptA || {}), deleted_at: null },
        { id: 'pt_b', account_id: 'u1', sort: 1, data: { name: 'B株式会社', keisho: '御中' }, deleted_at: null },
      ],
      pay_invoices: tane.invoices || [], pay_receipts: [],
      pay_companies: [{ account_id: 'u1', data: {}, updated_at: '2026-08-01T00:00:00Z' }],
    },
    pk: { pay_org: 'account_id', pay_companies: 'account_id' },
    unique: { pay_invoices: [['account_id', 'doc_type', 'no']] },
  });
  const DROP = ['supa-config.js', 'auth.js', 'env-badge.js', 'store.js', 'rakunally-login.js'];
  for (const mm of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    const s = mm[1].split('?')[0], base = s.split('/').pop();
    if (/^https?:/.test(s) || DROP.includes(base)) continue;
    const p = path.resolve(path.dirname(FILE), s);
    if (!fs.existsSync(p)) continue;
    const el = doc.createElement('script');
    el.textContent = (base === 'seikyu-app.js' && appSrc) ? appSrc : fs.readFileSync(p, 'utf8');
    doc.body.appendChild(el);
  }
  await sleep(300);
  ok(win.SeikyuApp, 'seikyu-app.js が動いていない');
  const sb = win.__mkSb();
  await win.SeikyuApp.attach(sb);
  await sleep(250);
  doc.getElementById('b-new').click();
  await sleep(300);
  return { win, doc, errs, sb, S: win.SeikyuApp._state, A: win.SeikyuApp };
}

const tab = async (r, scr) => { r.doc.querySelector('.bn[data-scr="' + scr + '"]').click(); await sleep(200); };
const ji = (r, id) => (r.doc.getElementById(id) || {}).textContent || '';
const err = (r) => ji(r, 'edit-err') + ji(r, 'list-err');

/** 倉庫の 請求書・見積（画面の 手元では なく 倉庫を 読む） */
const souko = async (r) => (await r.sb.from('pay_invoices').select('*')).data;
const soukoNo = async (r, id) => (await souko(r)).find((x) => x.id === id);

/** 設定で 列を 足して 保存する */
async function retsuWoTasu(r) {
  await tab(r, 'scr-set');
  for (const c of ['日付', '行き先']) {
    r.doc.getElementById('col-new').value = c;
    r.doc.getElementById('b-col-add').click();
    await sleep(50);
    eq(ji(r, 'col-err'), '', '列「' + c + '」を 足せない');
  }
  r.doc.getElementById('b-set-save').click();
  await matsu(() => /^保存しました$/.test(ji(r, 'b-set-save')), () => '★設定の 保存が 通っていない★ ' + ji(r, 'set-err'));
}

/** 1行目の 欄（列の 名前で 引く） */
const ran = (r, c) => {
  const e = r.doc.querySelector('#lines-body tr[data-i="0"] td[data-label="' + c + '"] input');
  ok(e, '★入力に「' + c + '」の 欄が 無い★');
  return e;
};
const utsu = (r, e, v) => {
  ok(!e.readOnly && !e.disabled, '★欄に 打てない★');
  e.value = v;
  for (const k of ['input', 'change']) e.dispatchEvent(new r.win.Event(k, { bubbles: true }));
};
const f1 = (r, k) => { const e = r.doc.querySelector('#lines-body tr[data-i="0"] [data-f="' + k + '"]'); ok(e, k + ' の 欄が 無い'); return e; };

async function aite(r, pid) {
  const e = r.doc.getElementById('e-partner');
  e.value = pid; e.dispatchEvent(new r.win.Event('change', { bubbles: true }));
  await sleep(200);
}
async function atarashii(r) {
  await tab(r, 'scr-list');
  r.doc.getElementById('b-new').click();
  await sleep(250);
}
/** 新しい 1通に 相手と 1行を 打つ（日付が null なら 打たない） */
async function uchikomu(r, hizuke) {
  await atarashii(r);
  await aite(r, 'pt_a');
  utsu(r, f1(r, 'name'), '運送代');
  utsu(r, f1(r, 'qty'), '1');
  utsu(r, f1(r, 'price'), '1000');
  if (hizuke !== null) utsu(r, ran(r, '日付'), hizuke);
  utsu(r, ran(r, '行き先'), '松山');
}
async function hozon(r) {
  r.doc.getElementById('b-save').click();
  await matsu(() => r.S.cur && r.S.cur.id && !r.S.dirty, () => '★保存できていない★ ' + err(r));
  await sleep(100);
  const row = await soukoNo(r, r.S.cur.id);
  ok(row, '★倉庫に 1通が 無い★ ' + err(r));
  return row;
}
async function hakkou(r) {
  const id = r.S.cur.id;
  r.doc.getElementById('b-issue').click();
  await matsu(async () => ((await soukoNo(r, id)) || {}).status === 'issued', () => '★発行できない★ ' + err(r));
  await sleep(200);
  return soukoNo(r, id);
}
/** 行の「行き先」→「日付」の 順に 見る（対照が 先＝日付だけが 落ちた 時に それと 分かる） */
function gyo(row, hizuke, doko) {
  eq(row.lines.length, 1, doko + ' の 行の 数');
  const x = row.lines[0].extra || {};
  eq(x['行き先'], '松山', '行き先：' + doko);
  eq(x['日付'], hizuke, '日付：' + doko);
}
const ranNoJi = (r, hizuke, doko) => {
  eq(ran(r, '行き先').value, '松山', '行き先：' + doko);
  eq(ran(r, '日付').value, hizuke, '日付：' + doko);
};
/** 一覧の「修正」で 開き直す */
async function hiraku(r, id) {
  await tab(r, 'scr-list');
  const b = r.doc.querySelector('[data-open="' + id + '"]');
  ok(b, '★一覧に「修正」が 無い★');
  b.click();
  await matsu(() => r.S.cur && r.S.cur.id === id && r.doc.getElementById('scr-edit').classList.contains('active'), '★「修正」で 開かない★');
  await sleep(150);
}
/** 一覧の「確認」の 紙で、明細の 1行目の その列の マスの 字 */
async function kamiNoMasu(r, id, col) {
  await tab(r, 'scr-list');
  const b = r.doc.querySelector('[data-look="' + id + '"]');
  ok(b, '★一覧に「確認」が 無い★');
  b.click();
  await matsu(() => r.A._lookOpenedForTest(), '★「確認」で 紙が 開かない★');
  const d = new r.win.DOMParser().parseFromString(String(r.A._paperHtml() || ''), 'text/html');
  const t = d.querySelector('table.items');
  ok(t, '★紙に 明細の 表が 無い★');
  const i = [...t.querySelectorAll('thead th')].findIndex((x) => x.textContent.trim() === col);
  ok(i >= 0, '★紙に「' + col + '」の 列が 無い★');
  return t.tBodies[0].rows[0].cells[i].textContent.trim();
}
/** 写した 1通を 保存して、写しと 写し元を 見る */
async function utsushiWoMiru(r, moto) {
  ranNoJi(r, '4/3', '写した 直後の 欄');
  ok(r.S.cur.id !== moto.id, '★写しでは なく 写し元が 開いている★');
  const row = await hozon(r);
  ok(row.id !== moto.id, '★写し元に 上書きした★');
  eq(row.doc_type, 'invoice', '写しの 種類');
  gyo(row, '4/3', '写しの 倉庫の 行');
  eq(Number(row.totals.grandTotal), 1100, '写しの 合計');
  /* ★写しの 日付を 直しても 写し元は 動かない★ */
  utsu(r, ran(r, '日付'), '4/5');
  gyo(await hozon(r), '4/5', '直した 写しの 倉庫の 行');
  const ato = await soukoNo(r, moto.id);
  gyo(ato, '4/3', '写し元の 倉庫の 行');
  eq(JSON.stringify(ato.lines), JSON.stringify(moto.lines), '★写し元の 行が 変わった★');
}

async function run(src) {
  await T('打つ→保存→開き直す→紙→直して保存（日付・行き先）', async () => {
    const r = await boot(src);
    await retsuWoTasu(r);
    await uchikomu(r, '4/3');
    const row = await hozon(r);
    gyo(row, '4/3', '倉庫の 行');
    await hiraku(r, row.id);
    ranNoJi(r, '4/3', '開き直した 欄');
    eq(await kamiNoMasu(r, row.id, '行き先'), '松山', '行き先：紙の マス');
    r.doc.getElementById('b-lv-back').click(); await sleep(50);
    eq(await kamiNoMasu(r, row.id, '日付'), '4/3', '日付：紙の マス');
    r.doc.getElementById('b-lv-back').click(); await sleep(50);
    await hiraku(r, row.id);
    utsu(r, ran(r, '日付'), '4/5');
    const row2 = await hozon(r);
    eq(row2.id, row.id, '直した 1通の id');
    gyo(row2, '4/5', '直した 後の 倉庫の 行');
    eq(r.errs.join(' / '), '', '画面の エラー');
  });

  await T('複製（一覧の 釦）で 日付も 行き先も 写る・写し元は そのまま', async () => {
    const r = await boot(src);
    await retsuWoTasu(r);
    await uchikomu(r, '4/3');
    await hozon(r);
    const moto = await hakkou(r);
    await tab(r, 'scr-list');
    const b = r.doc.querySelector('[data-dup="' + moto.id + '"]');
    ok(b, '★一覧に「複製」が 無い★');
    b.click();
    await matsu(() => /そのまま写しました/.test(ji(r, 'edit-ok')), () => '★複製できない★ ' + err(r));
    ok(/入金は 写していません。$/.test(ji(r, 'edit-ok').trim()), '★入金の 断りの 後ろに 説明の 字が 在る★ ' + ji(r, 'edit-ok'));   /* 2027-01-01 司さん「こんな説明いらん」 */
    await sleep(250);
    await utsushiWoMiru(r, moto);
  });

  await T('前回の写し（同じ 相手を 選ぶ）で 日付も 行き先も 写る・写し元は そのまま', async () => {
    const r = await boot(src);
    await retsuWoTasu(r);
    await uchikomu(r, '4/3');
    await hozon(r);
    const moto = await hakkou(r);
    await atarashii(r);
    eq(f1(r, 'name').value, '', '★相手を 選ぶ 前から 行が 入っている★');
    await aite(r, 'pt_a');
    eq(f1(r, 'name').value, '運送代', '★前回の 行が 写っていない★');
    await utsushiWoMiru(r, moto);
  });

  await T('見積→請求（釦）で 日付も 行き先も 写る・見積は そのまま', async () => {
    const r = await boot(src);
    await retsuWoTasu(r);
    await tab(r, 'scr-list');
    r.doc.querySelector('#kind-seg [data-kind="quote"]').click();
    await sleep(200);
    await uchikomu(r, '4/3');
    eq((await hozon(r)).doc_type, 'quote', '作った 紙の 種類');
    const moto = await hakkou(r);
    await hiraku(r, moto.id);
    const b = r.doc.getElementById('b-toinv');
    ok(!b.disabled && b.style.display !== 'none', '★「請求書を作る」が 押せない★ ' + b.textContent);
    b.click();
    await matsu(() => /そのまま写しました/.test(ji(r, 'edit-ok')), () => '★請求書に できない★ ' + err(r));
    await sleep(250);
    await utsushiWoMiru(r, moto);
  });

  /* 1,000円 1つ・10%。税抜き＝1,000＋100＝1,100／税込み＝1,000（うち 税 1,000×10÷110＝90.9→切り捨て 90） */
  for (const [na, mode, gokei, zei] of [['税抜き', 'exclusive', 1100, 100], ['税込み', 'inclusive', 1000, 90]]) {
    await T('合計 ' + na + ' ＝ ' + gokei + '円（税 ' + zei + '円）・日付が 無くても 在っても 同じ', async () => {
      const r = await boot(src);
      await retsuWoTasu(r);
      await uchikomu(r, null);
      const m = r.doc.getElementById('e-taxmode');
      m.value = mode; m.dispatchEvent(new r.win.Event('change', { bubbles: true }));
      await sleep(100);
      const miru = (row, doko) => {
        eq(row.tax_mode, mode, doko + ' 税の 入れ方');
        eq(Number(row.totals.grandTotal), gokei, doko + ' 合計');
        eq(Number(row.totals.taxTotal), zei, doko + ' 消費税');
      };
      const nashi = await hozon(r);
      miru(nashi, '日付なしの');
      gyo(nashi, undefined, '打っていない 行');
      utsu(r, ran(r, '日付'), '4/3');
      const ari = await hozon(r);
      miru(ari, '日付ありの');
      gyo(ari, '4/3', '打った 行');          /* ★日付が 本当に 入った 上での 額か★ */
    });
  }
}

const src = fs.readFileSync(APP, 'utf8');
if (!SELF) {
  console.log('\n[hizuke-ui] 明細の「日付」の 列に 打った 字が 残るか');
  await run(src);
  console.log('\n  合格 ' + pass + ' / 失敗 ' + fail);
  console.log('KEKKA {"passed":' + pass + ',"failed":' + fail + ',"mimiso":0}');
  process.exit(fail ? 1 : 0);
}

const NAOSHI = "(r && r !== 'date') ? ('data-f=\"'", MAE = "r ? ('data-f=\"'";
if (src.split(NAOSHI).length !== 2) {
  console.log('  ★壊す場所が 1つに 決まらない＝この自己診断は古い★ ' + (src.split(NAOSHI).length - 1) + 'か所');
  process.exit(2);
}
console.log('\n[hizuke-ui --self-test] 直しを 外すと 赤に なるか');
await run(src.replace(NAOSHI, () => MAE));
/* ★日付の 訳で 赤に なった 物だけを 数える★（道が 通らない 赤を「見張れている」と 数えない） */
const nige = hizukeAka < 1 ? 1 : 0;
console.log('\n  直しを 外した 時の 赤 … ' + fail + '件（うち 日付の 訳 ' + hizukeAka + '件）');
console.log(nige ? '  ✗ ★空振りです★ 壊しても 日付の 赤が 出ない' : '  ✓ ★壊したら赤になった＝この試験は本当に見張っています★');
console.log('KEKKA {"passed":' + (1 - nige) + ',"failed":' + nige + ',"mimiso":0}');
process.exit(nige);
