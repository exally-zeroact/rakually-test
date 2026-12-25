/* keshi-kara.test.mjs — ★人の 行が 倉庫から 消えた 事を 確かめてから 明細を 消す★（2026-12-25 KESHI-KARA）
 * ★穴★ 差分削除が 消し損ねても 保存は ok＝画面が 続けて 明細と 鍵を 消し「削除しました」。開き直すと 人は 戻り、明細だけ 無い。
 * 使い方: node kyuyo/tests/keshi-kara.test.mjs [--self-test]
 *   ★通信なし★＝倉庫は この 中の 偽物（行を 持つ）。期待値は 手で 書く。★「削除しました」の 字は 信じない＝倉庫の 行を 窓の 直後・遅れた 返事の 後・開き直した 後に 数える★ */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { JSDOM, VirtualConsole } = createRequire(import.meta.url)('jsdom');
const yomu = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const machi = (ms) => new Promise((r) => setTimeout(r, ms));
const utsusu = (x) => JSON.parse(JSON.stringify(x));

/* 閉じた 画面（w.close）に 遅れて 着いた 続きの 転び だけ 見逃す＝他は 落とす */
process.on('unhandledRejection', (e) => { if (/reading 'querySelector'\)|reading '(getElementById|createElement|body)'\)/.test(String(e && e.message))) return; console.error(e); process.exit(1); });

