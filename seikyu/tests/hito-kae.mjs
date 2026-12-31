/* hito-kae.mjs — ★別の 人で 入り直したら 画面を 丸ごと 読み直す★（2026-12-25 件HITO）
 *  前は ログインが 切れて 別の 人が 同じ 画面で 入ると、前の 人の 打ちかけ・設定の 欄・口座・返事待ちの 発行が 残り、次の 人の 台帳や 会社に 入った。
 *  本物の 画面・本物の auth.js／ログインの 札／store を、2人ぶんの 偽の 倉庫（人ごとの 壁つき）で 動かす。★期待値は 手書き★
 *   node seikyu/tests/hito-kae.mjs              … 今の 作りで 全部 緑
 *   node seikyu/tests/hito-kae.mjs --self-test  … 直しを 1つずつ 外すと 赤に なるか */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';
import { souko, nemuru, eq, ok, yaru } from './fixtures/nyukin-souko.mjs';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.html');
const HTML = fs.readFileSync(FILE, 'utf8');
const MADA = 'まだ 保存していない 請求書が 在ります。前と 同じ メールで 入ると 続きから 打てます。別の メールで 入ると 消えます。';
const BETSU = '別の メールで ログイン されました。';
const KIERU = '開き直すと まだ 保存していない 請求書は 消えます。前の メールで 入り直すと 続きから 打てます。';
const IN = 'data:image/png;base64,QUFB';
/* A の 物の 目印＝B の 画面・紙・行の どこにも 在っては いけない 字 */
const A_NO = ['ひみつ', '1111111', 'QUFB'];
/* メールの リンク＝券の 中の 人（sub）が 読める 物（2026-12-25 PWRESET-HITO：目印だけでは 札を 出さない） */
const LINK = (u) => '?pwreset=1#access_token=h.' + Buffer.from(JSON.stringify({ sub: u })).toString('base64url') + '.s&type=recovery';
const HITO = { 'a@x.jp': 'u1', 'b@x.jp': 'u2' };
const KAKU = ['pay_invoices/upsert', 'pay_invoices/insert', 'pay_receipts/insert', 'pay_org/upsert', 'pay_partners/upsert', 'pay_partners/insert'];

const iv = (id, u, p, no, o) => Object.assign({ id, account_id: u, doc_type: 'invoice', status: 'draft', no, partner_id: p, issue_ymd: '2026-12-20', due_ymd: '',
  tax_mode: 'exclusive', rounding: 'floor', lines: [{ name: 'x', qty: '1', unit: '式', price: '60000', rate: 10 }],
  totals: { grandTotal: 66000, taxTotal: 6000 }, snapshot: {}, template_id: 'std1', deleted_at: null, data: { noMode: 'manual', term: { kind: 'none', n: 0 } } }, o);

function kura() {
  const sb = souko(); sb.kabe = true;
  sb.T.pay_org = [
    { account_id: 'u1', data: { yago: 'ひみつ自社', addr: '県市', bank: '見本銀行　東支店　普通　1111111　カ）エー', sealDataUrl: IN, taxMode: 'inclusive' } },
    { account_id: 'u2', data: { yago: 'ビー自社', addr: '県市', bank: '見本銀行　西支店　普通　2222222　カ）ビー', taxMode: 'exclusive' } }];
  sb.T.pay_partners = [{ id: 'pA', account_id: 'u1', sort: 0, data: { name: 'ひみつ商事', honor: '御中' }, deleted_at: null },
    { id: 'pB', account_id: 'u2', sort: 0, data: { name: 'ビー相手', honor: '御中' }, deleted_at: null }];
  sb.T.pay_invoices = [iv('drA', 'u1', 'pA', '202612-011'), iv('drB', 'u2', 'pB', '202612-021')];
  const kiku = [];
  const ses = () => (sb.hito ? { user: { id: sb.hito, email: Object.keys(HITO).find((k) => HITO[k] === sb.hito) } } : null);
  /** 倉庫の 合図（別の タブで 替わった 時も これが 来る） */
  sb.aizu = (e) => kiku.slice().forEach((f) => f(e, ses()));
  sb.kae = (u, e) => { sb.hito = u; sb.aizu(e || (u ? 'SIGNED_IN' : 'SIGNED_OUT')); };
  sb.idNashi = false;
  sb.auth.initialize = async () => ({ error: null });
  sb.auth.getSession = () => Promise.resolve({ data: { session: ses() } });
  sb.auth.onAuthStateChange = (f) => { kiku.push(f); setTimeout(() => { if (kiku.includes(f)) f('INITIAL_SESSION', ses()); }, 0); return { data: { subscription: { unsubscribe() {} } } }; };
  sb.auth.signInWithPassword = async ({ email, password }) => {
    if (password !== 'aikotoba') return { data: {}, error: { message: 'Invalid login credentials' } };
    sb.kae(HITO[email]); return { data: { user: sb.idNashi ? {} : ses().user }, error: null };
  };
  sb.auth.signOut = async () => { sb.kae(null); return { error: null }; };
  sb.auth.resetPasswordForEmail = async () => ({ error: null });
  sb.auth.updateUser = async () => ({ data: { user: ses().user }, error: null });
  /** 画面を 閉じた・読み直した＝前の 画面は もう 聞かない */
  sb.tojiru = () => { kiku.length = 0; };
  sb.kaita = () => KAKU.reduce((n, k) => n + (sb.kazu[k] || 0), 0);
  sb.uB = () => JSON.stringify(Object.values(sb.T).flat().filter((r) => r.account_id === 'u2'));
  return sb;
}

