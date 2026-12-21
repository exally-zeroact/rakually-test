/* seikyu-no-star.mjs — ★画面に「★」を出さない★
 *
 * ★なぜ要るのか★
 *   ★ は ★私たちが自分に向けて書く印★（「ここが大事」を仲間に伝える記号）。
 *   ★客の画面に出す物ではありません。★ 出ていると
 *     ・何かの記号だと思われる（押せるのかと探される）
 *     ・強調が多すぎて ★どれも強調でなくなる★
 *   2026-08-15 指示役が配信を数えて見つけた（HTMLの本文に2件・jsの文にも複数）。
 *
 * ★ソースを読むのではなく「描き終わった画面」から数える★
 *   ソースの grep だと、コメントの ★ まで拾って ★直す所を間違える★。
 *   逆に、js が組み立てて後から差し込む文は grep で拾えない。
 *   だから ★本物の画面を動かして、出来上がった本文だけを見る★。
 *
 * ★開いた画面を全部 溜めて、数えるのは一番 下★
 *   畳み（details）や、発行してから出る箱（入金）は、開かないと本文が無い。
 *   開くたびに溜めておいて、最後にまとめて数える＝★後から開く箱を見落とさない★。
 *
 * ★2026-10-08 堅牢化（odan 横断で 見つけ・taiketsu/kensan 付き）★
 *   穴①＝前は 葉だけ+textContent で ★子要素を持つ親の直の字（<p>★注意<b>x</b></p>）を見落とし★・属性も placeholder/title/aria-label だけ。
 *   直し＝各要素の「直の字」（直下のテキストノードだけ・二重計上しない）を見る＋属性に alt/value を足す（getAttribute＝客の入力を偽赤にしない）。
 *   穴②（実体参照/エスケープ）は 非該当＝描いた画面から読むので ブラウザが復号済。歯も 3本足した（親直字・alt・value＝本物の soakUp を通す load-bearing）。
 *
 * 依存: jsdom。★入っていなければ赤（SKIPを緑と呼ばない）★
 * 使い方: node seikyu/tests/seikyu-no-star.mjs
 *         node seikyu/tests/seikyu-no-star.mjs --self-test
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..', '..');
const require_ = createRequire(path.join(ROOT, 'package.json'));
let JSDOM;
try { ({ JSDOM } = await import('jsdom')); }
catch { console.log('★jsdomが入っていません。この検証は飛ばせません（SKIPを緑と呼ばない）。npm install してください。'); process.exit(1); }
const { createFakeSupa } = require_(path.join(ROOT, 'tests/fake-supa.js'));

let pass = 0, fail = 0;
const T = (n, fn) => { try { fn(); pass++; console.log('  ✓ ' + n); } catch (e) { fail++; console.log('  ✗ ' + n + ' — ' + (e && e.message)); } };
const ok = (v, m) => { if (!v) throw new Error(m || 'false'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 画面に出る印。★ だけでなく、同じ使い方をする記号もまとめて見る */
const MARKS = ['★', '☆', '■', '◆'];
const markRe = new RegExp('[' + MARKS.join('') + ']');

/* ── 本物の画面を読む ── */
const html = fs.readFileSync(path.join(ROOT, 'seikyu/index.html'), 'utf8');
const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1].split('?')[0])
  .filter((s) => !/^https?:/.test(s) && !/supa-config|auth\.js|exally-login/.test(s));