/* ── 偽の 倉庫：T＝表／o.mae(op,表,列,log)＝間に 入って 返事を 替える・遅らせる ── */
function kura(T, o) {
  const log = [];
  const atai = (r, c) => { const m = c.match(/^data->>(\w+)$/); if (!m) return r[c]; const v = r.data && r.data[m[1]]; return v == null ? null : String(v); };
  const from = (t) => {
    let op = 'select', cols = '*', f = [], hitotsu = false, count = false, body, rg = null;
    const kaku = (n) => (b) => { op = n; body = b; return q; };
    const q = {
      select(c, x) { if (op === 'select') cols = c || '*'; if (x && x.count) count = true; return q; },
      delete: kaku('delete'), upsert: kaku('upsert'), insert: kaku('upsert'), update: kaku('update'),
      eq(c, v) { f.push((r) => String(atai(r, c)) === String(v)); return q; }, in(c, vs) { f.push((r) => vs.includes(r[c])); return q; },
      order() { return q; }, limit() { return q; }, range(a, b) { rg = [a, b]; return q; }, maybeSingle() { hitotsu = true; return q; }, single() { hitotsu = true; return q; },
      then(a, b) { return hashiru().then(a, b); },
    };
    const hashiru = async () => {
      T[t] = T[t] || []; log.push(op + ' ' + t + ' ' + cols);
      if (o.mae) { const r = await o.mae(op, t, cols, log); if (r) return r; }
      if (op === 'upsert') { const k = t === 'pay_companies' ? 'account_id' : 'id'; const out = [].concat(body).map((b) => { let r = T[t].find((x) => x[k] === b[k]); if (!r) T[t].push(r = {}); return Object.assign(r, utsusu(b)); }); return { data: hitotsu ? out[0] : out, error: null }; }
      const at = T[t].filter((r) => f.every((g) => g(r)));
      if (op === 'update') { at.forEach((r) => Object.assign(r, utsusu(body))); return { data: hitotsu ? at[0] || null : at, error: null }; }
      if (op === 'delete') { T[t] = T[t].filter((r) => !at.includes(r)); return { data: at, error: null }; }
      const row = at.map((r) => { if (cols === '*') return r; const x = {}; cols.split(',').forEach((c) => { const m = c.match(/^(\w+):(.+)$/); x[m ? m[1] : c] = atai(r, m ? m[2] : c); }); return x; });
      if (hitotsu) return { data: row[0] || null, error: null };
      return { data: rg ? row.slice(rg[0], rg[1] + 1) : row, error: null, count: count ? row.length : null };
    };
    return q;
  };
  return { log, from, rpc: async () => ({ data: null, error: null }), channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    auth: { getUser: async () => ({ data: { user: o.noUser ? null : { id: 'U' } }, error: null }), getSession: async () => ({ data: { session: { user: { id: 'U' } } } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } };
}
/* 会社 U に K・O・P（K は 下書きの 明細 1件と 鍵 1つ）、別の 会社 V に Z */
const TANA = (hito = ['K', 'O', 'P']) => ({
  pay_companies: [{ account_id: 'U', data: { company: { name: 'A' }, month: '2026-12', confirmed: {} }, updated_at: '2026-12-01T00:00:00.000Z' }],
  pay_employees: hito.map((id, i) => ({ id, account_id: 'U', sort: i, data: { id, name: id + 'さん' } })).concat([{ id: 'Z', account_id: 'V', sort: 0, data: { id: 'Z', name: 'Z' } }]),
  pay_payslips: [{ id: 'ps_2026-11_K', employee_id: 'K', ym: '2026-11', account_id: 'U', data: { kind: 'monthly', confirmed: false } }],
  pay_meisai_pub: [{ token: 't', account_id: 'U', employee_id: 'K' }], pay_meisai_docs: [], pay_nencho_decl: [] });
const HITORI = () => { const T = TANA(['K']); T.pay_employees[0].data.retired = true; return T; };
/* 明細＝初めから 在った K の 11月の 1行だけを 数える（画面は 開くと 今月の 下書きを 自分で 作る） */
const TANE = (T) => T.pay_payslips.filter((x) => x.id === 'ps_2026-11_K').length, KBUN = (T) => T.pay_payslips.filter((x) => x.employee_id === 'K').length;
const db = (T) => T.pay_employees.map((x) => x.id).sort().join('') + '/明細' + TANE(T) + '/鍵' + T.pay_meisai_pub.length;

function store(k, src) {
  const w = new JSDOM('<!doctype html><body></body>', { runScripts: 'dangerously', url: 'http://localhost/', virtualConsole: new VirtualConsole() }).window;
  w.__YOMI_MACHI_MS__ = 50; w.__KIROKU_MACHI_MS__ = 150;
  if (k) { w.SUPA = { url: 'https://x.supabase.co', key: 'a' }; w.supabase = { createClient: () => k }; }
  const e = w.document.createElement('script'); e.textContent = src; w.document.body.appendChild(e); return w.Store;
}
async function gamen(T, o, S, P, ls) {
  const html = yomu('index.html');
  const w = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true, virtualConsole: new VirtualConsole() }).window;
  w.fetch = () => Promise.reject(new Error('x')); w.scrollTo = () => {}; w.__YOMI_MACHI_MS__ = 300; w.__KIROKU_MACHI_MS__ = 400;
  for (const k in ls || {}) w.localStorage.setItem(k, ls[k]);
  const k = kura(T, o); w.SUPA = { url: 'https://x.supabase.co', key: 'a' }; w.supabase = { createClient: () => k };
  for (const m of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    const s = m[1].replace(/\?.*$/, ''); if (/^https?:|supabase|supa-config|auth/.test(s)) continue;
    const e = w.document.createElement('script'); e.textContent = s.endsWith('js/app.js') ? P : s.endsWith('js/store.js') ? S : fs.readFileSync(path.join(ROOT, s), 'utf8'); w.document.body.appendChild(e);
  }
  await machi(200); await w.PayslipReloadCloud(); await machi(200);
  const st = w.__PAYSLIP_TEST.state, mado = () => [...w.document.querySelectorAll('.ui-modal-ov')].map((x) => x.textContent).join(' | ');
  const ls2 = () => ({ ...w.localStorage });
  return { w, k, st, mado, ls: ls2, na: () => st.employees.map((e) => e.id).join(''), fuda: () => (w.document.getElementById('app-toast') || {}).textContent || '',
    dirty: () => JSON.parse(ls2().payslip_syncmeta_v1 || '{}').dirty, utsushi: () => (JSON.parse(ls2().payslip_state_v1 || '{}').employees || []).map((e) => e.id).join(''),
    matsu: async (f, ms = 5000) => { for (let t = 0; t < ms; t += 20) { if (f()) return true; await machi(20); } return false; },
    osu: () => { const v = [...w.document.querySelectorAll('.ui-modal-ov')].pop(), b = v && [...v.querySelectorAll('button')].find((x) => /OK/.test(x.textContent)); if (b) b.click(); } };
}

