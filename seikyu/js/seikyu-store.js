/* seikyu-store.js — 請求書の倉庫（kyuyo.pay_invoices / kyuyo.pay_receipts）
 * ==============================================================================
 * 契約の一次情報 = docs/SPEC_seikyu_data.md ／ 棚 = supabase/schema-seikyu.sql
 *
 * ★取引先と自社は新しく作らない★
 *   既にある pay_partners / pay_org を js/suite-data.js（E0 共有データ層）越しに使う。
 *   ここで別の取引先マスタを持つと二重管理になる。
 *
 * ★最後の砦は倉庫★
 *   番号の重複は uq_pay_invoices_no が止める。画面のチェックだけを信じない。
 *   弾かれたら seikyu-doc.bumpNo() で1つ進めて出し直す（同時発行の再試行）。
 *
 * ★失敗を握り潰さない★
 *   書けなかったら {ok:false, reason} を返す。嘘の成功を返さない。
 *
 * 【利用】window.SeikyuStore.create({ client, suite })
 */
(function (global) {
  'use strict';

  var MAX_BUMP = 20;   // 同時発行のぶつかりで番号を進める上限（これを超えたら人に返す）

  function err(e) { return (e && (e.message || e.reason)) || 'error'; }
  /* ★書けた 行を 数える★（2026-11-14）＝前は error が 無ければ {ok:true}。
     ログインが 切れた（anon）・別の 端末で 先に 消えた／発行された 時、倉庫の RLS で 0行に なっても
     PostgREST は 204・error null を 返す（テスト倉庫で 実測）＝「取り消しました」と 出て 倉庫は 変わらなかった。
     ⇒ 呼びに .select('id') を 付け、返った 行が 0 なら ok:false。見本＝js/suite-data.js の kesetaKa。
     試験＝kyuyo/tests/kagikire-0gyo.test.mjs */
  var KAKENAI = 'ログインが切れたか、この1通がもう在りません。開き直してから、もう一度 お試しください';
  /* 下書きの 消しは「別の 端末で 発行された」でも 0行（.eq('status','draft')）＝その字も 言う（taiketsu 11-14 任1） */
  var KESENAI = 'ログインが切れたか、別の端末で消された／発行された1通です。開き直してから、もう一度 お試しください';
  /* 入金の 取り消しの 0行（ログイン切れ・もう無い）は「この入金」と 言う（「1通」は 請求書の 言い方・taiketsu 11-15） */
  var NYUKIN_KESENAI = 'ログインが切れたか、この入金がもう在りません。開き直してから、もう一度 お試しください';
  /* 請求書の 取り消しの 0行は「別の 端末で 先に 取り消された（発行済みでなくなった）」も 言う（taiketsu 11-16 止2＝ログイン切れと 同じ 0行） */
  var TORIKESENAI = 'ログインが切れたか、別の端末で取り消された1通です。開き直してから、もう一度 お試しください';
  function kakitaKa(w, ji) {
    if (w && w.error) return { ok: false, reason: err(w.error) };
    var n = (w && Array.isArray(w.data)) ? w.data.length : 0;
    return n > 0 ? { ok: true } : { ok: false, reason: (typeof ji === 'string' ? ji : KAKENAI) };
  }
  /* 入金を 足した 返事は 来たが、倉庫の 行を 確かめられない（0行・同じ id が 在るのに 読めない） */
  var NYUKIN_TASHIKAMENAI = '記録できたか確かめられません。「読み直す」を押して、入金の行を見てください';
  /* 一意制約に弾かれたか（番号の重複）。PostgREST は 23505 を返す */
  function isDup(e) {
    var s = String((e && (e.code || e.message)) || '');
    return /23505/.test(s) || /duplicate key|uq_pay_invoices_no/i.test(String((e && e.message) || ''));
  }

  /** p が 終わるか ms 経つまで 待つ */
  function matsuMade(p, ms) {
    return new Promise(function (res) {
      var t = global.setTimeout(res, ms);
      p.then(function () { global.clearTimeout(t); res(); });
    });
  }

  function create(opts) {
    opts = opts || {};
    var ptMae = {};      /* 取引先id → 今 走っている 最後の patch（C10） */
    var sb = opts.client;
    var suite = opts.suite || null;
    if (!sb) throw new Error('SeikyuStore.create: client(supabaseクライアント) が必要です');
    var DOC = global.SeikyuDoc;
    if (!DOC) throw new Error('seikyu-doc.js を先に読んでください');

    var seq = 0;
    var newId = opts.newId || function (p) {
      seq++;
      return p + '_' + Math.abs(Date.now()).toString(36) + '_' + seq.toString(36) + Math.random().toString(36).slice(2, 6);
    };
    var nowIso = opts.now || function () { return new Date().toISOString(); };

    /* ★最初の 人の 物だけ★（2026-12-25 件HITO）＝同じ 画面で 別の 人に 替わったら 居ない 事に する（前の 人の 中身を 次の 人の 倉庫へ 書かない） */
    var hito = opts.hito || null;
    function sonoHito(id) { if (!id) return null; if (!hito) hito = id; return id === hito ? id : null; }
    function uid() {
      return Promise.resolve(sb.auth.getUser())
        .then(function (r) { return sonoHito(r && r.data && r.data.user && r.data.user.id); })
        .catch(function () { return null; });
    }

    /* 全件ページング（PostgREST 既定 max_rows=1000 で"黙って"切れるのを根治）。
       ★請求の一覧が静かに過少になると、去年の請求が消えたように見える★ */
    function fetchAllQ(build) {
      var out = [], from = 0, size = 1000;
      function step() {
        return Promise.resolve(build(from, from + size - 1)).then(function (r) {
          if (r && r.error) return { data: null, error: r.error };
          var got = (r && r.data) || [];
          out = out.concat(got);
          if (!got.length || r.count == null || out.length >= r.count) {
            return { data: out, error: null, count: (r && r.count != null) ? r.count : out.length };
          }
          from += got.length;
          return step();
        });
      }
      return step();
    }

    var COLS = 'id,doc_type,no,partner_id,issue_ymd,due_ymd,status,tax_mode,rounding,'
      + 'lines,totals,snapshot,data,template_id,quote_from,issued_at,sent_at,voided_at,updated_at';

    /* ★入金の 列★＝一覧で 読む 列と、足した 時に 倉庫が 返す 行の 列は いつも 同じ（画面は 返った 行を そのまま 一覧に 重ねる） */
    var RC_COLS = 'id,invoice_id,invoice_no,ymd,amount,method,memo,created_at,deleted_at';

    /* ★★k- の 様式の 下書きには その時の 列を 控えて しまう★★（TPL24-B・2026-12-25）
       ＝k- の 名を 知らない 古い 画面（開きっぱなし）は 様式を std1 と 読み、隠した 数量・単価を 紙に 出して 備考を 落とす。
         古い 画面も「data.colsTpl が 今の 様式と 同じなら data.cols」は 読む ⇒ そこへ 列を 置いて おく。
       ★読む 時に 外す★＝この 画面では 列を 今まで通り その場で 決める（相手・会社の 列を 後で 変えても 付いて いく・
         複製や 見積からの 写しに 古い 列が 流れ込まない）。1通の 列を 人が 選ぶ 口は 無い＝k- の 印の 列は いつも この 控え。
       ★今までの 様式の 1通には 何も 足さない★ */
    var K_NA = /^k-/;
    function retsuHikae(row, cols) {
      if (row.status !== 'draft' || !cols || !K_NA.test(row.template_id)) return row.data;
      return Object.assign({}, row.data, { cols: cols, colsTpl: row.template_id });
    }
    function hikaeHazusu(row) {
      if (!row || !row.data || !K_NA.test(String(row.data.colsTpl || ''))) return row;
      var d = Object.assign({}, row.data);
      delete d.cols; delete d.colsTpl;
      var o = { data: d };
      /* ★古い 画面で 開いて しまい直した 下書き★＝k- を 知らず 名だけ std1 に 書き換える（この 画面が しまう 時は いつも 同じ 名）
         ⇒ 控えの 名へ 戻す（戻さないと 一覧の「確認」「印刷 / 送る」が std1 の 列＝単価つきで 出る） */
      if (row.status === 'draft' && row.template_id === 'std1') o.template_id = row.data.colsTpl;
      return Object.assign({}, row, o);
    }

    var api = {
      /* ═══ 請求書 ═══ */
      invoices: {
        // 一覧（消していない物だけ・新しい順）。docType 省略で請求書
        list: function (docType) {
          var dt = docType || 'invoice';
          return fetchAllQ(function (a, b) {
            return sb.from('pay_invoices').select(COLS, { count: 'exact' })
              .eq('doc_type', dt).is('deleted_at', null)
              /* ★並びをはっきり決める＝新しい順（請求日）→ 同じ日は番号の大きい順 → 最後はidで固定★
                 （最後まで決めないと、同じ日・同じ番号の時に開くたび順が変わる） */
              .order('issue_ymd', { ascending: false })
              .order('no', { ascending: false })
              .order('id', { ascending: false })
              .range(a, b);
          }).then(function (r) {
            if (r && r.error) throw new Error(err(r.error));
            return (r.data || []).map(hikaeHazusu);
          });
        },
        get: function (id) {
          return Promise.resolve(sb.from('pay_invoices').select(COLS).eq('id', id).maybeSingle())
            .then(function (r) {
              if (r && r.error) throw new Error(err(r.error));
              return hikaeHazusu((r && r.data) || null);
            });
        },
        /* 使用済みの番号を全部（自動採番がぶつからないように）。
           ★取り消した番号も含める＝倉庫の一意制約に where が無いのと同じ扱い★ */
        usedNos: function (docType) {
          var dt = docType || 'invoice';
          return fetchAllQ(function (a, b) {
            return sb.from('pay_invoices').select('no', { count: 'exact' }).eq('doc_type', dt).range(a, b);
          }).then(function (r) {
            if (r && r.error) throw new Error(err(r.error));
            return (r.data || []).map(function (x) { return x.no; });
          });
        },
        /* 下書きの保存（新規も更新も）。★発行済みには使わない（倉庫のトリガが弾く）★ */
        /* cols＝その時の 紙の 列（k- の 様式の 下書きだけが 使う＝retsuHikae） */
        saveDraft: function (inv, cols) {
          return uid().then(function (u) {
            if (!u) return { ok: false, reason: 'ログインしていません' };
            var id = inv.id || newId('iv');
            var row = {
              id: id, account_id: u,
              doc_type: inv.doc_type || 'invoice',
              no: inv.no || '',
              partner_id: inv.partner_id || '',
              issue_ymd: inv.issue_ymd || null,
              due_ymd: inv.due_ymd || null,
              /* ★今の 状態を 保つ★（2026-09-09 司さん「いつでも編集できるように」）
                 ★前は いつも 'draft' に 落としていた★＝発行済みを 直して 保存すると
                   ★黙って 下書きに 戻る★（番号は 付いたまま）＝一覧の 札が 嘘に なる。
                 新しい1通は draft（まだ 番号を 付けていない）。 */
              status: (['draft', 'issued', 'void'].indexOf(inv.status) >= 0) ? inv.status : 'draft',
              tax_mode: inv.tax_mode, rounding: inv.rounding,
              lines: inv.lines || [], totals: inv.totals || {}, snapshot: inv.snapshot || {},
              data: inv.data || {}, template_id: inv.template_id || '',
              quote_from: inv.quote_from || '',
              deleted_at: null, updated_at: nowIso(),
            };
            row.data = retsuHikae(row, cols);
            return Promise.resolve(sb.from('pay_invoices').upsert(row))
              .then(function (w) { return (w && w.error) ? { ok: false, reason: err(w.error), dup: isDup(w.error), code: String(w.error.code || '') } : { ok: true, id: id }; })
              .catch(function (e) { return { ok: false, reason: err(e), dup: isDup(e), code: String((e && e.code) || '') }; });
          });
        },
        /* ★発行★ 番号・合計・写しを決めて固める。
           倉庫が番号の重複で弾いたら bumpNo で1つ進めて出し直す（最後の砦は倉庫）。 */
        /* opts.noBump＝「送った 紙」の 番号を 勝手に 進めない（自動の 発行・2026-11-16）＝重なったら 発行せず 止める */
        issue: function (inv, at, opts) {
          var stamp = at || nowIso();
          return uid().then(function (u) {
            if (!u) return { ok: false, reason: 'ログインしていません' };
            var id = inv.id || newId('iv');
            var no = inv.no || '';
            if (!no) return { ok: false, reason: '請求番号が空です' };
            var base = {
              id: id, account_id: u,
              doc_type: inv.doc_type || 'invoice',
              partner_id: inv.partner_id || '',
              issue_ymd: inv.issue_ymd || null,
              due_ymd: inv.due_ymd || null,
              status: 'issued',
              tax_mode: inv.tax_mode, rounding: inv.rounding,
              lines: inv.lines || [], totals: inv.totals || {}, snapshot: inv.snapshot || {},
              data: inv.data || {}, template_id: inv.template_id || '',
              quote_from: inv.quote_from || '',
              issued_at: stamp, deleted_at: null, updated_at: stamp,
            };
            var tries = 0;
            function attempt(n) {
              base.no = n;
              return Promise.resolve(sb.from('pay_invoices').upsert(base))
                .then(function (w) {
                  if (!(w && w.error)) return { ok: true, id: id, no: n, bumped: tries };
                  if (isDup(w.error) && opts && opts.noBump) return { ok: false, reason: 'この番号は既に使われています（' + n + '）', dup: true };
                  if (isDup(w.error) && tries < MAX_BUMP) {
                    var next = DOC.bumpNo(n);
                    // ★数で終わらない番号は自動で進めない（人が決めた番号を勝手にいじらない）
                    if (!next) return { ok: false, reason: 'この番号は既に使われています（' + n + '）。別の番号にしてください', dup: true };
                    tries++;
                    return attempt(next);
                  }
                  return { ok: false, reason: err(w.error), dup: isDup(w.error) };
                })
                .catch(function (e) { return { ok: false, reason: err(e), dup: isDup(e) }; });
            }
            return attempt(no);
          });
        },
        /* 取り消し（★消さない・番号を欠番にしない★） */
        voidIt: function (id, at) {
          var stamp = at || nowIso();
          /* ★発行済みの 行だけ 取り消す★（.eq('status','issued')）＝先に 取り消された 行は 0行で 最初の 取り消し時刻を 上書きしない。
             DOC.canVoid（issued だけ）・倉庫の トリガー（issued→void だけ許す）と 同じ（taiketsu 11-16 止1） */
          return Promise.resolve(sb.from('pay_invoices').update({ status: 'void', voided_at: stamp, updated_at: stamp }).eq('id', id).eq('status', 'issued').select('id'))
            .then(function (w) { return kakitaKa(w, TORIKESENAI); })
            .catch(function (e) { return { ok: false, reason: err(e) }; });
        },
        /* 下書きだけ消せる（発行済みは倉庫が2枚で止める） */
        removeDraft: function (id) {
          return Promise.resolve(sb.from('pay_invoices').delete().eq('id', id).eq('status', 'draft').select('id'))
            .then(function (w) { return kakitaKa(w, KESENAI); })
            .catch(function (e) { return { ok: false, reason: err(e) }; });
        },
        /* 「送った」記録（発行後も入れられる＝固まる列に入っていない） */
        markSent: function (id, at) {
          var stamp = at || nowIso();
          return Promise.resolve(sb.from('pay_invoices').update({ sent_at: stamp, updated_at: stamp }).eq('id', id).select('id'))
            .then(kakitaKa)
            .catch(function (e) { return { ok: false, reason: err(e) }; });
        },
      },

      /* ═══ 入金 ═══
         ★読めなかった時は null を返す＝「0件」と作り分ける（未確認と未入金は違う）★
         ★1回＝1行で足す。上書きしない★
           代行請求は「会社×月」で1行だけ持って上書きしていた＝分割払いの履歴が消えていた。
           ここは insert だけ（upsert を使わない＝同じ日に2回 入っても2行 残る）。 */
      receipts: {
        /* ★消した入金も含めて取る★
           理由＝★領収番号の枝番（202610-001-1）は、消した入金にも席を残す★から。
             消した行を取らないと枝番が繰り上がり、★同じ番号の領収書が2枚 外に出る★。
           ★ただし 合計・残り・過入金には混ぜない★（数が黙って狂う＝うちで一番 高くついた型）。
             数える側（seikyu-doc.paymentStateOf / seikyu-carry.compute）は
             deleted_at の行を必ず飛ばす作りになっていて、その検査も在る。
           ★読めなかった時は null（0件と混ぜない）★ は変えない。 */
        list: function () {
          var yomu = function () {
            return fetchAllQ(function (a, b) {
              return sb.from('pay_receipts').select(RC_COLS, { count: 'exact' })
                .order('ymd', { ascending: true }).order('id', { ascending: true }).range(a, b);
            }).then(function (r) {
              if (r && r.error) return null;      // ★取れなかった＝null（0件と混ぜない）
              return r.data || [];
            });
          };
          return yomu().then(function (rs) {
            if (!rs || rs.length) return rs;
            /* ★0行の 時だけ ログインを 確かめる★（2026-12-22）＝ログインが 切れると 倉庫は 誤りでなく 0行を 返す（RLS）。
               「0件」と 言うと 入金が 全部 消えて 見え、払った 相手に もう一度 請求する。居なければ 未確認（null）。
               居れば もう1度だけ 読む（1本目が ログインの 乗る 前だった 時の 0行を 信じない） */
            return uid().then(function (u) { return u ? yomu() : null; });
          }).catch(function () { return null; });
        },
        /* 入金を1件 足す。★決まり（日付・0円・桁）は seikyu-doc.validateReceipt が唯一の正★
           ここは配線だけ＝倉庫が弾いた時は理由をそのまま返す（嘘の成功を返さない）。
           ★落ちた時は 2つに 分ける★（2026-12-22・入金の 2度押し）
             kind:'kotowari' … 入って いないと 言い切れる（倉庫が 断った 22・23・42／送る 前に 止まった）
             kind:'fumei'    … 入ったか 分からない（電波切れ・返事の 字が 読めない・同じ id が 在るのに 行を 読めない） */
        newId: function () { return newId('rc'); },
        add: function (rc) {
          var o = rc || {};
          var chk = DOC.validateReceipt(o);
          if (!chk.ok) return Promise.resolve({ ok: false, kind: 'kotowari', code: '', reason: chk.errors[0] });
          var amount = DOC.receiptAmountOf(o.amount);
          return uid().then(function (u) {
            if (!u) return { ok: false, kind: 'kotowari', login: true, code: '', reason: 'ログインしていません' };
            var id = o.id || newId('rc');
            var row = {
              id: id, account_id: u,
              // ★どの請求か分からない入金も捨てない（棚は invoice_id に null を許す）
              invoice_id: o.invoice_id || null,
              invoice_no: o.invoice_no || '',
              ymd: o.ymd, amount: amount,
              method: o.method || '', memo: o.memo || '',
              deleted_at: null, updated_at: nowIso(),
            };
            /* ★倉庫が 返した 行を row で 返す★（2026-12-22）＝画面は この 行を 覚えて、古い 読みが 後から 着いても 消さない。
               同じ id が もう 在る（23505）・誤り無しで 0行の 時は その id を 1行 読む＝在れば 入っている。読めなければ ok と 言わない */
            var dekita = function (r) { return { ok: true, id: id, amount: amount, row: r }; };
            var ichigyou = function () {
              return Promise.resolve(sb.from('pay_receipts').select(RC_COLS).eq('id', id)).then(function (r) {
                var g = (r && !r.error && Array.isArray(r.data)) ? r.data[0] : null;
                return g ? dekita(g) : { ok: false, kind: 'fumei', code: '', reason: NYUKIN_TASHIKAMENAI };
              });
            };
            return Promise.resolve(sb.from('pay_receipts').insert(row).select(RC_COLS))
              .then(function (w) {
                if (w && w.error) {
                  if (isDup(w.error)) return ichigyou();
                  var code = String(w.error.code || '');
                  return { ok: false, kind: /^(22|23|42)/.test(code) ? 'kotowari' : 'fumei', code: code, reason: err(w.error) };
                }
                var g = (w && Array.isArray(w.data)) ? w.data[0] : null;
                return g ? dekita(g) : ichigyou();
              })
              .catch(function (e) { return { ok: false, kind: 'fumei', code: '', reason: err(e) }; });
          });
        },
        /* 打ち間違いの取り消し。★行は消さない（deleted_at を入れるだけ）★
           物理削除すると「いつ何を消したか」が残らない＝入金の履歴が信用できなくなる。 */
        remove: function (id, at) {
          var stamp = at || nowIso();
          return Promise.resolve(sb.from('pay_receipts').update({ deleted_at: stamp, updated_at: stamp }).eq('id', id).is('deleted_at', null).select('id'))
            .then(function (w) { return kakitaKa(w, NYUKIN_KESENAI); })
            .catch(function (e) { return { ok: false, reason: err(e) }; });
        },
      },

      /* ═══ 共有マスタ（E0 に委譲・ここでは持たない） ═══ */
      org: {
        get: function () { return suite ? suite.org.get() : Promise.resolve(null); },
        save: function (patch) { return suite ? suite.org.save(patch) : Promise.resolve({ ok: false, reason: '共有データ層がありません' }); },
      },
      partners: {
        list: function () { return suite ? suite.partners.list() : Promise.resolve([]); },
        /* ★請求書の中で 取引先を作れる★（司さん 2026-08-17）
           ＝★Rakunally は別アプリ★。取引先は ★請求書の持ち物★なのに、
             「他のアプリの画面で追加してください」と ★外へ出して★ いた。
             初めて使う人は ★1通も出さないうちに 必ず外へ出される★＝一番の壁だった。
           ★同じ名前の相手を2つ作らない★＝すでに在れば その相手を返す（作らない）。 */
        create: function (p) {
          if (!suite) return Promise.resolve({ ok: false, reason: '共有データ層がありません' });
          var name = String((p && p.name) || '').trim();
          if (!name) return Promise.resolve({ ok: false, reason: '会社名を入れてください' });
          return suite.partners.list().then(function (list) {
            var same = list.filter(function (x) { return String(((x.data || {}).name || '')).trim() === name; })[0];
            if (same) return { ok: true, id: same.id, already: true };
            var data = {};
            ['name', 'honor', 'keisho', 'addr', 'zip', 'tel', 'person', 'invoiceNo', 'code'].forEach(function (k) {
              var v = (p || {})[k];
              if (v !== undefined && String(v).trim() !== '') data[k] = String(v).trim();
            });
            /* ★敬称は空にしない★（紙の宛名が「会社名 」で終わる） */
            if (!data.honor) { data.honor = '御中'; data.keisho = '御中'; }
            var sort = list.reduce(function (a, x) { return Math.max(a, Number(x.sort) || 0); }, -1) + 1;
            return Promise.resolve(suite.partners.upsert({ sort: sort, data: data })).then(function (r) {
              if (!r || !r.ok) return { ok: false, reason: (r && r.reason) || '保存できませんでした' };
              return { ok: true, id: r.id || (r.data && r.data.id) || null, already: false };
            });
          });
        },
        /* ★丸ごと置換しない★ 既存の data（他の画面が入れた名称・住所など）を残して足す。
           add が 関数なら ★今 読み直した data を 渡して 足す物を 作らせる★（paper の 中の 一部だけ 重ねる 時・TPL-AITE C6） */
        patch: function (id, add) {
          if (!suite) return Promise.resolve({ ok: false, reason: '共有データ層がありません' });
          var yomiKaki = function () {
            return suite.partners.list().then(function (list) {
              var cur = list.filter(function (x) { return x.id === id; })[0];
              if (!cur) return { ok: false, reason: 'この取引先が見つかりません' };
              var data = Object.assign({}, cur.data || {}, (typeof add === 'function' ? add(cur.data || {}) : add) || {});
              /* ★読んでから書くまでに 別の端末で 消された時は 共有層が {reason:'deleted'} を返す（生き返らせない）＝画面の字にする */
              return Promise.resolve(suite.partners.upsert({ id: id, sort: cur.sort, data: data })).then(function (w) {
                return (w && w.ok === false && w.reason === 'deleted') ? { ok: false, reason: 'この取引先は他の端末で消されています' } : w;
              });
            });
          };
          /* ★同じ 相手の 前の 1本を 待ってから 読み書き★（TPL-AITE C10）＝重なると 後の 1本が 前の 1本の 欄を 古い 値で 上書きした。
             待つのは 前の 1本が ★読み書きを 始めてから★ patchMachi まで（返らない 1本で ずっと 止まらない） */
          var mae = ptMae[id], hajime, p;
          if (mae) {
            hajime = mae.hajime.then(function () { return matsuMade(mae.owari, api.partners.patchMachi); });
            p = hajime.then(yomiKaki);
          } else { hajime = Promise.resolve(); p = yomiKaki(); }
          var ima = ptMae[id] = { hajime: hajime, owari: p.then(function () {}, function () {}) };
          ima.owari.then(function () { if (ptMae[id] === ima) delete ptMae[id]; });
          return p;
        },
        patchMachi: 20000,
        /* ★取引先を 消す★（司さん 2026-10-23 ⑤「取引先を削除できるようにしろ」）
           ＝共有層（js/suite-data.js の partners.remove）を ★呼ぶだけ★＝行は 消さず deleted_at を 立てる（論理削除）。
           ★出した請求書・下書きは 1通も 触らない★（pay_invoices は そのまま＝partner_id も 写しも 残る）。 */
        remove: function (id) {
          if (!suite || !suite.partners || typeof suite.partners.remove !== 'function') {
            return Promise.resolve({ ok: false, reason: '共有データ層がありません' });
          }
          if (!id) return Promise.resolve({ ok: false, reason: 'この取引先が見つかりません' });
          return Promise.resolve(suite.partners.remove(id)).then(function (r) {
            if (!r || !r.ok) return { ok: false, reason: (r && r.reason) || '保存できませんでした' };
            /* ★本当に 書けたかを 読み直す★（taiketsu 10-23 止2）
               共有層の remove は update().eq('id') が ★0行でも エラーが 無ければ ok★を 返す
               （見えない 行・別の 端末で 先に 消えた 等）。共有層は 変えずに ここで 確かめる。 */
            return Promise.resolve(sb.from('pay_partners').select('id,deleted_at').eq('id', id).maybeSingle()).then(function (q) {
              if (q && q.error) return { ok: false, reason: err(q.error) };
              if (!q || !q.data || !q.data.deleted_at) return { ok: false, reason: '消せたか 確かめられませんでした。もう一度 お試しください' };
              return { ok: true };
            });
          }).catch(function (e) { return { ok: false, reason: err(e) }; });
        },
        /* ★前に 消した 取引先を 戻す★（同じ 名前で 足す時に「混ぜる」を 選んだ時・手本＝代行請求書 mazeruKaKiku）
           ＝共有層の upsert を 呼ぶだけ（deleted_at を 外す・中身は 前の まま）。★同じ id★＝前の 請求書・繰越が 続く。 */
        revive: function (id) {
          if (!suite) return Promise.resolve({ ok: false, reason: '共有データ層がありません' });
          return Promise.resolve(sb.from('pay_partners').select('id,sort,data,deleted_at').eq('id', id).maybeSingle()).then(function (q) {
            if (q && q.error) return { ok: false, reason: err(q.error) };
            var row = q && q.data;
            if (!row) return { ok: false, reason: 'この取引先が見つかりません' };
            return Promise.resolve(suite.partners.upsert({ id: id, sort: row.sort, data: row.data || {}, revive: true })).then(function (w) {
              return (w && w.ok) ? { ok: true, id: id } : { ok: false, reason: (w && w.reason) || '保存できませんでした' };
            });
          }).catch(function (e) { return { ok: false, reason: err(e) }; });
        },
        /* ★消した 取引先の 名前★（読むだけ）＝消した 相手の 下書きが 一覧・紙で
           「（消えた取引先）」「（取引先が未選択）」に ならない為。共有層の list は 消した 物を 返さないので ここで 読む。
           ★読めない時は null★（0件の [] と 作り分ける・taiketsu 10-23 止A②）＝画面は 名前を 引けないだけ・
             同じ 名前で 足す 時は「確かめられない」で 止める。行は 自分の 物だけ（倉庫の RLS）。 */
        gone: function () {
          return fetchAllQ(function (a, b) {
            return sb.from('pay_partners').select('id,data,deleted_at', { count: 'exact' }).order('id', { ascending: true }).range(a, b);
          }).then(function (r) {
            if (!r || r.error) return null;
            return (r.data || []).filter(function (x) { return x && x.deleted_at; });
          }).catch(function () { return null; });
        },
      },
    };
    return api;
  }

  global.SeikyuStore = { create: create, MAX_BUMP: MAX_BUMP };
})(typeof window !== 'undefined' ? window : globalThis);