/** 画面を 1枚 開く（本物の script を 全部・つなぎ先だけ 偽） */
async function hiraku(sb, kowasu, url) {
  const vc = new VirtualConsole(), t = { yominaoshi: 0, sb };
  vc.on('jsdomError', (e) => { if (/navigation/.test(e.message)) t.yominaoshi++; else if (!/Not implemented/.test(e.message)) t.ochi = e.message; });
  const dom = new JSDOM(HTML.replace(/<script[\s\S]*?<\/script>/g, ''),
    { runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, url: url || 'http://localhost/seikyu/index.html' });
  const win = t.win = dom.window, doc = t.doc = win.document;
  win.fetch = () => Promise.reject(new Error('no net')); win.scrollTo = () => {}; win.confirm = () => true;
  win.SUPA = { url: 'http://localhost', key: 'k' }; win.supabase = { createClient: () => sb };
  for (const m of HTML.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    const src = m[1].split('?')[0], na = src.split('/').pop();
    if (/^https?:/.test(src) || /^(supa-config|env-badge)\.js$|^supabase-js/.test(na)) continue;
    const p = path.resolve(path.dirname(FILE), src);
    if (!fs.existsSync(p)) continue;
    let ji = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
    (kowasu || []).filter((k) => p.endsWith(k.f)).forEach((k) => {
      if (ji.split(k.from).length !== 2) throw new Error('★壊す 所が 1つで ない★：' + k.from.slice(0, 60));
      ji = ji.replace(k.from, () => k.to);
    });
    const el = doc.createElement('script'); el.textContent = ji; doc.body.appendChild(el);
  }
  const A = t.A = win.SeikyuApp, $ = t.$ = (i) => doc.getElementById(i); t.St = A._state;
  await nemuru(120); ok(!t.ochi, '前提：画面が 落ちた ' + t.ochi);
  t.fuda = () => $('loginOv').classList.contains('open');
  t.mada = () => ($('hito-mada') ? $('hito-mada').textContent : '');
  t.maku = () => ($('hito-maku') ? $('hito-maku').textContent : '');
  t.hairu = async (mail, go) => { $('loginEmail').value = mail; $('loginPass').value = go || 'aikotoba'; $('btnLogin').click(); await nemuru(80); };
  t.utsu = (id, ji) => { const e = $(id); e.value = ji; e.dispatchEvent(new win.Event('input', { bubbles: true })); e.dispatchEvent(new win.Event('change', { bubbles: true })); };
  t.shuusei = async () => {
    doc.querySelector('[data-scr="scr-list"]').click(); await nemuru(30);
    [...doc.querySelectorAll('#list-body button')].find((x) => /修正/.test(x.textContent)).click(); await nemuru(40);
  };
  /** 見えている 字・欄の 中身・紙・手元の 全部 */
  t.zenbu = () => [doc.body.textContent.replace(/\s+/g, ' '), ...[...doc.querySelectorAll('input,textarea,select')].map((e) => e.value), ...[...doc.querySelectorAll('img')].map((e) => e.src),
    A._lastPaperHtmlForTest() || '', JSON.stringify([t.St.cur, t.St.org, t.St.partners, t.St.invoices])].join('\n');
  return t;
}
/** 読み直した 後の 画面＝同じ 倉庫・同じ ログインで もう1枚 開く */
const yominaosu = async (t, kw) => { t.sb.tojiru(); return hiraku(t.sb, kw); };
const nashi = (ji, doko) => A_NO.forEach((x) => ok(!ji.includes(x), '★' + doko + 'に A の 物「' + x + '」★'));

