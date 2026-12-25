// cloud-sync.mjs — ★クラウド保存層(store.js)の回帰テスト★
//  Supabaseをモックして store.js の cloudSaveState/cloudLoadState を検証。
//  専門家QA(2026-07-16)が見つけた P0-1(保存項目の欠落)/P0-2(差分ハードデリート)/P1-4(保存成否) を二度と出さない。
//  依存: jsdom(store.jsを window付きで読む為)。使い方: node tests/cloud-sync.mjs (jsdom未導入なら SKIP)。
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
let JSDOM; try { ({ JSDOM } = await import('jsdom')); }
catch { console.log('★jsdomが入っていません。この検証は飛ばせません（SKIPを緑と呼ばない）。npm install してください。'); process.exit(1); }

let pass = 0, fail = 0;
function T(name, fn) { return fn().then(() => { pass++; console.log('  ✓ ' + name); }, e => { fail++; console.log('  ✗ ' + name + ' — ' + (e && e.message)); }); }
function ok(c, m) { if (!c) throw new Error(m || 'expected truthy'); }

// ── Supabaseモック(呼び出しを記録・失敗も注入できる) ──
function makeMock(opts) {
  opts = opts || {};
  const calls = { companyUpsert: [], empUpsert: [], deletes: [], selects: [], slipUpsert: [], getUser: [] };
  let serverEmpIds = (opts.serverEmpIds || []).slice();
  const tanaIma = () => serverEmpIds.slice();   /* ★今 棚に 居る 人★（★試験が 最後に 数える★） */
  // dbFormatモード=実Postgres(timestamptz)を模擬: 送られたISO(…Z)を保存時に…+00:00へ書式変換し、読み戻しはその値を返す。
  //  ＝JS生成文字列(…Z)を競合基準にすると読み戻し(…+00:00)と毎回不一致になる本番バグを再現する。
  const dbFmt = s => (opts.dbFormat && typeof s === 'string') ? s.replace(/Z$/, '+00:00') : s;
  let storedUA = (typeof opts.companyUpdatedAt === 'function') ? opts.companyUpdatedAt() : opts.companyUpdatedAt;
  function curCompanyUA() {
    if (opts.dbFormat) return storedUA; // upsertで更新された保存値を返す
    return (typeof opts.companyUpdatedAt === 'function') ? opts.companyUpdatedAt() : opts.companyUpdatedAt;
  }
  // ★loadDelay/loadFail = ★読み込みだけ★ 遅らせる/落とす(cols に data が入る物)。
  //  2026-09-03のP0(読み込みより先に 保存が走って 倉庫が消えた)を ★倉庫なしで★ 再現する為。
  function query(kind, cols) {
    const yomi = cols != null && String(cols).indexOf('data') >= 0;
    const dly = (yomi && opts.loadDelay) ? opts.loadDelay : 0;
    const koware = !!(yomi && opts.loadFail);
    const wait = (v) => koware ? Promise.reject(new Error('読み込み失敗'))
      : (dly ? new Promise(r => setTimeout(() => r(v), dly)) : Promise.resolve(v));
    const _cua = curCompanyUA();
    let res;
    if (kind === 'ledger') { // K4: pay_ledger。count:'exact'(切れ検知)を模擬
      const rows = opts.ledgerRows || [];
      res = { data: rows, count: (opts.ledgerCount != null ? opts.ledgerCount : rows.length), error: opts.ledgerError || null };
    } else {
      const data = kind === 'companyData' ? ((opts.hideCompanyRow) ? null : (opts.companyData || _cua) ? { data: opts.companyData, updated_at: _cua } : null)
        : kind === 'empIds' ? serverEmpIds.map(id => ({ id }))
          : (opts.serverEmps || []);
      res = { data, error: null };
      /* ★`empReadError`／`coReadError`＝人／会社の 読みだけ {error} で 返す★（2026-10-14）＝supabase は 投げずに {error} を 返す形 */
      if (opts.empReadError && kind !== 'companyData' && kind !== 'empIds') res = { data: null, error: { message: '人の 読み 失敗' } };
      if (opts.coReadError && kind === 'companyData') res = { data: null, error: { message: '会社の 読み 失敗' } };
    }
    // is/gte/lte もチェーン可能(pay_ledger の .is().gte().lte().order() 用)
    // range: store.js の全件ページング(fetchAllQ)を本物どおりに模擬。配列はrange位置で1000件ずつスライス
    //  (少件数モックでは1ページ目=全件・2ページ目=空)。count注入(切れ検知テスト)もそのまま保つ。
    let _lo = 0;
    function paged() {
      if (!Array.isArray(res.data)) return res; // 単一行(maybeSingle系)はそのまま
      return { data: res.data.slice(_lo, _lo + 1000), count: (res.count != null ? res.count : res.data.length), error: res.error };
    }
    const q = { eq: () => q, is: () => q, gte: () => q, lte: () => q, order: () => q, limit: () => q, range: (a) => { _lo = a; return q; }, maybeSingle: () => wait(res), then: (f, r) => wait(paged()).then(f, r) };
    return q;
  }
  function from(table) {
    return {
      upsert: (d) => {
        /* ★★`empDelay`＝★`pay_employees` の 書きだけ 遅らせる★★★（2026-09-28）
           ★訳★ … 束は 3本（会社の 書き／人の 書き／差分削除）で、
             ★控えを 新しく するのが 3本 全部 返って から★だと
             ★①が 倉庫に 着いた 後 ②が 返るまで★
             『★倉庫は 新しい／控えは 旧い★』窓が 開く。
           ⇒ ★★その 窓を 試験で 作る には ②を 遅らせる しか ない★★ */
        /* ★`failEmpUpsert`＝人の 書きだけ 落とす★（2026-10-12）＝会社は 書けて 人が 転んだ ok:false でも coUA が 載るかを 見る */
        if (table === 'pay_employees' && opts.failEmpUpsert) { calls.empUpsert.push(d); return Promise.resolve({ error: { message: '人の 書き 失敗' }, data: null }); }
        if (table === 'pay_employees' && opts.empDelay) {
          calls.empUpsert.push(d);
          /* ★★★遅れて 着く 書きは ★着いた 時に★ 棚へ 入れる★★★（2026-09-28・実測から）
             ★訳★ … 本番の 赤（WebKit `36441683363`）で 起きた 形は
               ★消せと 言った id が ★後から 着いた 書き★に 入って いた★（id `e592de8zk`）
             ⇒ ★★＝『遅れて 着く』を ★棚の 中身まで★ 真似ないと ★この 穴は 偽の 倉庫で 出ません★★★
             ★前★ … `calls` に 積むだけ＝★棚は 動かない★＝★書き戻しが 起きない★
             ★今★ … ★resolve の 瞬間に 棚へ 入れる★＝★本物と 同じ 順に なる★ */
          return new Promise((r) => setTimeout(() => {
            (Array.isArray(d) ? d : [d]).forEach((x) => {
              const id = x && x.id; if (id && serverEmpIds.indexOf(id) < 0) serverEmpIds.push(id);
            });
            r({ error: null, data: null });
          }, opts.empDelay));
        }
        /* ★★`companyReplyDelay`＝★会社の 書きの ★返りだけ★ 遅らせる★★★（2026-09-28）
           ★訳（指示役1 の ③）★ … `pay_companies` の POST の 行き帰りは ★実測 627〜643ms★。
             ★倉庫は すぐ 書き換わる／端末が 知るのは その 後★
           ⇒ ★★控えを どこで 入れても 残る 窓＝★ここ★★★
           ★倉庫の 値（`storedUA`）は ★同期的に★ 上げる／★返りだけ 遅らせる★ */
        /* ★★`companyStoredButError`＝★倉庫には 書けた／返りは 失敗★★★（2026-09-28）
           ★なぜ 要るか★ … ★門（控えが null の 時は 名簿を 見ない）に ★辿り着く 道★★
             ・弾かれた 保存は 名簿に 何も 入れない（送る 前に 弾かれる）
             ・書けて 返れば ★控えが 埋まる★
             ⇒ ★★『名簿に 在る／控えは null』は ★書けたのに 返りが 失敗した 時★だけ★★
             ＝★通信が 落ちた／途中で 切れた★＝★実際に 起きる★
           ★これが 無いと ㋓は ★門を 外しても 緑★＝★何も 見て いません★★（★09-28 に 実測★） */
        if (table === 'pay_companies' && opts.companyStoredButError) {
          calls.companyUpsert.push(d);
          if (d && d.updated_at != null && opts.dbFormat) storedUA = dbFmt(d.updated_at);
          const res = { error: { message: '返りが 落ちた（倉庫には 書けて いる）' }, data: null };
          const p2 = Promise.resolve(res);
          p2.select = () => ({ single: () => p2, maybeSingle: () => p2, then: (f, r2) => p2.then(f, r2) });
          return p2;
        }
        if (table === 'pay_companies' && opts.companyReplyDelay) {
          calls.companyUpsert.push(d);
          let rUA = null;
          if (d && d.updated_at != null) { rUA = dbFmt(d.updated_at); if (opts.dbFormat) storedUA = rUA; }
          const res = { error: null, data: rUA != null ? { updated_at: rUA } : null };
          const slow = new Promise((r) => setTimeout(() => r(res), opts.companyReplyDelay));
          slow.select = () => ({ single: () => slow, maybeSingle: () => slow, then: (f, r2) => slow.then(f, r2) });
          return slow;
        }
        /* ★明細の 書き込みも 数える★（2026-09-15＝孤児の 元を 縛る為） */
        (table === 'pay_companies' ? calls.companyUpsert
          : table === 'pay_payslips' ? calls.slipUpsert : calls.empUpsert).push(d);
        let retUA = null;
        if (table === 'pay_companies' && d && d.updated_at != null) { retUA = dbFmt(d.updated_at); if (opts.dbFormat) storedUA = retUA; }
        /* ★`failSlipUpsert`／`failDocsUpsert`＝明細の 行／紙 だけ 落とす★（2026-10-12）＝supabase は 失敗しても 投げず {error} を 返す。それを 失敗と 見るか */
        const _ochiru = opts.failUpsert || (table === 'pay_payslips' && opts.failSlipUpsert) || (table === 'pay_meisai_docs' && opts.failDocsUpsert);
        const res = { error: _ochiru ? { message: 'upsert失敗' } : null, data: retUA != null ? { updated_at: retUA } : null };
        // upsert(...) は Promise。さらに .select('updated_at').single() でDB保存後の updated_at を返せるようにする。
        const p = Promise.resolve(res);
        p.select = () => ({ single: () => Promise.resolve(res), maybeSingle: () => Promise.resolve(res), then: (f, r) => Promise.resolve(res).then(f, r) });
        return p;
      },
      /* ★★条件付き update（棚⑦・2026-10-03）★★＝store.js は会社を
         `update({data,updated_at}).eq('account_id',uid).eq('updated_at',控え).select('updated_at')` で書く。
         今のDBの updated_at（dbFormat は storedUA／他は curCompanyUA）と .eq('updated_at') が一致した時だけ
         1行書けて、返りに新しい updated_at を返す。違えば0行（＝控えが古い＝誰かが書いた/応答落ち）。 */
      update: (d) => {
        const eqs = {};
        const applyNow = () => {
          /* ★明細の 確定だけを 外す 書き（Store.unconfirmPayslip）★＝控えて、`failSlipUpdate` で 落とす（2026-10-12） */
          if (table === 'pay_payslips') { calls.slipUpdate = calls.slipUpdate || []; calls.slipUpdate.push({ d, eqs: Object.assign({}, eqs) });
            if (opts.failSlipUpdate) return { data: [], error: { message: 'update失敗' } };
            /* ★当たった 行を 返す★＝id が 合い、updated_at で 絞って いれば それも 合う 時だけ（`slipUpdateKawatta` で 読んだ 後に 変わった 体） */
            const sr = opts.slipRow; const ataru = !!(sr && eqs.id === sr.id && (eqs.updated_at === undefined || eqs.updated_at === sr.updated_at) && !opts.slipUpdateKawatta);
            return { data: ataru ? [{ id: sr.id }] : [], error: null }; }
          if (table !== 'pay_companies') return { data: [], error: null };
          calls.companyUpdate = calls.companyUpdate || [];
          calls.companyUpdate.push(d);
          if (opts.failUpsert) return { data: [], error: { message: 'update失敗' } };
          /* ★★TOCTOUの隙＝事前SELECTと本書きの間に、自分の別の書き（この now）が倉庫へ着いた★★（新path専用）
             ＝storedUA を この更新の updated_at（＝自分が送った値・名簿に在る）へ進めてから 0行を返す。
               follow-up select は storedUA を返す → _jibunGaOkuttaKa で自分送りと分かり conflict にしない道を縛る。
             ★一発★（次の やり直しでは 当たって 通る）。 */
          if (opts.gapBumpStored) { opts.gapBumpStored = false; storedUA = dbFmt(d.updated_at); return { data: [], error: null }; }
          /* ★網で書きを偽の200・空配列[]で止めた★（倉庫は動かない）＝新store.jsが「0行」と読む道。
             follow-up select は 倉庫そのまま（控えと同値）→ conflict にせず writeFail（帯）で返る、を確かめる為。 */
          if (opts.fakeOk200Empty) return { data: [], error: null };   /* 0行・error無し・storedUA 動かさない */
          /* ★ログイン切れ＝RLSで 行が 見えない★＝0行・書かない（follow-up select も null） */
          if (opts.hideCompanyRow) return { data: [], error: null };
          /* ★倉庫には書けて 返りだけ落ちた★＝storedUA は 進む／返りは error（控えは進まない） */
          if (opts.companyStoredButError) { if (opts.dbFormat) storedUA = dbFmt(d.updated_at); return { data: [], error: { message: '返りが 落ちた（倉庫には 書けて いる）' } }; }
          const cur = opts.dbFormat ? storedUA : curCompanyUA();
          const kiso = eqs['updated_at'];
          if (kiso != null && kiso === cur) {              /* 控えが今のDBと一致＝書ける */
            const ret = dbFmt(d.updated_at);
            if (opts.dbFormat) storedUA = ret;             /* 倉庫のUAが進む */
            return { data: [{ updated_at: ret }], error: null };
          }
          return { data: [], error: null };                /* 0行（控えが古い） */
        };
        /* ★倉庫はすぐ書き換わる／返りは遅れる★＝applyNow(書き)は今・★返りだけ companyReplyDelay 遅らせる★
           （㋒＝返り待ちの窓。列で save2 が待てば matta>0・自分送り名簿が通せば toshita>0 で縛る） */
        const run = () => {
          const r = applyNow();
          if (table === 'pay_companies' && opts.companyReplyDelay) return new Promise((res) => setTimeout(() => res(r), opts.companyReplyDelay));
          return Promise.resolve(r);
        };
        const b = {
          eq: (k, v) => { eqs[k] = v; return b; },
          select: () => b,
          single: () => run().then(r => ({ data: (r.data && r.data[0]) || null, error: r.error })),
          maybeSingle: () => run().then(r => ({ data: (r.data && r.data[0]) || null, error: r.error })),
          then: (f, r) => run().then(f, r),
        };
        return b;
      },
      select: (cols, sopts) => { calls.selects.push({ table, cols, opts: sopts || {} });
        /* ★明細の 行を 1つ 読む（Store.unconfirmPayslip）★＝`slipRow` を 返す（2026-10-12） */
        if (table === 'pay_payslips' && String(cols).indexOf('id,data') === 0) { const r = { data: opts.slipRow || null, error: opts.failSlipSelect ? { message: '読めない' } : null }; const q2 = { eq: () => q2, maybeSingle: () => Promise.resolve(r) }; return q2; }
        return query(table === 'pay_ledger' ? 'ledger' : table === 'pay_companies' ? 'companyData' : cols === 'id' ? 'empIds' : 'emps', cols); },
      /* ★★消しも ★棚を 実際に 減らす★／`.select('id')` で ★消えた id を 返す★★★（2026-09-28）
         ★訳★ … `store.js` は `.delete().in('id',rm)★.select('id')★` を 呼びます（指示役1 の ④）
           ⇒ ★前の 偽の 倉庫には `.select` が ★無く★、しかも ★棚も 減らなかった★
           ⇒ ★★＝差分削除の 道は ★偽の 倉庫で 1度も 通って いませんでした★★★（★25段 緑 なのに★）
         ★`204` では なく ★消えた 行★を 返す★＝★本物と 同じ 形★ */
      /* ★`insert`＝紙の 公開で pay_meisai_pub を 作る 道（2026-10-12）＝トークンを 返すだけ（本物と 同じ .select('token').single() の 形） */
      insert: (d) => { const r = opts.failPubInsert ? { data: null, error: { message: 'insert失敗' } } : { data: { token: 'tok_' + ((d && d.employee_id) || 'x') }, error: null }; return { select: () => ({ single: () => Promise.resolve(r) }) }; },
      delete: () => ({
        in: (col, ids) => {
          calls.deletes.push(ids);
          const kieta = (ids || []).filter((id) => serverEmpIds.indexOf(id) >= 0);
          serverEmpIds = serverEmpIds.filter((id) => (ids || []).indexOf(id) < 0);
          const res = { error: null, data: kieta.map((id) => ({ id })) };
          return { select: () => Promise.resolve(res), then: (f, r2) => Promise.resolve(res).then(f, r2) };
        },
        /* ★人の 明細を 消す（deletePayslipsOf の .delete().eq(…).select('id')）★（2026-10-14 taiketsu）＝無いと 守りを 外した 時に
           「eq is not a function」で 落ちて 赤に なり、★判じでなく 組み立ての 都合で 赤★だった */
        eq: (col, v) => {
          calls.deletes.push({ col, v });
          const res = { error: null, data: [] };
          const q = { eq: () => q, select: () => Promise.resolve(res), then: (f, r2) => Promise.resolve(res).then(f, r2) };   /* 2つ目の 絞り（confirmed=false・12-25） */
          return q;
        },
      }),
    };
  }
  /* ★`opts.noUser`★ … ★入口を 通って いない 端末★（既定＝通って いる）
     ＝★『読み込みが 始まる 前の 隙』は ★入口を 通って いる時だけ★ 待つ★ 事を 見る為 */
  return {
    from,
    /* 明細の 書き＝倉庫の 関数（HAZURE-1）。opts.kaku＝関数の 返りを 決める（無ければ 書いて true） */
    rpc: (na, a) => {
      if (na !== 'meisai_kaku') return Promise.resolve({ data: null, error: { message: '知らない 関数 ' + na } });
      (calls.kaku = calls.kaku || []).push(a);
      if (opts.kaku) return Promise.resolve(opts.kaku(a));
      return Promise.resolve(from('pay_payslips').upsert({ id: a.p_id, account_id: a.p_account_id, ym: a.p_ym, employee_id: a.p_employee_id, data: a.p_data, updated_at: a.p_updated_at })).then((r) => (r && r.error ? r : { data: true, error: null }));
    },
    /* ★★`getUser` を 呼んだ 回数も 数える★★（2026-09-28）
       ★訳★ … `getUser()` は ★倉庫へ 問い合わせます★。
         ★読み込み前の 隙を 待つ 輪★が 刻みごとに 呼ぶと
         ★1回の 保存で 何十往復★に なる ⇒ ★客の 通信が 増える★
       ⇒ ★★数えないと 気づけません★★（`kaisuu.getUser`） */
    auth: {
      getUser: () => {
        calls.getUser.push(1);
        /* ★`tsushinKire`＝通信が 落ちた 時の 本物の 形★（2026-10-12 taiketsu 実測）＝投げずに user:null と AuthRetryableFetchError を 返す（session は 端末に 残る） */
        if (opts.tsushinKire) return Promise.resolve({ data: { user: null }, error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' } });
        /* ★`getUserNageru`＝{error} で 返らずに 投げる 形★（2026-10-14 taiketsu：auth-js は AuthError で ない 物を 投げ直す） */
        if (opts.getUserNageru) return Promise.reject(new Error('口が 投げた'));
        return Promise.resolve({ data: { user: opts.noUser ? null : { id: 'u1' } } });
      },
    },
    __calls: calls,
    /* ★今 棚に 居る 人の id★（★書き戻しが 起きたか を 数える 口★） */
    __tana: tanaIma,
  };
}

function loadStore(mock, wopts) {
  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true });
  const win = dom.window;
  /* ★★試験では 待つ 上限を ★短く★ する★★（2026-09-28）
     ★訳★ … 本物は 8秒。★`cloudLoadState` を 呼ばない 試験は 毎回 8秒 待つ★＝★束が 遅くなる★
     ★上限の ★値★ は 契約では ありません★（★機構＝『永久に 待たない』は ★隙②★ が 見る★）
     ⇒ ★既定 300ms／要る 試験だけ 明に 渡す★ */
  win.__YOMI_MACHI_MS__ = (wopts && typeof wopts.machiMs === 'number') ? wopts.machiMs : 300;
  win.SUPA = { url: 'https://x.supabase.co', key: 'anon' };
  win.supabase = { createClient: () => mock };
  const el = win.document.createElement('script');
  el.textContent = fs.readFileSync(path.join(ROOT, 'js/store.js'), 'utf8');
  win.document.body.appendChild(el);
  return win.Store;
}

