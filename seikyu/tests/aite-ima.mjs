/* aite-ima.mjs — ★設定で 足した・消した 取引先が、入力に 戻った その場で「誰に」に 出る★
 * =============================================================================
 * 司さん 2026-12-20（コンサル 経由）「設定から 取引先を 足しても、タスクキルして 開き直さないと
 *   入力の 画面の『誰に』の 選びに 出てこない」
 *   ＝起動で 白紙の 1通が 出来ている 時、下の「入力」タブは その 1通を そのまま 出すので（newInvoice を 通らない）、
 *     e-partner の 選びは 起動の 時の 一覧の まま だった（goScreen('scr-edit') が 選びを 描き直していなかった）。
 *   直し＝goScreen で 入力に 入る たびに aiteYomiNoAto()（選んである 相手は 残す・選びを 開いている 間は 描かない）。
 *
 * 見る物（お客さんと 同じ 道＝下の タブ・設定の「＋ 取引先を追加」・札の「取引先を削除」）:
 *   ① 起動 → 設定で 足す → 入力タブ ＝ 足した 相手が「誰に」に 在る
 *   ② 起動 → 設定で 消す → 入力タブ ＝ 消した 相手が「誰に」に 無い
 *   ③ 打ちかけで A を 選んだ まま 設定で 足す → 入力タブ ＝ 選びは A の まま・足した 相手も 在る・A の 1通が 白紙に ならない
 *      （一覧の 絞り込み・請求の 画面の 選びからも 消える＝消した 後に 一覧の 絞り込みを 描き直していなかった＝同じ 日に 直した）
 *   ④ 足した 後の 一覧の 絞り込み（l-partner）と 請求の 画面（bk-partner）にも 在る
 *   ⑤ 入力で「＋ 新しい相手を作る」の 道は 今まで どおり（作った 相手が 選ばれる）
 *   ⑥ 0社で 始めて 設定で 1社目を 足す → 入力タブ ＝ 選びに 出て「まだ1社もありません」と 作る 欄は 閉じる（taiketsu 12-20 止1）
 *   ⑦ 打ちかけで 選んでいた 相手を 設定で 消す → 入力タブ ＝「削除済み」と 正直に 出て 選ばれた まま（相手が すり替わらない）
 *
 * 使い方: node seikyu/tests/aite-ima.mjs [--self-test]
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
let pass = 0, fail = 0;
const ok = (v, m) => { if (!v) throw new Error(m || 'false'); };
const eq = (a, b, m) => { if (a !== b) throw new Error((m ? m + ': ' : '') + 'ほしい ' + JSON.stringify(b) + ' / 出た ' + JSON.stringify(a)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FILE = path.join(ROOT, 'seikyu/index.html');
const APP = fs.readFileSync(path.join(ROOT, 'seikyu/js/seikyu-app.js'), 'utf8');
const AKETA = [];
function tojiru() { while (AKETA.length) { const w = AKETA.pop(); try { w.close(); } catch (e) { /* 閉じられなくても 進む */ } } }