const MODOSHITA = /消えたか確かめられなかったので、名簿に戻しました。給与明細は消していません/, MADA = /戻した内容はまだクラウドに保存できていません/;
const ERR = { data: null, error: { message: '倉庫の失敗' } };

async function zenbu(S, P0, dake) {
  const P = P0.replace('  function empKesu(i){', '  window.__EK=empKesu; window.__KUCHI=function(v){ _stateKuchi=v; }; function empKesu(i){');
  if (P === P0) return ['入口が 見つからない'];
  const aka = [], shigoto = [];
  const eq = (a, b, m) => { if (a !== b) throw new Error((m || '') + ' 期待 ' + b + ' 実際 ' + a); };
  const ok = (a, m) => { if (!a) throw new Error(m); };
  const T = (n, f) => { if (dake && !dake.test(n)) return; shigoto.push(async () => { try { await f(); } catch (e) { aka.push(n + ' — ' + (e && e.message)); } }); };

  /* ── 倉庫の 層 ── */
  const kesu = async (tana, o, nokori = 2) => { const k = kura(tana, o), r = await store(k, S).kesuHito('K', nokori); return { r, k, del: () => k.log.filter((l) => /^delete/.test(l)).length }; };
  const NAI = () => TANA(['O', 'P']);
  T('倉庫：行が もう 無い＝ok・消す 要求 0本', async () => { const x = await kesu(NAI(), {}); eq(x.r.ok, true); eq(x.del(), 0); });
  T('倉庫：行が 残って いる＝ng・消す 要求 0本', async () => { const t = TANA(), x = await kesu(t, {}); eq(x.r.ok, false); eq(x.del(), 0); eq(db(t), 'KOPZ/明細1/鍵1'); });
  for (const [n, o, tana] of [
    ['読みの error（空の 並び付き）', { mae: async (op, t) => (t === 'pay_employees' ? { data: [], error: { message: 'x' } } : null) }, NAI()],
    ['配列で ない', { mae: async (op, t) => (t === 'pay_employees' ? { data: null, error: null } : null) }, NAI()],
    ['ログアウト', { noUser: true }, NAI()],
    ['会社の 行が 見えない', {}, Object.assign(NAI(), { pay_companies: [] })],
    ['会社の 読みが 返らない', { mae: (op, t) => (t === 'pay_companies' ? new Promise(() => {}) : null) }, NAI()],
    ['人の 読みが 返らない', { mae: (op, t) => (t === 'pay_employees' ? new Promise(() => {}) : null) }, NAI()],
    ['0件の 後に 会社が 見えなく なった', { mae: async (op, t, c, l) => (t === 'pay_companies' && l.some((x) => /pay_employees/.test(x)) ? { data: null, error: null } : null) }, NAI()]])
    T('倉庫：' + n + '＝消えたと 言わない', async () => { const x = await kesu(tana, o); eq(x.r.ok, false); eq(x.del(), 0); });
  T('倉庫：残り 0人＝ここで その人だけ 消す', async () => { const t = TANA(), x = await kesu(t, {}, 0); eq(x.r.ok, true); eq(db(t), 'OPZ/明細1/鍵1'); });
  T('倉庫：残り 0人で 消しが 失敗＝ng', async () => { const t = HITORI(), x = await kesu(t, { mae: async (op) => (op === 'delete' ? ERR : null) }, 0); eq(x.r.ok, false); eq(db(t), 'KZ/明細1/鍵1'); });
  T('倉庫：残り 0人で 会社の 読みが 上限の 後に 返る＝後から 消さない', async () => { const t = HITORI(), x = await kesu(t, { mae: async (op, h) => { if (h === 'pay_companies') await machi(400); return null; } }, 0); eq(x.r.ok, false); await machi(600); eq(x.del(), 0); eq(db(t), 'KZ/明細1/鍵1'); });
  T('倉庫：残り 0人で 消しの 返事が 上限より 遅い＝返事を 待って ok', async () => { const t = HITORI(), x = await kesu(t, { mae: async (op) => { if (op === 'delete') await machi(400); return null; } }, 0); eq(x.r.ok, true); eq(db(t), 'Z/明細1/鍵1'); });
  T('倉庫：この端末だけの 形＝ok', async () => { const r = await store(null, S).kesuHito('K', 2); eq(r.ok, true); eq(r.souko, false); });

  /* ── 画面＋倉庫 ── */
  /* 差分削除の id 読み＝select pay_employees id の 1回目／確かめの 読み＝2回目 */
  const IDYOMI = (l) => l.filter((x) => x === 'select pay_employees id').length;
  const g = async ({ tana = TANA(), mae, junbi }, miru, hirakuTo) => {
    const o = {}, x = await gamen(tana, o, S, P);
    try {
      if (junbi) junbi(x);
      x.w.__EK(0); ok(await x.matsu(() => /元に戻せません/.test(x.mado())), '確認が 出ない：' + x.mado());
      x.k.log.length = 0; if (mae) o.mae = mae(tana, o, x);
      x.osu(); await miru(x, tana, o);
    } finally { const l = x.ls(); x.w.close(); o.mae = null; o.noUser = false; if (hirakuTo) { const y = await gamen(tana, {}, S, P, l); await machi(1200); const d = db(tana), na = y.na(); y.w.close(); if (d !== hirakuTo) aka.push('開き直した 後 期待 ' + hirakuTo + ' 実際 ' + d + '（画面 ' + na + '）'); } }
  };
  const kieta = (x) => x.matsu(() => /」を削除しました/.test(x.fuda()));
  const nokoru = async (x, t) => { ok(await x.matsu(() => MODOSHITA.test(x.mado())), '窓が 出ない：' + x.mado() + ' / ' + x.fuda()); eq(x.na(), 'KOP', '画面'); eq(db(t), 'KOPZ/明細1/鍵1', '窓の 直後'); ok(!/」を削除しました/.test(x.fuda()), '成功の 字'); };
  T('画面：普通の 削除＝人・明細・鍵が 消え、他の 人と 他の 会社は 残る', () => g({}, async (x, t) => { ok(await kieta(x), x.fuda() + x.mado()); eq(db(t), 'OPZ/明細0/鍵0'); eq(KBUN(t), 0, 'K の 明細'); eq(x.k.log.filter((l) => l.startsWith('delete pay_employees')).length, 1, '消す 要求'); }, 'OPZ/明細0/鍵0'));
  T('画面：1人の 会社で 退職→削除＝人 0・明細 0', () => g({ tana: HITORI() }, async (x, t) => { ok(await kieta(x), x.fuda() + x.mado()); eq(db(t), 'Z/明細0/鍵0'); eq(KBUN(t), 0, 'K の 明細'); }));
  T('画面：① 差分削除の id 読みが error', () => g({ mae: () => async (op, t, c, l) => (op === 'select' && t === 'pay_employees' && c === 'id' && IDYOMI(l) === 1 ? ERR : null) }, async (x, t) => { await nokoru(x, t); ok(!MADA.test(x.mado()), '届いたのに 届いて いないと 言う'); }, 'KOPZ/明細1/鍵1'));
  T('画面：② 差分削除の id 読みが 0件', () => g({ mae: () => async (op, t, c, l) => (op === 'select' && t === 'pay_employees' && c === 'id' && IDYOMI(l) === 1 ? { data: [], error: null, count: 0 } : null) }, nokoru, 'KOPZ/明細1/鍵1'));
  T('画面：③ 削除が 0件', () => g({ mae: () => async (op, t) => (op === 'delete' && t === 'pay_employees' ? { data: [], error: null } : null) }, nokoru, 'KOPZ/明細1/鍵1'));
  T('画面：口が 無い 古い store.js', () => g({ junbi: (x) => { delete x.w.Store.kesuHito; } }, nokoru, 'KOPZ/明細1/鍵1'));
  /* 確かめの 読みを 落とし、同じ 所で 別の 事も 起こす */
  const otosu = (f) => (t, o) => { let n = 0; return async (op, h, c, l) => { if (!n && op === 'select' && h === 'pay_employees' && c === 'id' && IDYOMI(l) === 2) { n = 1; if (f) f(t, o); return ERR; } return null; }; };
  T('画面：確かめだけ 落ちた＝戻って 倉庫にも 居る', () => g({ mae: otosu() }, async (x, t) => { await nokoru(x, t); ok(!MADA.test(x.mado()), x.mado()); }, 'KOPZ/明細1/鍵1'));
  T('画面：戻す 保存が 別の 端末と ぶつかった＝届いて いないと 言い、印と 写しに 人が 居る', () => g({ mae: otosu((t) => { t.pay_companies[0].updated_at = '2027-01-01T00:00:00.000Z'; }) }, async (x, t) => { ok(await x.matsu(() => MADA.test(x.mado())), x.mado()); ok(/最新を読み込んで、「Kさん」さんがいるか/.test(x.mado()), x.mado()); eq(x.na(), 'KOP'); eq(x.dirty(), true); eq(x.utsushi(), 'KOP'); eq(TANE(t) + t.pay_meisai_pub.length, 2); }));
  T('画面：戻す 時に ログインが 切れて いた＝届いて いないと 言い、次に 開くと 届く', () => g({ mae: otosu((t, o) => { o.noUser = true; }) }, async (x, t) => { ok(await x.matsu(() => MADA.test(x.mado())), x.mado()); ok(/閉じずに、通信を確かめて/.test(x.mado()), x.mado()); eq(x.dirty(), true); eq(x.utsushi(), 'KOP'); eq(TANE(t), 1); }, 'KOPZ/明細1/鍵1'));
  T('画面：戻す 保存の 返事が 上限より 遅い＝窓は 出て、後で 倉庫に 居る', () => g({ mae: (t, o) => { const a = otosu()(t, o); let n = 0; return async (op, h, c, l) => { const r = await a(op, h, c, l); if (r) return r; if (IDYOMI(l) >= 2 && op === 'update' && h === 'pay_companies' && !n) { n = 1; await machi(1200); } return null; }; } }, async (x, t) => { ok(await x.matsu(() => MADA.test(x.mado())), x.mado()); await machi(1800); eq(db(t), 'KOPZ/明細1/鍵1', '遅れた 返事の 後'); }, 'KOPZ/明細1/鍵1'));
  T('画面：⑤ 消す 保存が 後から 落ちた＝開き直しても 人が 残る', () => g({ mae: () => async (op, t) => { if (op === 'update' && t === 'pay_companies') { await machi(900); return { data: null, error: { message: 'Load failed' } }; } return null; } }, async (x, t) => { ok(await x.matsu(() => /消せませんでした（/.test(x.mado())), x.mado() + x.fuda()); eq(x.na(), 'KOP'); eq(x.utsushi(), 'KOP', '写し'); eq(x.dirty(), true); eq(db(t), 'KOPZ/明細1/鍵1'); }, 'KOPZ/明細1/鍵1'));
  T('画面：確かめる 間に 別の 人を 直した＝その 直しも 残る', () => g({ mae: (t, o, x) => otosu(() => { x.st.employees.find((e) => e.id === 'O').name = '直した'; })(t, o) }, async (x, t) => { await nokoru(x, t); eq(t.pay_employees.find((r) => r.id === 'O').data.name, '直した'); }));
  T('画面：待つ 間に 別の 会社で 入り直した＝前の 会社の 人を 混ぜない', () => g({ mae: (t, o, x) => otosu(() => { x.w.__KUCHI('V'); })(t, o) }, async (x) => { await machi(1200); eq(x.na(), 'OP'); ok(!MODOSHITA.test(x.mado()), x.mado()); }));
  T('画面：戻った 後に もう一度 押せば 消える', () => g({ mae: otosu() }, async (x, t) => { await nokoru(x, t); x.osu(); await machi(100); x.w.__EK(0); ok(await x.matsu(() => /元に戻せません/.test(x.mado())), '2回目の 確認'); x.osu(); ok(await kieta(x), x.fuda()); eq(db(t), 'OPZ/明細0/鍵0'); }));
  await Promise.all([0, 1, 2, 3].map(async () => { while (shigoto.length) await shigoto.shift()(); }));   /* 4つずつ＝メモリと 時間の 間 */
  return aka;
}