const SNAP = { v: 1, company: { name: 'A' }, month: '2026-06', theme: 't', prefer: 'p', depts: [], roles: [], showRetired: false,
  bonus: { byEmp: { e1: { amount: '500000' } } }, confirmed: { '2026-06': { e1: true } }, nencho: { e1: { kyuyoShunyu: '5000000' } },
  onboardDone: true, onboardOutput: true, payPatterns: [{ id: 'p1' }],
  employees: [{ id: 'e1', name: '山田' }, { id: 'e2', name: '佐藤' }] };

console.log('\n[cloud-sync] クラウド保存層 回帰テスト');
const runs = [];

// P0-1: 全スナップショット項目(確定印/年末調整/賞与/カスタム給/onboard)がクラウドに載る
runs.push(T('P0-1: confirmed/nencho/bonus/payPatterns/onboard も pay_companies に保存される', async function () {
  const mock = makeMock({});
  const Store = loadStore(mock);
  const r = await Store.cloudSaveState(SNAP);
  ok(r.ok, '保存ok');
  const saved = mock.__calls.companyUpsert[0].data; // upsert({account_id,data:settings})→ .data
  ['confirmed', 'nencho', 'bonus', 'payPatterns', 'onboardDone', 'onboardOutput'].forEach(k => ok(saved[k] !== undefined, k + ' が保存されている'));
  ok(saved.employees === undefined, 'employeesはsettingsに含めない(別テーブル)');
}));

// P0-2: 同期前(load前)は差分削除しない=古い/空の端末が本番を消さない
runs.push(T('P0-2: 未同期(load前)は差分ハードデリートを実行しない', async function () {
  const mock = makeMock({ serverEmpIds: ['e1', 'e2', 'e3'] }); // サーバに3人居る
  const Store = loadStore(mock);
  // load せずに save(手元e1,e2のみ)。従来なら e3 を delete していた=消失バグ
  await Store.cloudSaveState(SNAP);
  ok(mock.__calls.deletes.length === 0, '未同期セッションでは delete を呼ばない(消さない)');
}));

// P0-2b: 同期後(load済)は差分削除する=正しく消えたempはクラウドからも消える
runs.push(T('P0-2b: 同期後(load済)は手元に無いempを差分削除する', async function () {
  const mock = makeMock({ serverEmpIds: ['e1', 'e2', 'e3'], serverEmps: [{ data: { id: 'e1' } }, { data: { id: 'e2' } }, { data: { id: 'e3' } }], companyData: { company: { name: 'A' } } });
  const Store = loadStore(mock);
  await Store.cloudLoadState(); // 同期する
  await Store.cloudSaveState(SNAP); // 手元は e1,e2 のみ → e3 を削除
  ok(mock.__calls.deletes.length === 1 && mock.__calls.deletes[0].indexOf('e3') >= 0, '同期後は e3 を削除: ' + JSON.stringify(mock.__calls.deletes));
}));

// P1-4: 保存失敗は {ok:false} を返す(「保存済」と嘘をつかない)
// ── ★2026-09-03 P0: 開いただけで 倉庫の従業員が 消えた(実測 6/10)★ ──────────────
//  正体= 新しい端末で ★保存が 読み込みより 先に 成功★→cloudSynced=true→次の保存で 差分削除。
//  直し= ①消してよいかは ★読めたか(cloudLoaded)★ で決める ②読み込みが 済むまで 保存を 保留。
//  ここは ★倉庫なしで CIで 毎回 回る★ 形の 見張り(実物で 数えるのは kyuyo/tests/load-before-delete-live.mjs)。
runs.push(T('★P0-race①: 読み込みが遅くて 保存が先でも クラウドの従業員を 消さない', async function () {
  const mock = makeMock({ loadDelay: 120, serverEmpIds: ['e1', 'e2', 'e3'], serverEmps: [{ data: { id: 'e1' } }, { data: { id: 'e2' } }, { data: { id: 'e3' } }], companyData: { company: {} }, companyUpdatedAt: null });
  const Store = loadStore(mock);
  // ★実物の 順番を そのまま 写す★=1本目が ★済んでから★ 2本目(実測 186ms あいだが 空いた)。
  //  同時に 走らせると 昔の形でも 緑に なる(2026-09-03 わざと戻して 確かめた)＝再現に ならない。
  // ★読めたら 手元の一覧も 入れ替わる★(app.js の applyCloudState)ので そこまで 写す。
  //  写さないと「読めた後の 保存が 古い一覧で 消す」= ★実物では 起きない★ 赤に なる。
  let ima = SNAP;
  if (Store.setSnapshotFn) Store.setSnapshotFn(function () { return ima; });
  const load = Store.cloudLoadState().then(function (st) {   // 読み込みは 遅い(まだ 返らない)
    if (st && st.employees) ima = Object.assign({}, SNAP, { employees: st.employees });
    return st;
  });
  await Store.cloudSaveState(ima);              // ★1本目の 自動保存(手元は e1,e2 だけ)が 成功
  await Store.cloudSaveState(ima);              // ★2本目 ← 昔は ここで e3 が 消えた
  await load;
  ok(mock.__calls.deletes.length === 0, '読み込み待ちの間に delete を呼ばない: ' + JSON.stringify(mock.__calls.deletes));
}));