const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', url: 'http://localhost/seikyu/', pretendToBeVisual: true });
const win = dom.window, doc = win.document;
win.fetch = () => Promise.reject(new Error('no net'));
win.confirm = () => true;
win.scrollTo = () => {};
win.print = () => {};
win.open = function () {
  const w = { _html: '', document: { open() {}, write(s) { w._html += s; }, close() {}, readyState: 'complete', title: '' }, addEventListener() {}, focus() {}, print() {} };
  return w;
};
win.URL.createObjectURL = () => 'blob:test';
win.URL.revokeObjectURL = () => {};
win.HTMLAnchorElement.prototype.click = function () {};
for (const src of srcs) {
  const el = doc.createElement('script');
  el.textContent = fs.readFileSync(path.join(ROOT, 'seikyu', src.replace(/^\.\.\//, '../')), 'utf8');
  doc.body.appendChild(el);
}
ok(win.SeikyuApp, 'SeikyuApp が露出していない（読み込みに失敗）');

const sb = createFakeSupa({
  uid: 'u1',
  tables: {
    pay_org: [{ account_id: 'u1', data: { yago: '合同会社ZEROact', invoiceNo: 'T9000000000009' }, updated_at: '2026-08-01T00:00:00Z' }],
    pay_partners: [{ id: 'pt_a', account_id: 'u1', sort: 0, data: { name: '例野工業 株式会社', keisho: '御中' }, deleted_at: null }],
    pay_invoices: [], pay_receipts: [],
    pay_companies: [{ account_id: 'u1', data: {}, updated_at: '2026-08-01T00:00:00Z' }],
  },
  pk: { pay_org: 'account_id', pay_companies: 'account_id' },
  unique: { pay_invoices: [['account_id', 'doc_type', 'no']] },
});
const $ = (id) => doc.getElementById(id);
const setVal = (id, v) => { const e = $(id); e.value = v; e.dispatchEvent(new win.Event('input')); e.dispatchEvent(new win.Event('change')); };
const setLine = (i, k, v) => {
  const tr = doc.querySelectorAll('#lines-body tr')[i]; if (!tr) return;
  const e = tr.querySelector('[data-f="' + k + '"]'); if (!e) return;
  e.value = v; e.dispatchEvent(new win.Event('input')); e.dispatchEvent(new win.Event('change'));
};

await win.SeikyuApp.attach(sb);
await sleep(30);

/* ── 開いた画面を溜める（数えるのは一番 下） ────────────────────
   ★見えている物だけ★を溜める（display:none の箱の中は「まだ画面に出ていない」）。 */
const seen = [];
function shown(el) {
  for (let e = el; e && e !== doc.body; e = e.parentElement) {
    if (e.style && e.style.display === 'none') return false;
    if (e.tagName === 'DETAILS' && !e.open) return false;
  }
  return true;
}
function soakUp(where) {
  /* ★開いている かぶせ（.lv-ov.open＝紙の 確認・入金）も 見る★（12-21 SLIM-BC＝入金の 箱は 画面の 外の かぶせへ 移った＝画面だけ 見ると 見落とす） */
  const roots = ['scr-list', 'scr-edit', 'scr-set'].map((id) => $(id)).filter((el) => el && el.classList.contains('active'))
    .concat([...doc.querySelectorAll('.lv-ov.open')]);
  for (const el of roots) {
    for (const node of el.querySelectorAll('*')) {
      if (!shown(node)) continue;
      /* ★「直の字」だけ見る＝自分の直下のテキストノードを連結（子孫textは含めない）★（2026-10-08 odan/taiketsu）
         前は `if(node.children.length)continue;`＝★子要素を持つ親の直の字を丸ごと見落としていた★
         （例 <p>★注意<b>x</b></p> の「★注意」＝客に見えるのに 葉でないから飛ばしていた）。
         直の字なら ★ は 所有要素で 1回だけ数える＝親子で 二重計上しない。
         ★属性も 葉だけでなく 全要素で読む★（改善・実画面の偽赤0＝taiketsu実測）。 */
      let txt = '';
      for (const c of node.childNodes) if (c.nodeType === 3) txt += c.nodeValue || '';
      txt = txt.trim();
      const ph = node.getAttribute && node.getAttribute('placeholder');
      const ttl = node.getAttribute && node.getAttribute('title');
      const aria = node.getAttribute && node.getAttribute('aria-label');
      /* ★客面の属性に alt/value も足す（姉妹門 kyaku-hoshi と揃える）★。
         ★live の node.value でなく getAttribute★＝客が入力欄に打った生データ（★を含み得る）を
         偽赤にせず、我々が静的に書いた字だけ見る。select の表示値は option の直字で既に拾う＝live不要。
         ※JS が el.value='★' と プロパティ代入した字は ここでは拾えない＝ソース門 kyaku-hoshi が担保。 */
      const alt = node.getAttribute && node.getAttribute('alt');
      const val = node.getAttribute && node.getAttribute('value');
      for (const [kind, t] of [['本文', txt], ['placeholder', ph], ['title', ttl], ['aria-label', aria], ['alt', alt], ['value', val]]) {
        if (t && markRe.test(t)) seen.push({ where, kind, id: node.id || node.className || node.tagName, text: t.slice(0, 90) });
      }
    }
  }
}

/* ── 画面を一通り 開いて回る（畳みも 発行後に出る箱も） ── */
/* ★発行した 1通へ 戻る★（2026-10-23 決め＝保存・発行を 終えた 後の 下の「入力」は 新しい 白紙。
   入金の 箱が 出ている 1通を 見るには 一覧の「修正」から 開く＝お客さんと 同じ道） */
let hakkoId = null;
function hakkoNiModoru() {
  if (win.SeikyuApp._state.cur && win.SeikyuApp._state.cur.id === hakkoId) { doc.querySelector('.bn[data-scr="scr-edit"]').click(); return; }
  doc.querySelector('.bn[data-scr="scr-list"]').click();
  const b = doc.querySelector('[data-open="' + hakkoId + '"]');
  if (!b) throw new Error('★一覧に 発行した 1通の「修正」が 無い★ id=' + hakkoId);
  b.click();
}
/* ★入金の かぶせを 開く★（12-21 SLIM-BC＝入金は 一覧の カードの［入金］から＝お客さんと 同じ道） */
let payMita = false;
function nyukinWoAkeru() {
  doc.querySelector('.bn[data-scr="scr-list"]').click();
  const b = doc.querySelector('[data-pay="' + hakkoId + '"]');
  if (!b) throw new Error('★一覧に 発行した 1通の［入金］が 無い★ id=' + hakkoId);
  b.click();
  if (!$('pay-ov').classList.contains('open')) throw new Error('★［入金］で かぶせが 開かない★');
}
async function walk() {
  // 一覧（請求書／見積書 の両方）
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(20); soakUp('一覧');
  doc.querySelector('#kind-seg [data-kind="quote"]').click(); await sleep(60); soakUp('一覧(見積)');
  doc.querySelector('#kind-seg [data-kind="invoice"]').click(); await sleep(60); soakUp('一覧(請求)');

  // 入力（下書き）＝畳みも全部 開く
  $('b-new').click(); await sleep(30);
  for (const d of doc.querySelectorAll('#scr-edit details')) d.open = true;
  await sleep(20); soakUp('入力(下書き)');

  // 中身を入れて 合計・控除・注意書きを出す
  setVal('e-partner', 'pt_a'); await sleep(60);
  /* ★2026-09-09「前回と同じで作りますか？」の 箱は 消した★（司さん「いらない」）
     ＝聞かずに 引き継ぐので、押す物も 箱も もう 無い。
     引き継いだ事は 入力の 知らせ（edit-ok）に 1行 出る＝そこを 見る。 */
  await sleep(40); soakUp('入力(前回から引き継いだ)');
  setVal('e-issue', '2026-07-21'); await sleep(40);
  setLine(0, 'name', '工事代金'); setLine(0, 'qty', '140'); setLine(0, 'price', '1900');
  await sleep(60); soakUp('入力(合計あり)');

  // 控除（空＝赤／埋める）
  $('b-ded-add').click(); await sleep(40); soakUp('入力(控除が空＝赤)');
  const dn = doc.querySelector('[data-dn="0"]'), da = doc.querySelector('[data-da="0"]');
  dn.value = '弁当代'; dn.dispatchEvent(new win.Event('input'));
  da.value = '11340'; da.dispatchEvent(new win.Event('input'));
  await sleep(60); soakUp('入力(控除あり)');

  // 端数を寄せる形（税込入力）＝その説明も画面に出る
  setVal('e-taxmode', 'inclusive'); await sleep(40);
  setLine(0, 'qty', ''); setLine(0, 'price', ''); setLine(0, 'amount', '1005');
  $('b-addline').click(); await sleep(20); setLine(1, 'name', 'b'); setLine(1, 'amount', '1005');
  $('b-addline').click(); await sleep(20); setLine(2, 'name', 'c'); setLine(2, 'amount', '1005');
  await sleep(80); soakUp('入力(端数を寄せた)');
  setVal('e-taxmode', 'exclusive'); await sleep(40);

  // 発行 → 入金の箱・出来る事の畳み
  $('b-issue').click(); await sleep(120);
  hakkoId = win.SeikyuApp._state.cur && win.SeikyuApp._state.cur.id;   /* 発行した 1通（自己確認で 一覧の「修正」から 戻る為） */
  for (const d of doc.querySelectorAll('#scr-edit details')) d.open = true;
  await sleep(20); soakUp('入力(発行済み)');
  nyukinWoAkeru(); await sleep(40); soakUp('入金(かぶせ)');
  setVal('pay-ymd', '2026-08-31'); setVal('pay-amt', '1000'); await sleep(20);
  $('b-pay-add').click(); await sleep(120); soakUp('入金(入金あり)');
  payMita = $('pay-ov').classList.contains('open') && win.getComputedStyle($('pay-card')).display !== 'none';
  $('b-pay-back').click(); await sleep(20);

  // 設定（3つの箱ぜんぶ）
  doc.querySelector('.bn[data-scr="scr-set"]').click(); await sleep(60);
  for (const d of doc.querySelectorAll('#scr-set details')) d.open = true;
  await sleep(20); soakUp('設定');
  setVal('s-partner', 'pt_a'); await sleep(40); soakUp('設定(取引先を選んだ)');
}

/* ── self-test：わざと1つ戻して赤になるか ── */
if (process.argv.includes('--self-test')) {
  console.log('\n[seikyu-no-star --self-test] わざと1つ戻すと赤になるか');
  let sp = 0, sf = 0;
  const S = (n, fn) => { try { fn(); sp++; console.log('  ✓ ' + n); } catch (e) { sf++; console.log('  ✗ ' + n + ' — ' + (e && e.message)); } };

  await walk();
  const before = seen.length;
  S('★まず 今の画面に印が0件（ここが0でないと 下の自己確認が意味を持たない）', () => {
    if (before !== 0) throw new Error('印が ' + before + '件 残っている: ' + seen.map((x) => x.text).join(' / '));
  });

  S('★画面に ★ を1つ戻すと 見つかる（見つからなければ この見張りは空振り）', () => {
    hakkoNiModoru();
    const el = $('ded-why');
    if (!el) throw new Error('戻す先の文が無い');
    el.textContent = '★ここが大事★';
    seen.length = 0;
    soakUp('自己確認');
    if (!seen.length) throw new Error('★戻した印を見つけられない★');
    el.textContent = 'もどした';
  });

  S('★placeholder の中の印も見つける（本文だけ見ていたら見落とす）', () => {
    /* ★今 見えている欄で試す★（畳んで隠れている欄で試すと、
       見落としても「隠れているから0件」で緑になる＝自己確認が空振りになる） */
    nyukinWoAkeru();
    const el = $('pay-memo');
    if (!el || win.getComputedStyle($('pay-card')).display === 'none') throw new Error('見えている欄が無い（発行まで進んでいない）');
    const keep = el.getAttribute('placeholder');
    el.setAttribute('placeholder', '例：★手数料 差引後★');
    seen.length = 0;
    soakUp('自己確認');
    const hit = seen.filter((x) => x.kind === 'placeholder');
    el.setAttribute('placeholder', keep);
    if (!hit.length) throw new Error('★placeholder の印を見落とす★');
  });

  S('★畳みの中（開いていない details）は「まだ画面に出ていない」と数える', () => {
    hakkoNiModoru();                  // ★入力の 画面へ 戻る★（前の 確認は 入金の かぶせの 上で 終わる）
    /* ★12-22 SLIM-A で 入力の 画面の 畳み（out-box）は 外した★＝畳みを 自分で 1つ 置いて 確かめる（数える 仕組み そのものを 見る） */
    const d = doc.createElement('details');
    d.id = 'star-probe-box';
    $('scr-edit').appendChild(d);
    const probe = doc.createElement('p');
    probe.id = 'star-probe';
    probe.textContent = '★かくれている★';
    d.appendChild(probe);
    const keepOpen = d.open;
    d.open = false;
    seen.length = 0;
    soakUp('自己確認');
    const hidden = seen.filter((x) => x.id === 'star-probe').length;
    // ★開けば見つかる★（開いても見つからないなら、この確認そのものが空振り）
    d.open = true;
    seen.length = 0;
    soakUp('自己確認');
    const opened = seen.filter((x) => x.id === 'star-probe').length;
    probe.remove();
    d.open = keepOpen;
    d.remove();
    if (hidden) throw new Error('畳んだままの物を数えている（開いた時に数える）');
    if (!opened) throw new Error('★開いても見つけられない＝この確認が空振り★');
  });

  S('★親の「直の字」の印も見つける（子要素を持つ親を飛ばすと見落とす）', () => {
    /* ★load-bearing★＝葉だけ見る(旧 if(children.length)continue)に戻すと この歯は赤になる。
       ★を親の直の字にだけ置き、子<b>はマーク無し＝葉経由では拾えない＝直字走査でしか通らない。 */
    nyukinWoAkeru();
    const host = $('pay-card');
    if (!host || win.getComputedStyle(host).display === 'none') throw new Error('見えている箱が無い（発行まで進んでいない）');
    const p = doc.createElement('p');
    p.id = 'mix-probe';
    p.appendChild(doc.createTextNode('★大事'));           // 親の直の字に印
    const b = doc.createElement('b'); b.textContent = 'ふつう'; p.appendChild(b);   // 子はマーク無し
    host.appendChild(p);
    seen.length = 0;
    soakUp('自己確認');
    const hit = seen.filter((x) => x.id === 'mix-probe');
    p.remove();
    if (!hit.length) throw new Error('★親の直の字の印を見落とす（葉だけ見ている）★');
  });

  S('★alt の中の印も見つける（本文・属性を 葉だけで見ていたら見落とす）', () => {
    nyukinWoAkeru();
    const host = $('pay-card');
    if (!host || win.getComputedStyle(host).display === 'none') throw new Error('見えている箱が無い');
    const img = doc.createElement('img');
    img.id = 'alt-probe';
    img.setAttribute('alt', '★図★');
    host.appendChild(img);
    seen.length = 0;
    soakUp('自己確認');
    const hit = seen.filter((x) => x.kind === 'alt');
    img.remove();
    if (!hit.length) throw new Error('★alt の印を見落とす★');
  });

  S('★value（ボタン表示等）の中の印も見つける', () => {
    nyukinWoAkeru();
    const host = $('pay-card');
    if (!host || win.getComputedStyle(host).display === 'none') throw new Error('見えている箱が無い');
    const btn = doc.createElement('input');
    btn.id = 'value-probe';
    btn.setAttribute('type', 'button');
    btn.setAttribute('value', '★送る★');
    host.appendChild(btn);
    seen.length = 0;
    soakUp('自己確認');
    const hit = seen.filter((x) => x.kind === 'value');
    btn.remove();
    if (!hit.length) throw new Error('★value の印を見落とす★');
  });

  console.log('\n[self-test] ' + sp + ' passed, ' + sf + ' failed');
  process.exit(sf ? 1 : 0);
}

/* ── 本体 ── */
console.log('\n[請求書 画面に「★」を出さない]');
await walk();

T('★画面を一通り 開いて回れている（0画面なら何も見ていない）', () => {
  ok(doc.querySelectorAll('#scr-edit .card').length >= 4, '入力の画面の箱が少なすぎる');
  ok(doc.querySelectorAll('#lines-body tr').length >= 1, '明細が描かれていない');
  ok(payMita, '★一覧の［入金］で 入金の 箱を 開けていない＝開き切れていない★');
});

T('★★描き終わった画面に ★ が1つも無い★★', () => {
  ok(seen.length === 0, '★画面に印が ' + seen.length + '件 出ている★\n       '
    + seen.map((x) => '[' + x.where + '] ' + x.kind + ' <' + x.id + '> ' + x.text).join('\n       '));
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