async function aGaUtsu(kw) {
  const t = await hiraku(kura(), kw);
  eq(t.$('app').hidden, false, '前提：A で 開いた'); eq(t.yominaoshi, 0, '前提：読み直し'); await t.shuusei(); eq(t.St.cur.id, 'drA', '前提：開いた 1通');
  t.utsu('e-subject', 'ひみつの件名'); eq(t.St.dirty, true, '前提：打ちかけ'); return t;
}

const SHIKEN = [
  ['1 A 打ちかけ → 切れる → 札に 1行 → B → 読み直し 1回 → B の 画面・紙・行に A の 物が 無い', async (kw) => {
    for (const ushiro of [false, true]) {
      const na = ushiro ? '（確認の 窓の 後ろ）' : '（入力）', t = await aGaUtsu(kw), mae = t.sb.uB();
      if (ushiro) { t.St.lookMae = { cur: t.St.cur, dirty: true, st: 'draft', id: 'drA' }; t.St.dirty = false; }
      t.sb.kae(null); await nemuru(20);
      eq(t.fuda(), true, '前提：札'); eq(t.mada(), MADA, '★札の 1行' + na + '★');
      await t.hairu('b@x.jp', 'chigau'); eq(t.$('loginErr').textContent, 'メールかパスワードが違います', '前提：違う'); eq(t.mada(), MADA, '★パスワード違いで 消えた★');
      const kaita = t.sb.kaita(); await t.hairu('b@x.jp');
      eq(t.yominaoshi, 1, '★読み直し' + na + '★'); eq(t.fuda(), true, '★読み直す 前に 前の 人の 画面が 見えた★'); eq(t.$('app').hidden, true, '★中身が 見えた★');
      eq(t.sb.kaita(), kaita, '★B で 書いた★'); eq(t.sb.uB(), mae, '★B の 行★');
      const b = await yominaosu(t, kw); eq(b.yominaoshi, 0, '★回り続ける★'); eq(b.$('app').hidden, false, '★B で 開けない★');
      nashi(b.zenbu(), 'B の 画面'); eq(b.$('e-subject').value, '', '★入力は 白紙★'); eq(b.St.org.yago, 'ビー自社', '★会社★');
      await b.shuusei(); eq(b.St.cur.id, 'drB', '前提：B の 1通'); nashi(b.zenbu(), 'B の 入力');
      b.doc.querySelector('[data-scr="scr-list"]').click(); await nemuru(20); b.doc.querySelector('[data-look="drB"]').click(); await nemuru(40);
      const kami = b.$('lv').srcdoc; ok(kami.includes('2222222') && kami.includes('ビー相手') && kami.includes('66,000'), '★B の 紙★'); nashi(kami, 'B の 紙');
    }
  }],
  ['2 A が お振込先を 打った まま → B → しまっても B の 口座は B の 物', async (kw) => {
    const t = await hiraku(kura(), kw); t.doc.querySelector('[data-scr="scr-set"]').click(); await nemuru(30);
    t.$('s-bank').value = 'ひみつ銀行　東支店　普通　1111111　カ）エー';
    t.sb.kae(null); await nemuru(20); await t.hairu('b@x.jp'); eq(t.yominaoshi, 1, '★読み直し★');
    t.$('b-bank-save').click(); await nemuru(40);   /* 読み直す 前の 画面で 押せても 書かない */
    const b = await yominaosu(t, kw); b.doc.querySelector('[data-scr="scr-set"]').click(); await nemuru(30);
    ok(b.$('s-bank').value.includes('2222222'), '★B の 欄★'); b.$('b-bank-save').click(); await nemuru(40);
    eq(b.$('b-bank-save').textContent.trim(), '保存しました', '前提：しまえた');
    eq(b.sb.T.pay_org[1].data.bank, '見本銀行　西支店　普通　2222222　カ）ビー', '★B の 口座★'); nashi(b.sb.uB(), 'B の 行');
  }],
  ['3 しまいの 返事待ちに 発行 → 切れる → B で 入る → 返事が 落ちる → B の 倉庫に 1行も 増えない', async (kw) => {
    const t = await hiraku(kura(), kw), mae = t.sb.uB(); await t.shuusei(); await t.A._duplicateForTest(); await nemuru(40);
    ok(!t.St.cur.id, '前提：id の 無い 1通'); t.utsu('e-subject', 'ひみつの件名');
    const hanasu = t.sb.tomeru('pay_invoices/upsert'); t.sb.tsugi.push({ kagi: 'pay_invoices/upsert', fn: () => ({ data: null, error: { message: 'Failed to fetch' } }) });
    t.A._saveDraftForTest(); await nemuru(20); ok(!t.$('b-issue').disabled, '前提：発行の 釦（' + t.$('b-issue').textContent + '）'); t.$('b-issue').click(); await nemuru(20);
    ok(t.St.hakkoChu, '前提：発行の 返事待ち（' + t.$('edit-err').textContent + '）'); eq(t.sb.tsugi.length, 0, '前提：しまいを 送った');
    t.sb.kae(null); await nemuru(20); await t.hairu('b@x.jp'); hanasu(); await nemuru(80);
    eq(t.sb.uB(), mae, '★A の 請求書が B の 台帳に★'); eq(t.sb.T.pay_invoices.length, 2, '★行★'); ok(!t.St.hakkoChu, '前提：発行の 返事が 済んだ');
  }],
  ['4 同じ 人で 入り直し → 読み直さない・打った 字が 残り しまえる・札の 1行は 消える', async (kw) => {
    const t = await aGaUtsu(kw); t.sb.kae(null); await nemuru(20); await t.hairu('a@x.jp');
    eq(t.yominaoshi, 0, '★読み直した★'); eq(t.fuda(), false, '★札★'); eq(t.$('app').hidden, false, '★画面★');
    eq(t.$('e-subject').value, 'ひみつの件名', '★打った 字★'); await t.A._saveDraftForTest(); await nemuru(40);
    eq(t.sb.T.pay_invoices[0].data.subject, 'ひみつの件名', '★しまえない★'); t.sb.kae(null); await nemuru(20); eq(t.mada(), '', '★しまった 後も 言う★');
  }],
  ['5 別の タブで B → A の タブは 幕と［開き直す］だけ・書き込み 0 → A に 戻ると 続きが 打てる・更新の 合図では 何も 出ない', async (kw) => {
    const t = await aGaUtsu(kw); t.sb.aizu('TOKEN_REFRESHED'); await nemuru(350); eq(t.maku(), '', '★更新で 幕★'); eq(t.$('app').hidden, false, '★更新で 隠れた★');
    const kaita = t.sb.kaita(), mae = t.sb.uB(); t.sb.kae('u2'); await nemuru(20);
    eq(t.maku(), BETSU + KIERU + '開き直す', '★幕の 字★'); eq(t.$('app').hidden, true, '★中身が 見える★'); eq(t.yominaoshi, 0, '★勝手に 読み直した★');
    ok(Number(t.$('hito-maku').style.zIndex) > 1000, '★送る 帯より 下★');
    const s = t.St.store; for (const r of [await s.invoices.saveDraft(t.St.cur), await s.invoices.issue(t.St.cur), await s.receipts.add({ invoice_id: 'drA', ymd: '2026-12-20', amount: 1000, method: '振込' }), await s.org.save({ bank: 'ひみつ' }), await t.St.suite.partners.upsert({ id: "pA", sort: 0, data: { name: "ひみつ" } })]) eq(r.ok, false, '★B の 鍵で 書けた★');
    eq(t.sb.kaita(), kaita, '★書き込み★'); eq(t.sb.uB(), mae, '★B の 行★');
    t.sb.kae('u1'); await nemuru(20); eq(t.maku(), '', '★幕が 残った★'); eq(t.$('app').hidden, false, '★続きが 出ない★');
    await t.A._saveDraftForTest(); await nemuru(40); eq(t.sb.T.pay_invoices[0].data.subject, 'ひみつの件名', '★続きが しまえない★');
    t.sb.kae('u2'); await nemuru(20); eq(t.maku(), BETSU + '開き直す', '★打ちかけが 無いのに 言った★'); t.$('hito-hiraku').click(); eq(t.yominaoshi, 1, '★［開き直す］★');
  }],
  ['5b 別の タブで ログアウト → 同じ 人で 入り直す → この タブも 札が 閉じて 続きから', async (kw) => {
    const t = await aGaUtsu(kw); t.sb.kae(null); await nemuru(20); eq(t.fuda(), true, '前提：札'); t.sb.kae('u1'); await nemuru(450);
    eq(t.fuda(), false, '★札が 残った★'); eq(t.$('app').hidden, false, '★画面★'); eq(t.$('e-subject').value, 'ひみつの件名', '★打った 字★'); eq(t.yominaoshi, 0, '★読み直した★');
  }],
  ['6 誰か 読めない → 読み直す → 入れる（回り続けない）', async (kw) => {
    const t = await aGaUtsu(kw); t.sb.kae(null); await nemuru(20); t.sb.idNashi = true; await t.hairu('b@x.jp'); eq(t.yominaoshi, 1, '★読み直し★');
    const b = await yominaosu(t, kw); eq(b.yominaoshi, 0, '★回り続ける★'); eq(b.$('app').hidden, false, '★入れない★');
  }],
  ['7 初めて 開いた 札・［ログアウト］・パスワードの 再設定は 今と 同じ', async (kw) => {
    const sb = kura(); sb.hito = null; const t = await hiraku(sb, kw); eq(t.fuda(), true, '★札★'); eq(t.mada(), '', '★初めてなのに 言う★');
    await t.hairu('b@x.jp'); eq(t.yominaoshi, 0, '★初めてで 読み直した★'); eq(t.$('app').hidden, false, '★入れない★'); eq(t.St.org.yago, 'ビー自社', '★会社★');
    const u = await aGaUtsu(kw); u.$('b-logout').click(); await nemuru(40); eq(u.yominaoshi, 1, '★ログアウト★'); eq(u.mada(), '', '★自分で 押したのに 言う★');
    const r = await hiraku(kura(), kw, 'http://localhost/seikyu/index.html' + LINK('u1')); ok(r.$('loginReset'), '★再設定の 札★'); eq(r.$('app').hidden, true, '★再設定の 前に 入れた★');
    r.$('loginNew').value = 'atarashii'; r.$('btnSetPass').click(); await nemuru(80); eq(r.yominaoshi, 0, '★再設定で 読み直した★'); eq(r.$('app').hidden, false, '★再設定の 後に 入れない★');
  }],
];