runs.push(T('★P0-race②: 保留した保存は 読み込みの後に ★1回だけ★ 出る', async function () {
  const mock = makeMock({ loadDelay: 120, serverEmpIds: ['e1'], serverEmps: [{ data: { id: 'e1' } }], companyData: { company: {} }, companyUpdatedAt: null });
  const Store = loadStore(mock);
  Store.setSnapshotFn(function(){ return SNAP; });   // app.js と同じ=出す時に 新しい中身を もらう
  const load = Store.cloudLoadState();
  const s1 = Store.cloudSaveState(SNAP), s2 = Store.cloudSaveState(SNAP), s3 = Store.cloudSaveState(SNAP);
  await Promise.all([load, s1, s2, s3]);
  ok(mock.__calls.companyUpsert.length === 1, '3本 頼んでも 保存は 1回: ' + mock.__calls.companyUpsert.length + '回');
}));

runs.push(T('★P0-race③: 読み込みが 失敗した端末は 1人も 消さない', async function () {
  const mock = makeMock({ loadFail: true, serverEmpIds: ['e1', 'e2', 'e3'] });
  const Store = loadStore(mock);
  await Store.cloudLoadState().catch(function () { });   // 読めない(圏外・倉庫が死んでいる)
  // ★2本 続けて 出す★=1本目が 書けた事で「知っている」と 取り違えると 2本目で 消す(昔の形)。
  await Store.cloudSaveState(SNAP);
  await Store.cloudSaveState(SNAP);
  ok(mock.__calls.deletes.length === 0, '読めていないのに delete を呼んだ: ' + JSON.stringify(mock.__calls.deletes));
}));

runs.push(T('P1-4: 書込失敗時は ok:false を返す', async function () {
  const mock = makeMock({ failUpsert: true });
  const Store = loadStore(mock);
  const r = await Store.cloudSaveState(SNAP);
  ok(r.ok === false, '失敗を ok:false で返す(reason=' + r.reason + ')');
}));

// 楽観ロック: 読込後にクラウドのupdated_atが別端末で変わっていたら上書きせず conflict を返す
runs.push(T('楽観ロック: 別端末が後から更新→保存は conflict で上書きしない', async function () {
  let cua = '2026-07-17T00:00:00.000Z'; // 現在のクラウドupdated_at(可変)
  const mock = makeMock({ companyData: { company: { name: 'A' } }, companyUpdatedAt: () => cua });
  const Store = loadStore(mock);
  await Store.cloudLoadState(); // 読込=lastCompanyUpdatedAt を U0 に
  // 同じ値のまま保存 → 競合なし=保存される
  const r1 = await Store.cloudSaveState(SNAP);
  ok(r1.ok === true, '競合なしなら保存OK(reason=' + r1.reason + ')');
  const upsertsBefore = mock.__calls.companyUpsert.length;
  // 別端末がクラウドを更新(updated_atが進む) → 次の保存は conflict
  cua = '2026-07-17T09:00:00.000Z';
  const r2 = await Store.cloudSaveState(SNAP);
  ok(r2.ok === false && r2.reason === 'conflict', '別端末更新後は conflict(reason=' + r2.reason + ')');
  ok(mock.__calls.companyUpsert.length === upsertsBefore, 'conflict時は pay_companies を上書きしない');
}));
// ★P0根治: DB書式(…+00:00)とJS生成(…Z)の差で、外部変更なしの連続保存が誤conflictしない
runs.push(T('楽観ロック(P0): DB書式差(+00:00 vs Z)で誤conflictしない=連続保存が通る', async function () {
  const initialUA = '2026-07-20T00:00:00.000+00:00'; // DBが返す既存値(＋00:00)
  const mock = makeMock({ companyData: { company: { name: 'A' } }, companyUpdatedAt: initialUA, dbFormat: true });
  const Store = loadStore(mock);
  await Store.cloudLoadState();            // baseline = initialUA(DB書式)
  const r1 = await Store.cloudSaveState(SNAP); ok(r1.ok === true, 'save1 ok(reason=' + r1.reason + ')');
  // 外部変更なしの2回目(スクロール等の自動保存相当)。書式差で誤発火してはいけない。
  const r2 = await Store.cloudSaveState(SNAP);
  ok(r2.ok === true && r2.reason !== 'conflict', '2回目保存が誤conflictしない(reason=' + r2.reason + ')');
  const r3 = await Store.cloudSaveState(SNAP);
  ok(r3.ok === true && r3.reason !== 'conflict', '3回目も誤conflictしない(reason=' + r3.reason + ')');
}));
// 書式が違っても「本物の別端末更新」は依然 conflict で検出する(根治で検出力を落とさない)
runs.push(T('楽観ロック(P0): 書式差対応後も、本物の別端末更新は conflict を検出する', async function () {
  let ua = '2026-07-20T00:00:00.000+00:00';
  const mock = makeMock({ companyData: { company: { name: 'A' } }, companyUpdatedAt: () => ua });
  const Store = loadStore(mock);
  await Store.cloudLoadState();
  const r1 = await Store.cloudSaveState(SNAP); ok(r1.ok === true, 'save1 ok');
  ua = '2026-07-20T09:00:00.000+00:00'; // 別端末が後から更新
  const r2 = await Store.cloudSaveState(SNAP);
  ok(r2.ok === false && r2.reason === 'conflict', '本物の別端末更新は conflict(reason=' + r2.reason + ')');
}));
// 初回(未load/クラウド空)は競合判定せず保存できる(新規アカウント)
runs.push(T('楽観ロック: 初回(load前)は競合扱いにせず保存できる', async function () {
  const mock = makeMock({}); // クラウド空
  const Store = loadStore(mock);
  const r = await Store.cloudSaveState(SNAP);
  ok(r.ok === true, '初回保存OK(reason=' + r.reason + ')');
}));

// ── K4: Store.getLedger(pay_ledger 読取・count:'exact' 切れ検知) ──
// HANDOFF §1: count > data.length なら「全部読めていない」= truncated:true(静かな過少を検出)
runs.push(T('K4 getLedger: 全行読めた時 truncated:false・rows/count 一致', async function () {
  const rows = [
    { id: 'l1', employee_id: 'e1', ymd: '2026-07-03', data: { uriage: 100000 } },
    { id: 'l2', employee_id: 'e1', ymd: '2026-07-05', data: { minutes: 480 } },
    { id: 'l3', employee_id: 'e2', ymd: '2026-07-06', data: { amount: 5000 } }
  ];
  const mock = makeMock({ ledgerRows: rows, ledgerCount: 3 });
  const Store = loadStore(mock);
  const r = await Store.getLedger('2026-07-01', '2026-07-31');
  ok(r.rows.length === 3, 'rows=3件: ' + r.rows.length);
  ok(r.count === 3, 'count=3: ' + r.count);
  ok(r.truncated === false, '切れていない(truncated:false): ' + r.truncated);
  ok(!r.error, 'errorなし');
}));

runs.push(T('K4 getLedger: サーバ上限で切れたら truncated:true(count>rows)', async function () {
  // Supabase既定1000行で切れた状況: 実データ1500件だが1000件しか返らない
  const rows = Array.from({ length: 1000 }, (_, i) => ({ id: 'l' + i, employee_id: 'e1', ymd: '2026-07-03', data: {} }));

// ── K4: Store.countLedger(行を読まずに件数だけ) ──
//  ★何に使うか★＝「台帳から取り込む」を出すか出さないかだけ。だから ★head:true(本文なし)★。
//  ★読めない を 0件 にしない★（0件＝本当に無い／null＝分からない。どちらでも呼び手は「出さない」）
runs.push(T('K4 countLedger: 件数だけ返す・★行は読まない(head:true)★', async function () {
  const mock = makeMock({ ledgerRows: [], ledgerCount: 5 });
  const Store = loadStore(mock);
  const r = await Store.countLedger('2026-08-01', '2026-08-31');
  ok(r.count === 5, 'count=5: ' + r.count);
  ok(!r.error, 'errorなし');
  const sel = mock.__calls.selects.filter(x => x.table === 'pay_ledger').pop();
  ok(sel && sel.opts.head === true, '★head:true で呼んでいない(行を読んでしまう)★: ' + JSON.stringify(sel && sel.opts));
  ok(sel && sel.cols === 'id', '読む列が id ではない: ' + (sel && sel.cols));
}));

runs.push(T('K4 countLedger: ★読めない時は count:null（0件にしない）★', async function () {
  const mock = makeMock({ ledgerRows: [], ledgerError: { message: '権限がありません' } });
  const Store = loadStore(mock);
  const r = await Store.countLedger('2026-08-01', '2026-08-31');
  ok(r.count === null, '★読めないのに 0件と言っている★: ' + JSON.stringify(r));
  ok(!!r.error, '理由(error)が付いていない');
}));
  const mock = makeMock({ ledgerRows: rows, ledgerCount: 1500 });
  const Store = loadStore(mock);
  const r = await Store.getLedger('2026-07-01', '2026-07-31');
  ok(r.count === 1500 && r.rows.length === 1000, 'count1500 > rows1000');
  ok(r.truncated === true, '★切れ検知 truncated:true(合計を静かに過少にしない): ' + r.truncated);
}));

runs.push(T('K4 getLedger: エラー時は空+error(嘘の空集計を返さない)', async function () {
  const mock = makeMock({ ledgerError: { message: 'permission denied' } });
  const Store = loadStore(mock);
  const r = await Store.getLedger('2026-07-01', '2026-07-31');
  ok(r.rows.length === 0 && r.count === 0, '空');
  ok(r.error === 'permission denied', 'errorを載せる: ' + r.error);
  ok(r.truncated === false, 'エラー時 truncated:false');
}));


/* ★★この 3本は「壊して 赤」まで 見た（2026-09-15）★★
   ★壊した 形を そのまま 残す★＝次に 書き直す 人が ★何を 守っていたか★を 読める:
     ①… store.js の ★if(saveHold) → if(false)★        ⇒ 19 passed, 1 failed（赤は ①だけ）
     ②… store.js の ★if(!iru) → if(true)★              ⇒ 19 passed, 1 failed（赤は ②だけ）
     ③… 保留が 無い道の return を ★{ok:false} に 差替え★ ⇒ 19 passed, 1 failed（赤は ③だけ）
   ★1本ずつ 壊した★（まとめて 壊すと どれが どれを 守ったか 分からない）／
   ★赤は 毎回 1本だけ★（重なっていない）／★戻して 全部 緑★まで 見た。 */

/* ★★P0-maboroshi: 明細の 保存も 読み込みを 待つ（2026-09-15）★★
   ★見つけた 害★＝ログインの 直後、state は まだ ★初期値の『従業員 1』1人★。
     そこで 保存が 走ると ★明細だけ 待たずに 書かれ★、後から 読み込みが 着いて
     その人が 消える ⇒ ★書かれた 明細が 持ち主を 失う（孤児）★。
     数えた … 試験の 倉庫 ★孤児 3,599行★／★本番 明細 12行中 9行が 孤児★。
   ★保存の 入口は 2本★＝(a) cloudSaveState（2026-09-03 から 保留）／(b) savePayslip（★素通りだった★）。
   ★字では 縛らない★（「saveHold の 字が 在るか」では また 素通りする）＝★動きで 縛る★。 */
runs.push(T('P0-maboroshi①: ★読み込み中に 書いた 明細は 倉庫に 書かれない★（幻の人）', async function () {
  const mock = makeMock({ loadDelay: 60, serverEmps: [{ data: { id: 'e9', name: '本物' } }] });
  const Store = loadStore(mock);
  Store.setSnapshotFn(() => ({ employees: [{ id: 'e9', name: '本物' }] }));   /* 読み込み後の 姿 */
  const yomi = Store.cloudLoadState();                       /* ★読み込みを 始める＝保留が 立つ★ */
  const r = await Store.savePayslip('2026-06', 'maboroshi1', { name: '従業員 1' });
  await yomi;
  ok(mock.__calls.slipUpsert.length === 0, '★幻の人の 明細が 書かれてしまった★');
  ok(r && r.reason === 'held-skipped-maboroshi', '★書かなかった 訳を 言っていない★（出たのは ' + JSON.stringify(r) + '）');
}));

runs.push(T('P0-maboroshi②: ★読み込み後に 居る人の 明細は ちゃんと 書かれる★（本物を 落とさない）', async function () {
  const mock = makeMock({ loadDelay: 60, serverEmps: [{ data: { id: 'e9', name: '本物' } }] });
  const Store = loadStore(mock);
  Store.setSnapshotFn(() => ({ employees: [{ id: 'e9', name: '本物' }] }));
  const yomi = Store.cloudLoadState();
  await Store.savePayslip('2026-06', 'e9', { name: '本物' });
  await yomi;
  ok(mock.__calls.slipUpsert.length === 1, '★本物の 明細が 書かれていない★（' + mock.__calls.slipUpsert.length + '件）');
  ok(mock.__calls.slipUpsert[0].employee_id === 'e9', '★別の人を 書いている★');
}));

runs.push(T('P0-maboroshi③: ★読み込みを していない時は そのまま 書く★（消す より 安全側）', async function () {
  const mock = makeMock({});
  const Store = loadStore(mock);
  await Store.savePayslip('2026-06', 'e1', { name: '山田' });
  ok(mock.__calls.slipUpsert.length === 1, '★保留が 無いのに 書かれていない★');
}));

