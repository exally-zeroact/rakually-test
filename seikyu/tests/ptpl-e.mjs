/* ptpl-e.mjs — ★取引先ごとの 紙の 様式を 会社の設定と 同じ 部品で 選ぶ★（TPL-AITE・2026-12-26 司さん
 *   「この会社を変えるの所は同じようにやってない」）
 * =============================================================================
 * 本物の seikyu-app.js・seikyu-store.js・suite-data.js を jsdom で 動かし、客と 同じ 釦を 押す。
 * 倉庫は tests/fake-supa.js（返事を 遅らせる・落とす・返さないは t.kaku／t.yomu で 決める）。
 * ★期待は 手書き★（様式の 名も 24通りの id も ここに 書く＝アプリの 関数で 期待を 作らない）。
 *
 * 使い方: node seikyu/tests/ptpl-e.mjs [--self-test]
 * ★名が ptpl-e の 訳★＝前の「様式を 絵で 選ぶ」試験の 後継ぎ（絵の 並びは 消した）。CI の 段を 1つも 減らさずに 中身を 入れ替えた。
 */
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let JSDOM; try { ({ JSDOM } = await import('jsdom')); }
catch { console.log('★jsdom が要ります（npm install）。飛ばせません（SKIPを緑と呼ばない）。'); process.exit(1); }
const SELF = process.argv.includes('--self-test');
const ok = (c, m) => { if (!c) throw new Error(m || 'false'); };
const eq = (a, b, m) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error((m || '') + ' … 期待 ' + y + ' / 実際 ' + x); };
const nemuru = (ms) => new Promise((r) => setTimeout(r, ms));
v8.setFlagsFromString('--expose-gc');
const GC = (() => { try { return vm.runInNewContext('gc'); } catch { return () => {}; } })();
const MADO = [];
const tojiru = () => { while (MADO.length) { try { MADO.pop().close(); } catch { /* 次へ */ } } GC(); };

const FILE = path.join(ROOT, 'seikyu/index.html');
const HTML = fs.readFileSync(FILE, 'utf8');
/* ★24通り（型・No.・備考・控除 → 倉庫に 入る 名）★＝手書き */
const NIJUSHI = [
  ['hin', 1, 0, 0, 'std1'], ['hin', 1, 1, 0, 'std1memo'], ['hin', 1, 0, 1, 'k-hin-1-0-1'], ['hin', 1, 1, 1, 'k-hin-1-1-1'],
  ['hin', 0, 0, 0, 'k-hin-0-0-0'], ['hin', 0, 1, 0, 'k-hin-0-1-0'], ['hin', 0, 0, 1, 'k-hin-0-0-1'], ['hin', 0, 1, 1, 'k-hin-0-1-1'],
  ['kou', 1, 0, 0, 'k-kou-1-0-0'], ['kou', 1, 1, 0, 'k-kou-1-1-0'], ['kou', 1, 0, 1, 'k-kou-1-0-1'], ['kou', 1, 1, 1, 'k-kou-1-1-1'],
  ['kou', 0, 0, 0, 'genbanashi'], ['kou', 0, 1, 0, 'genba'], ['kou', 0, 0, 1, 'k-kou-0-0-1'], ['kou', 0, 1, 1, 'koujomemo'],
  ['kin', 1, 0, 0, 'k-kin-1-0-0'], ['kin', 1, 1, 0, 'k-kin-1-1-0'], ['kin', 1, 0, 1, 'k-kin-1-0-1'], ['kin', 1, 1, 1, 'k-kin-1-1-1'],
  ['kin', 0, 0, 0, 'k-kin-0-0-0'], ['kin', 0, 1, 0, 'k-kin-0-1-0'], ['kin', 0, 0, 1, 'koujo'], ['kin', 0, 1, 1, 'k-kin-0-1-1'],
];
const NA_KIN = '項目・金額だけ';               /* k-kin-0-0-0 の 名 */
const NA_STD1 = '項目・数量・単価＋No.', NA_GENBA = '項目・数量・単位・金額＋備考';
const BANK = '見本銀行 本店 普通 1234567 ラクナリー\n架空銀行 東支店 普通 7654321 ラクナリー';