async function boot(o) {
  o = o || {};
  const html = fs.readFileSync(FILE, 'utf8');
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), {
    runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/seikyu/index.html',
  });
  const win = dom.window, doc = win.document;
  AKETA.push(win);
  const errs = [];
  win.addEventListener('error', (e) => errs.push('window.error: ' + (e.message || e)));
  win.fetch = () => Promise.reject(new Error('no net'));
  win.alert = () => {}; win.confirm = () => true; win.scrollTo = () => {}; win.print = () => {};
  win.URL.createObjectURL = () => 'blob:fake';
  const src = fs.readFileSync(path.join(ROOT, 'tests/fake-supa.js'), 'utf8');
  const m = { exports: {} };
  new Function('module', 'exports', src)(m, m.exports);
  const sb = m.exports.createFakeSupa({
    uid: 'u1',
    tables: {
      pay_org: [{ account_id: 'u1', data: { yago: '合同会社Rakunally', invoiceNo: 'T9000000000009' }, updated_at: '2026-08-01T00:00:00Z' }],
      pay_partners: o.partners || [
        { id: 'pt_a', account_id: 'u1', sort: 0, data: { name: 'A株式会社', honor: '御中' }, deleted_at: null },
        { id: 'pt_b', account_id: 'u1', sort: 1, data: { name: 'B工務店', honor: '様' }, deleted_at: null },
      ],
      pay_invoices: [], pay_receipts: [],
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
    el.textContent = (base === 'seikyu-app.js' && o.app) ? o.app : fs.readFileSync(p, 'utf8');
    doc.body.appendChild(el);
  }
  await sleep(300);
  ok(win.SeikyuApp, 'seikyu-app.js が動いていない');
  await win.SeikyuApp.attach(sb);
  await sleep(300);
  return { win, doc, sb, errs };
}
const tab = async (r, scr) => { const b = r.doc.querySelector('.bn[data-scr="' + scr + '"]'); ok(b, scr + ' の タブが 無い'); b.click(); await sleep(300); };
const names = (r, id) => [...r.doc.getElementById(id).options].map((x) => x.textContent.trim());
async function tasu(r, nm) {
  await tab(r, 'scr-set');
  r.doc.getElementById('pt-add-name').value = nm;
  r.doc.getElementById('b-pt-add').click();
  await sleep(600);
  ok(r.sb._db.pay_partners.some((x) => x.data && x.data.name === nm && !x.deleted_at), '倉庫に ' + nm + ' が 入っていない（足す 道が 動いていない）');
}

async function run(label, o) {
  console.log('\n[' + label + '] ★押す物の一覧（先に書く）★');
  console.log('  ① 足す→入力タブ ② 消す→入力タブ ③ 打ちかけの 選びは 残る ④ 一覧・請求の 選び ⑤ 入力で 作る 道 ⑥ 0社→1社 ⑦ 選んでいた 相手を 消す');
  const T = async (n, f) => {
    try { await f(); pass++; console.log('  ✓ ' + n); } catch (e) { fail++; console.log('  ✗ ' + n + ' — ' + (e && e.message)); }
    tojiru();
  };

  await T('① 起動 → 設定で 足す → 入力タブ ＝ 足した 相手が「誰に」に 在る', async () => {
    const r = await boot(o);
    ok(r.doc.getElementById('scr-edit').classList.contains('active'), '起動で 入力の 画面に 居ない（場面が 作れていない）');
    ok(!names(r, 'e-partner').includes('C商事'), '足す 前から C商事が 在る');
    await tasu(r, 'C商事');
    await tab(r, 'scr-edit');
    ok(names(r, 'e-partner').includes('C商事'), '★足した 相手が「誰に」に 出ない★ ' + names(r, 'e-partner').join('|'));
    eq(r.errs.length, 0, '画面の 転び ' + r.errs.join(' / '));
  });

  await T('② 起動 → 設定で 消す → 入力タブ ＝ 消した 相手が「誰に」に 無い', async () => {
    const r = await boot(o);
    ok(names(r, 'e-partner').includes('B工務店'), '消す 前に B工務店が 無い');
    await tab(r, 'scr-set');
    const c = [...r.doc.querySelectorAll('#pt-cards .pt-co')]
      .find((x) => ((x.querySelector('.pt-co-name') || {}).textContent || '').trim() === 'B工務店');
    ok(c, 'B工務店の 札が 無い');
    c.querySelector('.pt-co-hd').click(); await sleep(30);
    c.querySelector('.pt-co-body [data-pt-del]').click(); await sleep(400);
    ok(r.sb._db.pay_partners.find((x) => x.id === 'pt_b').deleted_at, '倉庫で 消えていない（消す 道が 動いていない）');
    await tab(r, 'scr-edit');
    ok(!names(r, 'e-partner').includes('B工務店'), '★消した 相手が「誰に」に 残る★ ' + names(r, 'e-partner').join('|'));
    await tab(r, 'scr-list');
    ok(!names(r, 'l-partner').includes('B工務店'), '★消した 相手が 一覧の 絞り込みに 残る★ ' + names(r, 'l-partner').join('|'));
    await tab(r, 'scr-bill');
    ok(!names(r, 'bk-partner').includes('B工務店'), '★消した 相手が 請求の 画面の 選びに 残る★ ' + names(r, 'bk-partner').join('|'));
  });

  await T('③ 打ちかけで A を 選んだ まま 設定で 足す → 入力タブ ＝ A の まま・足した 相手も 在る・打ちかけが 残る', async () => {
    const r = await boot(o);
    const sel = r.doc.getElementById('e-partner');
    sel.value = 'pt_a'; sel.dispatchEvent(new r.win.Event('change', { bubbles: true })); await sleep(200);
    r.doc.getElementById('e-subject').value = '12月の打ちかけ'; r.doc.getElementById('e-subject').dispatchEvent(new r.win.Event('input', { bubbles: true }));
    await sleep(100);
    await tasu(r, 'C商事');
    await tab(r, 'scr-edit');
    eq(r.doc.getElementById('e-partner').value, 'pt_a', '★選んでいた 相手が 変わった★');
    ok(names(r, 'e-partner').includes('C商事'), '★足した 相手が「誰に」に 出ない★');
    eq(r.doc.getElementById('e-subject').value, '12月の打ちかけ', '★打ちかけの 件名が 消えた★');
  });

  await T('④ 足した 後の 一覧の 絞り込み・請求の 画面の 選びにも 在る', async () => {
    const r = await boot(o);
    await tasu(r, 'C商事');
    await tab(r, 'scr-list');
    ok(names(r, 'l-partner').includes('C商事'), '★一覧の 絞り込みに 出ない★ ' + names(r, 'l-partner').join('|'));
    await tab(r, 'scr-bill');
    const bk = r.doc.getElementById('bk-partner');
    ok(bk, '請求の 画面の 選びが 無い');
    ok(names(r, 'bk-partner').includes('C商事'), '★請求の 画面の 選びに 出ない★ ' + names(r, 'bk-partner').join('|'));
  });

  await T('⑤ 入力で「＋ 新しい相手を作る」の 道は 今まで どおり（作った 相手が 選ばれる）', async () => {
    const r = await boot(o);
    const sel = r.doc.getElementById('e-partner');
    sel.value = '__new__'; sel.dispatchEvent(new r.win.Event('change', { bubbles: true })); await sleep(200);
    const inp = r.doc.querySelector('#pt-new input');
    ok(inp, '作る 欄が 開かない');
    inp.value = 'D設備';
    const btn = r.doc.querySelector('#pt-new button');
    ok(btn, '作る 釦が 無い');
    btn.click(); await sleep(600);
    const d = r.sb._db.pay_partners.find((x) => x.data && x.data.name === 'D設備');
    ok(d, '倉庫に D設備が 入っていない');
    eq(r.doc.getElementById('e-partner').value, d.id, '作った 相手が 選ばれていない');
  });

  await T('⑥ 0社で 始めて 設定で 1社目を 足す → 入力タブ ＝ 選びに 出て 0社の 注意書きと 作る 欄は 閉じる', async () => {
    const r = await boot(Object.assign({}, o, { partners: [] }));
    const shown = (id) => { const e = r.doc.getElementById(id); return !!e && e.style.display !== 'none'; };
    ok(shown('e-partner-hint') && /まだ1社も/.test(r.doc.getElementById('e-partner-hint').textContent), '0社の 注意書きが 起動で 出ていない（場面が 作れていない）');
    ok(shown('pt-new'), '0社なのに 作る 欄が 開いていない（場面が 作れていない）');
    await tasu(r, 'C商事');
    await tab(r, 'scr-edit');
    ok(names(r, 'e-partner').includes('C商事'), '★足した 相手が「誰に」に 出ない★');
    ok(!shown('e-partner-hint'), '★1社 在るのに「まだ1社もありません」が 残る★');
    ok(!shown('pt-new'), '★1社 在るのに 作る 欄が 開いたまま★');
  });

  await T('⑦ 打ちかけで 選んでいた 相手を 設定で 消す → 入力タブ ＝「削除済み」で 選ばれた まま', async () => {
    const r = await boot(o);
    const sel = r.doc.getElementById('e-partner');
    sel.value = 'pt_b'; sel.dispatchEvent(new r.win.Event('change', { bubbles: true })); await sleep(200);
    await tab(r, 'scr-set');
    const c = [...r.doc.querySelectorAll('#pt-cards .pt-co')]
      .find((x) => ((x.querySelector('.pt-co-name') || {}).textContent || '').trim() === 'B工務店');
    ok(c, 'B工務店の 札が 無い');
    c.querySelector('.pt-co-hd').click(); await sleep(30);
    c.querySelector('.pt-co-body [data-pt-del]').click(); await sleep(400);
    await tab(r, 'scr-edit');
    const el = r.doc.getElementById('e-partner');
    eq(el.value, 'pt_b', '★選んでいた 相手が すり替わった★');
    ok(/削除済み/.test(el.options[el.selectedIndex].textContent), '★消した 相手を「削除済み」と 出していない★ ' + el.options[el.selectedIndex].textContent);
  });
}

if (SELF) {
  const CALL = "if (id === 'scr-edit') { aiteYomiNoAto(); kamiIma(); fitPreview(); }";
  const HINT = '      aiteSelectWoKaku();\n      aiteHintWoKaku();\n';
  const DEL = "        try { drawListPartners(); } catch (e) { /* 一覧が 無い 画面でも 止めない */ }\n        box('pt-list-ok', '「' + nm + '」を取引先から削除しました";
  ok(APP.includes(CALL), '★直しの 行が 見つからない（自己確認が 空回り する）★');
  const cases = [
    ['入力に 入る 時に 選びを 描き直さない', { app: APP.replace(CALL, "if (id === 'scr-edit') { kamiIma(); fitPreview(); }") }],
    ['入力に 入る 時に 0社の 注意書きと 作る 欄を 描き直さない', { app: APP.replace(HINT, '      aiteSelectWoKaku();\n') }],
    ['消した 後に 一覧の 絞り込みを 描き直さない', { app: APP.replace(DEL, "        box('pt-list-ok', '「' + nm + '」を取引先から削除しました") }],
  ];
  ok(APP.includes(HINT), '★入る 時の 注意書きの 描き直しの 行が 見つからない★');
  ok(APP.includes(DEL), '★消した 後の 描き直しの 行が 見つからない★');
  let red = 0;
  for (const [nm, oo] of cases) {
    const p0 = pass, f0 = fail;
    await run('壊す: ' + nm, oo);
    if (fail > f0) red++;
    pass = p0; fail = f0;
  }
  console.log('\n壊した ' + cases.length + '通り のうち 赤 ' + red);
  console.log('KEKKA {"passed":' + red + ',"failed":' + (cases.length - red) + ',"mimiso":0}');
  process.exit(red === cases.length ? 0 : 1);
}
await run('今の 作り', {});
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