/* ★★④は 書いたが ★消しました★（2026-09-15）＝★守る物が 無かった★★★
   書いた物 … 「読み込みが 失敗しても 保留は 解ける（永久に 待たない）」
   ★壊しても 緑のままだった★＝★見張りに なっていなかった★。
   ★訳を 2つ 立てて 実際に 走らせて 決めた★（★前提で 決めない★）:
     ㋒ 済んだ 約束が 残るだけ … 次の 保存は すぐ 解ける＝★客には 何も 起きない★
     ㋓ 失敗した 約束が 残る   … その後の 保存が 全部 失敗の 道＝★明細が 二度と 保存されない★
   ★測った★＝store.js の 解きを わざと 外し、★読み込みを 失敗させた 後に もう 1回 保存★:
     ⇒ ★「おわった」／倉庫に 書いた回数 1★＝★客の 明細は ちゃんと 書かれる★＝★㋒★
   ⇒ ★守る 物が 無い＝消す★。★緑の 顔を した 見張りを 残すと「4本 守られている」と 思わせる★。
   ★次に 同じ物を 書きたくなった 人へ★＝
     ★saveHold を null に 戻すかは 客には 出ません★（約束そのものは 必ず 済む）。
     ★見張りは 客に 起きる 事で 縛る★＝中の 変数の 姿では 縛らない。
   ★保留が「1回だけ 出る」事は 別の 試験が 既に 見ています★＝★P0-race②★（この 上に 在る）。 */

/* ★★★読み込みが 始まる ★前★ の 隙（2026-09-28）★★★
   ★因（8日 追って 確定した 物）★
     `kyuyo/js/auth.js` の afterLogin は
       ① 使える／止まって いる を 読む（★倉庫へ 1往復★）
       ② `PayslipReloadCloud()` … ここで 初めて `cloudLoadState()` が 呼ばれる
     ⇒ ★①の 間は `saveHold` が まだ 立って いない＝誰も 保存を 止めて いない★
   ★実測（09-27）★ … 覆い 14:55:23.692（hikae=null／neverSynced=true）
                    読み込み kaime=1 14:55:24.545（★0.853秒 後★）
   ★1回 conflict に なると 控えは 二度と 新しく ならない★（conflict の 道は doSave に 行かない）
     ⇒ ★開き直すまで 全部 conflict★（実測＝覆い 65回／控えは 65回とも 同値）
   ★★ここで 縛る 物★★ … ⑴隙が 閉まる ⑵★永久に 待たない★ */
runs.push(T('★隙①: 読み込みを 呼ぶ ★前★ に 保存が 走っても 誤 conflict に しない', async function () {
  /* 倉庫に 既に データが 在る（companyUpdatedAt 在り）＝★前は ここで 必ず conflict★ */
  const mock = makeMock({ companyUpdatedAt: '2026-09-27T13:23:47.938+00:00', loadDelay: 120, companyData: { name: 'クラウドのA' } });
  const Store = loadStore(mock, { machiMs: 5000 });
  Store.setSnapshotFn(() => SNAP);
  const hozon = Store.cloudSaveState(SNAP);       // ★読み込みより 先★
  await new Promise(r => setTimeout(r, 60));      // ★①の 往復ぶん 遅れて★
  const yomi = Store.cloudLoadState();            // ★ここで やっと saveHold が 立つ★
  const [r] = await Promise.all([hozon, yomi]);
  ok(!(r && r.reason === 'conflict'), '★読み込み前の 保存が conflict に なった★（出たのは ' + JSON.stringify(r) + '）');
  const m = Store.machiNoKazu();
  ok(m.kai > 0, '★待って いません＝隙の 道を 通って いない＝この 試験は 何も 見て いない★（' + JSON.stringify(m) + '）');
  ok(m.kire === 0, '★待ち切れた＝上限を 超えた★（' + JSON.stringify(m) + '）');
  /* ★★待った ms も 縛る★★（2026-09-28・指示役1 の ②）
     ★訳★ … ★これは 客が 開いた 直後の 道★＝★長いと『押したのに 何も 起きない』に 見える★
     ⇒ ★回数だけでは 客の 速さは 分かりません★ */
  ok(m.ms.length > 0, '★待った ms を 1件も 控えて いない＝客の 速さが 出せない★（' + JSON.stringify(m) + '）');
  ok(m.msSaidai != null && m.msSaidai < 2000, '★待ちが 長すぎる（客に 出ます）★（最大 ' + m.msSaidai + 'ms）');
}));

runs.push(T('★隙②: 読み込みが ★来なくても★ 永久に 待たない（上限で 今までの 道に 出る）', async function () {
  /* ★`cloudLoadState` を ★一度も 呼ばない★★＝読み込みが 来ない 端末 */
  /* ★★上限は ★刻み（200ms）の 10倍★ に する★★
     ＝★刻みが 1回しか 回らない 窓では ★下の『往復の 数』は 何も 見て いません★★
       （★09-28 実測＝上限 400ms だと 刻み 2回＝壊しても 緑だった★） */
  const mock = makeMock({ companyUpdatedAt: '2026-09-27T13:23:47.938+00:00' });
  const Store = loadStore(mock, { machiMs: 2000 });
  Store.setSnapshotFn(() => SNAP);
  const t0 = Date.now();
  const r = await Store.cloudSaveState(SNAP);
  const kakatta = Date.now() - t0;
  ok(kakatta < 6000, '★上限で 出て いません＝永久に 待つ 恐れ★（' + kakatta + 'ms）');
  ok(r && r.ok === false && r.reason === 'conflict', '★上限の 後は 今までどおり conflict で 止める★（出たのは ' + JSON.stringify(r) + '）');
  const m = Store.machiNoKazu();
  ok(m.kire > 0, '★待ち切れた印が 立って いない★（' + JSON.stringify(m) + '）');
  ok(m.kai >= 8, '★刻みが 足りない＝下の『往復の 数』が 何も 見て いません★（待った ' + m.kai + '回）');
  /* ★★待つ 輪が ★通信を 増やして いない★★★（2026-09-28・★踏みかけた 穴★）
     `curUid()` は `getUser()`＝★倉庫へ 問い合わせる★。
     ★刻み 200ms × 上限 8秒★ で 呼び直すと ★1回の 保存で 最大 40往復★ に なる。
     ⇒ ★★『待つ』の 代金を 数えないと 気づけません★★
     ★1つの 保存＝★入口を 訊くのは 1回／実際に 書く時に もう 1回★★ ⇒ ★多くて 3回★ */
  ok(mock.__calls.getUser.length <= 3,
    '★待つ 輪が 入口を 何度も 訊いて います＝客の 通信が 増えます★（'
      + mock.__calls.getUser.length + '回／待った ' + m.kai + '回）');
}));

runs.push(T('★隙③: 入口を 通って いない時は ★1回も 待たない★（ログイン前を 遅くしない）', async function () {
  const mock = makeMock({ noUser: true, companyUpdatedAt: '2026-09-27T13:23:47.938+00:00' });
  const Store = loadStore(mock, { machiMs: 5000 });
  const t0 = Date.now();
  await Store.cloudSaveState(SNAP);
  /* ★時計の 上限は 待つ 上限（5000ms）より 短く 取る★＝待てば 必ず 5秒 以上＝4秒で 捕まる。前は 1秒＝機械が 混むと 待たなくても 越えて 網で 揺れた（10-24 実測：6本 同時 ×3 で 18回中 5〜12回 赤・単独は 5/5 緑）。
     本当の 守りは 下の『待った 回数 0』。 */
  ok(Date.now() - t0 < 4000, '★入口を 通って いないのに 待った★（' + (Date.now() - t0) + 'ms）');
  ok(Store.machiNoKazu().kai === 0, '★待った 回数が 0 でない★（' + JSON.stringify(Store.machiNoKazu()) + '）');
}));

/* ★★★㋑＝★読んだ 後★ に 自分の 書きで 自分が 弾かれる 窓★★★（2026-09-28・★実測から★）
   ★実物（WebKit run `36343338113`）★
     `★覆いの その場（2回目）★ souko=…19:15:35.12 ★hikae=…19:15:34.71★
        onajiShunkan=false ★neverSynced=false★`
     ⇒ ★読み込みは 済んで いる／★控えが 0.41秒 古い だけ★★
   ★指示役1 が 数えた 分母（同じ 走り）★
     保存(POST) ★788本★／★重なった 組 10455組★／★同時に 飛んで いた 最大 45本★
     ★『自分で 自分を 弾ける 組』1組★（★同じ 束の `pay_employees` が まだ 返って いない★）
   ★★ここで 縛る 物★★
     ★束の 他の 書きが 遅れても ★次の 保存は 誤 conflict に しない★★ */
runs.push(T('★㋑: 束の 他の 書きが 遅れても ★次の 保存を 誤 conflict に しない★（自分で 自分を 弾かない）', async function () {
  /* ★dbFormat＝倉庫が 書いた 値を 読み戻す（本物と 同じ 形）／`empDelay`＝②だけ 300ms 遅らせる★
     ★倉庫に 先に 行が 在る★＝読み込みで 控えが ★null では なく なる★
     ⇒ ★★壊した 時の 字が 実物と 同じ `neverSynced=false` に なる★★
       （実物＝WebKit run `36343338113` の 覆い 2回目） */
  const mock = makeMock({ dbFormat: true, empDelay: 300, companyUpdatedAt: '2026-09-27T19:15:00.000+00:00', companyData: { name: 'A' } });
  const Store = loadStore(mock);
  /* ★先に 1回 読んで おく★＝★`neverSynced` の 道を 通らない＝★㋑ だけを 見る★★ */
  await Store.cloudLoadState();
  /* ★★★1回目を ★待たない★★★＝★待つと 窓が 閉じて この 試験は 何も 見ません★
     （★09-28 実測＝`await` して いた 形は ★わざと 壊しても 緑★だった★） */
  const ichiP = Store.cloudSaveState(SNAP);        /* ★①は すぐ 着く／②は 300ms 掛かる★ */
  await new Promise((r) => setTimeout(r, 120));    /* ★①の 後・②の 前＝★窓の 中★★ */
  const niP = Store.cloudSaveState(SNAP);          /* ★2回目が ここで `select updated_at` する★ */
  const [ichi, ni] = await Promise.all([ichiP, niP]);
  ok(ichi.ok, '★1回目が 保存できて いない★（' + JSON.stringify(ichi) + '）');
  const h = Store.hikaeNoKazu();
  ok(h.hayaku > 0, '★束を 待たずに 控えた 回数が 0＝この 試験は 何も 見て いません（未測定）★（' + JSON.stringify(h) + '）');
  ok(!(ni && ni.reason === 'conflict'),
    '★★自分の 書きで 自分が 弾かれました★★（出たのは ' + JSON.stringify(ni) + '）');
  ok(ni.ok, '★2回目が 保存できて いない★（' + JSON.stringify(ni) + '）');
}));

/* ★★★㋒＝★控えを どこで 入れても 残る 窓★（★行き帰りの ずれ★）★★★（2026-09-28・指示役1 の ③）
   ★実測（指示役1）★ … `pay_companies` GET ★208〜239ms★／POST ★627〜643ms★
   ⇒ ★倉庫が 書いた 瞬間と 端末が 知る 瞬間は ★必ず ずれる★★
   ⇒ ★★『いつ 控えるか』では 解けない＝『★何を 比べるか★』を 変えた★★
   ★ここで 縛る 物★ … ★会社の 書きの ★返りが 遅れても★ 次の 保存を 誤 conflict に しない★ */
/* ★★★棚（★まだ 作って いない 段★）＝★列が 無い 世界でも 名簿の 門が 働くか★★★（2026-09-28・指示役1 の ③）
   ★何が 心配か★ … 保存を ★1本ずつ 並べた★ ので、
     ★この 段（㋒）の 窓＝『会社の 書きの 返りを 待つ 間に 次の 保存が 走る』は ★構造的に 開きません★★
   ⇒ ★★＝★名簿の 門（`okuttaNoKazu().toshita`）は この 道では ★1回も 押されません★★★
   ⇒ ★★＝『在るのに 効いて いるか 分からない 門』に なり得ます★★
   ★★要る／要らないは ★数で★ 決めます（★積んだ まま 腐らせない★＝指示役1 の 字）★★
     ・★CI の 片づけ ⑤-3 で `matta`（待たせた）が ★1回以上★ 付いた★
       ⇒ ★列は 本当に 重なりを 止めて いる★ ⇒ ★★この 棚は ★要る★★（★名簿の 門を 別の 道で 1回 押す 段を 作る★）
     ・★`matta` が ★0 の まま★★
       ⇒ ★重なりが そもそも 起きて いない★ ⇒ ★★この 棚は ★要らない★★
          ＋★★その時は ★列の 直し 自体が 未測定★★＝★そちらが 先★
   ★★下の 2つの `ok` の 役★★（★1行だけ 見て 強さを 判じない★）
     ⑴★分母★ … 重なりを ★頼めたか★（名簿の 門 or 列が 1回でも 働いたか）＝★空振りなら 赤★
     ⑵★★結果★★ … ★誤 conflict が 出て いないか（★無条件★）★＝★守りが 全部 壊れたら ここが 赤★ */