let KAE = {};      /* 自分ためし＝{ 'seikyu-app.js': 壊した 本文 } */
async function tateru(o) {
  o = o || {};
  const dom = new JSDOM(HTML.replace(/<script[\s\S]*?<\/script>/g, ''),
    { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/seikyu/index.html' });
  const win = dom.window, doc = win.document;
  MADO.push(win);
  win.fetch = () => Promise.reject(new Error('no net'));
  win.scrollTo = () => {}; win.print = () => {}; win.confirm = () => true; win.scrollBy = () => {};
  win.URL.createObjectURL = () => 'blob:fake';
  const errs = [];
  win.addEventListener('error', (e) => errs.push(String(e.message || e)));
  const m = { exports: {} };
  new Function('module', 'exports', fs.readFileSync(path.join(ROOT, 'tests/fake-supa.js'), 'utf8'))(m, m.exports);
  const sb = m.exports.createFakeSupa({
    uid: 'u1',
    tables: {
      pay_org: [{ account_id: 'u1', data: Object.assign({ yago: '合同会社Rakunally', invoiceNo: 'T9000000000009', bank: BANK }, o.org || { invoiceTemplate: 'std1' }), updated_at: '2026-08-01T00:00:00Z' }],
      pay_partners: [
        { id: 'pA', account_id: 'u1', sort: 0, data: Object.assign({ name: 'A工業', honor: '御中', keisho: '御中' }, o.A || {}), deleted_at: null },
        { id: 'pB', account_id: 'u1', sort: 1, data: Object.assign({ name: 'B商店', honor: '御中', keisho: '御中' }, o.B || {}), deleted_at: null },
      ],
      pay_invoices: o.invoices || [], pay_receipts: [],
      pay_companies: [{ account_id: 'u1', data: {}, updated_at: '2026-08-01T00:00:00Z' }],
    },
    pk: { pay_org: 'account_id', pay_companies: 'account_id' },
    unique: { pay_invoices: [['account_id', 'doc_type', 'no']] },
  });
  sb.auth.getSession = sb.auth.getSession || (() => Promise.resolve({ data: { session: { user: { id: 'u1' } } } }));
  for (const x of HTML.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    const src = x[1].split('?')[0], base = src.split('/').pop();
    if (/^https?:/.test(src) || ['supa-config.js', 'auth.js', 'env-badge.js', 'store.js', 'rakunally-login.js'].includes(base)) continue;
    const p = path.resolve(path.dirname(FILE), src);
    if (!fs.existsSync(p)) continue;
    const el = doc.createElement('script');
    el.textContent = KAE[base] || fs.readFileSync(p, 'utf8');
    doc.body.appendChild(el);
  }
  await nemuru(200);
  const A = win.SeikyuApp;
  ok(A, 'seikyu-app.js が 動いていない');
  await A.attach(sb);
  await nemuru(150);
  const S = A._state, $ = (id) => doc.getElementById(id);
  /* ★倉庫の 返事を 決める★＝kaku（書く前に 呼ぶ・返した 物が 在れば それが 返事）／yomu（読んだ 後に 呼ぶ） */
  const t = { win, doc, A, S, $, sb, errs, kaku: null, yomu: null };
  const sp = S.suite.partners, up = sp.upsert, li = sp.list;
  sp.upsert = (p) => (t.kaku ? Promise.resolve(t.kaku(p)).then((r) => r || up(p)) : up(p));
  sp.list = () => { const f = t.yomu; return li().then((r) => (f ? Promise.resolve(f(r)).then(() => r) : r)); };
  t.kura = (id) => sb._db.pay_partners.find((x) => x.id === id).data;
  t.osu = async (sel, ms) => { const b = typeof sel === 'string' ? doc.querySelector(sel) : sel; ok(b, '★押す 物が 無い★ ' + sel); ok(!b.disabled, '★押せない★ ' + sel); b.click(); await nemuru(ms === undefined ? 15 : ms); };
  t.mieru = (id) => { for (let e = $(id); e && e !== doc.body; e = e.parentElement) if (e.style.display === 'none') return false; return !!$(id); };
  t.settei = () => t.osu('.bn[data-scr="scr-set"]', 40);
  t.fuda = (pid) => t.osu('#pt-cards [data-pt-open="' + pid + '"]');
  t.hiraku = async (pid) => { if ($('s-partner').value !== pid) await t.fuda(pid); if (!t.mieru('s-pt-tpl-box')) await t.osu('#b-pt-tpl-open'); };
  t.kumi = async (k, no, memo, koujo) => {
    for (const s of ['[data-tk-kata="' + k + '"]', '[data-tk-sw="no"][data-v="' + no + '"]', '[data-tk-sw="memo"][data-v="' + memo + '"]', '[data-tk-sw="koujo"][data-v="' + koujo + '"]']) await t.osu('#s-pt-tpl ' + s, 0);
  };
  t.kin = () => t.kumi('kin', 0, 0, 0);                    /* k-kin-0-0-0 */
  t.gyou = () => $('s-pt-tpl-now').textContent;
  t.sub = (pid) => doc.querySelector('.pt-co[data-pt="' + pid + '"] .pt-co-sub').textContent;
  t.err = () => (t.mieru('s-pt-tpl-err') ? $('s-pt-tpl-err').textContent : '');
  t.okj = () => ($('b-pt-tpl-save').textContent === '保存しました' ? '保存しました' : '');   /* 知らせ＝ボタンの 字（2027-01-01） */
  t.te = (pid) => S.partners.find((p) => p.id === pid).data;
  t.nyuryoku = async (pid) => {
    await t.osu('.bn[data-scr="scr-edit"]', 30);
    const e = $('e-partner'); e.value = pid; e.dispatchEvent(new win.Event('change', { bubbles: true })); await nemuru(30);
  };
  return t;
}
const fuda = () => { let akeru; const p = new Promise((r) => { akeru = r; }); return { p, akeru }; };
const HAKKO = (o) => Object.assign({
  id: 'iv1', account_id: 'u1', doc_type: 'invoice', no: '202608-001', partner_id: 'pA', issue_ymd: '2026-08-18', due_ymd: null,
  status: 'issued', tax_mode: 'exclusive', rounding: 'floor', lines: [{ name: '前の工事', qty: '1', unit: '式', price: '10000', amount: '10000', rate: 10 }],
  totals: { grandTotal: 11000 }, snapshot: {}, data: {}, template_id: 'genba', quote_from: null,
  issued_at: '2026-08-18T00:00:00Z', sent_at: null, voided_at: null, updated_at: '2026-08-18T00:00:00Z',
}, o || {});

const BA = [];
const ba = (n, f) => BA.push([n, f]);

ba('①24通り：どの 組を 押しても その名で 手元に 入り、隠した 控えにも 在る／［保存］で 倉庫に 同じ名・k- は 控えも', async () => {
  const t = await tateru(); await t.settei(); await t.hiraku('pA');
  eq([...t.$('s-ptpl').options].map((o) => o.value).sort(), [''].concat(NIJUSHI.map((x) => x[4])).sort(), '★隠した 控えの 選び肢★');
  for (const [k, no, memo, koujo, id] of NIJUSHI) {
    await t.kumi(k, no, memo, koujo);
    eq(t.te('pA').paper.template, id, '★押した 組と 手元★');
    eq(t.$('s-ptpl').value, id, '★隠した 控えが 合って いない★');
    const on = [...t.doc.querySelectorAll('#s-pt-tpl .seg-b.on')].map((b) => b.getAttribute('data-tk-kata') || b.getAttribute('data-tk-sw') + b.getAttribute('data-v'));
    eq(on, [k, 'no' + no, 'memo' + memo, 'koujo' + koujo], '★光る 組★');
    await t.osu('#b-pt-tpl-save');
    const d = t.kura('pA');
    eq(d.paper.template, id, '★倉庫の 様式★');
    eq(d.paperTplK, /^k-/.test(id) ? { id, at: d.paper.templateAt } : null, '★k- の 控え★');
    eq(t.okj(), '保存しました', '★知らせ★');
  }
  eq(t.errs, [], '★画面で 例外★');
});
ba('②会社と 同じ 組でも 押したら id で 持つ／もう 持って いる 組を 押しても 変わらない／知らない id は 無視', async () => {
  const t = await tateru(); await t.settei(); await t.hiraku('pA');
  eq(t.gyou(), NA_STD1 + '（会社と同じ）', '★持たない 相手の 1行★');
  ok(!t.mieru('b-pt-tpl-modosu'), '★持たない 相手に 戻す 釦が 出た★');
  ok(t.$('b-pt-tpl-save').disabled, '★選んで いないのに 保存が 押せる★');
  await t.osu('#s-pt-tpl [data-tk-kata="hin"]');
  eq(t.te('pA').paper.template, 'std1', '★会社と 同じ 組を id で 持たない★');
  const at = t.te('pA').paper.templateAt;
  await t.osu('#s-pt-tpl [data-tk-kata="hin"]');
  eq(t.te('pA').paper.templateAt, at, '★持って いる 組を 押して 時刻が 動いた★');
  t.A._ptTplKaeruForTest('pA', 'zz-shiranai');
  eq([t.te('pA').paper.template, t.te('pA').paper.templateAt], ['std1', at], '★知らない id が 入った★');
});
ba('③端末の 時計が 遅れて いても 時刻は 前より 進む（前＋1ms）', async () => {
  const t = await tateru({ A: { paper: { template: 'genba', templateAt: '2099-01-01T00:00:00.000Z' } } });
  await t.settei(); await t.hiraku('pA'); await t.osu('#s-pt-tpl [data-tk-kata="kin"]');
  eq(t.te('pA').paper.templateAt, '2099-01-01T00:00:00.001Z');
});
ba('④戻す：前回と 同じ 相手（会社は 1度も 保存して いない）＝会社と 同じに なり 前回が 勝たない', async () => {
  const t = await tateru({ org: {}, invoices: [HAKKO()] });
  await t.settei(); await t.hiraku('pA');
  ok(/（前回と同じ）$/.test(t.gyou()), '★前置き：前回と 同じで ない★ ' + t.gyou());
  await t.osu('#b-pt-tpl-modosu');
  ok(/（会社と同じ）（未保存）$/.test(t.gyou()), '★戻して いない★ ' + t.gyou());
  await t.osu('#b-pt-tpl-save');
  const d = t.kura('pA');
  ok(d.paper.templateAt > '2026-08-18T00:00:00Z' && !('template' in d.paper) && d.paperTplK === null, '★倉庫★ ' + JSON.stringify(d));
  await t.settei(); await t.hiraku('pA');
  ok(/（会社と同じ）$/.test(t.gyou()), '★しまった 後に 前回が 勝った★ ' + t.gyou());
});
ba('⑤戻す：k- を しまって ある 相手＝控えも 消えて 会社と 同じ', async () => {
  const at = '2026-10-01T00:00:00.000Z';
  const t = await tateru({ A: { paper: { template: 'k-kin-0-0-0', templateAt: at }, paperTplK: { id: 'k-kin-0-0-0', at } } });
  await t.settei(); await t.hiraku('pA');
  eq(t.gyou(), NA_KIN, '★前置き★');
  await t.osu('#b-pt-tpl-modosu');
  ok(/（会社と同じ）（未保存）$/.test(t.gyou()), '★k- に 戻った★ ' + t.gyou());
  eq(t.sub('pA'), '御中・会社と同じ（未保存）', '★閉じた 札★');
  await t.osu('#b-pt-tpl-save');
  eq([t.kura('pA').paperTplK, 'template' in t.kura('pA').paper], [null, false], '★倉庫★');
  eq(t.sub('pA'), '御中');
});
ba('⑥戻す：発行済みの 1通から 来た＝その 1通も 会社の 紙に なる（白紙に しない）', async () => {
  const t = await tateru({ A: { paper: { template: 'genba', templateAt: '2026-08-01T00:00:00.000Z' } }, invoices: [HAKKO({ snapshot: { templateId: 'genba' } })] });
  await t.osu('[data-open="iv1"]', 60);
  eq((t.S.cur || {}).id, 'iv1', '★前置き：発行済みを 開けて いない★');
  await t.osu('#b-tpl-pt', 100);
  ok(t.mieru('s-pt-tpl-box'), '★部品が 開かない★');
  ok(t.doc.activeElement === t.doc.querySelector('#s-pt-tpl button'), '★最初の 釦に 着かない★');
  await t.osu('#b-pt-tpl-modosu');
  eq(t.S.tplErabi.erabi, true, '★違う 紙に したのに 印が 立たない★');
  await t.osu('.bn[data-scr="scr-edit"]', 60);
  eq([t.S.cur.id, t.S.cur.template_id], ['iv1', 'std1'], '★その 1通に 当たらない★');
});
ba('⑦発行済みから 来て 選び直し 元の 紙へ 戻した＝その 1通に 当てない', async () => {
  const t = await tateru({ A: { paper: { template: 'koujo', templateAt: '2026-08-01T00:00:00.000Z' } }, invoices: [HAKKO({ snapshot: { templateId: 'genba' } })] });
  await t.osu('[data-open="iv1"]', 60);
  await t.osu('#b-tpl-pt', 100);
  await t.osu('#s-pt-tpl [data-tk-kata="kou"]');
  eq(t.S.tplErabi.erabi, true, '★違う 紙★');
  await t.osu('#s-pt-tpl [data-tk-kata="kin"]');
  eq([t.te('pA').paper.template, t.S.tplErabi.erabi], ['koujo', false], '★来た 時と 同じ 紙なのに 印が 残った★');
});
ba('⑧古い 画面の 保存（k- を 落とす）＝k- の まま／古い 画面で 6つを 選んだ＝それが 勝つ／「既定」＝k- に 戻る（受け入れる）', async () => {
  const K = { id: 'k-kin-0-0-0', at: '2026-10-01T00:00:00.000Z' };
  let t = await tateru({ A: { paper: { paperRows: 12 }, paperTplK: K }, B: { paper: { template: 'genba', templateAt: '2026-11-01T00:00:00.000Z' }, paperTplK: K } });
  await t.settei(); await t.fuda('pA');
  eq(t.gyou(), NA_KIN, '★落ちた k- が 戻らない★');
  /* そのまま「この取引先を保存」＝倉庫の 様式も 直る */
  await t.osu('#b-pt-save', 40);
  eq([t.kura('pA').paper.template, t.kura('pA').paper.templateAt, t.kura('pA').paper.paperRows], ['k-kin-0-0-0', K.at, 12], '★保存で 直らない★');
  eq(t.sub('pB'), '御中・' + NA_GENBA, '★古い 画面で 選んだ 6つ★');
  await t.fuda('pB');
  eq(t.$('s-ptpl').value, 'genba', '★古い 画面で 選んだ 6つに k- が 勝った★');
});
ba('⑨［保存］は 様式だけ＝別の 端末が 変えた 口座・住所・聞いた 印・手元の 行数の 打ちかけは 動かない・一覧を 読まない', async () => {
  const t = await tateru({ A: { addr: '前の住所', paper: { paperRows: 10 }, askOk: { honor: true } } });
  await t.settei(); await t.hiraku('pA');
  const d0 = t.kura('pA'); d0.addr = '別の端末の住所'; d0.askOk = { honor: true, addr: true }; d0.paper = { paperRows: 15, banks: ['架空銀行 東支店 普通 7654321 ラクナリー'] };
  const r = t.$('s-prows'); r.value = '20'; r.dispatchEvent(new t.win.Event('change', { bubbles: true }));
  await t.kin();
  let yonda = 0; const li = t.S.store.partners.list; t.S.store.partners.list = () => { yonda++; return li(); };
  await t.osu('#b-pt-tpl-save', 30);
  const d = t.kura('pA');
  eq([d.addr, d.askOk, d.paper.banks, d.paper.paperRows, d.paper.template], ['別の端末の住所', { honor: true, addr: true }, ['架空銀行 東支店 普通 7654321 ラクナリー'], 15, 'k-kin-0-0-0'], '★様式 以外が 動いた★');
  eq(yonda, 0, '★一覧を 読んだ★');
});
ba('⑩口座を 絞る・行数を 触る＝k- が 落ちない（この取引先を保存まで）', async () => {
  const t = await tateru(); await t.settei(); await t.hiraku('pA'); await t.kin();
  const cb = t.doc.querySelector('#s-pbanks input[data-bank="0"]'); cb.checked = false; cb.dispatchEvent(new t.win.Event('change', { bubbles: true }));
  eq(t.te('pA').paper.template, 'k-kin-0-0-0', '★口座を 触ったら 様式が 落ちた★');
  await t.osu('#b-pt-save', 40);
  const d = t.kura('pA');
  eq([d.paper.template, d.paper.banks, d.paperTplK && d.paperTplK.id], ['k-kin-0-0-0', ['架空銀行 東支店 普通 7654321 ラクナリー'], 'k-kin-0-0-0'], '★倉庫★');
  eq([t.gyou(), t.$('pt-err').textContent, /^保存しました$/.test(t.$('b-pt-save').textContent)], [NA_KIN, '', true], '★しまった 後の 字★');
});
ba('⑪敬称を 答えた 直後に 様式を 選んで［保存］＝前の 1本を 待ってから 書く（敬称も 様式も 残る）', async () => {
  const t = await tateru({ A: { honor: '', keisho: '' } }); await t.settei(); await t.hiraku('pA');
  const m = fuda(); let n = 0;
  t.kaku = () => (++n === 1 ? m.p : null);
  const h = t.doc.querySelector('#pt-ask-set [data-pask-pick="honor"][data-v="様"]'); ok(h, '★前置き：敬称を 聞いて いない★');
  await t.osu(h);
  await t.hiraku('pA'); await t.kin();
  await t.osu('#b-pt-tpl-save', 30);
  ok(/（保存中）$/.test(t.gyou()), '★待つ 間★ ' + t.gyou());
  m.akeru(); await nemuru(60);
  eq([t.kura('pA').honor, t.kura('pA').paper.template], ['様', 'k-kin-0-0-0'], '★重なって 片方が 消えた★');
  eq(t.gyou(), NA_KIN);
});
ba('⑫前の 1本が 返らない＝決めた 長さまで 待って 読み書きする', async () => {
  const t = await tateru(); t.S.store.partners.patchMachi = 80;
  let n = 0; t.kaku = () => (++n === 1 ? new Promise(() => {}) : null);
  t.S.store.partners.patch('pA', { person: '山田' });
  await nemuru(20);
  const p = t.S.store.partners.patch('pA', { tel: '1' }); await nemuru(20);
  eq(n, 1, '★待たずに 書いた★');
  eq(await Promise.race([p.then((r) => r.ok), nemuru(400).then(() => '返らない')]), true); eq(t.kura('pA').tel, '1');
});
ba('⑬未保存の まま 一覧が 読み直された＝選びが 残り、名を 出す 4か所の どこも「（未保存）」と 言う', async () => {
  const t = await tateru(); await t.settei(); await t.hiraku('pA'); await t.kin();
  t.$('pt-add-name').value = 'C建設'; await t.osu('#b-pt-add', 80);
  eq(t.S.partners.length, 3, '★前置き：足せて いない★');
  eq((t.te('pA').paper || {}).template, 'k-kin-0-0-0', '★読み直しで 選びが 消えた★');
  eq(t.sub('pA'), '御中・' + NA_KIN + '（未保存）', '★閉じた 札★');
  ok(t.$('s-tpl-pt').textContent.includes('A工業＝「' + NA_KIN + '（未保存）」'), '★会社の 設定の 一覧★ ' + t.$('s-tpl-pt').textContent);
  ok(!t.mieru('s-pt-tpl-box'), '★相手を 替えても 部品が 開いた まま★');
  await t.fuda('pA');
  eq(t.gyou(), NA_KIN + '（未保存）', '★口の 1行★');
  ok(!t.mieru('s-pt-tpl-box') && t.mieru('b-pt-tpl-save') && !t.mieru('b-pt-tpl-modosu'), '★閉じて いても 未保存なら［保存］だけ 出す★');
  eq(t.A.uchikake(), true, '★ログインの 札に 未保存が 出ない★');
  await t.osu('#b-pt-tpl-save');
  eq([t.gyou(), t.sub('pA'), t.A.uchikake()], [NA_KIN, '御中・' + NA_KIN, false], '★済んだ 後★');
});
ba('⑭未保存で 入力へ＝「してあります」と 言わず「選んでいます（未保存）」・紙は 選んだ 様式／済んだら「してあります」', async () => {
  const t = await tateru(); await t.settei(); await t.hiraku('pA'); await t.kin();
  await t.nyuryoku('pA');
  const w = () => t.$('tpl-strip-why').textContent;
  ok(!/してあります/.test(w()) && w().includes('選んでいます（未保存）'), '★' + w());
  eq([t.$('tpl-strip-v').textContent, t.S.cur.template_id], [NA_KIN, 'k-kin-0-0-0'], '★手元に 効いて いない★');
  await t.settei(); await t.hiraku('pA'); await t.osu('#b-pt-tpl-modosu');
  await t.nyuryoku('pA');
  ok(w().includes('会社と同じ（未保存）'), '★戻す 途中★ ' + w());
  await t.settei(); await t.hiraku('pA'); await t.kin();
  const m = fuda(); t.kaku = () => m.p;
  await t.osu('#b-pt-tpl-save'); await t.nyuryoku('pA');
  ok(w().includes('選んでいます（保存中）'), '★' + w());
  m.akeru(); await nemuru(40);
  ok(/この紙に してあります/.test(w()), '★済んだのに 入力の 1行が 変わらない★ ' + w());
});
ba('⑮しまった 後に 倉庫が 古い 値へ 戻った＝次の 読みは 倉庫の まま・「保存しました」を 残さない', async () => {
  const t = await tateru(); await t.settei(); await t.hiraku('pA'); await t.kin(); await t.osu('#b-pt-tpl-save');
  eq(t.okj(), '保存しました', '★前置き★');
  const d = t.kura('pA'); d.paper = { template: 'genba', templateAt: '2026-01-01T00:00:00.000Z' }; d.paperTplK = null;
  await t.osu('#pt-ask-set [data-pask-skip]', 60);
  eq([t.te('pA').paper.template, t.okj()], ['genba', ''], '★倉庫と 違う 紙を 見せ続けた★');
});
ba('⑯済む 前に 出た 読みが 後から 着いた＝選んだ 様式の まま（番号は 出した 時に 振る）', async () => {
  const t = await tateru(); await t.settei(); await t.hiraku('pA'); await t.kin();
  const m = fuda(); const yomi = t.S.suite.partners.list; let nan = 0;
  /* 1本目の 一覧だけ しまう 前の 値で 遅れて 着く（2本目は 着かない＝古い 読みだけを 見る） */
  t.S.store.partners.list = () => (++nan === 1 ? yomi().then((r) => m.p.then(() => r)) : new Promise(() => {}));
  t.$('pt-add-name').value = 'A工業'; await t.osu('#b-pt-add', 20);         /* 足す 前の 読みが 止まって いる */
  await t.osu('#b-pt-tpl-save', 30);
  eq(t.gyou(), NA_KIN, '★前置き：済んで いない★');
  m.akeru(); await nemuru(30);
  eq(nan, 2, '★前置き：古い 読みが まだ 着いて いない★');
  eq(t.te('pA').paper && t.te('pA').paper.template, 'k-kin-0-0-0', '★古い 読みで 選びが 消えた★');
});
ba('⑰A の 返事待ちに B を 開き、A が 失敗＝A の 名で 言う・B は 塞がない・A に 戻ると 訳と［保存］', async () => {
  const t = await tateru(); await t.settei(); await t.hiraku('pA'); await t.kin();
  const m = fuda(); t.kaku = (p) => (p.id === 'pA' ? m.p : null);
  await t.osu('#b-pt-save');
  eq([t.$('b-pt-save').textContent, t.$('pt-err').textContent], ['保存しています', ''], '★送信中が 赤い 枠★');
  ok(t.$('b-pt-save').disabled && t.$('b-pt-tpl-save').disabled && [...t.doc.querySelectorAll('#s-pt-tpl button')].every((b) => b.disabled) && t.$('b-pt-tpl-modosu').disabled, '★送った 相手を 塞いで いない★');
  await t.fuda('pB');
  eq([t.$('b-pt-save').textContent, t.$('pt-err').textContent, t.gyou().includes('未保存'), t.$('b-pt-save').disabled], ['この取引先を保存', '', false, false], '★B に A の 話が 出た／塞がった★');
  await t.fuda('pA'); eq([t.$('b-pt-save').textContent, t.$('pt-err').textContent], ['保存しています', ''], '★戻ると 送信中が 無い★'); await t.fuda('pB');
  await t.osu('#b-pt-tpl-open'); ok([...t.doc.querySelectorAll('#s-pt-tpl button')].every((b) => !b.disabled), '★B の 部品が 押せない★');
  m.akeru({ ok: false, reason: 'TypeError: Failed to fetch' }); await nemuru(30);
  eq(t.$('pt-err').textContent, '「A工業」を 保存できませんでした（つながりません。電波の 良い 所で）。もう一度押してください。', '★どの 相手の 失敗か★');
  eq([t.err(), t.sub('pA'), t.sub('pB')], ['', '御中・' + NA_KIN + '（保存できていません）', '御中'], '★札★');
  await t.fuda('pA');
  eq([t.gyou(), t.err()], [NA_KIN + '（保存できていません）', '保存できませんでした（つながりません。電波の 良い 所で）。もう一度押してください。'], '★A の 1行と 訳★');
  t.kaku = null; await t.osu('#b-pt-tpl-save');
  eq([t.gyou(), t.err(), t.okj(), t.kura('pA').paper.template], [NA_KIN, '', '保存しました', 'k-kin-0-0-0'], '★もう一度★');
});
ba('⑱失敗の 訳が 知らない 英語＝客に 見せない・例外で 落ちても 同じ', async () => {
  const t = await tateru(); await t.settei(); await t.hiraku('pA'); await t.kin();
  t.kaku = () => ({ ok: false, reason: 'duplicate key value violates unique constraint' });
  await t.osu('#b-pt-tpl-save');
  eq(t.err(), '保存できませんでした（理由不明）。もう一度押してください。');
  t.kaku = () => { throw new Error('boom'); };
  await t.osu('#b-pt-tpl-save'); eq(t.err(), '保存できませんでした（理由不明）。もう一度押してください。');
});
ba('⑲返事が 来ない＝決めた 長さで「まだ分かりません」・返事まで 塞いだ まま・遅れて 済めば 済み', async () => {
  const t = await tateru(); t.A._setPtKigenForTest(60); await t.settei(); await t.hiraku('pA'); await t.kin();
  const m = fuda(); t.kaku = () => m.p;
  await t.osu('#b-pt-tpl-save', 100);
  eq([t.err(), t.gyou()], ['保存できたか、まだ分かりません。アプリを閉じて開き直してください。', NA_KIN + '（保存中）']);
  ok(t.$('b-pt-tpl-save').disabled && t.$('b-pt-save').disabled, '★返事の 前に 戻した★');
  t.A._ptTplKaeruForTest('pA', 'std1'); eq(t.te('pA').paper.template, 'k-kin-0-0-0', '★返事待ちに 変わった★');
  eq(t.A.uchikake(), true);
  m.akeru(); await nemuru(40);
  eq([t.err(), t.gyou(), t.okj()], ['', NA_KIN, '保存しました'], '★遅れて 済んだ★');
  const m2 = fuda(); t.kaku = () => m2.p;
  await t.osu('#b-pt-save', 100);
  eq(t.$('pt-err').textContent, '「A工業」を 保存できたか、まだ分かりません。アプリを閉じて開き直してください。', '★この取引先を保存の 無返事★');
  eq(t.$('b-pt-save').textContent, 'この取引先を保存', '★無返事なのに 送信中の 字が 残った★');
  await t.fuda('pB'); eq(t.$('pt-err').textContent, ''); await t.fuda('pA');
  ok(/「A工業」を 保存できたか/.test(t.$('pt-err').textContent), '★戻ると 訳が 無い★');
  m2.akeru(); await nemuru(40);
  eq([t.$('pt-err').textContent, t.$('b-pt-save').textContent], ['', '保存しました']);
});
ba('㉓A と B を 続けて 保存＝片方の 失敗は、もう片方の 成功・失敗の 後も 残る', async () => {
  const dame = { ok: false, reason: 'TypeError: Failed to fetch' };
  const ji = (n) => '「' + n + '」を 保存できませんでした（つながりません。電波の 良い 所で）。もう一度押してください。';
  for (const [saki, a, b] of [['pA', dame, null], ['pB', null, dame], ['pA', dame, dame]]) {
    const t = await tateru(); await t.settei(); await t.hiraku('pA');
    const mA = fuda(), mB = fuda(); t.kaku = (p) => (p.id === 'pA' ? mA.p : mB.p);
    const bNa = t.te('pB').name;
    await t.osu('#b-pt-save'); await t.fuda('pB'); await t.osu('#b-pt-save');
    if (saki === 'pA') { mA.akeru(a); await nemuru(30); mB.akeru(b); } else { mB.akeru(b); await nemuru(30); mA.akeru(a); }
    await nemuru(30);
    eq(t.$('pt-err').textContent, [a && ji('A工業'), b && ji(bNa)].filter(Boolean).join(' '), '★失敗の 知らせが 消えた★');
    await t.fuda('pA'); eq(t.$('pt-err').textContent, '', '★札を 移っても 前の 字が 残る★');
  }
});
ba('⑳貼り付く 下見を 隠すのは 面・相手・部品が 揃う 間だけ／押した 行の 位置を 合わせる', async () => {
  const t = await tateru(); await t.settei();
  const kakure = () => t.$('set-pv-card').style.display === 'none';
  await t.fuda('pA'); eq(kakure(), false, '★開いただけで 隠れた★');
  /* 下見が 在ると 行は 300px 下に 在る 端末 */
  let nagasu = 0; t.win.scrollBy = (x, y) => { nagasu += y; };
  t.$('s-pt-tpl-row').getBoundingClientRect = () => ({ height: 30, top: (kakure() ? 100 : 400) - nagasu });
  await t.osu('#b-pt-tpl-open'); eq([kakure(), nagasu], [true, -300], '★部品を 開いた★');
  await t.osu('#set-seg [data-setseg="tpl"]'); eq(kakure(), false, '★別の 面でも 消えた まま★');
  await t.osu('#set-seg [data-setseg="torihiki"]'); eq(kakure(), true, '★戻った 面★');
  await t.fuda('pB'); eq([kakure(), t.mieru('s-pt-tpl-box')], [false, false], '★相手を 替えた★');
  await t.osu('#b-pt-tpl-open'); await t.osu('#b-pt-tpl-open'); eq(kakure(), false, '★閉じた★');
  await t.osu('#b-pt-tpl-open'); eq(kakure(), true);
  await t.kin();
  await t.osu('.pt-co.open [data-pt-del]', 60);
  eq([kakure(), t.S.partners.length, t.A.uchikake()], [false, 1, false], '★消した 相手の まま★');
});
ba('㉑選ばない 相手の 紙と 額は 1字も 変わらない／選んだ 相手も 額は 同じ', async () => {
  const t = await tateru();
  const kami = async (pid) => {
    t.S.cur = { id: 'v-' + pid, partner_id: pid, no: 'A-1', issue_ymd: '2026-10-05', due_ymd: '2026-11-30', tax_mode: 'exclusive', rounding: 'floor',
      data: { subject: '件名' }, lines: [{ name: '工事', qty: '1', unit: '式', price: '10000', amount: '10000', rate: 10 }], totals: {}, status: 'draft' };
    t.A._go('scr-edit'); t.A._fillEdit(); const r = t.A._recalcForTest(); ok(r && r.ok, '★数え直せない★');
    return { h: t.A._paperHtml(), g: r.grandTotal };
  };
  const b0 = await kami('pB'), a0 = await kami('pA');
  eq([b0.g, a0.g], [11000, 11000], '★前置き：額★'); ok(b0.h.length > 500);
  await t.settei(); await t.hiraku('pA'); await t.kin(); await t.osu('#b-pt-tpl-save');
  const b1 = await kami('pB'), a1 = await kami('pA');
  ok(b1.h === b0.h, '★選ばない 相手の 紙が 変わった★');
  ok(a1.h !== a0.h, '★空振り：選んだ 相手の 紙が 変わらない★');
  eq([b1.g, a1.g], [11000, 11000], '★額が 動いた★');
});
ba('㉒消した 物：訳の文・見える 選び欄・絵の 並び／見出しは「紙の細かい設定」', async () => {
  const t = await tateru(); await t.settei(); await t.fuda('pA');
  ['s-pt-tpl-why', 's-ptpl-e', 's-ptpl-e-why', 's-ptpl-def'].forEach((id) => ok(!t.$(id), '★残った★ ' + id));
  eq(t.$('s-ptpl').style.display, 'none');
  ok([...t.doc.querySelectorAll('#pt-all .flabel')].some((x) => x.textContent === '紙の細かい設定'), '★見出し★');
  ok(!t.mieru('s-pt-tpl-box') && !t.mieru('s-pt-tpl-btns') && t.mieru('s-pt-tpl-row'), '★閉じたら 1行で ない★');
});

/* ★わざと 壊す★＝[名, ファイル, 前, 後, 赤に なる 場面] */
const APP = 'seikyu-app.js', STORE = 'seikyu-store.js', SCOPE = 'seikyu-scope.js';
const KOWASU = [
  ['隠した 控えに k- が 無い', APP, 'var ids = tplZenbuId();', 'var ids = TPL.list().map(function (x) { return x.id; });', '①'],
  ['［保存］が 紙の 決めを 丸ごと 渡す', APP, 'return ptOkuru(pid, function (d) { return ptTplKasane(d, id, at); }, at);', 'return ptOkuru(pid, { paper: partnerPaperFromForm(pid), paperTplK: ptTplK(id, at) }, at);', '⑨'],
  ['戻すで 時刻が 進まない', APP, 'var at = new Date(Math.max(Date.now(), mae > 0 ? mae + 1 : 0)).toISOString();', "var at = id ? new Date().toISOString() : (SCOPE.partnerPaper(p).templateAt || '');", '④'],
  ['時計が 遅れた 端末で 時刻が 戻る', APP, 'Math.max(Date.now(), mae > 0 ? mae + 1 : 0)', 'Date.now()', '③'],
  ['戻すで k- の 控えが 残る', APP, 'return { paper: paper, paperTplK: ptTplK(id, at) };', 'return id ? { paper: paper, paperTplK: ptTplK(id, at) } : { paper: paper };', '⑤'],
  ['読み直しに 重ねない', APP, '      if (!e) return p;\n', '      return p;\n', '⑬'],
  ['済みの 後も 重ねる', APP, "if (e.j === 'sumi' && ban > e.sumiBan) {", 'if (false) {', '⑮'],
  ['番号を 返った 時に 振る', APP, '      ptIreru(ban, live);\n', '      ptIreru(++ptBan, live);\n', '⑯'],
  ['名の 印（未保存）を 外す', APP, "return (e && ptLive(pid) && PT_JO[e.j]) || '';", "return '';", '⑭'],
  ['選び直しの 印を いつも 真に する', APP, 'S.tplErabi.erabi = templateForPartner(pid) !== S.tplErabi.moto;', 'S.tplErabi.erabi = true;', '⑦'],
  ['同じ 相手の 前の 1本を 待たない', STORE, 'if (mae) {', 'if (false) {', '⑪'],
  ['前の 1本を いつまでも 待つ', STORE, 'return matsuMade(mae.owari, api.partners.patchMachi);', 'return mae.owari;', '⑫'],
  ['古い 画面が 落とした k- を 控えから 戻さない', SCOPE, "if (!p.template && k && /^k-/.test(String(k.id || '')))", 'if (false)', '⑧'],
  ['控えが いつも 勝つ', SCOPE, 'if (!p.template && k &&', 'if (k &&', '⑧'],
  ['返事待ちの 相手を 塞がない', APP, "b.disabled = chu; });", 'b.disabled = false; });', '⑰'],
  ['送信中を 赤い 枠に 出す', APP, "    S.ptOkuri[id].zen = true;\n", "    S.ptOkuri[id].zen = true; box('pt-err', '保存しています');\n", '⑰'],
  ['失敗に 相手の 名を 付けない', APP, "ptErrKaku(id, na + 'を 保存できませんでした（'", "ptErrKaku(id, '保存できませんでした（'", '⑰'],
  ['別の 相手の 返事で 前の 失敗を 消す', APP, "box('pt-err', out.join(' '));", "box('pt-err', ji);", '㉓'],
  ['英語の 訳を そのまま 見せる', APP, "ji = '理由不明';", 'ji = ji;', '⑱'],
  ['無返事を 言わない', APP, "jotai('fumei'); if (osoi) osoi(chu);", '', '⑲'],
  ['別の 面でも 下見を 隠した まま', APP, "(S.setSeg || 'torihiki') === 'torihiki' && ", '', '⑳'],
  ['行の 位置を 合わせない', APP, 'if (zure) { try { global.scrollBy(0, zure);', 'if (false) { try { global.scrollBy(0, zure);', '⑳'],
  ['会社と 同じ 組を 押しても 持たない', APP, 'if (SCOPE.partnerPaper(partnerById(pid)).template !== id) ptTplKaeru(pid, id);', 'if (cur !== id) ptTplKaeru(pid, id);', '②'],
];

let pass = 0, fail = 0;
if (!SELF) {
  console.log('\n[ptpl-e] 取引先の 紙を 会社と 同じ 部品で 選ぶ（TPL-AITE）');
  for (const [n, f] of BA) {
    try { await f(); pass++; console.log('  ✓ ' + n); } catch (e) { fail++; console.log('  ✗ ' + n + ' — ' + (e && e.message)); }
    tojiru();
  }
} else {
  console.log('\n[ptpl-e --self-test] わざと 壊すと 狙いの 場面が 赤に なるか');
  const DOKO = { [APP]: 'seikyu/js/' + APP, [STORE]: 'seikyu/js/' + STORE, [SCOPE]: 'seikyu/lib/' + SCOPE };
  for (const [n, f, a, b, mi] of KOWASU) {
    try {
      const src = fs.readFileSync(path.join(ROOT, DOKO[f]), 'utf8').replace(/\r\n/g, '\n');
      ok(src.split(a).length === 2, '★壊す所が 1つ 見つからない★ ' + a);
      const kowa = src.replace(a, () => b); new Function(kowa);
      const [na, fn] = BA.find(([x]) => x.startsWith(mi)); ok(na);
      KAE = { [f]: kowa };
      let aka = '';
      try { await fn(); } catch (e) { aka = (e && e.message) || 'x'; }
      ok(aka, '★壊しても 緑★ ' + mi);
      ok(!/前置き|押す 物が 無い|is not/.test(aka), '★狙いと 違う 所で 赤★ ' + aka);
      pass++; console.log('  ✓ 赤に なる：' + n + '（' + mi + '） … ' + aka.slice(0, 90));
    } catch (e) { fail++; console.log('  ✗ ' + n + ' — ' + (e && e.message)); }
    KAE = {}; tojiru();
  }
}
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