const au = 'seikyu\\js\\auth.js'.split('\\').join(path.sep), st = 'seikyu-store.js', ap = 'seikyu-app.js', su = 'suite-data.js';
const KOWASHI = [
  { ate: '1', na: '別の 人なら 読み直す', f: au, from: 'if (HITO && id !== HITO) { LOGIN.show(); location.reload(); return; }', to: '' },
  { ate: '1', na: '札を 出した まま 読み直す', f: au, from: 'LOGIN.show(); location.reload(); return;', to: 'location.reload(); return;' },
  { ate: '1', na: '札の 1行', f: au, from: 'makuKesu(); show(); madaNoFuda(); return;', to: 'makuKesu(); show(); return;' },
  { ate: '1', na: '確認の 窓の 後ろも 数える', f: ap, from: ' || (S.lookMae && S.lookMae.dirty)', to: '' },
  { ate: '3', na: 'store は 最初の 人だけ', f: st, from: 'return id === hito ? id : null;', to: 'return id;' },
  { ate: '5 ', na: '別の タブの 幕', f: au, from: 'if (id !== HITO) { makuDasu(); return; }', to: '' },
  { ate: '5 ', na: '幕を 外す', f: au, from: 'if (makuKesu() && !fudaDeteru())', to: 'if (!fudaDeteru())' },
  { ate: '5 ', na: '会社・取引先も 最初の 人だけ', f: su, from: '(opts.hito && id !== opts.hito) ? null : id', to: 'id' },
  { ate: '5b', na: '別の タブで 入り直した', f: au, from: 'if (fudaDeteru()) setTimeout(', to: 'if (false) setTimeout(' },
  { ate: '6', na: '読めない 時も 読み直す', f: au, from: 'if (HITO && id !== HITO) { LOGIN', to: 'if (HITO && id && id !== HITO) { LOGIN' },
  { ate: '7', na: '自分で 押した ログアウトでは 言わない', f: au, from: 'DERU = true; ', to: '' },
];
await yaru(SHIKEN, KOWASHI);