runs.push(T('★㋒: 会社の 書きの ★返りが 遅れても★ 次の 保存を 誤 conflict に しない（残った 窓）', async function () {
  const mock = makeMock({ dbFormat: true, companyReplyDelay: 400, companyUpdatedAt: '2026-09-27T19:15:00.000+00:00', companyData: { name: 'A' } });
  const Store = loadStore(mock);
  Store.setSnapshotFn(() => SNAP);
  await Store.cloudLoadState();                    /* ★先に 読む＝控えが null では なく なる（門を 通る）★ */
  const ichiP = Store.cloudSaveState(SNAP);        /* ★倉庫は すぐ 上がる／返りは 400ms 後★ */
  await new Promise((r) => setTimeout(r, 150));    /* ★★返りの 前＝残った 窓の 中★★ */
  const niP = Store.cloudSaveState(SNAP);
  const [, ni] = await Promise.all([ichiP, niP]);
  const o = Store.okuttaNoKazu();
  /* ★★★守りが ★2枚★に なりました★★★（2026-09-28・★保存を 列に した 後★）
     ★1枚目（新）★ … ★保存を 1本ずつ 並べる★ ⇒ ★★この 窓（前の 保存の 返り待ち）は ★構造的に 開きません★★★
       ＝★2本目は 1本目が 返ってから 走る＝★重なりが 起きない★
     ★2枚目（元）★ … ★自分が 送った 値の 名簿★（`okuttaNoKazu().toshita`）
       ＝★別の 道（読み込みと 保存が 重なる 等）では まだ 働きます★
     ⇒ ★★＝『名簿の 門が 0回』は ★穴では なく ★列が 先に 塞いだ★ 印★★
     ⇒ ★★但し ★どちらも 0回 なら この 試験は 空振り★★＝★そこは 今まで通り 赤に します★
     ★★P0 の 判じ（誤 conflict に しない）は 1文字も 変えて いません★★ */
  const q = (typeof Store.retsuNoKazu === 'function') ? Store.retsuNoKazu() : null;
  ok(o.toshita > 0 || (q && (q.matta > 0 || q.tatanda > 0)),
    '★どちらの 守りも 働いて いません＝この 試験は 何も 見て いません（未測定）★'
    + '（名簿の 門 ' + JSON.stringify(o) + '／列 ' + JSON.stringify(q) + '）');
  ok(!(ni && ni.reason === 'conflict'),
    '★★返りの 前に 自分で 自分を 弾きました★★（出たのは ' + JSON.stringify(ni) + '）');
}));

/* ★★★㋓＝★門（指示役1 が 止めた P0）★★★（2026-09-28）
   ★名簿を そのまま 使うと こう なる★
     ㋐読み込む 前の 端末（控え null・中身は ほぼ 空）が 保存 → ★T1 を 送る★
     ㋑同じ 端末が もう 一度 保存 → `cloudUA=T1`／控えは ★まだ null★
        ⇒ ★T1 は 自分の 名簿に 在る★ ⇒ ★通って しまう★
     ⇒ ★★空の 端末が 本番の 確定印・年末調整・会社設定を 黙って 巻き戻す★★
   ★ここで 縛る 物★ … ★読み込む 前は ★2回目も 必ず 弾く★★ */
runs.push(T('★㋓: ★倉庫には 書けて 返りが 落ちた★ 後でも ★読んで いない 端末は 必ず 弾く★（巻き戻さない）', async function () {
  /* ★★この 形で なければ 門を ★1回も 通りません★★（★09-28 実測＝門を 外しても 緑だった★）
     ★訳★ … ⑴★弾かれた 保存は 名簿に 何も 入れない★（送る 前に 弾かれる）
             ⑵★書けて 返れば 控えが 埋まる★
     ⇒ ★★『名簿に 在る／控えは null』は ★倉庫には 書けて 返りが 落ちた 時★だけ★★
     ★倉庫は 空から 始める★＝1回目は 弾かれずに ★送れる★（＝名簿に 入る）
     ★上限を 短く★＝『読み込み前の 隙』の 待ちで 時間を 食わない（★別の 用件★） */
  const mock = makeMock({ dbFormat: true, companyStoredButError: true });
  const Store = loadStore(mock, { machiMs: 100 });
  Store.setSnapshotFn(() => SNAP);
  const ichi = await Store.cloudSaveState(SNAP);
  ok(ichi && ichi.ok === false, '★1回目が 失敗に なって いない＝この 試験の 前提が 崩れて います★（' + JSON.stringify(ichi) + '）');
  ok(mock.__calls.companyUpsert.length === 1, '★1回目が 送られて いない＝名簿が 空＝門を 通りません★（' + mock.__calls.companyUpsert.length + '本）');
  const o = Store.okuttaNoKazu();
  ok(o.meibo > 0, '★名簿が 空＝この 試験は 門を 1回も 通りません（未測定）★（' + JSON.stringify(o) + '）');
  /* ★★2回目★★＝倉庫には T1 が 在る／★控えは まだ null★／★名簿には T1 が 在る★ */
  const ni = await Store.cloudSaveState(SNAP);
  ok(ni && ni.ok === false && ni.reason === 'conflict',
    '★★読んで いない 端末が 通りました＝本番の 確定印・年調・会社設定を 巻き戻せます★★（出たのは ' + JSON.stringify(ni) + '）');
  ok(ni.neverSynced === true, '★`neverSynced` が 立って いない＝画面の 文言が 変わります★（' + JSON.stringify(ni) + '）');
  ok(mock.__calls.companyUpsert.length === 1, '★2回目も 会社の 行を 書いて います＝巻き戻して います★（' + mock.__calls.companyUpsert.length + '本）');
}));

/* ★★★㋔: ★消した 人が ★前の 保存★で 書き戻らない★★★（2026-09-28・★本番の 赤から★）
   ★実測（WebKit `36441683363`／押し `ef49647`／`soshitsu-ui`）★
     ⑤-3 差分削除 … ★走った 32回／読み込めて いない 0回／手元が 空 0回★ ⇒ ★㋒（走って いない）は 死亡★
     ⑥-2 … DELETE ★1本★（消せと 言った id ★1件★）／★頼んだ 1件・消えた 1件（合う）★ ⇒ ★㋑（消せて いない）は 死亡★
           ★★㋐＝消せと 言った id（`e592de8zk`）が ★後から 着いた 書きに 入って いた★★
     ⑥ … ★残り 1人★
   ★客に 出る 形★
     ★人を 消すと ★消す 前の 名簿を 積んだ 保存が まだ 飛んで います★★
     ⇒ ★それが 消した 後に 着くと ★消した 人が 復活します★★
     ⇒ ★画面には「『◯◯』を 削除しました」と 出た まま★（`app.js:5545`〜＝★頭の 1文は 無条件★）
   ★この 段が 見る 物★ … ★倉庫（偽）の 棚に ★消した 人が 残って いないか★★
     ＝★『送った 本数』でも『返り値』でも なく ★最後に 棚に 誰が 居るか★★
   ★★ブラウザも 本物の 倉庫も 使いません★★＝★毎回 機械が 押せます★ */
runs.push(T('★★㋔: 消した 人が ★前の 保存★で 書き戻らない（客の 穴）★★', async () => {
  const AB = Object.assign({}, SNAP, { employees: [{ id: 'eA', name: 'A' }, { id: 'eB', name: 'B' }] });
  const A = Object.assign({}, SNAP, { employees: [{ id: 'eA', name: 'A' }] });
  const mock = makeMock({
    serverEmpIds: ['eA', 'eB'],
    serverEmps: [{ data: { id: 'eA' } }, { data: { id: 'eB' } }],
    companyData: { company: {} }, companyUpdatedAt: '2026-09-28T00:00:00Z', dbFormat: true,
    empDelay: 150,                 /* ★人の 書きだけ 遅らせる＝★飛んで いる 保存★を 作る★ */
  });
  const Store = loadStore(mock, { machiMs: 100 });
  Store.setSnapshotFn(() => AB);
  await Store.cloudLoadState();    /* ★読み込めた＝差分削除の 門を 通す★ */
  ok(mock.__tana().indexOf('eB') >= 0, '★前提が 崩れて います＝棚に eB が 居ません★');
  /* ⑴★消す前の 名簿で 保存を 出す（まだ 待たない＝飛んで いる 状態）★ */
  const mae = Store.cloudSaveState(AB);
  /* ⑵★人を 消して もう 1回 保存＝ここで 差分削除が 走る★ */
  Store.setSnapshotFn(() => A);
  await Store.cloudSaveState(A);
  /* ★★中途の 棚は 見ません★★（2026-09-28＝★一度 そこで 落として 訳を 誤りました★）
     ★訳★ … ★前の 保存の 書きが 着く のは ★消しの 前か 後か 時刻で 変わります★★
       ⇒ ★中途で 落とすと『差分削除が 効いて いない』と ★嘘の 訳★が 出ます★
     ⇒ ★★見るのは ⑴★消しが 走ったか★（決まって います）／⑵★最後に 棚に 誰が 居るか★★ */
  ok(mock.__calls.deletes.length >= 1, '★差分削除が 走って いません＝この 段は 何も 測れません（未測定）★');
  ok(mock.__calls.deletes.some((a) => (a || []).indexOf('eB') >= 0),
    '★消せと 言った 相手に eB が 入って いません＝この 段は 別の 事を 測って います（未測定）★（'
    + JSON.stringify(mock.__calls.deletes) + '）');
  /* ⑶★飛んで いた 保存が 後から 着く★ */
  await mae;
  await new Promise((r) => setTimeout(r, 250));
  ok(mock.__tana().indexOf('eB') < 0,
    '★★消した 人（eB）が ★前の 保存★で 書き戻りました＝★客の 穴★★（今 棚に 居るのは '
    + JSON.stringify(mock.__tana()) + '）');
}));


/* ★★★⑦-応答落ち: 倉庫には書けて 返りだけ落ちた後、2回目の保存を 誤conflictにしない★★★（2026-10-03・指示役）
   ★何が怖いか★ … 条件付きupdateにした後、「線が約19秒で落ちる」で ★応答だけ★ 落ちると、
     倉庫は自分が送った now に進むが 控えは古いまま → 次の .eq(古い控え) が0行 → 見えて控えと違う →
     ★conflict★ に見える。でも書いたのは自分。朝直した①が別の道から戻る。
   ★縛る物★ … 自分が送った値の名簿（送る前の now も入る・Date.parseで字形正規化）を見て 誤conflictにしない。 */
runs.push(T('★⑦応答落ち: 倉庫に書けて返りが落ちた後、2回目の保存は誤conflictにしない', async function () {
  const o = { dbFormat: true, companyData: { name: 'A' }, companyUpdatedAt: '2026-10-03T00:00:00.000+00:00' };
  const mock = makeMock(o);
  const Store = loadStore(mock);
  await Store.cloudLoadState();                 // 控え=initialUA(DB書式)
  o.companyStoredButError = true;               // 1回目＝倉庫には書けて 返りが落ちる
  const r1 = await Store.cloudSaveState(SNAP);
  ok(r1.ok === false, '1回目は返り落ちで ok:false（' + JSON.stringify(r1) + '）');
  o.companyStoredButError = false;              // 返りは戻った（倉庫は自分のnowに進んでいる）
  const r2 = await Store.cloudSaveState(SNAP);
  ok(!(r2 && r2.reason === 'conflict'), '★2回目が自分の書きで誤conflictした（出たのは ' + JSON.stringify(r2) + '）');
  ok(r2.ok === true, '★2回目が保存できていない（' + JSON.stringify(r2) + '）');
}));

/* ★★★⑦-ログイン切れ: 0行かつ行が見えない時は conflict でも no-user でもなく 帯が出る理由で返す★★★（2026-10-03・指示役）
   ★退化を作らない★ … 「見えない→no-user」は app.js で黙る（帯が出ない）＝使用中に切れた人を黙らせる。
     今(upsert)も RLS で転んで帯が出る。直し後も帯が出る形を保つ＝sync-check-failed（app.js:6644 で帯）。 */
runs.push(T('★⑦ログイン切れ: 0行かつ行が見えない＝conflictにせず no-userにもせず sync-check-failed（帯）', async function () {
  const o = { dbFormat: true, companyData: { name: 'A' }, companyUpdatedAt: '2026-10-03T00:00:00.000+00:00' };
  const mock = makeMock(o);
  const Store = loadStore(mock);
  await Store.cloudLoadState();                 // 控え=initialUA（この時点では見える）
  o.hideCompanyRow = true;                       // ★使用中にログインが切れた＝行が見えない★
  const r = await Store.cloudSaveState(SNAP);
  ok(r.ok === false, 'ok:false（' + JSON.stringify(r) + '）');
  ok(r.reason !== 'conflict', '★conflictにした＝ログイン切れを別端末更新と嘘をつく（' + JSON.stringify(r) + '）');
  ok(r.reason !== 'no-user', '★no-userにした＝帯が出ず黙る退化（' + JSON.stringify(r) + '）');
  ok(r.reason === 'sync-check-failed', '★帯が出る理由(sync-check-failed)で返していない（出たのは ' + r.reason + '）');
}));

/* ★★★⑦-TOCTOU: ★新しい0行follow-upの名簿分岐★だけを縛る★★★（2026-10-03・指示役）
   事前SELECTが捕まえない隙＝SELECTは控えと同じ値を返す（通す）→その後、本書きの .eq(控え) の前に
   自分の別の書き(この now)が倉庫へ着く→0行→follow-up select は自分送りの値→conflictにせず控えを進め1回で通る。
   ★この分岐を外すと（--waza相当）follow-up値!=控え で conflict に化ける＝下で手で確かめた（赤）。 */