const S = yomu('js/store.js'), P = yomu('js/app.js');
if (!process.argv.includes('--self-test')) {
  const aka = await zenbu(S, P); aka.forEach((a) => console.log('  ✗ ' + a)); console.log(aka.length ? '[keshi-kara] ★赤 ' + aka.length + '★' : '[keshi-kara] 緑'); process.exit(aka.length ? 1 : 0);
}
/* ★自己確認★＝守りを 1つずつ 外して 赤が 出るか（関わる 場面だけ 回す） */
const WAZA = [
  ['確かめずに 明細を 消す（前の 形）', 'a', 'if(!(kh && kh.ok===true)){', 'if(false){', /①|③/],
  ['残って いても ok', 's', "if(r.data.length) throw new Error('人の 行が 残って いる');", '', /倉庫：行が 残って/],
  ['読みの error を 見ない', 's', 'if(!r || r.error || !Array.isArray(r.data)) throw', 'if(!r) throw', /読みの error|配列/],
  ['後の 会社の 読みを 省く', 's', "return kaisha().then(function(uid2){ if(uid2!==uid) throw new Error('ログインが 替わった'); return { ok:true, souko:true }; });", 'return { ok:true, souko:true };', /見えなく なった/],
  ['いつも 消す 要求を 出す', 's', 'var kesu=(nokori===0) ?', 'var kesu=(true) ?', /行が 残って/],
  ['残り 0人でも 消さない', 's', 'var kesu=(nokori===0) ?', 'var kesu=(false) ?', /1人の 会社/],
  /* 「消しの 失敗を 見る」守りは 次の「行が 残って いる」でも 止まる＝外しても 緑（二重の 守り・ここでは 数えない） */
  ['会社の 読みの 上限を 外す', 's', 'return kirokuMachi(kaisha()); })', 'return kaisha(); })', /後から 消さない/],
  ['戻しても 写しと 印を 書かない', 'a', '_henshuNo++; _syncMeta.dirty=true; _saveSyncMeta();\n    var t=null', 'return Promise.resolve(uiAlert(ji)); var t=null', /⑤|①/],
  ['届いたかを 言わない', 'a', "var todoita=!!(h && h.ok!==false)", 'var todoita=true', /ログインが 切れて|ぶつかった/],
  ['戻す 保存を 上限なしで 待つ', 'a', "ok({ ok:false, reason:'返事が 来ない' });", '', /上限より 遅い＝窓/],
  ['口の 替わりを 見ない', 'a', '_stateKuchi!==kuchi)', 'false)', /別の 会社で/],
];
let dame = 0;
for (const [n, d, a, b, re] of WAZA) {
  const src = d === 's' ? S : P; if (src.split(a).length !== 2) { console.log('  ✗ 壊す 所が 1つに 決まらない … ' + n); dame++; continue; }
  const k = src.replace(a, () => b), aka = await zenbu(d === 's' ? k : S, d === 'a' ? k : P, re);
  console.log((aka.length ? '  ✓ 赤 ' + aka.length : '  ✗ ★緑の まま★') + ' … ' + n); if (!aka.length) dame++;
}
process.exit(dame ? 1 : 0);
