/* payroll-monthly.js — 月次給与の計算チェーン（headless・DOM非依存）
 *
 * ★このファイルは js/app.js から【移設】したものです。ロジックは1文字も変えていません。
 *   差分は state.month / state.company / state._otHist を明示引数 ctx に置き換えただけ。
 *   js/app.js 側は同名の薄いラッパから、ここへ委譲します（＝計算の唯一の真実源）。
 *
 * なぜ移設したか: グリッド/チャット/現UI/CI が同じ計算を呼べるようにするため。
 *   UIの中に計算があると、別の入口(オペレーション)から呼べず、数式で再実装する誘惑が生まれる。
 *
 * ctx = { company, month, otHist }
 *   company … state.company 相当（会社設定）
 *   month   … 'YYYY-MM'（対象月）
 *   otHist  … { empId: [{otMin,holidayMin}...] } 36協定の過去履歴（警告側で使用）
 *
 * 【利用】ブラウザ window.PayrollMonthly / Node require('./payroll-monthly.js')
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory(require('./calc.js'), require('./payroll-calc.js'), require('./warimashi.js'),
      require('./zaiseki.js'), require('./juminzei.js'), require('./holidays.js'), require('./shotokuzei-hei.js'),
      require('./shiharai-chosho.js'), require('./pay-rule.js'), require('./shakaihoken-hyo.js'), require('./koyo-hoken.js'), require('./bank-holidays.js'));
  } else {
    // ★SHAKAIHOKEN_HYO は `const` 宣言でwindowに付かない(script global の字句スコープにだけ居る)。
    //   このUMDラッパはグローバルスコープで実行されるので bare 参照で拾える。window経由だけだと
    //   料率が既定フォールバック(0.04955)に落ちて健保が静かに間違う。
    root.PayrollMonthly = factory(root.PayslipCalc, root.PayrollCalc, root.Warimashi, root.Zaiseki, root.Juminzei,
      root.Holidays, root.ShotokuzeiHei, root.ShiharaiChosho, root.PayRule,
      (typeof SHAKAIHOKEN_HYO !== 'undefined' ? SHAKAIHOKEN_HYO : root.SHAKAIHOKEN_HYO), root.KoyoHoken, root.BankHolidays);
  }
})(typeof self !== 'undefined' ? self : this,
  function (_Calc, _PayrollCalc, _Warimashi, _Zaiseki, _Juminzei, _Holidays, _Hei, _Chosho, _PayRule, _SHH, _KoyoHoken, _Bank) {
  'use strict';

  // 依存の解決は「読み込み時に渡された物 → 無ければ実行時にグローバル」＝app.jsの遅延参照と同じ挙動(読込順に強い)
  var G = (typeof globalThis !== 'undefined') ? globalThis : (typeof window !== 'undefined' ? window : {});
  function Calc() { return _Calc || G.PayslipCalc; }
  function PC() { return _PayrollCalc || G.PayrollCalc; }
  function W() { return _Warimashi || G.Warimashi; }
  function ZK() { return _Zaiseki || G.Zaiseki; }
  function JZ() { return _Juminzei || G.Juminzei; }
  function BH() { return _Bank || G.BankHolidays; }
  function HD() { return _Holidays || G.Holidays; }
  function HEI() { return _Hei || G.ShotokuzeiHei; }
  function SC() { return _Chosho || G.ShiharaiChosho; }
  function PR() { return _PayRule || G.PayRule; }
  function SHH() { return _SHH || G.SHAKAIHOKEN_HYO || null; }
  function KH() { return _KoyoHoken || G.KoyoHoken; }

  // 全角数字/読点も数値化(M3: 全角123が0に化けるのを防ぐ)
  var num = function (v) { var s = String(v == null ? 0 : v).replace(/[０-９．]/g, function (d) { return String.fromCharCode(d.charCodeAt(0) - 0xFEE0); }).replace(/[，、]/g, '').replace(/[, ]/g, ''); var n = Number(s); return isNaN(n) ? 0 : n; };

  function C(ctx) { return (ctx && ctx.company) || {}; }
  function YM(ctx) { return (ctx && ctx.month) || ''; }

  // ── カスタム給(PayRule) ──
  // カスタム給の既定spec(固定 +「歩合 か 時給×時間 の高い方」)。payType=カスタムに切替時にlazy初期化。
  function defPayRule() { return { fixed: '', variable: { mode: 'max', parts: [{ type: 'commission', amount: '', label: '' }, { type: 'hourly', amount: '', label: '' }] } }; }
  function ensurePayRule(e) { if (!e.payRule || !e.payRule.variable) e.payRule = defPayRule(); if (!e.payRule.variable.parts) e.payRule.variable.parts = []; return e.payRule; }
  function payRuleCtx(e) { if (e && e._ledgerCtx) return e._ledgerCtx; return { workMin: workedMin(e), workDays: kintaiVal(e, /出勤/), sales: num(e.salesAmt), commission: num(e.commissionAmt), count: num(e.pieceCount) }; }
  function payRuleResult(e) { var pr = PR(); if (!pr) return null; ensurePayRule(e); return pr.basePay(e.payRule, payRuleCtx(e)); } // B5: payRule未初期化(null)でも既定を作ってから評価=基本給0の黙り込みを防ぐ

  // ── 料率 ──
  function employRateOf(code, year, ctx) { var k = KH(); if (!k) return 0.005; return k.employRate(code, year || k.employYearOfYm(YM(ctx))); }
  function prefRate(code, payYm) { var S = SHH(); if (S && S.getKenko) { var k = S.getKenko(code, payYm); var sh = S.getShienkin ? S.getShienkin(payYm) : 0; return k.jugyoin + sh; } var K = (S && S.KENKO_RITSU) || {}; return (K[code] && K[code].jugyoin) || 0.04955; }

  // ── 通勤 ──
  /* マイカー通勤 1か月非課税限度（片道km）
     ★出典を lib 自身が名乗る★（2026-08-18 指示役の指摘）:
       中央 statutory には この表の kind が無い。だから画面が別の kind（所得税の税額表）の
       出典を出していて ★押すと出る根拠が嘘★になっていた。
       ⇒ ★値を作った所が 自分の出典を持つ★。画面はこれを見せる。
     ★時期★: この表は ★令和8年4月〜★。それより前の月には この表を当ててはいけない。
       ただし ★旧表は持っていない★ので、額は今までどおり返し（計算は1円も変えない）、
       ★「その月には この表は使えない」と言える印(stale)を別の口で返す★。
       ＝★黙って新しい表を返さない★（画面が「分かりません」と言える）。 */
  var COMMUTE_CAR_SOURCE = {
    name: '国税庁 No.2585 通勤手当の非課税限度額（マイカー等）',
    url: 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/gensen/2585.htm',
    from: '2026-04',            // 令和8年4月〜（施行）
    verified_at: '2026-07',     // 12区分を公式で照合した月
    kubun: 12,
  };
  /** その月に この表を当ててよいか＋額。★施行日より前は notForThisMonth=true★（額は今までどおり） */
  function carCommuteNonTaxInfo(km, ym) {
    var m = String(ym || '');
    return {
      yen: carCommuteNonTax(km),
      source: COMMUTE_CAR_SOURCE,
      notForThisMonth: !!(m && m < COMMUTE_CAR_SOURCE.from),
    };
  }
  function carCommuteNonTax(km) {
    km = num(km);
    if (km < 2) return 0; if (km < 10) return 4200; if (km < 15) return 7300; if (km < 25) return 13500; if (km < 35) return 19700; if (km < 45) return 25900;
    if (km < 55) return 32300; if (km < 65) return 38700; if (km < 75) return 45700; if (km < 85) return 52700; if (km < 95) return 59600; return 66400;
  }
  function commuteLimit(e) { return e.commuteType === 'car' ? carCommuteNonTax(e.commuteKm) : 150000; }
  // 通勤手当を shikyu に同期（commute>0なら通勤手当(非課税)行を用意・非課税限度を方法/距離で設定）
  function syncCommute(e) {
    var idx = e.shikyu.findIndex(function (x) { return /通勤/.test(x.label); });
    var v = num(e.commute), lim = commuteLimit(e);
    if (v > 0) { if (idx < 0) e.shikyu.push({ label: '通勤手当', value: String(v), hikazei: true, nonTaxLimit: lim }); else { e.shikyu[idx].value = String(v); e.shikyu[idx].hikazei = true; e.shikyu[idx].nonTaxLimit = lim; } }
    else if (idx >= 0) e.shikyu.splice(idx, 1);
  }

  // ── 短時間区分・標準報酬の基礎 ──
  function stType(e) { return (e && e.shortTimeType) || ''; }
  function santeiRule(e) { var t = stType(e); return t === 'tanjikan' ? { primary: 11, fallback: 0 } : t === 'part' ? { primary: 17, fallback: 15 } : { primary: 17, fallback: 0 }; } // 算定基礎(定時決定)の日数基準
  function gekkakuTh(e) { return stType(e) === 'tanjikan' ? 11 : 17; } // 随時改定は17日(短時間労働者のみ11日・パートの15日特例は無い)
  function shahoBasisOf(e) { var s = e.shaho || {}, t = stType(e), th = (t === 'tanjikan' ? 11 : t === 'part' ? 15 : 17); return Calc().shahoBase({ mode: s.mode || 'teiji', months: s.months || [], mikomi: s.mikomi, value: s.manual, threshold: th }); }

  // ── 割増 ──
  // 割増基礎に入れるか（割増賃金は常に除外／明示include優先／明示exclude／既定は通勤・家族を除外＝実態の暫定）
  function isInBasis(e, label) {
    label = label || ''; if (/割増|残業|時間外|深夜|休日(出勤)?手当/.test(label)) return false; // 自動計算する割増系は単価基礎に入れない(二重防止)
    if ((e.wbInclude || []).indexOf(label) >= 0) return true;
    if ((e.wbExclude || []).indexOf(label) >= 0) return false;
    return !/通勤|家族/.test(label);
  }
  function warimashiBasis(e) { return (e.shikyu || []).filter(function (x) { return isInBasis(e, x.label); }).reduce(function (a, x) { return a + num(x.value); }, 0); }
  function dmin(o) { return num(o && o.h) * 60 + num(o && o.m); }
  function warimashiMins(w) {
    w = w || {};
    if ((w.mode || 'easy') === 'detail') {
      var d = w.detail || {}; var g = function (k) { return dmin(d[k]); };
      return { otMin: g('ot') + g('otNight') + g('over60') + g('over60Night'), nightMin: g('night') + g('otNight') + g('over60Night') + g('holidayNight'), holidayMin: g('holiday') + g('holidayNight') };
    }
    return { otMin: dmin({ h: w.otH, m: w.otM }), nightMin: dmin({ h: w.nightH, m: w.nightM }), holidayMin: dmin({ h: w.holidayH, m: w.holidayM }) };
  }
  function warimashiOf(e, ctx) {
    var Wm = W();
    if (!Wm) return { total: 0, lines: [], unit: 0 };
    if (e.payType === '役員') return { total: 0, lines: [], unit: 0 }; // 役員は割増(残業)の概念なし
    var co = C(ctx);
    var pctRate = function (v) { return (v != null && v !== '') ? num(v) / 100 : undefined; };
    var rates = { ot: pctRate(co.rateOt), holiday: pctRate(co.rateHoliday), night: pctRate(co.rateNight), over60Add: pctRate(co.rateOver60) };
    if (e.payType === '歩合') { // 出来高払=単価(基本給÷総労働時間)に時間外+0.25/深夜+0.25/法定休日+0.35の上乗せのみ(1.0は基本給に内包)。会社の率上書きは歩合にも反映(rates)
      var wc = e.warimashi || {}; var segc = { ot: dmin({ h: wc.otH, m: wc.otM }), night: dmin({ h: wc.nightH, m: wc.nightM }), holiday: dmin({ h: wc.holidayH, m: wc.holidayM }) };
      // ★割増の基礎は実際の基本給=高い方(歩合実績 vs 保障給)。保障給が効く月に割増が過小になるのを防ぐ(労基37条)
      var wmin = workedMin(e); var baseForWari = Wm.commissionBasePay(num(e.commissionAmt), e.hourlyGuarantee, wmin);
      return Wm.commission({ commissionTotal: baseForWari, totalWorkMin: wmin, seg: segc, rates: rates });
    }
    var ah = (e.annualHolidays != null && e.annualHolidays !== '') ? e.annualHolidays : co.annualHolidays; // 会社規定・従業員で任意上書き
    var dwh = (e.dailyWorkH != null && e.dailyWorkH !== '') ? e.dailyWorkH : co.dailyWorkH;
    var dwm = (e.dailyWorkM != null && e.dailyWorkM !== '') ? e.dailyWorkM : co.dailyWorkM;
    var ly = parseInt(String(YM(ctx) || '').slice(0, 4), 10) || 0; var leap = (ly % 4 === 0 && ly % 100 !== 0) || (ly % 400 === 0); // 対象月の年が閏年なら年間日数366(月平均所定の分母)
    var mh = (e.minashiH != null && e.minashiH !== '') ? e.minashiH : co.minashiH; var minashiMin = num(mh) * 60; // 固定残業(みなし)時間=会社規定・従業員で上書き可。時間外の基本割増から控除
    if (e.payType === 'カスタム') { // 固定側=通常割増(easy) + 歩合側=歩合上乗せ(commission) を分けて合算(労基37条・分解はPayRuleのfixedForWari/pieceworkForWari)
      var pr = payRuleResult(e) || { fixedForWari: 0, pieceworkForWari: 0 }; var wc2 = e.warimashi || {};
      var fixW = Wm.easy({ base: pr.fixedForWari, annualHolidays: ah, dailyHours: num(dwh) + num(dwm) / 60, rates: rates, leap: leap, otH: wc2.otH, otM: wc2.otM, nightH: wc2.nightH, nightM: wc2.nightM, holidayH: wc2.holidayH, holidayM: wc2.holidayM, minashiMin: minashiMin });
      var segp = { ot: dmin({ h: wc2.otH, m: wc2.otM }), night: dmin({ h: wc2.nightH, m: wc2.nightM }), holiday: dmin({ h: wc2.holidayH, m: wc2.holidayM }) };
      var pcW = Wm.commission({ commissionTotal: pr.pieceworkForWari, totalWorkMin: workedMin(e), seg: segp, rates: rates });
      (fixW.lines || []).forEach(function (l) { l.unit = fixW.unit; }); (pcW.lines || []).forEach(function (l) { l.unit = pcW.unit; }); // 内訳の単価は各側の実単価(歩合側は commission が「歩合 …」とラベル済)
      return { total: (fixW.total || 0) + (pcW.total || 0), lines: (fixW.lines || []).concat(pcW.lines || []), unit: (fixW.unit || pcW.unit || 0), split: true };
    }
    var w = e.warimashi || {}, dailyH = num(dwh) + num(dwm) / 60;
    var common = { base: warimashiBasis(e), annualHolidays: ah, dailyHours: dailyH, rates: rates, leap: leap };
    // ★時給/日給の割増単価は労基則19条=時給(時給額そのもの) / 日給(日給額÷1日所定時間)。一律手当(月額)は月平均所定で時給換算して加算。
    //  月給/カスタムは従来どおり(基礎÷月平均所定)＝common.unit未指定。日給者の残業が月給算式で過小になるsilent-wrongを根治(P0)。
    if (e.payType === '時給' || e.payType === '日給') {
      var stdH = Wm.monthlyStdHours(ah, dailyH, leap);
      var baseShikyu = (e.shikyu || []).filter(function (x) { return /基本給/.test(x.label || ''); }).reduce(function (a, x) { return a + num(x.value); }, 0);
      var teateMonthly = Math.max(0, warimashiBasis(e) - baseShikyu);
      var baseHourly = (e.payType === '時給') ? num(e.hourly) : (dailyH > 0 ? num(e.base) / dailyH : 0);
      common.unit = baseHourly + (stdH > 0 ? teateMonthly / stdH : 0);
    }
    if (w.mode === 'detail') {
      var d = w.detail || {}; var seg = {}; ['ot', 'otNight', 'over60', 'over60Night', 'night', 'holiday', 'holidayNight'].forEach(function (k) { seg[k] = dmin(d[k]); });
      return Wm.detail({ base: common.base, unit: common.unit, annualHolidays: common.annualHolidays, dailyHours: common.dailyHours, rates: common.rates, leap: common.leap, seg: seg, minashiMin: minashiMin });
    }
    return Wm.easy({ base: common.base, unit: common.unit, annualHolidays: common.annualHolidays, dailyHours: common.dailyHours, rates: common.rates, leap: common.leap,
      otH: w.otH, otM: w.otM, nightH: w.nightH, nightM: w.nightM, holidayH: w.holidayH, holidayM: w.holidayM, minashiMin: minashiMin });
  }

  // ── 勤怠 ──
  function kintaiVal(e, re) { var r = (e.kintai || []).find(function (x) { return re.test(x.label || ''); }); return r ? num(r.value) : 0; }
  function workedMin(e) { return num(e.workedH) * 60 + num(e.workedM); }
  function workedLabel(e) { var m = workedMin(e); return Math.floor(m / 60) + ':' + ('0' + (m % 60)).slice(-2); }
  // 実出勤日数(日給の基本給用)。無給代休(daikyuDeduct)なら代休取得を出勤から控除
  function effShukkin(e, ctx) { var co = C(ctx); var s = Math.max(0, kintaiVal(e, /出勤/)); if ((co.ruleOn || {}).daikyu && co.daikyuDeduct) s = Math.max(0, s - kintaiVal(e, /代休取得/)); return s; } // 出勤日数は0未満にしない(負の支給を防ぐ)

  // 時給=時給単価×労働時間 / 日給=日給額×出勤日数 で基本給を自動算出(月給は手入力のまま)
  // 基本給を状態から導出(単一ソース)。休暇中=休暇中の金額・時給=時給×労働時間・日給=日給×出勤・月給/役員=基本給。復職/再就職で自動的に元へ戻る
  // 時給・日給の 基本給（自動）＝計算と 画面の 注（app.js basePayNoteOnly）の 単一ソース（2026-11-06＝前は 画面が 時給×(分/60) で 順番違い＝903円×130分 で 1円 ずれ）
  function jikyuBase(e) { return yenRound(num(e.hourly) * workedMin(e) / 60); }
  function nikkyuBase(e, ctx) { return yenRound(num(e.base) * effShukkin(e, ctx)); }
  // 基本給（自動）の 額＝syncBasePay と 画面の 注（app.js basePayNoteOnly）の 単一ソース（2026-11-06＝前は 休業中も 注だけ 時給・日給の 式だった）
  function basePayAmt(e, ctx) {
    var amt;
    if (e.workStatus && e.workStatus !== 'normal') { var _lwi = leaveNoWorkInfo(e, YM(ctx), ctx); amt = (_lwi && _lwi.partial) ? num(e.base) : num(e.leavePay); } // 部分月の産育休=満額(compute側で不就労を欠勤控除)/それ以外=休業中の金額を手入力
    else if (e.payType === '時給') amt = jikyuBase(e);
    else if (e.payType === '日給') amt = nikkyuBase(e, ctx);
    else if (e.payType === '歩合') amt = W() ? W().commissionBasePay(e.commissionAmt, e.hourlyGuarantee, workedMin(e)) : Math.max(num(e.commissionAmt), yenRound(num(e.hourlyGuarantee) * workedMin(e) / 60)); // 歩合実績と保障給(時給×総労働時間)の高い方=労基27条
    else if (e.payType === 'カスタム') { var _pr = payRuleResult(e); amt = _pr ? _pr.base : 0; } // 固定+変動{なし/単一/高い方}をPayRuleで評価
    else amt = num(e.base);
    return amt;
  }
  function syncBasePay(e, ctx) {
    if (!e.shikyu) e.shikyu = [];
    var amt = basePayAmt(e, ctx);
    var idx = e.shikyu.findIndex(function (x) { return /基本給/.test(x.label || ''); });
    if (idx < 0) e.shikyu.unshift({ label: '基本給', value: String(amt) }); else e.shikyu[idx].value = String(amt);
  }

  // ── 住民税・在籍・カレンダー ──
  // 住民税の当月天引き額: 年額モードは特別徴収12分割+退職時(一括/普通)。既定monthlyは月額直接入力のまま(回帰ゼロ)
  function residentTaxOf(e, ctx) {
    if (e.residentTaxMode === 'annual') { var jz = JZ(); if (jz && jz.juminForMonth) return jz.juminForMonth({ annualTax: num(e.residentTaxAnnual), ym: YM(ctx), retireYmd: e.taishokuYmd, ikkatsu: !!e.residentTaxIkkatsu }); }
    return num(e.residentTax);
  }
  function isActiveInMonth(e, ym) { var z = ZK(); return z ? z.isActiveInMonth(e, ym) : !(e.retired && !e.taishokuYmd); }
  function prorateInfo(e, ym) { var z = ZK(); return z ? z.prorateInfo(e, ym) : { prorate: false, factor: 1, shahoMonth: true, isJoin: false, isLeave: false, zd: 0, dim: 0, mid: false }; }
  // 勤怠カレンダー: その月の所定労働日数(暦日−休みの曜日−祝日−会社独自休)。祝日エンジン未読込ならnull
  function scheduledDaysOf(ym, ctx) { var H = HD(); if (!H) return null; var co = C(ctx); return H.scheduledWorkdays(ym, co.holidays || [], co.companyHolidays || []); }
  // 産休/育休が月途中(部分月)のときの当月不就労「所定労働日数」。就労分だけ支払う日割の土台(実務標準=所定労働日方式/freee)。
  //  対象= workStatus∈{産休,育休} かつ 月給 かつ 完全月給制でない かつ 開始/終了日あり かつ カレンダー可。対象外=null(=従来のleavePay手入力に委ねる=回帰ゼロ)。
  //  返り値 {total:当月所定, noWork:不就労所定, partial:noWork<total}。partial=false(=全月休業)はleavePay運用。
  function leaveNoWorkInfo(e, ym, ctx) {
    if (!e || !(e.workStatus === 'sankyu' || e.workStatus === 'ikukyu')) return null;
    if (e.payType !== '月給') return null;                         // 月給のみ(時給/日給/歩合は実績ベース)
    if (C(ctx).kanzenGekkyu) return null;                          // 完全月給制は控除しない=従来
    if (!e.leaveStartYmd || !e.leaveEndYmd) return null;            // 日付未設定=従来フォールバック
    var H = HD(); if (!H || !H.scheduledWorkdaysBetween) return null; // カレンダー未読込=従来
    var co = C(ctx); var rest = co.holidays || [], comp = co.companyHolidays || [];
    var total = H.scheduledWorkdays(ym, rest, comp); if (!(total > 0)) return null;
    var noWork = H.scheduledWorkdaysBetween(ym, rest, comp, e.leaveStartYmd, e.leaveEndYmd);
    return { total: total, noWork: noWork, partial: (noWork < total) };
  }
  // 甲欄の「扶養親族等の数」に足す本人の人的加算(障害者/寡婦orひとり親/勤労学生)。甲(ko)のみ、乙/丙は0。
  function jintekiOf(e, taxClass) {
    var pc = PC();
    if (taxClass !== 'ko' || !(pc && pc.honninJintekiCount)) return 0;
    return pc.honninJintekiCount({ shogai: !!e.honninShogai, kafuHitorioya: e.honninKafuHitorioya || '', kinrou: !!e.honninKinrou });
  }

  /* ★日割の 円＝1e-6 に 丸めてから 四捨五入★（2026-11-06＝前は Math.round(額×係数)＝42×17/28＝25.5 が 25.4999… で 25・正 26。
     額 1〜60万円×暦日 28〜31×在籍日の 約6,800万組中 24,739組。額×在籍日/暦日 の 端数は 1/暦日 刻み＝1e-6 の 丸めで 0.5 以外は 動かない） */
  function hiwariYen(v, factor) { return Math.round(Math.round(v * factor * 1e6) / 1e6); }
  /* 時給×分/60・日給×日 の 円＝同じく 1e-6 に 丸めてから 四捨五入（2026-11-06・warimashi.js yenRound と 同じ式＝W() が 無い 時も 同じ 値） */
  function yenRound(v) { return Math.round(Math.round(v * 1e6) / 1e6); }

  // ── 月次の本体 ──
  function compute(e, ctx) {
    syncCommute(e); syncBasePay(e, ctx);
    var month = YM(ctx);
    var pr = prorateInfo(e, month); e._prorate = pr;
    var lw = leaveNoWorkInfo(e, month, ctx); e._leaveNoWork = lw; // 産休/育休 部分月の不就労所定日数(就労分だけ支払う日割の土台)
    var sb = shahoBasisOf(e);
    // 標準報酬未確定時の暫定基礎は「割増を除く固定支給(通勤含む)」。割増(残業)で社保が膨らまないように。
    var fb = (e.shikyu || []).reduce(function (a, x) { return a + num(x.value); }, 0);
    e.hyojunBase = sb.hoshu > 0 ? sb.hoshu : fb;
    var w = warimashiOf(e, ctx); e._wari = w; // 割増は満額base(=e.shikyu)で算定済→日割の影響を受けない
    var shikyu = (e.shikyu || []).slice();
    // ★K4 §3: 台帳を取り込んだ月は、台帳の非課税ぶん(hikazei:true の実費等)を非課税支給として別に足す。
    //  local slice に足すだけ=非永続(再取り込みで重複しない)。hikazei:true→源泉/課税には入らず、総支給と手取りには入る。
    if (e._ledgerCtx && num(e._ledgerHikazei) > 0) shikyu = shikyu.concat([{ label: '台帳（非課税支給）', value: num(e._ledgerHikazei), hikazei: true }]);
    // 入社月/退職月の日割: 基本給＋課税手当を在籍日数で日割(通勤/非課税/割増は除外)。標準報酬(hyojunBase)・割増は満額のまま。
    if (pr.prorate && pr.factor < 1) { shikyu = shikyu.map(function (x) { if (x.hikazei || /通勤|割増/.test(x.label || '')) return x; return { label: x.label, value: hiwariYen(num(x.value), pr.factor), hikazei: x.hikazei, nonTaxLimit: x.nonTaxLimit }; }); }
    if (w.total > 0) shikyu = shikyu.concat([{ label: '割増賃金', value: w.total }]); // 課税・総支給・雇用保険ベースに算入(日割しない)
    // 欠勤控除(月給・日給月給制): 月給で欠勤があれば不就労分を控除(完全月給制はしない)。割増基礎/標準報酬は満額のまま(=このローカルshikyuにだけ負の行を足す)
    // ★日割する月(入社月/退職月)は欠勤控除を併用しない(二重控除防止)
    var coK = C(ctx);
    if (!pr.prorate && e.payType === '月給' && !(e.workStatus && e.workStatus !== 'normal') && !coK.kanzenGekkyu) {
      var kday = kintaiVal(e, /欠勤/);
      if (kday > 0) {
        var ahK = (e.annualHolidays != null && e.annualHolidays !== '') ? e.annualHolidays : coK.annualHolidays;
        var dhK = num((e.dailyWorkH != null && e.dailyWorkH !== '') ? e.dailyWorkH : coK.dailyWorkH) + num((e.dailyWorkM != null && e.dailyWorkM !== '') ? e.dailyWorkM : coK.dailyWorkM) / 60;
        var kgaku = PC().calcKekkin({ base: num(e.base), ym: month, kekkinDays: kday, annualHolidays: ahK, dailyHours: dhK, method: coK.kekkinMethod });
        kgaku = Math.min(kgaku, num(e.base)); // 基本給を超えて引かない
        if (kgaku > 0) shikyu = shikyu.concat([{ label: '欠勤控除', value: -kgaku }]);
      }
    }
    // 産休/育休が月途中(部分月): 就労分だけ支払う=不就労の所定日数を「所定労働日方式」で控除(実務標準/freee・出典リサーチ)。
    //  社保は月末基準で別途免除(下)・所得税/雇用保険は残額(支給)に発生。★退職/入社月(pr.prorate)は日割優先で併用しない(二重控除防止)。会社が休業中に払う額はleavePayで加算(任意・通常0)。
    if (!pr.prorate && lw && lw.partial && !coK.kanzenGekkyu && lw.noWork > 0) {
      var lgaku = PC().calcKekkin({ base: num(e.base), ym: month, kekkinDays: lw.noWork, method: 'scheduled', scheduledDays: lw.total });
      lgaku = Math.min(lgaku, num(e.base)); // 基本給を超えて引かない
      if (lgaku > 0) shikyu = shikyu.concat([{ label: (e.workStatus === 'ikukyu' ? '育休' : '産休') + '不就労控除', value: -lgaku }]);
    }
    if (lw && lw.partial && num(e.leavePay) > 0) shikyu = shikyu.concat([{ label: '休業中支給', value: num(e.leavePay) }]); // 会社が休業中に払う額(課税・社保対象・任意)
    // 産休/育休の社保免除を月末在籍基準で当月判定。日付未設定=null→従来(e.applyの全月免除)のまま=回帰ゼロ。
    var apply = e.apply;
    if (e.workStatus === 'sankyu' || e.workStatus === 'ikukyu') {
      var zk = ZK();
      var ex = (zk && zk.shahoExemptMonthly) ? zk.shahoExemptMonthly({ leaveType: e.workStatus, startYmd: e.leaveStartYmd, endYmd: e.leaveEndYmd, ym: month, leaveDaysInMonth: num(e.leaveDaysInMonth) }) : null;
      e._shahoExemptThisMonth = ex; // 注記用
      if (ex != null) { apply = Object.assign({}, e.apply || {}, { health: ex ? false : true, pension: ex ? false : true, kaigo: ex ? false : true }); }
    }
    // 丙欄(日雇い): 所得税=日額表丙欄(日給)×出勤日数。丙は甲乙の算式を使わず表引き(taxClass='hei')
    var heiAmt = null;
    // 丙(日雇い)は日額表の表引き=「日給(=日額)」前提。丙×非日給は日額でないので甲で計算(silent-wrong防止・UIで警告)
    var heiActive = (e.taxClass === 'hei' && e.payType === '日給');
    var taxYear = taxYearOf(ctx); // ★所得税の表は 支払日の 年で 選ぶ（下の taxYearOf）★
    if (heiActive) { var SHhei = HEI(); if (SHhei) heiAmt = SHhei.heiTax(num(e.base), { year: taxYear }) * kintaiVal(e, /出勤/); }
    // 社保の当月/翌月徴収(会社設定 shahoTiming)。既定/'current'=現行(回帰ゼロ)。'next'=入社月0/月末退職2/月中退職1(前月分控除)
    var _tim = coK.shahoTiming, _shMult = 1, _shMonth = pr.shahoMonth;
    if (_tim === 'next') { var _zk = ZK(); if (_zk && _zk.shahoChargeMonths) _shMult = _zk.shahoChargeMonths({ timing: 'next', ym: month, joinYmd: e.joinYmd, taishokuYmd: e.taishokuYmd }); _shMonth = true; /* 翌月はmultで表現し旧shahoMonth抑止 */ }
    var effTaxClass = (e.taxClass === 'hei' && e.payType !== '日給') ? 'ko' : e.taxClass; // 丙×非日給は甲で計算
    // 甲欄のみ: 本人の人的加算(障害者/寡婦orひとり親/勤労学生)を扶養親族等の数に足す(乙/丙は対象外)
    var effFuyou = num(e.fuyou) + jintekiOf(e, effTaxClass);
    // ★K3 業務委託=204条掲載報酬の源泉(区分該当時のみ)。対象額=支給合計(税込・安全側)。非該当(代行)は0=控除ゼロ維持。
    var contractorGensen = 0;
    // ★源泉の対象額=課税支給のみ(非課税の通勤等 hikazei:true は除外・住宅手当など課税手当は対象)。taxableTotalで課税支給を単一ソース化。
    if (e.employmentType === 'contractor') {
      var _SC = SC();
      if (_SC) {
        var _payG = Calc().taxableTotal(shikyu);
        // ★ホステス等(204条1項6号)は「5,000円×計算期間の日数」を引く＝日数が要る。出勤日数を渡す。
        //   日数が0なら lib 側が0を返す（控除0で多く引く方に倒さない）。
        contractorGensen = _SC.gensenFor(e.houshuKubun, _payG, { monthlySalary: 0, days: effShukkin(e, ctx) });
      }
    }
    var r = Calc().computePayslip({ shikyu: shikyu, birthYmd: e.birthYmd, payYm: month, taxYear: taxYear, fuyou: effFuyou, taxClass: effTaxClass, heiTaxAmount: heiAmt, residentTax: residentTaxOf(e, ctx), healthRate: prefRate(e.pref, month), employRate: employRateOf(coK.gyoshu, null, ctx), hyojunBase: e.hyojunBase, apply: apply, extraKojo: e.extraKojo, shahoMonth: _shMonth, shahoMult: _shMult, employmentType: e.employmentType, contractorGensen: contractorGensen });
    if (e.employmentType !== 'contractor') applyNenchoAdj(e, r, ctx); // 年末調整の過不足を反映(業務委託=年調なし=対象外)
    return r;
  }
  // 年末調整の過不足(還付/追徴)を、指定した対象月の給与明細に反映する。★法定計算後の純調整=税/社保/雇用/課税には影響しない★。
  //  e.nenchoAdj={ym,amount}(amount<0=還付/>0=不足額徴収)。amountは反映時にnenComputeのkabusokuを凍結して持つ。
  function applyNenchoAdj(e, r, ctx) {
    var adj = e && e.nenchoAdj; if (!adj || adj.ym !== YM(ctx)) return; var amt = num(adj.amount); if (!amt) return;
    if (amt < 0) { r.shikyu = (r.shikyu || []).concat([{ label: '年末調整還付', value: -amt, hikazei: true }]); r.shikyuTotal = num(r.shikyuTotal) + (-amt); r.net = num(r.net) + (-amt); }
    else { r.kojo = (r.kojo || []).concat([{ label: '年末調整（不足額徴収）', value: amt }]); r.kojoTotal = num(r.kojoTotal) + amt; r.net = num(r.net) - amt; }
  }
  /* ★賃金として使う額★（司さん 2026-12-25＝年末調整の還付金は 労働保険・月額変更・算定・標準報酬の自動入力の 賃金から外す／賃金台帳の合計は そのまま）
     data＝保存済みの明細の行。pay＝総支給−還付の行。fumei＝還付が入っているか 分けられない（額は 推し量って引かない）：'ikou' 他ソフトから移した行／'gyou' 名前で 分けられない行。 */
  var KANPU_JI = /年末調整|年末精算|年末過不足|還付|過不足税|過納税|超過税|所得税|源泉|税金の戻り|税戻り|^年調|年調(?!整)/;
  function chinginOf(data) {
    var d = data || {}, rows = Array.isArray(d.shikyu) ? d.shikyu : [], pay = num(d.shikyuTotal), fumei = '';
    if (d.migrated === true) return { pay: pay, fumei: 'ikou' };
    if (!rows.length && pay > 0) fumei = 'gyou';
    rows.forEach(function (s) {
      var ji = String((s && s.label) || '').trim(), hik = !!s && s.hikazei === true;
      if (ji === '年末調整還付' && hik) {
        var v = s.value; if (typeof v === 'string') v = v.trim() === '' ? NaN : Number(v.replace(/,/g, ''));
        if (typeof v === 'number' && isFinite(v)) pay -= v; else fumei = 'gyou';
        return;
      }
      if (KANPU_JI.test(ji) || (hik && /税|過不足|過納|年末/.test(ji.replace(/非課税|課税|消費税|税込|税抜/g, '')))) fumei = 'gyou';
    });
    return { pay: pay, fumei: fumei };
  }
  function payDateObj(ctx) {
    var ym = YM(ctx) || '2026-06', y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)), c = C(ctx);
    var py = y, pm = m; if ((c.paydayRel || 'next') === 'next') { pm = m + 1; if (pm > 12) { pm = 1; py++; } }
    var dd = String(c.paydayDay == null ? '' : c.paydayDay); var last = new Date(py, pm, 0).getDate();
    var day = /末/.test(dd) ? last : Math.min(parseInt(dd, 10) || 25, last); if (day < 1) day = 1;
    return { y: py, m: pm, d: day };
  }
  /* ★所得税の 税額表を 選ぶ 年＝支払日の 年★（2026-11-04 R9 押し3）
     源泉徴収税額表は「その年の 1月1日 以後に 支払うべき 給与」に 当たる（令和8年度改正 Q&A Q1-1・R9 表は R9-01-01 以後 支払分）。
     前は 対象月の 年で 選んでいた＝12月分を 翌月(1月)払いの 会社は 古い 年の 表で 引いていた。
     ・支払日＝payDateObj（紙の 支給日・契約の 日）の 年。振込日を 休みで 前に 寄せても 年は 契約の 支給日で 決める（所基通36-9 の 支給日）。
     ・日払い／週払い（payCycle daily/weekly）は 月次の 支払日が 無い（その日・その週に 払う）＝対象月の 年の まま（taiketsu 止め1）。
       日別の 紙（app.js buildDailyData）は 日ごとの 年で 選ぶ。
     ・社保・介護・雇用・県の 率は 変えない（対象月で 選ぶ）。賞与は 支給月で 選ぶ（shoyo-zei）。
     ・12月の 保存済み 明細は 本番0件・テスト線0件（11-04 数えた）＝過去の 確定の 額は 変わらない。 */
  function taxYearOf(ctx) {
    var ym = YM(ctx), my = parseInt(String(ym || '').slice(0, 4), 10) || 2026;
    if (!ym) return my;
    var cyc = C(ctx).payCycle;
    if (cyc === 'daily' || cyc === 'weekly') return my;
    return payDateObj(ctx).y || my;
  }
  function payDateStr(ctx) { var o = payDateObj(ctx); return '令和' + (o.y - 2018) + '年' + o.m + '月' + o.d + '日'; }

  /* ★振込指定日＝その月の支給日★（銀行が休みなら 会社の決め方で寄せる）
     ─────────────────────────────────────────────────────────
     ★2026-08-27 まで こうなっていなかった★
       振込指定日は ★会社の設定に置いた 日付の欄が1つだけ★で、対象月を変えても そのまま。
       ⇒ ★空なら 全銀の取組日が 0000★／★先月のままなら 先月の日付が銀行へ行く★（実測）。
       ⇒ ★正しい日は payDateObj が もう計算できていた★＝持っている物を使っていなかっただけ。

     ★寄せる向きは 法律で決まっていない★（労基法24条は「一定の期日」までしか言わない）。
       ＝★焼き付けない★。会社の設定 paydayShift（'prev'＝前の営業日／'next'＝次の営業日）。
       ★既定は 'prev'（前の営業日）★＝世の中でいちばん多い形。
       ※ 2026-08-27 に本番の会社2件を数えたら ★どちらも振込指定日が空★＝
          「今どうしているか」は データに無かった。だから ★当てて 根拠を見せて 直させる★。

     ★銀行が休みの日は 法律で決まっている★＝bank-holidays.js（銀行法15条1項・施行令5条1項）。

     返り … {y,m,d,moved,from,reason,shift} ／ 寄せられない時は null（呼んだ側が止める） */
  /* ★支給日が「読める」か★（2026-09-03 指示役の裁定＝乙）
     ★読める★ … 半角の 1〜31 ／「末」を含む字（末日）
     ★読めない★ … 空・0・99・文字・★全角数字★・負・小数・空白だけ
     なぜ ここまで 厳しくするか（実測）:
       ・空/0/文字/★全角「１０」★ は `parseInt(dd,10) || 25` で ★黙って 25日★に なっていた
         ＝★お客が 10日と 入れたのに 23日に 振り込む★（全角は parseInt が 読めない）
       ・99 は 月末に 丸まっていた＝★画面の 案内に 無い★（案内は「末日は 31」）＝事故
     ⇒★紙（payDateObj）の 今までの 動きは 変えない★。★銀行へ 出す 道だけ 止める★
       （紙は 人が 読んで 気づける／振込は 気づかず 送金される）。 */
  function payDayReadable(ctx) {
    var dd = String((C(ctx).paydayDay == null) ? '' : C(ctx).paydayDay).trim();
    if (/末/.test(dd)) return true;
    if (!/^[0-9]{1,2}$/.test(dd)) return false;       /* ★全角・文字・空・小数・負は ここで 落ちる★ */
    var n = parseInt(dd, 10);
    return n >= 1 && n <= 31;
  }
  function furikomiShiftOf(ctx) { return C(ctx).paydayShift === 'next' ? 'next' : 'prev'; }
  function furikomiDateObj(ctx) {
    /* ★読めない 支給日では 何も 返さない★＝呼んだ側（画面・全銀）が 止まる（2026-09-03 裁定 乙） */
    if (!payDayReadable(ctx)) return null;
    var o = payDateObj(ctx);
    var B = BH();
    if (!B) return null;                       /* ★部品が無ければ 黙って何かを返さない★ */
    var which = furikomiShiftOf(ctx);
    var r = B.shift(o.y, o.m, o.d, which);
    if (!r) return null;
    r.shift = which;
    return r;
  }
  /* ★賞与の 振込指定日★（2026-09-03 指示役の裁定＝甲）
     ─────────────────────────────────────────────
     賞与は ★計算も 紙も 確定も 在る★のに ★振込だけ 月次しか 見ていなかった★。
     賞与の 支給日は ★自由文★（欄は ただの 文字・置き字「例 12月10日」・形の 検査なし）＝
     ★D-1 で 潰した「読めない 日付で お金を 動かす」と 同じ形★。
     ⇒★日付として 読める時だけ★ 振込に 使う（読めなければ null＝呼んだ側が 止まる）。
       ★今 入っている 自由文は 1文字も 消さない★（画面と 紙は そのまま＝県の 時と 同じ 逃し方）。
       ★銀行が 休みの日の 寄せ方は 月次と 同じ★（会社の paydayShift を そのまま 使う＝別の 決め方を 作らない）。 */
  function bonusDateObj(ctx) {
    var b = (ctx && ctx.bonus) || {};
    var v = String(b.payDay == null ? '' : b.payDay).trim();
    var m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(v);
    if (!m) return null;                                  /* ★自由文・全角・空は ここで 落ちる★ */
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1) return null;
    var last = new Date(y, mo, 0).getDate();
    if (d > last) return null;                            /* 2026-13-40 のような 値 */
    var B = BH(); if (!B) return null;
    var which = furikomiShiftOf(ctx);
    var r = B.shift(y, mo, d, which);
    if (!r) return null;
    r.shift = which;
    return r;
  }
  /* ★賞与の 取組日（全銀 4桁）★ … 読めない時は 空（＝1バイトも 作らない） */
  function bonusMMDD(ctx) {
    var o = bonusDateObj(ctx);
    var B = BH();
    return (o && B) ? B.mmdd(o) : '';
  }

  /* ★全銀の取組日（MMDD 4桁）★ … 出せない時は 空（呼んだ側が「作らせない」） */
  function furikomiMMDD(ctx) {
    var o = furikomiDateObj(ctx);
    var B = BH();
    return (o && B) ? B.mmdd(o) : '';
  }

  return {
    chinginOf: chinginOf, num: num, hiwariYen: hiwariYen, yenRound: yenRound, jikyuBase: jikyuBase, nikkyuBase: nikkyuBase, basePayAmt: basePayAmt,
    furikomiDateObj: furikomiDateObj, furikomiMMDD: furikomiMMDD, furikomiShiftOf: furikomiShiftOf, payDayReadable: payDayReadable, bonusDateObj: bonusDateObj, bonusMMDD: bonusMMDD,
    defPayRule: defPayRule, ensurePayRule: ensurePayRule, payRuleCtx: payRuleCtx, payRuleResult: payRuleResult,
    employRateOf: employRateOf, prefRate: prefRate,
    carCommuteNonTax: carCommuteNonTax, carCommuteNonTaxInfo: carCommuteNonTaxInfo, COMMUTE_CAR_SOURCE: COMMUTE_CAR_SOURCE, commuteLimit: commuteLimit, syncCommute: syncCommute,
    stType: stType, santeiRule: santeiRule, gekkakuTh: gekkakuTh, shahoBasisOf: shahoBasisOf,
    isInBasis: isInBasis, warimashiBasis: warimashiBasis, dmin: dmin, warimashiMins: warimashiMins, warimashiOf: warimashiOf,
    kintaiVal: kintaiVal, workedMin: workedMin, workedLabel: workedLabel, effShukkin: effShukkin, syncBasePay: syncBasePay,
    residentTaxOf: residentTaxOf, isActiveInMonth: isActiveInMonth, prorateInfo: prorateInfo,
    scheduledDaysOf: scheduledDaysOf, leaveNoWorkInfo: leaveNoWorkInfo, jintekiOf: jintekiOf,
    compute: compute, applyNenchoAdj: applyNenchoAdj, payDateObj: payDateObj, payDateStr: payDateStr, taxYearOf: taxYearOf,
  };
});