runs.push(T('★⑦TOCTOU: 事前SELECT後・本書き前に自分の書きが着いても、新path名簿で誤conflictにしない', async function () {
  const o = { dbFormat: true, companyData: { name: 'A' }, companyUpdatedAt: '2026-10-03T01:00:00.000+00:00' };
  const mock = makeMock(o);
  const Store = loadStore(mock);
  await Store.cloudLoadState();                 // 控え=initialUA
  const rA = await Store.cloudSaveState(SNAP);  // save A（通常）→ 控え=nowA・名簿に nowA
  ok(rA.ok === true, 'save A ok（' + JSON.stringify(rA) + '）');
  o.gapBumpStored = true;                        // ★隙に自分の書き(nowB)が着く★＝本書きの直前に storedUA を進める
  const rB = await Store.cloudSaveState(SNAP);   // save B：pre-check は控えと同値で通る→本書き0行→follow-upは自分送り
  ok(!(rB && rB.reason === 'conflict'), '★新pathが自分の書きを誤conflictにした（出たのは ' + JSON.stringify(rB) + '）');
  ok(rB.ok === true, '★save B が通っていない（' + JSON.stringify(rB) + '）');
}));

/* ★★★⑦-連鎖: 応答落ちが ★続いて★ も 控えが前進し、収まれば通る（自分で自分を弾き続けない）★★★（2026-10-03・指示役）
   ★fuyo-ui で 1回 踏んだ赤（控えが止まり souko だけ進む conflict 連鎖）が、直しの狙いの真ん中。
     線が落ちた間 会社の書きの応答が 連続で 落ちる＝倉庫は自分のnowに進む／控えは返らず古いまま。
     ★縛る物★＝毎回 事前SELECTの自分送り分岐で控えが ★1つずつ前進★し、落ちが収まれば ★保存が通る★。
   ★控えが前進しない＝conflict連鎖＝赤★（＝直す前の穴 or 新path穴。どちらでも ここで止める）。 */
runs.push(T('★⑦連鎖: 応答落ちが続いても 控えが前進し 連鎖しない（収まれば通る）', async function () {
  const o = { dbFormat: true, companyData: { name: 'A' }, companyUpdatedAt: '2026-10-03T02:00:00.000+00:00' };
  const mock = makeMock(o);
  const Store = loadStore(mock);
  await Store.cloudLoadState();                 // 控え=U0
  o.companyStoredButError = true;               // ★線落ちが続く＝会社の書きの応答が連続で落ちる★
  let last = Store.okuttaNoKazu().toshita, stuck = 0;
  for (let i = 0; i < 6; i++) {
    await new Promise((r) => setTimeout(r, 3));  // ★実機は 保存が ≥500ms 間隔＝now が別の時刻★（mock が速すぎて同じ ms に なるのを防ぐ）
    const r = await Store.cloudSaveState(SNAP);
    const t = Store.okuttaNoKazu().toshita;     // 自分送りで控えが前進した回数
    ok(r.ok === false, '落ちている間は ok:false（' + JSON.stringify(r) + '）');
    if (i >= 1 && t <= last) stuck++;           // 2回目以降 前進していないと 連鎖
    last = t;
  }
  ok(stuck === 0, '★控えが前進していない＝自分で自分を弾き続ける連鎖（停滞 ' + stuck + '回）');
  o.companyStoredButError = false;              // 線が戻った
  const rec = await Store.cloudSaveState(SNAP);
  ok(rec.ok === true && rec.reason !== 'conflict', '★線が戻っても保存が通らない＝連鎖が残った（' + JSON.stringify(rec) + '）');
}));

/* ★★★⑦-網で偽200: 網で書きを 偽の200・空配列[] で止めても ★conflict覆いにしない★（帯で返る）★★★（2026-10-03・指示役）
   ★訳★ … 実ブラウザ試験の中には 書きを 網で止める物が在る。偽の200で空配列を返す形だと、新store.jsの
     条件付きupdateは「0行」と読む → follow-up select（GETは本物の倉庫・止めていない）は 倉庫そのまま（控えと同値）
     → ★conflict にせず writeFail（帯）で返る★。＝客の画面を塞ぐ覆い（別の端末で更新）は出ない。
   ★これが縛る物★ … 網で止めた書きが 偽の conflict 覆いに化けない（覆いはタブのクリックを塞ぐ＝はかれないの元）。 */
runs.push(T('★⑦網で偽200: 書きを偽200・空配列で止めても conflict覆いにせず writeFail（帯）で返る', async function () {
  const o = { dbFormat: true, companyData: { name: 'A' }, companyUpdatedAt: '2026-10-03T03:00:00.000+00:00' };
  const mock = makeMock(o);
  const Store = loadStore(mock);
  await Store.cloudLoadState();                 // 控え=initialUA
  o.fakeOk200Empty = true;                        // ★網で 偽200・空配列[] で止める★（倉庫は動かない）
  const r = await Store.cloudSaveState(SNAP);
  ok(r.ok === false, 'ok:false（' + JSON.stringify(r) + '）');
  ok(r.reason !== 'conflict', '★偽200空配列を conflict にした＝タブを塞ぐ覆いが出る（はかれないの元）（' + JSON.stringify(r) + '）');
}));

/* ★★ロード側 newer-wins 純関数 Store.reconcileOnLoad の 歯（2026-10-07 棚(d)・司さん方針）★★
   ＝applyCloudState(app.js) と この試験が ★同じ本物の関数★を 呼ぶ（真似ない）。判じ＝①not dirty→cloud
   ②未同期(base=null)→cloud(P0) ③dirty&cloud据置→local保持push（消失の核止め）④自分書きecho→競合でない
   ⑤両方編集→ローカル優先＋保護union。 */
runs.push(T('★reconcile: 未送信編集が無ければ クラウドを採る＋保護は replace（巻き戻し無し・従来挙動）', async function () {
  const Store = loadStore(makeMock({}));
  const r = Store.reconcileOnLoad({ localDirty: false, baseCoUA: 'A', cloudCoUA: 'B' });
  ok(r.apply === 'cloud' && r.push === false && r.conflict === false && r.protect === 'replace', JSON.stringify(r));
}));
runs.push(T('★reconcile: 手元dirtyでも 未同期(base=null)は クラウドを採る＋保護はunion/値クラウド優先(P0・記録は消さない)', async function () {
  const Store = loadStore(makeMock({}));
  const r = Store.reconcileOnLoad({ localDirty: true, baseCoUA: null, cloudCoUA: 'B' });
  ok(r.apply === 'cloud' && r.protect === 'cloud', JSON.stringify(r));
}));
runs.push(T('★reconcile: dirty & クラウド据置(cloud==base)＝ローカルが新しい→保持して押す＋保護local(消失の核止め)', async function () {
  const Store = loadStore(makeMock({}));
  const r = Store.reconcileOnLoad({ localDirty: true, baseCoUA: 'A', cloudCoUA: 'A' });
  ok(r.apply === 'local' && r.push === true && r.conflict === false && r.protect === 'local', JSON.stringify(r));
}));
runs.push(T('★reconcile: dirty & クラウドが進んだが「自分が送った値」＝競合にせず ローカル保持(跨ぎ汚染の自分書き除外)', async function () {
  const Store = loadStore(makeMock({}));
  const r = Store.reconcileOnLoad({ localDirty: true, baseCoUA: 'A', cloudCoUA: 'B', isOwnUA: function (ua) { return ua === 'B'; } });
  ok(r.apply === 'local' && r.push === true && r.conflict === false, JSON.stringify(r));
}));
runs.push(T('★reconcile: dirty & 両方編集(cloud!=base・自分でない)＝stage1はクラウド採用+競合旗+保護は値クラウド優先union', async function () {
  const Store = loadStore(makeMock({}));
  const r = Store.reconcileOnLoad({ localDirty: true, baseCoUA: 'A', cloudCoUA: 'B', isOwnUA: function () { return false; } });
  ok(r.apply === 'cloud' && r.conflict === true && r.protect === 'cloud', JSON.stringify(r));
}));

/* ★★消さない union Store.unionNeverLose の 歯（2026-10-07 棚(d)・司さん「confirmed等は絶対に消さない/巻き戻さない」）★★ */
runs.push(T('★union: confirmed 深union＝両端末の確定を1つも落とさない', async function () {
  const Store = loadStore(makeMock({}));
  const r = Store.unionNeverLose({ '2026-01': { e1: true } }, { '2026-01': { e2: true }, '2026-02': { e3: true } });
  ok(r['2026-01'].e1 === true && r['2026-01'].e2 === true && r['2026-02'].e3 === true, JSON.stringify(r));
}));
runs.push(T('★union: 既定(prefer=b)は ★値がクラウド優先＝巻き戻さない★・キーは両方残す', async function () {
  const Store = loadStore(makeMock({}));
  const r = Store.unionNeverLose({ payYm: 'A', byEmp: { e1: { amount: 100 } } }, { payYm: 'B', payDay: '25', byEmp: { e1: { amount: 200 }, e2: { amount: 9 } } });
  ok(r.payYm === 'B' && r.payDay === '25' && r.byEmp.e1.amount === 200 && r.byEmp.e2.amount === 9, '巻き戻し or キー消失: ' + JSON.stringify(r));
}));
runs.push(T('★union: prefer=a は ローカル値優先（オフライン保全）・キーは両方残す', async function () {
  const Store = loadStore(makeMock({}));
  const r = Store.unionNeverLose({ byEmp: { e1: { amount: 100 } } }, { byEmp: { e1: { amount: 200 }, e2: { amount: 9 } } }, 'a');
  ok(r.byEmp.e1.amount === 100 && r.byEmp.e2.amount === 9, JSON.stringify(r));
}));
runs.push(T('★union: payPatterns 同id は idで畳む（重複を作らない）・別idは両方残す', async function () {
  const Store = loadStore(makeMock({}));
  const r = Store.unionNeverLose([{ id: 1, n: 'local' }], [{ id: 1, n: 'cloud' }, { id: 2, n: 'y' }]);
  ok(r.length === 2 && r.filter(p => p.id === 1).length === 1 && r.some(p => p.id === 2), '重複 or 消失: ' + JSON.stringify(r));
}));
runs.push(T('★union: ローカルに無い物はクラウドを採る（消さない）／既定の葉衝突はクラウド優先', async function () {
  const Store = loadStore(makeMock({}));
  ok(Store.unionNeverLose(undefined, { a: 1 }).a === 1, 'local無→cloud');
  ok(Store.unionNeverLose({ a: 2 }, { a: 1 }).a === 1, '既定(b)葉衝突→cloud');
  ok(Store.unionNeverLose({ a: 2 }, { a: 1 }, 'a').a === 2, 'prefer=a 葉衝突→local');
}));

/* ★coUA＝この 保存が 書いた 会社の updated_at を 返す★（2026-10-12・app.js が 端末の 基準の 時刻を 進める 元）
   会社が 書けた 時だけ 載る（ok も 人が 転んだ ok:false も）。書けていない 返り（conflict・会社の 書きの 失敗）には 載らない。
   字は 倉庫が 返した 形（…+00:00）。 */
runs.push(T('coUA: 会社が 書けたら 倉庫が 返した updated_at を 返す（DB書式）', async function () {
  const mock = makeMock({ dbFormat: true, companyData: { company: { name: 'A' } }, companyUpdatedAt: '2026-10-12T00:00:00.000+00:00' });
  const Store = loadStore(mock);
  await Store.cloudLoadState();
  const r = await Store.cloudSaveState(SNAP);
  ok(r.ok === true, '保存ok(reason=' + r.reason + ')');
  ok(typeof r.coUA === 'string' && /\+00:00$/.test(r.coUA), 'coUA が 倉庫の 字の 形（' + r.coUA + '）');
  ok(r.coUA !== '2026-10-12T00:00:00.000+00:00', 'coUA は 読み込んだ 時の 値から 進んでいる');
}));
runs.push(T('coUA: conflict・会社の 書きの 失敗には 載らない', async function () {
  let cua = '2026-07-17T00:00:00.000Z';
  const mock = makeMock({ companyData: { company: { name: 'A' } }, companyUpdatedAt: () => cua });
  const Store = loadStore(mock);
  await Store.cloudLoadState();
  cua = '2026-07-17T09:00:00.000Z';
  const r = await Store.cloudSaveState(SNAP);
  ok(r.reason === 'conflict' && r.coUA == null, 'conflict に coUA 無し(reason=' + r.reason + ' coUA=' + r.coUA + ')');
  const Store2 = loadStore(makeMock({ failUpsert: true }));
  const r2 = await Store2.cloudSaveState(SNAP);
  ok(r2.ok === false && r2.coUA == null, '会社の 書きの 失敗に coUA 無し(coUA=' + r2.coUA + ')');
}));
runs.push(T('coUA: 会社は 書けて 人が 転んだ ok:false にも 載る（倉庫の 会社の 行は 自分の 字）', async function () {
  const mock = makeMock({ dbFormat: true, failEmpUpsert: true, companyData: { company: { name: 'A' } }, companyUpdatedAt: '2026-10-12T00:00:00.000+00:00' });
  const Store = loadStore(mock);
  await Store.cloudLoadState();
  const r = await Store.cloudSaveState(SNAP);
  ok(r.ok === false, '人が 転んだので ok:false(reason=' + r.reason + ')');
  ok(typeof r.coUA === 'string' && r.coUA !== '2026-10-12T00:00:00.000+00:00', 'coUA が 載って 進んでいる(' + r.coUA + ')');
}));
/* ★★人の 読みだけ 落ちたら「読めた（0人）」に しない・書かない★★（2026-10-14・指示役 (a)）
   前は 0人を 読めた 事に して cloudLoaded=true＝古い 写しで 差分削除が 通り、消した 人が 戻り 足した 人が 消えた（テスト線 4/4） */
for (const [na, o] of [['人の 読み', { empReadError: true }], ['会社の 読み', { coReadError: true }]]) {
  runs.push(T(na + 'だけ 落ちたら 読み込みは 失敗・保存は 倉庫に 書かない（人も 会社も 差分削除も 0本）', async function () {
    const mock = makeMock(Object.assign({ companyData: { company: { name: 'A' } }, companyUpdatedAt: '2026-10-14T00:00:00.000Z', serverEmpIds: ['e1', 'eX'] }, o));
    const Store = loadStore(mock);
    let yomi = null;
    await Store.cloudLoadState().then((v) => { yomi = 'ok:' + (v ? (v.employees || []).length + '人' : 'null'); }, () => { yomi = 'ことわった'; });
    ok(yomi === 'ことわった', '★落ちたのに 読めた 事に なった★＝' + yomi);
    const r = await Store.cloudSaveState(SNAP);
    ok(r.ok === false && r.reason === 'load-failed', '★読めない ままの 保存が 断られない★(' + JSON.stringify(r) + ')');
    ok(mock.__calls.empUpsert.length === 0 && mock.__calls.deletes.length === 0 && mock.__calls.companyUpsert.length === 0,
      '★読めない ままで 倉庫に 書いた★ 人 ' + mock.__calls.empUpsert.length + '／消す ' + mock.__calls.deletes.length + '／会社 ' + mock.__calls.companyUpsert.length);
    ok(String(Store.lastLoadError() || '').length > 0, '★落ちた 訳が 残って いない★');
  }));
}
runs.push(T('口（getUser）が 通信で 落ちたら 読み込みは 失敗・その後の 保存も 書かない（「ログインして いない＝空」に しない）', async function () {
  const o = { companyData: { company: { name: 'A' } }, companyUpdatedAt: '2026-10-14T00:00:00.000Z', serverEmpIds: ['e1', 'eX'], tsushinKire: true };
  const mock = makeMock(o);
  const Store = loadStore(mock);
  let yomi = null;
  await Store.cloudLoadState().then((v) => { yomi = 'ok:' + JSON.stringify(v); }, () => { yomi = 'ことわった'; });
  ok(yomi === 'ことわった', '★口が 確かめられないのに 読めた（空）に なった★＝' + yomi);
  o.tsushinKire = false;   /* 口は 戻ったが まだ 読み直して いない */
  const r = await Store.cloudSaveState(SNAP);
  ok(r.ok === false && r.reason === 'load-failed', '★読み直す 前に 書いた★(' + JSON.stringify(r) + ')');
  ok(mock.__calls.empUpsert.length === 0 && mock.__calls.deletes.length === 0, '★書いた★ 人 ' + mock.__calls.empUpsert.length + '／消す ' + mock.__calls.deletes.length);
}));
runs.push(T('一度 読めた 後に 口（getUser）が 投げたら 差分削除も 保存も 止める（受けが 無いと 前の「読めた」が 残る）', async function () {
  const o = { companyData: { company: { name: 'A' } }, companyUpdatedAt: '2026-10-14T00:00:00.000Z', serverEmpIds: ['e1', 'eX'] };
  const mock = makeMock(o);
  const Store = loadStore(mock);
  await Store.cloudLoadState();
  o.getUserNageru = true;
  let yomi = null;
  await Store.cloudLoadState().then(() => { yomi = 'ok'; }, () => { yomi = 'ことわった'; });
  ok(yomi === 'ことわった', '★口が 投げたのに 読めた 事に なった★＝' + yomi);
  o.getUserNageru = false;   /* 口は 戻ったが まだ 読み直して いない */
  const r = await Store.cloudSaveState(SNAP);
  ok(r.ok === false && r.reason === 'load-failed', '★口が 投げた 後に 読み直さず 書いた★(' + JSON.stringify(r) + ')');
  ok(mock.__calls.deletes.length === 0 && mock.__calls.empUpsert.length === 0, '★書いた★ 人 ' + mock.__calls.empUpsert.length + '／消す ' + mock.__calls.deletes.length);
}));
runs.push(T('一度 読めた 後に また 落ちたら 差分削除も 保存も 止める（前の「読めた」を 持ち越さない）', async function () {
  const o = { companyData: { company: { name: 'A' } }, companyUpdatedAt: '2026-10-14T00:00:00.000Z', serverEmpIds: ['e1', 'eX'] };
  const mock = makeMock(o);
  const Store = loadStore(mock);
  await Store.cloudLoadState();
  o.empReadError = true;
  await Store.cloudLoadState().catch(() => null);
  const r = await Store.cloudSaveState(SNAP);
  ok(r.ok === false && r.reason === 'load-failed', '★2回目が 落ちたのに 書いた★(' + JSON.stringify(r) + ')');
  ok(mock.__calls.deletes.length === 0 && mock.__calls.empUpsert.length === 0, '★2回目が 落ちたのに 書いた★ 人 ' + mock.__calls.empUpsert.length + '／消す ' + mock.__calls.deletes.length);
}));
/* ★★読めない 間は 明細も 書かない★★（2026-10-14・指示役の 決め 1）
   前は「読めていない＝安全側」で 書いた＝古い 写しが 別の 端末で 確定した 明細を confirmed:false と 古い 額で 上書きし 台帳・年調から 抜けた */
runs.push(T('人の 読みが 落ちた 間は 明細の 保存・確定の 外し・人の 明細の 消しを 倉庫に 書かない（印 yomenai で 断る）', async function () {
  const o = { companyData: { company: { name: 'A' } }, companyUpdatedAt: '2026-10-14T00:00:00.000Z', serverEmpIds: ['e1'], empReadError: true, slipRow: { id: 'ps_2026-10_e1', data: { confirmed: true }, updated_at: '2026-10-14T00:00:00.000Z' } };
  const mock = makeMock(o);
  const Store = loadStore(mock);
  await Store.cloudLoadState().catch(() => null);
  let k1 = null;
  await Store.savePayslip('2026-10', 'e1', { name: '山田', confirmed: false }).then(() => { k1 = 'かいた'; }, (e) => { k1 = (e && e.yomenai) ? 'ことわった(yomenai)' : 'ことわった(印なし)'; });
  ok(k1 === 'ことわった(yomenai)', '★読めないのに 明細を 書いた／印が 無い★＝' + k1);
  ok(mock.__calls.slipUpsert.length === 0, '★読めないのに 明細を 書いた★ ' + mock.__calls.slipUpsert.length + '本');
  let k2 = null;
  await Store.unconfirmPayslip('2026-10', 'e1').then(() => { k2 = 'はずした'; }, (e) => { k2 = (e && e.yomenai) ? 'ことわった(yomenai)' : 'ことわった(印なし)'; });
  ok(k2 === 'ことわった(yomenai)', '★読めないのに 確定を 外した★＝' + k2);
  const d = await Store.deletePayslipsOf('e1');
  ok(d.ok === false && d.yomenai === true, '★読めないのに 人の 明細を 消しに 行った★(' + JSON.stringify(d) + ')');
  /* 読めたら 書ける（打った 物は 読めてから 書く） */
  o.empReadError = false;
  await Store.cloudLoadState();
  let k3 = null;
  await Store.savePayslip('2026-10', 'e1', { name: '山田' }).then(() => { k3 = 'かいた'; }, (e) => { k3 = 'ことわった:' + (e && e.message); });
  ok(k3 === 'かいた' && mock.__calls.slipUpsert.length === 1, '★読めたのに 明細を 書かない★＝' + k3 + '／' + mock.__calls.slipUpsert.length + '本');
}));
runs.push(T('読みが 落ちた 後に 読み直して 読めたら 保存は 今まで 通り 書ける', async function () {
  const o = { companyData: { company: { name: 'A' } }, companyUpdatedAt: '2026-10-14T00:00:00.000Z', serverEmpIds: ['e1'], empReadError: true };
  const mock = makeMock(o);
  const Store = loadStore(mock);
  await Store.cloudLoadState().catch(() => null);
  o.empReadError = false;
  await Store.cloudLoadState();
  const r = await Store.cloudSaveState(SNAP);
  ok(r.reason !== 'load-failed', '★読めたのに まだ 断って いる★(' + JSON.stringify(r) + ')');
  ok(mock.__calls.empUpsert.length + mock.__calls.companyUpsert.length > 0, '★読めたのに 書いて いない★');
}));
runs.push(T('reconcileOnLoad: 基準と クラウドは ms で 比べる（…120Z と …12+00:00 は 同じ）', async function () {
  const Store = loadStore(makeMock({}));
  const r = Store.reconcileOnLoad({ localDirty: true, baseCoUA: '2026-10-12T01:00:01.120Z', cloudCoUA: '2026-10-12T01:00:01.12+00:00' });
  ok(r.apply === 'local' && r.push === true, '同じ 時刻＝据置＝手元を 残して 送る(' + JSON.stringify(r) + ')');
  const r2 = Store.reconcileOnLoad({ localDirty: true, baseCoUA: '2026-10-12T01:00:01.120Z', cloudCoUA: '2026-10-12T01:00:01.121+00:00' });
  ok(r2.apply === 'cloud' && r2.conflict === true, '1ms でも 違えば conflict(' + JSON.stringify(r2) + ')');
}));

/* ★明細の 行・紙の 書きが 倉庫で 落ちたら 失敗として 返す★（2026-10-12・指示役の 別件【1】）
   supabase は 失敗しても 投げず {error} を 返す（throwOnError 既定 false）。前は その まま 返し、受け手の .catch(saveFailed) が 1回も 走らず
   「N名分を 保存できませんでした（台帳・年末調整に 入っていません）」が 出なかった。ログインが 切れた 時も 黙って null だった。 */
runs.push(T('明細の 行が 倉庫で 落ちたら savePayslip は 断る（{error} を 成功に しない）', async function () {
  const Store = loadStore(makeMock({ failSlipUpsert: true }));
  let kotae = null;
  await Store.savePayslip('2026-06', 'e1', { name: '山田' }).then((r) => { kotae = 'ok:' + JSON.stringify(r && (r.error || r)); }, (e) => { kotae = 'ことわった'; });
  ok(kotae === 'ことわった', '断らない＝' + kotae);
}));
runs.push(T('ログインしていなければ savePayslip は noUser の 印付きで 断る（null で「届いた」に しない・警告は app 側で 黙る）', async function () {
  const Store = loadStore(makeMock({ noUser: true }));
  let kotae = null;
  await Store.savePayslip('2026-06', 'e1', { name: '山田' }).then((r) => { kotae = 'ok:' + JSON.stringify(r); }, (e) => { kotae = (e && e.noUser) ? 'ことわった(noUser)' : 'ことわった(印なし)'; });
  ok(kotae === 'ことわった(noUser)', '＝' + kotae);
}));
runs.push(T('明細の 行が 書ければ 今まで通り 成功', async function () {
  const mock = makeMock({});
  const Store = loadStore(mock);
  let kotae = null;
  await Store.savePayslip('2026-06', 'e1', { name: '山田' }).then(() => { kotae = 'ok'; }, (e) => { kotae = 'ことわった:' + (e && e.message); });
  ok(kotae === 'ok' && mock.__calls.slipUpsert.length === 1, kotae + '／書いた 数 ' + mock.__calls.slipUpsert.length);
}));
/* HAZURE-1（2026-12-25）＝明細の 書きは 倉庫の 関数 1本 */
runs.push(T('HAZURE: 関数に 渡す 物＝今の 口・守る 印は 5番目が true の 時だけ', async () => {
  const mock = makeMock({}); const Store = loadStore(mock);
  await Store.savePayslip('2026-06', 'e1', { name: '山田' }, 'monthly', true);
  await Store.savePayslip('2026-06', 'e1', { name: '山田' }, 'monthly', false);
  await Store.savePayslip('2026-06', 'e1', { name: '山田' });
  await Store.savePayslip('2026-06', 'e1', { name: '山田' }, 'bonus');
  const k = mock.__calls.kaku, uid = (await mock.auth.getUser()).data.user.id;
  ok(k.map((a) => a.p_mamoru).join() === 'true,false,false,false', '守る 印 ' + k.map((a) => a.p_mamoru).join());
  ok(k.every((a) => a.p_account_id === uid) && k[0].p_id === 'ps_2026-06_e1' && k[3].p_id === 'psb_2026-06_e1', JSON.stringify(k.map((a) => [a.p_account_id, a.p_id])));
}));
runs.push(T('HAZURE: 倉庫が 書かなかった（false）＝kakutei-zumi を 返す・投げない・今までの 書き方で 書き直さない', async () => {
  const mock = makeMock({ kaku: () => ({ data: false, error: null }) }); const Store = loadStore(mock);
  const r = await Store.savePayslip('2026-06', 'e1', { name: '山田' }, 'monthly', true);
  ok(r && r.ok === false && r.reason === 'kakutei-zumi' && mock.__calls.slipUpsert.length === 0, JSON.stringify(r) + '／書いた 数 ' + mock.__calls.slipUpsert.length);
}));
runs.push(T('HAZURE: 関数が 無い 倉庫（PGRST202）の 時だけ 今までの 書き方・ほかの 失敗は 投げる', async () => {
  const m1 = makeMock({ kaku: () => ({ data: null, error: { code: 'PGRST202', message: '無い' } }) });
  await loadStore(m1).savePayslip('2026-06', 'e1', { name: '山田' }, 'monthly', true);
  const m2 = makeMock({ kaku: () => ({ data: null, error: { code: '42501', message: 'ことわり' } }) }); let k = 'ok';
  await loadStore(m2).savePayslip('2026-06', 'e1', { name: '山田' }, 'monthly', true).catch((e) => { k = e.message; });
  ok(m1.__calls.slipUpsert.length === 1 && k === 'ことわり' && m2.__calls.slipUpsert.length === 0, m1.__calls.slipUpsert.length + '／' + k + '／' + m2.__calls.slipUpsert.length);
}));
runs.push(T('紙（pay_meisai_docs）が 倉庫で 落ちたら publishMeisai は 断る（公開できたと 言わない）', async function () {
  const Store = loadStore(makeMock({ failDocsUpsert: true }));
  let kotae = null;
  await Store.publishMeisai([{ employeeId: 'e1', name: '山田', ym: '2026-06', kind: 'monthly', data: {} }]).then((r) => { kotae = 'ok:' + JSON.stringify(r); }, () => { kotae = 'ことわった'; });
  ok(kotae === 'ことわった', '断らない＝' + kotae);
}));

runs.push(T('リンク（pay_meisai_pub）が 作れなければ publishMeisai は 断る（その人を 黙って 抜かさない）', async function () {
  const Store = loadStore(makeMock({ failPubInsert: true }));
  let kotae = null;
  await Store.publishMeisai([{ employeeId: 'e1', name: '山田', ym: '2026-06', kind: 'monthly', data: {} }]).then((r) => { kotae = 'ok:' + JSON.stringify(r); }, () => { kotae = 'ことわった'; });
  ok(kotae === 'ことわった', '断らない＝' + kotae);
}));
runs.push(T('紙と リンクが 書ければ publishMeisai は 今まで通り リンクを 返す', async function () {
  const Store = loadStore(makeMock({}));
  const r = await Store.publishMeisai([{ employeeId: 'e1', name: '山田', ym: '2026-06', kind: 'monthly', data: {} }]);
  ok(Array.isArray(r) && r.length === 1 && r[0].link === 'meisai.html?t=tok_e1', JSON.stringify(r));
}));

runs.push(T('通信が 落ちて 利用者が 取れない 時は noUser の 印を 付けずに 断る（警告を 黙らせない）', async function () {
  const Store = loadStore(makeMock({ tsushinKire: true }));
  let kotae = null;
  await Store.savePayslip('2026-06', 'e1', { name: '山田' }).then((r) => { kotae = 'ok:' + JSON.stringify(r); }, (e) => { kotae = (e && e.noUser) ? 'ことわった(noUser)' : 'ことわった(印なし)'; });
  ok(kotae === 'ことわった(印なし)', '＝' + kotae);
}));

/* ★Store.unconfirmPayslip＝明細の 確定だけを 外す（数字は 作り直さない）★（2026-10-12・司さん「外したとおり確定を外す」） */
runs.push(T('unconfirmPayslip: 確定の 行は data.confirmed だけを false に 書き換える（数字は そのまま）', async function () {
  const mock = makeMock({ slipRow: { id: 'ps_2026-09_e1', data: { confirmed: true, net: 216270, shikyuTotal: 260000 } } });
  const Store = loadStore(mock);
  const r = await Store.unconfirmPayslip('2026-09', 'e1');
  const u = (mock.__calls.slipUpdate || [])[0];
  ok(r && r.ok === true && r.n === 1, JSON.stringify(r));
  ok(u && u.d.data.confirmed === false && u.d.data.net === 216270 && u.d.data.shikyuTotal === 260000, '書いた 中身=' + JSON.stringify(u && u.d.data));
  ok(u && u.eqs.id === 'ps_2026-09_e1', '書いた 行=' + JSON.stringify(u && u.eqs));
}));
runs.push(T('unconfirmPayslip: 行が 無い／もう 確定で ない 時は 書かない', async function () {
  const m1 = makeMock({ slipRow: null }); const S1 = loadStore(m1);
  const r1 = await S1.unconfirmPayslip('2026-09', 'e1');
  ok(r1.ok === true && r1.n === 0 && !(m1.__calls.slipUpdate || []).length, '無い 行で 書いた');
  const m2 = makeMock({ slipRow: { id: 'ps_2026-09_e1', data: { confirmed: false } } }); const S2 = loadStore(m2);
  const r2 = await S2.unconfirmPayslip('2026-09', 'e1');
  ok(r2.ok === true && r2.n === 0 && !(m2.__calls.slipUpdate || []).length, 'もう 確定で ない 行を 書いた');
}));
runs.push(T('unconfirmPayslip: 読み・書きが 倉庫で 落ちたら 断る／ログインして いなければ noUser の 印付きで 断る', async function () {
  const kotae = async (opts) => { const S = loadStore(makeMock(opts)); try { await S.unconfirmPayslip('2026-09', 'e1'); return 'ok'; } catch (e) { return e && e.noUser ? 'noUser' : 'ことわった'; } };
  const row = { id: 'ps_2026-09_e1', data: { confirmed: true } };
  ok(await kotae({ slipRow: row, failSlipSelect: true }) === 'ことわった', '読みの 失敗');
  ok(await kotae({ slipRow: row, failSlipUpdate: true }) === 'ことわった', '書きの 失敗');
  ok(await kotae({ slipRow: row, noUser: true }) === 'noUser', 'ログインして いない');
  ok(await kotae({ slipRow: row, tsushinKire: true }) === 'ことわった', '通信切れ は noUser に しない');
}));
runs.push(T('unconfirmPayslip: 読んだ 時の updated_at で 絞り、0行（読んだ 後に 変わった）なら「通った」に しない', async function () {
  const row = { id: 'ps_2026-09_e1', data: { confirmed: true, net: 1 }, updated_at: '2026-10-12T00:00:00.000+00:00' };
  const m = makeMock({ slipRow: row }); const S = loadStore(m);
  await S.unconfirmPayslip('2026-09', 'e1');
  const u = (m.__calls.slipUpdate || [])[0];
  ok(u && u.eqs.updated_at === row.updated_at, '読んだ 時の updated_at で 絞って いない＝' + JSON.stringify(u && u.eqs));
  const m2 = makeMock({ slipRow: row, slipUpdateKawatta: true }); const S2 = loadStore(m2);
  let k = null; try { await S2.unconfirmPayslip('2026-09', 'e1'); k = 'ok'; } catch (e) { k = 'ことわった'; }
  ok(k === 'ことわった', '0行でも 通った に した');
}));
runs.push(T('unconfirmPayslip: 開いた 直後の 読み込み（saveHold）が 解けるまで 行を 読みに 行かない', async function () {
  /* ★taiketsu 10-12【B】＝待ちを 消しても どの 試験も 赤に ならなかった★ */
  const row = { id: 'ps_2026-09_e1', data: { confirmed: true }, updated_at: '2026-10-12T00:00:00.000+00:00' };
  const m = makeMock({ slipRow: row, loadDelay: 200 }); const S = loadStore(m);
  const yomi = S.cloudLoadState();                                  /* ★読み込みを 始める＝saveHold が 立つ★ */
  const uc = S.unconfirmPayslip('2026-09', 'e1');
  await new Promise((r) => setTimeout(r, 80));                      /* 読み込みは まだ 返らない */
  const maeYonda = m.__calls.selects.filter((x) => x.table === 'pay_payslips').length;
  await yomi; await uc;
  const atoYonda = m.__calls.selects.filter((x) => x.table === 'pay_payslips').length;
  ok(maeYonda === 0, '読み込みの 前に 明細の 行を 読んだ（' + maeYonda + '回）');
  ok(atoYonda >= 1, '読み込みの 後も 読んで いない（' + atoYonda + '回）');
}));

/* ★★㋕: 保存の 途中で 開き直しても 自分の 書きを 自分の 書きと 判じる★★（2026-10-24 taiketsu 止める-1）
   ★客の 穴★ … 会社の 書きは 倉庫に 着いたが 人の 書き・差分削除の 前に 閉じる／開き直すと、
     自分が 送った 値の 名簿（_okuttaUA）が 画面の 中にしか 無いので 消え、開き直しの 判じ（reconcileOnLoad）が
     「両方 編集＝クラウドを 採る」に 倒れて ★消した 人が 黙って 戻る・他の 編集も 黙って 消える★（WebKit 39973301874 の 書き戻し）。
   ⇒ 名簿を 端末（localStorage）にも 持ち、同じ 端末の 次の 画面で 引き継ぐ。 */
function loadStoreWin(mock, lsItems, ssItems) {
  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true });
  const win = dom.window;
  for (const [k, v] of Object.entries(lsItems || {})) win.localStorage.setItem(k, v);
  for (const [k, v] of Object.entries(ssItems || {})) win.sessionStorage.setItem(k, v);
  win.__YOMI_MACHI_MS__ = 300;
  win.SUPA = { url: 'https://x.supabase.co', key: 'anon' };
  win.supabase = { createClient: () => mock };
  const el = win.document.createElement('script');
  el.textContent = fs.readFileSync(path.join(ROOT, 'js/store.js'), 'utf8');
  win.document.body.appendChild(el);
  return { Store: win.Store, win };
}
const lsMatome = (win, st) => { const S = st || win.localStorage; const o = {}; for (let i = 0; i < S.length; i++) { const k = S.key(i); o[k] = S.getItem(k); } return o; };
runs.push(T('★★㋕: 開き直した 次の 画面も「倉庫の 会社の 時刻＝自分が 送った 値」と 判じ、手元を 保って 送り直す（消した 人が 戻らない）★★', async function () {
  const m = makeMock({ companyData: { company: {} }, companyUpdatedAt: '2026-10-24T00:00:00Z', dbFormat: true });
  const A = loadStoreWin(m);
  A.Store.setSnapshotFn(() => SNAP);
  await A.Store.cloudLoadState();
  await A.Store.cloudSaveState(SNAP);
  const kaki = [].concat(m.__calls.companyUpsert || [], m.__calls.companyUpdate || []);
  const okutta = (kaki.slice(-1)[0] || {}).updated_at;
  ok(okutta, '会社の 書きが 1本も 出ていない');
  ok(A.Store.isOwnCompanyUA(okutta), '同じ 画面でも 自分の 書きと 判じない（前提が 崩れた）');
  const B = loadStoreWin(m, lsMatome(A.win), lsMatome(A.win, A.win.sessionStorage));   /* ★同じ タブで 開き直した 次の 画面（端末の 写しも タブの 控えも 残る）★ */
  ok(B.Store.isOwnCompanyUA(okutta), '★開き直すと 自分が 送った 値を 忘れる＝消した 人が 戻る 道★');
  const r = B.Store.reconcileOnLoad({ localDirty: true, baseCoUA: '2026-10-24T00:00:00.000Z', cloudCoUA: okutta, isOwnUA: B.Store.isOwnCompanyUA });
  ok(r.apply === 'local' && r.push === true && r.conflict === false, '開き直しの 判じ ' + JSON.stringify(r));
  const C = loadStoreWin(m);                     /* ★別の 端末（控え 無し）★＝前の 通り 自分の 書きとは 言わない */
  ok(!C.Store.isOwnCompanyUA(okutta), '別の 端末が 他の 端末の 書きを 自分の 書きと 判じた');
  /* ★同じ 端末の 別の タブ★（端末の 写しは 共有・タブの 控えは 別）＝他の タブの 書きを 自分の 書きと 判じない（taiketsu 10-24 止める＝古い タブが 新しい 中身を 消す 道） */
  const D = loadStoreWin(m, lsMatome(A.win));
  ok(!D.Store.isOwnCompanyUA(okutta), '★別の タブの 書きを 自分の 書きと 判じた＝古い タブの 写しが 勝ち、新しい 中身が 黙って 消える 道★');
  const rD = D.Store.reconcileOnLoad({ localDirty: true, baseCoUA: '2026-10-24T00:00:00.000Z', cloudCoUA: okutta, isOwnUA: D.Store.isOwnCompanyUA });
  ok(rD.apply === 'cloud' && rD.conflict === true, '別の タブの 開き直しの 判じ ' + JSON.stringify(rD));
}));
runs.push(T('★㋕: 端末の 控えが 壊れて いても 転ばない（読めない 物は 捨てる）★', async function () {
  const m = makeMock({});
  const B = loadStoreWin(m, null, { 'rk_okuttaUA_v1': '{壊れた' });
  ok(B.Store && typeof B.Store.isOwnCompanyUA === 'function', 'store が 立ち上がらない');
  ok(B.Store.isOwnCompanyUA('2026-10-24T00:00:00.000Z') === false, '壊れた 控えで 自分の 書きと 判じた');
}));

await Promise.all(runs);
console.log('\n' + pass + ' passed, ' + fail + ' failed');
console.log('KEKKA {"passed":' + pass + ',"failed":' + fail + ',"mimiso":0}');   /* ★約束の行（_bunrui用）★表明式＝未測定0（本文の「未測定」は 覆い等の 説明） */
process.exit(fail ? 1 : 0);
