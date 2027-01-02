/* app.js — 給与明細アプリ（ミント4タブ / STEP2 従業員マスタ拡張） */
(function(){
  'use strict';
  var $=function(s,r){return (r||document).querySelector(s);};
  var $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s));};
  /* -- 計算/警告エンジンへの委譲 --
   * 月次給与の計算は lib/payroll-monthly.js、黄警告は lib/payroll-warnings.js が唯一の真実源。
   * app.js に計算式は置かない(グリッド/チャット/CI が同じ物を呼べるようにするため)。
   * ctxOf() が state(対象月・会社設定・36協定履歴)をエンジンへ渡す唯一の橋。 */
  function PM(){ return (typeof PayrollMonthly!=='undefined')?PayrollMonthly:(typeof window!=='undefined'&&window.PayrollMonthly); }
  function PW(){ return (typeof PayrollWarnings!=='undefined')?PayrollWarnings:(typeof window!=='undefined'&&window.PayrollWarnings); }
  function ctxOf(){ return { company: state.company, month: state.month, otHist: state._otHist }; }
  // 丙欄の 字の 年＝所得税の 表を 選ぶ 年（支払日の 年・payroll-monthly taxYearOf と 同じ）。読めない時は 対象月の 年（2026-11-04）
  function heiNenOf(){ var pm=PM(), y=(pm&&pm.taxYearOf)?pm.taxYearOf(ctxOf()):parseInt(String(state.month||'').slice(0,4),10); y=y||2026; var H=HEI(), ks=(H&&H.HEI_BY_YEAR)?Object.keys(H.HEI_BY_YEAR).map(Number).filter(function(k){return k>0;}).sort(function(a,b){return a-b;}):[]; if(ks.length){ var hit=null; for(var i=0;i<ks.length;i++){ if(ks[i]<=y) hit=ks[i]; } y=(hit!=null)?hit:ks[0]; } return y-2018; } // 収録の無い年は 実際に 使う 表の 年（shotokuzei-hei tableFor と 同じ 選び方）

  /* ══ 契約(オペレーション)の入口 ══════════════════════════════════════
   *  設計: docs/SPEC_engine_grid_contract_v0.md
   *  ★業務の答えを出すのはオペだけ。面(この app.js)がやるのは
   *    「自分の形 → inputs への詰め替え」と「返ってきた物の見せ方・ファイル書き出し」だけ。
   *    ★面では1円も計算しない。
   *  ★呼ばれていない契約は「有る」と言わない — tests/op-boundary.test.mjs が
   *    「ops配下とテストの外から最低1箇所呼ばれているか」を見ている。
   */
  var _statSource = {};   // 中央(statutory)から流し込んだ行の出典・確認日。provenance に載せる
  function opPayrollMonthly(){
    var R = (typeof OpRegistry !== 'undefined') ? OpRegistry : (window && window.OpRegistry);
    if(!R) return null;
    if(!R.has('payroll.monthly')){
      var o = (typeof OpPayrollMonthly !== 'undefined') ? OpPayrollMonthly : (window && window.OpPayrollMonthly);
      if(!o) return null;
      R.register(o);
    }
    return R.get('payroll.monthly');
  }
  // 画面の状態 → オペの inputs（詰め替えるだけ。判定も計算もしない）
  function payrollInputs(emps){
    return { month: state.month, company: state.company, employees: emps,
      otHistory: state._otHist || {}, options: { statutorySource: _statSource } };
  }

  var num=function(v){ return PM().num(v); }; // 数値化は lib/payroll-monthly.js へ移設(単一定義)
  /* ★数の 字の 整え方を 1個 作って 使い回す★（2026-10-23 司さん「150人で重くなるのが問題」）
     ＝toLocaleString は 呼ぶ たびに 整え方を 作り直す＝158人の 入力タブで yen だけ 0.44秒（電話の 遅さ・実測）。
     出す 字は 同じ（NaN・-0・±Infinity・1e21 を 含む 20,008個で 違い 0＝taiketsu 実測）。 */
  var _JPN=(typeof Intl!=='undefined'&&Intl.NumberFormat)?new Intl.NumberFormat('ja-JP'):null;
  var _jp=function(n){ return _JPN?_JPN.format(n):n.toLocaleString('ja-JP'); };
  var yen=function(n){return '¥'+_jp(Math.round(n));};
  var fmtN=function(v){var n=num(v);return n?_jp(n):(v===0||v==='0'?'0':'');};
  function activeEmps(){ return state.employees.filter(function(e){return !e.retired;}); } // 稼働中(退職を除く)
  var esc=function(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');};
  var attr=function(s){return String(s==null?'':s).replace(/"/g,'&quot;');};
  /* ★id は 続けて 作っても 重ならない★（2026-11-06）＝前は 時刻（ミリ秒）だけ＝CSV の 一括取込で 何人 入れても 全員 同じ id・
     先月の 明細（ps_年月_id）が 倉庫で 1行に 上書きされ、人の upsert（id が 主キー）も 落ちた。
     時刻の 全桁＋その場で 増える 数＋乱数6字（別の 端末・別の 会社と 同じ ミリ秒でも 重ならない 為）。
     ★crypto.randomUUID は 使わない★＝secure でない 所・古い Safari で 投げる＝人の 追加と 読み込み（mergeEmp）が 落ちる（taiketsu 11-06）。 */
  var _uidN=0;
  var uid=function(){ _uidN++; return 'e'+Date.now().toString(36)+'_'+_uidN.toString(36)+'_'+(Math.random().toString(36).slice(2)+'000000').slice(0,6); }; // 区切り＋乱数は 必ず 6字（taiketsu 任意2）

  /* ★★CSVの文字コードを決める(勤怠CSV取込／他ソフト移行の★2か所とも★ここを通す)★★(2026-09-19)
     ★前★ 「UTF-8で読んで ★日本語らしい字(ぁ-ん ァ-ヴ 一-龠)が 無ければ★ Shift-JISで読み直す」
     ★何が起きるか(実測)★ ★半角カナだけのUTF-8★(見出しが英字)は この判定に 掛からない
         ⇒ Shift-JISで読み直して ★化ける★  ﾃｽﾄ ﾀﾛｳ → ??ｽｽ?? ???幢ｽｳ
         ⇒ 氏名の完全一致で人を突き合わせる(findEmpForKintai)ので ★その人の勤怠が入らない★
         ※ 未一致は画面に出るし 全部未一致なら取込を断るので ★黙って給与が変わる訳ではない★
         ※ ★BOMつきUTF-8＋半角カナ★も 同じく化けていた(実測)
     ★直し方★ ★「どんな字が入っているか」を当てるのをやめる★＝★符号として成り立つかだけで決める★
         ①BOM(EF BB BF)が在れば UTF-8で確定
         ②fatal:true で UTF-8として読めるか試す(通れば UTF-8／例外なら Shift-JIS)
       ⇒ ★在る字を数え上げる形は 必ず漏れる★(々 ヶ 〆／記号だけ／英字だけ…)＝漏れが構造上出ない形にする
     ★測った(今/直しを同じ材料で並べた)★ 半角カナUTF-8=直る／BOM付き=直る
       Shift-JIS・漢字入りUTF-8・英数だけ・壊したバイト=★4つとも 今と同じ★ */
  function csvMojiYomu(buf){
    var b=new Uint8Array(buf);
    /* ★BOM が 在れば UTF-8 で 確定★＝厳しく しない(fatal:false)／無ければ ★厳しく 試す★ */
    var bom=(b.length>=3 && b[0]===0xEF && b[1]===0xBB && b[2]===0xBF);
    try{ return new TextDecoder('utf-8',{fatal:!bom}).decode(buf); }
    catch(e){ try{ return new TextDecoder('shift-jis').decode(buf); }catch(_){ return ''; } }
  }

  // Excelで使える色パレット(標準色+濃淡+定番)。アクセント/罫線/文字を別々に選ぶ
  var PALETTE=['#000000','#23261f','#404040','#595959','#808080','#A6A6A6','#BFBFBF','#D9D9D9','#E7E6E6','#F2F2F2',
    '#C00000','#FF0000','#E36C0A','#FFC000','#FFFF00','#92D050','#00B050','#00B0F0','#0070C0','#002060','#7030A0',
    '#6f5a3e','#b6a06d','#cfc9b8','#2f4858','#9bb2c2','#7a3b3b','#caa0a0','#1f4e3d','#3D9E72','#9ad9bb','#7f6000','#833c00','#203864'];
  // 既定テーマ(焦茶系・文字は濃いインク・罫線は淡グレー)
  var DEFAULT_THEME={accent:'#6f5a3e', line:'#cfc9b8', ink:'#23261f'};
  var COLOR_TARGETS=[['accent','アクセント色'],['line','罫線の色'],['ink','文字の色']];
  // 配色プリセット(明細全体の色を一括切替。個別微調整は下のピッカーで)
  var THEME_PRESETS=[
    {name:'クラシック紺', accent:'#2E4A6B', line:'#C8D2DE', ink:'#1a2733'},
    {name:'セピア',       accent:'#6f5a3e', line:'#cfc9b8', ink:'#23261f'},
    {name:'グレー',       accent:'#595959', line:'#D9D9D9', ink:'#23261f'},
    {name:'ミント',       accent:'#3D9E72', line:'#C8ECD8', ink:'#2E7D54'},
    {name:'モノクロ',     accent:'#404040', line:'#BFBFBF', ink:'#000000'}
  ];
  var PAYTYPES=['月給','時給','日給','歩合','役員','カスタム'];
  function PR(){ return (typeof PayRule!=='undefined')?PayRule:(window&&window.PayRule); }
  // カスタム給の既定spec(固定 +「歩合 か 時給×時間 の高い方」)。payType=カスタムに切替時にlazy初期化。
  function defPayRule(){ return PM().defPayRule(); }
  // 保存/クラウドから読んだ従業員に既定値をマージ(会社と同じ防御)。旧保存で欠けた新項目をundefinedにしない=将来のクラッシュ防止(D2)。
  //  ネストも既定で埋める(warimashi/shaho)=浅いassignだけだと部分オブジェクトが残るため。
  function mergeEmp(x){ var e=Object.assign(defEmp(), x||{});
    if(!e.shortTimeType && x && x.shortTime===true) e.shortTimeType='part'; // 旧shortTime(真偽・UIは15日表示)→短時間就労者(パート・15日特例)へ移行
    var d=defEmp(); e.warimashi=Object.assign({}, d.warimashi, x&&x.warimashi); if(e.warimashi&&!e.warimashi.detail) e.warimashi.detail=d.warimashi.detail;
    e.shaho=Object.assign({}, d.shaho, x&&x.shaho); if(!Array.isArray(e.shaho.months)) e.shaho.months=d.shaho.months;
    if(!Array.isArray(e.kintai)) e.kintai=d.kintai; if(!Array.isArray(e.shikyu)) e.shikyu=d.shikyu; if(!Array.isArray(e.extraKojo)) e.extraKojo=[];
    return e; }
  function ensurePayRule(e){ return PM().ensurePayRule(e); }
  /* ★全角の 数字・点・読点を 半角へ（㉓・2026-11-08）★＝入力中に `[^0-9]` で 消すと IME の「１２３」が 黙って 空/0 で 保存された。
     数字以外を 消す 前に 必ず 通す（半角で 打つ 人の 値は 1字も 変わらない）。 */
  function hanSuji(v){ return String(v==null?'':v).replace(/[０-９．，]/g,function(c){return String.fromCharCode(c.charCodeAt(0)-0xFEE0);}).replace(/。/g,'.'); } // 「。」＝IME で「.」を押した時の句点＝小数の点として読む（整数の欄では後で消える）
  // 段階制の段(下限/率)を設定。key='i:idx:tidx:from|rate'。from=整数円 / rate=小数%許容。
  function prTierSet(e,key,val){ var p=String(key).split(':'); var part=ensurePayRule(e).variable.parts[+p[1]]; if(!part)return; if(!part.tiers)part.tiers=[]; var tr=part.tiers[+p[2]]; if(!tr){ tr={from:'',rate:''}; part.tiers[+p[2]]=tr; }
    if(p[3]==='rate'){ var v=hanSuji(val).replace(/[^0-9.]/g,''); var dot=v.indexOf('.'); if(dot>=0)v=v.slice(0,dot+1)+v.slice(dot+1).replace(/\./g,''); tr.rate=v; }
    else { tr.from=hanSuji(val).replace(/[^0-9]/g,''); } }
  function PPARSE(){ return (typeof PayParse!=='undefined')?PayParse:(window&&window.PayParse); }
  // 雑入力の解釈結果を従業員に反映(payType+base/hourly/payRule)
  function applyParse(e,r){ if(!r||!r.ok)return; if(r.payType) e.payType=r.payType; // payType=null=手当のみ反映(給与形態は据え置き)
    if(r.fields.hourly!=null) e.hourly=r.fields.hourly;
    if(r.fields.base!=null) e.base=r.fields.base;
    if(r.fields.payRule){ e.payRule=JSON.parse(JSON.stringify(r.fields.payRule)); }
    if(e.payType==='カスタム') ensurePayRule(e);
    // 手当の雑入力反映: 通勤はe.commute(syncで通勤手当行へ)・他はshikyuへupsert(同名は上書き)
    if(r.fields.commute!=null) e.commute=r.fields.commute;
    if(Array.isArray(r.fields.shikyu)){ if(!Array.isArray(e.shikyu))e.shikyu=[]; r.fields.shikyu.forEach(function(t){ var i=e.shikyu.findIndex(function(x){return (x.label||'')===t.label;}); if(i>=0) e.shikyu[i].value=t.value; else e.shikyu.push({label:t.label,value:t.value}); }); }
    syncBasePay(e); syncCommute(e);
  }
  // 解釈の「数字例つき確認」テキスト。例の当月値でbasePayを計算して見せる=人が誤読を捕まえる(silent-wrong防止)
  function parseExampleText(r){
    var pr=PR(); if(!pr) return '';
    if(r.payType==='時給') return '例：160時間なら 基本給 '+yen(Math.round(num(r.fields.hourly)*160))+'（時給×時間）';
    if(r.payType==='日給') return '例：20日出勤なら 基本給 '+yen(num(r.fields.base)*20)+'（日給×日数）';
    if(r.payType==='月給') return '基本給（固定）'+yen(num(r.fields.base));
    if(r.payType==='カスタム'&&r.fields.payRule){
      var ctx={ workMin:9600, workDays:20, sales:1000000, count:100, commission:200000 };
      var res=pr.basePay(r.fields.payRule, ctx);
      var used=[]; var pts=(r.fields.payRule.variable&&r.fields.payRule.variable.parts)||[];
      if(pts.some(function(p){return p.type==='hourly';})) used.push('160時間');
      if(pts.some(function(p){return p.type==='daily';})) used.push('20日');
      if(pts.some(function(p){return p.type==='rate'||p.type==='tiered';})) used.push('売上100万');
      if(pts.some(function(p){return p.type==='piece';})) used.push('件数100');
      if(pts.some(function(p){return p.type==='commission';})) used.push('歩合20万');
      return '例：'+(used.join('・')||'当月値')+'なら 基本給 '+yen(res.base)+(res.chosen?'（採用：'+res.chosen.label+' '+yen(res.chosen.value)+'）':'');
    }
    return '';
  }
  // ── 給与パターン(テンプレ): 給料の「決め方＋既定の支給/控除項目」を名前付きで保存→他の従業員に適用 ──
  //  ★人ごとの値(氏名/生年月日/扶養/都道府県/通勤/歩合額/売上等)は含めない=給与"構造"だけをテンプレ化★
  // ★B6: base/hourly(＝個人ごとの給与額)はパターンに含めない=適用しても各人の給与額は変わらない(「人ごとの値は不変」の原則・適用ダイアログの文言と一致)。payType/決め方/保障給率/所定/項目 の"構造"だけをテンプレ化。
  var PAY_PATTERN_FIELDS=['payType','hourlyGuarantee','annualHolidays','dailyWorkH','dailyWorkM','minashiH'];
  function makePayPattern(e,name){
    var p={ id:uid(), name:(name||'パターン'), pay:{} };
    PAY_PATTERN_FIELDS.forEach(function(k){ p.pay[k]=e[k]; });
    p.pay.payRule = e.payRule?JSON.parse(JSON.stringify(e.payRule)):null;
    p.pay.shikyuTpl=(e.shikyu||[]).filter(function(x){return !/基本給/.test(x.label||'');}).map(function(x){return x.label;}); // 基本給(自動)除く支給ラベル
    p.pay.kojoTpl=(e.extraKojo||[]).map(function(x){return x.label;});
    p.pay.wbInclude=(e.wbInclude||[]).slice(); p.pay.wbExclude=(e.wbExclude||[]).slice();
    return p;
  }
  function applyPayPattern(e,p){
    if(!p||!p.pay)return; var pay=p.pay;
    PAY_PATTERN_FIELDS.forEach(function(k){ if(k in pay) e[k]=pay[k]; });
    e.payRule = pay.payRule?JSON.parse(JSON.stringify(pay.payRule)):e.payRule;
    var base=(e.shikyu||[]).filter(function(x){return /基本給/.test(x.label||'');}); // 既存の基本給(自動)は保持
    e.shikyu=base.concat((pay.shikyuTpl||[]).map(function(lab){return {label:lab,value:'0'};}));
    e.extraKojo=(pay.kojoTpl||[]).map(function(lab){return {label:lab,value:'0'};});
    e.wbInclude=(pay.wbInclude||[]).slice(); e.wbExclude=(pay.wbExclude||[]).slice();
    syncBasePay(e);
  }
  // spec+当月コンテキストで基本給を評価(PayRule)。ctx=労働時間/出勤日数/売上。
  //  ★K4: 台帳(pay_ledger)を取り込んだ月は e._ledgerCtx(台帳集計)を使う=二度手間ゼロ・単一ソース(§5-2)。
  //     _ledgerCtx は `_`始まりなので保存されず、取り込みの度に台帳から再導出される。
  function payRuleCtx(e){ return PM().payRuleCtx(e); }
  function payRuleResult(e){ return PM().payRuleResult(e); }
  // ★K4: 台帳(pay_ledger)行を従業員ごとに単一ソース集計→各従業員に _ledgerCtx を載せる純関数(テスト対象)。
  //  rows=[{employee_id,ymd,data}](Store.getLedgerの返り)。単一ソース(§5-2)=同じ(emp,ymd)は台帳のみ・dailyEntriesは台帳に無い日だけ補完。
  //  返り: { applied:[名前...], matched, unmatched:[台帳にあるがKyuallyに居ないemployee_id...] }
  function applyLedgerToEmployees(employees, rows){
    var LA=(typeof LedgerAgg!=='undefined')?LedgerAgg:(window&&window.LedgerAgg); if(!LA) return { applied:[], matched:0, unmatched:[] };
    (employees||[]).forEach(function(e){ if(e){ delete e._ledgerCtx; delete e._ledgerHikazei; } }); // 前回取り込みの残りを一旦消す(台帳から外れた人にstale ctxを残さない)
    var byEmp={}; (rows||[]).forEach(function(r){ if(r&&r.employee_id) (byEmp[r.employee_id]=byEmp[r.employee_id]||[]).push(r); });
    var empById={}; (employees||[]).forEach(function(e){ if(e&&e.id) empById[e.id]=e; });
    var applied=[], unmatched=[];
    Object.keys(byEmp).forEach(function(eid){
      var e=empById[eid]; if(!e){ unmatched.push(eid); return; }
      var dailyRows=(e.dailyEntries||[]).filter(function(d){return d&&d.ymd;}).map(function(d){
        return { ymd:d.ymd, data:{ minutes:hmToMin(d.hm), amount:num(d.amount), count:num(d.count), hikazei:!!d.hikazei } };
      });
      var agg=LA.unifyEmployee(byEmp[eid], dailyRows); // 台帳=正・同日はdailyを捨てる(倍計上防止)
      e._ledgerCtx=agg.ctx; e._ledgerHikazei=agg.hikazeiAmount;
      applied.push(e.name||eid);
    });
    return { applied:applied, matched:applied.length, unmatched:unmatched };
  }
  // state.month('YYYY-MM')の月初〜月末(YYYY-MM-DD)。
  function monthYmdRange(ym){ var s=String(ym||''); var y=parseInt(s.slice(0,4),10), m=parseInt(s.slice(5,7),10); if(!y||!m) return null;
    var last=new Date(y, m, 0).getDate(); var mm=('0'+m).slice(-2); return { from:s.slice(0,7)+'-01', to:s.slice(0,7)+'-'+('0'+last).slice(-2) }; }
  // ★台帳を当月ぶん読んで取り込む(二度手間ゼロ)。切れ検知(§1)=合計を出さず中止。
  function importLedgerForMonth(){
    if(!window.Store||!Store.getLedger){ uiAlert('クラウド未接続のため台帳を読めません。'); return Promise.resolve({ok:false,reason:'no-store'}); }
    var rng=monthYmdRange(state.month); if(!rng){ uiAlert('対象月が不正です。'); return Promise.resolve({ok:false,reason:'bad-month'}); }
    return Store.getLedger(rng.from, rng.to).then(function(res){
      if(res&&res.error){ uiAlert('台帳の読み込みに失敗しました：'+res.error); return {ok:false,reason:'error'}; }
      if(res&&typeof res.count==='number') _ledgerN[state.month]=res.count; // ★読んだ数をそのまま使う(数え直さない)★
      if(res&&res.truncated){ uiAlert('台帳の件数が多く、全部を読み切れませんでした（'+res.count+'件中'+res.rows.length+'件）。期間を短く分けて取り込んでください。合計がずれるため取り込みを中止しました。'); return {ok:false,reason:'truncated'}; }
      var r=applyLedgerToEmployees(state.employees, (res&&res.rows)||[]);
      renderInput(); if(typeof doPreview==='function') doPreview();
      if(window.persistSaveDebounced) persistSaveDebounced();
      var msg=r.matched?'':'当月の台帳データはありませんでした。';
      if(r.unmatched&&r.unmatched.length) msg+=(msg?'\n':'')+'※ 台帳にあるがこのアプリに未登録の人が'+r.unmatched.length+'人います（従業員登録が必要です）。';
      if(msg) uiAlert(msg);
      return {ok:true, matched:r.matched, unmatched:r.unmatched};
    }).catch(function(e){ uiAlert('台帳の取り込み中にエラー：'+((e&&e.message)||e)); return {ok:false,reason:'exception'}; });
  }
  // 就業状況。産休/育休=社保免除(自動off・上書き可)、介護休/病休=社保継続、休業=会社都合(休業手当)
  var WORK_STATUS=[['normal','通常'],['sankyu','産休'],['ikukyu','育休'],['kaigokyu','介護休'],['byoukyu','病気休職'],['kyugyo','休業(会社都合)']];
  var WS_LABEL=function(k){ var f=WORK_STATUS.find(function(x){return x[0]===k;}); return f?f[1]:'通常'; };
  var HELP={
    bonusPrev:{ t:'💡 賞与の所得税と「前月の給与（社保後）」', b:'賞与（ボーナス）の所得税は、月給とは別の<b>「賞与に対する源泉徴収税額の算出率の表」</b>で決まります。\n\n● 使う数字＝<b>前月の給与から社会保険料（健保・厚年・雇用・介護）を引いた後の金額</b>と<b>扶養人数</b>。\n● この2つで「税率（％）」が決まり、賞与額（社保を引いた後）にかけて所得税を出します。\n● 前月の給与をこのアプリで計算・保存していれば<b>自動</b>で入ります。無ければ手入力してください（給与明細の「差引」ではなく、社会保険料を引いた額）。\n\n【特例＝月額表になる場合】\n● 前月に給与が無い（社会保険料を引くと 0円以下も同じ）、または\n● 賞与（社保後）が前月給与（社保後）の<b>10倍を超える</b>とき\n→ この表が使えず、<b>月額表</b>で計算します。前月に給与を払っていないか、社会保険料を引くと 0円以下になる人は 0 を入れてください。' },
    fuyou:{ t:'💡 扶養人数とは？（配偶者含む）', b:'所得税の計算に使う「扶養親族等の数」です。次の合計人数を入れます。\n\n● <b>源泉控除対象配偶者</b>：1人と数える\n　＝あなたが扶養している配偶者で、配偶者の年収が約150万円以下が目安。\n● <b>控除対象扶養親族</b>：16歳以上で扶養している家族（子・親など）の人数。\n\n※年齢はその年の<b>12月31日時点</b>で判定。<b>16歳未満は数えません（0人）</b>。\n※共働きで配偶者に十分な収入がある場合、配偶者は0。\n\n例）専業主婦の妻＋高校生1人＋5歳の子 → <b>2</b>（妻1＋高校生1。5歳は16歳未満で0）' },
    shaho:{ t:'💡 社会保険（標準報酬月額）とは？', b:'毎月の健康保険・厚生年金・介護は「標準報酬月額」という<b>基準額×料率</b>で決まり、<b>原則1年は固定</b>（残業が多い月でも変わりません）。決め方は4つ：\n\n● <b>毎年の見直し(定時決定)</b>…毎年4〜6月の総支給の平均で決定（支払基礎日数17日以上の月で平均）。9月分〜翌8月分に適用。\n● <b>入社したばかり(資格取得)</b>…実績が無いので入社時の見込み月額で決定。\n● <b>給料が変わった(随時改定)</b>…固定給が変わり3か月平均で2等級以上動いたら途中改定。\n● <b>金額が分かる(直接入力)</b>…決定通知書・額表の額をそのまま。\n\n※支払基礎日数＝給料を払った対象日数。月給は原則その月の暦日数。17日未満の月は平均から外します。' },
    warimashi:{ t:'💡 割増賃金（残業・深夜・休日）', b:'残業などの<b>時間を入れるだけ</b>で、率は法令から自動で計算します。\n\n● 残業（時間外）…<b>1.25倍</b>／月60時間を超えた分は<b>1.5倍</b>\n● 深夜（夜22時〜朝5時）…<b>+0.25</b>（残業中の深夜は合計1.5倍）\n● 法定休日の出勤…<b>1.35倍</b>\n\n1時間あたりの単価は「割増の基礎（基本給＋一律の手当）÷ 1か月平均所定労働時間」で自動算出。時間は<b>「時間」「分」で1分単位</b>、空欄は0です。端数は基発150号どおり処理します。' },
    shoteibase:{ t:'💡 割増の単価のもと', b:'残業代などの「1時間あたり単価」を出すための情報です。\n\n● <b>年間所定休日</b>…会社が決めた1年の休みの日数（例：120日）\n● <b>1日の所定労働</b>…1日の決められた労働時間（例：8時間）\n\n1か月平均所定労働時間 ＝ (365−年間所定休日)×1日所定 ÷ 12。\nこれで単価＝割増基礎÷この時間。法律(施行規則19条)どおりの出し方です。' },
    houshu:{ t:'💡 源泉区分（報酬・料金の源泉徴収／所得税法204条）', b:'業務委託でも、<b>所得税法204条の掲載報酬</b>を払う場合は源泉徴収が必要です（区分ごとに計算式が違います）。\n\n● <b>非該当（運転代行・運送・軽貨物 等）</b>…源泉なし・支払調書なし（既定）。<b>全部の業務委託に源泉は掛けません。</b>\n● <b>一般・士業（原稿料/講演/デザイン/弁護士/税理士 等）</b>…支払額×10.21%（1回100万円超の部分は20.42%）。\n● <b>司法書士等</b>…（支払額−1万円）×10.21%。\n● <b>外交員等</b>…（その月の報酬−12万円※同月の給与控除後）×10.21%。\n● <b>その他（要確認）</b>…区分が曖昧なら非該当扱い（源泉なし）にして、当たる場合のみ具体区分を選択。\n\n税額は復興特別所得税込み（×1.021）・1円未満切り捨て。対象額は原則<b>税込</b>。支払調書は同一人・年間で 士業/原稿料 5万円超・外交員等 50万円超 で提出（翌年1/31）。<b>最終判断は会社</b>（アプリは目安・ブロックしません）。' },
    taxclass:{ t:'💡 所得税の区分（甲・乙・丙）', b:'所得税の源泉徴収の区分です。\n\n● <b>甲欄</b>…「扶養控除等申告書」を提出している人（＝メインの勤務先）。扶養を加味して計算。通常はこちら。\n● <b>乙欄</b>…申告書を未提出の人（副業・掛け持ちの2か所目など）。税率が高め・扶養は加味しません。\n● <b>丙欄</b>…<b>日雇い</b>（日々雇い入れられる人・継続2か月以内）。日額表 丙欄×出勤日数で計算。2か月を超えたら甲/乙へ。\n\n年分は給与の<b>支払日の年</b>から自動で正しい税額表を選びます（例：12月分を翌月払い＝翌年の表）。収録の無い年は直近の表で暫定計算し、警告を出します。' },
    shahoTiming:{ t:'💡 社会保険料の当月／翌月徴収', b:'社会保険料（健保・厚年・介護）を<b>いつの給与から天引きするか</b>です。\n\n● <b>翌月徴収</b>（法律の原則・健保167条/厚年84条）…前月分の保険料を当月の給与から控除。<b>入社した月は天引きなし</b>（翌月から）、<b>月末退職の月は2か月分</b>（前月＋当月）を最終給与から控除。\n● <b>当月徴収</b>…当月分をその月の給与から控除（会社の慣行）。\n\n※このアプリの既定は<b>当月</b>（今までの計算と同じ）。翌月に切り替えると入社月・退職月の天引きが上記のとおり変わります。雇用保険はどちらも実支払額×率です。' },
    commute:{ t:'💡 通勤手当（非課税）', b:'通勤手当は一定額まで所得税が<b>非課税</b>です。\n\n● <b>公共交通（電車・バス）</b>…月15万円まで非課税。\n● <b>マイカー等</b>…片道距離で月額が決まる（2km未満は全額課税〜95km以上66,400円・国税庁No.2585 令和8年4月〜）。\n\n限度を超えた分は課税されます。※所得税の非課税であって、社会保険・雇用保険では全額が算定基礎に入ります。' },
    legalkojo:{ t:'💡 法定控除（健保・厚年・雇用・所得税・住民税）', b:'給料から天引きする法律上の控除です。原則はかかりますが、<b>使わないものは外せます</b>（タップでオフ）。\n\n● 役員（労働者でない）→ <b>雇用保険は対象外</b>＝外す\n● 社会保険に未加入のパート → 健保・厚年を外す\n● 乙欄/別途納付など → 所得税を外す\n\n外すとその控除は計算しません（課税のもとからも引きません）。最終判断は会社で。' },
    warimashiBasis:{ t:'💡 割増の「基礎」に入れる手当', b:'残業代の単価を計算する“もとの賃金”です。手当の<b>名前でなく実態</b>で決めます（労基法37条5項・規則21条）。\n\n<b>外せる手当（限定列挙の7種）</b>…家族・通勤・別居・子女教育・住宅・臨時・1か月超ごとの手当。ただし<b>実態が伴う場合だけ</b>。\n● 例：住宅手当が「全員に一律定額」→ 住宅費用に応じていない＝<b>基礎に入れる</b>。\n● 例：通勤手当・扶養人数で変わる家族手当→ <b>外せる</b>。\n\n上記以外の手当は原則すべて基礎に入ります。タップで含む/外すを切替えできます。' },
    koyoGyoshu:{ t:'💡 雇用保険の業種', b:'業種で雇用保険の料率が変わります。\n\n● 一般の事業／建設・農林水産・清酒製造（高め）。\n● 雇用保険は<b>通勤手当も含む賃金総額</b>に料率を掛けます。\n● <b>料率は対象月の年度で自動</b>（'+koyoRateNote()+'）。' },
    paymentDays:{ t:'💡 支払基礎日数の数え方', b:'社会保険の<b>定時決定（毎年4〜6月）</b>で「支払基礎日数17日以上の月」を平均して標準報酬を決めます。その日数の数え方です。\n\n● 年金機構の一般扱い＝<b>月給は暦日数／日給・時給は出勤日数</b>。\n● 会社の運用に合わせて変更できます（暦日数／所定労働日数／出勤日数）。' },
    kekkin:{ t:'💡 欠勤控除の計算', b:'月給は<b>日給月給制（欠勤分を控除）が標準</b>です（民法624条 ノーワーク・ノーペイ）。\n\n● 10日欠勤すれば10日分減ります。1日あたり＝<b>月給÷分母×欠勤日数</b>。\n● 分母＝月平均所定労働日数（既定）／当月の暦日数／当月の所定労働日数 から選べます。\n● 役員等で減額しない場合のみ「<b>完全月給制</b>」に。\n● 時給・日給は元々 日数・時間で按分されます。' },
    daikyu:{ t:'💡 代休・振替休日の使い分け', b:'<b>振替休日</b>＝事前に休日と労働日を入れ替え。その出勤は<b>通常労働（割増なし）</b>。割増の「法定休日」に入れず、ふつうの労働時間に入れてください（週40時間を超えた分だけ時間外1.25倍）。\n\n<b>代休</b>＝先に休日労働→後で別の日に休む。休日労働は<b>割増あり</b>（法定休日1.35倍／所定休日は時間外1.25倍）。休む日は入力の「代休取得」へ。\n\n代休で休む日を無給にするか（日給制向け）有給にするか（月給は相殺）は会社規程によります。「代休で休んだ日を出勤から差し引く」をオンにすると出勤から控除します。' },
    saiteigengaku:{ t:'💡 最低賃金の減額の特例', b:'一定の労働者は、<b>都道府県労働局長の許可</b>があれば最低賃金を一定率まで<b>減額</b>できます（最賃法7条）。\n\n<b>対象（5区分）</b>\n● 精神・身体の障害により著しく労働能力の低い方\n● 試用期間中の方\n● 認定職業訓練を受けている方（基礎的な技能習得中）\n● 軽易な業務に従事する方\n● 断続的労働に従事する方\n\n<b>使い方</b>…<b>許可を受けている場合だけ</b>、許可された<b>減額率（％）</b>を入れます。判定は「最低賃金×（1−率）」（円未満切上げ・労働者有利）で行います。\n\n※許可が無い場合は空欄（0）のまま。率は会社が勝手に決めるものではなく、労働局長の審査で決まります。' },
    juminzei:{ t:'💡 住民税（市区町村の税金）', b:'住民税は前年の所得に応じて<b>市区町村が金額を決める</b>税金です。自分で計算する必要はありません。\n\n● 毎年5〜6月ごろ、市区町村から会社へ<b>「特別徴収税額の決定通知書」</b>が届きます。その<b>月額をそのまま入力</b>します（6月〜翌5月の12か月分・端数は6月に寄せます）。\n● <b>特別徴収</b>＝会社が給与から天引きして納める（原則こちら）。\n● <b>普通徴収</b>＝本人が自分で納める。\n\n※入社直後や設立直後で通知書がまだ無いときは<b>0円のままでOK</b>（通知が来たら入れます）。「年額から自動」を選ぶと年額を12分割した概算を出しますが、正は通知書の額です。' },
    hyojunbonus:{ t:'💡 標準賞与額とは？', b:'標準賞与額は、<b>賞与の社会保険料を計算するための金額</b>です。賞与額（税引き前）から<b>1,000円未満を切り捨て</b>た額を使います。\n\n保険料がかかる上限：\n● 健康保険＝<b>年度累計573万円</b>まで\n● 厚生年金＝<b>1回あたり150万円</b>まで\n\n※所得税のほうは別の「算出率の表」で、前月給与と扶養人数から率が決まります。' },
    toukyu:{ t:'💡 等級（標準報酬の等級）', b:'等級は、社会保険の<b>「標準報酬月額」が保険料額表の何段目か</b>を表す番号です。報酬が上がると等級も上がります（健康保険は50等級・厚生年金は32等級）。\n\n<b>随時改定（月額変更届）</b>では、固定給が変わってから3か月の平均が、<b>従前と2等級以上ちがう</b>と届出が必要かを判断します。差が1等級以内なら対象外です。' },
  };
  function openHelp(k){ var h=HELP[k]; if(!h)return; var t=document.getElementById('help-t'),b=document.getElementById('help-b'); t.textContent=h.t; b.innerHTML=h.b; document.getElementById('help-ov').classList.add('on'); }
  // 支給/控除(法定外) のチップ候補
  // 残業/深夜/休日手当は「割増」機能で自動計算するためチップから除外(二重計上・単価膨張防止)
  var SUP_POOL=['基本給','役職手当','住宅手当','家族手当','通勤手当','皆勤手当','資格手当','精勤手当','調整手当'];
  var KOJO_POOL=['社宅費','組合費','財形貯蓄','生命保険','親睦会費','旅行積立'];
  // カスタム項目名のサジェスト(全8社未対応の空白UX): 会社が過去に使った項目名＋定番を候補表示→再入力の手間/表記ゆれを減らす
  var SUGGEST_SHIKYU=['役職手当','資格手当','精勤手当','皆勤手当','住宅手当','家族手当','扶養手当','調整手当','出張手当','食事手当','技能手当','営業手当','単身赴任手当','地域手当','特別手当'];
  var SUGGEST_KOJO=['社宅費','寮費','組合費','財形貯蓄','親睦会費','旅行積立','貸付金返済','制服代','昼食代'];
  function usedItemNames(group){ var s={}; (state.employees||[]).forEach(function(e){ (e[group]||[]).forEach(function(x){ var l=((x&&x.label)||'').trim(); if(l && !/基本給|通勤手当/.test(l)) s[l]=1; }); }); return Object.keys(s); }
  function itemSuggestOptions(group){ var used=usedItemNames(group==='shikyu'?'shikyu':'extraKojo'), curated=(group==='shikyu'?SUGGEST_SHIKYU:SUGGEST_KOJO), seen={}, out=[]; used.concat(curated).forEach(function(n){ if(n && !seen[n]){ seen[n]=1; out.push(n); } }); return out; } // 実使用を先頭(MRU的)＋定番
  function itemSuggestHTML(){ return '<datalist id="dl-item-shikyu">'+itemSuggestOptions('shikyu').map(function(n){return '<option value="'+attr(n)+'"></option>';}).join('')+'</datalist><datalist id="dl-item-kojo">'+itemSuggestOptions('kojo').map(function(n){return '<option value="'+attr(n)+'"></option>';}).join('')+'</datalist>'; }
  // 賞与の追加支給/控除の項目名サジェスト(賞与で使った名前＋賞与の定番)
  var SUGGEST_BONUS_SHIKYU=['特別賞与','寸志','決算賞与','報奨金','インセンティブ','業績賞与'];
  var SUGGEST_BONUS_KOJO=['親睦会費','貸付金返済','旅行積立','財形貯蓄','社宅費'];
  function bonusItemSuggestOptions(group){ var used={}, byEmp=(state.bonus&&state.bonus.byEmp)||{}; Object.keys(byEmp).forEach(function(id){ var en=byEmp[id]||{}; ((group==='shikyu'?en.addShikyu:en.addKojo)||[]).forEach(function(it){ var l=((it&&it.label)||'').trim(); if(l) used[l]=1; }); }); var curated=(group==='shikyu'?SUGGEST_BONUS_SHIKYU:SUGGEST_BONUS_KOJO), seen={}, out=[]; Object.keys(used).concat(curated).forEach(function(n){ if(n&&!seen[n]){ seen[n]=1; out.push(n); } }); return out; }
  function bonusItemSuggestHTML(){ return '<datalist id="dl-bonus-shikyu">'+bonusItemSuggestOptions('shikyu').map(function(n){return '<option value="'+attr(n)+'"></option>';}).join('')+'</datalist><datalist id="dl-bonus-kojo">'+bonusItemSuggestOptions('kojo').map(function(n){return '<option value="'+attr(n)+'"></option>';}).join('')+'</datalist>'; }
  var LEGAL_KOJO=[['health','健康保険'],['kaigo','介護保険'],['pension','厚生年金'],['employ','雇用保険'],['incomeTax','所得税'],['resident','住民税']];
  // 雇用保険 従業員負担(令和7年度・業種別)
  // 雇用保険 労働者負担(厚労省)。区分は全国共通の3種で網羅。料率は年度で自動選択(所得税と同様)
  var EMPLOY_GYOSHU=[['ippan','一般の事業'],['kensetsu','建設の事業'],['norin','農林水産・清酒製造']];
  // 雇用保険料率は lib/koyo-hoken.js を単一ソースに(年度別・労働保険年度4月切替・厚労省照合済)。app側は薄いラッパで委譲。
  function KH(){ return (typeof KoyoHoken!=='undefined')?KoyoHoken:(window&&window.KoyoHoken); }
  // ★雇用保険の料率説明は lib の値から組み立てる（数字を文に書かない）。
  //   直書きすると、計算は正しいのに【画面の説明文だけ】が翌年度に取り残される。客が読むのはこの文。
  //   守り: tests/no-hardcoded-statutory.test.mjs が、配信物への法定値の直書きを赤にする。
  function koyoRateNote(){
    var k=KH(); if(!k||!k.RATES) return '料率は対象月の年度で自動';
    var y=k.LATEST, now=k.RATES[y], prev=k.RATES[y-1];
    if(!now) return '料率は対象月の年度で自動';
    var pct=function(v){ return (v*100).toFixed(2)+'%'; };
    var dir = !prev ? '' : (now.ippan<prev.ippan?'は引下げ':(now.ippan>prev.ippan?'は引上げ':'は据置'));
    var others = (now.kensetsu===now.norin) ? '建設/農林'+pct(now.kensetsu)
      : '建設'+pct(now.kensetsu)+'・農林'+pct(now.norin);
    return '令和'+(y-2018)+dir+'：一般'+pct(now.ippan)+'・'+others;
  }
  // ★介護保険料率は lib(shakaihoken-hyo) が唯一の真実源。app側に数字を持たない。
  //   以前は lib が無い時に「その時の年度の率」を書き写した数字へ黙って落ちていた＝年度が変わると【静かに】間違える。
  //   読めないなら止める（間違った控除額を客に見せるより、止まった方が安全）。
  function kaigoRateOf(ym){
    var s=SHH();
    if(!s||!s.getKaigo) throw new Error('社会保険料率(lib/shakaihoken-hyo.js)が読み込まれていません');
    return s.getKaigo(ym).jugyoin;
  }
  function employRateOf(code,year){ return PM().employRateOf(code, year, ctxOf()); }

  // ライブラリは const SHAKAIHOKEN_HYO 定義で window に付かない→bare参照で取得
  function SHH(){ try{ if(typeof SHAKAIHOKEN_HYO!=='undefined'&&SHAKAIHOKEN_HYO) return SHAKAIHOKEN_HYO; }catch(e){} return (typeof window!=='undefined'&&window.SHAKAIHOKEN_HYO)||null; }
  function SAI(){ try{ if(typeof SAITEI_CHINGIN!=='undefined'&&SAITEI_CHINGIN) return SAITEI_CHINGIN; }catch(e){} return (typeof window!=='undefined'&&window.SAITEI_CHINGIN)||null; }
  function SC(){ try{ if(typeof ShiharaiChosho!=='undefined'&&ShiharaiChosho) return ShiharaiChosho; }catch(e){} return (typeof window!=='undefined'&&window.ShiharaiChosho)||null; } // K3 支払調書/源泉
  // 最賃算入判定(最賃法4条3項・施行規則1条)。★最賃に算入しないのは=割増(所定外/休日/深夜)・通勤・家族・精皆勤・臨時/1か月超(賞与等)・控除行・基本給(baseで別計上)★。
  //  それ以外の手当(役職/職務/住宅/技能/資格/営業/地域/調整/食事/単身赴任 等)は算入。割増基礎(isInBasis)とは除外リストが異なる=別関数。
  function isInMinWage(label){ return PW().isInMinWage(label); }
  function minWageTeate(e){ return PW().minWageTeate(e); }
  function minWageInfo(e){ return PW().minWageInfo(e, ctxOf()); }
  function mwWarnText(mw){ return PW().mwWarnText(mw); }
  function hoshoInfo(e){ return PW().hoshoInfo(e); }
  function hoshoWarnText(){ return PW().hoshoWarnText(); }
  function rateFloorWarn(co){ return PW().rateFloorWarn(co); }
  function rateCeilWarn(co){ return PW().rateCeilWarn(co); }
  function ceilWarn(e){ return PW().ceilWarn(e, ctxOf()); }
  function annualHoursInfo(e){ return PW().annualHoursInfo(e, ctxOf()); }
  function annualHoursWarnText(r){ return PW().annualHoursWarnText(r); }
  function warimashiMins(w){ return PM().warimashiMins(w); }
  function laborLimitItems(e){ return PW().laborLimitItems(e, ctxOf()); }
  function laborLimitWarn(e){ return PW().laborLimitWarn(e, ctxOf()); }
  function laborLimitText(e){ return PW().laborLimitText(e, ctxOf()); }
  function shahoOffWarn(e){ return PW().shahoOffWarn(e, ctxOf()); }
  function fullTimeWeeklyH(){ return PW().fullTimeWeeklyH(ctxOf()); }
  function shoteiMonthlyWage(e){ return PW().shoteiMonthlyWage(e, ctxOf()); }
  function shahoKanyuWarn(e){ return PW().shahoKanyuWarn(e, ctxOf()); }
  /* ★古い表の 黄警告に 日払い/週払いの 日の 年も 渡す★（2026-11-04 候補③）＝在籍者の 日別の 紙を lib（daily-pay maxTaxYearOf＝buildDailyData と 同じ 決まり）で 回す。月次の 会社は 0。 */
  function staleCtx(){ var c=ctxOf(), dp=DP(); c.dayTaxYear=(dp&&dp.maxTaxYearOf)?dp.maxTaxYearOf((state.employees||[]).filter(function(e){ return isActiveInMonth(e,state.month); }).map(function(e){ return e.dailyEntries||[]; }),{ cycle:(state.company&&state.company.payCycle)||'monthly', fallbackYear:parseInt(String(state.month||'').slice(0,4),10)||2026 }):0; return c; }
  function statutoryStaleWarn(){ return PW().statutoryStaleWarn(staleCtx()); }
  // 賞与は 支給月で 見る（2026-11-04 夜・lib payroll-warnings の ⑦-1b）
  function bonusStaleWarn(){ return PW().bonusStaleWarn({ month:bonusYmOf(), payDay:(state.bonus&&state.bonus.payDay)||'' }); }
  /* ★賞与の 支給日が 空＝黄色で 入れてもらう★（2026-11-04 深夜）。紙・Excel・Web明細の 支給日は 空で 出す（bonusPayDateStr）＝推した 日を 出さない。
     賞与支払届・振込は 前から 空を「入れてください」で 止めている＝同じ 扱いに 揃えた（設計前 taiketsu 止め1・2）。止めはしない（紙は 空欄で 出せる）。 */
  /* ★金額が 1人も 無い 月は 出さない★（差分 taiketsu 任意1・司さん 11-04「いちいち出すなや」）＝作りたての 支給日は 空なので 賞与を 払わない 月に 開くだけで 出ていた。
     金額は state.bonus.byEmp を 直に 読む（bonusEntry は 読むと 書き足す）。追加支給だけの 賞与も 数える。 */
  function bonusPayDayEmptyWarn(){ var v=String((state.bonus&&state.bonus.payDay)||'').trim(); if(v) return '';
    var be=(state.bonus&&state.bonus.byEmp)||{}, aru=Object.keys(be).some(function(id){ return shoyoAru({id:id}); });
    if(!aru) return '';
    return '<div class="cr-warn" style="margin:0 0 10px">⚠ 賞与の 支給日が 空です。賞与の 紙・Excel・Web明細の <b>支給日は 空欄</b>で 出ます。入力 ▸ 賞与 の「支給日」に 入れてください（賞与支払届・振込にも 要ります）。</div>'; }
  /* ★過去の残業履歴(36協定の複数月/年チェックの材料)が 読めなかった時だけ 出す警告（2026-10-08 (a)3）★
     ＝読めないと チェックが 発火せず「問題なし」に 見える＝黙らせない。赤で止めない（loadBonusYtd と同形）。 */
  function otHistErrWarn(){ return state._otHistErr ? '<div class="cr-warn" style="margin:0 2px 10px">⚠ <b>過去の残業時間の履歴</b>を読めませんでした（36協定の複数月／年の上限チェックに使います）。通信が戻ってから開き直すと再確認できます（このまま保存・計算はできます）。</div>' : ''; }
  function empWarnings(e){ return PW().empWarnings(e, ctxOf()); }
  /* ★読めない金額（2026-11-09 ㉔）★＝判定と 文は lib（payroll-warnings.js yomenaiGyou/yomenaiText）1か所。ここは 出す・止めるだけ。
     ★止める所★＝確認済みの 門・一括「今月を確定」（灰色＋押した時の 歯止め）・振込（keisanOchi）・確定済みの 記録の 書き直し・印刷・Excel。 */
  function yomenaiOf(e){ var p=PW(); return (p&&p.yomenaiGyou)?p.yomenaiGyou(e):[]; }
  function yomenaiHito(emps){ return (emps||[]).filter(function(e){ return e && yomenaiOf(e).length>0; }); }
  function yomenaiTsukiHito(){ return yomenaiHito(state.employees.filter(function(e){ return isActiveInMonth(e,state.month); })); }
  function yomenaiWarn(){ var h=yomenaiTsukiHito(); if(!h.length) return '';
    return '<div class="cr-warn" style="margin:0 0 10px">⚠ <b>金額が読めない行</b>がある人が '+h.length+'名 います（'+h.slice(0,5).map(function(e){ return esc(e.name||'名前なし'); }).join('・')+(h.length>5?' ほか':'')+'）。'
      +'今は <b>0として計算</b>されています。赤い枠の欄を 半角の数字（例 5000・-5000）で入れ直してください（入れ直すまで 今月の確定・振込・印刷・Excel は止めます）。</div>'; }
  /* 欄に 赤枠＋aria-invalid（カードも 表も 同じ 道＝描いた 後に 印を 付ける。描く 所が 5か所 あるので 1か所に まとめた） */
  function markYomenaiBox(box, e){ if(!box||!e) return; var set={}; yomenaiOf(e).forEach(function(x){ set[x.g+':'+x.ri]=1; });
    box.querySelectorAll('input[data-g][data-ri][data-f="value"]').forEach(function(inp){
      if(set[inp.dataset.g+':'+inp.dataset.ri]){ inp.setAttribute('aria-invalid','true'); inp.style.borderColor='#C0392B'; inp.style.background='#FDECEA'; inp.title='数として読めません（0として計算されています）'; }
      else if(inp.getAttribute('aria-invalid')==='true'){ inp.removeAttribute('aria-invalid'); inp.style.borderColor=''; inp.style.background=''; inp.removeAttribute('title'); } }); }
  function markYomenai(host){ if(!host) return; host.querySelectorAll('.acc[data-i], .trow[data-i]').forEach(function(box){ markYomenaiBox(box, state.employees[+box.dataset.i]); }); }
  /* 都道府県の選択肢。★先頭に「未選択」を置く★＝新しい人を勝手に東京にしない。
     空のままだと健保が黙って東京の率で計算され、最賃の判定も動かないので、
     未選択の間は黄色で知らせて「今月を確定」を止める（lib/payroll-warnings.js）。 */
  function prefOptions(sel){
    var S=SHH(); var K=(S&&S.KENKO_RITSU)||{tokyo:{name:'東京都'}};
    var cur=String(sel==null?'':sel);
    return '<option value=""'+(cur?'':' selected')+'>未選択</option>'
      +Object.keys(K).map(function(code){return '<option value="'+code+'"'+(code===cur?' selected':'')+'>'+esc(K[code].name)+'</option>';}).join('');
  }
  function prefMissingWarn(){ return PW().prefMissingWarn(activeEmployees(), ctxOf()); }
  function prefTokyoNote(){ return PW().prefTokyoNote(state.employees||[]); }
  // ★仮計算の札★＝文は lib 1か所（画面も 紙も 同じ 言い方にする・2026-09-03 指示役の裁定3）
  function kariNote(e){ return PW().kariKeisanNote(e, state.month); }
  // ★警告の 箱だけ 描き直す★（丸ごと renderEmpMaster しない＝札が 閉じる・場所が 飛ぶ）
  function refreshEmpWarn(){ var el=$('#emp-warn'); if(el) el.innerHTML=prefMissingWarn()+prefTokyoNote(); }
  // 画面用＝対象月に 居る人の うち 県が 空の人が 1人でも 居れば 1行 出す（0人なら 空）
  function kariWarn(){
    var who=activeEmployees().filter(function(e){ return !!kariNote(e); });
    if(!who.length) return '';
    var nm=who.map(function(e){ return e.name||'（無名）'; });
    return '<div class="cr-warn" style="margin:0 0 10px">※ <b>仮の計算です</b>（'
      +(nm.length<=2?nm.join('・'):(nm[0]+'ほか'+(nm.length-1)+'名'))+'）。'+esc(kariNote(who[0]))
      +'。設定 ▸ 従業員マスタ で県を選ぶと 正しい額になります。</div>';
  }
  // 対象月に在籍している人（＝この月の計算に乗る人）だけを見る
  function activeEmployees(){ return (state.employees||[]).filter(function(e){ return isActiveInMonth(e,state.month) && !e.retired; }); }
  function prefMissingIds(){ return PW().prefStats(activeEmployees(), ctxOf()).missing.map(function(x){return x.id;}); }
  // 健保従業員負担率(対象月payYmの社保年度で自動選択)＋子育て支援金(令和8/4〜)。両方healthRateに含めて社保計算へ渡す。
  function prefRate(code, payYm){ return PM().prefRate(code, payYm); }

  // ★新規従業員のひな型は"骨組みだけ"=決めつけ金額を持たない(基本給/時給/通勤/住民税/住宅手当は空=要入力)。
  //  勝手に手当や額が付くのを防ぐ。payType/pref/taxClass/fuyou/kintai 等の構造は既定を維持。
  function defEmp(name){
    return { id:uid(), name:name||'従業員 1', no:'', birthYmd:'1980-05-15', dept:'', role:'', employmentType:'employee', houshuKubun:'none',
      payType:'月給', base:'', hourly:'', kana:'', seibetsu:'', jushoKana:'', kisoNenkin:'', commissionAmt:'', hourlyGuarantee:'', salesAmt:'', pieceCount:'', payRule:null, fuyou:'1', nenshoFuyo:'', pref:'', commute:'', commuteType:'public', commuteKm:'', residentTax:'', residentTaxMode:'monthly', residentTaxAnnual:'', residentTaxIkkatsu:false, juminCollect:'special', bank:'',
      furiBankName:'', furiBankNo:'', furiBranchName:'', furiBranchNo:'', furiYokin:'普通', furiAccount:'', furiKana:'',
      annualHolidays:'', dailyWorkH:'', dailyWorkM:'', workedH:'160', workedM:'0', weeklyScheduledH:'', dailyEntries:[],
      kintai:[{label:'出勤日数',value:'21'},{label:'欠勤日数',value:'0'},{label:'有給取得',value:'1'}],
      shikyu:[{label:'基本給',value:''}],
      /* ★労働者名簿(労基法107条・労基則53条)の 欄★＝新しい 人にも 最初から 持たせる */
      taishokuJiyu:'', rireki:'', gyomuShurui:'', shiboYmd:'', shiboGenin:'',
      apply:{}, taxClass:'ko', honninShogai:false, honninKafuHitorioya:'', honninKinrou:false, shortTimeType:'', minWageReduce:'', retired:false, workStatus:'normal', leavePay:'', leaveStartYmd:'', leaveEndYmd:'', leaveDaysInMonth:'',
      warimashi:{ mode:'easy', otH:'', otM:'', nightH:'', nightM:'', holidayH:'', holidayM:'',
        detail:{ ot:{h:'',m:''}, otNight:{h:'',m:''}, over60:{h:'',m:''}, over60Night:{h:'',m:''}, night:{h:'',m:''}, holiday:{h:'',m:''}, holidayNight:{h:'',m:''} } },
      wbInclude:[], wbExclude:[],
      extraKojo:[],
      shaho:{ mode:'auto', months:[{pay:'',days:'30'},{pay:'',days:'30'},{pay:'',days:'30'}], mikomi:'', manual:'' },
      /* ★家族（被扶養者）★（2026-09-08 司さん「出来てないものは全部やれや」）
         被扶養者(異動)届（様式2202700）に 要る＝★人数では 出せない★（氏名・生年月日・続柄…が 要る）。
         ★空の 一覧で 置く★＝入れていない人には 何も 増えない（今までの 従業員も そのまま 動く）。
         中身の 形は lib(todokede-csv.js) の sonotaBlock が 受け取る 物と 同じ 名前に そろえる。 */
      kazoku:[] };
  }
  var WDAYS=['日','月','火','水','木','金','土'];
  /* ★2026-08-18 7問へ上げた4つを ここから消した★（司さん「聞いて選ばすスタイル」）
     消した物: teikyu(休みの日) / shotei(1日の働く時間) / annual(年間の休み) / koyoGyoshu(雇用保険の業種)
     理由＝★同じ物を「7問」と「チップ」の2か所が持つと、2か所で別々に判定する事故になる★
       （「全員確認済」と「2名が未確認」が同時に出た型）。値の持ち主は1か所＝7問。
     ★割増の率は7問に上げない★＝法定なので聞かない（会社が上げる時だけ ここで触る）。
     残りは ★使う時に初めて聞く★物（賞与・固定残業・代休・支払基礎日数・社保の徴収月 ほか）。 */
  var RULE_ITEMS=[['companyHol','会社独自の休日'],['warimashiRate','割増の率'],['paymentDays','支払基礎日数の数え方'],['shahoTiming','社保の当月／翌月徴収'],['kekkin','欠勤控除の計算'],['minashi','固定残業（みなし）'],['daikyu','代休・振替休日']];
  // 会社の既定値(毎回新規オブジェクト=共有参照事故防止)。ロード時はこれにマージ=古い保存で欠けた項目がundefinedにならない。
  /* ★2026-08-18 会社マスタ7問（聞いて選ばす）で使う2つを足した★
     pref       … ★事業場の所在地の県★（最低賃金は「事業場の所在地」で決まる＝会社に1つ持つ）
                   人ごとの pref は「上書き」で、空なら この会社の県を使う。
     shahoKanyu … ★社会保険（健保・厚年）に入っている会社か★（''=まだ聞いていない / 'yes' / 'no'）
     askOk      … 7問のどれを人が「はい」と言ったか（★1問ごとに保存★するための印） */
  function defCompany(){ return { name:'合同会社Rakunally',addr:'',close:'末日',paydayRel:'next',paydayDay:'25', payCycle:'monthly', payCycleN:'2', payDays:'', shimeMethod:'monthly', shimeN:'10',
      pref:'', shahoKanyu:'', askOk:{},
      holidays:[0], dailyWorkH:'8', dailyWorkM:'0', annualHolidays:'120', shakaTokutei:false,
      ruleOn:{warimashiRate:true},
      rateOt:'', rateHoliday:'', rateNight:'', rateOver60:'', gyoshu:'ippan', rousaiRate:'',
      furiCode:'', furiName:'', furiBankNo:'', furiBankName:'', furiBranchNo:'', furiBranchName:'', furiYokin:'普通', furiAccount:'',
      /* ★振込指定日は もう「1個の日付」では持たない★（2026-08-27）
         ・その月の支給日から当てる（lib/payroll-monthly.js furikomiDateObj）
         ・その月だけ変えた物は furiDateBy['YYYY-MM'] に持つ＝★翌月に持ち越さない★
         ・paydayShift … 支給日が銀行の休みの時に 前/次 どちらの営業日へ寄せるか（既定=前）
         ・furiDate は ★昔の物★＝拾い終わるまで残す（黙って捨てない） */
      furiDate:'', furiDateBy:{}, paydayShift:'prev' }; }
  // 対象月の既定=当月(初回起動時)。保存済みがあればロード時に上書きされる(過去月固定を防ぐ)。
  function curYm(){ var d=new Date(); return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2); }
  var state={ company: defCompany(),
    month:curYm(), prefer:'col2_1', theme:{accent:'#6f5a3e',line:'#cfc9b8',ink:'#23261f'}, depts:['営業部'], roles:['課長','主任','一般'],
    /* ★★初めから 1人 入れない（2026-09-15）★★
       ★ここが 幻の『従業員 1』の 種★＝ログインの 直後、読み込みが 着く 前に
       ★この 1人が 倉庫へ 書かれ★、後から 本物が 着いて 消える
       ⇒ ★書かれた 明細だけ 持ち主を 失う（孤児）★。
       数えた … 試験 孤児 3,716行／★本番 明細 12行中 9行★（＝過去に 起きている）。
       ★これは「新しく 決める」では なく ★元の 形に 戻す★★＝
         ★0人の 画面は 元から 作り込まれていた★（実測・絵で 見た）:
           「まだ 人がいません」「1人ずつ 聞いていきます（7問）」「★1人目を足す★」
           ＋「＋ 従業員を追加」「他ソフトから移行」
         ＝★誰かが 0人を 想定して 作っていた／既定で 1人 入れる 方が 食い違っていた★。
       ★次の 人へ★＝★ここに 1人 戻さないで ください★（戻すと 孤児が また 増えます）。
       ★測った★ … 総なめ ci.yml 225本 ★赤0★／倉庫まわり 19本 緑／
                  ★0人で undefined に なる 道 0か所★（employees[0] は 全部 守られている）／
                  ★幻が 生まれた 数 15分で 0行★（今朝までは ★1分に 5件★）。
       ★種は ここ 1か所だけ★（defEmp を 呼ぶ 7か所を 1つずつ 読んだ）。
       ★322 の 既定名★は ★x に name が 無い時だけ 残る★＝mergeEmp の 道＝新しい 幻は 作らない。 */
    employees:[], open:{},
    inputMode:'monthly', printMode:'monthly', empFilter:'active', bonus:{ payYm:'', payDay:'', byEmp:{} }, confirmed:{}, nencho:{}, onboardDone:false, onboardOutput:false, payPatterns:[], dailySlipLayout:'1col', inputView:'card' };
  /* ★起動 時の 中身（誰の 物でも ない 既定）★＝前に 入った 人の 写しを 棚へ 移した 時に ここへ 戻す（2026-11-14） */
  var _STATE_SHOKI=JSON.stringify(state);

  function carCommuteNonTax(km){ return PM().carCommuteNonTax(km); }
  function commuteLimit(e){ return PM().commuteLimit(e); }
  function syncCommute(e){ return PM().syncCommute(e); }
  // 支払基礎日数の区分(日本年金機構)。一般=17日/短時間就労者(パート)=17日、3か月とも17日未満なら15日以上の月/短時間労働者(特定適用の社保加入)=11日。
  function stType(e){ return (e&&e.shortTimeType)||''; }
  function stLabel(e){ var t=stType(e); return t==='tanjikan'?'短時間労働者（社保）':t==='part'?'短時間就労者（パート）':''; }
  function santeiRule(e){ return PM().santeiRule(e); }
  function gekkakuTh(e){ return PM().gekkakuTh(e); }
  function shahoBasisOf(e){ return PM().shahoBasisOf(e); }
  function isInBasis(e,label){ return PM().isInBasis(e,label); }
  function warimashiBasis(e){ return PM().warimashiBasis(e); }
  // 割増の基礎に入れる手当チップ(従業員マスタの詳細に表示。毎月でなく一度決める設定)
  function basisBoxHTML(e){
    var labels=(e.shikyu||[]).map(function(x){return x.label;}).filter(function(l){return l && !/割増/.test(l);});
    if(!labels.length) return '';
    var wiz=labels.map(function(l){ var on=isInBasis(e,l); return '<span class="wb-chip'+(on?' on':'')+'" data-wb="'+attr(l)+'">'+(on?'✓ ':'')+esc(l)+'</span>'; }).join('');
    return '<div class="wb-box"><div class="wb-h">割増の基礎に入れる手当<span class="help-i" data-help="warimashiBasis">💡</span></div><div class="wb-chips">'+wiz+'</div></div>';
  }
  function dmin(o){ return PM().dmin(o); }
  function warimashiOf(e){ return PM().warimashiOf(e, ctxOf()); }
  function kintaiVal(e,re){ return PM().kintaiVal(e,re); }
  function workedMin(e){ return PM().workedMin(e); }
  function workedLabel(e){ return PM().workedLabel(e); }
  function effShukkin(e){ return PM().effShukkin(e, ctxOf()); }
  function syncBasePay(e){ return PM().syncBasePay(e, ctxOf()); }
  // 在籍判定・入社/退職月の日割は lib/zaiseki.js(純関数・テスト可能)に集約。bare参照で解決。
  function ZK(){ return (typeof Zaiseki!=='undefined')?Zaiseki:(window&&window.Zaiseki); }
  function JZ(){ return (typeof Juminzei!=='undefined')?Juminzei:(window&&window.Juminzei); }
  function residentTaxOf(e){ return PM().residentTaxOf(e, ctxOf()); }
  function isActiveInMonth(e, ym){ return PM().isActiveInMonth(e, ym); }
  function prorateInfo(e, ym){ return PM().prorateInfo(e, ym); }
  function HD(){ return (typeof Holidays!=='undefined')?Holidays:(window&&window.Holidays); } // 祝日エンジン(app.js内の他所からも参照する)
  function scheduledDaysOf(ym){ return PM().scheduledDaysOf(ym, ctxOf()); }
  function leaveNoWorkInfo(e, ym){ return PM().leaveNoWorkInfo(e, ym, ctxOf()); }
  function jintekiOf(e, taxClass){ return PM().jintekiOf(e, taxClass); }
  function compute(e){ return PM().compute(e, ctxOf()); }
  function applyNenchoAdj(e, r){ return PM().applyNenchoAdj(e, r, ctxOf()); }
  function payDateObj(){ return PM().payDateObj(ctxOf()); }
  function payDateStr(){ return PM().payDateStr(ctxOf()); }
  function updatePaydayPreview(){ var el=$('#payday-preview'); if(el) el.textContent='→ 支給日：'+payDateStr(); }
  // 支給サイクルの説明(表示のみ・計算方式は月単位で不変)。日払いは丙欄へ誘導。
  function payCycleOf(){ return (state.company&&state.company.payCycle)||'monthly'; }
  function payCycleNOf(){ return num((state.company&&state.company.payCycleN))||2; }
  /* ★月ベースの支給日★（司さん 2026-08-28「週やないやつが入力できん」）
     「10,25」のように , で区切って いくつでも。★31＝末日★として読む（画面の注意書きと同じ）。
     ★数だけ・1〜31・重複なし・小さい順★に そろえてから返す（人が どう打っても 同じ形になる）。 */
  function payDaysOf(){
    var raw=String((state.company&&state.company.payDays)||'');
    var seen={}, out=[];
    raw.split(/[^0-9]+/).forEach(function(t){
      if(!t) return; var n=parseInt(t,10);
      if(!(n>=1&&n<=31)) return;                 // ★1〜31 以外は 落とす（作り話の日を作らない）
      if(seen[n]) return; seen[n]=1; out.push(n);
    });
    return out.sort(function(a,b){ return a-b; });
  }
  function payDayLabel(n){ return n>=31?'末日':(n+'日'); }
  function payDaysText(){ return payDaysOf().map(payDayLabel).join('・'); }
  /* 月ベースの任意/月2回で 支給日が要る形か */
  function needPayDays(){ var c=payCycleOf(); return c==='nmonth'||c==='semimonthly'; }
  /* 支給サイクルの言い方（1か所で決める＝紙・画面・聞く形が ばらけない） */
  function payCycleLabel(){
    var c=payCycleOf();
    if(c==='nmonth'||c==='semimonthly'){
      var d=payDaysOf();
      if(!d.length) return (c==='semimonthly'?'月2回':'月に何回か');   // ★まだ答えていない★＝当てない
      return '月'+d.length+'回（'+payDaysText()+'）';
    }
    return { monthly:'月1回', weekly:'週払い', daily:'日払い',
      nweeks:payCycleNOf()+'週ごと' }[c] || '月1回';
  }
  function payCycleNote(){ var el=$('#paycycle-note'); if(!el)return; var c=payCycleOf();
    var row=$('#c-paycyclen-row'); if(row) row.style.display=(c==='nweeks')?'':'none';
    var drow=$('#c-paydays-row'); if(drow) drow.style.display=needPayDays()?'':'none';
    var dtxt=payDaysText();
    var m={ monthly:'', weekly:'', daily:'<b>所得税は日額表</b>で日ごとに計算します（従業員ごとの税区分：甲＝扶養反映／乙／丙＝日雇い）。',
      nweeks:'<b>'+payCycleNOf()+'週ごと</b>に支給',
      semimonthly: dtxt?('<b>'+dtxt+'</b>に支給')
        :'<b>支給日を入れてください</b>（例：10,25）。',
      nmonth: dtxt?('月に<b>'+payDaysOf().length+'回</b>（<b>'+dtxt+'</b>）支給')
        :'<b>支給日を入れてください</b>（例：10,25／末日は 31）。何日 入れても かまいません。' };
    el.innerHTML=(m[c]?m[c]+'<br>':'')+'<span style="color:#6E6E6E">※月の社会保険・所得税の計算方式は変わりません（本設定は明細の表示と税区分の目安）。任意期間で締め直す本格計算は対象外。</span>'; }
  // K2 締め方(期間分割)。会社設定 shimeMethod/shimeN。Periods libで期間を算出。
  function shimeMethodOf(){ return (state.company&&state.company.shimeMethod)||'monthly'; }
  function shimeNOf(){ return num((state.company&&state.company.shimeN))||10; }
  // 期間分割が有効か。日払/週払(payCycle)は独自の日別スリップ経路を持つので相互排他=そちら優先(入力/印刷の分岐を一致させる)。
  function shimeSplit(){ var cyc=(state.company&&state.company.payCycle)||'monthly'; if(cyc==='daily'||cyc==='weekly') return false; return !!(window.Periods&&Periods.hasSplit(shimeMethodOf())); }
  function shimePeriods(ym){ return (window.Periods?Periods.buildPeriods(ym||state.month, shimeMethodOf(), shimeNOf()):[]); }
  function shimeNote(){ var el=$('#shime-note'); if(!el)return; var row=$('#c-shimen-row'); if(row) row.style.display=(shimeMethodOf()==='ndays')?'':'none';
    if(!shimeSplit()){ el.innerHTML=''; return; }
    var ps=shimePeriods(); var labels=ps.map(function(p){return p.label;}).join('／');
    el.innerHTML='当月（'+esc(state.month)+'）は <b>'+ps.length+'期間</b>：'+esc(labels)
      +'<br><span style="color:#6E6E6E">業務委託＝控除なしの報酬明細。従業員＝社保/所得税は月額基準のため期間明細は<b>概算</b>（黄色でお知らせ）。</span>'; }
  function monthLabel(){ var y=Number((state.month||'2026-06').slice(0,4)), m=Number((state.month||'2026-06').slice(5,7)); var k=['','一','二','三','四','五','六','七','八','九','十','十一','十二']; return '令 和 '+(y-2018)+' 年 '+k[m]+' 月 分'; }

  /* ---------- ナビ ---------- */
  function showScreen(id){
    /* ★台帳の 札を 出すか どうかは 画面を 開いた その時に 1回 決める★（2026-09-05）
       ★描き直しの たびに 決め直すと、あとから 生えて 下の 物が 動く★
       （実測＝幅375で 押す物が 129px 逃げた。★倉庫の 描き直しに つられて 生えた★）
       ⇒ ここで 決めを 捨て、次の 1回目の 描画で 決め直す。 */
    if(id==='scr-input') state._ledgerLock=undefined;
    $$('.screen').forEach(function(s){ s.classList.toggle('active', s.id===id); });
    $$('.bn').forEach(function(b){ b.classList.toggle('on', b.dataset.scr===id); });
    var TABN={'scr-settings':'設定','scr-input':'入力','scr-list':'一覧 / 集計','scr-print':'印刷','scr-furikomi':'振込'}; var at=$('#appbar-tab'); if(at) at.textContent=TABN[id]||''; // ヘッダー右はタブ名
    // 対象月はヘッダー右にグローバル表示(入力/一覧)。設定=月概念なし・印刷/振込=画面内に月があるので非表示。タブ名と排他。
    var showMon=(id==='scr-input'||id==='scr-list'); var am=$('#appbar-month'); if(am) am.style.display=showMon?'flex':'none'; if(at) at.style.display=showMon?'none':'';
    $$('.scr-month').forEach(function(m){ m.value=state.month; }); // 全.scr-month(ヘッダー/印刷)を対象月に同期
    if(id==='scr-settings'){ renderOnboard(); renderEmpMaster(); loadEmpProfiles(); }
    if(id==='scr-input'){ $('#in-month').textContent=monthLabel(); renderInputArea(); }
    if(id==='scr-list') renderListActive();
    if(id==='scr-print') renderPrint();
    if(id==='scr-furikomi') renderFuri(); bkMiru();   // ★振込は独立した画面（印刷から切り離した）
  }

  /* ---------- A11y: 見た目ラベルを入力のaria-labelへ伝播(スクリーンリーダー用・見た目は不変) ---------- */
  // フォームは .frow>.flabel / .wi-row>.wi-l / .mini-l と <i>単位</i> で見た目上はラベル済みだが、
  // プログラム的な関連付けが無い(placeholderが数字のみ等)ためSRは入力の意味を読めない。
  // 見えているラベル文字列を集めて aria-label に写す。付加要素(💡/単位注記/small)は除外。将来の入力も自動でカバー。
  function _a11yLabelText(elm){
    var c=elm.cloneNode(true);
    Array.prototype.forEach.call(c.querySelectorAll('.hint2,.help-i,small,.mco-cv'), function(n){ if(n.parentNode) n.parentNode.removeChild(n); });
    return (c.textContent||'').replace(/\s+/g,' ').trim();
  }
  function _a11yFindLabel(el){
    var f=el.closest('.frow'); if(f){ var x=f.querySelector('.flabel'); if(x) return _a11yLabelText(x); }
    var w=el.closest('.wi-row'); if(w){ var y=w.querySelector('.wi-l'); if(y) return _a11yLabelText(y); }
    var p=el.parentElement, hop=0;
    while(p && hop<4){ var m=p.querySelector(':scope > .mini-l'); if(m) return _a11yLabelText(m); p=p.parentElement; hop++; }
    return '';
  }
  function labelInputsA11y(root){
    try{
      root=root||document;
      var els=root.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=button]),select,textarea');
      for(var i=0;i<els.length;i++){ var el=els[i];
        if(el.getAttribute('aria-label')||el.getAttribute('aria-labelledby')) continue;
        var lab=el.closest('label');
        // labelに内包される最初のcontrolだけ暗黙ラベルで名前あり(1labelは1controlのみ関連付く)。
        // 2つ目以降(例: 労働 時:分 の"分")は名前が付かないので下で生成する。
        if(lab && lab.querySelector('input:not([type=hidden]):not([type=button]):not([type=checkbox]):not([type=radio]),select,textarea')===el) continue;
        var unit=''; var nx=el.nextElementSibling; if(nx&&nx.tagName==='I') unit=(nx.textContent||'').trim(); // <i>時間</i>等の単位
        var base=_a11yFindLabel(el);
        if(!base && lab) base=_a11yLabelText(lab); // 同一label内2つ目以降はlabel自身のテキストを名前に
        if(!base){ var ph=(el.getAttribute('placeholder')||'').trim(); if(ph) base=ph; }
        var name=(base+(unit?(' '+unit):'')).replace(/\s+/g,' ').trim();
        // 数字/記号/単位だけ=名前として無意味 → 付けない(placeholderのままの方がマシ)
        if(name && !/^[\s0-9%.,＋+\-〜()円]*$/.test(name)) el.setAttribute('aria-label', name);
      }
      // div/b/span のトグル(開閉・モード・チップ・ヘルプ)をキーボード操作可能に(:focus-visible CSSが活きる)。
      //  クリックは委譲ハンドラなので tabindex+role だけ付ければ下のkeydownで click() 発火できる。
      var tg=root.querySelectorAll(A11Y_TOGGLE_SEL);
      for(var j=0;j<tg.length;j++){ var t=tg[j];
        if(t.tagName==='BUTTON'||t.tagName==='A'||t.tagName==='INPUT') continue;
        if(t.classList.contains('chip-dim')) continue; // 無効チップは操作対象外
        if(!t.hasAttribute('tabindex')) t.setAttribute('tabindex','0');
        // role=button は「フォーカス可能な子孫を含まない」トグルだけに付与(ARIAネスト違反回避)。
        //  複合見出し(.mco-hd 等・内部に▲▼ボタンを持つ)は tabindex のみでキーボード操作は残す。
        if(!t.getAttribute('role') && !t.querySelector('button,a,input,select,textarea,[tabindex]')) t.setAttribute('role','button');
      }
    }catch(_e){}
  }
  var A11Y_TOGGLE_SEL='.mco-hd,.emp-dtgl,.emp-sub-h,.sh-mode,.imode,.pmode,.dls,.chip,.help-i,.ef-b,.sh-seg b';

  /* ---------- 設定: 会社情報 ---------- */
  /* ═══ ★会社名・住所は「会社の設定」が持ち主★（司さん 2026-08-28）═════════════
     ★給与では 直せない★（入口の 共有データ▸会社 が1か所の持ち主）。
     ここに在るのは ★写し（キャッシュ）★＝紙に刷る時に ネットが無くても困らない為。
     ★写しを 給与から書き換えない★＝書き換えたら また2か所持ちになる。 */
  function fillOrgRO(){
    var n=$('#c-name-ro'), a=$('#c-addr-ro');
    if(n) n.textContent = state.company.name || '（まだ入っていません）';
    if(a) a.textContent = state.company.addr || '（入っていません・任意）';
  }
  /* ログインの後に 1回だけ 読み直す（auth.js が呼ぶ）。
     ★読めなかった時は 写しを消さない★＝黙って会社名が消える方が こわい。 */
  window.PayslipSyncOrg = function(){
    var SD = window.SuiteData, cl = window.Store && window.Store._client;
    if(!SD || !cl) return Promise.resolve({ ok:false, reason:'共有データ層が無い' });
    var sd;
    try { sd = SD.create({ client: cl }); } catch(e){ return Promise.resolve({ ok:false, reason:String(e&&e.message||e) }); }
    return Promise.resolve(sd.org.get()).then(function(o){
      if(!o) return { ok:true, found:false };            // 未作成＝写しはそのまま
      var ch=false;
      if(typeof o.yago==='string' && o.yago!==state.company.name){ state.company.name=o.yago; ch=true; }
      if(typeof o.addr==='string' && o.addr!==state.company.addr){ state.company.addr=o.addr; ch=true; }
      if(ch){ fillOrgRO(); renderAsk(); if(window.PayslipPersistSave) window.PayslipPersistSave(); }
      return { ok:true, found:true, changed:ch };
    }).catch(function(e){ return { ok:false, reason:String(e&&e.message||e) }; });
  };

  function fillCompany(){ fillOrgRO();
    /* ★会社の 県★（2026-09-03）＝★人のマスタと 同じ 一覧（prefOptions）★を 使う＝新しい 見た目を 作らない。
       ★値は state.company.pref 1か所★＝最初の 問い（ASK_Q）と 同じ物を 見る（2か所に 持たない）。 */
    var _kp=$('#c-pref'); if(_kp){ _kp.innerHTML=prefOptions(state.company.pref||''); }
    $('#c-close').value=state.company.close||''; $('#c-payrel').value=state.company.paydayRel||'next'; $('#c-payday-day').value=state.company.paydayDay||''; var pc=$('#c-paycycle'); if(pc)pc.value=state.company.payCycle||'monthly'; var sm=$('#c-shime'); if(sm)sm.value=state.company.shimeMethod||'monthly'; var sn=$('#c-shimen'); if(sn)sn.value=state.company.shimeN||'10'; var pn=$('#c-paycyclen'); if(pn)pn.value=state.company.payCycleN||'2'; var pd=$('#c-paydays'); if(pd)pd.value=state.company.payDays||''; updatePaydayPreview(); payCycleNote(); shimeNote(); renderRuleChips(); renderCompanyRules(); renderDesign(); renderAsk(); }
  // 初回オンボーディング(4ステップ案内・×で閉じたら二度と出ない)。"すぐ分かる"を底上げ。
  // はじめかたガイドの各ステップの達成判定(freee/MF流のライブToDo)。全完了で自動的に消える。
  function onboardSteps(){
    var emps=state.employees||[];
    /* ★★はじめかたガイドの 判じ（2026-09-15）★★
       ★初めから 0人★に したので「1人でも 居れば 済み」で よいと 一度 書いたが、
       ★総なめが 赤に して 止めた★（integration.mjs「★サンプルのみ→②未完★」）。
       ★試験の 方が 正しい★＝★見本の 名前のままでは「済み」に しない★
         ＝会社名も 同じ 決め（既定の 見本のままなら ①も 未完）＝★対称★。
       ⇒ ★0人なら 未完★（前は length>1 で 0人の 時に 誤って 済みに なり得た）
         ＋★見本の 名前だけの 時も 未完★（＝元の 決めを 残す）。
       ★★この 2つの 名前は 今 どこからも 作られていない（2026-09-15 数えた）★★
         ・作る所 … ★0か所★（defEmp の 既定名は 322 の『★従業員 1★』）
         ・持つ所 … ★2か所だけ★＝ここ（判じ）と 1636（placeholder・『山田 太郎』のみ）
         ・移行（buildEmpFromRow 2219）は ★row.name を 渡すだけ★＝★見本の 名前は 持たない★
           （★私が 一度「移行でも 使う」と 書いたのは 誤り★＝字を 確かめずに 書いた）
         ⇒ ★昔の 見本を 指したまま＝今の 既定名と 既に ずれている★。
         ★2026-09-15 に 初期値を 0人に した★ので ★既定名の 人も もう 生まれない★。
       ★ここを 触ると 総なめが 赤に なる★
         ＝integration.mjs「★サンプルのみ→②未完★」／★名前を 外すだけの 直しは しない★
         ＝★直すなら「サンプルのままでは 済みに しない」を 別の 見分け方で★（例＝中身が 空か）
       ★本番に この 名前の 人が 1人 居る（2026-09-15 実測・読むだけ）★
         ＝★中身は 空の 殻★（生年月日が ひな型のまま／カナ・入社日・年金番号・郵便番号 無し）
         ＝★見本の 残り＝客の 害では ない★。★消していない★。 */
    var realEmp=emps.some(function(e){ return e.name && !/^(山田 太郎|日払 太郎)$/.test(String(e.name).trim()); });
    var conf=state.confirmed&&state.confirmed[state.month]; var inputDone=!!(conf&&Object.keys(conf).length);
    return [
      { done: !!(state.company&&String(state.company.name||'').trim() && !/^合同会社Rakunally$/.test(String(state.company.name).trim())), label:'会社情報を入れる', go:'company' },
      { done: realEmp, label:'従業員を追加する', go:'emp' },   /* ★居ない人（サンプルの山田太郎）を 指さない★＝0人から 始まる為 */
      { done: inputDone, label:'当月を入力して確認', go:'input' },
      { done: !!state.onboardOutput, label:'明細を出力する', go:'print' }
    ];
  }
  function renderOnboard(){
    var box=$('#onboard-box'); if(!box) return;
    var steps=onboardSteps(), doneN=steps.filter(function(s){return s.done;}).length;
    if(state.onboardDone || doneN===steps.length){ box.innerHTML=''; return; } // 手動で閉じた or 全完了→自動で消える
    box.innerHTML='<div class="card ob-card">'
      +'<div class="ob-hd"><b>はじめかたガイド（'+doneN+'/'+steps.length+'）</b>'
      +'<button data-onboard-close="1" class="ob-x" title="あとで" aria-label="ガイドを閉じる">×</button></div>'
      +steps.map(function(s,i){ return '<button class="ob-step'+(s.done?' done':'')+'" data-onboard-goto="'+s.go+'">'
          +'<span class="ob-ck">'+(s.done?'✓':(i+1))+'</span>'
          +'<span class="ob-tx"><b>'+esc(s.label)+'</b></span>'
          +(s.done?'<span class="ob-done-lb">完了</span>':'<span class="ob-arrow">›</span>')+'</button>'; }).join('')
      +'</div>';
  }
  /* ═══════════════════════════════════════════════════════════════════
     ★会社マスタ7問（聞いてあげる。埋めさせない。）★  司さん 2026-08-16 / 指示役 2026-08-18
     ・★別ウィザードを作らない★＝この「会社情報」の画面そのものが対話。下の一覧と ★同じ値★を見る。
     ・★答えたら その場で結果を返す★（県→最賃／業種→雇用保険の率／休みの曜日→年間休日・週の所定）
     ・★機械が当てた物は印を付け、押すと根拠★（法定データの出典・確認日＝StatutoryMeta）
     ・★1問ごと保存★（答えた瞬間に保存。途中で閉じても残る）
     ・★既に埋まっている会社は「これでいいですか？」★＝空欄に戻して聞き直さない
     ・★AIは使わない★（全部ルールベース・オフライン・決定論）
     ・★聞かない物★＝割増率(法定)／労災率(全額 事業主負担＝明細の控除に出ない／★2026-09-04 に 法令の 別表第１から 表を 持った＝業種を 選ぶ★)／
       源泉の甲乙(業種では決まらない＝扶養の申告書を出したかどうか)／振込の委託者情報(使う時に聞く)
     ═══════════════════════════════════════════════════════════════════ */
  function SM(){ return (typeof window!=='undefined'&&window.StatutoryMeta)||null; }
  function askToday(){ var d=new Date(); return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2); }
  function prefNameOf(code){ var S=SHH(); var K=(S&&S.KENKO_RITSU)||{}; return (K[code]&&K[code].name)||''; }
  function askJpDate(iso){ var m=String(iso||'').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m?(+m[1]+'年'+(+m[2])+'月'+(+m[3])+'日'):''; }
  function askYen(n){ return (Number(n)||0).toLocaleString('ja-JP'); }
  /* 発効日の 前日（「今は いつまで」を 言う為）。★UTCで 足し引き★＝地域の 夏時間で 1日 ずれない */
  function askZenjitsu(iso){
    var m=String(iso||'').match(/^(\d{4})-(\d{2})-(\d{2})$/); if(!m) return '';
    var d=new Date(Date.UTC(+m[1],(+m[2])-1,+m[3])); d.setUTCDate(d.getUTCDate()-1);
    return d.toISOString().slice(0,10);
  }

  /* 当てた物の根拠（押すと出す）。法定データは ★中央の出典・確認日★ をそのまま見せる。 */
  function askSource(kind, year){
    var m=SM(); var g=m&&m.get(kind, year);
    if(!g) return null;
    return { url:g.source_url||'', at:g.verified_at||'', note:g.note||'' };
  }
  /* ★出典の 年を lib から 出す★（2026-09-12・今日9つ目の同じ形）
     askSource に 年を 手で 書くと ★額は 新しいのに 出典だけ 去年のまま★ に なる。
     額と違って ★出典は 誰も 見比べないので 一番 気づきにくい★。 */
  function shahoYearNow(){ var H=SHH(); try { return (H&&H.shahoYearOf) ? H.shahoYearOf(todayYm()) : 2026; } catch(e){ return 2026; } }
  function densanYearNow(){ var D=(typeof ShotokuzeiDensan!=='undefined'?ShotokuzeiDensan:window.ShotokuzeiDensan);
    // ★今日の 年で 選ぶ（2026-11-02 令和9 を 足した＝収録の 最新に すると 11〜12月に 計算は 令和8・出典の 窓は 令和9 の PDF に なった・taiketsu N2）★
    try { return (D&&D.yearKey) ? D.yearKey(new Date().getFullYear()) : ((D&&D.PARAMS) ? Math.max.apply(null, Object.keys(D.PARAMS).map(Number)) : 2026); } catch(e){ return 2026; } }
  function todayYm(){ var d=new Date(); return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2); }

  /* 休みの曜日＋1日の時間から「年間休日・週の所定」を機械で出す（★決定論・法定ではない計算★） */
  function askWeekCalc(c){
    var wd=(c.holidays||[]).length;
    var h=num(c.dailyWorkH)+num(c.dailyWorkM)/60;
    var days=7-wd;
    return { restDays:wd, workDays:days, dailyH:h, weekH:Math.round(days*h*10)/10, annual:wd*52 };
  }

  /* 7問の定義。★1問＝1つの値★。answer() が「その場で返す言葉」を作る。 */
  /** 締め日の 言い方（画面と 聞く形で 2つの言い方を 持たない） */
  function closeLabel(){
    var cd=Number(state.company.close);
    if(!(cd>=1&&cd<=31)) return '';
    return cd>=31?'末日':(cd+'日');
  }
  function ASK_Q(){
    var c=state.company;
    return [
      /* ★「会社の名前は？」は ここから外した★（司さん 2026-08-28）
         ＝会社名の持ち主は ★入口の「会社の設定」★（請求書と同じ1か所）。
         ★給与で聞くと 2か所で別々に持つ★事になるので、聞かずに ★直しに行く道★を出す
         （kyuyo/index.html の「会社の情報を直す」→ ../index.html#kaisha?back=kyuyo）。
         ＝7問 → ★6問★（kyuyo/tests/company-ask.test.mjs が 数を見張っている）。 */
      /* ★締め日★（司さん 2026-08-29「できる機能を全てやってから報告しろ」）
         ★給与で いちばん 効く設定★（どの日から どの日までを 1回ぶんにするか）なのに
         ★聞く形に 入っていなかった★＝素の欄で 埋めさせていた（2026-08-29 実測）。
         ★答えたら その場で「10月なら 9/21〜10/20」と 実際の日付で 返す★
         ＝期間の計算は ★借り物 lib/kikan.js（正本＝Timeally の period）★。ここで 書き直さない。 */
      { key:'close', q:'給料の締め日は いつですか？', sub:'期間の 終わりの日',
        now:closeLabel(),
        input:function(){
          var opts=[['31','末日'],['20','20日'],['25','25日'],['15','15日'],['10','10日'],['other','任意（日を入れる）']];
          var cur=String(c.close||'');
          var isOther=state._closeOther===true
            || (cur!=='' && opts.filter(function(o){return o[0]===cur;}).length===0);
          var sel='<select class="ask-in" data-ask="close">'
            +'<option value=""'+(cur===''?' selected':'')+'>選んでください</option>'
            +opts.map(function(o){
              var on=(o[0]==='other')?isOther:(cur===o[0]);
              return '<option value="'+o[0]+'"'+(on?' selected':'')+'>'+o[1]+'</option>';
            }).join('')+'</select>';
          if(isOther){
            sel=sel.replace('<option value="other"','<option value="other" selected')
              .replace(/ selected>(末日|20日|25日|15日|10日)/g,'>$1');
            sel+='<input class="ask-in ask-sm num" data-ask="closeN" inputmode="numeric" value="'+cur+'" placeholder="日">';
          }
          return '<span class="ask-row">'+sel+'</span>';
        },
        answer:function(){
          var cd=Number(c.close); if(!(cd>=1&&cd<=31)) return null;
          var K=(typeof window!=='undefined'&&window.Kikan)||null;
          if(!K) return { text:(cd>=31?'末日':cd+'日')+' で締めます。' };
          var ym=askToday().slice(0,7);
          var p2=K.period(ym, cd);
          return { text:(cd>=31?'末日':cd+'日')+' 締めです。'
            +'この月なら '+K.slash(p2.from)+' 〜 '+K.slash(p2.to)+' の分に なります。' };
        } },
      { key:'pref', q:'どこの県ですか？', sub:'',
        now:c.pref?prefNameOf(c.pref):'',
        input:function(){ return '<select class="ask-in" data-ask="pref">'+prefOptions(c.pref)+'</select>'; },
        answer:function(){
          if(!c.pref) return null;
          var S=SAI(); if(!S) return { text:prefNameOf(c.pref)+' で登録しました。' };
          /* ★★額と 日付を 別々の物で 並べない（2026-09-13 実測・司さん決定「案3で」）★★
             ★前は こう 出ていた★（★数は ここに 写さない★＝去年の数が 残る 形＝
               no-hardcoded-statutory が これを 赤に する。実測の 数は commit の 本文へ）
               「★◯◯県の最低賃金は ＜今の額＞円★（＜新額の 発効日＞から）。」
             前の額は chinginOn（★今 効いている 旧額★）、
             日付は  hatsukoOf（★新額が 始まる日★）＝
             ★別々の物を 1つの文に 並べていた★＝「旧額が その日から」と 読める。
             ★計算は 正しかった＝字だけが 嘘★（だから 誰も 気づかなかった）。
             しかも HATSUKO_MITEI=true なのに ★「予定」が この字に 1つも 出ていなかった★。
             ⇒ ★発効前は 2行に 分ける★＝「今 … 旧額」「発効日から … 新額（予定）」。
               発効日を 過ぎた後は ★額と 日付が 同じ物★に なるので 1行のまま。 */
          var ima=S.chinginOn(c.pref, askToday()), hat=S.hatsukoOf(c.pref);
          var p=(S.todofuken||{})[c.pref]||{}, shin=p.chingin;
          var mae=!!(hat && askToday()<hat && shin!=null && shin!==ima);   /* まだ 発効前で 額が 変わる */
          var yotei=S.HATSUKO_MITEI?'（予定）':'';
          var honbun = mae
            ? ''+prefNameOf(c.pref)+'の最低賃金<br>'
              +'今（'+askJpDate(askZenjitsu(hat))+'まで）　… '+askYen(ima)+'円<br>'
              +askJpDate(hat)+'から　… '+askYen(shin)+'円'+yotei
            : ''+prefNameOf(c.pref)+'の最低賃金は '+askYen(ima)+'円（'+askJpDate(hat)+'から）。';
          return { text:honbun,
                   /* ★2026-09-12＝出典の年を 手で 書かない（今日9つ目の 同じ形）★
                      2025 固定だった為、libを 令和8に しても ★客に 出る 出典だけ 令和7のまま★ に なる所だった。
                      額と発効日は chinginOn で 正しく 出ていたので ★出典だけが 取り残される★＝一番 気づきにくい。 */
                   guessed:true, src:askSource('saitei_chingin', S.NENDO_YEAR) };
        } },

      { key:'gyoshu', q:'何の仕事ですか？', sub:'',
        now:(function(){ var g=EMPLOY_GYOSHU.filter(function(x){return x[0]===c.gyoshu;})[0]; return g?g[1]:''; })(),
        input:function(){ return '<select class="ask-in" data-ask="gyoshu">'+EMPLOY_GYOSHU.map(function(g){
          return '<option value="'+g[0]+'"'+(c.gyoshu===g[0]?' selected':'')+'>'+esc(g[1])+'</option>'; }).join('')+'</select>'; },
        answer:function(){
          var r=employRateOf(c.gyoshu);
          if(!(r>0)) return null;
          return { text:'雇用保険（本人が払う分）は '+(r*1000).toFixed(1)+'／1000 で計算します。',
                   guessed:true, src:askSource('koyo', (KH()&&KH().LATEST)||2026) };   /* ★年を手で書かない（2026-09-12）★ */
        } },

      /* ★「何回 払いますか？」★（司さん 2026-08-28「隔週・4週ごとが入れられない」）
         ★聞く形で聞く★＝選ばせて、その場で ★次の支給日★を返す。
         ★計算方式は変えない★（今の注意書きのとおり＝明細の表示と税区分の目安）。
         ★締め方（ndays）と同じ作り★＝4択＋任意、任意の時だけ N の欄を出す。 */
      { key:'payCycle', q:'何回 払いますか？', sub:'',
        now:payCycleLabel(),
        input:function(){
          var opts=[['monthly','月1回（月給・一般）'],['semimonthly','月2回'],['nmonth','任意（月に何回・どの日）'],
            ['weekly','週払い'],['nweeks','任意（N週ごと）'],['daily','日払い']];
          var sel='<select class="ask-in" data-ask="payCycle">'+opts.map(function(o){
            return '<option value="'+o[0]+'"'+(c.payCycle===o[0]?' selected':'')+'>'+o[1]+'</option>'; }).join('')+'</select>';
          if(c.payCycle==='nweeks'){
            return '<span class="ask-row">'+sel
              +'<input class="ask-in ask-sm num" data-ask="payCycleN" inputmode="numeric" value="'+attr(c.payCycleN)+'" placeholder="2"><i>週ごと</i></span>';
          }
          /* ★月ベース＝どの日に払うかを その場で聞く★（司さん「週やないやつが入力できん」） */
          if(needPayDays()){
            return '<span class="ask-row">'+sel
              +'<input class="ask-in" data-ask="payDays" inputmode="numeric" value="'+attr(c.payDays)+'" placeholder="10,25"><i>日（, で区切る／末日は31）</i></span>';
          }
          return sel;
        },
        answer:function(){
          var cyc=(c.payCycle||'monthly');
          if(cyc==='nweeks' && !num(c.payCycleN)) return null;     // ★数を入れるまで 返さない★
          if(needPayDays() && !payDaysOf().length) return null;    // ★日を入れるまで 返さない★
          var lab=payCycleLabel();
          /* ★その場で 次の支給日を出す★（日払い/週払い/N週ごとは 日付が決まらないので そう言う） */
          var when = (cyc==='daily') ? '毎日'
            : (cyc==='weekly') ? '毎週'
            : (cyc==='nweeks') ? (num(c.payCycleN)+'週ごと')
            : needPayDays() ? ('毎月 '+payDaysText())
            : (c.paydayDay ? ('次の支給日は <b>'+esc(payDateStr())+'</b>') : '（給料日は 次の問いで決めます）');
          return { text:'<b>'+esc(lab)+'</b>で支払います。'+(/^次の/.test(when)?when:('支払う日は '+esc(when)))+'。' };
        } },

      { key:'payday', q:'給料日はいつですか？', now:(c.paydayDay?((c.paydayRel==='next'?'翌月':'当月')+' '+c.paydayDay+'日'):''),
        input:function(){ return '<span class="ask-row">'
          +'<select class="ask-in ask-sm" data-ask="paydayRel"><option value="current"'+(c.paydayRel==='current'?' selected':'')+'>当月</option><option value="next"'+(c.paydayRel!=='current'?' selected':'')+'>翌月</option></select>'
          +'<input class="ask-in ask-sm num" data-ask="paydayDay" inputmode="numeric" value="'+attr(c.paydayDay)+'" placeholder="25"><i>日</i></span>'; },
        answer:function(){
          if(!c.paydayDay) return null;
          return { text:(c.close==='末日'?'今月末で締めた分':'締めた分')+'は「'+(c.paydayRel==='next'?'翌月':'当月')+' '+esc(c.paydayDay)+'日」に支払います。' };
        } },

      { key:'holidays', q:'休みの曜日は？', sub:'',
        now:(c.holidays||[]).map(function(i){return WDAYS[i];}).join('・'),
        input:function(){ return '<div class="wdays ask-wd">'+WDAYS.map(function(d,i){
          return '<span class="wday'+((c.holidays||[]).indexOf(i)>=0?' on':'')+'" data-ask-wd="'+i+'">'+d+'</span>'; }).join('')+'</div>'; },
        answer:function(){
          if(!(c.holidays||[]).length) return null;
          var w=askWeekCalc(c);
          return { text:'年間の休みは およそ '+w.annual+'日／週に働くのは '+w.workDays+'日・'+w.weekH+'時間',
                   guessed:true, calc:'休みの曜日 '+w.restDays+'日 × 52週 ＝ '+w.annual+'日 ／ (7−'+w.restDays+')日 × '+w.dailyH+'時間 ＝ '+w.weekH+'時間' };
        } },

      { key:'daily', q:'1日 何時間 働きますか？', sub:'所定労働時間',
        now:(c.dailyWorkH?(c.dailyWorkH+'時間'+(num(c.dailyWorkM)?(' '+c.dailyWorkM+'分'):'')):''),
        input:function(){ return '<span class="ask-row"><input class="ask-in ask-sm num" data-ask="dailyWorkH" inputmode="numeric" value="'+attr(c.dailyWorkH)+'"><i>時間</i>'
          +'<input class="ask-in ask-sm num" data-ask="dailyWorkM" inputmode="numeric" value="'+attr(c.dailyWorkM)+'"><i>分</i></span>'; },
        answer:function(){
          if(!c.dailyWorkH && !c.dailyWorkM) return null;
          var w=askWeekCalc(c);
          return { text:'週に働くのは '+w.workDays+'日・'+w.weekH+'時間です。' };
        } },

      { key:'shahoKanyu', q:'社会保険に入っていますか？', sub:'健康保険・厚生年金',
        now:(c.shahoKanyu==='yes'?'入っている':(c.shahoKanyu==='no'?'入っていない':'')),
        input:function(){ return '<span class="ask-row">'
          +'<span class="ask-yn'+(c.shahoKanyu==='yes'?' on':'')+'" data-ask-yn="yes">入っている</span>'
          +'<span class="ask-yn'+(c.shahoKanyu==='no'?' on':'')+'" data-ask-yn="no">入っていない</span></span>'; },
        answer:function(){
          if(!c.shahoKanyu) return null;
          return c.shahoKanyu==='yes'
            ? { text:'健康保険・厚生年金を 毎月の明細から引きます（率は'+(c.pref?prefNameOf(c.pref):'県')+'の表から自動）。' }
            : { text:'健康保険・厚生年金は 引きません（雇用保険と所得税だけになります）。' };
        } }
    ];
  }

  /* ★当てた物は 数だけでなく 何を当てたかを出す★（「7個」だけでは 確かめようが無い）
     数も語も ここで作った一覧から出すので ★食い違わない★ */
  var CO_LBL={ pref:'最低賃金', gyoshu:'雇用保険の率', holidays:'年間休日と週の所定', daily:'年間休日と週の所定' };
  var CO_FIXED=['割増の率（残業・休日・深夜・月60時間超）'];
  var EMP_LBL={ birthYmd:'年齢で決まる物', pay:'給料の読み取り', commute:'通勤の非課税',
                taxClass:'所得税の甲・乙', fuyou:'税額表の列', shahoKanyu:'社会保険（入る/入らない）' };
  var EMP_FIXED=['県','最低賃金','社保の加入','週の所定','年間休日','割増の率'];
  function askGuessList(qs, lbl, fixed){
    var out=[];
    qs.forEach(function(q){ var a=q.answer&&q.answer();
      if(a&&a.guessed&&lbl[q.key]&&out.indexOf(lbl[q.key])<0) out.push(lbl[q.key]); });
    fixed.forEach(function(t){ if(out.indexOf(t)<0) out.push(t); });
    return out;
  }
  /* 当てた物の一覧を「3個（あれ・これ・それ）」の形にする＝★1か所★ */
  function askGuessText(cnt){
    var L=cnt.guessedList||[];
    return L.length+'個（'+L.join('・')+'）';
  }

  function askCounts(){
    var qs=ASK_Q(), ok=state.company.askOk||{};
    var answered=0, guessed=0;
    qs.forEach(function(q){ if(ok[q.key]) answered++; var a=q.answer&&q.answer(); if(a&&a.guessed) guessed++; });
    /* ★数と中身は 同じ1本の一覧から作る★（別々に書くと 7個なのに4語 になる） */
    return { total:qs.length, answered:answered, guessed:guessed+CO_FIXED.length,
             guessedList:askGuessList(qs, CO_LBL, CO_FIXED) };
  }

  function renderAsk(){
    var host=$('#ask-host'); if(!host) return;
    var qs=ASK_Q(), ok=state.company.askOk||{};
    var idx=-1;
    for(var i=0;i<qs.length;i++){ if(!ok[qs[i].key]){ idx=i; break; } }
    var cnt=askCounts();

    if(idx<0){
      host.innerHTML='<div class="ask-done">'
        +'<div class="ask-done-t">✓ 会社の設定はこれで動きます</div>'
        +'<div class="ask-done-s">'+cnt.answered+'問 答えていただきました。あと こちらで決めた物は '+askGuessText(cnt)+'</div>'
        +'<div class="ask-acts"><span class="ask-again" data-ask-again="1">もう一度 確かめる</span></div></div>';
      return;
    }
    var q=qs[idx], a=q.answer&&q.answer(), editing=!!(state._askEdit&&state._askEdit[q.key]);
    var has=!!String(q.now||'').trim();
    var h='<div class="ask-wrap">'
      +'<div class="ask-prog">'+(idx+1)+'問目 / 全'+qs.length+'問</div>'
      +'<div class="ask-q">'+esc(q.q)+(q.sub?'<span class="ask-sub">'+esc(q.sub)+'</span>':'')+'</div>';
    if(has && !editing){
      h+='<div class="ask-now">'+esc(q.now)+'</div>'
        +askAnsHTML(a, q.key, 'data-ask-src')
        +'<div class="ask-acts"><button class="ask-ok" data-ask-ok="'+q.key+'">はい、これで</button>'
        +'<span class="ask-edit" data-ask-editk="'+q.key+'">ちがう（直す）</span></div>';
    }else{
      h+='<div class="ask-input">'+q.input()+'</div>'
        +askAnsHTML(a, q.key, 'data-ask-src')
        +'<div class="ask-acts"><button class="ask-ok" data-ask-ok="'+q.key+'"'+(a?'':' disabled')+'>'+(a?'これで進む':'入れてください')+'</button></div>';
    }
    h+='<div class="ask-foot">答えた '+cnt.answered+'問 / 全'+qs.length+'問　こちらで決めた '+askGuessText(cnt)+'</div></div>';
    host.innerHTML=h;
  }

  /* ★答えの1行の作り方は 1か所★（描き直す時も 打っている時も 同じ物を使う） */
  function askAnsHTML(a, key, attr){
    if(!a) return '';
    return '<div class="ask-ans'+(a.guessed?' guessed':'')+'">'
      +(a.guessed?'<span class="ask-badge" '+attr+'="'+key+'">当てました</span>':'')+a.text+'</div>';
  }
  /* ★打っている間は 描き直さない★（描き直すと 入力欄が作り直されて
     焦点が外れる＝キーボードが閉じる／日本語の変換が途中で壊れる。2026-08-19 に実際に起きた）
     ＝答えの1行と「これで進む」だけを その場で書き換える。 */
  function askLive(host, a, key, attr){
    if(!host) return;
    var box=host.querySelector('.ask-ans');
    var html=askAnsHTML(a, key, attr);
    if(box){ if(html){ box.outerHTML=html; } else { box.remove(); } }
    else if(html){ var ip=host.querySelector('.ask-input'); if(ip) ip.insertAdjacentHTML('afterend', html); }
    var ok=host.querySelector('.ask-ok');
    if(ok && !ok.dataset.askEditk){ ok.disabled=!a; ok.textContent=a?'これで進む':'入れてください'; }
  }
  /* ★変換中か★（日本語を打っている最中は 何もしない） */
  var _imeOn=false;
  function askImeBind(host){
    if(!host || host.dataset.imeBound) return;
    host.dataset.imeBound='1';
    host.addEventListener('compositionstart', function(){ _imeOn=true; });
    host.addEventListener('compositionend', function(ev){
      _imeOn=false;
      ev.target.dispatchEvent(new Event('input', { bubbles:true }));   // 確定した字で1回だけ入れ直す
    });
  }
  function askComposing(){ return _imeOn; }

  /* 根拠を出す（★押すと出典と確認日★） */
  function askSourceHTML(key){
    var q=ASK_Q().filter(function(x){return x.key===key;})[0]; if(!q) return '';
    var a=q.answer&&q.answer(); if(!a) return '';
    if(a.src) return '<div style="font-size:12.5px;line-height:1.7">'
      +'<div><b>出典</b><br><a href="'+esc(a.src.url)+'" target="_blank" rel="noopener">'+esc(a.src.url)+'</a></div>'
      +'<div style="margin-top:8px"><b>確認した日</b> '+esc(a.src.at)+'</div>'
      +(a.src.note?'<div style="margin-top:8px;color:#3D6B53">'+esc(a.src.note)+'</div>':'')+'</div>';
    if(a.calc) return '<div style="font-size:12.5px;line-height:1.7"><b>この数の出し方</b><br>'+esc(a.calc)+'</div>';
    return '<div style="font-size:12.5px">入れていただいた値から出しています。</div>';
  }

  /* 1問ごとの保存＝★答えた瞬間に保存する★（途中で閉じても残る） */
  function askSave(){
    fillCompany();
    if(state.employees) renderInput();
    if(window.persistSave) persistSave();
    else if(window.persistSaveDebounced) persistSaveDebounced();
  }

  function renderRuleChips(){
    var host=$('#rule-chips'); if(!host)return; var on=state.company.ruleOn||{};
    host.innerHTML=RULE_ITEMS.map(function(it){var o=!!on[it[0]];return '<span class="chip'+(o?' on':'')+'" data-rule="'+it[0]+'">'+(o?'✓ ':'')+it[1]+'</span>';}).join('');
  }
  // 会社の決まりの各項目=折りたたみ(既定は閉じ)。初回の過積載を解消(UX🟠#6)。タップで展開して編集。
  function ruleItemHTML(key,title,sub,helpKey,inner){
    var open=!!(state._ruleOpen&&state._ruleOpen[key]);
    return '<div class="rule-item'+(open?' open':'')+'">'
      +'<div class="ri-hd" data-rule-toggle="'+key+'"><span class="ri-ttl">'+title+(sub?'<span class="hint2">（'+esc(sub)+'）</span>':'')+'</span>'
        +(helpKey?'<span class="help-i" data-help="'+helpKey+'">💡</span>':'')+'<span class="ri-cv">▾</span></div>'
      +(open?'<div class="ri-body">'+inner+'<div style="text-align:right;margin-top:8px"><span class="ri-x" data-rule-x="'+key+'">× この項目を使わない</span></div></div>':'')
      +'</div>';
  }
  /* ★2026-08-18 teikyu / shotei / annual / koyoGyoshu の4つを ここから外した★
     ＝7問（renderAsk）が持つ。★描く所も1か所にする★（2か所で描くと、片方だけ古くなる）。 */
  function renderCompanyRules(){
    var host=$('#rule-host'); if(!host)return; var c=state.company, on=c.ruleOn||{}, h='';
    /* 社保の特定適用事業所トグル。パートの社保「適用拡大」判定をONにする（既定OFF=小さい会社では出さない）。
       ★人数も要件も【法定】＝文に直書きしない。lib(ShahoKanyu)から対象月ぶんを組み立てる。
         人数は段階引下げ（令和9年10月36人 …）、賃金要件は令和8年10月に撤廃予定。
         直書きすると「計算だけ直って、画面の文だけ古い数字で残る」。客が読むのはこの文。 */
    var skN=(window.ShahoKanyu?ShahoKanyu.tokuteiMinInsured(state.month):51);
    var skReq=(window.ShahoKanyu?ShahoKanyu.kakudaiReqText(state.month).replace(/ \/ /g,'・'):'');
    h+='<div class="cr-item" style="border:1px solid #E4EFE9;border-radius:12px;padding:10px 12px;margin-bottom:10px">'
      +'<label class="cr-chk" style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;color:#333333;cursor:pointer"><input type="checkbox" data-cf="shakaTokutei"'+(c.shakaTokutei?' checked':'')+'>社会保険 '+skN+'人以上（特定適用事業所）</label>'
      +'<div class="ri-note" style="margin-top:5px">厚生年金の被保険者 <b>常時'+skN+'人以上</b>。パートも<b>'+esc(skReq)+'</b>で社保の対象。<b>'+(skN-1)+'人以下はチェック不要</b></div></div>';
    if(on.companyHol){
      var coh=(c.companyHolidays||[]);
      var cohRows=coh.map(function(d,di){ return '<div style="display:flex;gap:6px;align-items:center;margin-bottom:5px"><input type="date" class="finput" data-coh="'+di+'" value="'+attr(d)+'" style="flex:1"><button class="b-del" data-coh-del="'+di+'" style="width:30px" aria-label="この休日を削除">×</button></div>'; }).join('');
      h+=ruleItemHTML('companyHol','会社独自の休日','年末年始・夏季休暇など','','<div>'+cohRows+'</div><button class="mini add" data-coh-add="1" style="margin-top:4px">＋ 休日を追加</button><div class="ri-note">国民の祝日は自動</div>'); }
    if(on.warimashiRate){
      var rr='<div class="rate-grid">'
        +'<div><div class="mini-l">残業</div><span class="dur"><input class="cr-f cr-rate" data-cf="rateOt" data-dec inputmode="decimal" value="'+attr(c.rateOt)+'" placeholder="125"><i>%</i></span></div>'
        +'<div><div class="mini-l">法定休日</div><span class="dur"><input class="cr-f cr-rate" data-cf="rateHoliday" data-dec inputmode="decimal" value="'+attr(c.rateHoliday)+'" placeholder="135"><i>%</i></span></div>'
        +'<div><div class="mini-l">深夜（上乗せ）</div><span class="dur"><input class="cr-f cr-rate" data-cf="rateNight" data-dec inputmode="decimal" value="'+attr(c.rateNight)+'" placeholder="25"><i>+%</i></span></div>'
        +'<div><div class="mini-l">月60時間超（上乗せ）</div><span class="dur"><input class="cr-f cr-rate" data-cf="rateOver60" data-dec inputmode="decimal" value="'+attr(c.rateOver60)+'" placeholder="25"><i>+%</i></span></div>'
        +'</div><div class="ri-note">空欄＝法定どおり</div>'
        +rateFloorWarn(c)+rateCeilWarn(c);
      h+=ruleItemHTML('warimashiRate','割増の率','残業・休日・深夜','warimashi',rr); }
    if(on.paymentDays){
      var pm=c.paymentDaysMethod||'';
      var pmo=[['','自動（月給=暦日数 / 日給・時給=出勤日数）'],['calendar','暦日数（毎月その月の日数）'],['scheduled','所定労働日数（欠勤は差引）'],['worked','出勤日数']]
        .map(function(o){return '<option value="'+o[0]+'"'+(pm===o[0]?' selected':'')+'>'+esc(o[1])+'</option>';}).join('');
      h+=ruleItemHTML('paymentDays','支払基礎日数の数え方','定時決定の'+'17日判定','paymentDays','<select class="cr-sel" data-cf="paymentDaysMethod">'+pmo+'</select>'); }
    if(on.shahoTiming){
      var sto=[['current','当月徴収（今までどおり）'],['next','翌月徴収（法律の原則）']].map(function(o){return '<option value="'+o[0]+'"'+((c.shahoTiming||'current')===o[0]?' selected':'')+'>'+esc(o[1])+'</option>';}).join('');
      h+=ruleItemHTML('shahoTiming','社保の当月／翌月徴収','健保・厚年・介護','shahoTiming','<select class="cr-sel" data-cf="shahoTiming">'+sto+'</select><div class="ri-note">翌月＝前月分を当月から引く</div>'); }
    if(on.kekkin){
      var kmo=[['','月平均所定労働日数（既定）'],['calendar','当月の暦日数'],['scheduled','当月の所定労働日数']]
        .map(function(o){return '<option value="'+o[0]+'"'+((c.kekkinMethod||'')===o[0]?' selected':'')+'>'+esc(o[1])+'</option>';}).join('');
      h+=ruleItemHTML('kekkin','欠勤控除の計算','月給の欠勤・不就労','kekkin','<label class="cr-chk" style="display:flex;align-items:center;gap:6px;font-size:12px"><input type="checkbox" data-cf="kanzenGekkyu"'+(c.kanzenGekkyu?' checked':'')+'>完全月給制（欠勤しても控除しない）</label><div style="margin-top:6px;font-size:12px">1日あたりの分母：<select class="cr-sel" data-cf="kekkinMethod">'+kmo+'</select></div>'); }
    if(on.minashi){ h+=ruleItemHTML('minashi','固定残業（みなし）','時間','','<input class="cr-f cr-wide" data-cf="minashiH" data-dec inputmode="decimal" value="'+attr(c.minashiH)+'" placeholder="0">'); }
    if(on.daikyu){ h+=ruleItemHTML('daikyu','代休・振替休日','使い分け','daikyu',
      '<div class="ri-note">振替＝割増なし／代休＝割増あり</div>'
      +'<label class="cr-chk" style="display:flex;align-items:center;gap:6px;font-size:12px;margin-top:8px"><input type="checkbox" data-cf="daikyuDeduct"'+(c.daikyuDeduct?' checked':'')+'>代休で休んだ日を出勤から差し引く（無給代休・日給制向け）</label>'); }
    host.innerHTML=h;
  }

  /* ---------- 設定: 従業員マスタ ---------- */
  function deptSelect(e){
    var opts=state.depts.map(function(d){return '<option'+(d===e.dept?' selected':'')+'>'+esc(d)+'</option>';}).join('');
    return '<select class="finput m-f" data-f="dept"><option value=""'+(e.dept?'':' selected')+'>（未分類）</option>'+opts+'<option value="__new">＋新規カテゴリ</option></select>';
  }
  function roleSelect(e){
    var opts=state.roles.map(function(r){return '<option'+(r===e.role?' selected':'')+'>'+esc(r)+'</option>';}).join('');
    return '<select class="finput m-f" data-f="role"><option value=""'+(e.role?'':' selected')+'>（なし）</option>'+opts+'<option value="__new">＋新規</option></select>';
  }
  function wsBadge(e){ return (e.workStatus&&e.workStatus!=='normal')?' <span class="ws-badge">'+esc(WS_LABEL(e.workStatus))+'</span>':''; }
  function wsNoteHTML(e){
    var s=e.workStatus||'normal'; if(s==='normal') return '';
    var msg={ sankyu:'産休：社保は自動で免除。出産手当金は給与に入れない。',
      ikukyu:'育休：社保は自動で免除。育児休業給付金は給与に入れない。',
      kaigokyu:'介護休：社保は引く。介護休業給付金は給与に入れない。',
      byoukyu:'病気休職：社保は引く。傷病手当金は給与に入れない。',
      kyugyo:'会社都合の休業：休業手当は平均賃金の60%以上。' }[s];
    var warn=(s==='kyugyo'&&num(e.leavePay)<=0)?'<div class="cr-warn">⚠ 休業手当が未入力(0)です。会社都合の休業は<b>平均賃金の60%以上</b>の支払いが必要(労基法26条)。「休暇中の金額」に入れてください。</div>'
      :(s==='kyugyo'&&e.payType==='月給'&&num(e.leavePay)>0&&num(e.leavePay)<0.4*num(e.base))?'<div class="cr-warn">⚠ 休業手当が<b>平均賃金の約60%</b>を下回っている可能性があります（労基法26条＝<b>平均賃金×60%以上</b>が必要）。金額をご確認ください（このまま保存・計算はできます）。</div>':'';
    // 産休/育休: 休業開始日/終了日(月末在籍基準)＋育休14日ルール用の当月日数
    var dates='';
    if(s==='sankyu'||s==='ikukyu'){
      dates='<div class="frow2" style="margin-top:6px">'
        +'<div class="frow"><div class="flabel">休業開始日<span class="hint2">任意</span></div><input type="date" class="finput m-f" data-f="leaveStartYmd" value="'+attr(e.leaveStartYmd)+'"></div>'
        +'<div class="frow"><div class="flabel">休業終了日<span class="hint2">予定可</span></div><input type="date" class="finput m-f" data-f="leaveEndYmd" value="'+attr(e.leaveEndYmd)+'"></div></div>'
        +(s==='ikukyu'?'<div class="frow"><div class="flabel">当月の育休日数<span class="hint2">14日ルール用・任意</span></div><input class="finput num m-f" data-f="leaveDaysInMonth" inputmode="numeric" value="'+attr(e.leaveDaysInMonth)+'" placeholder="同一月内に14日以上で免除"></div>':'')
        +'<div class="ri-note" style="margin-top:4px;color:#92500A">空欄＝全月 社保免除</div>';
    }
    return warn+'<div class="ri-note" style="margin-top:6px">'+msg+'</div>'+dates;
  }
  function chips(e,pool,key){
    var have=e[key].map(function(x){return x.label;});
    var fixed = key==='shikyu' ? ['通勤手当'] : []; // 通勤は通勤手当フィールドで管理
    return pool.map(function(lab){
      if(fixed.indexOf(lab)>=0) return '';
      var on=have.indexOf(lab)>=0;
      return '<span class="chip'+(on?' on':'')+'" data-chip="'+key+'" data-lab="'+attr(lab)+'">'+(on?'✓ ':'')+esc(lab)+'</span>';
    }).join('');
  }
  // カスタム給の「決め方」編集UI(固定給 + 変動{なし/1つ/高い方} + 部品)。歩合額/売上は毎月「入力」タブ。
  function payRuleEditor(e,i){
    var pr=ensurePayRule(e); var v=pr.variable||{mode:'none',parts:[]};
    var TYPES=[['hourly','時給×時間'],['daily','日給×日数'],['piece','件数×単価'],['commission','歩合(出来高)'],['rate','売上×率(%)'],['tiered','売上×段階率'],['fixed','固定額']];
    var amtPh=function(t){ return t==='hourly'?'時給':t==='daily'?'日給':t==='piece'?'単価':t==='rate'?'率%':t==='fixed'?'金額':''; };
    var partsHtml=(v.parts||[]).map(function(p,idx){ var isCom=(p.type==='commission'), isTiered=(p.type==='tiered');
      var head='<div class="bx-row">'
        +'<select class="finput pr-type" data-prtype="'+i+':'+idx+'" style="flex:1.3;min-width:0">'+TYPES.map(function(t){return '<option value="'+t[0]+'"'+(p.type===t[0]?' selected':'')+'>'+t[1]+'</option>';}).join('')+'</select>'
        +(isTiered?'':(isCom?'<span style="flex:1"></span>':'<input class="finput num pr-amt" data-pramt="'+i+':'+idx+'" inputmode="decimal" value="'+attr(fmtN(p.amount))+'" placeholder="'+amtPh(p.type)+'" style="width:90px">'))
        +'<button class="btn-ghost bx-del" data-prdel="'+i+':'+idx+'" aria-label="この項目を削除">×</button></div>';
      if(!isTiered) return head;
      var tiers=(p.tiers&&p.tiers.length)?p.tiers:[{from:0,rate:''}];
      var tiersHtml=tiers.map(function(tr,tidx){ return '<div class="bx-row" style="gap:4px;padding-left:8px">'
        +'<input class="finput num pr-tier-f" data-prtier="'+i+':'+idx+':'+tidx+':from" inputmode="numeric" value="'+attr(fmtN(tr.from))+'" placeholder="下限(円)" style="width:104px">'
        +'<span style="font-size:11px;color:#6E6E6E">円〜</span>'
        +'<input class="finput pr-tier-r" data-prtier="'+i+':'+idx+':'+tidx+':rate" inputmode="decimal" value="'+attr(tr.rate==null?'':tr.rate)+'" placeholder="率" style="width:58px">'
        +'<span style="font-size:11px;color:#6E6E6E">%</span>'
        +'<button class="btn-ghost bx-del" data-prtierdel="'+i+':'+idx+':'+tidx+'" aria-label="この段を削除">×</button></div>'; }).join('');
      return head+'<div class="pr-tiers" style="margin:2px 0 6px">'+tiersHtml
        +'<div class="addcustom"><button class="btn-ghost" data-prtieradd="'+i+':'+idx+'" style="padding:6px 10px">＋段を追加</button></div>'
        +'<div class="ri-note" style="margin:2px 2px 0">超えた分だけその率</div></div>';
    }).join('');
    var isMax=(v.mode==='max'), isOne=(v.mode==='one'), hasFix=num(pr.fixed)>0;
    // 決め方=実務の型。none=固定給/月給のみ・one=固定給+歩合(上乗せ)・max=完全歩合+保障(高い方)
    var modeNote = isMax ? '高い方を払う' : isOne ? '足して払う' : '';
    var maxFixWarn = (isMax && hasFix) ? '<div class="cr-warn" style="margin:4px 2px 0">※「高い方（完全歩合＋保障）」では固定給は通常<b>0</b>です。固定給があるなら決め方を<b>「固定給＋歩合（上乗せ）」</b>にするのが自然です。</div>' : '';
    return '<div class="pr-box">'
      +'<div class="frow"><div class="flabel">固定給<span class="hint2">月給・'+(isMax?'高い方なら0':'無ければ0')+'</span></div><input class="finput num" data-prfixed="'+i+'" inputmode="numeric" value="'+attr(fmtN(pr.fixed))+'" placeholder="0"></div>'
      +'<div class="frow"><div class="flabel">決め方</div><select class="finput" data-prmode="'+i+'">'
        +'<option value="none"'+(v.mode==='none'?' selected':'')+'>固定給（月給）だけ</option>'
        +'<option value="one"'+(v.mode==='one'?' selected':'')+'>固定給＋歩合（上乗せ）</option>'
        +'<option value="max"'+(v.mode==='max'?' selected':'')+'>高い方を採用（完全歩合＋保障）</option></select></div>'
      +(modeNote?'<div class="ri-note" style="margin:2px 2px 6px">'+modeNote+'</div>':'')+maxFixWarn
      +(v.mode!=='none'?(isMax?'<div class="hint" style="margin:2px 2px 4px;color:#3D6B53">高い方を採用する候補（歩合系＋保障）</div>':'<div class="hint" style="margin:2px 2px 4px;color:#3D6B53">上乗せする歩合など</div>')+partsHtml+'<div class="addcustom"><button class="btn-ghost" data-pradd="'+i+'" style="padding:8px 12px">＋'+(isMax?'候補':'項目')+'を追加</button></div>':'')
      +'</div>';
  }
  // 給与パターンの適用select＋保存ボタン(従業員カード基本欄)
  function payPatternRow(e,i){
    var pats=state.payPatterns||[];
    return '<div class="frow"><div class="flabel">給与パターン<span class="hint2">任意</span></div>'
      +'<div style="display:flex;gap:6px;align-items:center">'
      +(pats.length?'<select class="finput pat-apply" data-i="'+i+'" style="flex:1"><option value="">— 選んで適用 —</option>'+pats.map(function(p){return '<option value="'+attr(p.id)+'">'+esc(p.name)+'</option>';}).join('')+'</select>':'<span style="flex:1;font-size:11px;color:#6E6E6E">まだパターンがありません</span>')
      +'<button class="btn-ghost pat-save" data-i="'+i+'" style="padding:9px 10px;white-space:nowrap;font-size:12px">この設定を保存</button></div></div>';
  }
  // 給与パターンを複数の従業員へ一括適用(1人ずつでなく、選んだ人に一度に反映)
  function openBulkPatternApply(){
    var pats=state.payPatterns||[]; if(!pats.length){ uiAlert('先に、どれかの人で「この設定を保存」して給与パターンを作ってください。'); return; }
    var cands=state.employees.map(function(e,i){return {e:e,i:i};}).filter(function(x){ return !x.e.retired && !empOnLeave(x.e); }); // 在籍中のみ
    if(!cands.length){ uiAlert('適用できる在籍中の従業員がいません。'); return; }
    var sel={ patId:pats[0].id, ids:{} }; cands.forEach(function(x){ sel.ids[x.e.id]=true; }); // 既定は全員チェック
    var html=''
      +'<div class="frow"><div class="flabel">適用するパターン</div><select class="finput" id="bp-pat">'+pats.map(function(p){return '<option value="'+attr(p.id)+'">'+esc(p.name)+'</option>';}).join('')+'</select></div>'
      +'<div class="sec-lb" style="margin-top:10px;display:flex;align-items:center;gap:8px">適用する人<button class="btn-ghost" id="bp-all" style="padding:4px 10px;font-size:11px">全員 ON/OFF</button></div>'
      +'<div id="bp-emps" style="max-height:44vh;overflow:auto">'+cands.map(function(x){ return '<label class="bp-row" style="display:flex;align-items:center;gap:9px;padding:8px 4px;border-top:1px dashed #eaf3ee;font-size:13px;cursor:pointer"><input type="checkbox" class="bp-ck" data-eid="'+attr(x.e.id)+'" checked style="width:20px;height:20px;accent-color:#3D9E72"><span>'+esc(x.e.name||'（無名）')+'<span style="color:#8aa89a;font-size:11px;margin-left:4px">'+esc(x.e.payType||'')+'</span></span></label>'; }).join('')+'</div>'
      +'<div class="ri-note" style="margin-top:10px">給与形態・決め方・支給/控除項目が置き換わります。<b>氏名・扶養・通勤・給与額（基本給/時給）は変わりません。</b></div>';
    uiModal({ title:'給与パターンを一括適用', html:html, buttons:[{label:'キャンセル',val:false},{label:'適用',val:true,primary:true}],
      onRender:function(host){
        host.querySelector('#bp-pat').addEventListener('change',function(){ sel.patId=this.value; });
        host.addEventListener('change',function(ev){ var ck=ev.target.closest('.bp-ck'); if(ck) sel.ids[ck.dataset.eid]=ck.checked; });
        host.querySelector('#bp-all').addEventListener('click',function(){ var cks=host.querySelectorAll('.bp-ck'); var turnOn=[].some.call(cks,function(c){return !c.checked;}); [].forEach.call(cks,function(c){ c.checked=turnOn; sel.ids[c.dataset.eid]=turnOn; }); });
      }
    }).then(function(okv){
      if(!okv) return;
      var pat=(state.payPatterns||[]).find(function(x){return x.id===sel.patId;}); if(!pat) return;
      var ids=Object.keys(sel.ids).filter(function(id){return sel.ids[id];});
      if(!ids.length){ uiAlert('適用する人が選ばれていません。'); return; }
      var n=0; state.employees.forEach(function(e){ if(ids.indexOf(e.id)>=0){ applyPayPattern(e,pat); n++; } });
      renderEmpMaster(); toast('「'+pat.name+'」を '+n+'名に適用しました');
    });
  }
  // 雑入力ウィザード(給料の決め方を言葉で→読み取る→数字例つき確認→設定)
  function parseRow(e,i){
    return '<div class="frow"><div class="flabel">雑に書いて作る<span class="hint2">任意</span></div>'
      +'<div style="display:flex;gap:6px;align-items:center"><input class="finput parse-in" data-i="'+i+'" placeholder="例：売上の3.5割か時給1200の高い方"><button class="btn-ghost parse-go" data-i="'+i+'" style="white-space:nowrap;padding:9px 12px">読み取る</button></div></div>';
  }
  // K3 源泉区分セレクタ(業務委託のみ)。該当区分=源泉プレビュー・非該当/その他=源泉なしの注記。
  function houshuKubunRow(e){
    var _SC=SC(); if(!_SC) return '';
    var cur=e.houshuKubun||'none';
    var opts=_SC.KUBUN_ORDER.map(function(k){ var o=_SC.KUBUN[k]; return '<option value="'+k+'"'+(cur===k?' selected':'')+'>'+esc(o.label)+'</option>'; }).join('');
    var k=_SC.kubunOf(cur), note='';
    if(k.gensen){
      var r=compute(e); var g=(r&&r.kojo)?r.kojo.filter(function(x){return /源泉/.test(x.label);}).reduce(function(a,x){return a+num(x.value);},0):0;
      note='<div class="hint" style="margin:2px 2px 8px;color:#3B7A5A">源泉あり・当月概算 '+yen(g)+'</div>';
    } else if(cur==='sonota'){
      note='<div class="hint" style="margin:2px 2px 8px;color:#8A5A00">「その他」＝源泉なし（掛け過ぎ厳禁・最終判断は会社）</div>';
    } else {
      note='<div class="hint" style="margin:2px 2px 8px;color:#6E6E6E">源泉なし</div>';
    }
    return '<div class="frow" style="margin:2px 2px 2px"><div class="flabel">源泉区分<span class="help-i" data-help="houshu">💡</span></div>'
      +'<select class="finput m-f" data-f="houshuKubun">'+opts+'</select></div>'+note;
  }
  function empCardBody(e,i){
    var dOpen=!!state.open['D'+e.id];
    var payField=(e.payType==='時給'?'hourly':e.payType==='歩合'?'hourlyGuarantee':'base');
    var amtLabel=(e.payType==='時給'?'時給単価':e.payType==='日給'?'日給額':e.payType==='役員'?'役員報酬':e.payType==='歩合'?'保障給の時給':'基本給');
    // ── 基本（常時表示）: これだけで登録と概算が成立 ──
    var isContractor=(e.employmentType==='contractor');
    var basic=''
      +'<div class="frow"><div class="flabel">氏名</div><input class="finput m-f" data-f="name" value="'+attr(e.name)+'"></div>'
      /* ★氏名（カナ）は 4つの 届出 ぜんぶで 必須★（算定・月変・賞与・資格取得の 項番6〜7）
         ★2026-09-05 実測＝この欄が 1つも 無く、e.kana は ★誰も 入れられなかった★★
           ⇒ 画面は「出せます」と 言うのに、押すと 門で 止まる（＝画面が 嘘を つく）
         ★空なら 全銀の 受取人名（半角カナ）を 使う★＝★同じ事を 2回 聞かない★ */
      +'<div class="frow"><div class="flabel">氏名（カナ）<span class="hint2">半角カナ・姓と名の間は半角スペース1つ</span></div>'
        +'<input class="finput m-f" data-f="kana" value="'+attr(e.kana||e.furiKana||'')+'" placeholder="ﾔﾏﾀﾞ ﾀﾛｳ"></div>'
      +'<div class="chip-row" style="margin:2px 0 8px;align-items:center"><span style="font-size:11px;color:#3D6B53;font-weight:700;margin-right:2px">雇用形態</span>'
        +[['employee','従業員（正社員/パート）'],['contractor','業務委託（個人事業主）']].map(function(o){ var on=(e.employmentType||'employee')===o[0]; return '<span class="chip'+(on?' on':'')+'" data-emptype="'+o[0]+'">'+(on?'✓ ':'')+o[1]+'</span>'; }).join('')
        +'</div>'
      +(isContractor
        ? '<div class="cr-warn" style="margin:0 2px 10px">⚠ 控除なしの<b>報酬明細</b>（源泉・社保・住民税・年末調整なし＝支給＝支払額）。<b>実態が従業員なら</b>社会保険・労働法の対象になる可能性があります（偽装請負）。'
          +'<details style="margin-top:5px"><summary style="cursor:pointer;color:#8A5A00;font-weight:700">次のどれかに当てはまると「従業員の可能性」▾</summary>'
          +'<ul style="margin:6px 0 0;padding-left:18px;line-height:1.8">'
          +'<li>仕事の依頼を断る自由がない</li>'
          +'<li>勤務時間・場所を会社が指定・管理している</li>'
          +'<li>本人が他人に代わってもらえない（代替不可）</li>'
          +'<li>報酬が時間・日給ベースで、欠勤控除や残業手当がある</li>'
          +'</ul><div style="font-size:11px;color:#6E6E6E;margin-top:5px">補足：車両・機材が会社負担／他社の仕事ができない専属 も労働者性を強めます。最終判断は総合判断＝このアプリは<b>可能性の目安</b>で、ブロックはしません。</div>'
          +'<div style="font-size:11px;color:#8A5A00;margin-top:5px">※ 士業・原稿料・デザイン料など<b>源泉徴収が必要な報酬</b>（所得税法204条）は、下の<b>「源泉区分」</b>で選ぶと明細に源泉が反映されます。運転代行・運送は源泉不要＝「非該当」のまま。</div></details></div>'
        : '')
      +(isContractor ? houshuKubunRow(e) : '')
      +(e.payType==='カスタム'
        ? '<div class="frow"><div class="flabel">給与形態</div><select class="finput m-f" data-f="payType">'+PAYTYPES.map(function(p){return '<option'+(p===e.payType?' selected':'')+'>'+p+'</option>';}).join('')+'</select></div>'+payRuleEditor(e,i)
        : '<div class="frow2"><div class="frow"><div class="flabel">給与形態</div><select class="finput m-f" data-f="payType">'+PAYTYPES.map(function(p){return '<option'+(p===e.payType?' selected':'')+'>'+p+'</option>';}).join('')+'</select></div>'
          +'<div class="frow"><div class="flabel">'+amtLabel+'<span class="hint2">円'+(e.payType==='歩合'?'/時':'')+'</span></div><input class="finput num m-f" data-f="'+payField+'" inputmode="numeric" value="'+attr(fmtN(e[payField]))+'"></div></div>'
          +'')
      +parseRow(e,i)
      +payPatternRow(e,i)
      +(function(){ var mw=minWageInfo(e); if(!mw) return '';
        var banner = mw.ok ? '' : '<div class="cr-warn" style="margin:0 2px 8px">⚠ '+mwWarnText(mw)+'</div>';
        // 減額特例(最賃法7条・労働局長許可)の入力=最賃割れ警告が出ている時 or 既に率が入っている時だけ薄く出す(通常は非表示=クラッターにしない)
        var showReduce = (!mw.ok) || num(e.minWageReduce)>0;
        var reduceRow = showReduce ? '<div class="frow" style="margin:0 2px 8px"><div class="flabel">最賃 減額特例<span class="hint2">%・労働局長の許可がある場合のみ</span><span class="help-i" data-help="saiteigengaku">💡</span></div><input class="finput num m-f" data-f="minWageReduce" inputmode="numeric" value="'+attr(e.minWageReduce)+'" placeholder="0" style="max-width:120px"></div>' : '';
        return banner+reduceRow; })()
      +(function(){ var h=hoshoInfo(e); return (h&&!h.ok)?'<div class="cr-warn" style="margin:0 2px 8px">⚠ '+hoshoWarnText()+'</div>':''; })()
      +(function(){ var a=annualHoursInfo(e); return (a&&a.over)?'<div class="cr-warn" style="margin:0 2px 8px">⚠ '+annualHoursWarnText(a)+'</div>':''; })()
      +'<div class="frow2"><div class="frow"><div class="flabel">都道府県<span class="hint2">健保率</span></div><select class="finput m-f" data-f="pref">'+prefOptions(e.pref)+'</select></div>'
        +'<div class="frow"><div class="flabel">通勤手当<span class="hint2">円/月</span><span class="help-i" data-help="commute">💡</span></div><input class="finput num m-f" data-f="commute" inputmode="numeric" value="'+attr(fmtN(e.commute))+'"></div></div>';
    // ── 詳細（折りたたみ・既定で閉じる）──
    // 詳細を4サブ折畳に分割(約20項目の壁を解消)。各フィールドHTMLは不変=配線(data-f/handler)そのまま。
    function subOpen(k){ return !!(state.open['DS'+e.id+k]); }
    function subsec(k,title,body){ var o=subOpen(k); return '<div class="emp-sub"><div class="emp-sub-h" data-dsub="'+i+':'+k+'">'+title+'<span class="mco-cv" style="margin-left:auto;transform:'+(o?'rotate(180deg)':'none')+'">▾</span></div>'+(o?'<div class="emp-sub-b">'+body+'</div>':'')+'</div>'; }
    var gZaiseki=''
      +'<div class="frow2"><div class="frow"><div class="flabel">従業員番号<span class="hint2">任意</span></div><input class="finput m-f" data-f="no" value="'+attr(e.no)+'"></div>'
        +'<div class="frow"><div class="flabel">生年月日</div><input class="finput m-f" data-f="birthYmd" type="date" value="'+attr(e.birthYmd)+'"></div></div>'
      +'<div class="frow2"><div class="frow"><div class="flabel">入社日<span class="hint2">任意</span></div><input class="finput m-f" data-f="joinYmd" type="date" value="'+attr(e.joinYmd)+'"></div>'
        +'<div class="frow"><div class="flabel">退職日<span class="hint2">任意</span></div><input class="finput m-f" data-f="taishokuYmd" type="date" value="'+attr(e.taishokuYmd)+'"></div></div>'
      /* ★★労働者名簿(労基法107条・労基則53条)に 要る 欄★★(2026-09-19 司さん「たせ」)
         ★法の 字は 記憶で 書かず e-Gov 法令API から 原文を 取った★
           https://laws.e-gov.go.jp/api/2/law_data/322AC0000000049 (労基法・2026-09-19 取得)
           https://laws.e-gov.go.jp/api/2/law_data/322M40000100023 (労基則・同日)
         ★法107条★ 氏名/生年月日/★履歴★/その他 省令で 定める事項
         ★則53条1項★ 一 性別 二 住所 ★三 従事する業務の種類★ 四 雇入の年月日
                      ★五 退職の年月日及びその事由(解雇の場合は その理由を含む)★
                      ★六 死亡の年月日及びその原因★
         ★則53条2項★ ★常時三十人未満の 労働者を 使用する 事業は 第三号を 記入することを要しない★
         ⇒ ★欄は 作る／「30人未満は 空でよい」と 画面に 1行★(自分で 決めずに 条文の 通り) */
      +'<div class="frow"><div class="flabel">退職の事由<span class="hint2">任意・解雇なら理由も</span></div>'
        +'<input class="finput m-f" data-f="taishokuJiyu" value="'+attr(e.taishokuJiyu)+'" placeholder="自己都合／契約期間満了／解雇（理由）"></div>'
      +'<div class="frow"><div class="flabel">履歴<span class="hint2">社内の異動・昇進</span></div>'
        +'<input class="finput m-f" data-f="rireki" value="'+attr(e.rireki)+'" placeholder="2024-04 営業部／2025-10 主任"></div>'
      +'<div class="frow"><div class="flabel">従事する業務の種類<span class="hint2">常時30人未満は記入不要</span></div>'
        +'<input class="finput m-f" data-f="gyomuShurui" value="'+attr(e.gyomuShurui)+'" placeholder="経理事務"></div>'
      +'<div class="frow2"><div class="frow"><div class="flabel">死亡の年月日<span class="hint2">任意</span></div>'
        +'<input class="finput m-f" data-f="shiboYmd" type="date" value="'+attr(e.shiboYmd)+'"></div>'
        +'<div class="frow"><div class="flabel">死亡の原因<span class="hint2">任意</span></div>'
        +'<input class="finput m-f" data-f="shiboGenin" value="'+attr(e.shiboGenin)+'"></div></div>'
      +'<div class="ri-note" style="margin:-4px 2px 8px">日割は就業規則を確認</div>'
      +'<div class="frow2"><div class="frow"><div class="flabel">部署</div>'+deptSelect(e)+'</div>'
        +'<div class="frow"><div class="flabel">役職</div>'+roleSelect(e)+'</div></div>'
      +'<div class="frow"><div class="flabel">就業状況<span class="hint2">産休/育休/休職等</span></div><select class="finput m-f" data-f="workStatus">'+WORK_STATUS.map(function(w){return '<option value="'+w[0]+'"'+((e.workStatus||'normal')===w[0]?' selected':'')+'>'+w[1]+'</option>';}).join('')+'</select>'+wsNoteHTML(e)+'</div>'
      +(empOnLeave(e)?'<div class="frow"><div class="flabel">休暇中の支給額<span class="hint2">円/月</span></div><input class="finput num m-f" data-f="leavePay" inputmode="numeric" value="'+attr(fmtN(e.leavePay))+'" placeholder="0（無給）"></div>':'')
      +'<div class="frow2"><div class="frow"><div class="flabel">年間所定休日<span class="hint2">日/年</span><span class="help-i" data-help="shoteibase">💡</span></div><input class="finput num m-f" data-f="annualHolidays" value="'+attr(e.annualHolidays)+'"></div>'
        +'<div class="frow"><div class="flabel">1日の所定労働</div><span class="dur"><input class="finput m-f dur-in" data-f="dailyWorkH" inputmode="numeric" value="'+attr(e.dailyWorkH)+'"><i>時</i><input class="finput m-f dur-in" data-f="dailyWorkM" inputmode="numeric" value="'+attr(e.dailyWorkM)+'"><i>分</i></span></div></div>'
      +'<div class="frow"><div class="flabel">週の所定労働時間<span class="hint2">時間/週</span></div><input class="finput num m-f" data-f="weeklyScheduledH" inputmode="decimal" value="'+attr(e.weeklyScheduledH)+'" placeholder="例：20"></div>';
    var gZei=''
      +'<div class="frow2"><div class="frow"><div class="flabel">扶養人数<span class="hint2">配偶者含・16歳以上</span><span class="help-i" data-help="fuyou">💡</span></div><input class="finput num m-f" data-f="fuyou" value="'+attr(e.fuyou)+'"></div>'
        +'<div class="frow"><div class="flabel">16歳未満の扶養<span class="hint2">人・住民税用</span></div><input class="finput num m-f" data-f="nenshoFuyo" inputmode="numeric" value="'+attr(e.nenshoFuyo)+'" placeholder="0"></div></div>'
      +((e.taxClass||'ko')==='ko'
        ? '<div class="chip-row" style="margin:-2px 0 4px;align-items:center"><span style="font-size:11px;color:#3D6B53;font-weight:700;margin-right:2px">本人の事情</span>'
          +'<span class="chip'+(e.honninShogai?' on':'')+'" data-honnin="shogai">'+(e.honninShogai?'✓ ':'')+'障害者</span>'
          +'<span class="chip'+(e.honninKafuHitorioya==='kafu'?' on':'')+'" data-honnin="kafu">'+(e.honninKafuHitorioya==='kafu'?'✓ ':'')+'寡婦</span>'
          +'<span class="chip'+(e.honninKafuHitorioya==='hitorioya'?' on':'')+'" data-honnin="hitorioya">'+(e.honninKafuHitorioya==='hitorioya'?'✓ ':'')+'ひとり親</span>'
          +'<span class="chip'+(e.honninKinrou?' on':'')+'" data-honnin="kinrou">'+(e.honninKinrou?'✓ ':'')+'勤労学生</span></div>'
        : '')
      +'<div class="chip-row" style="margin:-2px 0 10px;align-items:center"><span style="font-size:11px;color:#3D6B53;font-weight:700;margin-right:2px">所得税区分</span>'
        +[['ko','甲（通常）'],['otsu','乙（副業）'],['hei','丙（日雇い）']].map(function(o){ var on=(e.taxClass||'ko')===o[0]; return '<span class="chip'+(on?' on':'')+'" data-taxc="'+o[0]+'">'+(on?'✓ ':'')+o[1]+'</span>'; }).join('')
        +'<span class="help-i" data-help="taxclass" style="margin-left:4px">💡</span></div>'
      +(e.taxClass==='hei'?'<div class="sh-warn" style="margin:-4px 0 10px">丙欄＝<b>日雇い</b>（日々雇い・継続2か月以内）向け。所得税＝<b>日額表 丙欄（令和'+heiNenOf()+'年分）×出勤日数</b>で計算します（日給・扶養や甲乙の算式は使いません）。2か月を超えたら甲/乙へ。'+(e.payType!=='日給'?'<br><b>⚠ 丙は給与形態＝日給が前提です。現在「'+esc(e.payType)+'」なので丙は適用せず甲欄で計算しています。</b>':'')+'</div>':'')
      +'<div class="frow2"><div class="frow"><div class="flabel">住民税<span class="hint2">徴収方法</span><span class="help-i" data-help="juminzei">💡</span></div><select class="finput m-f" data-f="residentTaxMode"><option value="monthly"'+(e.residentTaxMode==='annual'?'':' selected')+'>月額を直接（通知書）</option><option value="annual"'+(e.residentTaxMode==='annual'?' selected':'')+'>年額から自動（12分割）</option></select></div>'
        +(e.residentTaxMode==='annual'
          ? '<div class="frow"><div class="flabel">年税額<span class="hint2">円/年・通知書</span></div><input class="finput num m-f" data-f="residentTaxAnnual" inputmode="numeric" value="'+attr(fmtN(e.residentTaxAnnual))+'"></div>'
          : '<div class="frow"><div class="flabel">月額<span class="hint2">円/月</span></div><input class="finput num m-f" data-f="residentTax" inputmode="numeric" value="'+attr(fmtN(e.residentTax))+'"></div>')
        +'</div>'
      +(e.residentTaxMode==='annual'
        ? '<div class="hint" style="margin:-4px 2px 10px">当月（'+esc(state.month)+'）の天引き額 <b>'+yen(residentTaxOf(e))+'</b>'
          +((e.taishokuYmd&&/^\d{4}-(0[6-9]|1[0-2])/.test(e.taishokuYmd))?' <span class="chip'+(e.residentTaxIkkatsu?' on':'')+'" data-rtik="1" style="cursor:pointer">'+(e.residentTaxIkkatsu?'✓ ':'')+'退職時に残額を一括</span>':'')
          +'<div style="color:#92500A;margin-top:3px">通知書の額が正。1〜4月退職は残額一括（法定）</div></div>'
        : '')
      +'<div class="chip-row" style="margin:-2px 0 10px;align-items:center"><span style="font-size:11px;color:#3D6B53;font-weight:700;margin-right:2px">住民税の納め方</span>'
        +[['special','特別徴収（給与天引き）'],['ordinary','普通徴収（本人納付）']].map(function(o){ var on=(e.juminCollect||'special')===o[0]; return '<span class="chip'+(on?' on':'')+'" data-jumincol="'+o[0]+'">'+(on?'✓ ':'')+o[1]+'</span>'; }).join('')+'</div>';
    var gShaho=''
      +shahoSection(e)
      +'<div class="sec-lb" style="border-top:1px dashed #d4eae0">法定控除（使わないものは外せる）<span class="help-i" data-help="legalkojo">💡</span></div>'
      +'<div class="chip-row">'+LEGAL_KOJO.map(function(lk){
          if(lk[0]==='kaigo'){ var kt=(window.PayrollCalc&&PayrollCalc.isKaigoTarget(e.birthYmd,state.month)); if(!kt) return '<span class="chip chip-dim" title="40〜64歳が対象。生年月日から自動">介護保険（対象外）</span>'; var ko=(e.apply&&e.apply.kaigo===false); return '<span class="chip chip-auto'+(ko?'':' on')+'" data-apply="kaigo" title="40〜64歳=自動で対象">'+(ko?'':'✓ ')+'介護保険（自動）</span>'; }
          var off=(e.apply&&e.apply[lk[0]]===false); return '<span class="chip chip-auto'+(off?'':' on')+'" data-apply="'+lk[0]+'">'+(off?'':'✓ ')+esc(lk[1])+'</span>';
        }).join('')+'</div>'+shahoOffWarn(e)+shahoKanyuWarn(e);
    /* ★家族（被扶養者）★（2026-09-08 司さん「出来てないものは全部やれや」）
       ★なぜ 要るか★＝被扶養者(異動)届（様式2202700）は ★人数では 出せない★。
       氏名（カナ・漢字）・生年月日・性別・続柄・同居別居・住所・収入 が 1人ずつ 要る
       （年金機構の 仕様書 令和8年3月 第16.2版 表４．１０．１－１）。
       ★聞くのは 届出に 要る物だけ★＝それ以上の 個人情報は 預からない。
       ★個人番号（マイナンバー）は 聞かない★＝持たない物は 漏れない（届出は 住所で 出す）。
       名前は lib(todokede-csv.js) の sonotaBlock が 受け取る 物と そろえてある。 */
    /* ★続柄コードは 原文のとおり★（仕様書 項番76）
       ★前に 自分で 作った表（夫01 妻02 子03…）は 全部 嘘だった★
       特に 03 は「子」ではなく「父母」＝子を 親として 届け出す 所だった。
       ★配偶者は この表に 居ない★＝原文では 別の 場所（項番22〜69）に 書く。
       だから 画面では 'haigusha' という 別の 選択肢で 受けて、出す時に 振り分ける。 */
    var ZOKU = [['', '（選んでください）'], ['haigusha', '配偶者（夫・妻）'],
      /* ★言い方だけ 変えた（2026-09-14 司さん）★＝★コードは 1つも 動かしていない★。
         原文（項番76）は 01「実子・養子」／02「１以外の子」。
         客の 画面で 02 が ★何の 話か 分からない★ので ★頭に「子」を 付ける★だけに する。
         ★原文に 無い 例（連れ子 等）は 書かない★＝原文が そう 言っていないので 当て推量に なる。 */
      ['01', '子（実子・養子）'], ['02', '子（それ以外）'], ['03', '父母・養父母'], ['04', '義父母'],
      ['05', '弟妹'], ['06', '兄姉'], ['07', '祖父母'], ['08', '曾祖父母'], ['09', '孫'], ['10', 'その他']];
    /* ★職業と 理由は 配偶者と それ以外で 中身が 違う★（項番48/46 と 項番92/95）
       ★1つの 表を 使い回すと 年金機構に 弾かれる★ */
    var SHOKU_SONO = [['', '（選んでください）'], ['1', '無職'], ['2', 'パート'], ['3', '年金受給者'],
      ['4', '小中学生以下'], ['5', '高校・大学生'], ['6', 'その他']];   /* ★390pxで 切れていた★（絵を 見て 短くした） */
    var SHOKU_HAI = [['', '（選んでください）'], ['1', '無職'], ['2', 'パート'], ['3', '年金受給者'], ['4', 'その他']];
    var RIYU_SONO = [['', '（選んでください）'], ['1', '出生'], ['2', '離職'], ['3', '収入減'], ['4', '同居'], ['5', 'その他']];
    var RIYU_HAI = [['', '（選んでください）'], ['1', '配偶者の就職'], ['2', '婚姻'], ['3', '離職'], ['4', '収入減少'], ['5', 'その他']];
    /* ★扶養から 外れた理由★（2026-09-14 に 画面を 足した）
       ★配偶者と その他で 別の 表★＝原文 項番52 と 項番99（kyuyo/docs/fuyo-2202700.md の 写し）。
       ★2番が 違う★（配偶者＝離婚／その他＝就職）＝使い回すと ずれる。 */
    var YAME_HAI = [['', '（選んでください）'], ['1', '死亡'], ['2', '離婚'], ['3', '就職・収入増加'], ['4', '75歳到達'], ['5', '障害認定'], ['6', 'その他']];
    var YAME_SONO = [['', '（選んでください）'], ['1', '死亡'], ['2', '就職'], ['3', '収入増加'], ['4', '75歳到達'], ['5', '障害認定'], ['6', 'その他']];
    /* ★異動の別★＝原文 項番21（該当'1' / 非該当'2' / 変更'3'） */
    var IDOU_T = [['1', '増えた（扶養に 入った）'], ['2', '減った（扶養から 外れた）'], ['3', '変わった（中身を 直す）']];
    /* ★姓と 名の 分け方／繋ぎ方★（2026-09-14）
       ★前から 在る データは kanji/kana に まとめて 入っている★ので、
       ★見せる時は 空白で 割る★（全角・半角・どちらでも）。打ち直させない。
       繋ぐ時の 区切りは ★漢字＝全角スペース／カナ＝半角スペース★（原文の 相関）。 */
    var KZ_SEP = { kanji: '　', kana: ' ' };
    var kzWari = function (s) {
      var t = String(s == null ? '' : s).replace(/[　\s]+/g, ' ').trim();
      if (!t) return ['', ''];
      var i = t.indexOf(' ');
      return (i < 0) ? [t, ''] : [t.slice(0, i), t.slice(i + 1)];
    };
    var kzSei = function (k, na) { return (k[na === 'kana' ? 'seiKana' : 'seiKanji'] != null) ? k[na === 'kana' ? 'seiKana' : 'seiKanji'] : kzWari(k[na])[0]; };
    var kzMei = function (k, na) { return (k[na === 'kana' ? 'meiKana' : 'meiKanji'] != null) ? k[na === 'kana' ? 'meiKana' : 'meiKanji'] : kzWari(k[na])[1]; };
    var gKazoku = (function () {
      var list = e.kazoku || [];
      var h = '';
      h += list.map(function (k, ki) {
        var pre = 'data-kz="' + i + ':' + ki + ':';
        var isHai = (String(k.zokugara || '') === 'haigusha');
        var shokuT = isHai ? SHOKU_HAI : SHOKU_SONO;
        var riyuT = isHai ? RIYU_HAI : RIYU_SONO;
        var erabi = function (tbl, ima) {
          return tbl.map(function (z) {
            return '<option value="' + z[0] + '"' + (String(ima || '') === z[0] ? ' selected' : '') + '>' + esc(z[1]) + '</option>';
          }).join('');
        };
        return '<div class="card" style="padding:10px;margin:0 0 8px">'
          + '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">'
          + '<b style="font-size:13px">' + esc(k.kanji || ('家族 ' + (ki + 1))) + '</b>'
          + (isHai ? '<span class="hint2">配偶者として出します</span>' : '')
          + '<button class="b-del m-del" data-kzdel="' + i + ':' + ki + '" aria-label="この家族を削除" style="margin-left:auto">×</button></div>'
          /* ★★姓と 名を 分けて 打たせる（2026-09-14 司さん）★★
             ★区切りは 人に 打たせない★＝届出の 決まりは
               漢字＝★全角スペース 1個★／カナ＝★半角スペース 1個★（原文 項番72・71 の 相関）。
             1つの 欄に まとめて 打たせると ★半角と 全角を 間違える★／★2つ続く★で
             年金機構に 弾かれる。⇒ ★分けて 受け取り、こちらで 繋ぐ★。
             ★2行に する★＝見出しが 長くて 折り返す（左右の ずれの 元）のも 同時に 消える。 */
          + '<div class="frow2"><div class="frow"><div class="flabel">姓（漢字）</div>'
          + '<input class="finput" ' + pre + 'seiKanji" value="' + attr(kzSei(k, 'kanji')) + '" placeholder="年金"></div>'
          + '<div class="frow"><div class="flabel">名（漢字）</div>'
          + '<input class="finput" ' + pre + 'meiKanji" value="' + attr(kzMei(k, 'kanji')) + '" placeholder="太郎"></div></div>'
          + '<div class="frow2"><div class="frow"><div class="flabel">姓（カナ）<span class="hint2">半角カナ</span></div>'
          + '<input class="finput" ' + pre + 'seiKana" value="' + attr(kzSei(k, 'kana')) + '" placeholder="ﾈﾝｷﾝ"></div>'
          + '<div class="frow"><div class="flabel">名（カナ）<span class="hint2">半角カナ</span></div>'
          + '<input class="finput" ' + pre + 'meiKana" value="' + attr(kzMei(k, 'kana')) + '" placeholder="ﾀﾛｳ"></div></div>'
          + '<div class="frow2"><div class="frow"><div class="flabel">生年月日</div>'
          + '<input class="finput" ' + pre + 'birthYmd" type="date" value="' + attr(k.birthYmd) + '"></div>'
          + '<div class="frow"><div class="flabel">性別</div><select class="finput" ' + pre + 'seibetsu">'
          + ['', 'male', 'female'].map(function (v) {
            return '<option value="' + v + '"' + (String(k.seibetsu || '') === v ? ' selected' : '') + '>'
              + (v === 'male' ? '男' : v === 'female' ? '女' : '（選んでください）') + '</option>'; }).join('')
          + '</select></div></div>'
          + '<div class="frow2"><div class="frow"><div class="flabel">続柄</div>'
          + '<select class="finput" ' + pre + 'zokugara">' + erabi(ZOKU, k.zokugara) + '</select></div>'
          + '<div class="frow"><div class="flabel">郵便番号<span class="hint2">同居でも要る</span></div>'
          + '<input class="finput" ' + pre + 'zip" value="' + attr(k.zip) + '" placeholder="100-8580"></div></div>'
          + '<div class="frow"><div class="flabel">住所<span class="hint2">同居でも要る・都道府県から</span></div>'
          + '<input class="finput" ' + pre + 'jusho" value="' + attr(k.jusho) + '" placeholder="東京都千代田区霞が関1-2-2"></div>'
          /* ★★届出を 先に 選ばせ、その場合の 欄だけ 出す（2026-09-14 司さん「分かりやすくして」）★★
             前は ★「減った」を 選んでいるのに「扶養に入った理由」が 出たまま★で 矛盾して 見えた。
             ★どの場合に 何が 要るかは 実測で 出した★＝1つずつ 欄を 欠けさせて 門に 聞いた：
               増えた   … 続柄 / 同居別居 / 郵便番号 / 住所 / 職業 / 年間収入 / 入った日 / 入った理由 / 性別
               減った   … 続柄 / 郵便番号 / 住所 / ★外れた日 / 外れた理由★ / 性別
               変わった … 続柄 / 郵便番号 / 住所 / ★何を 変えたか★ / 性別
             ＝職業・年間収入・同居別居・入った日/理由は ★2と3では 紙に 出ない★ので 聞かない。 */
          + '<div class="ri-note" style="margin:10px 2px 6px;font-weight:700">この人の 届出</div>'
          + '<div class="frow"><div class="flabel">今回は どれですか</div>'
          + '<select class="finput" ' + pre + 'idou">' + erabi(IDOU_T, String(k.idou || '1')) + '</select></div>'
          + (String(k.idou || '1') === '1'
            ? '<div class="frow2"><div class="frow"><div class="flabel">同居／別居</div><select class="finput" ' + pre + 'doukyo">'
              + [['', '（選んでください）'], ['1', '同居'], ['0', '別居']].map(function (z) {
                return '<option value="' + z[0] + '"' + (String(k.doukyo == null ? '' : (k.doukyo ? '1' : '0')) === z[0] ? ' selected' : '') + '>' + esc(z[1]) + '</option>'; }).join('')
              + '</select></div>'
              + '<div class="frow"><div class="flabel">年間収入（見込み）<span class="hint2">円</span></div>'
              + '<input class="finput num" ' + pre + 'shunyu" inputmode="numeric" value="' + attr(k.shunyu) + '" placeholder="0"></div></div>'
              + '<div class="frow2"><div class="frow"><div class="flabel">職業</div>'
              + '<select class="finput" ' + pre + 'shokugyo">' + erabi(shokuT, k.shokugyo) + '</select></div>'
              + '<div class="frow"><div class="flabel">扶養に入った日</div>'
              + '<input class="finput" ' + pre + 'nattaYmd" type="date" value="' + attr(k.nattaYmd) + '"></div></div>'
              + '<div class="frow"><div class="flabel">扶養に入った理由</div>'
              + '<select class="finput" ' + pre + 'nattaRiyu">' + erabi(riyuT, k.nattaRiyu) + '</select></div>'
            : '')
          /* ★★異動の別＝この人を どう 届けるか（2026-09-14）★★
             前は ★「増えた」しか 出せなかった★（画面が 無かっただけで 土台は 3つとも 作れた）。
             ★人ごとに 選ぶ★＝同じ月に「1人 増えて 1人 減った」が 起きるので、
             届書は ★異動の別ごとに 分けて 出す★（1枚に 混ぜられない＝原文 項番21 は 1枚に1つ）。 */
          + (String(k.idou || '1') === '2'
            ? '<div class="frow2"><div class="frow"><div class="flabel">扶養から 外れた日</div>'
              + '<input class="finput" ' + pre + 'yametaYmd" type="date" value="' + attr(k.yametaYmd) + '"></div>'
              + '<div class="frow"><div class="flabel">外れた理由</div>'
              + '<select class="finput" ' + pre + 'yametaRiyu">' + erabi(isHai ? YAME_HAI : YAME_SONO, k.yametaRiyu) + '</select></div></div>'
            : '')
          + (String(k.idou || '1') === '3'
            ? '<div class="frow"><div class="flabel">何を 変えたか<span class="hint2">変更前の 中身も 書く</span></div>'
              + '<input class="finput" ' + pre + 'bikou" value="' + attr(k.bikou) + '" placeholder="氏名変更（旧：年金　一朗）"></div>'
            : '')
          + '</div>'; }).join('');
      h += '<div class="addcustom"><button class="btn-ghost ac-btn" data-kzadd="' + i + '" style="padding:10px 12px">＋ 家族を足す</button></div>';
      return h;
    })();
    var gTeate=''
      +'<div class="frow"><div class="flabel">通勤方法</div><select class="finput m-f" data-f="commuteType"><option value="public"'+(e.commuteType!=='car'?' selected':'')+'>公共交通</option><option value="car"'+(e.commuteType==='car'?' selected':'')+'>マイカー等</option></select></div>'
      +(e.commuteType==='car'?'<div class="frow2"><div class="frow"><div class="flabel">片道距離<span class="hint2">km</span></div><input class="finput num m-f" data-f="commuteKm" value="'+attr(e.commuteKm)+'"></div><div class="frow"><div class="flabel">非課税限度<span class="hint2">自動</span></div><input class="finput num" value="'+yen(commuteLimit(e))+'" readonly style="background:#f7fcf9;color:#3D6B53"></div></div>':'')
      +'<div class="frow2"><div class="frow"><div class="flabel">郵便番号<span class="hint2">ハイフンあり</span></div><input class="finput m-f" data-f="zip" value="'+attr(e.zip)+'" placeholder="150-0001"></div>'
        +'<div class="frow"><div class="flabel">住所</div><input class="finput m-f" data-f="address" value="'+attr(e.address)+'" placeholder="東京都渋谷区〇〇1-2-3 〇〇マンション101"></div></div>'
      /* ★資格取得届（電子申請）に 要る 2つ★（2026-09-05）
         ★このアプリは マイナンバーを お預かりしない★ので、年金機構の 相関チェックで
         「個人番号が 省略されている場合 → 郵便番号・住所（カナ）は 入力されていること」に なる。
         （出どころ zidoucheck.files/csv200_202412.pdf 項番29・30・31）
         種別（性別）も 取得区分'1'なら 必須（項番11）。 */
      +'<div class="frow2"><div class="frow"><div class="flabel">性別</div>'
        +'<select class="finput m-f" data-f="seibetsu"><option value=""'+(!e.seibetsu?' selected':'')+'>選んでください</option>'
        +'<option value="male"'+(e.seibetsu==='male'?' selected':'')+'>男性</option>'
        +'<option value="female"'+(e.seibetsu==='female'?' selected':'')+'>女性</option>'
        +'<option value="kounai"'+(e.seibetsu==='kounai'?' selected':'')+'>坑内員</option></select></div>'
        +'<div class="frow"><div class="flabel">住所（カナ）<span class="hint2">半角カナ</span></div><input class="finput m-f" data-f="jushoKana" value="'+attr(e.jushoKana)+'" placeholder="ﾄｳｷｮｳﾄｼﾌﾞﾔｸ 1-2-3"></div></div>'
      /* ★基礎年金番号★（司さん 2026-09-05「競合がやりよることはやれ」）
         ★なぜ 要るか★＝退社の 届出（資格喪失届 2201700）は 原文 項番12 で
           「★個人番号に 入力がない場合 入力されていること★」＝
           ★マイナンバーか 基礎年金番号の どちらかが 必須★。
           うちは ★マイナンバーを 預からない★ので ★こちらを お預かりする★。
         ★競合も 同じ形★＝マネーフォワードは 従業員ごとに どちらかを 選ばせている
           （基礎年金番号を 選ぶ時は ★住所のフリガナが 要る★＝うちは もう 聞いている）
         ★1つの 欄で 聞いて 中で 割る★（4桁-6桁）＝2回 聞かない */
      +'<div class="frow"><div class="flabel">基礎年金番号<span class="hint2">4桁-6桁</span></div>'
        +'<input class="finput m-f" data-f="kisoNenkin" value="'+attr(e.kisoNenkin)+'" placeholder="1234-567890"></div>'
      /* ★★被保険者整理番号（2026-09-14 司さん「作ってええ」）★★
         ★入れる 欄が 1つも 無かった★（この 印を 持つ input … app.js 0個 / index.html 0個）。
         ★ここに その 印の 字を そのまま 書かない★＝★字で 数える 道具が コメントを 数えて しまう★
         （2026-09-14 私自身が 踏んだ＝欄を 消す つもりで ★このコメントを 掴んだ★。
          同じ型を supa-config.js でも 踏んでいる＝[[feedback_sagasu_mae_ni_kotae_wo_kimeruna]]）。
         読む所は ★6か所★（賞与支払届・算定基礎届・月額変更届・資格取得届・喪失届・被扶養者届）在り、
         画面は ★「被保険者整理番号は 各自入力」★＝出した表に 後で 手で 書かせていた。
         ★実測で 分かった 害★＝被扶養者(異動)届の
           「減った（非該当）」「変わった（変更）」は ★項番8 が 必須★（年金機構の チェック仕様）。
           ⇒ ★欄が 無い＝画面から 一生 出せない★（増えた だけは 空でも 通るので 気づかなかった）。
         ⇒ ここで お預かりする。★他の 3つの 届出にも そのまま 効く★。 */
      +'<div class="frow"><div class="flabel">被保険者整理番号<span class="hint2">健康保険証・資格確認書の番号</span></div>'
        +'<input class="finput m-f" data-f="hokenshaNo" inputmode="numeric" value="'+attr(e.hokenshaNo)+'" placeholder="1"></div>'
      /* ★★従前の 改定月（2026-09-14）★★
         ★入れる 欄が 1つも 無かった★（この 印を 持つ input … app.js 0個 / index.html 0個）。
         ★ここに その 印の 字を そのまま 書かない★＝字で 数える 道具が コメントを 数えて しまう
         （今日 同じ型を 2回 踏んだ）。
         ★読む所は 2つ★＝算定基礎届と 月額変更届の CSV を 作る 所（e.zenzenKaiteiYmd）。
         ★原文★＝どちらも ★項番15〜17「従前改定年月」＝必須★
           （lib/todokede-csv.js 278行＝算定／557行＝月変。覚書「15〜17 従前の改定月＝必須」）。
         ⇒ ★欄が 無い＝算定も 月額変更も 1枚も 出せない★（実測＝倉庫に 持つ人 本番0人・試験0人）。
         ★しかも 断る 字が 違った★＝押すと「支払基礎日数が 足りず」と 出る（本当は この 欄）。
           ⇒ ★欄と 同じ 1件で 訳の 字も 直す★（欄だけ 作ると 嘘が 残る）。 */
      +'<div class="frow"><div class="flabel">従前の 改定月<span class="hint2">前に 標準報酬月額が 決まった 月</span></div>'
        /* ★type="month" は 使わない★（2026-09-14 見張りが 捕まえた）
           ＝★iPhone の Safari は 持っていない★＝ただの 文字入力に なって 選べない。
           ⇒ ★他の 月の 欄と 同じ 仕掛け★＝data-ym を 付けて ym-picker.js に 選ぶ箱を 作らせる
             （今日 読んだ 仕掛け＝input[data-ym] の 隣に select を 差し込む）。 */
        +'<input class="finput m-f" data-f="zenzenKaiteiYmd" type="hidden" data-ym value="'+attr(String(e.zenzenKaiteiYmd||'').slice(0,7))+'"></div>'
      +'<div class="frow"><div class="flabel">振込先<span class="hint2">任意</span></div><input class="finput m-f" data-f="bank" value="'+attr(e.bank)+'" placeholder="○○銀行 普通 1234567"></div>'
      +'<div class="sec-lb" style="border-top:1px dashed #d4eae0">総合振込データ用<span class="hint2">任意</span></div>'
      +'<div class="frow2"><div class="frow"><div class="flabel">銀行名</div><input class="finput m-f" data-f="furiBankName" value="'+attr(e.furiBankName)+'" placeholder="ﾐｽﾞﾎ"></div>'
        +'<div class="frow"><div class="flabel">銀行コード<span class="hint2">4桁</span></div><input class="finput m-f" data-f="furiBankNo" inputmode="numeric" maxlength="4" value="'+attr(e.furiBankNo)+'" placeholder="0001"></div></div>'
      +'<div class="frow2"><div class="frow"><div class="flabel">支店名</div><input class="finput m-f" data-f="furiBranchName" value="'+attr(e.furiBranchName)+'" placeholder="ﾎﾝﾃﾝ"></div>'
        +'<div class="frow"><div class="flabel">支店コード<span class="hint2">3桁</span></div><input class="finput m-f" data-f="furiBranchNo" inputmode="numeric" maxlength="3" value="'+attr(e.furiBranchNo)+'" placeholder="001"></div></div>'
      +'<div class="frow2"><div class="frow"><div class="flabel">科目</div><select class="finput m-f" data-f="furiYokin"><option'+((e.furiYokin==='普通'||!e.furiYokin)?' selected':'')+'>普通</option><option'+(e.furiYokin==='当座'?' selected':'')+'>当座</option><option'+(e.furiYokin==='貯蓄'?' selected':'')+'>貯蓄</option></select></div>'
        +'<div class="frow"><div class="flabel">口座番号<span class="hint2">7桁</span></div><input class="finput m-f" data-f="furiAccount" inputmode="numeric" maxlength="7" value="'+attr(e.furiAccount)+'" placeholder="1234567"></div></div>'
      +'<div class="frow"><div class="flabel">受取人名（半角ｶﾅ）<span class="hint2">空欄なら氏名から自動変換</span></div><input class="finput m-f" data-f="furiKana" value="'+attr(e.furiKana)+'" placeholder="ﾔﾏﾀﾞ ﾊﾅｺ"></div>'
      +'<div class="sec-lb">支給項目（タップでON/OFF・通勤は上の欄）</div><div class="chip-row">'+chips(e,SUP_POOL,'shikyu')+'</div>'
      +'<div class="addcustom"><input class="finput ac-inp" data-g="shikyu" list="dl-item-shikyu" placeholder="自由な項目名（例：特別手当）"><button class="btn-ghost ac-btn" data-g="shikyu" style="padding:10px 12px">＋追加</button></div>'
      +basisBoxHTML(e)
      +'<div class="sec-lb">控除項目（法定は自動・任意分のみ）</div><div class="chip-row">'+chips(e,KOJO_POOL,'extraKojo')+'</div>'
      +'<div class="addcustom"><input class="finput ac-inp" data-g="extraKojo" list="dl-item-kojo" placeholder="自由な項目名（例：寮費）"><button class="btn-ghost ac-btn" data-g="extraKojo" style="padding:10px 12px">＋追加</button></div>';
    // 業務委託=税・社保は無関係なので節ごと差し替え(個別トグルを触らせない=固まらない・複雑化しない)。従業員は従来どおり。
    var contractorPanel='<div class="emp-sub"><div class="emp-sub-b"><div class="ri-note" style="margin:8px 2px">控除なし（社保・住民税）。源泉は区分を選んだ時だけ</div></div></div>';
    var detail=(isContractor
        ? subsec('zaiseki','在籍・勤務',gZaiseki)+contractorPanel+subsec('teate','手当・振込・控除',gTeate)
        : subsec('zaiseki','在籍・勤務',gZaiseki)+subsec('zei','税・住民税',gZei)+subsec('shaho','社会保険',gShaho)+subsec('kazoku','家族（被扶養者）',gKazoku)+subsec('teate','通勤・手当・振込・控除',gTeate))
      /* ★2026-10-20 改め＝確定が 在る人の「削除」は kesitaNiSuru（行と 確定の 明細を 残して 一覧から 畳む）。下は 08-09 の 訳（今も 残す 物の 訳）★
         ★確定した給与明細がある人は削除できない（2026-08-09）★
         削除しても賃金の記録は倉庫に残るが、画面のどこからも取り出せなくなる＝実測済み。
         賃金台帳は労基法108条で保存が要る帳簿なので、★取り出せない＝無いのと同じ★。
         ＝削除は「作り間違いを消す」ためだけに絞る。辞めた人は隣の「退職にする」。 */
      +(function(){
        var cm=confirmedMonthsOf(e);
        /* ★ボタンの文は短く（幅390で「退職にする」が2行に折り返した＝実測して直した）。
           月数は下の黄色に書く。 */
        /* ★2026-10-20＝確定が 在る人も 押せる★（司さん「消せんのもいかん」）＝押すと「削除した人（法定の保存中）」へ。下の 黄色で 何が 残るかを 先に 言う */
        var delBtn='<button class="m-del-emp btn-ghost" style="color:#C0392B;border-color:#f3c9c4;padding:8px 14px;white-space:nowrap">この従業員を削除</button>';
        return '<div style="display:flex;justify-content:space-between;margin-top:10px">'
          +'<button class="m-retire btn-ghost" style="color:#7A6A2E;border-color:#e6dcb0;padding:8px 14px;white-space:nowrap">'+(e.retired?'復帰させる':'退職にする')+'</button>'
          +delBtn+'</div>'
          +(cm.length?'<div class="cr-warn" style="margin:8px 0 0">確定した給与明細が<b>'+cm.length+'か月分</b>あります。削除すると一覧から消えますが、給与明細と賃金台帳は法律で保存するため残ります（退職日を入れてから削除できます）。</div>':'');
      })();
    return '<div class="mco-body">'+basic
      +'<div class="emp-dtgl" data-dtoggle="'+i+'">詳細設定（社保・控除・手当・在籍など）<span class="mco-cv" style="margin-left:auto;transform:'+(dOpen?'rotate(180deg)':'none')+'">▾</span></div>'
      +(dOpen?'<div class="emp-detail">'+detail+'</div>':'')
      +'</div>';
  }
  var SH_MODES=[['auto','基本給から自動','見込み不要'],['teiji','毎年の見直し','4〜6月'],['shutoku','入社したばかり','資格取得'],['zuiji','給料が変わった','随時改定'],['manual','金額が分かる','直接入力']];
  // 随時改定(月額変更届)の該当判定を表示(社労士: 2等級差・全月17日以上・固定的賃金変動・4か月目適用)。届出は人が行う前提の"目安"。
  function zuijiJudgeHTML(e){
    var s=e.shaho||{}; var PC=window.PayrollCalc;
    if(!(PC&&PC.zuijiKaitei)) return '';
    var z=PC.zuijiKaitei({ months:(s.months||[]).map(function(m){return {pay:num(m&&m.pay),days:num(m&&m.days)};}), prevHyojun:num(s.prevHyojun), fixedChanged:!!s.fixedChanged, henkoYm:s.henkoYm });
    // 厚年・健保それぞれの答えを1行ずつ出す(随時改定は保険ごとに届け出る)
    function insLine(lbl, ins){
      if(!(ins.prevGrade>0||ins.newGrade>0)) return '';
      var tag=ins.eligible?'<b style="color:#2E7D54">該当</b>':'<span style="color:#7A8B83">対象外</span>';
      return '<div class="zk-ins">'+lbl+'：従前 '+ins.prevGrade+'等級（'+yen(ins.prevHyojun)+'）→ 改定後 '+ins.newGrade+'等級（'+yen(ins.newHyojun)+'）／'+ins.diff+'等級差　'+tag+'</div>';
    }
    if(z.eligible){
      return '<div class="zk-hit"><div class="zk-t">✓ 随時改定に該当します（'+esc(z.which||'')+'）</div>'
        +insLine('厚生年金', z.pension)+insLine('健康保険', z.health)
        +(z.applyYm?'<div class="zk-d">適用：<b>'+z.applyYm+'</b>から（変動月の4か月目）'+((z.pension.eligible!==z.health.eligible)?'　※該当した保険だけ届け出ます':'')+'</div>':'')+'<div class="zk-note">要件の目安です</div></div>';
    }
    return '<div class="zk-miss"><div class="zk-t">今のところ随時改定には該当しません</div>'
      +insLine('厚生年金', z.pension)+insLine('健康保険', z.health)
      +(z.reasons&&z.reasons.length?'<ul class="zk-rs">'+z.reasons.map(function(x){return '<li>'+esc(x)+'</li>';}).join('')+'</ul>':'')
      +(z.avg>0?'<div class="zk-note">3か月平均 '+yen(z.avg)+'</div>':'')+'</div>';
  }
  function refreshZuiji(i){ var e=state.employees[i]; var card=$('#emp-list .mco[data-i="'+i+'"]'); if(!card)return; var box=card.querySelector('.zk-box'); if(box) box.innerHTML=zuijiJudgeHTML(e); }
  function shahoSection(e){
    var s=e.shaho||{mode:'auto',months:[]}; var mode=s.mode||'auto';
    var r=compute(e), sb=shahoBasisOf(e);
    // 2段: 既定は「自動(基本給から)」を主役に。他4モードは「詳しく」を開いた時だけ(既に詳細選択済なら開いて表示)
    var shdOpen = !!(state.open&&state.open['SHD'+e.id]) || mode!=='auto';
    var seg;
    if(shdOpen){
      seg='<div class="sh-seg">'+SH_MODES.map(function(m){return '<b class="sh-mode'+(mode===m[0]?' on':'')+'" data-mode="'+m[0]+'">'+m[1]+'<span class="j">'+m[2]+'</span></b>';}).join('')+'</div>';
      // 支払基礎日数の区分(算定基礎届・月額変更届の日数基準が変わる)。通常17日/パート=17日(なければ15日)/短時間労働者(社保)=11日
      seg+='<div class="chip-row" style="margin:-2px 0 4px"><span style="font-size:11px;color:#3D6B53;font-weight:700;margin-right:2px">勤務区分</span>'
        +[['','通常（17日）'],['part','短時間就労者・パート（15日特例）'],['tanjikan','短時間労働者・社保（11日）']].map(function(o){ var on=(stType(e)===o[0]); return '<span class="chip'+(on?' on':'')+'" data-sttype="'+o[0]+'">'+(on?'✓ ':'')+o[1]+'</span>'; }).join('')+'</div>';
    } else {
      seg='<div class="sh-auto-lead">✓ 標準報酬は<b>基本給から自動</b></div>'
        +'<div class="sh-dtgl" data-shd="'+e.id+'">詳しく（定時決定・入社時・随時改定・直接入力）<span class="mco-cv" style="margin-left:6px">▾</span></div>';
    }
    var body='';
    if(shdOpen){
    if(mode==='auto'){
    } else if(mode==='teiji'||mode==='zuiji'){
      var ms=s.months||[]; var labels=mode==='teiji'?['4月','5月','6月']:['1か月目','2か月目','3か月目'];
      var th=(stType(e)==='tanjikan'?11:stType(e)==='part'?15:17); // shahoBasisOfと同じ支払基礎日数のしきい値(除外表示用)
      body+='<div class="sh-tip">'+(mode==='teiji'?'':'変動後の連続3か月・')+'総支給額（手当込み・賞与除く）</div>';
      body+='<div class="f3">'+labels.map(function(lab,k){var mm=ms[k]||{};var ex=(num(mm.days)>0&&num(mm.days)<th);return '<div class="mcol'+(ex?' ex':'')+'"><div class="mlb">'+lab+'</div><input class="finput num sh-pay" data-k="'+k+'" value="'+attr(mm.pay)+'" placeholder="総支給"><div class="drow"><span>支払基礎日数</span><input class="dinp sh-days" data-k="'+k+'" value="'+attr(mm.days)+'"></div></div>';}).join('')+'</div>';
      if(sb.excluded&&sb.excluded.length) body+='<div class="exinfo">✓ '+sb.excluded.map(function(x){return labels[x];}).join('・')+'は支払基礎日数が'+th+'日未満のため<b>ルール上この月を計算から外しました</b>（あなたのミスではありません）。残りの月の平均で算定します。</div>';
      if(mode==='teiji') body+='<div style="text-align:right;margin-top:2px"><span class="sh-refetch" data-refetch="1" style="font-size:12px;color:#3D9E72;text-decoration:underline;cursor:pointer">過去の4〜6月から自動入力</span></div>';
      if(mode==='zuiji'){
        body+='<div class="zk-inp"><div class="frow"><div class="flabel">変動があった月<span class="hint2">昇給・降給した月</span></div><input type="hidden" data-ym class="finput sh-henko" value="'+attr(s.henkoYm)+'"></div>'
          +'<div class="frow"><div class="flabel">従前の標準報酬月額<span class="hint2">円・変動前</span><span class="help-i" data-help="toukyu">💡</span></div><input class="finput num sh-prevhyojun" value="'+attr(s.prevHyojun)+'" placeholder="200000"></div>'
          +'<div class="nw-row" style="margin:2px 0 6px"><div class="nw-q">固定的賃金（基本給・手当など）が変わりましたか？<div class="nw-help">残業の増減は除く</div></div><div class="nw-in">'+ynPill('shfixed','1',!!s.fixedChanged)+'</div></div></div>';
        body+='<div class="zk-box">'+zuijiJudgeHTML(e)+'</div>';
      }
    } else if(mode==='shutoku'){
      body+='<div class="sh-tip">手当・通勤込み</div><div class="frow"><div class="flabel">見込み月額<span class="hint2">円</span></div><input class="finput num sh-mikomi" value="'+attr(s.mikomi)+'" placeholder="280000"></div>';
    } else {
      body+='<div class="sh-tip">決定通知書の額</div><div class="frow"><div class="flabel">標準報酬月額<span class="hint2">円</span></div><input class="finput num sh-manual" value="'+attr(s.manual)+'" placeholder="340000"></div>';
    }
    } // shdOpen
    var period=mode==='auto'?'基本給ベース（自動・あとで上書き可）':mode==='teiji'?'その年9月〜翌8月（毎年見直し）':mode==='shutoku'?'入社月〜（次の見直しまで）':mode==='zuiji'?'変動の4か月目〜（次の見直しまで）':'通知書のとおり';
    var exempt=(e.workStatus==='sankyu'||e.workStatus==='ikukyu');
    return '<div class="sec-lb" style="border-top:1px dashed #d4eae0">社会保険（毎月の天引き）<span class="help-i" data-help="shaho">💡</span></div>'+seg+body+shahoHeroHTML(r,period,sb.undetermined,mode==='auto',exempt);
  }
  function shahoHeroHTML(r,period,undet,isAuto,exempt){
    if(exempt){
      return '<div class="sh-hero"><div class="lb">毎月この人から天引きする社会保険（本人負担）</div><div class="big">'+yen(0)+'<span style="font-size:12px;color:#3D9E72;font-family:\'Noto Sans JP\'"> 免除中</span></div>'
        +'<div class="bd">産休・育休中は健保・厚年・介護が<b>免除</b>（本人・会社とも0）</div></div>';
    }
    var soho=r.si.health+r.si.pension+(r.si.kaigo||0);
    var tag=isAuto?' 自動':undet?' 暫定':'';
    var sohoParts=[]; // 年齢資格喪失(厚年70/健保75)で0の保険は表示しない
    if(r.si.health>0) sohoParts.push('健康保険 <b>'+yen(r.si.health)+'</b>');
    if(r.si.pension>0) sohoParts.push('厚生年金 <b>'+yen(r.si.pension)+'</b>');
    if(r.si.kaigo>0) sohoParts.push('介護保険 <b>'+yen(r.si.kaigo)+'</b>');
    return '<div class="sh-hero"><div class="lb">毎月この人から天引きする社会保険（本人負担）</div><div class="big">'+yen(soho)+(tag?'<span style="font-size:12px;color:#555555;font-family:\'Noto Sans JP\'">'+tag+'</span>':'')+'</div>'
      +'<div class="bd">'+(sohoParts.length?sohoParts.join('　＋　'):'年齢により社会保険の対象外です')+'</div></div>'
      +'<div class="sh-sub">もとになる「標準報酬月額」＝<b>'+yen(r.hyojun)+'</b>'+(isAuto?'（基本給＋手当から自動）':undet?'（暫定：当月支給ベース）':'')+'／適用：'+period+'</div>';
  }
  function refreshShaho(i){
    var e=state.employees[i]; var card=$('#emp-list .mco[data-i="'+i+'"]'); if(!card)return;
    var r=compute(e); var mode=(e.shaho&&e.shaho.mode)||'auto';
    var period=mode==='auto'?'基本給ベース（自動・あとで上書き可）':mode==='teiji'?'その年9月〜翌8月（毎年見直し）':mode==='shutoku'?'入社月〜（次の見直しまで）':mode==='zuiji'?'変動の4か月目〜（次の見直しまで）':'通知書のとおり';
    var hero=card.querySelector('.sh-hero'); var sub=card.querySelector('.sh-sub');
    if(hero&&sub){ var tmp=document.createElement('div'); tmp.innerHTML=shahoHeroHTML(r,period,shahoBasisOf(e).undetermined,mode==='auto',(e.workStatus==='sankyu'||e.workStatus==='ikukyu')); hero.replaceWith(tmp.firstChild); card.querySelector('.sh-sub').replaceWith(tmp.lastChild); }
  }
  // 表示順(部署グループ+退職表示の順)の従業員index配列
  function empOnLeave(e){ return !!(e&&e.workStatus&&e.workStatus!=='normal'); }
  /* ★削除した人（法定の保存中）★（2026-10-20 司さん「消せんのもいかん」）＝確定した明細が 在る人の「削除」。
     行と 確定の 明細は 残す（賃金台帳＝労基法109条）。一覧の どの 絞り込みにも 出さず、退職者の 下に 畳んで 戻せる。 */
  function kesitaKa(e){ return !!(e&&e.kesita); }
  function empMatchesFilter(e){ if(kesitaKa(e)) return false; var f=state.empFilter||'active'; if(f==='all')return true; if(f==='retired')return !!e.retired; if(f==='leave')return !e.retired&&empOnLeave(e); return !e.retired&&!empOnLeave(e); }
  function visibleEmpIdx(){ var arr=[]; var groups={},order=[]; state.employees.forEach(function(e,idx){ if(!empMatchesFilter(e))return; var g=e.dept||'未分類'; if(!groups[g]){groups[g]=[];order.push(g);} groups[g].push(idx); }); order.forEach(function(g){ groups[g].forEach(function(idx){ arr.push(idx); }); }); return arr; }
  // 従業員を表示順で1つ上(dir=-1)/下(dir=+1)へ。配列の並びを入替=入力/一覧/印刷/Excel 全部に反映・永続(sort:i)
  function moveEmp(i, dir){ var vis=visibleEmpIdx(); var p=vis.indexOf(i); var q=p+dir; if(p<0||q<0||q>=vis.length) return; var a=state.employees, j=vis[q]; var t=a[i]; a[i]=a[j]; a[j]=t; renderEmpMaster(); }
  // 従業員がWeb明細から登録した振込先(会社が従業員マスタへ取り込む)
  var PROFILE_KEYS=['zip','address','furiBankName','furiBankNo','furiBranchName','furiBranchNo','furiYokin','furiAccount','furiKana'];
  function applyEmpProfile(e, data){ if(!e||!data) return; PROFILE_KEYS.forEach(function(k){ if(data[k]!=null && data[k]!=='') e[k]=data[k]; }); if(!e.bank){ var disp=[data.furiBankName,data.furiYokin,data.furiAccount].filter(Boolean).join(' '); if(disp) e.bank=disp; } }
  function loadEmpProfiles(){ if(!(window.Store&&Store.listEmpProfile)) return; Store.listEmpProfile().then(function(list){ state._empProfiles={}; (list||[]).forEach(function(p){ if(p&&p.employeeId) state._empProfiles[p.employeeId]=p; }); renderEmpMaster(); }).catch(function(){}); }
  function pendingProfileEmps(){ var profs=state._empProfiles||{}, imp=state._profImported||{}; return state.employees.filter(function(e){ return !e.retired && profs[e.id] && !imp[e.id]; }); }
  function empProfileStripHTML(){
    var list=pendingProfileEmps(); if(!list.length) return '';
    return '<div class="prof-strip" style="background:#EAF7F0;border:1.5px solid #C8ECD8;border-radius:10px;padding:8px 10px;margin:0 0 8px;display:flex;flex-wrap:wrap;gap:6px;align-items:center">'
      +'<span style="font-size:12px;font-weight:700;color:#2E7D54;flex-basis:100%">🏦 本人がWebで振込先を登録しました（確認して取り込み）</span>'
      +list.map(function(e){ return '<button class="btn-ghost prof-import" data-profimport="'+attr(e.id)+'" style="padding:6px 12px;font-size:12px">'+esc(e.name||'（無名）')+' を取り込む</button>'; }).join('')
      +(list.length>1?'<button class="btn-ghost" data-profimportall="1" style="padding:6px 12px;font-size:12px;font-weight:700">全員まとめて取り込む</button>':'')
      +'</div>';
  }
  function importEmpProfile(eid){ var p=(state._empProfiles||{})[eid], e=state.employees.filter(function(x){return x.id===eid;})[0]; if(!p||!e) return false; applyEmpProfile(e,p.data); if(!state._profImported)state._profImported={}; state._profImported[eid]=true; return true; }
  /* ═══════════════════════════════════════════════════════════════════
     ★従業員マスタ7問（1人ずつ聞く）★  司さん 2026-08-16／指示役 2026-08-18
     ・★別ウィザードを作らない★＝この従業員マスタの画面そのものが対話。下の一覧と同じ値を見る。
     ・★後の質問が減る順★に聞く（生年月日→年齢で決まる物／申告書→甲乙／扶養→税額表の列）
     ・★機械が当てる物は聞かない★＝県(会社から継ぐ)・最賃・社保の加入判定・週所定・割増率
     ・★給料の決め方は「読んだ結果」を人が確認するまで確定しない★（勝手に決めない）
     ・★1問ごと保存★（emp.askOk に印。答えた時に生える＝既定の形は1バイトも変えない）
     ・★答えていない所は空欄のままマスタに出る★（後から埋められる）
     ★指示役の訂正（2026-08-18）を反映★
       甲/乙は「★扶養控除等申告書を出したか★」で決まる（扶養の人数では決まらない）。
       扶養の人数は「★税額表の列★」を決める物。だから ★2つ 別々に聞く★。
     ═══════════════════════════════════════════════════════════════════ */
  function PC(){ return (typeof window!=='undefined'&&window.PayrollCalc)||null; }
  function PP(){ return (typeof window!=='undefined'&&window.PayParse)||null; }
  function empAge(birthYmd, ym){
    var b=String(birthYmd||'').match(/^(\d{4})-(\d{2})-(\d{2})$/); if(!b) return null;
    var m=String(ym||state.month||'').match(/^(\d{4})-(\d{2})$/); if(!m) return null;
    var a=+m[1]-(+b[1]); if(+m[2]<+b[2]) a--;
    return a;
  }
  /* 生年月日から「年齢で決まる物」を当てる（★法定の判定は lib を呼ぶ★・ここでは文にするだけ） */
  function empAgeFacts(e){
    var pc=PC(); if(!pc) return [];
    var ym=state.month, out=[];
    var age=empAge(e.birthYmd, ym);
    if(age!=null) out.push({ t:age+'歳（'+ym+'の時点）' });
    if(pc.isKaigoTarget) out.push({ t:pc.isKaigoTarget(e.birthYmd,ym)?'介護保険を引きます（40〜64歳）':'介護保険は引きません（40歳未満か65歳以上）', src:'shakaihoken' });
    if(pc.isPensionTarget) out.push({ t:pc.isPensionTarget(e.birthYmd,ym)?'厚生年金を引きます':'厚生年金は引きません（70歳で資格喪失）', src:'shakaihoken' });
    if(pc.isHealthTarget) out.push({ t:pc.isHealthTarget(e.birthYmd,ym)?'健康保険を引きます':'健康保険は引きません（75歳から後期高齢者医療）', src:'shakaihoken' });
    if(pc.isMinor && pc.isMinor(e.birthYmd,ym)) out.push({ t:'18歳未満です（深夜の仕事と時間外に決まりがあります）' });
    return out;
  }
  /* 通勤の型（★マイカーは片道kmだけ聞いて 非課税限度は機械★） */
  var EMP_COMMUTE=[['none','なし'],['public','電車・バス'],['car','マイカー等']];

  /* いま聞いている人（居なければ「まだ確認していない人」を上から選ぶ） */
  function empAskTarget(){
    var list=state.employees||[];
    if(!list.length) return null;
    var cur=list.filter(function(e){ return e.id===state._empAskId; })[0];
    if(cur && !empAskDone(cur)) return cur;
    var next=list.filter(function(e){ return !empAskDone(e); })[0];
    return next||null;
  }
  function empAskDone(e){ var ok=e.askOk||{}; return EMP_ASK_Q(e).every(function(q){ return ok[q.key]; }); }

  function EMP_ASK_Q(e){
    return [
      { key:'name', q:'お名前は？', now:e.name||'',
        input:function(){ return '<input class="ask-in" data-eask="name" value="'+attr(e.name)+'" placeholder="山田 太郎">'; },
        answer:function(){ return e.name?{ text:'「'+esc(e.name)+'」さんですね。' }:null; } },

      { key:'birthYmd', q:'生年月日は？', sub:'',
        /* ★既定値のままは「まだ答えていない」扱い★＝他人の日付を「これでいいですか？」と出さない */
        now:(e.birthYmd && e.birthYmd!=='1980-05-15')?e.birthYmd:'',
        input:function(){ return '<input class="ask-in" data-eask="birthYmd" type="date" value="'+attr(e.birthYmd)+'">'; },
        answer:function(){
          if(!e.birthYmd) return null;
          var f=empAgeFacts(e); if(!f.length) return null;
          return { text:f.map(function(x){return x.t;}).join('／'), guessed:true, src:askSource('shakaihoken', shahoYearNow()) };   /* ★年を手で書かない（2026-09-12）★ */
        } },

      { key:'pay', q:'給料の決め方を そのまま書いてください', sub:'例「月給25万、残業は別」「時給1,200円」「日給12,000円＋歩合3%」',
        now:empPayNow(e),
        input:function(){
          var t=(state._empAskText&&state._empAskText[e.id])||'';
          return '<input class="ask-in" data-eask="payText" value="'+attr(t)+'" placeholder="月給 250,000円　通勤 10,000円">';
        },
        answer:function(){ return empPayAnswer(e); } },

      { key:'commute', q:'通勤は？', sub:'',
        now:empCommuteNow(e),
        input:function(){
          var h='<span class="ask-row">'+EMP_COMMUTE.map(function(c){
            return '<span class="ask-yn'+((e.commuteType||'public')===c[0]&&(c[0]!=='none'||!num(e.commute))?' on':'')+'" data-eask-ct="'+c[0]+'">'+c[1]+'</span>'; }).join('')+'</span>';
          if(e.commuteType==='car') h+='<span class="ask-row" style="margin-top:10px"><input class="ask-in ask-sm num" data-eask="commuteKm" inputmode="numeric" value="'+attr(e.commuteKm)+'" placeholder="片道 km"><i>km（片道）</i></span>';
          else if(e.commuteType==='public') h+='<span class="ask-row" style="margin-top:10px"><input class="ask-in ask-sm num" data-eask="commute" inputmode="numeric" value="'+attr(e.commute)+'" placeholder="10000"><i>円／月</i></span>';
          return h;
        },
        answer:function(){ return empCommuteAnswer(e); } },

      { key:'taxClass', q:'うちに「扶養控除等申告書」を出していますか？', sub:'出している＝甲欄／出していない＝乙欄',
        now:(e.taxClass==='ko'?'出している（甲）':(e.taxClass==='otsu'?'出していない（乙）':'')),
        input:function(){ return '<span class="ask-row">'
          +'<span class="ask-yn'+(e.taxClass==='ko'?' on':'')+'" data-eask-tc="ko">出している</span>'
          +'<span class="ask-yn'+(e.taxClass==='otsu'?' on':'')+'" data-eask-tc="otsu">出していない</span></span>'; },
        answer:function(){
          if(!e.taxClass) return null;
          return e.taxClass==='ko'
            ? { text:'所得税は 甲欄 で計算します（扶養の人数で列が決まります）。', guessed:true, src:askSource('shotokuzei_densan', densanYearNow()) }
            : { text:'所得税は 乙欄 で計算します（掛け持ちの方など。扶養の人数は使いません）。', guessed:true, src:askSource('shotokuzei_densan', densanYearNow()) };
        } },

      { key:'fuyou', q:'扶養は何人ですか？', sub:'16歳未満は数えません',
        now:(e.taxClass==='otsu')?'（乙なので使いません）':((e.fuyou===''||e.fuyou==null)?'':e.fuyou+'人'),
        input:function(){
          if(e.taxClass==='otsu') return '<div class="ask-note">乙欄なので この数は使いません。</div>';
          return '<span class="ask-row"><input class="ask-in ask-sm num" data-eask="fuyou" inputmode="numeric" value="'+attr(e.fuyou)+'" placeholder="0"><i>人</i></span>';
        },
        answer:function(){
          if(e.taxClass==='otsu') return { text:'乙欄なので 扶養の人数は使いません。' };
          if(e.fuyou===''||e.fuyou==null) return null;
          return { text:'税額表の '+num(e.fuyou)+'人の列 で引きます。' };
        } },

      { key:'bank', q:'振込先は？', sub:'',
        now:(e.bank?'登録あり':''),
        input:function(){ return '<span class="ask-row" style="margin-top:8px"><span class="ask-yn" data-eask-bank="later">あとで（本人に入れてもらう）</span></span>'; },
        answer:function(){ return null; } }
    ];
  }

  /* 給料の決め方 … 今の値を言葉にする（★読んだ結果を人が確認するまで確定しない★） */
  function empPayNow(e){
    if(!e.payType) return '';
    var v=e.payType+'：';
    if(e.payType==='時給') v+=(e.hourly?yen(e.hourly):'');
    else v+=(e.base?yen(e.base):'');
    return (e.base||e.hourly)?v:'';
  }
  function empPayAnswer(e){
    var t=(state._empAskText&&state._empAskText[e.id])||'';
    if(t.trim()){
      var pp=PP(); if(!pp) return null;
      var r=pp.parse(t);
      if(!r||!r.ok) return { text:'読み取れませんでした（'+esc(String(r&&r.unrecognized||t).slice(0,30))+'）。書き方を変えるか、「一覧」で直接 入れてください。' };
      /* ★読んだ結果を見せるだけ★。押されるまで emp には入れない（勝手に確定しない） */
      var prev={ payType:e.payType, base:e.base, hourly:e.hourly };
      var tmp=Object.assign({}, e, { payType:r.payType }, r.fields||{});
      var c=null; try{ c=compute(tmp); }catch(_e){ c=null; }
      /* ★キー名は実物を読んで確かめた★（total/deduct は無い＝NaN が出ていた・2026-08-18 実測で直した）
         shikyuTotal=総支給 ／ kojoTotal=控除の合計 ／ net=手取り */
      var money=(c&&isFinite(c.shikyuTotal)&&isFinite(c.net))
        ?('その月の実数で計算すると 総支給 '+yen(c.shikyuTotal)+'／控除 '+yen(num(c.kojoTotal))+'／手取り '+yen(c.net)+'')
        :'';
      return { text:'こう読みました → '+esc(r.summary||r.payType)+(money?'<br>'+money:'')+'<br><span class="ask-note">押すまで入れません</span>', pending:tmp };
    }
    if(!e.base && !e.hourly) return null;
    var c2=null; try{ c2=compute(e); }catch(_e){ c2=null; }
    return { text:empPayNow(e)+((c2&&isFinite(c2.shikyuTotal)&&isFinite(c2.net))?('／その月の実数は 総支給 '+yen(c2.shikyuTotal)+'・手取り '+yen(c2.net)):'') };
  }
  /* 通勤 … 今の値と、その場の返し（★マイカーの非課税限度は機械★） */
  function empCommuteNow(e){
    if(e.commuteType==='car') return e.commuteKm?('マイカー 片道'+e.commuteKm+'km'):'';
    if(num(e.commute)>0) return '電車・バス '+yen(e.commute)+'／月';
    return '';
  }
  function empCommuteAnswer(e){
    if(e.commuteType==='car'){
      if(!num(e.commuteKm)) return null;
      /* ★出典は「その値を作った所」が名乗る物を出す★（2026-08-18 指示役の指摘で直した）
         前は所得税の税額表(shotokuzei_densan)の出典を出していた＝★押すと出る根拠が嘘★だった。
         通勤の非課税限度は ★国税庁 No.2585★（lib が自分で持っている）。 */
      var info=PM().carCommuteNonTaxInfo(num(e.commuteKm), state.month);
      var t='片道'+num(e.commuteKm)+'km なら 月 '+yen(info.yen)+'まで所得税がかかりません（超えた分は課税）。';
      /* ★施行日より前の月に、黙って新しい表を当てない★ */
      if(info.notForThisMonth) t+='<br>'+state.month+'は この表（'+info.source.from+'〜）より前の月です。この月の限度額は分かりません（当時の表を持っていません）。';
      return { text:t, guessed:true, srcLib:info.source };
    }
    if(num(e.commute)>0) return { text:'電車・バスは 月 15万円まで 所得税がかかりません。' };
    if(e.commuteType==='none') return { text:'通勤手当は無しで計算します。' };
    return null;
  }

  function empAskCounts(e){
    var qs=EMP_ASK_Q(e), ok=e.askOk||{};
    var answered=0, guessed=0;
    qs.forEach(function(q){ if(ok[q.key]) answered++; var a=q.answer&&q.answer(); if(a&&a.guessed) guessed++; });
    /* 聞かずに機械が決めている物＝県(会社から継ぐ)・最賃・社保の加入判定・週所定・年間休日・割増率 */
    return { total:qs.length, answered:answered, guessed:guessed+EMP_FIXED.length,
             guessedList:askGuessList(qs, EMP_LBL, EMP_FIXED) };
  }

  function renderEmpAsk(){
    var host=$('#emp-ask-host'); if(!host) return;
    var list=state.employees||[];
    if(!list.length){
      host.innerHTML='<div class="ask-wrap"><div class="ask-q">まだ 人がいません</div>'
        +'<div class="ask-acts"><button class="ask-ok" data-eask-add="1">1人目を足す</button></div></div>';
      return;
    }
    var e=empAskTarget();
    if(!e){
      host.innerHTML='<div class="ask-done"><div class="ask-done-t">✓ '+list.length+'名 ぶん そろいました</div>'
        +'<div class="ask-acts"><button class="ask-ok" data-eask-add="1">もう1人 足す</button>'
        +'<span class="ask-again" data-eask-again="1">もう一度 確かめる</span></div></div>';
      return;
    }
    var qs=EMP_ASK_Q(e), ok=e.askOk||{}, idx=0;
    for(var i=0;i<qs.length;i++){ if(!ok[qs[i].key]){ idx=i; break; } }
    var q=qs[idx], a=q.answer&&q.answer(), editing=!!(state._empAskEdit&&state._empAskEdit[q.key]);
    var has=!!String(q.now||'').trim();
    var cnt=empAskCounts(e);
    var who=e.name||('（'+(list.indexOf(e)+1)+'人目）');
    var h='<div class="ask-wrap">'
      +'<div class="ask-prog">'+who+'　'+(idx+1)+'問目 / 全'+qs.length+'問</div>'
      +'<div class="ask-q">'+esc(q.q)+(q.sub?'<span class="ask-sub">'+esc(q.sub)+'</span>':'')+'</div>';
    if(has && !editing){
      h+='<div class="ask-now">'+esc(q.now)+'</div>'
        +askAnsHTML(a, q.key, 'data-eask-src')
        +'<div class="ask-acts"><button class="ask-ok" data-eask-ok="'+q.key+'">はい、これで</button>'
        +'<span class="ask-edit" data-eask-editk="'+q.key+'">ちがう（直す）</span></div>';
    }else{
      h+='<div class="ask-input">'+q.input()+'</div>'
        +askAnsHTML(a, q.key, 'data-eask-src')
        +'<div class="ask-acts"><button class="ask-ok" data-eask-ok="'+q.key+'"'+(a?'':' disabled')+'>'+(a?'これで進む':'入れてください')+'</button>'
        +(q.key==='bank'?'<span class="ask-edit" data-eask-ok="bank">あとでにする</span>':'')+'</div>';
    }
    h+='<div class="ask-foot">答えた '+cnt.answered+'問 / 全'+qs.length+'問　こちらで決めた '+askGuessText(cnt)+'</div></div>';
    host.innerHTML=h;
  }

  function empAskSourceHTML(key){
    var e=empAskTarget(); if(!e) return '';
    var q=EMP_ASK_Q(e).filter(function(x){return x.key===key;})[0]; if(!q) return '';
    var a=q.answer&&q.answer(); if(!a) return '';
    /* ★値を作った lib が自分で名乗る出典★（中央 statutory に kind が無い法定値はこちら） */
    if(a.srcLib) return '<div style="font-size:12.5px;line-height:1.7">'
      +'<div><b>出典</b><br>'+esc(a.srcLib.name)+'<br><a href="'+esc(a.srcLib.url)+'" target="_blank" rel="noopener">'+esc(a.srcLib.url)+'</a></div>'
      +'<div style="margin-top:8px"><b>いつからの表か</b> '+esc(a.srcLib.from)+'〜（'+a.srcLib.kubun+'区分）</div>'
      +'<div style="margin-top:4px"><b>確認した月</b> '+esc(a.srcLib.verified_at)+'</div></div>';
    if(a.src) return '<div style="font-size:12.5px;line-height:1.7">'
      +'<div><b>出典</b><br><a href="'+esc(a.src.url)+'" target="_blank" rel="noopener">'+esc(a.src.url)+'</a></div>'
      +'<div style="margin-top:8px"><b>確認した日</b> '+esc(a.src.at)+'</div>'
      +(a.src.note?'<div style="margin-top:8px;color:#3D6B53">'+esc(a.src.note)+'</div>':'')+'</div>';
    return '<div style="font-size:12.5px">入れていただいた値から出しています。</div>';
  }

  function empAskSave(){
    renderEmpMaster();
    renderEmpAsk();
    if(state.employees) renderInput();
    if(window.persistSave) persistSave();
  }

  function renderEmpMaster(){
    fillCompany();
    renderEmpAsk();
    var host=$('#emp-list'); if(!host) return;
    /* ★クラウドに つながらない 間は 人の 一覧を 出さない★（2026-10-14・指示役 (a)）
       前は 人の 読みだけ 落ちても 端末の 古い 写し（別の 端末で 消した 人が 居て 足した 人が 居ない）を 黙って 出して いた。
       月の 画面（:2656）と 同じ 顔＝「つながりませんでした・もう一度 読み込む」。読み込み中（machi）は 今の まま。 */
    if(soukoNG()){ host.innerHTML=soukoHTML(); return; }
    // 部署でグループ化（誰も部署無しなら見出し非表示）
    var anyDept=state.employees.some(function(e){return e.dept;});
    // 絞り込み: active=在籍中(非退職&通常) / leave=休暇中 / retired=退職者 / all=全員
    var filt=state.empFilter||'active';
    var cActive=state.employees.filter(function(e){return !e.retired&&!empOnLeave(e);}).length;
    var cLeave=state.employees.filter(function(e){return !e.retired&&empOnLeave(e);}).length;
    var cRet=state.employees.filter(function(e){return !!e.retired&&!kesitaKa(e);}).length;
    var kesitaIdx=[]; state.employees.forEach(function(e,i){ if(kesitaKa(e)) kesitaIdx.push(i); });
    var FILTERS=[['active','在籍中',cActive],['leave','休暇中',cLeave],['retired','退職者',cRet],['all','全員',state.employees.length-kesitaIdx.length]];
    var groups={}; var order=[];
    state.employees.forEach(function(e,i){ if(!empMatchesFilter(e)) return; var g=e.dept||'未分類'; if(!groups[g]){groups[g]=[];order.push(g);} groups[g].push(i); });
    /* ★都道府県：未選択は黄色（直す場所がここなので、ここに出す）。
       東京のままの人数は数えて出すだけ＝★勝手に書き換えない★（初期値のままかもしれない、を知らせる）。 */
    /* ★警告は 名前の付いた 箱に 入れる★（2026-09-03 穴②）
       前は 裸で 置いていた為、県を 直しても ★画面を 描き直すまで 警告が 出たまま★だった
       （実測＝空にした 直後は 0個・描き直すと 1個・直しても 1個のまま・もう一度 描き直して 0個）。
       ⇒★この箱だけ 描き直す★＝★開いていた 札を 閉じない・入力中の 場所を 飛ばさない★。 */
    var html='<div id="emp-warn">'+prefMissingWarn()+prefTokyoNote()+'</div>';
    html+='<div class="emp-filter">'+FILTERS.map(function(f){ return '<b class="ef-b'+(filt===f[0]?' on':'')+'" data-empfilter="'+f[0]+'">'+f[1]+'<span class="ef-n">'+f[2]+'</span></b>'; }).join('')+'</div>';
    html+=itemSuggestHTML(); // カスタム項目名の候補(過去に使った名前＋定番)
    html+=empProfileStripHTML();
    var pats=state.payPatterns||[];
    if(pats.length) html+='<div class="pat-strip"><span class="pat-strip-l">給与パターン</span>'+pats.map(function(p){ return '<span class="pat-chip">'+esc(p.name)+'<b class="pat-del" data-patdel="'+attr(p.id)+'">×</b></span>'; }).join('')+(cActive>=1?'<button class="btn-ghost pat-bulk" style="padding:5px 12px;font-size:12px;white-space:nowrap">選んで一括適用</button>':'')+'</div>';
    if(!order.length) html+='<p class="hint" style="margin:8px 2px">この絞り込みに該当する人はいません。</p>';
    order.forEach(function(g){
      if(anyDept) html+='<div class="grp-hd">'+esc(g)+'（'+groups[g].length+'名）</div>';
      groups[g].forEach(function(i){
        var e=state.employees[i], op=state.open[e.id];
        html+='<div class="mco'+(op?' open':'')+(e.retired?' mco-retired':'')+'" data-i="'+i+'">'
          +'<div class="mco-hd" data-toggle="'+i+'"><span class="mco-nm">'+esc(e.name||'（無名）')+'</span>'
            +'<span class="hd-chip'+(e.workStatus&&e.workStatus!=='normal'?' on':'')+'" data-goleave="'+i+'">'+(e.workStatus&&e.workStatus!=='normal'?esc(WS_LABEL(e.workStatus)):'休暇')+'</span>'
            +(e.retired?'<span class="hd-chip" style="color:#8a7a4e;border-color:#e6dcb0;cursor:default">退職済</span>':'')
            +'<span class="mco-sub">'+esc(e.payType)+(e.role?' / '+esc(e.role):'')+'</span>'
            +(visibleEmpIdx().length>1?'<span class="mco-ord"><button class="ord-b" data-moveup="'+i+'" title="上へ" aria-label="上へ移動">▲</button><button class="ord-b" data-movedn="'+i+'" title="下へ" aria-label="下へ移動">▼</button></span>':'')
            +'<span class="mco-cv">▾</span></div>'
          +(op?empCardBody(e,i):'')+'</div>';
      });
    });
    /* ★削除した人は 退職者の 一番下に 畳む★＝名前と 退職日と「戻す」だけ（カードは 出さない＝中から 完全な 削除を 押せない） */
    if(filt==='retired' && kesitaIdx.length){
      var kOp=!!state.open['__kesita'];
      html+='<div class="grp-hd" data-kesita-tgl="1" style="cursor:pointer">削除した人（法定の保存中）'+kesitaIdx.length+'名 <span class="mco-cv" style="transform:'+(kOp?'rotate(180deg)':'none')+'">▾</span></div>';
      if(kOp){
        html+='<p class="hint" style="margin:4px 2px 8px">確定した給与明細と賃金台帳は法律で保存するため残しています。</p>';
        kesitaIdx.forEach(function(i){ var e=state.employees[i];
          html+='<div class="mco mco-retired" data-kesita-i="'+i+'"><div class="mco-hd" style="cursor:default"><span class="mco-nm">'+esc(e.name||'（無名）')+'</span>'
            +'<span class="mco-sub">退職日 '+esc(e.taishokuYmd||'')+'</span>'
            +'<button class="btn-ghost" data-kesita-modosu="'+i+'" style="margin-left:auto;padding:6px 12px;white-space:nowrap">戻す</button></div></div>';
        });
      }
    }
    var _sy=window.scrollY; host.innerHTML=html; if(_sy) window.scrollTo(0,_sy); // 全再描画でスクロール位置が飛ぶのを防ぐ(H2)
    filterEmpSearch(); // 検索語があれば再描画後も絞り込みを維持(UX#9)
  }
  // 氏名検索(全競合が持つtable-stakes)。#emp-searchは静的なので再描画で焦点が飛ばない。カードを表示/非表示で絞る。
  function filterEmpSearch(){
    var inp=$('#emp-search'), host=$('#emp-list'); if(!inp||!host) return;
    var term=String(inp.value||'').trim().toLowerCase(); var cards=host.querySelectorAll('.mco'); var shown=0;
    cards.forEach(function(c){ var nm=((c.querySelector('.mco-nm')||{}).textContent||'').toLowerCase(); var hit=!term||nm.indexOf(term)>=0; c.style.display=hit?'':'none'; if(hit)shown++; });
    // 部署見出し(.grp-hd): 直後の可視カードが無ければ隠す
    host.querySelectorAll('.grp-hd').forEach(function(gh){ var any=false, n=gh.nextElementSibling; while(n && !n.classList.contains('grp-hd')){ if(n.classList.contains('mco')&&n.style.display!=='none'){any=true;break;} n=n.nextElementSibling; } gh.style.display=(term&&!any)?'none':''; });
    var cnt=$('#emp-search-count'); if(cnt) cnt.textContent=term?(shown+'名'):'';
  }

  /* ---------- 入力（自動計算） ---------- */
  /* ★★自動計算の 行＝打っても 変わらない 行★★（2026-09-20 司さん「1が ほれなら 注意文 出せや」）
     ★実測（払い方 6通り × 基本給／通勤 ＝ 12通り すべて）★
       打てる／字は 残る／★支給合計は 動かない★／★外を 押しても 戻らない★／
       ★画面を 出て 戻ると 社員マスタの 値に 戻る★
     ★因★ … `payroll-monthly.js` の `compute` 1行目 `syncCommute(e); syncBasePay(e, ctx);`
            ＝★計算の たび `e.shikyu` の /基本給/ と /通勤/ の 行を 作り直す★
     ★直すのは「黙って 捨てる」所★（捨てる事 自体では ない＝司さんの 決め）
     ★上書きされる 行は この 2つだけ★（`e.shikyu` を 書く 字は :102-103 と :194 の 2か所） */
  function jidouNoteId(e,g,ri){ return 'jn-'+g+'-'+ri+'-'+((e&&e.id)||'x'); }
  function jidouGyou(label){
    var L = String(label||'');
    if (/基本給/.test(L)) return 'base';
    if (/通勤/.test(L)) return 'commute';
    return null;
  }
  /* ★行き先は ★画面に 出て いる 字★で 名指しする★（2026-09-20 実物で 写した）
     ★道順を 当て推量で 書かない★＝「設定 ▸ 従業員」は ★間違い★／実物は ★「従業員マスタ」★
     ★行き先の 数★ … `syncBasePay` の `amt =` ★6か所★（休業中の 枝は 中で 2つ＝行き先 7通り）
       ⇒ ★見張り★ `kyuyo/tests/jidou-gyou.test.mjs` が 本数を 決め打つ（増えた日に 赤） */
  var JIDOU_MICHI = '〈設定 ▸ 従業員マスタ〉';
  function jidouNote(e, kind){
    if (kind === 'commute') {
      return 'ここに打っても 変わりません。'+JIDOU_MICHI+'の〈通勤手当〉で直してください。'
        + '（名前に「通勤」が入る行は すべて同じ扱いです）';
    }
    var atama = 'ここに打っても 変わりません。';
    if (e && e.workStatus && e.workStatus !== 'normal') {
      return atama + '休業中のため〈休暇中の支給額〉から計算されます。'
        + JIDOU_MICHI+'→〈詳細設定〉→〈在籍・勤務〉の〈休暇中の支給額〉で直してください。';
    }
    var pt = (e && e.payType) || '月給';
    if (pt === '時給') return atama + '〈時給単価〉×〈労働時間〉から計算されます。'+JIDOU_MICHI+'の〈時給単価〉で直してください。';
    if (pt === '日給') return atama + '〈日給額〉×〈出勤日数〉から計算されます。'+JIDOU_MICHI+'の〈日給額〉で直してください。';
    if (pt === '歩合') return atama + '〈歩合給額〉と〈保障給の時給〉から計算されます。'+JIDOU_MICHI+'で直してください。';
    if (pt === '役員') return atama + JIDOU_MICHI+'の〈役員報酬〉で直してください。';
    if (pt === 'カスタム') return atama + JIDOU_MICHI+'の〈決め方〉と〈固定給〉で直してください。';
    return atama + JIDOU_MICHI+'の〈基本給〉で直してください。';
  }
  function rowsHTML(g,arr,e){
    return arr.map(function(it,ri){
      var labelAuto=/通勤|出張|旅費|宿泊|日当/.test(it.label||'');
      // 支給行は非課税を“トグル”に(任意の手当を非課税にできる)。項目名で自動判定される通勤等はON固定(自動)
      var hz='';
      if(g==='shikyu'){
        // 非課税は名称一致(通勤/出張/旅費/宿泊/日当)なら既定ON・ただし外せる(課税の日当等に対応)。明示hikazei(true/false)があれば尊重。
        var isNT = (it.hikazei===true) || (it.hikazei==null && labelAuto);
        var ttl = labelAuto ? 'この名称は通常 非課税（外せます。課税の日当・出張手当ならチェックを外す）' : 'チェックで所得税の非課税にする(社保は対象)';
        hz = '<label class="row-hz" title="'+ttl+'" style="font-size:10px;color:'+(isNT?'#3D9E72':'#6E6E6E')+';font-weight:'+(isNT?'700':'400')+';white-space:nowrap;display:inline-flex;align-items:center;gap:2px"><input type="checkbox" class="ck" data-g="shikyu" data-ri="'+ri+'"'+(isNT?' checked':'')+'>非課税</label>';
        /* ★現物の印★（2026-09-03 指示役の裁定＝D-3-1）＝算定基礎届の ⑫「現物によるものの額」用。
           ★既定は 通貨★＝印を 付けない限り 今までどおり ⑪通貨に 入る（★今の 数字は 1円も 動かない★）。
           ★非課税の 印とは 別の 軸★＝社宅や 食事は 現物だが 課税の物も 在る（混ぜない）。 */
        var isGB = (it.genbutsu===true);
        hz += '<label class="row-gb" title="社宅・食事など 現物で 渡した物（算定基礎届の ⑫に 入ります／お金で 渡した物は 付けない）" style="font-size:10px;color:'+(isGB?'#7A5B00':'#6E6E6E')+';font-weight:'+(isGB?'700':'400')+';white-space:nowrap;display:inline-flex;align-items:center;gap:2px;margin-left:6px"><input type="checkbox" class="ck-gb" data-g="shikyu" data-ri="'+ri+'"'+(isGB?' checked':'')+'>現物</label>';
      }
      return '<div class="row it-row" style="display:flex;gap:6px;align-items:center;margin-bottom:5px"><input class="finput" data-g="'+g+'" data-ri="'+ri+'" data-f="label" value="'+attr(it.label)+'" style="flex:1.3" placeholder="項目"><input class="finput num"'+(g==='shikyu'&&jidouGyou(it.label)?' aria-describedby="'+jidouNoteId(e,g,ri)+'"':'')+' data-g="'+g+'" data-ri="'+ri+'" data-f="value" value="'+attr(it.value)+'" style="flex:1" placeholder="'+(g==='kintai'?'値':'金額')+'">'+hz+'<button class="b-del m-del" data-g="'+g+'" data-ri="'+ri+'" aria-label="この項目を削除">×</button></div>'
        + (g==='shikyu' && jidouGyou(it.label)
        /* ★★場所を 先に 空ける★★（2026-09-20）
           ★訳★ … 欄の下に 後から 足すと ★画面が 動く★（実測＝★35px 動いて 指の下から 逃げる★／app.js の
             「読み込み中は 押せる物を 出さない」の 注記と 同じ 型）。
           ⇒ ★空の まま 高さだけ 取って おく★＝★字が 出ても 1pxも 動かない★。
           ★消えない★＝toast に しない 訳（世の中の 調べ … ★消える 知らせは 見逃す／支援技術に 伝わらない★）。 */
        /* ★★支援技術にも 伝える★★（2026-09-20）
           ★自分で 引いた 訳に 答える★… 世の中の 調べで「消える 知らせは ★支援技術に 伝わらない★」を
             toast を やめる 訳に した。★なら インライン側が そこに 答えて いないと 片手落ち★。
           ★`role="status"` + `aria-live="polite"`★ … ★割り込まずに 読み上げる★
             （`alert`＝assertive は 打つ たび 割り込む＝煩い）
           ★`aria-describedby`★ … ★欄に 焦点が 来た 時にも 読み上げられる★＝★欄と 文を 結ぶ★
           ★この repo で aria-live / role=alert を 使うのは ★ここが 初めて★（実測 0件）★ */
        ? '<div class="row-note" id="'+jidouNoteId(e,g,ri)+'" data-note="'+g+':'+ri+'"'
          + ' role="status" aria-live="polite"'
          + ' style="min-height:15px;font-size:10.5px;line-height:1.35;'
          + 'color:#8A5A00;margin:-2px 0 5px 2px"></div>'
        : '');
    }).join('');
  }
  function fmtH(min){ var h=min/60; return (Math.round(h*100)/100)+'h'; }
  function wiResHTML(e){
    var w=e._wari||{total:0,unit:0,lines:[]};
    if(!(w.total>0)) return '<div class="wi-res wi-zero">割増賃金 —</div>';
    var u=Math.round(w.unit).toLocaleString('ja-JP');
    var bk=(w.lines||[]).map(function(l){ var lu=(l.unit!=null)?Math.round(l.unit).toLocaleString('ja-JP'):u; return '<div class="wi-bk">'+esc(l.label)+'：¥'+lu+' × '+l.rate+' × '+fmtH(l.minutes)+' ＝ <b>'+yen(l.amount)+'</b></div>'; }).join('');
    var sub=w.split?'固定側と歩合側は単価が異なるため分けて計算':'1時間単価 ¥'+u;
    return '<div class="wi-res">割増賃金 <b>'+yen(w.total)+'</b><span class="wi-sub">'+sub+'</span><div class="wi-bkw">'+bk+'</div></div>';
  }
  function warimashiInputHTML(e){
    compute(e); var w=e.warimashi||{}, mode=w.mode||'easy';
    if(e.payType==='歩合'||e.payType==='カスタム'){ // 出来高払の上乗せ(残業/深夜+25%・法定休日+35%)=かんたん3枠。カスタムは固定側=通常割増+歩合側=上乗せを自動分解
      var durc=function(key,lab,sub){ return '<div class="wi-row"><span class="wi-l">'+lab+'<small>'+sub+'</small></span><span class="dur">'
        +'<input class="wi-f" data-wk="'+key+'H" inputmode="numeric" placeholder="0" value="'+attr(w[key+'H'])+'"><i>時間</i>'
        +'<input class="wi-f" data-wk="'+key+'M" inputmode="numeric" placeholder="0" value="'+attr(w[key+'M'])+'"><i>分</i></span></div>'; };
      return '<div class="grp"><div class="grp-h">割増<span class="help-i" data-help="warimashi">💡</span></div>'
        +durc('ot','残業した時間','＋25%')+durc('night','深夜の時間','夜22時〜朝5時＋25%')+durc('holiday','休日に出た時間','法定休日＋35%')
        +ceilWarn(e)+'<div class="wi-limitw">'+laborLimitWarn(e)+'</div><div class="wi-resw">'+wiResHTML(e)+'</div></div>'; }
    var seg='<div class="wi-seg"><b class="wi-mode'+(mode==='easy'?' on':'')+'" data-wm="easy">かんたん</b><b class="wi-mode'+(mode==='detail'?' on':'')+'" data-wm="detail">詳細（区分・検算）</b></div>';
    var body='';
    if(mode==='easy'){
      var dur=function(key,lab,sub){ return '<div class="wi-row"><span class="wi-l">'+lab+'<small>'+sub+'</small></span><span class="dur">'
        +'<input class="wi-f" data-wk="'+key+'H" inputmode="numeric" placeholder="0" value="'+attr(w[key+'H'])+'"><i>時間</i>'
        +'<input class="wi-f" data-wk="'+key+'M" inputmode="numeric" placeholder="0" value="'+attr(w[key+'M'])+'"><i>分</i></span></div>'; };
      body=dur('ot','残業した時間','ふつうの残業')+dur('night','深夜の時間','夜22時〜朝5時')+dur('holiday','休日に出た時間','法定休日の出勤');
    } else {
      var d=w.detail||{};
      body=Warimashi.DETAIL.map(function(dd){ var key=dd[0], o=d[key]||{}; return '<div class="wi-row"><span class="wi-l">'+dd[1]+'<small>'+Math.round(Warimashi.RATE[dd[2]]*100)+'%</small></span><span class="dur">'
        +'<input class="wi-df" data-wd="'+key+'" data-dp="h" inputmode="numeric" placeholder="0" value="'+attr(o.h)+'"><i>時間</i>'
        +'<input class="wi-df" data-wd="'+key+'" data-dp="m" inputmode="numeric" placeholder="0" value="'+attr(o.m)+'"><i>分</i></span></div>'; }).join('')
        +'<div class="wi-note2">残業のうち深夜は「時間外×深夜」、休日の深夜は「法定休日×深夜」に入れてください（重複は区分で表現）。</div>';
    }
    var co=state.company||{}; var mh=(e.minashiH!=null&&e.minashiH!=='')?e.minashiH:co.minashiH; var minashiH=num(mh);
    var minashiNote=minashiH>0?'<div class="wi-note2">⚠ みなし <b>'+minashiH+'時間</b>を除いて計算中。固定残業代の金額は基本給/手当に含めて</div>':'';
    return '<div class="grp"><div class="grp-h">割増（残業・深夜・休日）<span class="help-i" data-help="warimashi">💡</span></div>'
      +seg+body+minashiNote+ceilWarn(e)+'<div class="wi-limitw">'+laborLimitWarn(e)+'</div><div class="wi-resw">'+wiResHTML(e)+'</div></div>';
  }
  function calcBoxHTML(e){
    var r=compute(e);
    var lines=r.kojo.map(function(k){return '<div class="calc-line"><span>'+esc(k.label)+'</span><span class="v">'+yen(k.value)+'</span></div>';}).join('');
    var _yt=PW().yomenaiText?PW().yomenaiText(yomenaiOf(e)):'';   /* ★㉔ 読めない金額＝カードの 中にも（打つ たびに refreshCard で 描き直る）★ */
    return (_yt?'<div class="cr-warn" role="status" style="margin:0 0 8px">⚠ '+_yt+'</div>':'')+'<div class="calc-box"><div class="ch">自動計算（法定控除＋差引）標準報酬 '+yen(r.hyojun)+(r.netNegative?' ⚠差引マイナス':'')+'</div>'
      +'<div class="calc-line"><span>支給合計</span><span class="v">'+yen(r.shikyuTotal)+'</span></div>'+lines
      +'<div class="calc-line tot"><span>控除合計</span><span class="v">'+yen(r.kojoTotal)+'</span></div>'
      +'<div class="calc-line net tot"><span>差引支給額</span><span class="v">'+yen(r.net)+'</span></div></div>';
  }
  // 勤怠内の「労働時間」行（残業と同じ ◯時間◯分 の2枠で統一）
  function workedRowHTML(e,i){
    return '<div class="wi-row"><span class="wi-l">労働時間</span><span class="dur">'
      +'<input class="wi-df wk-f" data-wkf="workedH" data-i="'+i+'" inputmode="numeric" placeholder="0" value="'+attr(e.workedH)+'"><i>時間</i>'
      +'<input class="wi-df wk-f" data-wkf="workedM" data-i="'+i+'" inputmode="numeric" placeholder="0" value="'+attr(e.workedM)+'"><i>分</i></span></div>';
  }
  // 基本給の「自動計算」ノートだけを返す(入力欄と分離=refreshCardで焦点を飛ばさず更新)
  function basePayNoteOnly(e){
    if(e.workStatus&&e.workStatus!=='normal'&&(e.payType==='時給'||e.payType==='日給'||e.payType==='歩合'||e.payType==='カスタム')){ // ★休業中＝計算は 休暇中の 支給額（部分月の 産育休は 基本給 満額→欠勤控除）＝同じ basePayAmt から 出す（2026-11-06）
      return '<div class="hint" style="margin:-4px 2px 8px;color:#3D6B53">基本給（自動）＝ 休業中のため〈休暇中の支給額〉 ＝ <b>'+yen(PM().basePayAmt(e,ctxOf()))+'</b>（〈詳細設定〉→〈在籍・勤務〉で直す）</div>'; }
    if(e.payType==='時給'){ var hrs=workedMin(e)/60;
      return '<div class="hint" style="margin:-4px 2px 8px;color:#3D6B53">基本給（自動）＝ 時給 '+fmtN(e.hourly)+'円 × 労働時間 '+(Math.round(hrs*100)/100)+'h ＝ <b>'+yen(PM().jikyuBase(e))+'</b></div>'; }
    if(e.payType==='日給'){ var d=effShukkin(e); var dd=((state.company.ruleOn||{}).daikyu&&state.company.daikyuDeduct&&kintaiVal(e,/代休取得/)>0);
      return '<div class="hint" style="margin:-4px 2px 8px;color:#3D6B53">基本給（自動）＝ 日給 '+fmtN(e.base)+'円 × 出勤日数 '+d+'日'+(dd?'（代休控除後）':'')+' ＝ <b>'+yen(PM().nikkyuBase(e,ctxOf()))+'</b></div>'; }
    if(e.payType==='歩合'){ var wm=workedMin(e); var gp=window.Warimashi?Warimashi.guaranteePay(e.hourlyGuarantee,wm):Math.round(Math.round(num(e.hourlyGuarantee)*wm/60*1e6)/1e6); var ca=num(e.commissionAmt); var useG=gp>ca; var gh=Math.round(wm/60*100)/100;
      return '<div class="hint" style="margin:4px 2px 8px;color:'+(useG?'#92500A':'#3D6B53')+'">基本給（自動）＝ '+(useG?'保障給 <b>'+yen(gp)+'</b>（時給'+fmtN(e.hourlyGuarantee)+'円×'+gh+'h）を適用':'歩合実績 <b>'+yen(ca)+'</b>を適用')+(useG?'（歩合がこれを下回るため労基27条の保障給）':'（保障給'+yen(gp)+'円より高い）')+'</div>'; }
    if(e.payType==='カスタム'){ var prc=payRuleResult(e); var spc=ensurePayRule(e); var ch=prc&&prc.chosen, isMax=(spc.variable&&spc.variable.mode==='max'), hasVar=(spc.variable&&spc.variable.mode!=='none');
      return '<div class="hint" style="margin:4px 2px 8px;color:#3D6B53">基本給（自動）＝ '+(num(spc.fixed)>0?'固定 '+yen(num(spc.fixed))+(hasVar?' ＋ ':''):'')+((hasVar&&ch)?(isMax?'高い方 ':'')+'「'+esc(ch.label)+'」'+yen(ch.value)+' を採用':'')+' ＝ <b>'+yen(prc?prc.base:0)+'</b></div>'; }
    return '';
  }
  function basePayInputHTML(e,i){
    if(e.payType==='時給'||e.payType==='日給') return '<div class="basepay-note">'+basePayNoteOnly(e)+'</div>';
    if(e.payType==='歩合'){
      return '<div class="grp"><div class="grp-h">歩合給（出来高）</div>'
        +'<label class="ic-f ic-f2"><span>歩合給額<small>円</small></span><input class="finput num cm-f ic-in" data-cmf="commissionAmt" inputmode="numeric" placeholder="0" value="'+attr(fmtN(e.commissionAmt))+'"></label>'
        +'<div class="basepay-note">'+basePayNoteOnly(e)+'</div>'
        +'</div>'; }
    if(e.payType==='カスタム'){ var spc=ensurePayRule(e); var prts=(spc.variable&&spc.variable.parts)||[];
      var hasCom=prts.some(function(p){return p.type==='commission';}), hasRate=prts.some(function(p){return p.type==='rate'||p.type==='tiered';}), hasPiece=prts.some(function(p){return p.type==='piece';});
      var hh='<div class="grp"><div class="grp-h">給与（カスタム）</div>';
      if(hasCom) hh+='<label class="ic-f ic-f2"><span>歩合額<small>円</small></span><input class="finput num cm-f ic-in" data-cmf="commissionAmt" inputmode="numeric" placeholder="0" value="'+attr(fmtN(e.commissionAmt))+'"></label>';
      if(hasPiece) hh+='<label class="ic-f ic-f2"><span>当月の件数<small>件</small></span><input class="finput num cm-f ic-in" data-cmf="pieceCount" inputmode="numeric" placeholder="0" value="'+attr(fmtN(e.pieceCount))+'"></label>';
      if(hasRate) hh+='<label class="ic-f ic-f2"><span>当月の売上<small>円</small></span><input class="finput num cm-f ic-in" data-cmf="salesAmt" inputmode="numeric" placeholder="0" value="'+attr(fmtN(e.salesAmt))+'"></label>';
      hh+='<div class="basepay-note">'+basePayNoteOnly(e)+'</div>';
      hh+='</div>';
      return hh; }
    return '<div class="basepay-note"></div>';
  }
  // 標準勤怠(出勤/欠勤/有給)。毎月の入力を展開不要で全員ぶん見せるため上段に常時表示する
  var KIN_STD=[['出勤日数',/出勤/],['欠勤日数',/欠勤/],['有給取得',/有給/]];
  function ensureKintai(e){ if(!e.kintai)e.kintai=[]; KIN_STD.forEach(function(s){ if(!e.kintai.some(function(k){return s[1].test(k.label||'');})) e.kintai.push({label:s[0],value:''}); });
    if((state.company.ruleOn||{}).daikyu){ [['代休取得',/代休取得/],['振替休日',/振替休日/]].forEach(function(s){ if(!e.kintai.some(function(k){return s[1].test(k.label||'');})) e.kintai.push({label:s[0],value:''}); }); } }
  // 代休・振替休日の入力(会社の決まりで有効時のみ・詳細側)
  function daikyuInputHTML(e){ if(!((state.company.ruleOn||{}).daikyu)) return '';
    function cell(lab,re){ var idx=kinIdx(e,re); var v=idx>=0?e.kintai[idx].value:''; return '<label class="ic-f"><span>'+lab+'(日)</span><input class="finput num ic-in" data-g="kintai" data-ri="'+idx+'" data-f="value" inputmode="numeric" value="'+attr(v)+'"></label>'; }
    var dd=state.company.daikyuDeduct;
    return '<div class="grp"><div class="grp-h">代休・振替休日</div>'
      +'<div class="ic-kin">'+cell('代休取得',/代休取得/)+cell('振替休日',/振替休日/)+'</div>'
      +'<div class="wi-note2">'+(dd?'代休取得は出勤から引く':'代休取得は記録のみ')+'</div></div>'; }
  function kinIdx(e,re){ var a=e.kintai||[]; for(var i=0;i<a.length;i++){ if(re.test(a[i].label||'')) return i; } return -1; }
  // 常時表示のコンパクト勤怠(出勤/欠勤/有給+労働時間)。✕なし・数値右揃え。1人ずつ展開せず全員ぶん一画面で入れられる
  function compactKinHTML(e){
    function cell(lab,re){ var idx=kinIdx(e,re); var v=idx>=0?e.kintai[idx].value:''; return '<label class="ic-f"><span>'+lab+'</span><input class="finput num ic-in" data-g="kintai" data-ri="'+idx+'" data-f="value" inputmode="numeric" value="'+attr(v)+'"></label>'; }
    var work='<label class="ic-f ic-f2"><span>労働(時:分)</span><span class="ic-hm"><input class="wk-f ic-in" data-wkf="workedH" inputmode="numeric" placeholder="0" value="'+attr(e.workedH)+'"><i>:</i><input class="wk-f ic-in" data-wkf="workedM" inputmode="numeric" placeholder="0" value="'+attr(e.workedM)+'"></span></label>';
    return '<div class="ic-kin">'+cell('出勤',/出勤/)+cell('欠勤',/欠勤/)+cell('有給',/有給/)+work+'</div>';
  }
  // 標準勤怠以外の勤怠行を“真のindex”で(詳細側・✕/＋で自由編集)
  function otherKinRows(e){
    return (e.kintai||[]).map(function(it,ri){
      if(/出勤|欠勤|有給|代休取得|振替休日/.test(it.label||'')) return '';
      return '<div class="row it-row" style="display:flex;gap:6px;align-items:center;margin-bottom:5px"><input class="finput" data-g="kintai" data-ri="'+ri+'" data-f="label" value="'+attr(it.label)+'" style="flex:1.3" placeholder="項目"><input class="finput num" data-g="kintai" data-ri="'+ri+'" data-f="value" value="'+attr(it.value)+'" style="flex:1" placeholder="値"><button class="b-del m-del" data-g="kintai" data-ri="'+ri+'" aria-label="この勤怠項目を削除">×</button></div>';
    }).join('');
  }
  // 前月比/差分: 先月の保存値(pay_payslips)と今月の計算(手取り)を比較
  function prevYmOf(ym){ ym=String(ym||'2026-06'); var y=+ym.slice(0,4),m=+ym.slice(5,7)-1; if(m<1){m=12;y--;} return y+'-'+('0'+m).slice(-2); }
  function loadPrev(){ if(!(window.Store&&Store.getPayslipsByYm)) return; var pm=prevYmOf(state.month); if(state._prevYm===pm) return; state._prevYm=pm;
    Store.getPayslipsByYm(pm,pm).then(function(rows){ var m={}; (rows||[]).forEach(function(r){ if(r&&r.data&&r.data.kind!=='bonus'&&r.data.net!=null) m[r.employee_id]=num(r.data.net); }); state._prev=m; // 前月比は月次のみ(賞与除外)
      if($('#scr-input')&&$('#scr-input').classList.contains('active')) renderInput();
      if($('#scr-list')&&$('#scr-list').classList.contains('active')) renderListView(); }).catch(function(){});
  }
  // 36協定の複数月/年チェック用に、直近11ヶ月の残業(otMin/holidayMin)を履歴から読む。当月はlive(warimashiMins)で合成。
  function loadOtHistory(){ if(!(window.Store&&Store.getPayslipsByYm)) return; var ym=state.month; if(state._otHistYm===ym) return; state._otHistYm=ym; state._otHistErr=false;
    var from=ymAddLocal(ym,-11), to=ymAddLocal(ym,-1); if(!from||!to) return;
    Store.getPayslipsByYm(from,to).then(function(rows){ var m={};
      (rows||[]).forEach(function(r){ if(r&&r.data&&r.data.kind!=='bonus'&&r.data.work){ (m[r.employee_id]=m[r.employee_id]||[]).push({ ym:String(r.ym), otMin:num(r.data.work.otMin), holidayMin:num(r.data.work.holidayMin) }); } });
      Object.keys(m).forEach(function(k){ m[k].sort(function(a,b){ return a.ym<b.ym?-1:1; }); });
      state._otHist=m; state._otHistErr=false;
      if($('#scr-input')&&$('#scr-input').classList.contains('active')) renderInput();
      if($('#scr-list')&&$('#scr-list').classList.contains('active')) renderListView(); })
      /* ★過去の残業履歴が 読めなかった事を 黙らない（赤で止めない・2026-10-08 ダイコメ横断(a)3）★
         ＝空だと 36協定の 複数月/年の 上限チェックが 発火せず「問題なし」に 見える＝「読めません」を 画面に出す。
         ★_otHistYm は ym のまま 保つ（null に戻さない）★＝この catch は renderInput を 呼ぶが、
         renderInput は loadOtHistory を 再度 呼ぶので、ym を 戻すと ★失敗→再描画→再失敗★の 無限ループになる
         （otHistory は renderInput が 呼ぶので 戻せない）。
         ＝同じ月では 再読込しない。再確認は「通信が戻ってから 開き直す」(state が 新しくなり ym 未設定で 読み直す)。 */
      .catch(function(){ state._otHistErr=true;
        if($('#scr-input')&&$('#scr-input').classList.contains('active')) renderInput();
        if($('#scr-list')&&$('#scr-list').classList.contains('active')) renderListView(); }); // 表/一覧ビューもロード後に再描画(F2)
  }
  function diffBadge(e,r){ var pv=state._prev||{}; if(!(e.id in pv)) return ''; var d=r.net-pv[e.id]; if(d===0) return ''; var cls=d>0?'up':'dn'; var t=d>0?'▲+'+fmtN(d):'▼'+fmtN(-d); return '<span class="diffb '+cls+'" title="前月比('+state._prevYm+')">'+t+'</span>'; }
  // ── 確認(未入力)ハイブリッド: 自動の前月比＋手動の確認✓・変動なしは自動済扱い ──
  function empConfirmed(e){ var c=state.confirmed&&state.confirmed[state.month]; return !!(c&&c[e.id]); }
  function empAutoOk(e,r){ var pv=state._prev||{}; return (e.id in pv) && (r.net-pv[e.id])===0; } // 前月あり且つ変動なし=自動済扱い
  function empNeedsReview(e,r){ return !empConfirmed(e) && !empAutoOk(e,r); }      // 変化あり/新規 かつ 未確認
  function reviewCounts(){ var done=0,total=0; state.employees.forEach(function(e){ if(!isActiveInMonth(e,state.month))return; total++; var r=compute(e); if(empConfirmed(e)||empAutoOk(e,r))done++; }); return {done:done,total:total,need:total-done}; }
  /* ★★確定を 外した 人の 控え★★（2026-10-12・指示役＝確定の 扱いは 変えず 失敗を 言うだけ）
     外すと その人の 明細は confirmed:false で 送られる。落ちると クラウドには confirmed:true の 古い 行が 残り、
     賃金台帳・年末調整が 数え続ける＝★お金の 数★。下書きの 保存と 見分ける 為に「確定から 外した 人」だけ 控える。
     'machi'＝送る 待ち／'ochi'＝落ちた（帯で 言う）。送りが 通ったら 消す。もう一度 確定したら 消す。 */
  var _hazushi = {};
  var _hazushiBan = {};   /* ★取り消しの 番号★（端末の 中だけ）＝外すたびに 1つ 上げる。控えを 消すのは「その 取り消しの 後に 積んだ 下書き」が 届いた 時だけ（HAZURE-1） */
  /* ★取り消しの 帯を 見分ける 目印は ここ 1つ★（taiketsu 10-12＝字で 4か所に 分かれて いると 言い回しを 変えた 時に 割れる） */
  var HAZUSHI_MEJIRUSHI = '確定の 取り消し';
  /* ★控えは 端末にも 書く★（taiketsu 10-12 B＝メモリだけだと 開き直した 時に 黙り、その月は 二度と 送られない） */
  var HAZUSHI_KEY = 'payslip_hazushi_v1';
  function _hazushiKaku(){ try{ localStorage.setItem(HAZUSHI_KEY, JSON.stringify(_hazushi)); }catch(e){ console.error('★確定の 取り消しの 控えを 端末に 書けません★', e); } }
  function _hazushiYomu(){ try{ var o=JSON.parse(localStorage.getItem(HAZUSHI_KEY)||'null'); if(o && typeof o==='object'){ for(var k in o){ if(o[k]==='ochi') _hazushi[k]='ochi'; else if(o[k]==='machi'||o[k]==='fumei') _hazushi[k]='fumei';   /* ★送る 途中で 閉じた 物＝届いたか 分からない★（taiketsu 10-12【2】） */ } } }catch(e){ console.error('★確定の 取り消しの 控えを 読めません★', e); } }
  /* ★明細の 保存の 約束（最後の 1本）★＝月の 取り消しの 札が 明細の 結果を 待つ 為（taiketsu 10-12） */
  var _saigoSlipP = null;
  var _saigoZgP = null;   /* ★在籍外の 人の 確定を 外す 約束（最後の 束）★ */
  /* ★名簿を 読む 前は「名簿に 居ない」で 片付けない★＝開いた 直後は 名簿が まだ 無い（片付けると 控えを 全部 消す・試験㉝で 踏んだ） */
  var _hazushiMeiboOk = false;
  /* ★この ページで 倉庫の 会社を もう 採ったか★（2026-11-14 会社設定の 上書き）＝1回目は 倉庫の 会社を 採る・2回目からは 手元の 直しを reconcile に 任せる。口が 替われば _stateShokiNi で 戻す */
  var _kaishaYonda = false;
  /* ★持ち主の 居ない 控えを 片付ける★（taiketsu 10-12）＝人を 消した／もう一度 確定に 戻った 人の 控えは 二度と 送られず、帯が 消えなく なる */
  function _hazushiSoji(){ for(var k in _hazushi){ var p=k.split('|'), ym=p[0], id=p.slice(1).join('|');
    var iru=!_hazushiMeiboOk || (state.employees||[]).some(function(e){ return e && e.id===id; });
    var kakutei=!!(state.confirmed && state.confirmed[ym] && state.confirmed[ym][id]);
    if(!iru || kakutei){ delete _hazushi[k]; _hazushiKaku(); } } }
  function _hazushiOchiN(){ _hazushiSoji(); var n=0; for(var k in _hazushi){ if(_hazushi[k]==='ochi'||_hazushi[k]==='fumei') n++; } return n; }
  function _ymJi(ym){ var m=/^(\d{4})-(\d{2})$/.exec(String(ym||'')); return m ? (m[1]+'年'+(+m[2])+'月') : String(ym||''); }
  /* ★月を 名指しする★（taiketsu 10-12）＝送るのは 開いて いる 月だけ。別の 月に 居る 間に「次の 保存で 送り直します」と 言うと 嘘になる */
  function _hazushiJi(){ var n=0, tsuki=[], fumei=0; for(var k in _hazushi){ if(_hazushi[k]!=='ochi' && _hazushi[k]!=='fumei') continue; n++; if(_hazushi[k]==='fumei') fumei++; var p=k.split('|'); var j=_ymJi(p[0]); if(tsuki.indexOf(j)<0) tsuki.push(j);
      /* ★その月に 在籍して いない 人も 自動で 確定だけを 外しに 行く（_hazushiZaisekiGai・司さん 10-12）＝言い分けは 要らない★ */
      }
    /* ★どの 月に 居ても 通る 1文★＋★閉じないで★（控えは 開き直すと 消える＝閉じると 誰も 送り直さない・taiketsu 10-12） */
    return '⚠ '+n+'名分の '+HAZUSHI_MEJIRUSHI+'（'+tsuki.join('・')+'）を '+(fumei===n ? 'クラウドに 保存できたか 確かめられて いません（賃金台帳・年末調整に まだ 確定のまま 入って いる かも しれません）。' : 'クラウドに 保存できていません（賃金台帳・年末調整には まだ 確定のまま 入っています）。')+'通信が 戻ったら、月を '+tsuki.join('・')+' に して 画面を 1回 押すと 送り直します。それまで この画面を 閉じないでください'
      ; }
  /* ★帯は 前の 字を 消さずに 後ろへ 足す★（taiketsu 10-12）＝「閉じないで」（印が 書けない）や「別の端末で 更新」を 上書きすると 前からの 守りが 消える。
     消す 時も 取り消しの 部分だけを 外す。★札でなく 帯★＝月の 取り消しは 後から「Web明細から 下げました」の 札を 出す（札は 1枚を 上書き＝取り合う） */
  var HAZUSHI_KUGIRI='　／　';
  function _hazushiObi(){
    var el=document.getElementById('save-alert'); var ima=(el && !el.hidden) ? (el.textContent||'') : '';
    var moto=ima.split(HAZUSHI_KUGIRI)[0]; if(moto.indexOf(HAZUSHI_MEJIRUSHI)>=0) moto='';
    var n=_hazushiOchiN(); var t=n>0 ? (moto ? moto+HAZUSHI_KUGIRI+_hazushiJi() : _hazushiJi()) : moto;
    var st=document.getElementById('save-status');
    if(t){ if(st) st.textContent=t; hozonFuda('ng', t); } else { if(st && (st.textContent||'').indexOf(HAZUSHI_MEJIRUSHI)>=0) st.textContent=''; hozonFuda('ok',''); }
  }
  var _zgIchu = {};   /* ★送って いる 途中★（同じ 人を 重ねて 送らない） */
  var _zgYasumi = {}; /* ★ログインして いない 時は 60秒 休む★（taiketsu 10-12＝保存の たびに 倉庫へ 問い合わせ 続けた） */
  /* ★約束の 束を 返す★（taiketsu 10-12【A】＝月の 取り消しの 札が これを 待たず、緑の 札の 後に 帯が「保存できていません」と 逆を 言った） */
  function _hazushiZaisekiGai(){
    var _ps=[];
    if(!(window.Store && Store.unconfirmPayslip)) return Promise.resolve();
    for(var k in _hazushi){ (function(k){
      /* ★送って いる 途中の 人も 束に 入れる★（taiketsu 10-12【C】＝外して いたので、月の 取り消しの 札が 待たずに 緑に なった） */
      var p=k.split('|'), ym=p[0], id=p.slice(1).join('|');
      var em=(state.employees||[]).filter(function(e){ return e && e.id===id; })[0];
      if(!em || isActiveInMonth(em, ym)) return;   /* 在籍の 人は 毎回の 保存が 送る／★名簿に 居ない 人の 古い 約束は 待たない★ */
      if(_zgIchu[k]){ _ps.push(_zgIchu[k]); return; } if(_zgYasumi[k] && (Date.now()-_zgYasumi[k]) < 60000) return;
      var _p;
      try{ _p = Store.unconfirmPayslip(ym, id); }catch(e){ _p = Promise.reject(e); }   /* ★その場で 投げても 途中の 印を 残さない★ */
      _p = Promise.resolve(_p).then(function(){ delete _zgIchu[k]; _hazushiTodoita(ym, id); })
        .catch(function(err){ delete _zgIchu[k]; if(err && err.noUser) _zgYasumi[k]=Date.now(); _hazushiOchita(ym, id, err); });
      _zgIchu[k]=_p; _ps.push(_p);
    })(k); }
    return Promise.all(_ps);
  }
  function _hazushiOchita(ym, id, err){
    if(err && err.noUser) return;                  /* ★ログインして いない 時は 言わない★（saveFailed と 同じ 決め） */
    var k=ym+'|'+id; if(!_hazushi[k]) return;      /* ★確定から 外した 人 だけ★＝一度も 確定して いない 下書きは 言わない */
    _hazushi[k]='ochi'; _hazushiKaku(); _hazushiObi();
  }
  function _hazushiTodoita(ym, id){
    var k=ym+'|'+id; if(!_hazushi[k]) return;
    var ochiteita=(_hazushi[k]==='ochi'||_hazushi[k]==='fumei'); delete _hazushi[k]; _hazushiKaku();
    if(ochiteita) _hazushiObi();
  }
  function setConfirm(id,on){ if(!state.confirmed[state.month])state.confirmed[state.month]={};
    var _hk=state.month+'|'+id;
    if(on){ state.confirmed[state.month][id]=true; if(_hazushi[_hk]){ delete _hazushi[_hk]; _hazushiKaku(); } }
    else { if(state.confirmed[state.month][id]){ _hazushi[_hk]='machi'; _hazushiBan[_hk]=(_hazushiBan[_hk]||0)+1; _hazushiKaku(); } delete state.confirmed[state.month][id]; } }
  /* ★この月が「確定済」か＝従業員に見せてよい状態か。ここ1か所だけで決める。
     入力画面のバッジ（下書き／確定済）と「Web明細で公開」の可否が食い違わないようにするため。
     ★「前月と同じだから自動で確認済み扱い」(empAutoOk)は入れない★
       ＝人が「今月を確定」を押していない月は下書き。押していない物を押した事にしない。 */
  function monthFixedInfo(){
    var act=state.employees.filter(function(e){ return isActiveInMonth(e,state.month); });
    var need=act.filter(function(e){ return !empConfirmed(e); });
    return { total:act.length, need:need.length, fixed:(act.length>0 && need.length===0) };
  }
  /* ★その人が「確定した月」の一覧（削除してよいかの判断に使う・純関数）★
     確定＝賃金台帳と年末調整の集計対象。1件でもあれば削除させない。 */
  function confirmedMonthsOf(emp){
    var id=emp&&emp.id; if(!id) return [];
    var c=state.confirmed||{}; var out=[];
    for(var ym in c){ if(Object.prototype.hasOwnProperty.call(c,ym) && c[ym] && c[ym][id]) out.push(ym); }
    return out.sort();
  }
  function toast(msg){ try{ var t=document.getElementById('app-toast'); if(!t){ t=document.createElement('div'); t.id='app-toast'; t.style.cssText='position:fixed;left:50%;bottom:88px;transform:translateX(-50%);'+'max-width:calc(100vw - 32px);width:max-content;box-sizing:border-box;'+'white-space:normal;overflow-wrap:anywhere;line-height:1.6;text-align:center;'+'background:#2E7D54;color:#fff;padding:10px 18px;border-radius:10px;font-size:13px;font-weight:700;'+'box-shadow:0 4px 16px rgba(0,0,0,.22);z-index:9999;opacity:0;transition:opacity .25s;pointer-events:none'; document.body.appendChild(t); } t.textContent=msg; t.style.opacity='1'; clearTimeout(t._h); t._h=setTimeout(function(){ t.style.opacity='0'; },2200); }catch(e){} }
  /* ★保存できなかった人を まとめて1回だけ言う★（2026-08-21）
     前は try{...}catch(_e){} で囲むだけ＝★約束の失敗は捕まらない★ので、
     ★台帳にも年調にも入っていないのに「確定しました」と出ていた★。
     人ごとに言うと うるさいので、数えて 少し待ってから1回だけ言う。 */
  /* ★★2026-09-28＝★札を 1枚に まとめる ための 口★★（指示役1・★押して 測った★）
     ★踏んだ 穴★ … `toast()` は ★`#app-toast` ★1枚★に 上書き★＝★後の 札が 前を 黙って 消す★。
       「今月を確定」で 保存が 落ちても ★紙は 画面の 値から 作る ので 成功する★ ので、
       ★緑「今月を確定しました（従業員のWeb明細に公開）」★ と
       ★赤「N名分を保存できませんでした」★ の ★2つが 争って いました★。
     ★実測（`kyuyo/tests/kakutei-fuda.test.mjs`／本物の app.js を jsdom で 押す）★
       公開 ★40ms★ … 緑 548ms → 赤 1004ms  ⇒ 赤が 残る（★客は 気づける★）
       公開 ★500ms★ … 緑 982ms ★のみ★      ⇒ ★★赤が 1枚も 出ない★★（★訳は 未測定★）
       公開 ★900ms★ … 赤 958ms → 緑 1356ms ⇒ ★★緑が 赤を 消した★★
       ⇒ ★★＝3通りの うち ★2通りで 客は 何も 知れません★★
     ★直し方★ … ★呼ぶ 側が 待って ★1枚の 文★に まとめる★。
       ⇒ その間 `saveFailed` は ★数えるだけ／札は 出さない★（`_saveFailDamaru`）。
       ⇒ ★`.catch(saveFailed)` の 3か所は ★1文字も 変えて いません★★
         （`silent-catch` と `publish-fail-ui` の 門を 緩めない＝★呼び出しと 同じ 文の まま★） */
  var _saveFailKei = 0;      /* ★戻らない 合計★＝呼ぶ 側が 前後の 差で 落ちた 人数を 知る */
  var _saveFailDamaru = 0;   /* ★>0 の 間は 札を 出さない（数えるだけ）★ */
  var _saveFailN = 0, _saveFailT = null;
  function saveFailed(err){
    /* ★ログインしていない 時は 言わない★（2026-10-12 taiketsu）＝persistSave の no-user（未ログイン＝クラウド対象外）と 同じ 決め。
       言うと ログイン画面の 上に「保存できませんでした」が 出る（札 9999 ＞ 入口 400）。store.js が noUser の 印を 付けて 投げる */
    if(err && err.noUser) return;
    /* ★読めない 間は 書かなかった★（2026-10-14）＝帯（load-failed）が もう 言って いる＝重ねて「保存できませんでした」を 出さない */
    if(err && err.yomenai){ _saveFailKei++; return; }   /* ★数えは する★（確定の 札の「但し N名分は…」が 黙らない・taiketsu 10-14） */
    _saveFailN++; _saveFailKei++;
    if(_saveFailDamaru > 0){ _saveFailN = 0; clearTimeout(_saveFailT); return; }   /* ★呼ぶ 側が まとめて 言う★ */
    clearTimeout(_saveFailT);
    _saveFailT = setTimeout(function(){
      toast(_saveFailN + '名分を保存できませんでした（台帳・年末調整に入っていません）。もう一度 確定してください。');
      _saveFailN = 0;
    }, 400);
  }

  // アプリ内モーダル(native alert/confirm/promptの置換)。Promiseで解決=非同期。DOMは動的生成(HTML変更不要)。
  //  uiAlert→Promise<true> / uiConfirm→Promise<bool> / uiPrompt→Promise<string|null(キャンセル)>
  function uiModal(opts){
    return new Promise(function(resolve){
      var ov=document.createElement('div'); ov.className='ui-modal-ov';
      var card=document.createElement('div'); card.className='ui-modal-card'; card.setAttribute('role','dialog');
      if(opts.title){ var t=document.createElement('div'); t.className='ui-modal-t'; t.textContent=opts.title; card.appendChild(t); }
      if(opts.msg){ var b=document.createElement('div'); b.className='ui-modal-b'; b.textContent=opts.msg; card.appendChild(b); }
      if(opts.html){ var hb=document.createElement('div'); hb.className='ui-modal-b'; hb.innerHTML=opts.html; card.appendChild(hb); if(opts.onRender) try{ opts.onRender(hb, function(v){ close(v); }); }catch(_){} }
      var inp=null;
      if(opts.input){ inp=document.createElement('input'); inp.type='text'; inp.className='ui-modal-in finput'; inp.value=opts.input.def||''; if(opts.input.placeholder)inp.placeholder=opts.input.placeholder; card.appendChild(inp); }
      var bw=document.createElement('div'); bw.className='ui-modal-btns';
      (opts.buttons||[{label:'OK',val:true,primary:true}]).forEach(function(bt){ var el=document.createElement('button'); el.className='ui-modal-btn'+(bt.primary?' primary':''); el.textContent=bt.label; el.addEventListener('click',function(){ close(bt.val); }); bw.appendChild(el); });
      card.appendChild(bw);
      function close(v){ if(ov.parentNode)ov.parentNode.removeChild(ov); document.removeEventListener('keydown',onKey); resolve(opts.input?(v?(inp.value):null):v); }
      function onKey(e){ if(e.key==='Escape'){ close(opts.input?false:false); } else if(e.key==='Enter'&&opts.input){ close(true); } }
      ov.addEventListener('click',function(e){ if(e.target===ov) close(opts.input?false:false); });
      document.addEventListener('keydown',onKey);
      ov.appendChild(card); document.body.appendChild(ov);
      if(inp) setTimeout(function(){ try{ inp.focus(); inp.select(); }catch(_){} },30);
    });
  }
  function uiAlert(msg,title){ return uiModal({title:title||'お知らせ', msg:msg, buttons:[{label:'OK',val:true,primary:true}]}); }
  function uiConfirm(msg,title){ return uiModal({title:title||'確認', msg:msg, buttons:[{label:'キャンセル',val:false},{label:'OK',val:true,primary:true}]}); }
  // 勤続年数(入社日〜退職日・1年未満切上)。片方欠けたら0。
  function kinzokuYears(joinYmd, retireYmd){
    var pa=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(joinYmd||'')), pb=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(retireYmd||''));
    if(!pa||!pb) return 0;
    var da=new Date(+pa[1],+pa[2]-1,+pa[3]), db=new Date(+pb[1],+pb[2]-1,+pb[3]); if(db<da) return 0;
    var y=db.getFullYear()-da.getFullYear(); var anniv=new Date(da.getFullYear()+y,da.getMonth(),da.getDate());
    if(anniv>db) y--; // まだ応当日前=満年数-1
    var full=new Date(da.getFullYear()+y,da.getMonth(),da.getDate());
    return (full.getTime()===db.getTime())? y : y+1; // 1日でも端数あれば切上
  }
  // 退職金(退職所得)の源泉徴収 計算モーダル。★月次給与とは別系統(分離課税)★
  function openTaishokuCalc(emp){
    var TS=(typeof TaishokuShotoku!=='undefined')?TaishokuShotoku:(window&&window.TaishokuShotoku);
    if(!TS){ uiAlert('退職所得モジュールが読み込まれていません'); return; }
    var nm=(emp&&emp.name)||'', jymd=(emp&&emp.joinYmd)||'', tymd=(emp&&emp.taishokuYmd)||'';
    var html=''
      +'<div class="ri-note" style="margin:0 0 10px">退職所得・分離課税。金額は毎月の入力欄に入れない</div>'
      +'<div class="frow"><div class="flabel">氏名<span class="hint2">任意</span></div><input class="finput" id="ts-nm" value="'+attr(nm)+'"></div>'
      +'<div class="frow"><div class="flabel">退職金の額<span class="hint2">円</span></div><input class="finput num" id="ts-gross" inputmode="numeric" placeholder="例 20000000" value=""></div>'
      +'<div class="frow2"><div class="frow"><div class="flabel">入社日</div><input class="finput" id="ts-join" type="date" value="'+attr(jymd)+'"></div>'
      +'<div class="frow"><div class="flabel">退職日</div><input class="finput" id="ts-ret" type="date" value="'+attr(tymd)+'"></div></div>'
      +'<div class="nw-row"><div class="nw-q">「退職所得の受給に関する申告書」を提出していますか？<div class="nw-help">申告書なし＝20.42%</div></div><div class="nw-in">'+ynPill('tsyn','report',true)+'</div></div>'
      +'<div class="nw-row"><div class="nw-q">役員等で勤続5年以下ですか？<div class="nw-help">はい＝1/2課税なし</div></div><div class="nw-in">'+ynPill('tsyn','officer',false)+'</div></div>'
      +'<div class="nw-row"><div class="nw-q">勤続5年以下の一般従業員ですか？（短期退職手当等）<div class="nw-help">はい＝300万円超は1/2なし</div></div><div class="nw-in">'+ynPill('tsyn','short',false)+'</div></div>'
      +'<div id="ts-result" style="margin-top:10px"></div>';
    uiModal({ title:'退職金の税金（退職所得の源泉徴収）', html:html, buttons:[{label:'閉じる',val:true,primary:true}],
      onRender:function(host){
        function ynState(key){ var p=host.querySelector('[data-tsyn="'+key+'"][data-v="1"]'); return !!(p && /\bon\b/.test(p.className)); } // はい=data-v1のpillがon
        function upd(){
          var gross=num(host.querySelector('#ts-gross').value);
          var years=kinzokuYears(host.querySelector('#ts-join').value, host.querySelector('#ts-ret').value);
          var opts={ noReport:!ynState('report'), officer:ynState('officer'), shortTerm:ynState('short') };
          var r=TS.compute(Object.assign({gross:gross,years:years},opts));
          var el=host.querySelector('#ts-result');
          if(!gross||!years){ el.innerHTML='<div class="hint" style="color:#92500A">退職金の額と入社日・退職日を入れてください。</div>'; return; }
          el.innerHTML='<div class="calc-wrap"><div class="calc-box">'
            +'<div class="calc-line"><span>勤続年数（1年未満切上）</span><span class="v">'+years+'年</span></div>'
            +'<div class="calc-line"><span>退職所得控除</span><span class="v">'+yen(r.kojo)+'</span></div>'
            +'<div class="calc-line"><span>課税退職所得金額</span><span class="v">'+yen(r.kazei)+'</span></div>'
            +'<div class="calc-line"><span>所得税（復興特別所得税込）</span><span class="v">'+yen(r.incomeTax)+'</span></div>'
            +'<div class="calc-line"><span>住民税（分離・10%）</span><span class="v">'+yen(r.residentTax)+'</span></div>'
            +'<div class="calc-line net tot"><span>差引 手取り</span><span class="v">'+yen(r.net)+'</span></div>'
            +'</div>'+(opts.noReport?'<div class="hint" style="margin-top:6px">※申告書未提出＝退職金×20.42%（住民税は別途分離）。</div>':(opts.officer||opts.short)?'<div class="hint" style="margin-top:6px">※1/2課税の制限を適用。</div>':'')+'</div>';
        }
        Array.prototype.forEach.call(host.querySelectorAll('input'), function(i){ i.addEventListener('input',upd); i.addEventListener('change',upd); });
        // はい/いいえピルのクリック: 同じkeyの2つのpillのon切替→再計算
        host.addEventListener('click',function(ev){ var b=ev.target.closest('[data-tsyn]'); if(!b)return; var key=b.dataset.tsyn, v=b.dataset.v==='1';
          Array.prototype.forEach.call(host.querySelectorAll('[data-tsyn="'+key+'"]'), function(p){ p.classList.toggle('on',(p.dataset.v==='1')===v); }); upd(); });
        upd();
      }
    });
  }
  function uiPrompt(label,def,placeholder){ return uiModal({title:label, input:{def:def||'',placeholder:placeholder||''}, buttons:[{label:'キャンセル',val:false},{label:'OK',val:true,primary:true}]}); }
  function prorateNote(e){ return PW().prorateNote(e); }
  // ── 勤怠CSV取込(他社勤怠/Excel→当月の給与入力へ。打刻は作らない) ──
  function findEmpForKintai(row){
    var emps=state.employees.filter(function(e){ return isActiveInMonth(e,state.month); });
    if(row.no){ var byNo=emps.filter(function(e){ return String(e.no||'').trim()!=='' && String(e.no).trim()===String(row.no).trim(); })[0]; if(byNo) return byNo; }
    var nm=String(row.name||'').replace(/\s|　/g,''); if(!nm) return null;
    return emps.filter(function(e){ return String(e.name||'').replace(/\s|　/g,'')===nm; })[0]||null;
  }
  function setKintaiVal(e, re, label, v){ if(v==null) return; var k=e.kintai||(e.kintai=[]); var it=null; for(var i=0;i<k.length;i++){ if(re.test(k[i].label||'')){ it=k[i]; break; } } if(it) it.value=String(v); else k.push({label:label,value:String(v)}); }
  function applyKintaiRows(rows){
    var applied=[], unmatched=[];
    rows.forEach(function(row){ var e=findEmpForKintai(row); if(!e){ unmatched.push(row.name); return; }
      setKintaiVal(e,/出勤/,'出勤日数',row.shukkin); setKintaiVal(e,/欠勤/,'欠勤日数',row.kekkin); setKintaiVal(e,/有給|有休/,'有給取得',row.yukyu);
      if(row.workedMin!=null){ e.workedH=String(Math.floor(row.workedMin/60)); e.workedM=String(row.workedMin%60); }
      /* ★60時間超・休日深夜が来た時は「くわしく」に入れる★（指示役の宿題 2026-08-23）
         かんたん(easy)には ★その2つの置き場が無い★。easy のまま入れると
         ★法定50%割増（60時間超）が付かない★／★休日深夜が どこにも入らない★。
         ⇒ どちらかが来たら mode='detail' にして 来た物だけ入れる（来ていない物は 触らない）。 */
      if(row.over60Min!=null || row.holidayNightMin!=null || row.otNightMin!=null || row.over60NightMin!=null){
        e.warimashi=e.warimashi||{}; e.warimashi.mode='detail';
        var d=e.warimashi.detail=e.warimashi.detail||{};
        var putD=function(k,min){ if(min==null) return; d[k]={ h:String(Math.floor(min/60)), m:String(min%60) }; };
        putD('ot',row.otMin); putD('night',row.nightMin); putD('holiday',row.holidayMin);
        putD('over60',row.over60Min); putD('holidayNight',row.holidayNightMin);
        putD('otNight',row.otNightMin); putD('over60Night',row.over60NightMin);
      } else if(row.otMin!=null||row.nightMin!=null||row.holidayMin!=null){ e.warimashi=e.warimashi||{}; e.warimashi.mode='easy';
        if(row.otMin!=null){ e.warimashi.otH=String(Math.floor(row.otMin/60)); e.warimashi.otM=String(row.otMin%60); }
        if(row.nightMin!=null){ e.warimashi.nightH=String(Math.floor(row.nightMin/60)); e.warimashi.nightM=String(row.nightMin%60); }
        if(row.holidayMin!=null){ e.warimashi.holidayH=String(Math.floor(row.holidayMin/60)); e.warimashi.holidayM=String(row.holidayMin%60); }
      }
      applied.push(e.name);
    });
    return { applied:applied, unmatched:unmatched };
  }
  function importKintaiCsv(text){
    if(typeof KintaiCsv==='undefined'){ uiAlert('CSVモジュールが読み込まれていません'); return; }
    var r=KintaiCsv.parse(text);
    if(r.warnings.length){ uiAlert('取り込めません:\n'+r.warnings.join('\n')); return; }
    if(!r.rows.length){ uiAlert('データ行がありません。'); return; }
    var matched=0, unmatched=[]; r.rows.forEach(function(row){ if(findEmpForKintai(row)) matched++; else unmatched.push(row.name); });
    var FN={shukkin:'出勤日数',kekkin:'欠勤日数',yukyu:'有給',worked:'労働時間',ot:'残業',night:'深夜',holiday:'休日',
            over60:'時間外60時間超',holidayNight:'休日深夜',otNight:'時間外深夜',over60Night:'時間外60時間超の深夜'};
    var cols=r.recognized.filter(function(f){ return f!=='name'&&f!=='no'; }).map(function(f){ return FN[f]||f; }).join('・')||'(なし)';
    /* ★読まなかった列を 黙って捨てない★（列名が変わった/増えた時に 気づけるようにする） */
    var extra=(r.skipped&&r.skipped.length?'\n読まなかった列: '+r.skipped.join('・'):'')
      +(r.duplicated&&r.duplicated.length?'\n⚠ 同じ意味の列が2つ以上あります（先に出てきた列だけ読みます）: '+r.duplicated.join('・'):'')
      /* ★直せない欠けは 客に伝える（黙って混ぜない）★（指示役 2026-08-24）
         見出しが「深夜」だけの時、それが ★休日の深夜を含むかは 言葉からは分からない★。
         含んでいると 休日深夜(60%)が 深夜(25%)として入る＝★払い足りない★。
         ★中身は読めない＝こちらでは直せない★ので、★その会社に分けてもらう★ために1行 出す。 */
      +((r.map&&r.map.night!=null&&r.map.holidayNight==null)
        ? '\n※「深夜」に 休日の深夜が入っているかは、この表からは分かりません。'
          +'休日に深夜がある会社は「休日深夜」を分けた列で出してください'
          +'（分けないと 休日深夜が 深夜として計算されます）。' : '');
    var msg='勤怠CSVを取り込みます（対象月 '+state.month+'）。\n\n認識した項目: '+cols+extra+'\n反映される人: '+matched+'名'
      +(unmatched.length?'\n⚠ 未一致（氏名が従業員と不一致）: '+unmatched.slice(0,10).join('・')+(unmatched.length>10?' 他':''):'')
      +'\n\nこの内容で反映しますか？（反映後も各自 手修正できます）';
    if(matched===0){ uiAlert('一致する従業員がいません。CSVの氏名と従業員マスタの氏名を合わせてください。\n未一致: '+unmatched.join('・')); return; }
    uiConfirm(msg).then(function(ok){ if(!ok) return;
      var ap=applyKintaiRows(r.rows);
      renderInput(); persistSaveDebounced();
      if(ap.unmatched.length) toast('未一致 '+ap.unmatched.length+'名');
    });
  }

  // ── 他ソフトから一括移行(CSV/Excel→従業員マスタ＋先月突合。1ファイルで全員) ──
  function prevYmOf(ym){ var p=String(ym||'').split('-'); var y=+p[0]||new Date().getFullYear(), m=(+p[1]||1)-1; if(m<1){ m=12; y--; } return y+'-'+('0'+m).slice(-2); }
  function migYen(x){ var n=Number(x); return isNaN(n)?'—':('¥'+n.toLocaleString('ja-JP')); }
  // 県名→コード。★部分一致は禁止(京都→東京の誤変換を防ぐ)★ 完全一致→「都道府県」を落とした正規化名の完全一致→無ければ空。
  function prefToCode(nm){ nm=String(nm||'').replace(/\s|　/g,''); if(!nm) return ''; var S=(typeof SHH==='function')?SHH():null; var K=(S&&S.KENKO_RITSU)||{};
    var norm=function(x){ return String(x||'').replace(/[都道府県]$/,''); }; var exact='', nmatch='';
    Object.keys(K).forEach(function(c){ var n=K[c]&&K[c].name; if(!n) return; if(n===nm) exact=c; else if(norm(n)===norm(nm)) nmatch=c; });
    return exact||nmatch||''; }
  // ★捏造禁止★ defEmp(サンプル山田太郎)の実データを継承しない。移行で写像する項目は一旦空にし、CSVにある分だけ入れる(空欄=要入力)。
  function buildEmpFromRow(row){
    var e=defEmp(row.name);
    e.no=''; e.birthYmd=''; e.base=''; e.hourly=''; e.commute=''; e.residentTax=''; e.fuyou=''; e.pref=''; e.shikyu=[];
    if(row.no) e.no=String(row.no);
    if(row.birthYmd) e.birthYmd=row.birthYmd;
    if(row.fuyou!=='') e.fuyou=row.fuyou;
    if(row.hourly!=='') e.hourly=row.hourly;
    if(row.base!=='') e.base=row.base;
    if(row.commute!=='') e.commute=row.commute;
    if(row.residentTax!=='') e.residentTax=row.residentTax;
    if(row.pref){ var pc=prefToCode(row.pref); if(pc) e.pref=pc; } // 完全一致した県だけ設定(勝手に埋めない)
    if(row.shikyu && row.shikyu.length) e.shikyu=row.shikyu.map(function(s){ return { label:s.label, value:String(s.value) }; });
    return e;
  }
  function importMigration(r){
    if(!(window.MigrateMap)){ uiAlert('移行モジュールが読み込まれていません'); return; }
    if(!r){ uiAlert('ファイルを読み取れませんでした。'); return; }
    if(r.warnings && r.warnings.length){ uiAlert('取り込めません:\n'+r.warnings.join('\n')); return; }
    if(!r.rows.length){ uiAlert('データ行が見つかりません。1行目に見出し（氏名・基本給 等）が必要です。'); return; }
    var TAGJP={ name:'氏名', no:'従業員番号', birth:'生年月日', fuyou:'扶養', pref:'都道府県', hourly:'時給', base:'基本給', commute:'通勤手当', residentTax:'住民税', prevGross:'先月総支給', prevNet:'先月差引', prevDeductTotal:'先月控除計', prevHealth:'健保', prevKaigo:'介護', prevPension:'厚年', prevEmploy:'雇用', prevTax:'所得税' };
    var recog=[]; (r.headers||[]).forEach(function(h,i){ var tag=r.mapping&&r.mapping.tags[i]; if(tag==='allowance') recog.push(h+'→手当'); else if(tag&&TAGJP[tag]) recog.push(h+'→'+TAGJP[tag]); });
    var withPrev=r.rows.filter(function(x){ return x.prev && x.prev.net!==''; }).length;
    var msg='他ソフトのデータを一括取込します（'+r.rows.length+'名）。\n\n【自動で読み取った列】\n'+(recog.join('\n')||'(自動判定できた列がありません。見出しをご確認ください)')
      +'\n\n先月の金額（差引）がある人: '+withPrev+'名'
      +'\n\nこの内容で取り込みますか？（取込後も各自 手修正できます。氏名が既存と重複しても追加します）';
    uiConfirm(msg,'他ソフトから移行').then(function(okc){ if(!okc) return;
      var s=applyMigrationRows(r.rows);
      persistSaveDebounced();
      showScreen('scr-settings'); var eb=$('#set-seg .seg-b[data-set="emp"]'); if(eb)eb.click(); renderEmpMaster();
      var res='移行しました：'+s.added+'名を従業員マスタに追加。';
      if(s.match+s.mismatch+s.needInput>0){ res+='\n\n先月突合 ＝ 一致 '+s.match+'名'+(s.mismatch?('・要確認 '+s.mismatch+'名'):'')+(s.needInput?('・要入力 '+s.needInput+'名'):''); }
      if(s.needInput) res+='\n※「要入力」＝突合には 生年月日・都道府県・住民税 が必要です（先月の金額は取り込み済み。各カードで入力すると突合できます）。';
      if(s.mmList.length) res+='\n\n【要確認（先月と再計算が不一致）】\n'+s.mmList.join('\n')+'\n※住民税・都道府県（健保率）・社保の設定を各カードで合わせると一致します。';
      uiAlert(res,'移行の結果');
    });
  }
  // 適用ロジック(モーダル非依存=統合テストから直接呼べる)。取込＋先月突合＋履歴保存を行い集計を返す。
  function applyMigrationRows(rows){
    var prevYm=prevYmOf(state.month), added=0, match=0, mismatch=0, needInput=0, mmList=[];
    (rows||[]).forEach(function(row){
      var e=buildEmpFromRow(row); state.employees.push(e); added++;
      if(row.prev && row.prev.net!==''){
        var theirNet=num(row.prev.net);
        // ★突合は再計算に必要な実データ(生年月日・都道府県・住民税)が揃った時だけ。既定値での偽の再計算はしない★
        var canReconcile = e.birthYmd!=='' && e.pref!=='' && e.residentTax!=='';
        if(canReconcile){
          var ourNet=null, sm=state.month; state.month=prevYm;
          try{ ourNet=compute(e).net; } catch(_){ ourNet=null; } finally { state.month=sm; }
          if(ourNet!=null && ourNet===theirNet) match++;
          else { mismatch++; if(mmList.length<8) mmList.push(e.name+'（先月 '+migYen(theirNet)+' / 再計算 '+(ourNet==null?'—':migYen(ourNet))+'）'); }
        } else { needInput++; }
        // 先月履歴(相手の数字をfaithfulに)。凍結も立て、後続の自動保存で消えないよう守る。
        try{ if(window.Store&&Store.savePayslip){
          Store.savePayslip(prevYm, e.id, { name:e.name, net:theirNet, shikyuTotal:num(row.prev.gross), kojoTotal:num(row.prev.kojoTotal), shikyu:e.shikyu.map(function(s){ return { label:s.label, value:String(s.value) }; }), kojo:(row.prev.kojo||[]).map(function(k){ return { label:k.label, value:num(k.value) }; }), confirmed:true, migrated:true }, 'monthly')
            .catch(saveFailed);      /* ★約束の失敗は ここでしか捕まらない★ */
          state.confirmed=state.confirmed||{}; (state.confirmed[prevYm]=state.confirmed[prevYm]||{})[e.id]=true;
        } }catch(_){ }
      }
    });
    return { added:added, match:match, mismatch:mismatch, needInput:needInput, mmList:mmList, prevYm:prevYm };
  }
  // ★台帳の行数(月ごと)。★ボタンを出すかは 行数を見てから決める★(指示役の裁定 2026-08-22)。
  //   number = 数えられた ／ null = 読めなかった ／ undefined = まだ数えていない
  //   ★undefined も null も「出さない」★＝「読めない＝在る」にしない・先に描いて後で消さない。
  //   ★問い合わせは 月ごとに最大2回★(1回目が読めなかった時だけ もう1回)。行は読まない(head:true)。
  var _ledgerN={}, _ledgerTries={}, _ledgerBusy={};
  function ledgerRowCount(ym){
    ym=String(ym||''); if(!ym) return undefined;
    if(typeof _ledgerN[ym]==='number') return _ledgerN[ym];      // 数えてある
    if(_ledgerBusy[ym]) return undefined;                        // 数えている最中＝★まだ出さない★
    if((_ledgerTries[ym]||0)>=2) return null;                    // 2回とも読めなかった＝分からない
    if(!(window.Store && Store.countLedger)) return undefined;   // 数える口が無い＝出さない
    var rng=monthYmdRange(ym); if(!rng) return undefined;
    _ledgerTries[ym]=(_ledgerTries[ym]||0)+1; _ledgerBusy[ym]=true;
    Store.countLedger(rng.from, rng.to).then(function(r){
      _ledgerBusy[ym]=false;
      _ledgerN[ym]=(r&&typeof r.count==='number')?r.count:null;
      // ★見ている画面に あとから 差し込まない★（2026-09-05 tests/oseru-ka.mjs で 実測）
      //   前は ここで renderInput() を 呼んで 札を 生やしていた。
      //   ★実測★＝札が 出た 瞬間に「今月を確定」が ★129px 下に 逃げた★（幅375／幅412で 102px）。
      //     ＝ダイコメが 直した 型と 同じ（あちらは 赤バーで 42px・
      //       司さん「警告のせいで ボタン押せんとか ないようにしろやぼけ」）。
      //   ★巻き上げて 相殺する 手は 捨てた★＝下は 止まるが ★上の「月次給与/賞与」が 129px 逃げた★（実測）。
      //     ＝上に 生えた 物は 何かを 必ず 動かす。
      //   ★直し方★＝★数え終わってから 描く★。ここでは ★数だけ しまう★。
      //     札は 次に この画面を 描く時に 出る。それが 遅れないよう
      //     ★月が 決まった その時に 数え始める★（下の warmLedger）＝ふつうは 初回の 描画に 間に合う。
      //   ★機能は 1つも 減らしていない★（札も ボタンも そのまま）。
    }).catch(function(){ _ledgerBusy[ym]=false; _ledgerN[ym]=null; }); /* ★読めない＝出さない(在る事にしない)★ */
    return undefined;
  }
  /* ★月が 決まった その時に 数え始める★（2026-09-05）
     ＝入力画面を 開いた 時には もう 答えが 在る＝★あとから 生えてこない★。
     ★2回まで しか 数えない★のは ledgerRowCount の中（ここは 引き金だけ）。 */
  function warmLedger(){ if(window.Store && Store.countLedger) ledgerRowCount(state.month); }

  // ★K4: 台帳(Exallyで毎日入れた記録)から当月ぶんを取り込むバナー。クラウド接続時のみ表示。
  function ledgerImportBanner(){
    if(!(window.SUPA && window.Store && Store.getLedger)) return ''; // オフライン(ローカルのみ)は台帳が無いので出さない
    var _n=ledgerRowCount(state.month); /*★行数を見る★*/
    /* ★画面を 開いた その時の 決めに 従う★＝同じ 訪問の 間に あとから 生えない
       （生えると 下の 物が 動く＝指の 下から 逃げる）。次に 開いた 時に 決め直す。
       ★数える 呼び出しの 後に 置く★＝数え直しの 仕組み（2回まで）を 止めない。 */
    if(state._ledgerLock==='nashi') return '';
    /* ★2回とも読めなかった時だけ 1行だけ出す★（指示役の裁定 2026-08-22）
       理由＝★台帳を持っている会社が 黙って二度打ちに戻る★（読めないだけなのに 機能が消える）。
       ★ボタンは出さない（押せない物を見せない）／出口は1つ／理由と次の手を書く★ */
    if(_n===null) return '<div class="cal-box" style="background:#F7F7F5;border:1px solid #E2E2DC;border-radius:12px;padding:10px 12px;margin-bottom:12px"><div style="font-size:11.5px;color:#333333">台帳を読み込めませんでした。この画面を開き直すと もう一度 読みに行きます。</div></div>'; /*★行数を見る★*/
    // 0件・まだ数えていない → ★見出しもボタンも説明文も出さない★
    if(!(typeof _n==='number' && _n>=1)){ if(state._ledgerLock===undefined) state._ledgerLock='nashi'; return ''; } /*★行数を見る★*/
    state._ledgerLock='ari';
    var imported=(state.employees||[]).some(function(e){ return e && e._ledgerCtx; });
    return '<div class="cal-box" style="background:#F0FAF4;border:1px solid #C8ECD8;border-radius:12px;padding:10px 12px;margin-bottom:12px">'
      +'<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px">'
        +'<b style="color:#2E7D54;font-size:13px">🗒️ 台帳から取り込む</b>'
        +(imported?'<span style="font-size:11px;color:#3D9E72;font-weight:700">✓ 今月ぶんを取り込み済み</span>':'')
        +'<button data-ledger-import="1" style="margin-left:auto;padding:7px 12px;border:1px solid #3D9E72;background:#fff;color:#2E7D54;border-radius:9px;font-weight:700;font-size:12px;cursor:pointer">'+(imported?'台帳を再取り込み':'台帳から取り込む')+'（売上・件数）</button>'
      +'</div>'
      +'</div>';
  }
  /* ★出勤が 空の 人を 所定日数で 埋めるのは 描く 前に 全員へ 1回★（2026-10-23 150人で 重い 件の 前準備・taiketsu）
     前は 札と 表を 描く 中で 埋めていた＝★描かれない 人（ページの 外）は 出勤が 空の まま＝日給が 0円で 確定され得た★。
     描き方を 変えても 全員に かかる 様に 1か所へ 移した（今の 動きは 同じ＝前も 描く 時に 全員を 回していた）。 */
  function umeShotei(){
    var sche=scheduledDaysOf(state.month); if(sche==null) return;
    state.employees.forEach(function(e){
      if(!isActiveInMonth(e,state.month)) return;
      ensureKintai(e);
      var soi=kinIdx(e,/出勤/); if(soi>=0 && (e.kintai[soi].value===''||e.kintai[soi].value==null)) e.kintai[soi].value=String(sche);
    });
  }
  /* 名前・カナ・従業員番号の どれかに 字が 入っていれば 当たり（空白・全角半角・カタカナ／ひらがなの 違いは 見ない）
     ★2026-10-23 taiketsu S2★ 前は「たろう」「ﾀﾛｳ」「１０８８」で 当たらなかった＝NFKC で 全角半角を 揃え、カタカナは ひらがなへ。 */
  function inputQAtaru(e,q){
    var nz=function(x){ var t=String(x||'').normalize('NFKC'); return t.replace(/[\s　]/g,'').toLowerCase().replace(/[ァ-ヶ]/g,function(c){ return String.fromCharCode(c.charCodeAt(0)-0x60); }); };
    var qq=nz(q); if(!qq) return true;
    return nz(e.name).indexOf(qq)>=0 || nz(e.kana).indexOf(qq)>=0 || nz(e.furiKana).indexOf(qq)>=0 || nz(e.no).indexOf(qq)>=0;
  }
  /* 上の 帯＝探す 欄＋何人目〜何人目／全何名＋前後（50名 以下で 探していない 時は 出さない＝少ない 会社の 画面は 今の まま） */
  function pagerInputHTML(total,page,pageN,PER,q){
    if(total<=PER && !q) return '';
    var a=total?page*PER+1:0, b=Math.min(total,page*PER+PER);
    return '<div class="in-pager" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 10px">'
      +'<input class="finput" data-inputq type="search" placeholder="名前・番号で探す" value="'+attr(q)+'" style="flex:1 1 160px;min-width:0" aria-label="名前・番号で探す">'
      +'<span style="font-size:12px;color:#333333;white-space:nowrap">'+a+'〜'+b+'人目／'+total+'名</span>'
      +(pageN>1?'<button class="btn-ghost" data-ipage="-1"'+(page<=0?' disabled':'')+'>‹ 前の'+PER+'名</button><button class="btn-ghost" data-ipage="1"'+(page>=pageN-1?' disabled':'')+'>次の'+PER+'名 ›</button>':'')
      +'</div>';
  }
  function pagerFootHTML(total,page,pageN){
    if(pageN<=1) return '';
    return '<div style="display:flex;justify-content:center;gap:8px;margin:10px 0 0">'
      +'<button class="btn-ghost" data-ipage="-1"'+(page<=0?' disabled':'')+'>‹ 前へ</button>'
      +'<span style="font-size:12px;color:#333333;align-self:center">'+(page+1)+'／'+pageN+'ページ</span>'
      +'<button class="btn-ghost" data-ipage="1"'+(page>=pageN-1?' disabled':'')+'>次へ ›</button></div>';
  }
  function renderInput(){
    var host=$('#input-list'); if(!host) return; loadPrev(); loadOtHistory();
    umeShotei();
    var sche=scheduledDaysOf(state.month), H=HD();
    var hols=H?H.holidaysInMonth(state.month):[];
    var holStr=hols.length?hols.map(function(x){return x.day+'日 '+x.name;}).join('・'):'なし';
    var calHTML = sche==null ? '' :
      '<div class="cal-box" style="background:#F0FAF4;border:1px solid #C8ECD8;border-radius:12px;padding:10px 12px;margin-bottom:12px">'
      +'<div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px 8px">'
        +'<b style="color:#333333;font-size:13px">当月の所定労働日数 '+sche+'日</b>'
        +'<span style="font-size:10.5px;color:#555555">（休みの曜日・祝日・会社休を除く）</span>'
        /* ★★色を その場に 直書きするのを やめた（2026-09-25 司さん「色とか 使い方は ルール違反やないか？」）★★
           ★台帳（`tests/button-uniform.test.mjs` の 頭）★ … ほか（白）＝白地・字 #2E7D54・枠 #C8ECD8
           ★実測で 出た 違反 2つ★
             ・「全員の出勤を…」 … 枠が ★#3D9E72（本命の 緑）★＝★白ボタンに 本命の 色を 使って いた★
             ・「勤怠CSVを…」 … 字が ★#3D6B53★＝★台帳に 無い 顔★
           ⇒ ★`btn-ghost` に 寄せる★＝★決まりの 表を 素通りする 直書きを 消す★
           ★残す 直書きは 並べ方だけ★（`margin-left:auto`）＝★色・枠・角丸・字の 大きさは class に 任せる★ */
        +'<button class="btn-ghost" data-fillsche="'+sche+'" style="margin-left:auto">全員の出勤を<span class="kugiri">所定('+sche+'日)で埋める</span></button>'
        +'<button class="btn-ghost" data-csvimport="1" title="他社勤怠システム/Excelの勤怠CSVを取り込む">📄 勤怠CSVを取り込む<span class="kugiri">（出勤・労働時間）</span></button>'
      +'</div>'
      +'<div style="font-size:10.5px;color:#555555;margin-top:5px">祝日: '+esc(holStr)+'</div>'
      +'</div>';
    var cnt=reviewCounts(), reviewOnly=!!state._reviewOnly;
    /* ★★人が 多くても 重くならない 様に 1ページ 50名・名前／番号で 探す★★（2026-10-23 司さん「150人で重くなるのが問題」）
       ★測った★ … 158人を 一度に 描くと 部品 約19,600個・入力タブで 画面が 1.3秒 固まった（電話の 遅さ）。
       ★競合も 同じ 形★ … マネーフォワード クラウド給与も 2026-10-16 に「給与計算」画面を 1ページ 50名＋番号・氏名で 検索 に した（表示の 速さの 為）。
       ★お金は 全員に かかる★ … 出勤の 埋め（umeShotei）・確認の 数・「今月を確定」・振込は ★全員の state★ を 見る（描いた 人だけ では ない）。 */
    var PER=50, inputQ=String(state._inputQ||'').trim();
    var miseru=[];
    state.employees.forEach(function(e,i){
      if(!isActiveInMonth(e,state.month)) return;
      if(inputQ && !inputQAtaru(e,inputQ)) return;
      if(reviewOnly){ ensureKintai(e); if(!empNeedsReview(e,compute(e))) return; }
      miseru.push(i);
    });
    var pageN=Math.max(1,Math.ceil(miseru.length/PER));
    var page=Math.min(Math.max(0,+state._inputPage||0),pageN-1); state._inputPage=page;
    var showSet={}; miseru.slice(page*PER,page*PER+PER).forEach(function(i){ showSet[i]=true; });
    var pagerHTML=pagerInputHTML(miseru.length,page,pageN,PER,inputQ);
    // 月の状態バッジ(下書き/確定済)=freee型「確定=凍結」の状態を可視化(UX🟠#7)。全員確認済=確定済(凍結)
    var monthConf=monthFixedInfo().fixed;
    var stateChip=monthConf?'<span class="mstate mstate-fixed" title="この月は確定=凍結済み。自動保存では上書きされません">🔒 確定済</span>':'<span class="mstate mstate-draft" title="下書き。編集すると自動保存されます">下書き</span>';
    /* ★★人が 何人 居ても「確認◯/◯名」は 上に 貼り付く★★（2026-09-25 司さん
         「従業員が めちゃくちゃ 多くても 確定の ボタンとかの 所は 固定で 従業員欄だけ スクロールできるなら これでええ」）
       ★測った（09-25・スマホ 420px）★ … 前は ★全部 `static`＝一緒に 流れる★／
         人を 5人→30人に すると ★紙の 高さ 1,590px → 5,165px（窓の 約6倍）★
       ★`position:sticky` に する 訳（★高さで 伸ばさない★）★
         ＝★別の 転がる 箱を 作ると iOS の `100vh` の 穴を 踏む★
           （[[feedback_gamen_no_takasa_de_nobasu_na]]＝中身が 収まっていても 空白へ 転がる）
         ⇒ ★紙は 1枚の まま／帯だけ 貼り付く★＝人の 欄だけが 動いて 見える */
    var progHTML='<div class="cal-box" style="position:sticky;top:var(--envbar-h,0px);z-index:30;background:#fff;border:1px solid #d4eae0;border-radius:12px;padding:10px 12px;margin-bottom:12px">'
      +'<div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px">'
        +stateChip
        +'<b style="color:#333333;font-size:13px">確認 '+cnt.done+'/'+cnt.total+'名</b>'
        +(cnt.need>0?'<span style="background:#fff8e1;border:1px solid #F4D8A8;color:#92500A;font-size:11px;font-weight:700;padding:2px 8px;border-radius:10px">未確認 '+cnt.need+'名</span>':'<span style="font-size:11px;color:#333333;font-weight:700">✓ 全員確認済</span>')
        +'<label style="font-size:11px;color:#3D6B53;display:inline-flex;align-items:center;gap:3px;cursor:pointer"><input type="checkbox" data-reviewonly'+(reviewOnly?' checked':'')+'>要確認だけ表示</label>'
      +'</div>'
      /* ★保存の 知らせは ★場所を 先に 取っておく★★（2026-09-05 指示役の裁定・案B）
         ★実測★＝前は 上の 折り返す 行の 中に 入れていたので、
           「自動保存済 hh:mm」が ★あとから 出た 瞬間に 行が 折り返して★
           箱が 伸び、下の「今月を確定」まで 動いていた:
             幅412 ★+25px★／幅390 ★+15px★／幅375 0px（元から 2行）
           ＝「たまに 赤」の 正体（記録係が「下書き確認の 箱だけ 110→135px」と 名指しした）
         ★直し★＝★自分の 行に 出し、空でも 1行ぶんの 場所を 取る★
           ⇒ 字が 入っても 高さが 変わらない＝★下の 物が 1pxも 動かない★
         ★仮の 字は 入れない★（空のまま 場所だけ＝裁定④「一瞬 嘘が 見える」を 避ける）
         ★残っている 所★＝長い 知らせ（「別の端末で更新されました」等）は 2行に なり得る。
           そちらは ★めったに 出ない★ので 1行ぶんで 取っている（出た時は 動く）。 */
      +'<div style="min-height:15px;margin-top:4px;display:flex;justify-content:flex-end">'
        +'<span id="save-status" style="font-size:10.5px;color:#6E6E6E;line-height:15px">'+(state._savedAt?'自動保存済 '+esc(state._savedAt):'')+'</span>'
      +'</div>'
      +'<div style="font-size:10px;color:#555555;margin-top:4px">前月と変わった人だけ「確認」を。変わっていない人は自動で確認済み扱いです。</div>'
      +'</div>';
    // 入力ビュー切替(カード/表)。2人以上のときだけ表を出す(1人は表の意味が薄い)
    var activeCount=state.employees.filter(function(e){return isActiveInMonth(e,state.month);}).length;
    var view=state.inputView||'card';
    var viewToggle=activeCount>1 ? '<div class="in-view-seg imode-seg" style="grid-template-columns:1fr 1fr;max-width:320px">'
      +'<b class="ivw'+(view==='card'?' on':'')+'" data-ivw="card">カードで1人ずつ</b>'
      +'<b class="ivw'+(view==='table'?' on':'')+'" data-ivw="table">表でまとめて</b></div>' : '';
    /* 「今月を確定」ボタン(表/カード両ビューで共通)。★以前は表ビューで未定義=「undefined」表示+確定不可だった★
       ★都道府県が未選択の人が1人でもいたら押せない★＝黙って東京の率で確定させない。
         理由はボタンの中に入れる（下に小さく置くと読まれない・昨日の振込タブと同じ形）。 */
    var prefMiss=PW().prefStats(activeEmployees(), ctxOf());
    var yomeN=yomenaiTsukiHito().length;   /* ★㉔ 金額が 読めない 人が 1人でも 居たら 押せない★（0として 確定させない） */
    /* ★スマホ幅では折り返す★。折り返さないと、説明文が1文字ずつの縦帯になって読めない
       （幅390で 行の高さ421px・説明の幅36px＝実測して直した）。 */
    /* ★倉庫の 答えが 来るまで 押せない★（2026-09-05 指示役の裁定・案Dの ②）
       ★理由を 灰色に するだけで 言わないのは ×★＝札の 中に そのまま 書く。
       ★案Dだけだと 遅い時に 人が 先に 手を 出せる★＝出た瞬間に 3737px 動いた のと 同じ事故。 */
    var soukoTomeru = soukoMachi() ? '読み込み中です' : (soukoNG() ? 'クラウドに つながりません' : '');
    /* ★★「今月を確定」も 下に 貼り付く★★（2026-09-25 司さんの 条件・上の 帯と 同じ 訳）
       ★背景を 必ず 持たせる★＝持たせないと ★下の 札が 透けて 字が 重なる★
       ★`bottom:0`★＝窓の 一番 下／`z-index` は 上の 帯と 同じ 30 */
    var confirmBtn='<div style="position:sticky;bottom:calc(var(--bn-h,0px) + var(--sa-h,0px));z-index:29;background:#F0FAF4;border-top:1px solid #C8ECD8;display:flex;flex-wrap:wrap;align-items:center;gap:14px 10px;margin:14px 0 0;padding:10px 0 8px"><button class="btn-primary" data-confirm-month'+((prefMiss.missingCount||soukoTomeru||yomeN)?' disabled':'')+' style="flex:0 0 auto;padding:11px 18px;font-size:14px">今月を確定（'+(soukoTomeru?soukoTomeru:(prefMiss.missingCount?'県が未選択'+prefMiss.missingCount+'名':(yomeN?'金額が読めない'+yomeN+'名':'台帳・年調に反映')))+'）</button>'
      +(cnt.need>0?'<span style="font-size:11px;color:#92500A;font-weight:700;white-space:nowrap">未確認 '+cnt.need+'名</span>':'<span style="font-size:11px;color:#333333;font-weight:700;white-space:nowrap">✓ 確認済</span>')
      /* ★この月の確定を 取り消す★（2026-09-07 司さん「やって」）
         ★確定済みの 月にだけ 出す★＝押せない物を 並べない。
         ★目立たせない★（btn-ghost）＝主役は「確定」。取り消しは 逃げ道。
         ★確定済みかは monthFixedInfo() 1か所から 取る★＝入力画面の 札（下書き／確定済）や
         「Web明細で公開」の 可否と ★同じ物差し★を 使う（食い違わせない）。 */
      /* ★つながらない 間は 取り消させない★（2026-10-14 taiketsu）＝取り消しの 明細は 書かれず、Web明細だけ 消え、読めた 後に 倉庫の 確定が union で 戻り得る */
      +(monthFixedInfo().fixed?'<button class="btn-ghost" data-undo-month style="padding:9px 14px;font-size:12px;white-space:nowrap"'+(soukoTomeru?' disabled':'')+'>この月の確定を取り消す'+(soukoTomeru?'（'+soukoTomeru+'）':'')+'</button>':'')
      /* ★★重い 事は ★アプリの 警告の 作法★で 出す★★（2026-09-25 司さん
           「★ルール通り 警告のときみたいに やれや★」／「★どんなにやっとるか コード確認しろ★」）
         ★コードを 見た★ … この アプリの 警告は ★全部 `.cr-warn`／`.sh-warn` の 箱★
           （`app.js:1064` 休業手当・`:1201` 偽装請負・`:1525` 削除できない・`:2561` 最低賃金 …）
           ＝★⚠ ＋ 橙（地 #fff8e1・字 #92500A・枠 #F4D8A8）の 箱★で 出す。
         ★前★ … この 説明は ★10px の 灰色（#555555）の 字★だった
           ＝「全員を 確認済みに する」「★従業員の Web明細に 自動公開★」という
             ★押したら 客の 外へ 出る 事★を ★一番 目立たない 字★で 書いていた。
           ＝★『理由を 灰色に するだけで 言わないのは ×』（2026-09-05 指示役の 裁定）★の 同じ型。
         ★今★ … ★同じ 箱（`.cr-warn`）に 寄せる★＝★他の 警告と 同じ 顔★
           （★新しい 見た目を 作って いません＝台帳を 増やさない★） */
      +'<div class="cr-warn" style="flex:1 0 100%;margin-top:0">⚠ 「確定」を押すと、<b>その月の全員が確認済み</b>になり、'
      +'<b>賃金台帳・年末調整の集計対象</b>として記録され、<b>従業員のWeb明細に自動公開</b>されます'
      +'（従業員はいつでも閲覧可・あとで直せます）。</div></div>';
    /* ★倉庫の 答えが 来るまで 人の 一覧を 描かない★（案D）＝★二度 描かないので 1pxも 動かない★
       ★空の 一覧を 出さない＝「0人」に 見せない★（読み込み中／つながらない と はっきり 出す） */
    if(soukoMachi()||soukoNG()){
      /* ★読み込み中は 押せる物を 出さない★（2026-09-05 実測で 分かった）
         暦の 箱（「全員の 出勤を 所定で 埋める」「勤怠CSVを 取り込む」）を 先に 出すと、
         答えが 来た 瞬間に ★その ボタンが 35px 動く★＝★指の 下から 逃げる★。
         ⇒ 出すのは ★お知らせと 確定ボタン（押せない）★だけ。答えが 来たら 一度で 描く。 */
      host.innerHTML=statutoryStaleWarn()+soukoHTML()+confirmBtn; return;
    }
    if(view==='table' && activeCount>1){ host.innerHTML=statutoryStaleWarn()+otHistErrWarn()+prefMissingWarn()+yomenaiWarn()+ledgerImportBanner()+calHTML+progHTML+viewToggle+pagerHTML+renderInputTableHTML(reviewOnly,showSet)+pagerFootHTML(miseru.length,page,pageN)+confirmBtn; markYomenai(host); return; }
    var cards=state.employees.map(function(e,i){
      if(!showSet[i]) return '';
      ensureKintai(e);
      var r=compute(e);
      var open=state.open['I'+e.id], mw=minWageInfo(e);
      var cf=empConfirmed(e), nr=empNeedsReview(e,r);
      var confHTML = cf
        ? '<label class="emp-conf" style="font-size:10.5px;color:#3D9E72;font-weight:700;white-space:nowrap;display:inline-flex;align-items:center;gap:2px;cursor:pointer"><input type="checkbox" class="econf" data-econf="'+i+'" checked>確認済</label>'
        : nr ? '<label class="emp-conf" style="font-size:10.5px;color:#92500A;font-weight:700;white-space:nowrap;display:inline-flex;align-items:center;gap:2px;cursor:pointer"><input type="checkbox" class="econf" data-econf="'+i+'">確認</label>'
        : '';
      return '<div class="acc icard'+(open?' open':'')+'" data-i="'+i+'">'
        +'<div class="ic-top"><span class="acc-nm">'+esc(e.name)+wsBadge(e)+'</span><span class="acc-net">'+yen(r.net)+'</span><span class="diffb-wrap">'+diffBadge(e,r)+'</span>'+confHTML+'<button class="ic-detail" data-toggle="'+i+'">詳細<span class="acc-cv">▾</span></button></div>'
        +compactKinHTML(e)+prorateNote(e)
        +((mw&&!mw.ok)?'<div class="cr-warn" style="margin:0 12px 10px">⚠ '+mwWarnText(mw)+'。<b class="mw-fix" data-fix-emp="'+i+'">'+(e.payType==='時給'?'時給':'基本給')+'を直す →</b></div>':'')
        +'<div class="acc-body">'
          +basePayInputHTML(e,i)
          +dailyInputHTML(e,i)
          +(e.payType==='役員'?'':warimashiInputHTML(e))
          +daikyuInputHTML(e)
          +'<div class="grp"><div class="grp-h">その他の勤怠<button class="mini add" data-add="kintai" data-i="'+i+'" aria-label="勤怠項目を追加">＋</button></div><div class="rows">'+otherKinRows(e)+'</div></div>'
          +'<div class="grp"><div class="grp-h">支給<button class="mini add" data-add="shikyu" data-i="'+i+'" aria-label="支給項目を追加">＋</button></div><div class="rows">'+rowsHTML('shikyu',e.shikyu,e)+'</div></div>'
          +'<div class="grp"><div class="grp-h">法定外控除<button class="mini add" data-add="extraKojo" data-i="'+i+'" aria-label="控除項目を追加">＋</button></div><div class="rows">'+rowsHTML('extraKojo',e.extraKojo)+'</div></div>'
          +'<div class="calc-wrap">'+calcBoxHTML(e)+'</div></div></div>';
    }).join('');
    // 空状態(この月に在籍する従業員が0名)=次の一手CTA。カレンダーや確定ボタンだけが浮くのを防ぐ(UX🟠#8)
    if(activeCount===0){
      host.innerHTML=statutoryStaleWarn()+'<div class="empty-cta"><div class="ec-emoji">🧑‍💼</div>'
        +'<div class="ec-t">この月に給与計算する従業員がいません</div>'
        +'<div class="ec-s">「設定 ▸ 従業員マスタ」で従業員を追加すると、ここに当月の入力が出ます。</div>'
        +'<button class="btn-primary ec-btn" data-goto-empmaster>＋ 従業員を追加する</button></div>';
      return;
    }
    var emptyMsg=!cards ? '<p class="hint" style="text-align:center;padding:18px 0">'+(inputQ?'「'+esc(inputQ)+'」に当たる'+(reviewOnly?'要確認の':'')+'人はいません。':(reviewOnly?'要確認の人はいません（全員確認済み）。':''))+'</p>' : '';
    host.innerHTML=statutoryStaleWarn()+otHistErrWarn()+prefMissingWarn()+yomenaiWarn()+ledgerImportBanner()+calHTML+progHTML+viewToggle+pagerHTML+cards+emptyMsg+pagerFootHTML(miseru.length,page,pageN)+confirmBtn;
    markYomenai(host);
  }
  // 表でまとめて入力(全従業員1画面・弥生の弱点/Exallyモデル)。列は既存と同じdata属性を再利用=同じハンドラで書ける。
  function renderInputTableHTML(reviewOnly,showSet){
    var sche=scheduledDaysOf(state.month);
    function kinCell(e,i,re){ var idx=kinIdx(e,re); var v=idx>=0?e.kintai[idx].value:''; return '<td class="tnum"><input class="finput num ic-in tcell" data-g="kintai" data-ri="'+idx+'" data-f="value" inputmode="numeric" value="'+attr(v)+'"></td>'; }
    function hmCell(hName,mName,hVal,mVal,cls,dsH,dsM){ return '<td class="tnum"><span class="thm"><input class="'+cls+' tcell" '+dsH+' inputmode="numeric" placeholder="0" value="'+attr(hVal)+'">:<input class="'+cls+' tcell" '+dsM+' inputmode="numeric" placeholder="0" value="'+attr(mVal)+'"></span></td>'; }
    // 割増(残業/深夜/休日)=かんたんのdata-wk。詳細モードの人は表では触らせない(カードへ誘導)=silent-wrong防止。役員は割増対象外(B4)。
    function wariCell(e,key){ var w=e.warimashi||{};
      if(e.payType==='役員') return '<td class="tnum tdim">—</td>'; // 役員は割増なし(カードも非表示)=表でも入れさせない
      if((w.mode||'easy')==='detail') return '<td class="tnum tdim">詳細<span class="thint">カードで</span></td>';
      return hmCell(0,0,w[key+'H'],w[key+'M'],'wi-f','data-wk="'+key+'H"','data-wk="'+key+'M"'); }
    // 歩合/売上/件数=給与形態で"必要な当月値を全部"出す(B3: max(売上,歩合)等で片方が出ないバグ修正・複数はセル内で縦積み)
    function cmInput(cmf,ph,val){ return '<input class="finput num cm-f tcell" data-cmf="'+cmf+'" inputmode="numeric" placeholder="'+ph+'" value="'+attr(fmtN(val))+'">'; }
    function extraCell(e){
      var ins=[];
      if(e.payType==='歩合'){ ins.push(cmInput('commissionAmt','歩合',e.commissionAmt)); }
      else if(e.payType==='カスタム'){ var prts=((ensurePayRule(e).variable||{}).parts)||[];
        if(prts.some(function(p){return p.type==='rate'||p.type==='tiered';})) ins.push(cmInput('salesAmt','売上',e.salesAmt));
        if(prts.some(function(p){return p.type==='piece';})) ins.push(cmInput('pieceCount','件数',e.pieceCount));
        if(prts.some(function(p){return p.type==='commission';})) ins.push(cmInput('commissionAmt','歩合',e.commissionAmt));
      }
      if(!ins.length) return '<td class="tnum tdim">—</td>';
      return '<td class="tnum"><span class="tstack">'+ins.join('')+'</span></td>'; }
    var rows=state.employees.map(function(e,i){
      if(!isActiveInMonth(e,state.month)) return '';
      if(showSet && !showSet[i]) return '';
      ensureKintai(e);
      var r=compute(e);
      if(reviewOnly && !empNeedsReview(e,r)) return '';
      var cf=empConfirmed(e), nr=empNeedsReview(e,r);
      var conf=cf?'<input type="checkbox" class="econf" data-econf="'+i+'" checked title="確認済">'
        :nr?'<input type="checkbox" class="econf" data-econf="'+i+'" title="要確認">':'<span class="thint">—</span>';
      var mw=minWageInfo(e); var mwWarn=(mw&&!mw.ok)?' <span class="tmw" title="'+attr(mwWarnText(mw))+'">⚠</span>':'';
      var llt=laborLimitText(e); var llWarn=llt?' <span class="tlw" title="'+attr(llt)+'">⚠</span>':''; // ④⑤ 36協定/年少者を表ビューにも(L-4)
      return '<tr class="trow" data-i="'+i+'"><td class="tnm">'+esc(e.name)+wsBadge(e)+mwWarn+llWarn+'</td>'
        +kinCell(e,i,/出勤/)+kinCell(e,i,/欠勤/)+kinCell(e,i,/有給/)
        +hmCell(0,0,e.workedH,e.workedM,'wk-f','data-wkf="workedH"','data-wkf="workedM"')
        +wariCell(e,'ot')+wariCell(e,'night')+wariCell(e,'holiday')
        +extraCell(e)
        +'<td class="tnet"><span class="tnet-v">'+yen(r.net)+'</span></td><td class="tdiff">'+diffBadge(e,r)+'</td>'
        +'<td class="tconf">'+conf+'</td></tr>';
    }).join('');
    /* ★2026-10-23 taiketsu S3★ 探して 当たらない 時に「全員確認済み」と 出ていた＝札の 画面と 同じ 字に 揃えた */
    var tq=String(state._inputQ||'').trim();
    if(!rows) return '<p class="hint" style="text-align:center;padding:18px 0">'+(tq?'「'+esc(tq)+'」に当たる'+(reviewOnly?'要確認の':'')+'人はいません。':(reviewOnly?'要確認の人はいません（全員確認済み）。':''))+'</p>';
    return '<div class="in-table-wrap"><table class="in-table"><thead><tr>'
      +'<th class="tnm">氏名</th><th>出勤</th><th>欠勤</th><th>有給</th><th>労働<small>時:分</small></th><th>残業</th><th>深夜</th><th>休日</th><th>歩合/売上</th><th class="tnet">手取り</th><th>前月比</th><th>確認</th>'
      +'</tr></thead><tbody>'+rows+'</tbody></table></div>';
  }
  function refreshCard(i){ var e=state.employees[i];
    var trow=$('#input-list .trow[data-i="'+i+'"]'); if(trow){ var rt=compute(e); var nv=trow.querySelector('.tnet-v'); if(nv) nv.textContent=yen(rt.net); var td=trow.querySelector('.tdiff'); if(td) td.innerHTML=diffBadge(e,rt);
      var nmc=trow.querySelector('.tnm'); if(nmc){ var mw=minWageInfo(e); var mwc=nmc.querySelector('.tmw'); if(mw&&!mw.ok){ if(!mwc){ var sp=document.createElement('span'); sp.className='tmw'; sp.title=mwWarnText(mw); sp.textContent=' ⚠'; nmc.appendChild(sp); } else { mwc.title=mwWarnText(mw); } } else if(mwc){ mwc.remove(); }
        var llt=laborLimitText(e); var llc=nmc.querySelector('.tlw'); if(llt){ if(!llc){ var sp2=document.createElement('span'); sp2.className='tlw'; sp2.textContent=' ⚠'; nmc.appendChild(sp2); llc=sp2; } llc.title=llt; } else if(llc){ llc.remove(); } } // B7: 最賃⚠＋労働時間⚠(L-4)も即時更新
      markYomenaiBox(trow,e);   /* ★㉔ 読めない金額の 赤枠も 打つ たびに★ */
      return; } // 表モードは手取り/前月比/最賃⚠セルを更新(フォーカス維持)
    var card=$('#input-list .acc[data-i="'+i+'"]'); if(!card) return; var r=compute(e); card.querySelector('.acc-net').textContent=yen(r.net); var dw=card.querySelector('.diffb-wrap'); if(dw) dw.innerHTML=diffBadge(e,r); var bn=card.querySelector('.basepay-note'); if(bn) bn.innerHTML=basePayNoteOnly(e); var cw=card.querySelector('.calc-wrap'); if(cw) cw.innerHTML=calcBoxHTML(e); var wr=card.querySelector('.wi-resw'); if(wr) wr.innerHTML=wiResHTML(e); var lw=card.querySelector('.wi-limitw'); if(lw) lw.innerHTML=laborLimitWarn(e); markYomenaiBox(card,e); } // ④⑤労働時間の黄警告もライブ更新＋㉔ 読めない金額の 赤枠

  // ───────── 賞与(ボーナス)モード ─────────
  function SZ(){ try{ if(typeof ShoyoZei!=='undefined'&&ShoyoZei) return ShoyoZei; }catch(e){} return (typeof window!=='undefined'&&window.ShoyoZei)||null; }
  function bonusYmOf(){ return (state.bonus&&state.bonus.payYm)||state.month; }
  function employYearOfYm(ym){ var k=KH(); return k?k.employYearOfYm(ym):2026; } // 単一ソース=koyo-hoken(労働保険年度4月切替)
  /* ═══ ★賞与は、前月の給与と 年度の賞与累計を 倉庫から 読めた時だけ 計算して 出す★（2027-01-02 YOMI-KARA-2A）═══
     ★穴★ 読めない時に 0 扱いで 計算し、健保の 年573万上限が 効かない・源泉が 出ないまま 確定・振込・公開できた。
     前月の表＝支給月の前月の 給与（賞与の 行は 除く）の kazei（社保後）。累計＝年度（4月〜）の 支給月より 前の 賞与の 標準賞与額の 和。
     ★状態は state の 外★＝端末の 写しにも 倉庫にも 入れない。 */
  var _by={ k:'mi', kagi:null, ban:0, prev:{}, ytd:{} };   /* k＝未読 mi・読み中 yomi・読めた ok・読めない ng。★未読へ 戻すたびに 新しい 物★ */
  var _egaita={};            /* 画面（input・print・furi）ごとの「描いた番号」 */
  var _oshi=null, _oshiIma=null;   /* 押し始め（pointerdown）に 出て いた 番号／今の click の 物 */
  var _henkan=null;          /* 変換中の 欄 */
  var _shitaeNo=0;           /* 下絵の 通し番号 */
  function byKagi(){ return String((window.Store&&Store.kakuKuchi)?Store.kakuKuchi():null)+'|'+bonusYmOf(); }   /* 口（null も 1つの 値）と 支給月 */
  function byMidoku(){ _by={ k:'mi', kagi:byKagi(), ban:_by.ban+1, prev:{}, ytd:{} }; }
  function byMiru(){ if(_by.kagi!==byKagi()) byMidoku(); }   /* 支給月・口が 替わった＝未読 */
  function byK(){ byMiru(); return _by.k; }
  function byOk(){ return byK()==='ok'; }
  function byBan(){ byMiru(); return _by.ban+':'+_by.k; }    /* 番号＝読みの 番号と 状態 */
  function byNendo(ym){ var y=+ym.slice(0,4), m=+ym.slice(5,7); return (m>=4?y:y-1)+'-04'; }   /* 年度の 始めの 月 */
  /* 倉庫の 行（前月と 年度の 始めの 早い方〜支給月）。読めなければ 投げる */
  function bySouko(ym){ var pm=prevYmOf(ym), fy=byNendo(ym); return Store.getPayslipsTashika(pm<fy?pm:fy, ym); }
  /* ★行 → 前月の 給与と 年度累計の 表★＝画面の 読みと 押した時の 門が 同じ 物を 使う（_by に 触らない） */
  function byHyou(rows, ym){
    var h={ prev:{}, ytd:{} }, pm=prevYmOf(ym), fyStart=byNendo(ym);
    (rows||[]).forEach(function(r){ var d=r&&r.data; if(!d) return;
      if(d.kind!=='bonus'){ if(r.ym===pm && d.kazei!=null) h.prev[r.employee_id]=num(d.kazei); }   /* 源泉の 率の 基準＝前月の「給与」だけ */
      else if(String(r.ym)>=fyStart && String(r.ym)<ym && d.hyojun!=null) h.ytd[r.employee_id]=(h.ytd[r.employee_id]||0)+num(d.hyojun); });
    return h;
  }
  /* 読み 1本。返り＝読み終わり（成否とも）の 約束。★未読の 時だけ 始まる★（描いても 打っても 増えない） */
  function bonusYomu(){
    byMiru(); var mono=_by; if(mono.k!=='mi') return mono.p||Promise.resolve();
    if(soukoMachi()) return Promise.resolve();   /* 倉庫の 答え待ち＝終わりに reloadCloud が 描いて 始まる */
    if(!(window.Store&&Store.getPayslipsTashika)){ mono.k='ng'; return Promise.resolve(); }
    var ym=bonusYmOf();
    mono.k='yomi';
    var owari=function(k, rows){
      if(_by!==mono) return;                     /* ★前の 読みの 返事は 使わない★ */
      if(mono.kagi!==byKagi()) byMidoku();
      else {
        var h=byHyou(rows, ym); mono.prev=h.prev; mono.ytd=h.ytd;
        mono.k=k;
      }
      bonusEgaku();
    };
    return (mono.p=Promise.resolve().then(function(){ return bySouko(ym).catch(function(e){ console.error('★前月の給与・年度の賞与を 読めません★', e); throw e; }); })
      .then(function(rows){ owari('ok', rows); }, function(){ owari('ng'); })
      .catch(function(e){ console.error('★賞与の 画面を 描き直せません★', e); }));
  }
  /* 描く時の 1行＝読みを 始めて（未読だけ）、この画面の「描いた番号」を 持つ */
  function byKaku(doko){ bonusYomu(); if(doko) _egaita[doko]=byBan(); }
  /* 課税の 総額（賞与額＋課税の 追加支給） */
  function byKazei(e){ var en=bonusEntry(e); return num(en.amount)+en.addShikyu.reduce(function(a,it){ return a+(it.hikazei?0:num(it.value)); },0); }
  /* ★賞与を 払う 人★（SHOYO-ZERO）＝賞与額か 追加支給（非課税も）が 在る。振込は この 判じ、確定・届は 課税の byKazei。bonusEntry は 読むと 書き足すので 直に 読む */
  function shoyoAru(e){ var en=((state.bonus&&state.bonus.byEmp)||{})[e.id]||{}; return num(en.amount)>0 || (en.addShikyu||[]).some(function(it){ return num(it&&it.value)>0; }); }
  function byKara(v){ return v==null||v===''; }
  /* ═══ ★0円に 直して 確定し直した 人の 前の 行を 0円に する★（SHOYO-ZERO-UE 2027-01-02）═══
     ★0と 打った 人だけ★＝欄が 空の 人は 触らない（同じ 月に 2組に 分けて 払う 会社で、先に 確定した 組を 消さない）。読めない 字も 0と 見ない。 */
  function zeroUchi(e){ var en=((state.bonus&&state.bonus.byEmp)||{})[e.id]||{}; return !(byKazei(e)>0) && /^[0０]+$/.test(String(en.amount==null?'':en.amount).replace(/[\s,，¥￥円]/g,'')); }
  function gyouAru(d){ return !!d && ['shikyuTotal','kazei','net','tax','siTotal','hyojun'].some(function(k){ return num(d[k])!==0; }); }   /* 行に 0円で ない 額が 在る */
  /* bySouko の 行 → その 支給月の 確定済みの 賞与の 行だけ（★月給の 行も 混ざって 来る★・札の 読み bonusKakuteiOf と 同じ 絞り） */
  function zeroGyou(rows, ym){ return (rows||[]).filter(function(r){ return r && r.ym===ym && r.data && r.data.kind==='bonus' && String(r.data.confirmed)!=='false'; }); }
  function zeroHito(gyou){ var by={}; (gyou||[]).forEach(function(r){ by[r.employee_id]=r.data; }); return byZaiseki().filter(function(e){ return zeroUchi(e) && gyouAru(by[e.id]); }); }
  /* ★見せた 札と 押した 後の 倉庫が 同じか★＝0と 打った 人だけ（有無と 手取り）。札が 読めて いない 時は 違う と 言う */
  function zeroOnaji(fuda, gyou){
    var hito=byZaiseki().filter(zeroUchi); if(!hito.length) return true;
    if(!bmOnaji(fuda) || fuda.k!=='gyou') return false;
    var hyou=function(l){ var o={}; l.forEach(function(r){ o[r.employee_id]=JSON.stringify([r.data&&r.data.net]); }); return o; }, a=hyou(fuda.rows), b=hyou(gyou);
    return hito.every(function(e){ return a[e.id]===b[e.id]; });
  }
  /* ★未定の 人★＝読めて いないのに、前月か 累計を 手で 入れて いない（業務委託は 控除が 無い＝未定に ならない） */
  function byIru(e){ if(e.employmentType==='contractor' || !(byKazei(e)>0)) return false; var en=bonusEntry(e); return byKara(en.prevAfter)||byKara(en.ytd); }   /* 倉庫の 読みが 額に 要る 人 */
  function yomiMitei(e){ return !byOk() && byIru(e); }
  function byZaiseki(){ var ym=bonusYmOf(); return state.employees.filter(function(e){ return isActiveInMonth(e,ym); }); }
  function byMiteiHito(){ return byOk()?[]:byZaiseki().filter(yomiMitei); }
  /* ★賞与の 源泉所得税が 決まらない 人★（MEISAI-MITEI 2027-01-02）＝課税の 賞与が 在って taxMitei の 人（確定・公開の 門と 同じ 判じ）。
     返り＝訳（''＝決まって いる／zengetsu＝前月の 給与が 無い／buhin＝計算の 部品・月額表が 無い）。 */
  function zeiWake(e,c){ return (byKazei(e)>0 && c.taxMitei)?((c.noPrev && !c.szMissing) ? 'zengetsu' : 'buhin'):''; }
  /* 分母は 選んだ人で なく 支給月の 在籍 全員（1人だけ 刷る 時も 同じ）。計算が 投げた 人は 入れない（keisanOchiHito が 見る） */
  function zeiMiteiHito(){ return byZaiseki().map(function(e){ try{ return { emp:e, zeiMitei:zeiWake(e,computeBonus(e)) }; }catch(_){ return { emp:e, zeiMitei:'' }; } }).filter(function(t){ return t.zeiMitei; }); }
  function keisanOchiHito(){ return byZaiseki().filter(function(e){ try{ computeBonus(e); return false; }catch(_){ return true; } }); }
  /* 明細の 印刷・Excel を 止める 時の 窓の 字（字は 振込と 同じ furiZeiJi）。ochi＝計算が 投げた 人 */
  function meisaiTomeJi(zei, ochi){ var n=ochi.map(function(e){ return e.name||'（名前なし）'; });
    return furiZeiJi(zei).map(function(j){ return j.who+' は '+j.ji+'。'; })
      .concat(n.length?[(n.length<=3?n.join('・'):(n.slice(0,3).join('・')+'ほか'+(n.length-3)+'名'))+' は 計算が できませんでした。入力を 見直してください。']:[]).join('\n\n')+'\n\nこの 明細は 作りません。'; }
  var ZEI_DAI='源泉所得税が決まっていない人がいます';
  var BY_YOMI='前月の給与と今年度の賞与を読み込んでいます', BY_NG='前月の給与か今年度の賞与を読めないので、賞与を計算できません。';
  function byJi(){ return byK()==='ng'?BY_NG:BY_YOMI; }
  function byMijika(){ return byK()==='ng'?'読めません':'読み込み中です'; }
  /* 字の 所（確定・振込の 釦の すぐ上／印刷は 下絵の 外）。未定の 人が 居ない 時は 空の 箱だけ 置く（打って いる 間に［額を出す］を 入れる 所） */
  function byJiHTML(){ var n=byMiteiHito().length, ng=byK()==='ng';
    return '<div data-yomiji'+(n&&ng?' class="cr-warn" style="margin:8px 0"':n?' class="hint" style="margin:8px 0"':'')+'>'
      +(n?byJi()+(ng?' <button type="button" class="btn-ghost" data-yomi-mou style="padding:8px 12px;font-size:12px">もう一度</button>':''):'')+'</div>'; }
  function byAiteru(id){ var s=$('#'+id); return !!(s && s.classList.contains('active')); }
  function bonusAiteru(){ return bonusDeteru() || (state.printMode==='bonus' && (byAiteru('scr-print')||byAiteru('scr-furikomi'))); }
  /* 字を 打つ 欄に 居るか（丸・四角の 印・選ぶ 欄・釦は 数えない）／変換中 */
  function byUtteru(){
    if(_henkan && !_henkan.isConnected) _henkan=null;
    if(_henkan) return true;
    var x=document.activeElement; if(!x || !x.closest || !x.closest('#bonus-view,#furi-box')) return false;
    return x.tagName==='TEXTAREA' || (x.tagName==='INPUT' && !/^(radio|checkbox|button|submit|reset|hidden|file|range|color)$/i.test(x.type));
  }
  /* ★描き直しは これ 1本★＝開いて いる 賞与の 画面を 全部 描く（showScreen は 呼ばない）。打って いる 間は［額を出す］だけ 出す。返り＝描いたか */
  function bonusEgaku(muri){
    if(!bonusAiteru()) return true;
    if(!muri && byUtteru()){
      if(byZaiseki().some(function(e){ return byKazei(e)>0; })) $$('#bonus-view [data-yomiji],#furi-box [data-yomiji]').forEach(function(x){ x.className=''; x.innerHTML='<button type="button" class="btn-ghost" data-gaku-dasu style="padding:8px 12px;font-size:12px">額を出す</button>'; });
      return false;
    }
    _henkan=null;
    if(bonusDeteru()) renderBonus();
    if(state.printMode==='bonus'){ if(byAiteru('scr-print')) renderPrint(); if(byAiteru('scr-furikomi')) renderFuri(); }
    return true;
  }
  /* reloadCloud の 終わり（成功・失敗とも） */
  function byOwari(){ byMidoku(); if(!bonusEgaku() && bonusDeteru()) mieru(); }
  /* 人が 画面を 開く 時だけ 未読へ 戻す（描き直しの showScreen では 戻さない） */
  function akeru(id){ if((id==='scr-input' && state.inputMode==='bonus') || ((id==='scr-print'||id==='scr-furikomi') && state.printMode==='bonus')) byMidoku(); showScreen(id); }
  function byMita(doko){ return doko==='pdf' ? (state._shitae&&state._shitae.ban) : _egaita[doko]; }
  /* ★賞与を 外へ 出す 門★（確定・Web公開・明細Excel・全銀・振込Excel・PDF の 6か所・押した時の 一番先）。
     開く＝押し始めの 番号・今の 画面の 番号・今の 読みの 番号が 同じで、未定の 人が 居ない 時だけ。 */
  function bonusYomeru(doko){
    var mita=byMita(doko), ima=byBan(), chigau=(mita!==ima) || !!(_oshiIma && _oshiIma[doko]!==ima);
    if(mita!==ima) bonusEgaku(true);                            /* 描く 中で 読みも 始まる */
    else if(byMiteiHito().length && byK()==='mi'){ bonusYomu(); if(byBan()!==ima) bonusEgaku(true); }
    if(byMiteiHito().length){ uiAlert(byJi()); return false; }
    if(chigau){ toast('金額を読み直しました。もう一度押してください'); return false; }
    if(doko==='pdf'){
      var f=$('#frame'), d=null, n=null; try{ d=f&&(f.contentDocument||f.contentWindow.document); n=d&&d.querySelector('meta[name="shitae-no"]'); }catch(_e){ n=null; }
      if(!n || n.content!==String(state._shitae.no) || d.readyState==='loading'){ toast('明細の紙を作っています。少し待ってからもう一度押してください'); return false; }
    }
    return true;
  }
  /* 画面の 外側で 1回だけ 繋ぐ */
  function byBind(){
    window.addEventListener('pointerdown',function(e){ if(e.isPrimary===false) return; _oshi={ input:byMita('input'), print:byMita('print'), furi:byMita('furi'), pdf:byMita('pdf') }; },true);
    window.addEventListener('pointercancel',function(){ _oshi=null; },true);
    window.addEventListener('keydown',function(){ _oshi=null; },true);
    window.addEventListener('click',function(){ _oshiIma=_oshi; _oshi=null; },true);   /* ★click ごとに 捨てる★＝Enter・Space が 古い 番号と 比べない */
    document.addEventListener('compositionstart',function(e){ _henkan=(e.target&&e.target.closest&&e.target.closest('#bonus-view,#furi-box'))?e.target:null; });
    document.addEventListener('compositionend',function(){ _henkan=null; });
    document.addEventListener('click',function(e){ if(!e.target.closest) return;
      if(e.target.closest('[data-gaku-dasu]')){ bonusEgaku(true); return; }
      if(e.target.closest('[data-yomi-mou]')){ if(soukoNG()) reloadCloud(); else byMidoku(); bonusEgaku(true); } });
  }
  function bonusEntry(e){ var b=state.bonus||(state.bonus={payYm:'',payDay:'',byEmp:{}}); if(!b.byEmp)b.byEmp={}; if(!b.byEmp[e.id])b.byEmp[e.id]={amount:'',prevAfter:'',ytd:''};
    var en=b.byEmp[e.id]; if(!en.addShikyu)en.addShikyu=[]; if(!en.addKojo)en.addKojo=[]; return en; } // addShikyu=追加支給[{label,value,hikazei}]・addKojo=任意控除[{label,value}]
  function computeBonus(e, hyou){   /* hyou＝読み直した 表 {prev,ytd}（門だけが 渡す・無ければ 今の _by） */
    var SZl=SZ(), ym=bonusYmOf(), en=bonusEntry(e);
    var bonus=num(en.amount), yomeru=!!hyou||byOk(), prevMap=hyou?hyou.prev:(yomeru?_by.prev:{});
    // 追加支給: 課税分は賞与額に合算して社保/源泉の基準に(賞与性の支給=標準賞与額に含む)。非課税分は表示のみ(手取りには加算)。任意控除は手取りから差引。
    var addShikyu=(en.addShikyu||[]).map(function(it){ return { label:it.label, value:num(it.value), hikazei:!!it.hikazei }; });
    var addKojo=(en.addKojo||[]).map(function(it){ return { label:it.label, value:num(it.value) }; });
    var addTaxable=addShikyu.reduce(function(a,it){ return a+(it.hikazei?0:it.value); },0);
    var addNonTax=addShikyu.reduce(function(a,it){ return a+(it.hikazei?it.value:0); },0);
    var addKojoTotal=addKojo.reduce(function(a,it){ return a+it.value; },0);
    var base=bonus+addTaxable;               // 課税賞与総額=社保/源泉の基準
    var totalGross=bonus+addTaxable+addNonTax; // 総支給
    var manualPrev=(en.prevAfter!=null&&en.prevAfter!==''), histPrev=(e.id in prevMap);
    var prevAfter=manualPrev?num(en.prevAfter):(histPrev?prevMap[e.id]:null);
    var hasKaigo=(window.PayrollCalc&&PayrollCalc.isKaigoTarget)?PayrollCalc.isKaigoTarget(e.birthYmd,ym):false;
    // 健保573万上限用の既往賞与累計(標準賞与額)。手入力があれば優先、無ければ当年度(4-3月)の保存済み賞与から自動集計。
    var ytdMap=hyou?hyou.ytd:(yomeru?_by.ytd:{}); var manualYtd=(en.ytd!=null&&en.ytd!==''); var ytdVal=manualYtd?num(en.ytd):num(ytdMap[e.id]);
    var si=SZl?SZl.calcBonusSI({ bonus:base, healthRate:prefRate(e.pref,ym), kaigoRate:kaigoRateOf(ym), hasKaigo:hasKaigo, employRate:employRateOf((state.company||{}).gyoshu, employYearOfYm(ym)), ytdKenpoBonus:ytdVal }):{total:0,health:0,pension:0,kaigo:0,employ:0,hyojun:0,kenpoBase:0,koseiBase:0};
    // 産休/育休の賞与社保免除(産休=賞与月末が産休中/育休=連続1か月超)。日付未設定=従来(workStatusで全免除)。雇用保険は実支払×率で残す。
    var bonusExempt=false;
    if(e.workStatus==='sankyu'||e.workStatus==='ikukyu'){
      var zb=ZK();
      var be=(zb&&zb.shahoExemptBonus)?zb.shahoExemptBonus({leaveType:e.workStatus,startYmd:e.leaveStartYmd,endYmd:e.leaveEndYmd,bonusYm:ym}):null;
      bonusExempt=(be==null)?true:be; // 日付未設定→従来どおり全免除
    }
    if(bonusExempt){ si={ total:si.employ, health:0, pension:0, kaigo:0, employ:si.employ, hyojun:si.hyojun, kenpoBase:si.kenpoBase, koseiBase:si.koseiBase }; }
    // 年齢資格: 厚年70歳到達で保険料0・健保75歳到達で後期高齢へ移行=0(月次計算 calc.js と対称)。
    var _PC=window.PayrollCalc;
    if(_PC){
      if(_PC.isPensionTarget && !_PC.isPensionTarget(e.birthYmd,ym)) si.pension=0;
      if(_PC.isHealthTarget && !_PC.isHealthTarget(e.birthYmd,ym)){ si.health=0; si.kaigo=0; }
      si.total=num(si.health)+num(si.pension)+num(si.kaigo)+num(si.employ);
    }
    // ★K1 業務委託=賞与でも控除ゼロの報酬(月次 calc.js と対称・単一方針)。源泉・社保なし=支給がそのまま手取り。
    var _contractor=(e.employmentType==='contractor');
    if(_contractor){ si={ total:0, health:0, pension:0, kaigo:0, employ:0, hyojun:si.hyojun, kenpoBase:si.kenpoBase, koseiBase:si.koseiBase }; }
    e._bonusExempt=bonusExempt;
    /* ★「前月の 給与が 無い」は 2つ 在る★（2026-09-06・指示役の 問い → 一次情報で 確かめた）
       ★国税庁 No.2523★「前月に 給与の 支払が ない場合」は ★別の 方法で 計算する★
         ＝（賞与−社保）÷6（または12）を ★月額表★に 当てて 税額を 出し、×6（12）
         ⇒★「計算できない」では ない★＝止めては いけない。
       ★lib（shoyo-zei.js）は 前から この特例を 持っている★（実測 … 前月0でも
         special:true / specialComputed:true / method:月額表 / months:6 で 税額を 返す）。
       ★穴だったのは アプリ側★＝prevAfter が null なら ★lib を 呼ばずに★ 止めていた。
       ⇒ 入社したばかりの 人は ★法に 計算の 道が 在るのに 永久に 確定できない★ 所だった。

       ★見分け方は 聞かずに 機械で 出せる★
         ・前月に ★在籍していない★（入社が 当月 など）… 本当に 給与が 無い ⇒ ★特例で 計算★
         ・前月に ★在籍している★のに 額が 取れていない … ★前月を まだ 計算していないだけ★
           ⇒ 特例で 計算すると ★法的に 誤った 税額★に なるので ★止める★（前月を 入れてもらう） */
    var tax={tax:0}, noPrev=false;
    var _pm = ymAddLocal ? ymAddLocal(ym,-1) : null;
    var _zaisekiPrev = _pm ? isActiveInMonth(e,_pm) : true;
    if(_contractor){ /* 業務委託=源泉なし */ }
    else if(prevAfter==null && _zaisekiPrev) noPrev=true;   /* 居たのに 取れていない＝前月待ち */
    else if(SZl) tax=SZl.calcBonusTax({ bonus:base, bonusSI:si.total, prevSalary:(prevAfter==null?0:prevAfter), prevSI:0, fuyou:num(e.fuyou)+jintekiOf(e, e.taxClass==='otsu'?'otsu':'ko'), taxClass:e.taxClass, payYm:ym });
    /* ★「源泉が 決まっていない」を 1か所で 決める★（同じ状態を 2か所で 別々に 判定しない）
       ①前月給与（社保後）が 無い … 算出率表が 引けない
       ②特例なのに 税額表が 読めなかった … 月額表で 人が 計算する事に なる
       ★どちらも 中では 税額0で 進む★ので、額を 出す所と 確定の 門は ★この1つ★を 見る。
       ★業務委託は 源泉なしが 正しい★ので 未定では ない。 */
    /* ★計算部品(ShoyoZei=賞与の税/社保)が 読めていない＝計算できない★（2026-10-08 ダイコメ横断(a)2）
       SZl 無しだと 上で si={total:0,…}・tax={tax:0} に なる＝★社保0・源泉0の 賞与★。これを 黙って 確定/振込 させると
       年調・賃金台帳に 混入し 銀行へ フル額が 出る。司さんの原則「計算できないなら 止めて警告」(2026-10-04 振込)を 賞与にも 当てる。
       ★金額/式は 変えない＝『未定(taxMitei)』の 旗を 立てて 確定・振込・保存を 止めるだけ★。業務委託は 源泉なしが 正しい＝対象外。 */
    var szMissing = !_contractor && !SZl;
    var taxMitei = !_contractor && (szMissing || noPrev || !!(tax.special && !tax.specialComputed));
    var taxAmt=(noPrev||_contractor)?0:(tax.tax||0);
    /* ★前月の給与・年度の賞与累計を 倉庫から 読めて いない＝未定★（YOMI-KARA-2A 決め5）＝前月か累計に 依る 額だけ NaN（0円と 言わない）。
       標準賞与額・厚年の上限・総支給は 読みに 依らない＝数の まま（賞与支払届は 出る）。noPrev（前月の行が 無い）は 読めた時だけ 言える。 */
    var mitei=!hyou&&yomiMitei(e), net=totalGross-si.total-taxAmt-addKojoTotal;
    var kaigoMi=mitei&&si.kaigo>0;   /* 介護の 行が 在る 人＝「—」の 行も 出す */
    if(mitei){ si=Object.assign({}, si, { health:NaN, kaigo:NaN, pension:NaN, employ:NaN, total:NaN, kenpoBase:NaN }); taxAmt=NaN; net=NaN; noPrev=false; taxMitei=false; }
    var prevMi=!yomeru&&!manualPrev, ytdMi=!yomeru&&!manualYtd;
    return { bonus:bonus, base:base, totalGross:totalGross, addShikyu:addShikyu, addKojo:addKojo, addTaxable:addTaxable, addNonTax:addNonTax, addKojoTotal:addKojoTotal,
      prevAfter:prevAfter, fromHistory:(!manualPrev&&histPrev), noPrev:noPrev, szMissing:szMissing, taxMitei:taxMitei, ytdVal:ytdVal, ytdAuto:(!manualYtd&&ytdVal>0), si:si, tax:tax, taxAmt:taxAmt, net:net,
      yomiMitei:mitei, kaigoMi:kaigoMi, prevMi:prevMi, ytdMi:ytdMi, yomiMae:(mitei||(!_contractor&&(prevMi||ytdMi))) };   /* yomiMae＝額が 空の 人も 含む「まだ 読めて いない」＝札の 字だけに 使う */
  }
  function renderBonus(){
    var host=$('#bonus-view'); if(!host) return; byKaku('input');
    /* ★足す前の 追加項目名（state に 無い）を 描き直しで 消さない★（決め6） */
    var tasumae=$$('[data-bsaddl],[data-bkaddl]',host).filter(function(x){ return x.value; }).map(function(x){ return { s:x.dataset.bsaddl!=null?'bsaddl':'bkaddl', id:x.dataset.bsaddl!=null?x.dataset.bsaddl:x.dataset.bkaddl, v:x.value }; });
    var b=state.bonus||{}, ym=bonusYmOf(), pm=prevYmOf(ym);
    var head='<div class="card" style="padding:12px;margin-bottom:10px">'
      +'<div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center">'
      +'<label style="font-size:12px;color:#2E7D54;font-weight:700">賞与支給月 <input type="hidden" data-ym class="finput finput-sm" data-bn="payYm" value="'+attr(ym)+'"></label>'
      /* ★置き字を 日付の 形に★（2026-09-03）＝銀行に 送るには 年-月-日 が 要る。
         ★入っている 自由文は 消さない★（読めた時だけ 振込に 使う・紙は 今までどおり）。 */
      +'<label style="font-size:12px;color:#2E7D54;font-weight:700">支給日 <input class="finput finput-sm" data-bn="payDay" value="'+attr(b.payDay)+'" placeholder="例 2026-12-10" style="width:140px"></label>'
      +'</div>'
      +'<div style="margin:8px 0 0"><span class="help-i" data-help="bonusPrev">💡</span></div>'
      +'<div class="hint" data-bmieru-atama></div>'   /* 確定済み／未確定の 頭（字は mieru が 入れる） */
      +'</div>';
    var cards=state.employees.filter(function(e){return isActiveInMonth(e,ym);}).map(function(e){
      var c=computeBonus(e), en=bonusEntry(e), teMitei=c.taxMitei && !(shoyoAru(e) && !(byKazei(e)>0));   /* 非課税だけの 人は 源泉が 要らない＝手取りを 出す */
      var YM='—', gk=function(v){ return c.yomiMae?YM:yen(v); };   /* ★読めて いない 人の 所に 額を 出さない★ */
      var prevBox = (c.yomiMitei||c.prevMi)
        ? '<div style="font-size:11px;color:#4b6b58;margin:5px 0">前月の給与: <b>'+YM+'</b> <input class="finput num" data-bp="'+e.id+'" inputmode="numeric" value="'+attr(en.prevAfter)+'" placeholder="上書き" style="width:100px;margin-left:6px"></div>'
        : c.noPrev
        ? '<div class="cr-warn" style="margin:6px 0">⚠ <b>前月（'+esc(pm)+'）の給与から社会保険料を引いた額</b>が未取得です（賞与の税率の基準）。前月を計算・保存するか、ここに手入力してください。'+(byKazei(e)>0?'<b>入れるまで 確定できません。</b>前月に給与を払っていないか、社会保険料を引くと 0円以下になる人は 0 を入れてください。':'')+'<div style="margin-top:5px">前月の給与（社保を引いた後） <input class="finput num" data-bp="'+e.id+'" inputmode="numeric" value="'+attr(en.prevAfter)+'" placeholder="円" style="width:130px"></div></div>'
        : '<div style="font-size:11px;color:#4b6b58;margin:5px 0">前月の給与（社保を引いた後）: <b>'+yen(c.prevAfter)+'</b> '+(c.fromHistory?'（前月'+esc(pm)+'から自動）':'（手入力）')+' <input class="finput num" data-bp="'+e.id+'" inputmode="numeric" value="'+attr(en.prevAfter)+'" placeholder="上書き" style="width:100px;margin-left:6px"></div>';
      var hyojun=c.si.hyojun||0, caps='';
      if(hyojun>0&&c.si.kenpoBase<hyojun) caps+='<span class="cap-badge">健保 年573万上限</span>';
      if(hyojun>0&&c.si.koseiBase<hyojun) caps+='<span class="cap-badge">厚年 1回150万上限</span>';
      var taxLine, warn='';
      if(c.yomiMae){ taxLine='<div class="calc-line"><span>源泉所得税</span><span class="v">'+YM+'</span></div>'; }
      else if(c.szMissing){ taxLine='<div class="calc-line"><span>源泉所得税</span><span class="v">計算部品の読み込み待ち</span></div>'; warn='<div class="cr-warn" style="margin:6px 0">⚠ 賞与の<b>税・社会保険を計算する部品</b>が読み込めていません。通信が戻ってから<b>開き直して</b>ください（このままでは確定できません）。</div>'; }
      else if(c.noPrev){ taxLine='<div class="calc-line"><span>源泉所得税</span><span class="v">前月給与の入力待ち</span></div>'; }
      else if(c.tax.special && c.tax.specialComputed){ taxLine='<div class="calc-line"><span>源泉所得税（特例・月額表）</span><span class="v">'+yen(c.taxAmt)+'</span></div>'; warn='<div class="hint" style="margin:6px 0;color:#3D6B53"><b>月額表</b>で計算（前月の給与なし、または10倍超・'+(c.tax.months||6)+'か月で按分）。<span class="help-i" data-help="bonusPrev">💡</span></div>'; }
      else if(c.tax.special){ taxLine='<div class="calc-line"><span>源泉所得税</span><span class="v">月額表で要計算</span></div>'; warn='<div class="cr-warn" style="margin:6px 0">⚠ この賞与は<b>特例</b>です（前月に給与がない、または賞与が前月給与（社保後）の<b>10倍超</b>）。税額表が読み込めなかったため、源泉所得税は月額表で確認してください。<span class="help-i" data-help="bonusPrev">💡</span></div>'; }
      else { taxLine='<div class="calc-line"><span>源泉所得税'+(c.tax.rate==null?'':'（率 '+c.tax.rate+'%'+(c.tax.otsu?'・乙欄':'')+'）')+'</span><span class="v">'+yen(c.taxAmt)+'</span></div>'; }
      // 追加支給/任意控除の編集UI(月次と同じ自由度)。data-bs*/bk*=賞与の追加項目
      var sItems=(en.addShikyu||[]).map(function(it,idx){ return '<div class="bx-row">'
        +'<input class="finput bx-lbl" data-bsl="'+e.id+':'+idx+'" list="dl-bonus-shikyu" value="'+attr(it.label)+'" placeholder="項目名">'
        +'<input class="finput num bx-val" data-bsv="'+e.id+':'+idx+'" inputmode="numeric" value="'+attr(fmtN(it.value))+'" placeholder="円">'
        +'<label class="bx-hik"><input type="checkbox" data-bsh="'+e.id+':'+idx+'"'+(it.hikazei?' checked':'')+'>非課税</label>'
        +'<button class="btn-ghost bx-del" data-bsx="'+e.id+':'+idx+'" aria-label="この支給項目を削除">×</button></div>'; }).join('');
      var kItems=(en.addKojo||[]).map(function(it,idx){ return '<div class="bx-row">'
        +'<input class="finput bx-lbl" data-bkl="'+e.id+':'+idx+'" list="dl-bonus-kojo" value="'+attr(it.label)+'" placeholder="項目名">'
        +'<input class="finput num bx-val" data-bkv="'+e.id+':'+idx+'" inputmode="numeric" value="'+attr(fmtN(it.value))+'" placeholder="円">'
        +'<button class="btn-ghost bx-del" data-bkx="'+e.id+':'+idx+'" aria-label="この控除項目を削除">×</button></div>'; }).join('');
      var editor='<div class="sec-lb" style="font-size:11px;margin-top:10px">追加の支給項目<span class="hint2">任意</span></div>'+sItems
        +'<div class="addcustom"><input class="finput ac-inp" data-bsaddl="'+e.id+'" list="dl-bonus-shikyu" placeholder="例：特別賞与・寸志"><button class="btn-ghost" data-bsadd="'+e.id+'" style="padding:9px 12px">＋支給</button></div>'
        +'<div class="sec-lb" style="font-size:11px">任意の控除項目<span class="hint2">法定以外</span></div>'+kItems
        +'<div class="addcustom"><input class="finput ac-inp" data-bkaddl="'+e.id+'" list="dl-bonus-kojo" placeholder="例：親睦会費・貸付金返済"><button class="btn-ghost" data-bkadd="'+e.id+'" style="padding:9px 12px">＋控除</button></div>';
      var addSLines=(c.addShikyu||[]).map(function(it){ return '<div class="calc-line"><span>'+esc(it.label||'追加支給')+(it.hikazei?'（非課税）':'')+'</span><span class="v">'+yen(it.value)+'</span></div>'; }).join('');
      var addKLines=(c.addKojo||[]).map(function(it){ return '<div class="calc-line"><span>'+esc(it.label||'控除')+'</span><span class="v">'+yen(it.value)+'</span></div>'; }).join('');
      return '<div class="acc icard'+(shoyoAru(e)?' open':'')+'">'
        +'<div class="ic-top"><span class="acc-nm">'+esc(e.name)+'</span><span class="acc-net"'
          +((teMitei&&!c.yomiMae)?' style="color:#C0392B;font-size:12px"':'')+'>'
          +(c.yomiMae?YM:teMitei?'源泉が 未定':yen(c.net))+'</span></div>'
        +'<div style="padding:0 12px 12px">'
        +'<div class="hint" data-bmieru="'+attr(e.id)+'"></div>'
        +'<div style="display:flex;gap:8px;align-items:center;margin:6px 0"><span style="font-size:12px;color:#2E7D54;font-weight:700;min-width:54px">賞与額</span><input class="finput num" data-ba="'+e.id+'" inputmode="numeric" value="'+attr(en.amount)+'" placeholder="円" style="flex:1"></div>'
        +prevBox
        +'<div style="font-size:11px;color:#4b6b58;margin:5px 0">本年度の既往賞与（標準賞与額）累計 <input class="finput num" data-by="'+e.id+'" inputmode="numeric" value="'+attr(en.ytd)+'" placeholder="'+((c.yomiMitei||c.ytdMi)?YM:c.ytdAuto?fmtN(c.ytdVal):'0')+'" style="width:110px"> 円 <span style="color:#6E6E6E">'+(c.ytdAuto?'（当年度の確定賞与から<b>自動 '+yen(c.ytdVal)+'</b>・上書き可）':'（2回目以降のみ・健保 年573万上限用）')+'</span></div>'
        +editor
        +(caps?'<div style="margin:4px 0">'+caps+'</div>':'')+warn
        +'<div class="calc-box"><div class="ch">賞与の自動計算（標準賞与額 '+yen(hyojun)+'）<span class="help-i" data-help="hyojunbonus">💡</span></div>'
          +'<div class="calc-line"><span>賞与額</span><span class="v">'+yen(c.bonus)+'</span></div>'
          +addSLines
          +((c.yomiMae||c.si.health>0)?'<div class="calc-line"><span>健康保険</span><span class="v">'+gk(c.si.health)+'</span></div>':'')
          +((c.kaigoMi||c.si.kaigo>0)?'<div class="calc-line"><span>介護保険</span><span class="v">'+gk(c.si.kaigo)+'</span></div>':'')
          +((c.yomiMae||c.si.pension>0)?'<div class="calc-line"><span>厚生年金</span><span class="v">'+gk(c.si.pension)+'</span></div>':'')
          +'<div class="calc-line"><span>雇用保険</span><span class="v">'+gk(c.si.employ)+'</span></div>'
          +taxLine
          +addKLines
          /* ★源泉が 決まっていない人の 手取りを 額で 出さない★（司さん 2026-09-06 の 押し込みで 実測）
             ＝賞与の 源泉は ★前月給与（社保後）★で 率が 決まる（国税庁 算出率表）。
               前月が 無いと 率が 出ないので taxAmt=0 で 計算される。
             ★前は そのまま「差引支給額 ¥253,500」と 確定的に 出していた★
               ⇒ 源泉を 引かずに 振り込む＝★会社が 源泉徴収を していない事に なる★。
             ⇒ ★決まっていない事を 数字で 言わない★（[[feedback_never_say_zero_when_you_dont_have_it]]） */
          +(c.yomiMae
            ? '<div class="calc-line net tot"><span>差引支給額（手取り）</span><span class="v">'+YM+'</span></div></div>'
            : teMitei
            ? '<div class="calc-line net tot"><span>差引支給額（手取り）</span><span class="v" style="color:#C0392B">まだ 出せません</span></div>'
              +'<div class="hint" style="margin:6px 0 0;color:#C0392B">'
              +(c.szMissing
                ? '賞与の <b>税・社会保険を 計算する部品</b>が 読み込めていません。通信が戻ってから <b>開き直して</b>ください。確定できません。'
                : c.noPrev
                ? '前月の給与（社保を引いた後）が 入るまで <b>源泉所得税が 決まりません</b>ので、手取りも 出せません。上の 赤い箱に 入れてください（前月に給与を払っていないか、社会保険料を引くと 0円以下になる人は 0）。'
                : '<b>源泉所得税が 決まっていません</b>（特例・月額表で ご確認ください）ので、手取りも 出せません。')
              +'</div></div>'
            : '<div class="calc-line net tot"><span>差引支給額（手取り）</span><span class="v">'+yen(c.net)+'</span></div></div>')
        +'</div></div>';
    }).join('');
    var anyBonus=byZaiseki().some(function(e){ return byKazei(e)>0; });
    /* ★源泉が 決まっていない人が 居たら 確定させない★（司さん 2026-09-06 の 押し込みで 実測）
       ＝前月給与（社保後）が 無いと 賞与の 源泉の 率が 出ない（国税庁 算出率表）。
         そのまま 確定すると ★源泉0の 賞与が 年調と 賃金台帳に 入る★＝あとで 全部 狂う。
       ★押せない時は 理由を ボタンの 中に 出す★（黙って 無反応に しない）。 */
    var _machiNin = state.employees.filter(function(e){ return isActiveInMonth(e,ym); })
      .filter(function(e){ return !!zeiWake(e,computeBonus(e)); });
    var _machi = _machiNin.length;
    /* ★倉庫の 答えが 来るまで／つながらない 間は 賞与も 確定させない★（2026-10-14 taiketsu）
       前は 月次（soukoTomeru）だけ 止め、賞与は 押せた＝明細は 読めない 間 書かれず（件1）、札は「年調・台帳に反映」と 逆を 言い、
       読めた 後も 賞与の 行は 二度と 送られなかった（押した 時しか 送らない）。理由は ボタンの 中に 出す。 */
    var _soukoB = soukoMachi() ? '読み込み中です' : (soukoNG() ? 'クラウドに つながりません' : '');
    var _yomi = byMiteiHito().length, _yomiJi = _yomi ? (byK()==='ng' ? '前月の給与を読めません' : '読み込み中です') : '';   /* ★読めて いない 人が 居る 間は 確定させない★（YOMI-KARA-2A） */
    _bmBtn={ aru:anyBonus, tome:!!(_machi||_soukoB||_yomi), ji:(_soukoB ? '（'+_soukoB+'）' : _yomi ? '（'+_yomiJi+'）' : _machi
          ? '（'+_machi+'名の 源泉が 決まっていません）'
          : '（年調・台帳に反映）') };
    var footer = anyBonus
      ? '<div class="card" style="padding:12px;margin-top:6px"><div data-bkaku>'+bmBtnHTML(0)+'</div>'
        +((_machi&&!_yomi)
          ? '<div class="cr-warn" style="margin:8px 0 0">⚠ <b>'+_machi+'名</b>は 前月の給与（社保を引いた後）が 無いので'
            +' <b>源泉所得税が 決まりません</b>（賞与の 源泉は 前月給与で 率が 決まります／特例は 月額表）。'
            +'このまま 確定すると <b>源泉0の 賞与</b>が 年末調整と 賃金台帳に 入ります。'
            +'<br>各人の 赤い箱に 前月の額を 入れるか、前月を 計算して 確定してください。'
            +'（特例で「月額表で要計算」と 出ている人は その額を 確かめてから）</div>'
          : '')
        +'<div style="margin-top:8px;display:flex;justify-content:flex-end"><button class="btn-ghost" data-bonus-harau="1" style="padding:8px 12px;font-size:12px">賞与支払届をExcel出力</button></div>'
        /* ★電子申請の CSV★（2026-09-05）＝Excel の 下に 出す */
        +shoyoCsvBox(bonusHarauRows())
        +'</div>'
      : '<div data-bkaku></div>';   /* 0円に 直す 人が 居れば 札が 着いた 拍に 釦が 入る */
    host.innerHTML=bonusStaleWarn()+bonusPayDayEmptyWarn()+bonusItemSuggestHTML()+head+(cards||'<p class="hint">対象の従業員がいません。</p>')+byJiHTML()+footer;
    tasumae.forEach(function(t){ $$('[data-'+t.s+']',host).forEach(function(x){ if(x.dataset[t.s]===t.id) x.value=t.v; }); });
    mieru();
    bmEgaita('input');
    bkMiru();
  }
  /* ═══ ★賞与の「確定済み／未確定」を 倉庫の 行から 出す★（2027-01-01 BONUS-MIERU v6）═══
     言うのは「その 時刻に 倉庫に 行が 在ったか」だけ（送った・落ちたの 見立ては 人ごとには 言わない）。
     ★持つ物は state の 外★＝端末の 写しにも 倉庫にも 入れない（閉じたら 消える）。 */
  var BM_MACHI_MS=30000;     /* 保存の 返事を 待つ 上限 */
  var _bmBtn={ aru:false, tome:false, ji:'' };   /* 最後に 描いた 確定の 釦（灰色と 字は renderBonus が 決める） */
  /* ★確定の 釦は ここ 1つ★。n＝0円に 直す 人の 数（札の 読みから・読めて いない 間は 0） */
  function bmBtnHTML(n){
    if(!_bmBtn.aru && !n) return '';
    var naka=!_bmBtn.aru ? '<span class="kugiri">（0円に直す '+n+'名）</span>'
      : '<span class="kugiri">'+_bmBtn.ji+'</span>'+((n&&!_bmBtn.tome)?'<span class="kugiri">・0円に直す '+n+'名</span>':'');
    var b='<button class="btn-primary" data-confirm-bonus style="width:100%"'+((_bmBtn.aru&&_bmBtn.tome)?' disabled':'')+'>この賞与を確定'+naka+'</button>';
    return _bmBtn.aru ? b : '<div class="card" style="padding:12px;margin-top:6px">'+b+'</div>';
  }
  var _bmBan=0;              /* 番号＝進めると 前の 結果は 使えない */
  var _bmKekka=null;         /* 結果 1つ＝{ ban, kuchi, ym, k:'yomi'|'gyou'|'ng', rows, toki }。★読み 1本ごとに 新しい 物★ */
  var _bmOkuri={};           /* 送信中＝口＋月ごとの { kazu, kire:待ち切れの 旗, tm:30秒の 呼び出し } */
  function bmKuchi(){ return Store.kakuKuchi ? Store.kakuKuchi() : null; }
  function bmKagi(){ return String(window.Store ? bmKuchi() : null)+'|'+bonusYmOf(); }
  function bmOnaji(o){ return !!o && o.ban===_bmBan && o.kuchi===bmKuchi() && o.ym===bonusYmOf(); }   /* ★使える 結果か★ */
  function bonusDeteru(){ var s=$('#scr-input'); return !!(s && s.classList.contains('active') && state.inputMode==='bonus'); }
  /* ★番号を 進めてから 出し直す★（賞与が 出て いない 時は 番号だけ＝次に 出た 時 mieru が 必ず 読む） */
  function bmSusumu(){
    _bmBan++; if(!bonusDeteru()) return;
    try{ mieru(); }catch(e){ console.error('★賞与の 確定済みの 字が 出せません★', e); }   /* ★字の 失敗で 確定・送信中の 数を 止めない★ */
  }
  function bmYomu(){
    var mono={ ban:_bmBan, kuchi:bmKuchi(), ym:bonusYmOf(), k:'yomi', rows:null, toki:null };
    _bmKekka=mono;
    var kaeri=function(k, rows){
      if(_bmKekka!==mono) return;   /* ★自分の 置いた 物で ない＝捨てる★（番号の 一致では 前の 読みと 見分けられない） */
      if(bmOnaji(mono)){ mono.k=k; mono.rows=rows; mono.toki=new Date(); }
      else _bmKekka=null;           /* 月・口・番号が 動いた＝「無し」に 戻す（次に 出た 時 必ず 読む） */
      if(bonusDeteru()) mieru();
    };
    Promise.resolve().then(function(){ return Store.bonusKakuteiOf(mono.ym).catch(function(e){ console.error('★賞与の 確定済みを 読めません★', e); throw e; }); })
      .then(function(r){ kaeri('gyou', r.rows); }, function(){ kaeri('ng', null); })   /* ★失敗は 画面に 言う★ */
      .catch(function(e){ console.error('★賞与の 確定済みの 字が 出せません★', e); });
  }
  /* 人の 札（決め5）。返り＝{ k:'sumi'|'mada'|'', html } */
  function bmFuda(e, gyou){
    if(!gyou) return byKazei(e)>0 ? { k:'mada', html:'未確定' } : { k:'', html:'' };
    var net=gyou.data&&gyou.data.net, tsuki='';
    if(typeof net!=='number' || !isFinite(net)) return { k:'sumi', html:'確定済み：額が読めません' };
    if(!(byKazei(e)>0) && !gyouAru(gyou.data)) return { k:'sumi', html:'確定済み：賞与 ¥0' };
    if(zeroUchi(e)) tsuki='（確定すると 0円に直します）';
    else if(!shoyoAru(e)) tsuki=byKara((((state.bonus&&state.bonus.byEmp)||{})[e.id]||{}).amount)?'（今の欄は空です。0円に直す時は 0 と入れて確定）':'（今の欄は空です）';
    else { var c=computeBonus(e); if(!zeiWake(e,c) && !c.yomiMitei && c.net!==net) tsuki='（今の欄の額と違います）'; }
    return { k:'sumi', html:'確定済み：手取り '+yen(net)+(tsuki?'<span class="kugiri">'+tsuki+'</span>':'') };
  }
  /* ★出す所は ここ 1つ★＝字だけ 差し替える（renderBonus を 呼ばない＝打ちかけの 欄を 消さない）。上から 先に 当たる 1つ（決め3） */
  function mieru(){
    var atama=$('#bonus-view [data-bmieru-atama]'); if(!atama) return;
    var MACHI='確かめています', mou=' <button class="btn-ghost" data-bmieru-mou style="padding:8px 12px;font-size:12px">もう一度</button>', NG='確定済みか読み込めません'+mou;
    var ji='', fuda={}, ok=null, okuri=null;
    if(!window.Store) ji='';
    else if(soukoMachi()) ji=MACHI;
    else if(soukoNG()) ji=NG;
    else if(bmKuchi()==null) ji='';
    else if((okuri=_bmOkuri[bmKagi()]) && okuri.kazu>0 && !okuri.kire) ji=MACHI;
    else {
      if(!bmOnaji(_bmKekka)) bmYomu();
      if(_bmKekka.k==='yomi') ji=MACHI;
      else if(_bmKekka.k==='ng') ji=NG;
      else ok=_bmKekka;
    }
    if(ok){
      var ym=ok.ym, by={}, sumi=0, mada=0, soto=0;
      ok.rows.forEach(function(r){ by[r.employee_id]=r; });
      state.employees.filter(function(e){ return isActiveInMonth(e,ym); }).forEach(function(e){
        var f=bmFuda(e, by[e.id]); fuda[e.id]=f.html; delete by[e.id];
        if(f.k==='sumi') sumi++; else if(f.k==='mada') mada++; });
      soto=Object.keys(by).length;
      var mate=!!(okuri && okuri.kazu>0);   /* 旗が 立って いる＝30秒 過ぎても 返事が 来ない */
      if(sumi||mada||soto||mate){
        ji=esc(Number(ym.slice(0,4))+'年'+Number(ym.slice(5,7))+'月支給：')+'<span class="kugiri">確定済み '+sumi+'名・未確定 '+mada+'名</span><span class="kugiri">（'
          +('0'+ok.toki.getHours()).slice(-2)+':'+('0'+ok.toki.getMinutes()).slice(-2)+' 確認）</span>'
          +(soto?'<div>ほかに確定済み '+soto+'名<span class="kugiri">（この月の在籍の外）</span></div>':'')
          +(mate?'<div>保存の返事がまだ来ていません'+mou+'</div>':'');
      }
    }
    atama.innerHTML=ji;
    var waku=$('#bonus-view [data-bkaku]'), btn=bmBtnHTML(ok?zeroHito(ok.rows).length:0);
    if(waku && waku._btn!==btn){ waku._btn=btn; waku.innerHTML=btn; }   /* ★釦の 所だけ・変わった 時だけ★ */
    $$('#bonus-view [data-bmieru]').forEach(function(x){ x.innerHTML=fuda[x.dataset.bmieru]||''; });
  }
  /* ★賞与の 確定を 送る★＝押した 拍で 数を 1 足し、決着（失敗・例外・早い return も）で 必ず 1 引く。30秒は 呼び出しで 抜ける（時計の 引き算で 判じない） */
  function bonusOkuru(rows){
    var kagi=bmKagi(), o=_bmOkuri[kagi]||(_bmOkuri[kagi]={ kazu:0, kire:false, tm:null }), p=null, bk={ kagi:kagi, no:++_bkNo, hito:[] };
    o.kazu++; o.kire=false; clearTimeout(o.tm);
    o.tm=setTimeout(function(){ o.kire=true; bmSusumu(); }, BM_MACHI_MS);
    try{ p=saveBonusPayslips(rows, bk); }catch(e){ console.error('★賞与の 保存が その場で 転びました★', e); }
    bmSusumu();
    var owari=function(){ o.kazu--; if(o.kazu===0){ clearTimeout(o.tm); delete _bmOkuri[kagi]; } bmSusumu(); try{ bkDasu(bk); }catch(e){ console.error('★計算し直した 人の 帯が 出せません★', e); } };
    Promise.resolve(p).then(owari, owari);
  }
  // 賞与を pay_payslips に kind='bonus' で保存(年末調整の年集計・賃金台帳が拾う)。賞与額0は保存しない。
  //  ★定時決定/前月比は賞与を除外して集計する(取得側フィルタ)ので、この保存は法令上の月額報酬に混入しない。
  //  返り＝各人の保存の約束（失敗も決着）を束ねた約束。送った人が0なら直ぐ決着。
  /* ═══ ★賞与の［確定］［Web公開］＝倉庫を 読み直し、画面に 最後に 描いた 額と 同じ 時だけ 進む★（2027-01-02 YOMI-KARA-2D-1a v4）═══
     開いた 後に 別の 端末で 前月の 給与や 前の 賞与が 直ると、古い 税・社保の まま 確定・公開が 出ていた。
     比べる物は 1つ＝在籍の 全員の 計算の 結果を 字に した物。 */
  var _bmEgaita=null;   /* 最後に 描いた 額。書くのは renderBonus の 終わりと、印刷の 画面が 出ている 時の doPreview・振込の 画面が 出ている 時の renderFuri だけ（input では 書かない） */
  function bmKekka(hyou){ return JSON.stringify(byZaiseki().map(function(e){ var c, s; try{ c=computeBonus(e, hyou); s=c.si||{}; }catch(_){ return [e.id,'ochi']; }   /* 計算が 投げた 人で 振込の 画面を 転ばせない */
    return [e.id, c.totalGross, s.health, s.kaigo, s.pension, s.employ, c.taxAmt, c.net, !!c.noPrev, !!c.taxMitei, !!c.szMissing]; })); }
  function bmShirushi(){ return byKagi()+'|'+((state.bonus||{}).payDay||'')+'|'+byBan(); }   /* 口・支給月・支給日・読みの 番号 */
  function bmEgaita(gamen){ _bmEgaita={ gamen:gamen, shirushi:bmShirushi(), ji:bmKekka() }; }
  function bmMama(E, gamen){ return !!E && E.gamen===gamen && (gamen==='input'||state.printMode==='bonus') && E.shirushi===bmShirushi() && E.ji===bmKekka(); }
  function bmMiteiJi(n){ return '源泉所得税・社会保険が まだ 決まっていない人が '+n+'名 います。\n\n'; }
  var BM_KAWATTA='画面が変わりました。額を見て、もう一度押してください',
      BM_NAOTTA='前月の給与か今年度の賞与が変わっていたので、計算し直しました。額を見て、もう一度押してください';
  /* 止める＝描き直して 字を 出す。★公開は 全員に 出る★ので、1人を 選んで いたら 全員に 戻して 見せる。返り＝窓が 閉じた 約束 */
  function bmTomeru(naze, gamen, hyou){
    if(naze!=='kawatta' && naze!=='naotta') return uiAlert('まだ出していません。\n'+(KAKUTEI_TOME_JI[naze]||KAKUTEI_TOME_JI.tsushin));
    if(naze==='naotta') _by={ k:'ok', kagi:byKagi(), ban:_by.ban+1, prev:hyou.prev, ytd:hyou.ytd }; else byMiru();
    if(gamen==='print'){ state._printEmpId=null; var sel=$('#p-emp'); if(sel) sel.value='__all'; }
    try{ bonusEgaku(true); }catch(e){ console.error('★止めた 後の 描き直しが 転びました★', e); return uiAlert('まだ出していません。\n'+KAKUTEI_TOME_JI.hiraki); }   /* ★黙って 止まらない★ */
    return uiAlert(naze==='naotta'?BM_NAOTTA:BM_KAWATTA);
  }
  /* ★取り消しの 便が 飛んで いる 間は 確定と Web公開を 出さない★（SHOYO-OKURI-KAZU 決め3）＝後から 着いた 便で 取り消した 明細が また 見える。振込は 止めない。止めた＝true */
  function bmToriMachi(gamen){
    if(gamen==='furi' || !(window.Store&&Store.shoyoOkuri&&Store.shoyoOkuri().tori>0)) return false;
    uiAlert('取り消しの 送信が 終わっていません。少し 待って もう一度 押してください'); return true;
  }
  /* ★前の 確定・公開の 便が 飛んで いる 間は 確定を 始めない★（SHOYO-ZERO-UE 決め6）＝後から 着いた 前の 便が 0円を 元の 額に 戻す。止めた＝true */
  function bmOkuriMachi(gamen){
    if(gamen!=='input' || !(window.Store&&Store.shoyoOkuri&&Store.shoyoOkuri().okuri>0)) return false;
    uiAlert('前の確定の送信が 終わっていません。少し 待って もう一度 押してください。終わらない時は 画面を 開き直してください'); return true;
  }
  /* ══ BONUS-ICHIDO：確定の 1押しで 新しい 額まで 通す ══ 前月の 給与か 今年度の 賞与が 変わって いたら、同じ 行が 2回 続けて 読めるまで 待つ（3秒おき・読み直しは 3回まで・押してから 30秒まで） */
  var BK_KAI=3, BK_JI='前月の給与か賞与が変わりました。確かめています';
  function bkMachiMs(){ return window.__BK_MACHI_MS__!=null ? window.__BK_MACHI_MS__ : 3000; }   /* 自動保存 0.5秒＋読み 0.7秒×2 より 長く */
  function bkKagiriMs(){ return window.__BK_KAGIRI_MS__!=null ? window.__BK_KAGIRI_MS__ : 30000; }
  /* その人の 計算に 使う 行（手で 打って ある 欄の 分は 使わない） */
  function bkTsukau(e, rows, ym){
    var en=bonusEntry(e), pm=prevYmOf(ym), fy=byNendo(ym);
    return (rows||[]).filter(function(r){ var d=r&&r.data; if(!d || r.employee_id!==e.id) return false;
      return d.kind!=='bonus' ? (r.ym===pm && byKara(en.prevAfter)) : (String(r.ym)>=fy && String(r.ym)<ym && byKara(en.ytd)); });
  }
  function bkGyouJi(rows, ym){ return JSON.stringify(byZaiseki().filter(byIru).map(function(e){ return [e.id, bkTsukau(e, rows, ym).map(function(r){ return JSON.stringify([r.ym, r.data]); }).sort()]; })); }
  /* 新しい 表で 出して よいか。返り＝null（よい）／止める 訳 */
  function bkDame(E, miseta, rows, hyou, gyou, ym){
    if(!bmMama(E, 'input')) return 'kawatta';
    var mae={}; JSON.parse(E.ji).forEach(function(a){ mae[a[0]]=JSON.stringify(a); });
    var ima={}; JSON.parse(bmKekka(hyou)).forEach(function(a){ ima[a[0]]=JSON.stringify(a); });
    var hito=byZaiseki();
    /* 額が 変わる 人の 元の 行が 確定前・前月の 行が 消えた＝人が 見て 決める */
    if(hito.some(function(e){ if(mae[e.id]===ima[e.id]) return false;
      if(bkTsukau(e, rows, ym).some(function(r){ return String(r.data.confirmed)==='false'; })) return true;
      return byKara(bonusEntry(e).prevAfter) && _by.prev[e.id]!=null && hyou.prev[e.id]==null; })) return 'naotta';
    if(hito.some(function(e){ if(!(byKazei(e)>0)) return false; try{ var c=computeBonus(e, hyou); return !!c.taxMitei || !(c.net>0); }catch(_){ return true; } })) return 'naotta';
    if(!zeroOnaji(miseta, gyou)){ _bmBan++; return 'naotta'; }   /* 札も 読み直す */
    return null;
  }
  /* owari({naze,hyou,gyou,kae}) は ★必ず 1回・決めた 拍の まま★ 呼ぶ */
  function bkMatsu(E, ym, miseta, t0, hajime, owari){
    var sunda=false, kai=0, mae=null, hyou=null, gyou=null, tm=null, kagiri=null;
    var sumu=function(naze, kae){
      if(sunda) return; sunda=true; clearTimeout(tm); clearTimeout(kagiri);
      if(naze==='naotta'){ try{ if(!bmMama(E, 'input')) naze='kawatta'; }catch(e){ naze='tsushin'; console.error(e); } }   /* ★違う 口・月の 画面に この 表を 入れない★ */
      owari({ naze:naze, hyou:hyou, gyou:gyou, kae:!!kae });
    };
    var kireta=function(){ return Date.now()-t0>=bkKagiriMs(); };
    var mamoru=function(f){ return function(a){ if(sunda) return; try{ f(a); }catch(e){ console.error('★賞与の 読み直しの 比べが 転びました★', e); sumu('tsushin'); } }; };
    var miru=mamoru(function(rows){
      hyou=byHyou(rows, ym); gyou=zeroGyou(rows, ym);
      var dame=bkDame(E, miseta, rows, hyou, gyou, ym); if(dame) return sumu(dame);
      if(kireta()) return sumu('naotta');
      var ji=bkGyouJi(rows, ym);
      if(mae!==null && ji===mae) return sumu(null, bmKekka(hyou)!==E.ji);   /* 落ち着いた。画面と 同じ 額に 戻って いたら 今まで 通り 出す */
      mae=ji;
      if(kai>=BK_KAI) return sumu('naotta');
      tm=setTimeout(yomu, bkMachiMs());
    });
    var yomu=mamoru(function(){
      if(kireta()) return sumu('naotta');
      kai++;
      bySouko(ym).then(miru, mamoru(function(e){ console.error('★賞与を 出す 前の 読み直しが できません★', e); sumu((e&&e.naze)||'tsushin'); }));
    });
    mamoru(function(){ if(_ooi) _ooi.el.firstChild.textContent=BK_JI; })();
    kagiri=setTimeout(function(){ sumu('naotta'); }, Math.max(0, bkKagiriMs()-(Date.now()-t0))+20);   /* 読みが 返らない 時も 終わる */
    miru(hajime);
  }
  /* 額が 変わった 人＝保存が 着いたら 帯に 名前を 出す。口＋支給月ごと・この 画面を 開いて いる 間だけ */
  var _bkK={};
  function bkKaeru(hyou){
    var furui={ prev:_by.prev, ytd:_by.ytd }, kagi=bmKagi(), k=_bkK[kagi]||(_bkK[kagi]={});
    var gaku=function(e, h){ try{ var c=computeBonus(e, h); return JSON.stringify([c.prevAfter, c.ytdVal, c.net]); }catch(_){ return 'ochi'; } };
    byZaiseki().filter(byIru).forEach(function(e){ if(gaku(e, furui)!==gaku(e, hyou)) k[e.id]=true; });
    _by={ k:'ok', kagi:byKagi(), ban:_by.ban+1, prev:hyou.prev, ytd:hyou.ytd };
    bonusEgaku(true);
    if(_oshiIma) _oshiIma.input=byBan();   /* この 押しは 新しい 額を 出す 押し */
  }
  /* ── 帯「◯人の額を計算し直しました」── */
  var _bkNo=0, _bkDeteru=null;   /* 送りの 番号／出て いる 帯の 口＋支給月 */
  /* 1人の 便の 返事を 受ける。bk＝この 送り（無ければ 何も しない） */
  function bkUke(bk, e, zero){
    var k=null, koho=null;
    try{ k=bk&&_bkK[bk.kagi]; if(k && k[e.id] && !zero && byIru(e)){ koho={ namae:e.name||'', tsuita:false }; bk.hito.push(koho); } }
    catch(x){ console.error('★帯の 控えが 転びました★', x); }
    return function(r){
      try{ if(k && !(r && r.ok===false)){ delete k[e.id]; if(koho) koho.tsuita=true; } }
      catch(x){ console.error('★帯の 控えが 転びました★', x); }
      return r;
    };
  }
  function bkOkuru(bk, e, zero, ym, data, kind){ return Store.savePayslip(ym, e.id, data, kind).then(bkUke(bk, e, zero)); }
  function bkDasu(bk){
    var l=bk.hito.filter(function(h){ return h.tsuita; }), el=$('#bk-obi');
    if(!l.length || !el || bk.no!==_bkNo || !bonusDeteru() || bmKagi()!==bk.kagi) return;
    el.innerHTML='<div class="bk-naka"><div>'+l.length+'人の額を計算し直しました</div><div class="bk-na">'+l.map(function(h,i){ return '<span>'+esc(h.namae)+'さん'+(i<l.length-1?'、':'')+'</span>'; }).join('')+'</div></div><button type="button" class="bk-x" aria-label="閉じる">×</button>';
    el.querySelector('.bk-x').addEventListener('click', bkKesu);
    el.hidden=false; _bkDeteru=bk.kagi; document.documentElement.classList.add('bk-deteru'); bkFit();
  }
  function bkKesu(){
    _bkDeteru=null; var el=$('#bk-obi'); if(el){ el.innerHTML=''; el.hidden=true; }
    document.documentElement.classList.remove('bk-deteru'); bkFit();
  }
  function bkMiru(){ if(_bkDeteru!==null && (!bonusDeteru() || bmKagi()!==_bkDeteru)) bkKesu(); }
  function bkFit(){
    var el=$('#bk-obi'), h=(el&&!el.hidden)?Math.ceil(el.getBoundingClientRect().height):0;
    document.documentElement.style.setProperty('--bk-h', h+'px');
  }
  /* E＝★押した 拍の 一番 初め★に 取った _bmEgaita（欄を 外すと change→renderBonus が 書き替える・窓の 間に 法定率の 返事が 描き直す） */
  function bonusTashikame(E, gamen, dasu){
    if(_ooi) return;
    var t0=Date.now();   /* ★押した 拍★＝待つ 上限は ここから */
    var miseta=_bmKekka;   /* ★押した 拍に 見せて いた 札★ */
    var ae=document.activeElement; if(ae && ae!==document.body && ae.blur) ae.blur();
    if(!bonusYomeru(gamen)) return;
    if(bmToriMachi(gamen) || bmOkuriMachi(gamen)) return;
    /* ★振込の ファイルは ここを 見ない★＝呼ぶ 前に 名前入りの 字（furiZeiTomeru・furiKeisanOchiKaku）で 止めて いる */
    var mitei=gamen==='furi'?[]:byZaiseki().filter(function(e){ if(!(byKazei(e)>0)) return false; try{ return computeBonus(e).taxMitei; }catch(_){ return true; } });
    if(mitei.length){   /* ★公開も 止める★＝源泉0円の 明細が 従業員に 届いて いた */
      if(gamen==='print') uiAlert('まだ公開していません。\n'+bmMiteiJi(mitei.length)+'賞与の入力画面の 案内に従って 直してから、もう一度 公開してください。','公開できません');
      else uiAlert(bmMiteiJi(mitei.length)+BM_KAKUTEI_ATO,'確定できません');
      return;
    }
    if(!bmMama(E, gamen)){ bmTomeru('kawatta', gamen); return; }
    var iru=byZaiseki().some(byIru);
    if(!iru && gamen!=='input'){ dasu(); return; }   /* 倉庫の 読みに 依る 人が 居ない（★確定は 必ず 読む★＝0円に 直す 人の 前の 行が 要る） */
    var ym=bonusYmOf(), gyou=null, cf=!state._conflictHako, hyou=null, naze='tsushin', ato=null, p, moto=null;
    var orosu=function(){ if(cf){ cf=false; state._conflictHako=false; } };   /* ★自分が 立てた 時だけ 下ろす★ */
    /* 覆いを 外して、止めるか 出すか を 決める。★比べた 拍と 同じ 拍で 呼ぶ★。kae＝新しい 表に 替えてから 出す（BONUS-ICHIDO 決め5） */
    var owaru=function(kae){
        try{ if(kae) bkKaeru(hyou); }
        catch(e){ naze='hiraki'; console.error('★新しい 額の 描き直しが 転びました★', e); }
        finally{ ato=_ooiHazusu(); }   /* ★どの 終わり方でも 必ず 外す★ */
        try{ if(!naze){ orosu(); if(bonusYomeru(gamen) && !bmToriMachi(gamen) && !bmOkuriMachi(gamen)) dasu(gamen==='input'?gyou:undefined); } }
        finally{ _tameOkuru(ato); }   /* ★出す 処理より 後★ */
        if(naze) return bmTomeru(naze, gamen, hyou);
    };
    if(cf) state._conflictHako=true;
    try{ _ooiDasu(); p=Promise.resolve(bySouko(ym)); }catch(e){ p=Promise.reject(e); }
    p.then(function(rows){ moto=rows; hyou=byHyou(rows, ym); gyou=zeroGyou(rows, ym); })
      .catch(function(e){ naze=(e&&e.naze)||'tsushin'; console.error('★賞与を 出す 前の 読み直しが できません★', e); })
      .then(function(){
        try{ if(hyou) naze=!bmMama(E, gamen)?'kawatta':((iru && bmKekka(hyou)!==E.ji)?'naotta':null);
          if(hyou && !naze && gamen==='input' && !zeroOnaji(miseta, gyou)){ naze='kawatta'; _bmBan++; } }   /* 札も 読み直す */
        catch(e){ naze='tsushin'; console.error('★賞与を 出す 前の 比べが 転びました★', e); }
        if(naze!=='naotta' || gamen!=='input') return owaru();
        /* ★確定だけ★＝もう一度 押させずに、落ち着くまで 読み直して 新しい 額で 出す（BONUS-ICHIDO） */
        return new Promise(function(ok, ng){
          bkMatsu(E, ym, miseta, t0, moto, function(r){ naze=r.naze; hyou=r.hyou; gyou=r.gyou; try{ ok(owaru(r.kae)); }catch(e){ ng(e); } });
        });
      })
      .catch(function(e){ console.error('★賞与を 出す 処理が 転びました★', e); })
      .then(orosu);
  }
  var BM_KAKUTEI_ATO='0円のまま 賞与を 確定すると 年末調整と 賃金台帳が 狂うため、確定しません。\n各行の 案内に従って 直してから もう一度 確定してください。';
  /* gyou＝押した 後に 読んだ その 月の 確定済みの 賞与の 行（無ければ 0円に 直す 人は 無し） */
  function saveBonusPayslips(gyou, bk){
    var yaku=[];
    if(!(window.Store&&Store.savePayslip)) return Promise.resolve(yaku); var ym=bonusYmOf(); if(!ym) return Promise.resolve(yaku);
    /* ★前月の給与か 累計を 読めて いない 人が 居たら 1行も 書かない★（YOMI-KARA-2A 決め7 の 二重の 守り） */
    if(byMiteiHito().length){ var _ye=new Error('前月の給与か今年度の賞与を読めていないので、賞与を保存していません'); console.error('★賞与を 保存して いません★', _ye); return Promise.reject(_ye); }
    /* ★確定の門を save層にも置く（ボタンの disabled 1枚に頼らない・「門は引き継がれない」）★（2026-10-08 (a)2）
       源泉/社保が 未定(taxMitei=前月給与待ち／計算部品(ShoyoZei)が無い／特例月額表)の人が 1人でも 居たら、
       0社保0税の 賞与が 年調・賃金台帳に 混入するので ★保存しない★（司さん原則＝計算できないなら 止めて警告）。 */
    var _machi=state.employees.filter(function(e){ return isActiveInMonth(e,ym) && byKazei(e)>0; })
      .filter(function(e){ try{ return computeBonus(e).taxMitei; }catch(_){ return true; } });
    if(_machi.length){ uiAlert(bmMiteiJi(_machi.length)+BM_KAKUTEI_ATO,'確定できません'); return Promise.resolve(yaku); }
    state.employees.filter(function(e){ return isActiveInMonth(e,ym); }).forEach(function(e){
      if(!(byKazei(e)>0)) return;
      try{ var c=computeBonus(e); var si=c.si||{};
        var shikyu=[{label:'賞与',value:c.bonus,hikazei:false}]; (c.addShikyu||[]).forEach(function(it){ shikyu.push({label:it.label||'追加支給',value:it.value,hikazei:!!it.hikazei}); }); // 課税/非課税を保持=年調の課税集計が正確に
        yaku.push(bkOkuru(bk, e, false, ym, { name:e.name, shikyuTotal:c.totalGross, kazei:c.base, net:c.net,
          confirmed:true, // 賞与は「賞与を確定」でのみ保存=常に確定済み
          hyojun:num(si.hyojun), // 標準賞与額=健保573万 年度累計(ytd)の自動集計に使う
          shikyu:shikyu, tax:num(c.taxAmt),
          siTotal:si.total||0, si:{ health:num(si.health), kaigo:num(si.kaigo), pension:num(si.pension), employ:num(si.employ) },
          dept:(e.dept||'') }, 'bonus')
          .catch(saveFailed));       /* ★約束の失敗は ここでしか捕まらない★ */
      }catch(_e){ console.error('★賞与の 保存が その場で 転びました★', _e); saveFailed(_e); }
    });
    /* ★0円に 直す 人＝行は 消さず 確定済みの 0円で 上書き★（非課税の 額は 書かない＝書くと 労働保険の 賃金が 増える） */
    zeroHito(gyou).forEach(function(e){
      yaku.push(bkOkuru(bk, e, true, ym, { name:e.name, shikyuTotal:0, kazei:0, net:0, confirmed:true, hyojun:0,
        shikyu:[{label:'賞与',value:0,hikazei:false}], tax:0, siTotal:0, si:{ health:0, kaigo:0, pension:0, employ:0 }, dept:(e.dept||'') }, 'bonus')
        .catch(saveFailed));
    });
    return Promise.all(yaku);   /* どれも .catch 済み＝失敗も 決着 */
  }
  // 賞与支払届(被保険者賞与支払届): 当月の賞与から 賞与額(通貨=社保対象賞与)・標準賞与額(1000円未満切捨) を届の一覧に。
  //  出典=日本年金機構「被保険者賞与支払届」。整理番号は従業員マスタの hokenshaNo・マイナンバーは扱わない(届は整理番号/基礎年金番号)。現物は通貨のみ。
  var BONUS_HARAU_COLS=['被保険者整理番号','氏名','生年月日','賞与支払年月日','賞与額(通貨)','賞与額(現物)','合計','標準賞与額','備考'];
  /* ★★被保険者整理番号を 出口へ 流す 1か所（2026-09-14）★★
     ★これを 入れる 前は 6つの 出口が すべて '' の 決め打ち★だった。
     ★電子申請の CSV 側は 前から e.hokenshaNo を 読んでいた★（項番8 ほか）ので、
     ★同じ画面が 出す CSV と 表/Excel で 中身が ずれる★形に なっていた。
     ⇒ ★取り出しは ここ 1か所★。★2か所に 書くと 必ず ずれる★
        （[[feedback_mihon_no_michi_ga_futatsu_aru_toki_katahou_dake_naosu_na]]）。
     ★この時点では 入れる 欄が まだ 無い★＝どの人も 空＝★出る物は 1文字も 変わらない★。
     （欄は 次の 1本で 足す＝どの 時点で 止まっても 客に 嘘が 出ない 順番） */
  function seiriNoOf(x){ return (x && x.emp && x.emp.hokenshaNo) || ''; }
  function bonusHarauRows(){
    var ym=bonusYmOf(), payDay=String((state.bonus&&state.bonus.payDay)||'').trim();
    return state.employees.filter(function(e){ return isActiveInMonth(e,ym) && byKazei(e)>0; }).map(function(e){
      var c=computeBonus(e), si=c.si||{}, tsuka=num(c.base), en=bonusEntry(e); // 社保対象賞与=課税賞与総額
      var notes=[]; if(!payDay)notes.push('賞与支払日を入力してください'); if(isOver70(e,ym+'-01'))notes.push('70歳以上'); if(c.yomiMitei)notes.push('健保 年573万上限は未確認'); else if(c.si.kenpoBase<si.hyojun)notes.push('健保 年573万上限'); if(c.si.koseiBase<si.hyojun)notes.push('厚年 150万上限');
      // 賞与支払年月日は様式で年月日必須=支払日未入力なら空にして要入力(月だけの値を出さない)
      /* ★現物と 標準賞与額★（2026-09-05）
         ★元は genbutsu:0 の 打ち込み／goukei:tsuka（★1,000円未満を 切り捨てていなかった★）
         ★原文★ 賞与支払届の 項目表（csv265.pdf）項番14
           「★合計（賞与額）＝((通貨によるものの額＋現物によるものの額)÷1000)×1000★」
           「★合計（賞与額）≧'1000'★」 */
      var gb=num(en.genbutsu);
      var gk=(window.TodokedeCsv&&TodokedeCsv.shoyoGoukei)?TodokedeCsv.shoyoGoukei(tsuka, gb):(Math.floor((tsuka+gb)/1000)*1000);
      return { emp:e, name:e.name||'', kana:e.kana||'', birthYmd:e.birthYmd||'', payDate:payDay||'',
        tsuka:tsuka, genbutsu:gb, goukei:gk, hyojun:num(si.hyojun), over70:isOver70(e,ym+'-01'), note:notes.join('／') };
    });
  }
  /* ★賞与支払届の 電子申請 CSV に 渡す物★（2026-09-05）
     ★算定・月変と 同じ 形★＝事業所は 会社情報から、人は 賞与の 画面が 持っている 額から。 */
  function shoyoCsvInput(x){
    var c=state.company||{}, e=x.emp||{};
    var sk=(window.TodokedeCsv&&TodokedeCsv.splitSeiriKigou)?TodokedeCsv.splitSeiriKigou(c.seiriKigou):null;
    return {
      jimusho:{ todofuken:(window.TodokedeCsv?TodokedeCsv.KEN_CODE[c.pref]:'')||'',
        gunshiku:sk?sk.gunshiku:'', kigou:sk?sk.kigou:'', jigyoshoNo:c.jigyoshoNo||'',
        zipOya:hanSuji(c.zip).replace(/[^0-9]/g,'').slice(0,3), zipKo:hanSuji(c.zip).replace(/[^0-9]/g,'').slice(3,7),
        address:c.addr||'', name:c.name||'', nushi:c.nushi||'',
        tel1:String(c.tel||'').split('-')[0]||'', tel2:String(c.tel||'').split('-')[1]||'', tel3:String(c.tel||'').split('-')[2]||'' },
      emp:{ seiriNo:e.hokenshaNo||'', kana:e.kana||e.furiKana||x.kana||'', kanji:e.name||x.name||'', birthYmd:e.birthYmd||x.birthYmd||'' },
      harauYmd: x.payDate||'',
      /* ★今日は 画面が 渡す★（lib は 時計を 持たない＝headless の 決まり）
         原文＝「『賞与支払年月日』≦『システムチェック実施日』であること」 */
      kyou: new Date().toISOString().slice(0,10),
      tsuka: x.tsuka||0, genbutsu: x.genbutsu||0,
      bikou:{ over70: !!x.over70 }
    };
  }
  /* ★落とす箱★（★出せない人は 名前を 挙げて 知らせ、ファイルに 入れない★） */
  function shoyoCsvBox(rows){
    if(!window.TodokedeCsv) return '';
    var maru=[]; rows.forEach(function(x){ maru=maru.concat(TodokedeCsv.shoyoWarn(shoyoCsvInput(x))); });
    var deru=rows.filter(function(x){ return TodokedeCsv.dasuKaShoyo(shoyoCsvInput(x)); });
    return '<div class="card" style="margin-top:10px"><div class="card-h">電子申請用の CSV（年金事務所へ）</div>'
      +(maru.length?('<div class="cr-warn" style="margin:8px 0 0">⚠ <b>この方は 入れていません</b><br>'
        +maru.map(esc).join('<br>')+'</div>'):'')
      +'<div style="margin-top:10px"><button class="btn-primary" id="b-shoyo-csv"'+(deru.length?'':' disabled')+'>'
      +(deru.length?('CSVを作る（'+deru.length+'人・SHFD0006.CSV）'):'出せる人が いません')+'</button></div></div>';
  }
  function bonusHarauAoa(rows){ var aoa=[BONUS_HARAU_COLS]; rows.forEach(function(x){ aoa.push([seiriNoOf(x), x.name, x.birthYmd, x.payDate, x.tsuka||'', x.genbutsu||0, x.goukei||'', x.hyojun||'', x.note]); }); return aoa; }
  function downloadBonusHarau(){ if(!window.PayslipXlsx) return; var rows=bonusHarauRows(); if(!rows.length){ uiAlert('賞与額が入力された従業員がいません。'); return; }
    PayslipXlsx.downloadSheets([{name:'賞与支払届', aoa:bonusHarauAoa(rows)}], { filename:'賞与支払届_'+bonusYmOf()+'.xlsx' }); }
  function renderInputArea(){
    var ml=$('#input-list'), bv=$('#bonus-view'), bonus=(state.inputMode==='bonus');
    $$('.imode').forEach(function(x){ x.classList.toggle('on', x.dataset.imode===state.inputMode); });
    if(ml) ml.style.display=bonus?'none':''; if(bv) bv.style.display=bonus?'':'none';
    if(bonus) renderBonus(); else renderInput();
    bkMiru();
  }

  /* ---------- 一覧 / 集計 ---------- */
  // 一覧/集計タブの「表示中サブビュー」を再描画(月変更・タブ再表示で集計/帳票/年末調整も追従=stale防止)
  function renderListActive(){ choKesu(''); var v=state.listView||'list'; if(v==='sum')renderSumView(); else if(v==='cho')renderChoView(); else if(v==='nen')renderNenView(); else renderListView(); }
  function renderListView(){
    var host=$('#view-list'); if(!host) return; loadPrev(); loadOtHistory();
    host.innerHTML=statutoryStaleWarn()+kariWarn()+state.employees.filter(function(e){return isActiveInMonth(e,state.month);}).map(function(e){
      var r=compute(e), open=state.open['L'+e.id];
      var pay=r.shikyu.map(function(s){return '<div class="dl"><span>'+esc(s.label)+'</span><span class="v">'+yen(s.value)+'</span></div>';}).join('');
      var ded=r.kojo.map(function(k){return '<div class="dl"><span>'+esc(k.label)+'</span><span class="v">'+yen(k.value)+'</span></div>';}).join('');
      return '<div class="acc'+(open?' open':'')+'" data-lid="'+e.id+'"><div class="acc-h" data-ltoggle="'+e.id+'"><span class="acc-nm">'+esc(e.name)+'</span><span class="acc-net">'+yen(r.net)+'</span>'+diffBadge(e,r)+'<span class="acc-cv">▾</span></div>'
        +'<div class="acc-body"><div class="det det-2"><div><div style="font-size:11px;font-weight:700;color:#2E7D54;margin:4px 0">支給</div>'+pay+'</div><div><div style="font-size:11px;font-weight:700;color:#2E7D54;margin:4px 0">控除</div>'+ded+'</div></div>'
        +'<div class="dl" style="margin-top:8px;font-weight:700;border-bottom:none"><span>差引支給額</span><span class="v" style="color:#2E7D54">'+yen(r.net)+'</span></div></div></div>';
    }).join('');
  }
  function renderSumView(){
    // 母集合は入力/印刷と統一(isActiveInMonth=当月在籍)
    var warnList=[];
    var rows=state.employees.filter(function(e){return isActiveInMonth(e,state.month);}).map(function(e){
      var r=compute(e), si=r.si||{};
      var ws=empWarnings(e); if(ws.length) warnList.push({name:e.name, w:ws});
      return { name:e.name, s:r.shikyuTotal, k:r.kojoTotal, n:r.net,
        health:num(si.health), kaigo:num(si.kaigo), pension:num(si.pension), employ:num(si.employ),
        tax:num(r.incomeTax), jumin:num(r.residentTax) };
    });
    var t=rows.reduce(function(a,x){return {s:a.s+x.s,k:a.k+x.k,n:a.n+x.n,health:a.health+x.health,kaigo:a.kaigo+x.kaigo,pension:a.pension+x.pension,employ:a.employ+x.employ,tax:a.tax+x.tax,jumin:a.jumin+x.jumin};},{s:0,k:0,n:0,health:0,kaigo:0,pension:0,employ:0,tax:0,jumin:0});
    var body=rows.map(function(x){return '<tr><td>'+esc(x.name)+'</td><td class="num">'+yen(x.s)+'</td><td class="num">'+yen(x.k)+'</td><td class="num">'+yen(x.n)+'</td></tr>';}).join('');
    var shakaiHonnin=t.health+t.kaigo+t.pension; // 健保+厚年+介護の本人負担計
    var mlabel=monthLabel().replace(/ /g,'');
    var kh=function(l,v){ return '<div class="pay-row"><span>'+l+'</span><span class="num">'+yen(v)+'</span></div>'; };
    var warnCard = warnList.length ? ('<div class="card" style="border-color:#F4D8A8;background:#fffdf7"><div class="card-h" style="color:#92500A">⚠ 要確認（'+warnList.length+'名）</div>'
      + warnList.map(function(x){ return '<div class="pay-row"><span><b>'+esc(x.name)+'</b></span><span style="font-size:11.5px;color:#92500A;text-align:right">'+x.w.map(esc).join('<br>')+'</span></div>'; }).join('')
      + '</div>') : '';
    $('#view-sum').innerHTML=kariWarn()+warnCard+'<div class="card"><div class="card-h">月次集計（'+mlabel+'）</div>'
      +'<table class="sumtab"><thead><tr><th>従業員</th><th>支給合計</th><th>控除合計</th><th>差引支給</th></tr></thead>'
      +'<tbody>'+body+'<tr class="total"><td>全員合計（'+rows.length+'名）</td><td class="num">'+yen(t.s)+'</td><td class="num">'+yen(t.k)+'</td><td class="num">'+yen(t.n)+'</td></tr></tbody></table>'
      +'</div>'
      +'<div class="card"><div class="card-h">控除の内訳（本人負担・'+mlabel+'）</div>'
        +'<table class="sumtab"><tbody>'
        +'<tr><td>健康保険</td><td class="num">'+yen(t.health)+'</td></tr>'
        +(t.kaigo>0?'<tr><td>介護保険</td><td class="num">'+yen(t.kaigo)+'</td></tr>':'')
        +'<tr><td>厚生年金</td><td class="num">'+yen(t.pension)+'</td></tr>'
        +'<tr><td>雇用保険</td><td class="num">'+yen(t.employ)+'</td></tr>'
        +'<tr><td>源泉所得税</td><td class="num">'+yen(t.tax)+'</td></tr>'
        +'<tr><td>住民税</td><td class="num">'+yen(t.jumin)+'</td></tr>'
        +'<tr class="total"><td>控除合計</td><td class="num">'+yen(t.k)+'</td></tr>'
        +'</tbody></table></div>'
      +'<div class="card"><div class="card-h">納付の目安（'+mlabel+'）</div>'
        +kh('源泉所得税 <span class="pay-sub">税務署へ・原則翌月10日</span>', t.tax)
        +kh('住民税（特別徴収）<span class="pay-sub">市区町村へ・翌月10日</span>', t.jumin)
        +kh('社会保険 健保＋厚年＋介護 <span class="pay-sub">本人＋会社</span>', shakaiHonnin*2)
        +kh('　└ うち本人負担（給与天引き）', shakaiHonnin)
        +kh('雇用保険 本人負担 <span class="pay-sub">会社負担は労働保険で年度精算</span>', t.employ)
        +'<p class="hint" style="color:#92500A;margin-top:8px">目安（納入告知書が正）。子ども・子育て拠出金は会社のみ別途</p>'
      +'</div>';
  }

  /* ---------- 帳票（賃金台帳・社保一覧・部署別集計） ---------- */
  function CD(){ return window.ChinginDaicho; }
  // 賃金台帳/年末調整は「確定済み」の明細だけ集計(未確定の下書き月を混入させない)。旧データ(confirmed無し)は後方互換で集計対象。
  function confirmedRecs(recs){ return (recs||[]).filter(function(r){ return r && r.data && r.data.confirmed!==false; }); }
  function fmtMinLbl(min){ min=num(min); if(!min)return ''; return Math.floor(min/60)+':'+('0'+(min%60)).slice(-2); }
  function activeMonthEmps(){ return state.employees.filter(function(e){return isActiveInMonth(e,state.month);}); }
  // 社保一覧(月次・現計算)
  function shakaiRows(){ return activeMonthEmps().map(function(e){ var r=compute(e), si=r.si||{}; return { name:e.name, dept:e.dept||'未分類', hyojun:num(r.hyojun), health:num(si.health), kaigo:num(si.kaigo), pension:num(si.pension), employ:num(si.employ), sum:num(si.health)+num(si.kaigo)+num(si.pension)+num(si.employ) }; }); }
  function shakaiListHTML(){ var rows=shakaiRows(); var mlabel=monthLabel().replace(/ /g,'');
    var t=rows.reduce(function(a,x){return {health:a.health+x.health,kaigo:a.kaigo+x.kaigo,pension:a.pension+x.pension,employ:a.employ+x.employ,sum:a.sum+x.sum};},{health:0,kaigo:0,pension:0,employ:0,sum:0});
    var body=rows.map(function(x){ return '<tr><td>'+esc(x.name)+'</td><td class="num">'+yen(x.hyojun)+'</td><td class="num">'+yen(x.health)+'</td><td class="num">'+yen(x.kaigo)+'</td><td class="num">'+yen(x.pension)+'</td><td class="num">'+yen(x.employ)+'</td><td class="num">'+yen(x.sum)+'</td></tr>'; }).join('');
    return '<div class="card"><div class="card-h">社会保険一覧（本人負担・'+mlabel+'）<button class="btn-ghost" data-choxlsx="shakai" style="margin-left:auto;padding:5px 12px;font-size:12px">Excel</button></div>'
      +'<div style="overflow-x:auto"><table class="sumtab" style="min-width:520px"><thead><tr><th>従業員</th><th>標準報酬</th><th>健保</th><th>介護</th><th>厚年</th><th>雇用</th><th>本人計</th></tr></thead>'
      +'<tbody>'+body+'<tr class="total"><td>合計</td><td class="num">—</td><td class="num">'+yen(t.health)+'</td><td class="num">'+yen(t.kaigo)+'</td><td class="num">'+yen(t.pension)+'</td><td class="num">'+yen(t.employ)+'</td><td class="num">'+yen(t.sum)+'</td></tr></tbody></table></div>'
      +'</div>'; }
  // 部署別集計(月次・現計算)
  function deptRows(){ return activeMonthEmps().map(function(e){ var r=compute(e); return { dept:e.dept||'未分類', name:e.name, s:r.shikyuTotal, k:r.kojoTotal, n:r.net }; }); }
  function deptSummaryHTML(){ var g=CD()?CD().deptGroups(deptRows()):{groups:[],total:{s:0,k:0,n:0}}; var mlabel=monthLabel().replace(/ /g,'');
    var body=g.groups.map(function(gr){ return '<tr class="dept-h"><td colspan="4">'+esc(gr.dept)+'（'+gr.rows.length+'名）</td></tr>'
      + gr.rows.map(function(x){ return '<tr><td style="padding-left:16px">'+esc(x.name)+'</td><td class="num">'+yen(x.s)+'</td><td class="num">'+yen(x.k)+'</td><td class="num">'+yen(x.n)+'</td></tr>'; }).join('')
      + '<tr class="total"><td>'+esc(gr.dept)+' 小計</td><td class="num">'+yen(gr.sub.s)+'</td><td class="num">'+yen(gr.sub.k)+'</td><td class="num">'+yen(gr.sub.n)+'</td></tr>'; }).join('');
    return '<div class="card"><div class="card-h">部署別集計（'+mlabel+'）<button class="btn-ghost" data-choxlsx="dept" style="margin-left:auto;padding:5px 12px;font-size:12px">Excel</button></div>'
      +'<table class="sumtab"><thead><tr><th>部署 / 従業員</th><th>支給合計</th><th>控除合計</th><th>差引支給</th></tr></thead>'
      +'<tbody>'+body+'<tr class="total" style="background:#E7F5EC"><td>総合計</td><td class="num">'+yen(g.total.s)+'</td><td class="num">'+yen(g.total.k)+'</td><td class="num">'+yen(g.total.n)+'</td></tr></tbody></table>'
      +'</div>'; }
  /* ---------- 算定基礎届(定時決定・4〜6月→標準報酬) ---------- */
  // 算定の核: 4〜6月の{days,pay}から、支払基礎日数がthreshold(17・短時間11)以上の月だけ平均→報酬月額→標準報酬(健保/厚年)。
  //  出典=日本年金機構「被保険者報酬月額算定基礎届」(17日以上の月の報酬合計÷該当月数=平均額→標準報酬月額表)。
  function santeiKisoRow(months, threshold, fallback){
    var SHH=(typeof SHAKAIHOKEN_HYO!=='undefined')?SHAKAIHOKEN_HYO:(window&&window.SHAKAIHOKEN_HYO);
    var withData=months.filter(function(m){ return num(m.days)>0 || num(m.pay)>0; });
    var qualifying=months.filter(function(m){ return num(m.days)>=threshold; });
    if(!qualifying.length && fallback>0){ qualifying=months.filter(function(m){ return num(m.days)>=fallback; }); } // パート短時間就労者=17日が無ければ15日以上の月(年金機構の特例)
    var use = qualifying.length ? qualifying : withData; // それも無ければ有る月で(要確認・実務は個別対応)
    var soukei=use.reduce(function(a,m){ return a+num(m.pay); },0);
    var cnt=use.length;
    var heikin = cnt ? Math.floor(soukei/cnt) : 0; // 平均額=総計÷該当月数(円未満切捨)
    var decP=(SHH&&SHH.gradeOf)?SHH.gradeOf(heikin):{hyojun:0,tokyu:0};
    var decH=(SHH&&SHH.gradeOfHealth)?SHH.gradeOfHealth(heikin):{hyojun:0,tokyu:0};
    return { soukei:soukei, heikin:heikin, count:cnt, allQualify:(withData.length>0 && qualifying.length===withData.length), noQualify:(qualifying.length===0),
      decPension:decP.hyojun, decPensionGrade:decP.tokyu, decHealth:decH.hyojun, decHealthGrade:decH.tokyu };
  }
  // 賃金台帳(年間・従業員別・確定済み月から)
  function chinginDaichoHTML(L, year){
    /* ★字も 直した（2026-09-25）★ … 前は「★『今月を確定』で保存した月だけ反映★」
   ＝★1人ずつの「確認」は 出ない★という 意味だったが、司さんの 決めで ★1人ずつでも 出る★ように した。
   ⇒ ★画面の 字と 実物を 食い違わせない★（[[feedback_kaeta_tsumori_wa_dashi_no_ji_de_tashikameru]]） */
    var CDm=CD(); var note='<p class="hint" style="margin:0 0 10px"><button class="btn-ghost" data-choxlsx="daicho" style="padding:4px 10px;font-size:11px">Excel</button></p>';
    if(!L.length) return note+'<div class="card"><p class="hint">従業員がいません。</p></div>';
    var months=[]; for(var mm=1;mm<=12;mm++)months.push(mm);
    var cards=L.map(function(row){ var t=CDm.ledgerTotals(row), lab=CDm.ledgerLabels(row);
      if(t.savedMonths===0) return '<div class="card"><div class="card-h">'+esc(row.name)+'（'+year+'年）</div><p class="hint">この年の確定済み月がありません。</p></div>';
      function rowT(label,getRaw,totalRaw,fmt){ fmt=fmt||yen; return '<tr><td class="dc-lb">'+esc(label)+'</td>'+months.map(function(m){ var d=row.monthly[m]; return '<td class="num">'+(d?fmt(getRaw(d)):'')+'</td>'; }).join('')+'<td class="num tot">'+fmt(totalRaw)+'</td></tr>'; }
      var head='<tr><th>項目</th>'+months.map(function(m){return '<th>'+m+'月</th>';}).join('')+'<th>年計</th></tr>';
      var b='';
      b+=rowT('労働日数',function(d){return (d.work||{}).days;},t.days,function(v){return num(v)||'';});
      b+=rowT('労働時間',function(d){return (d.work||{}).workMin;},t.workMin,fmtMinLbl);
      b+=rowT('時間外',function(d){return (d.work||{}).otMin;},t.otMin,fmtMinLbl);
      b+=rowT('深夜',function(d){return (d.work||{}).nightMin;},t.nightMin,fmtMinLbl);
      b+=rowT('法定休日',function(d){return (d.work||{}).holidayMin;},t.holidayMin,fmtMinLbl);
      lab.shikyu.forEach(function(l){ b+=rowT(l,function(d){return CDm.itemVal(d.shikyu,l);},t.shikyu[l],yen); });
      b+=rowT('総支給',function(d){return d.shikyuTotal;},t.shikyuTotal,yen);
      lab.kojo.forEach(function(l){ b+=rowT(l,function(d){return CDm.itemVal(d.kojo,l);},t.kojo[l],yen); });
      b+=rowT('控除計',function(d){return d.kojoTotal;},t.kojoTotal,yen);
      b+='<tr class="dc-net">'+rowT('差引支給',function(d){return d.net;},t.net,yen).replace('<tr>','').replace('</tr>','')+'</tr>';
      return '<div class="card"><div class="card-h">'+esc(row.name)+'（'+year+'年・確定'+t.savedMonths+'か月）</div>'
        +'<div class="dc-wrap"><table class="dc-tab"><thead>'+head+'</thead><tbody>'+b+'</tbody></table></div></div>';
    }).join('');
    return note+cards;
  }
  /* ★倉庫につながっていない時の言い方は ここ1か所★
     （前は「履歴保存が未対応です」と ★4か所に同じ言葉★を書いていた＝
       「出来ていない物の言葉を客に見せない」に反していたし、直す時に4か所 直す事になる） */
  function noStoreHTML(sub){
    return sub + '<div class="card"><p class="hint">'
      + '過去の月を読み込めませんでした。ログインし直すと出ます。'
      + '</p></div>';
  }
  /* ★★給与の 行を 読めた 時だけ 描く・出す★★（2027-01-02 YOMI-KARA-1）＝帳票 5つと 年末調整
     _choNo＝読みの 番号（画面を 描くたびに 進む）／_choGamen＝今の 画面／_choYomi＝読めた 印 {no,kuchi,gamen,nen,rows}（1つだけ・無い＝読めて いない）。
     返事は 番号・口・画面・年が 控えと 同じ 時だけ 使う（遅れて 着いた 前の 年の 行を 描かない）。出口は choMon を 通る。読めた 0行は 印が 在る＝今まで 通り。 */
  var _choNo=0, _choGamen='', _choYomi=null;
  function choNen(gamen){ return gamen==='roudou' ? roudouFYof() : nenYear(); }
  function choKesu(gamen){ _choNo++; _choGamen=gamen; _choYomi=null;
    state._nenRecs=null; state._nenEmps=null; state._santeiRows=null; state._gekkakuRows=null; state._roudouSum=null; state._choshoRows=null; }
  function choHajime(gamen){ choKesu(gamen); return { no:_choNo, kuchi:_stateKuchi, gamen:gamen, nen:choNen(gamen) }; }
  function choOnaji(h){ return !!h && h.no===_choNo && h.kuchi===_stateKuchi && h.gamen===_choGamen && h.nen===choNen(h.gamen); }
  function choYometa(h, rows){ h.rows=rows; _choYomi=h; }
  /* ★出口の 門★＝通れば 印を 返す。mae＝確認の 窓の 前の 印（窓の 間に 読み直したら 通さない） */
  function choMon(gamen, mae){
    if(_choYomi && _choYomi.gamen===gamen && choOnaji(_choYomi) && (!mae || mae===_choYomi)) return _choYomi;
    uiAlert('給与の記録を読めていないので出せません。もう一度 読み込んでください。'); return null;
  }
  function yomenaiHTML(){ return '<div class="card"><p class="hint" style="margin:0 0 8px">給与の記録を読めません。</p><button class="btn-ghost" data-choyomi="1">もう一度</button></div>'; }
  function choYomiNaosu(){ if(soukoNG()){ reloadCloud(); soukoRedraw(); return; } if(_choGamen==='nen') renderNenView(); else renderChoView(); }
  function choKaku(gamen, sub, kara, made, kaku){ var host=$('#view-cho'), h=choHajime(gamen);
    if(!(window.Store&&Store.getPayslipsTashika)){ host.innerHTML=noStoreHTML(sub); return; }
    Store.getPayslipsTashika(kara, made).catch(function(e){ console.error('★給与の 記録を 読めません★', e); return null; }).then(function(recs){
      if(!choOnaji(h)) return;
      if(!recs){ host.innerHTML=sub+yomenaiHTML(); return; }
      choYometa(h, recs); host.innerHTML=sub+kaku(confirmedRecs(recs));
    }).catch(function(e){ console.error('★帳票を 描けません★', e); if(!choOnaji(h)) return; choKesu(gamen); host.innerHTML=sub+'<div class="card"><p class="hint">読込に失敗しました。</p></div>'; });
  }
  function renderChinginDaicho(sub){ var year=nenYear();
    choKaku('daicho', sub, year+'-01', year+'-12', function(recs){ recs=recs.filter(function(r){return r.data.kind!=='bonus';}); return kariWarn()+chinginDaichoHTML(CD().buildLedger(recs, year, state.employees), year); }); } // 賃金台帳(月次)は賞与除外
  function choSub(v){ return '<div class="seg" style="margin-bottom:10px;flex-wrap:wrap">'
    +'<button class="seg-b'+(v==='shakai'?' on':'')+'" data-cho="shakai">社保一覧</button>'
    +'<button class="seg-b'+(v==='dept'?' on':'')+'" data-cho="dept">部署別</button>'
    +'<button class="seg-b'+(v==='daicho'?' on':'')+'" data-cho="daicho">賃金台帳</button>'
    +'<button class="seg-b'+(v==='santei'?' on':'')+'" data-cho="santei">算定基礎届</button>'
    +'<button class="seg-b'+(v==='gekkaku'?' on':'')+'" data-cho="gekkaku">月額変更届</button>'
    +'<button class="seg-b'+(v==='roudou'?' on':'')+'" data-cho="roudou">労働保険</button>'
    +'<button class="seg-b'+(v==='shikaku'?' on':'')+'" data-cho="shikaku">資格取得・喪失</button>'
    +'<button class="seg-b'+(v==='chosho'?' on':'')+'" data-cho="chosho">支払調書</button>'
    /* ★労働者名簿★（労基法107条・様式第十九号）＝2026-09-19 司さん「たせ」で 足した */
    +'<button class="seg-b'+(v==='meibo'?' on':'')+'" data-cho="meibo">労働者名簿</button></div>'; }
  // 算定基礎届: 確定済みの4〜6月明細(総支給・支払基礎日数)から各人の標準報酬を決定して一覧化(年金機構提出の素)。
  /* ★様式の 欄で 出す★（2026-09-03 指示役の裁定＝D-3-1）
     一次情報＝日本年金機構「被保険者報酬月額算定基礎届（兼）70歳以上被用者算定基礎届」★様式コード 2225★
       https://www.nenkin.go.jp/shinsei/kounen/tekiyo/hoshu/20141225.files/225.pdf
     欄は ①〜⑱。★うちの 列名を 様式の 言い方に 寄せる★＝紙と 並べた時に 迷わない。
     ★⑪通貨／⑫現物／⑬合計★は 月ごとに 3つ 並べる（様式も 月ごとに この3つ）。
     ★⑰個人番号は 持たない（司さん案件・裁定＝甲）★＝★列は 出すが 中身は 空★＋下に 案内を 出す。 */
  var SANTEI_COLS=['①被保険者整理番号','②被保険者氏名','③生年月日','⑤従前の標準報酬月額(健保)','⑤従前(厚年)','⑥従前改定月','⑦昇（降）給','⑧遡及支払額',
    '4月 ⑩日数','4月 ⑪通貨','4月 ⑫現物','4月 ⑬合計','5月 ⑩日数','5月 ⑪通貨','5月 ⑫現物','5月 ⑬合計','6月 ⑩日数','6月 ⑪通貨','6月 ⑫現物','6月 ⑬合計',
    '⑭総計','⑮平均額','⑯修正平均額','決定 標準報酬(健保)','等級(健保)','決定 標準報酬(厚年)','等級(厚年)','⑰個人番号［基礎年金番号］','⑱備考'];
  function santeiRows(recs, year, emps){
    var SHH=(typeof SHAKAIHOKEN_HYO!=='undefined')?SHAKAIHOKEN_HYO:(window&&window.SHAKAIHOKEN_HYO);
    var byEmp={}; (recs||[]).forEach(function(r){ var m=parseInt(String(r.ym).slice(5,7),10); if(m<4||m>6)return; var d=r.data||{}; (byEmp[r.employee_id]||(byEmp[r.employee_id]={}))[m]={ days:num(d.paymentDays), pay:num(d.shikyuTotal),
      /* ★⑫現物★＝印を 付けた 支給項目の 合計（★印が 無ければ 0＝今までと 同じ★）。⑪通貨＝⑬合計−⑫現物。 */
      genbutsu:num(d.genbutsuTotal) }; });
    return (emps||[]).filter(function(e){ return isActiveInMonth(e, year+'-07'); }).map(function(e){ // 算定基礎日=7/1の被保険者(退職済/退職日が7月前=除外)。退職判定は在籍単一ソースに統一
      var mo=byEmp[e.id]||{}, months=[4,5,6].map(function(m){ var x=mo[m]||{days:0,pay:0,genbutsu:0}; x.genbutsu=num(x.genbutsu); x.tsuka=num(x.pay)-x.genbutsu; return x; }), rule=santeiRule(e);
      var row=santeiKisoRow(months, rule.primary, rule.fallback);
      var sb=shahoBasisOf(e), prevHoshu=(sb&&sb.hoshu>0)?sb.hoshu:0;
      var prevP=(SHH&&prevHoshu)?SHH.gradeOf(prevHoshu).hyojun:0, prevH=(SHH&&prevHoshu)?SHH.gradeOfHealth(prevHoshu).hyojun:0;
      var notes=[]; if(stLabel(e))notes.push(stLabel(e)); if(isOver70(e,year+'-07'))notes.push('70歳以上'); if(row.noQualify)notes.push(rule.primary+'日以上の月なし=要確認／電子申請の CSV には 入りません'+'（従前の 標準報酬月額の まま 決まります）');
      var hasData=months.some(function(m){return m.days>0||m.pay>0;});
      return { emp:e, name:e.name||'', birthYmd:e.birthYmd||'', months:months, prevH:prevH, prevP:prevP, r:row, note:notes.join('／'), hasData:hasData };
    });
  }
  function isOver70(e, ym){ if(!e.birthYmd)return false; var b=/^(\d{4})-(\d{2})/.exec(e.birthYmd), t=/^(\d{4})-(\d{2})/.exec(ym); if(!b||!t)return false; return (parseInt(t[1])-parseInt(b[1]))-((parseInt(t[2])<parseInt(b[2]))?1:0) >= 70; }
  /* ★1行の 中身は ここ 1か所で 作る★（2026-09-03）＝Excel と 画面の 表で 別々に 書くと ★必ず ズレる★。
     並びは SANTEI_COLS と ★同じ順★（列名と 中身が 1本の 一覧から 出る）。
     ★⑰個人番号は いつも 空★（持たない＝裁定 甲）／★⑯修正平均額は 今は 出さない（空）★。 */
  function santeiCells(x, opt){
    opt = opt || {}; var m = x.months, r = x.r;
    var n = function (v) { return v ? (opt.yen ? yen(v) : v) : ''; };
    var mo = function (i) { return [ (m[i].days || ''), n(m[i].tsuka), n(m[i].genbutsu), n(m[i].pay) ]; };
    return [seiriNoOf(x), x.name, x.birthYmd, n(x.prevH), n(x.prevP), (x.henkoTsuki || ''), (x.shokyu || ''), n(x.sokyu)]
      .concat(mo(0)).concat(mo(1)).concat(mo(2))
      .concat([ n(r.soukei), n(r.heikin), '', n(r.decHealth), (r.decHealthGrade || ''), n(r.decPension), (r.decPensionGrade || ''), '', x.note ]);
  }
  function santeiAoa(rows, year){
    var aoa=[SANTEI_COLS]; rows.forEach(function(x){ aoa.push(santeiCells(x, { yen:false })); });
    return aoa;
  }
  function santeiHTML(rows, year){
    /* ★空欄を 黙って 出さない★（2026-09-03 指示役の裁定＝D-3-1）
       ★⑰個人番号は うちが 持たない★（★持たない物は 漏れない★／マイナンバーを 持つと 保管・持ち出し・
       消し方の 決まりが 丸ごと 付いてくる＝★今日 決める 話では ない★・将来の 電子申請の 時に 司さんの決め）。
       ⇒★何も 言わずに 空だと「アプリの 抜け」に 見える★ので ★紙に そう 書く★。
       ★様式に「⑰個人番号［基礎年金番号］」と 在る★＝基礎年金番号でも よい事も 添える。 */
    var note='<p class="hint" style="margin:0 0 10px">⑰個人番号［基礎年金番号］は 提出前に 手で お書きください。</p>';
    var withData=rows.filter(function(x){return x.hasData;});
    if(!withData.length) return note+'<div class="card"><p class="hint">4〜6月の確定済み明細がありません。</p></div>';
    var head='<tr>'+SANTEI_COLS.map(function(c){return '<th>'+esc(c)+'</th>';}).join('')+'</tr>';
    var body=withData.map(function(x){
      var cells=santeiCells(x, { yen:true });   /* ★列名と 中身は 同じ 1本から★（2026-09-03） */
      return '<tr>'+cells.map(function(c,i){ return '<td class="'+(i>=3&&i<=16?'num':'')+'">'+esc(String(c))+'</td>'; }).join('')+'</tr>';
    }).join('');
    /* ★丸めた事を 紙にも 出す★（2026-09-03 指示役）＝CSV だけ 9999999 に して 表が 12,000,000 のままだと
       見比べた人が 混乱する。★CSV と 紙で 同じ 文★を 使う（TodokedeCsv.santeiWarn）。 */
    var maru=[];
    if(window.TodokedeCsv){ withData.forEach(function(x){ maru=maru.concat(TodokedeCsv.santeiWarn(santeiCsvInput(x, year))); }); }
    var maruHtml=maru.length? ('<div class="cr-warn" style="margin:0 0 10px">⚠ '+maru.map(esc).join('<br>')+'</div>') : '';
    /* ★Excel を 出す口を 戻した★（司さん 2026-09-08「Rakunallyのみでやることやれ」）
       ★2026-09-03 の 書き直し(21ace29)で この画面から 消えていた★＝
       出す関数(downloadChoXlsx('santei'))も 表を作る関数(santeiAoa)も 残っているのに
       ★どのボタンからも 呼ばれない★状態だった（＝落とし物・新しい機能では ない）。
       他の 届出（月額変更届・資格取得喪失届・社保一覧・部署別）は どれも Excel を 出せる。
       ★電子申請の CSV は 別の道★＝会社情報が 揃うまで 押せない。Excel は 揃っていなくても 出せる。 */
    return note+maruHtml+'<div class="card"><div class="card-h">算定基礎届（'+year+'年4〜6月）'
      +'<button class="btn-ghost" data-choxlsx="santei" style="margin-left:8px;padding:4px 10px;font-size:11px">Excel</button></div><div class="dc-wrap"><table class="dc-tab"><thead>'+head+'</thead><tbody>'+body+'</tbody></table></div></div>'
      +santeiCsvBox(withData, year);
  }
  /* ★電子申請（CSV）★（2026-09-03 指示役の裁定＝作るのは「ファイルを 落とす所まで」）
     ・★聞くのは 4問だけ★（12項目ぶん）＝★どこに 書いてあるかを 一緒に 出す＝探させない★
     ・★もう 在る 3項目（所在地・名称・県）は 聞かない★
     ・値は ★会社に 1つ★（state.company）＝倉庫にも 乗る＝端末を 替えても 続く */
  function santeiCsvInput(x, year){
    var c=state.company||{}, e=x.emp||{}, m=x.months||[];
    var sk=(window.TodokedeCsv&&TodokedeCsv.splitSeiriKigou)?TodokedeCsv.splitSeiriKigou(c.seiriKigou):null;
    return {
      jimusho:{ todofuken:(window.TodokedeCsv?TodokedeCsv.KEN_CODE[c.pref]:'')||'',
        gunshiku:sk?sk.gunshiku:'', kigou:sk?sk.kigou:'', jigyoshoNo:c.jigyoshoNo||'',
        zipOya:hanSuji(c.zip).replace(/[^0-9]/g,'').slice(0,3), zipKo:hanSuji(c.zip).replace(/[^0-9]/g,'').slice(3,7),
        address:c.addr||'', name:c.name||'', nushi:c.nushi||'',
        tel1:String(c.tel||'').split('-')[0]||'', tel2:String(c.tel||'').split('-')[1]||'', tel3:String(c.tel||'').split('-')[2]||'' },
      emp:{ seiriNo:e.hokenshaNo||'', kana:e.kana||e.furiKana||'', kanji:e.name||'', birthYmd:e.birthYmd||'' },
      tekiyoYm: year+'-09',
      zenzen:{ health:x.prevH||0, pension:x.prevP||0, kaiteiYmd:zenzenKaiteiOf(e) },
      months: m.map(function(mm){ return { days:mm.days||0, tsuka:(mm.pay||0)-(mm.genbutsu||0), genbutsu:mm.genbutsu||0 }; }),
      /* ★日数の 線は 画面と 同じ物を 渡す★（2026-09-04 指示役＝決まりを 2か所に 書かない）
         ＝santeiRule(e)：短時間 11/0・パート 17/15・一般 17/0。
         ★渡し忘れると CSV が 既定（一般 17/0）で 走り、パートの 15日・短時間の 11日が 消える★ */
      rule: santeiRule(e),
      /* ★備考欄（公式の 項目表 csv225.pdf で 番号を 確かめた）★
         ★6＝短時間労働者／7＝パート★（15日で 算定した 根拠を 示す）
         ★1＝70歳以上被用者算定は 付けられない★＝基礎年金番号が 要る（お預かりしない）
           ⇒★出さずに 名前を 挙げる★（TodokedeCsv.dasuKa が false に なる） */
      bikou: { tanjikan: stType(e) === 'tanjikan', part: stType(e) === 'part',
        over70: isOver70(e, year + '-07') }
    };
  }
  /* ★4問（どこに 書いてあるかを 添える）＋ 落とすボタン＋ 止まり方★ */
  /* ★事業所の 聞き取りは 1か所★（2026-09-05＝資格取得届でも 同じ物が 要ったので 出した）
     ★同じ物を 2か所で 持つと 片方だけ 直る★（会社の 決まり）。
     返す物 … { toi:欄のHTML, tarinai:[まだ 入っていない物] } */
  /* ★事業所の 中身は 1か所で 組む★（算定・取得の どちらも これを 使う） */
  function jimushoCsvArg(){
    var c=state.company||{};
    var sk=(window.TodokedeCsv&&TodokedeCsv.splitSeiriKigou)?TodokedeCsv.splitSeiriKigou(c.seiriKigou):null;
    return { todofuken:(window.TodokedeCsv?TodokedeCsv.KEN_CODE[c.pref]:'')||'',
      gunshiku:sk?sk.gunshiku:'', kigou:sk?sk.kigou:'', jigyoshoNo:c.jigyoshoNo||'',
      zipOya:hanSuji(c.zip).replace(/[^0-9]/g,'').slice(0,3), zipKo:hanSuji(c.zip).replace(/[^0-9]/g,'').slice(3,7),
      address:c.addr||'', name:c.name||'', nushi:c.nushi||'',
      tel1:String(c.tel||'').split('-')[0]||'', tel2:String(c.tel||'').split('-')[1]||'', tel3:String(c.tel||'').split('-')[2]||'' };
  }
  function jimushoToi(){
    var c=state.company||{};
    /* ★見出しは HTML を そのまま 使う★（2026-09-03＝esc して 「<span…>」が 字で 出ていた／絵で 気づいた） */
    var fi=function(k,ph,hint){ return '<div class="frow"><div class="flabel">'+hint+'</div>'
      +'<input class="finput" data-fc="'+k+'" value="'+attr(c[k]||'')+'" placeholder="'+esc(ph)+'"></div>'; };
    var TOI_NOUNYU = [
      ['seiriKigou','01-ｹｲﾄ','事業所整理記号'],
      ['jigyoshoNo','123','事業所番号']
    ];
    var TOI_KAISHA = [
      ['zip','100-0000','郵便番号'],
      ['tel','03-1234-5678','電話番号'],
      ['nushi','健保　良一','事業主氏名<span class="hint2">姓と名の 間は 全角スペース1つ</span>']
    ];
    /* ★数は 文字で 書かない＝部品を 数えて 差し込む★（2026-09-04 指示役の 差し戻し）
       前は「★下の 4つは★…」と 書いてあったのに ★欄は 5個★＝★1つ 足した 日に 嘘に なった★。
       しかも ★納入告知書に 載るのは 前の 2つだけ★（整理記号・事業所番号）で、
       郵便番号・電話番号・事業主氏名は ★会社の物★＝★出どころも 違った★。 */
    var kazu=function(n2){ return ['0','1','2','3','4','5','6','7','8','9','10'][n2]||String(n2); };
    var haku=function(list){ return list.map(function(t){ return fi(t[0],t[1],t[2]); }).join(''); };
    var tarinai=[];
    if(!c.seiriKigou) tarinai.push('事業所整理記号が まだです');
    if(!c.jigyoshoNo) tarinai.push('事業所番号が まだです');
    if(!(window.TodokedeCsv&&window.TodokedeCsv.KEN_CODE[c.pref])) tarinai.push('会社の 都道府県が まだです（設定 ▸ 会社情報）');
    /* ★門そのものに 聞く★（2026-09-05 実測＝★所在地が 空でも 画面は 何も 言わず★、
       押してから「項番7 事業所所在地／入力されていること」で 断られた）
       ⇒★写しの 一覧を 持たない★＝checkHeader が 止める 物は 画面も 言う。
       ★どこで 直すかを 添える★（仕様書の 言い方だけでは お客さんは 動けない） */
    if(window.TodokedeCheck&&TodokedeCheck.checkHeader){
      var DOKO={ '事業所所在地':'設定 ▸ 会社情報 の 住所', '事業所名称':'設定 ▸ 会社情報 の 会社名',
        '事業主氏名':'この下の「事業主氏名」', '郵便番号（親番号）':'この下の「郵便番号」',
        '郵便番号（子番号）':'この下の「郵便番号」' };
      TodokedeCheck.checkHeader(jimushoCsvArg(), {tsuban:'001', ymd:'2026-01-01'}).forEach(function(x){
        if(/局番/.test(x.name)&&!c.tel) { if(tarinai.indexOf('電話番号が まだです（この下の「電話番号」）')<0) tarinai.push('電話番号が まだです（この下の「電話番号」）'); return; }
        var w=x.name+'が まだです'+(DOKO[x.name]?('（'+DOKO[x.name]+'）'):'');
        if(tarinai.indexOf(w)<0) tarinai.push(w);
      });
    }
    return { tarinai:tarinai,
      toi:''
        +'<div class="sec-lb" style="margin-top:0">'+kazu(TOI_NOUNYU.length)+'つ … <b>「納入告知書（納付書・領収証書）」</b>に 書いてあります</div>'
        +haku(TOI_NOUNYU)
        +'<div class="sec-lb">'+kazu(TOI_KAISHA.length)+'つ … 会社の 物を 入れてください</div>'
        +haku(TOI_KAISHA) };
  }
  function santeiCsvBox(rows, year){
    if(!window.TodokedeCsv) return '';
    /* ★聞き取りは jimushoToi 1か所★（写しを 持たない＝片方だけ 直る事故を 止める） */
    var toi=jimushoToi();
    /* ★止める理由を 先に 数える★（出せない字・カンマ・未入力） */
    var tomeru=toi.tarinai.slice();
    rows.forEach(function(x){ tomeru=tomeru.concat(TodokedeCsv.santeiWarn(santeiCsvInput(x, year)).filter(function(w){ return /使えません/.test(w); })); });
    var nigemichi = tomeru.some(function(t){ return /使えません/.test(t); })
      ? '<p class="hint" style="margin:6px 0 0">従業員マスタの 氏名を <b>似た字</b>（例 高田　六郎）か <b>カナ</b>（例 ﾀｶﾀﾞ ﾛｸﾛｳ）に 直してください。</p>' : '';
    return '<div class="card" style="margin-top:10px"><div class="card-h">電子申請用の CSV（年金事務所へ）</div>'
      +toi.toi
      +(tomeru.length
        ? ('<div class="cr-warn" style="margin:8px 0 0">⚠ <b>まだ 出せません</b><br>'+tomeru.map(esc).join('<br>')+nigemichi+'</div>')
        : '')
      /* ★★ボタンの 数は「門が 通す 数」に する（2026-09-14）★★
         ★前は rows.length＝★見た 人の 数★を 出していた★。
         実測 … ボタンは「2人」と 言うのに 押したら ★0人★（従前の 改定月が 空で 弾かれる）。
         ＝★出せると 見せて 出ない★＝[[feedback_botan_to_mon_no_kuchiura]]。
         ⇒ ★門（dasuKa）に 聞いてから 数を 出す★＝★押す前と 後で 同じ物を 見る★。 */
      +(function(){
        var toori=rows.filter(function(x){ return x.hasData && TodokedeCsv.dasuKa(santeiCsvInput(x, year)); });
        var dame=(tomeru.length>0)||(toori.length===0);
        return '<div style="margin-top:10px"><button class="btn-primary" id="b-santei-csv"'+(dame?' disabled':'')+'>'
          +(tomeru.length?'CSVを作る（'+tomeru.length+'件 直してから）'
            :(toori.length?'CSVを作る（'+toori.length+'人・SHFD0006.CSV）':'出せる人が いません'))+'</button></div>';
      })()+'</div>';
  }
  function renderSantei(sub){ var year=nenYear();
    choKaku('santei', sub, year+'-04', year+'-06', function(recs){ recs=recs.filter(function(r){return r.data.kind!=='bonus';});
      state._santeiRows=santeiRows(recs, year, state.employees); return todokedeIchiranHTML()+santeiHTML(state._santeiRows, year); }); }
  // 月額変更届(被保険者報酬月額変更届): 固定的賃金が変わった人を、変動月からの確定明細3か月で随時改定判定→該当者を届に。
  //  出典=日本年金機構(随時改定・被保険者報酬月額変更届)。要件=①固定的賃金の変動 ②変動月から継続3か月すべて支払基礎日数17日(短時間11日)以上 ③従前と2等級以上差。適用=変動月の4か月目。
  //  ★変動月・従前の標準報酬・固定給変動の有無は従業員設定(随時改定)から、実際の報酬は確定明細から。マイナンバー不使用(整理番号は従業員マスタの hokenshaNo)。
  var GEKKAKU_COLS=['被保険者整理番号','氏名','生年月日','変動月','従前(健保)','従前(厚年)','①日数','①報酬','②日数','②報酬','③日数','③報酬','総計','平均額','改定 標準報酬(健保)','等級(健保)','改定 標準報酬(厚年)','等級(厚年)','適用月','該当','備考'];
  function ymAddLocal(ym,n){ var mo=/^(\d{4})-(\d{1,2})$/.exec(String(ym||'')); if(!mo)return ''; var y=+mo[1], m=+mo[2]+n; while(m>12){m-=12;y++;} while(m<1){m+=12;y--;} return y+'-'+('0'+m).slice(-2); }
  function gekkakuRows(recs, emps){
    var PC=window.PayrollCalc;
    var byEmp={}; (recs||[]).forEach(function(r){ if((r.data||{}).kind==='bonus')return; (byEmp[r.employee_id]||(byEmp[r.employee_id]={}))[r.ym]={ days:num((r.data||{}).paymentDays), pay:num((r.data||{}).shikyuTotal), genbutsu:num((r.data||{}).genbutsuTotal), has:true }; });
    return (emps||[]).filter(function(e){ if(!isActiveInMonth(e, state.month))return false; var s=e.shaho||{}; return !!s.henkoYm && (s.fixedChanged || num(s.prevHyojun)>0); }).map(function(e){ // 在籍単一ソースに統一(退職者は随時改定対象外)
      var s=e.shaho||{}, henko=s.henkoYm, th=gekkakuTh(e);
      var yms=[henko, ymAddLocal(henko,1), ymAddLocal(henko,2)];
      var mo=byEmp[e.id]||{}, months=yms.map(function(ym){ var d=mo[ym]; return { ym:ym, days:d?d.days:0, pay:d?d.pay:0, genbutsu:d?num(d.genbutsu):0, has:!!d }; });
      var prevHyojun=num(s.prevHyojun)>0?num(s.prevHyojun):((shahoBasisOf(e)||{}).hoshu||0);
      var z=(PC&&PC.zuijiKaitei)?PC.zuijiKaitei({ months:months.map(function(m){return {pay:m.pay,days:m.days};}), prevHyojun:prevHyojun, fixedChanged:!!s.fixedChanged, henkoYm:henko, threshold:th }):null;
      var hasData=months.every(function(m){return m.has;});
      var notes=[]; if(!s.fixedChanged)notes.push('固定的賃金の変動を要確認'); if(!hasData)notes.push('3か月の確定明細が未そろい'); if(z&&hasData&&!z.allDays)notes.push('3か月17日以上でない'); if(isOver70(e, ymAddLocal(henko,3)))notes.push('70歳以上'); if(z&&z.gradeDiff<2)notes.push('2等級差なし');
      return { emp:e, name:e.name||'', birthYmd:e.birthYmd||'', henko:henko, months:months, z:z, hasData:hasData, note:notes.join('／') };
    });
  }
  function gekkakuAoa(rows){
    var aoa=[GEKKAKU_COLS]; rows.forEach(function(x){ var m=x.months, z=x.z||{}, hp=z.health||{}, pp=z.pension||{}; var soukei=(m[0].pay||0)+(m[1].pay||0)+(m[2].pay||0);
      aoa.push([seiriNoOf(x), x.name, x.birthYmd, x.henko, hp.prevHyojun||'', pp.prevHyojun||'', m[0].days||'', m[0].pay||'', m[1].days||'', m[1].pay||'', m[2].days||'', m[2].pay||'', soukei||'', z.avg||'', hp.newHyojun||'', hp.newGrade||'', pp.newHyojun||'', pp.newGrade||'', z.applyYm||'', z.eligible?'該当':'非該当', x.note]); });
    return aoa;
  }
  /* ★月額変更届の 電子申請 CSV に 渡す物★（2026-09-04）
     ★算定と 同じ 形で 渡す★＝事業所は 会社情報から、人は 画面が 持っている 3か月から。
     ★渡し忘れが 一番 怖い★ので、変動月・従前の改定月・現物・短時間・70歳は ここで 必ず 入れる。 */
  function gekkakuCsvInput(x){
    var c=state.company||{}, e=x.emp||{}, m=x.months||[], s=e.shaho||{};
    var sk=(window.TodokedeCsv&&TodokedeCsv.splitSeiriKigou)?TodokedeCsv.splitSeiriKigou(c.seiriKigou):null;
    var z=x.z||{}, hp=z.health||{}, pp=z.pension||{};
    return {
      jimusho:{ todofuken:(window.TodokedeCsv?TodokedeCsv.KEN_CODE[c.pref]:'')||'',
        gunshiku:sk?sk.gunshiku:'', kigou:sk?sk.kigou:'', jigyoshoNo:c.jigyoshoNo||'',
        zipOya:hanSuji(c.zip).replace(/[^0-9]/g,'').slice(0,3), zipKo:hanSuji(c.zip).replace(/[^0-9]/g,'').slice(3,7),
        address:c.addr||'', name:c.name||'', nushi:c.nushi||'',
        tel1:String(c.tel||'').split('-')[0]||'', tel2:String(c.tel||'').split('-')[1]||'', tel3:String(c.tel||'').split('-')[2]||'' },
      emp:{ seiriNo:e.hokenshaNo||'', kana:e.kana||e.furiKana||'', kanji:e.name||'', birthYmd:e.birthYmd||'' },
      henkoYm: x.henko||'',
      zenzen:{ health:num(hp.prevHyojun)||num(s.prevHyojun)||0, pension:num(pp.prevHyojun)||num(s.prevHyojun)||0,
        kaiteiYmd:zenzenKaiteiOf(e) },
      months: m.map(function(mm){ return { days:mm.days||0, tsuka:(mm.pay||0)-(mm.genbutsu||0), genbutsu:mm.genbutsu||0 }; }),
      bikou:{ tanjikan: stType(e)==='tanjikan', over70: isOver70(e, ymAddLocal(x.henko,3)) }
    };
  }
  /* ★落とす箱★（★出せない人は 名前を 挙げて 知らせ、ファイルに 入れない★＝算定と 同じ 決め） */
  function gekkakuCsvBox(rows){
    if(!window.TodokedeCsv) return '';
    var maru=[]; rows.forEach(function(x){ maru=maru.concat(TodokedeCsv.gekkakuWarn(gekkakuCsvInput(x))); });
    var deru=rows.filter(function(x){ return TodokedeCsv.dasuKaGekkaku(gekkakuCsvInput(x)); });
    return '<div class="card" style="margin-top:10px"><div class="card-h">電子申請用の CSV（年金事務所へ）</div>'
      +(maru.length?('<div class="cr-warn" style="margin:8px 0 0">⚠ <b>この方は 入れていません</b><br>'
        +maru.map(esc).join('<br>')+'</div>'):'')
      +'<div style="margin-top:10px"><button class="btn-primary" id="b-gekkaku-csv"'+(deru.length?'':' disabled')+'>'
      +(deru.length?('CSVを作る（'+deru.length+'人・SHFD0006.CSV）'):'出せる人が いません')+'</button></div></div>';
  }
  function gekkakuHTML(rows){
    var note='<p class="hint" style="margin:0 0 10px"><span class="help-i" data-help="toukyu">💡</span><button class="btn-ghost" data-choxlsx="gekkaku" style="margin-left:8px;padding:4px 10px;font-size:11px">Excel（該当者）</button></p>';
    if(!rows.length) return note+'<div class="card"><p class="hint">随時改定の候補がいません。</p></div>';
    var head='<tr>'+GEKKAKU_COLS.map(function(c){return '<th>'+esc(c)+'</th>';}).join('')+'</tr>';
    var body=rows.map(function(x){ var m=x.months, z=x.z||{}, hp=z.health||{}, pp=z.pension||{}; var soukei=(m[0].pay||0)+(m[1].pay||0)+(m[2].pay||0);
      var cells=[seiriNoOf(x), x.name, x.birthYmd, x.henko, hp.prevHyojun?yen(hp.prevHyojun):'', pp.prevHyojun?yen(pp.prevHyojun):'', (m[0].days||''), (m[0].pay?yen(m[0].pay):''), (m[1].days||''), (m[1].pay?yen(m[1].pay):''), (m[2].days||''), (m[2].pay?yen(m[2].pay):''), yen(soukei), z.avg?yen(z.avg):'', hp.newHyojun?yen(hp.newHyojun):'', (hp.newGrade||''), pp.newHyojun?yen(pp.newHyojun):'', (pp.newGrade||''), (z.applyYm||''), (z.eligible?'該当':'非該当'), x.note];
      return '<tr'+(z.eligible?' style="background:#EAF7EF"':'')+'>'+cells.map(function(c,i){ return '<td class="'+((i>=4&&i<=17)?'num':'')+'">'+esc(String(c))+'</td>'; }).join('')+'</tr>';
    }).join('');
    return note+'<div class="card"><div class="card-h">月額変更届（随時改定）</div><div class="dc-wrap"><table class="dc-tab"><thead>'+head+'</thead><tbody>'+body+'</tbody></table></div></div>'+gekkakuCsvBox(rows);
  }
  function renderGekkaku(sub){ var year=nenYear();
    choKaku('gekkaku', sub, (year-1)+'-01', year+'-12', function(recs){ // 変動月は各人バラバラ=前年〜当年を広めに取得
      state._gekkakuRows=gekkakuRows(recs, state.employees); return todokedeIchiranHTML()+gekkakuHTML(state._gekkakuRows); }); }
  // 労働保険 年度更新(算定基礎賃金集計表): 労働保険年度(4月〜翌3月)の確定明細から、労災対象(全労働者・役員除く)と
  //  雇用保険対象(被保険者)の賃金総額を月別集計→年度計→保険料(雇用保険=全体率で自動・労災=業種別率を会社入力)。
  //  出典=労働保険料徴収法。★雇用保険 全体率は koyo-hoken.js(厚労省照合済)★。マイナンバー不使用。
  function roudouFYof(){ var y=parseInt(String(state.month||'').slice(0,4),10)||2026, m=parseInt(String(state.month||'').slice(5,7),10)||1; return (m>=4)?y:y-1; }
  var ROUDOU_COLS=['月','労災 対象人数','労災 賃金','雇用保険 対象人数','雇用保険 賃金'];
  function roudouRows(recs, fy, emps){
    var byId={}; (emps||[]).forEach(function(e){ byId[e.id]=e; });
    var yms=[]; for(var i=0;i<12;i++){ var mm=4+i, yy=fy; if(mm>12){ mm-=12; yy=fy+1; } yms.push(yy+'-'+('0'+mm).slice(-2)); }
    var byYm={}; (recs||[]).forEach(function(r){ (byYm[r.ym]||(byYm[r.ym]=[])).push(r); });
    var rows=yms.map(function(ym){
      var rousaiW=0, koyoW=0, rSet={}, kSet={};
      (byYm[ym]||[]).forEach(function(r){ var e=byId[r.employee_id]; if(!e)return; var w=num((r.data||{}).shikyuTotal); if(w<=0)return;
        var isRousai=(e.payType!=='役員');                                      // 労災=全労働者(役員は労働者でない=対象外)
        var isKoyo=isRousai && !(e.apply&&e.apply.employ===false);             // 雇用保険=被保険者(雇用保険オフ=非加入)
        if(isRousai){ rousaiW+=w; rSet[e.id]=1; }
        if(isKoyo){ koyoW+=w; kSet[e.id]=1; }
      });
      return { ym:ym, rousaiCount:Object.keys(rSet).length, rousaiWage:rousaiW, koyoCount:Object.keys(kSet).length, koyoWage:koyoW };
    });
    return rows;
  }
  // 労働保険料の端数(労働保険料徴収法)=①賃金総額の1,000円未満切捨→②率を乗じる→③保険料額の1円未満切捨。
  // ★掛けて 切り捨てるのは lib の kakete 1か所★（2026-11-06＝前は Math.floor(基礎額×率) で 率の 小数の 誤差が 1円 落とした・例 2,000円×14.5‰＝29 が 28）
  function roudouRyo(wageTotal, rate){ if(rate==null) return null; var RS=window.RoudouShinkoku; return (RS&&RS.kakete) ? RS.kakete(wageTotal, [rate]) : null; }  /* lib が 無い 時は 数を 作らない（roudouGokei と 同じ） */
  /* ★労働保険料の 合計★（★端数の 付け方が 一次情報で 決まっている★）
     ★厚生労働省「令和８年度 労働保険年度更新申告書の書き方（継続事業用）」Ｑ３ 原文★
       「保険料（一般拠出金）の計算をしたら小数点以下が発生しました。切り捨てですか、切り上げですか？
         Ａ．★切り捨て★になります。
         　なお、労災保険と雇用保険の算定基礎額が★同額の場合★は、
         　★別々に計算して切り捨てるのではなく、両保険の算定基礎額を両保険の料率の合計に乗じ、
         　　その後切り捨てて★ください。（記入例４（P.27）をご参照ください。）」
     ★2026-09-04 まで うちは 別々に 切り捨てて 足していた★＝実測で ★1円 ずれる★
       1,233,400円・労災2.5‰・雇用15.5‰ … 別々 22,193／合わせて ★22,194★
     ★率が 分からない時は 数字を 作らない★（null で 返す＝[[feedback_never_say_zero_when_you_dont_have_it]]） */
  /* ★労災保険率は「業種を 選ぶ」＝手で 打たせない★（2026-09-04）
     ★出どころ★ 労働保険の保険料の徴収等に関する法律施行規則 ★別表第１（労災保険率表）★
       （e-Gov 法令検索から 機械で 取った＝kyuyo/lib/rousai-ritsu.js・★53業種★）
     ★2026-09-04 まで★ 会社が ‰ を 手で 打ち込むだけ＝★間違えても 誰も 気づけない★
       （app.js の 古い 注記「労災率…部品も 一次情報も 無い」は ★もう 嘘★＝直した）
     ★決め方は 1か所★:
       業種を 選んでいれば ★その率★（手入力より 勝つ＝同じ物を 2か所で 決めない）
       一覧に 無い 会社（細目で 決まる 等）だけ ★手入力★
       どちらも 無ければ ★null★（★0を 返さない★） */
  /* ★★労災の 札は 選んだ 業種を 出す★★（2026-09-18 実測で 直した）
     ★前★ … `'労災（★業種を 選んでください★）'` ＝★決め打ちの 字★
       ⇒ ★業種を 選んだ 後も ずっと「業種を 選んでください」と 出続けて いた★
       ⇒ 隣の 雇用保険は 「一般の事業・全体 13.5‰（…）」と ★選んだ 中身を 出して いる★
       ⇒ ★同じ 箱の 隣同士で 片方だけ 教えて くれない★＝★客は「選べて いない」と 思う★
       ★計算は 合って いた★（実測 … 賃金 780,000×52‰＝¥40,560／画面にも ¥40,560）
       ＝★出ない のは 字だけ★＝★一番 気づかれにくい 形★
     ★ついでに ★（星）を 外す★＝★客に 出る 字に 飾りを 入れない★（家の 決め）。 */
  function rousaiFudaJi(c){
    c=c||{};
    var k=c.rousaiShurui||'';
    var p=rousaiPermilOf(c);
    if(k==='__te__') return (p>0)?('自分で 入れた 率・'+p+'‰'):'率を 自分で 入れてください';
    if(!k) return '業種を 選んでください';
    var RR=window.RousaiRitsu;
    var hit=(RR?RR.list():[]).filter(function(r){ return r.shurui===k; })[0];
    if(hit) return hit.bunrui+'／'+hit.shurui+'・'+hit.permil+'‰';
    return k+((p!=null&&p>0)?('・'+p+'‰'):'');
  }
  function rousaiPermilOf(c){
    c=c||{};
    var RR=window.RousaiRitsu;
    if(c.rousaiShurui && RR){ var p=RR.permilOf(c.rousaiShurui); if(p!=null) return p; }
    var te=num(c.rousaiRate);
    return te>0?te:null;
  }
  function roudouGokei(rousaiWage, koyoWage, rousaiRate, koyoRate){
    /* ★計算は lib に 1か所★（kyuyo/lib/roudou-shinkoku.js＝原文を 全部 写してある） */
    var RS=window.RoudouShinkoku;
    if(!RS) return { rousai:null, koyo:null, gokei:null, awaseta:false };
    return RS.hokenryo(rousaiWage, koyoWage, rousaiRate, koyoRate);
  }
  /* ★精算＝確定 −（前年度に 納めた 概算）★（★計算も 字も ここ 1か所★＝表の 描画と 概算の 欄の 打ち込みが 同じ物を 呼ぶ）
     ★入れていない時は 数字を 作らない★（seisan.measured=false）／★額は 会社に 聞く★（申告書の 控え・領収済通知書） */
  function roudouSeisan(gokei){
    var RS=window.RoudouShinkoku, zenGai=(state.company||{}).zennendoGaisan;
    return (RS && gokei!=null && zenGai!=='' && zenGai!=null)
      ? RS.seisan(gokei, num(zenGai)) : { measured:false, why:'前年度に 納めた 概算保険料を 入れてください' };
  }
  function roudouSeisanJi(seisan){
    return (seisan&&seisan.measured)
      ? (seisan.kubun==='fusoku'?('不足 '+yen(seisan.gaku))
        :seisan.kubun==='amari'?('多く 納めています '+yen(seisan.gaku))
        :'ちょうど')
      : '—';
  }
  function roudouSummary(recs, fy, emps){
    var rows=roudouRows(recs, fy, emps);
    var rousaiWageTotal=rows.reduce(function(a,x){return a+x.rousaiWage;},0), koyoWageTotal=rows.reduce(function(a,x){return a+x.koyoWage;},0);
    var gyoshu=(state.company||{}).gyoshu||'ippan', k=KH();
    var koyoFull=(k&&k.fullRate)?k.fullRate(gyoshu, fy):null;                  // 雇用保険 全体率(労働者＋事業主・厚労省照合済)。未収録年度=null
    var koyoRyo=roudouRyo(koyoWageTotal, koyoFull);                            // 賃金1000円未満切捨→×率→1円未満切捨
    /* ★率に 依る 6つ（労災保険料・合計・概算・延納・期別・精算）は roudouRitsuKeisan の 1か所★（2026-10-02）
       ＝率の 欄の 受け手も 同じ 物を 呼ぶ（★打った 時と 描き直した 時で 計算が 割れない★） */
    var RS=window.RoudouShinkoku;
    var ippan=RS?RS.ippanKyoshutsukin(rousaiWageTotal):null;
    /* ★概算は「その 保険年度＝fy+1」の 率★（2026-11-06）
       徴収法 第十五条第一項第一号「…その保険年度に使用するすべての労働者に係る賃金総額の見込額（…直前の保険年度に
       使用したすべての労働者に係る賃金総額）に当該事業についての一般保険料に係る保険料率を乗じて…」
       ⇒ 基礎額は fy の 賃金（見込を 聞いていない）・★率は fy+1★。前は 確定と 同じ fy の 率＝例 fy2025 の 概算を 14.5‰ で 出していた（令和8 は 13.5‰）。
       ★fy+1 の 雇用の 率が 未収録なら null★（数を 作らない＝概算・延納・期別は「—」と 訳） */
    var gaisanRitsu={ fy:fy+1, koyoFull:(k&&k.fullRate)?k.fullRate(gyoshu, fy+1):null };
    var rk=roudouRitsuKeisan(rousaiWageTotal, koyoWageTotal, koyoFull, gaisanRitsu);
    return { rows:rows, fy:fy, rousaiWageTotal:rousaiWageTotal, koyoWageTotal:koyoWageTotal, gyoshu:gyoshu, koyoFull:koyoFull, koyoRyo:koyoRyo, gaisanRitsu:gaisanRitsu, rousaiPermil:rk.rousaiPermil, rousaiRyo:rk.rousaiRyo , gokeiRyo:rk.gokeiRyo, awaseta:rk.awaseta, ippan:ippan, gaisan:rk.gaisan, gaisanRiyu:rk.gaisanRiyu, enno:rk.enno, kibetsu:rk.kibetsu, seisan:rk.seisan };
  }
  /* ★概算の 年に 労災の 表が 効くか★（2026-11-06 叩きの 止2）
     労災保険率の 表（rousai-ritsu.js）は 令和6年度（NENDO_YEAR）から の 一枚で 年を 持たない。改定は 3年ごと（平成30・令和6）の 見立て＝次は 令和9（2027）。
     ⇒ ★NENDO_YEAR＋2 を 超える 年の 概算は 数を 作らない★（新しい 表を 中央から hydrate で 入れれば NENDO_YEAR が 進んで 解ける）。 */
  function rousaiHyoKikanGai(year){ var RR=window.RousaiRitsu; var y0=RR?Number(RR.NENDO_YEAR):NaN; return !(y0>0) || year>y0+2; }
  /* ★率に 依る 6つを 出す 1か所★（roudouSummary の 中から 字を 変えずに 移した・2026-10-02）
     入れる 物＝労災の 賃金総額・雇用の 賃金総額・雇用の 全体率（率に 依らない 物）／率は state.company から 読む */
  function roudouRitsuKeisan(rousaiWageTotal, koyoWageTotal, koyoFull, gaisanRitsu){
    var RS=window.RoudouShinkoku;
    var rousaiPermil=rousaiPermilOf(state.company)||0;                          /* ★業種から 出す★（無ければ 手入力・それも 無ければ 0＝出さない） */
    var rousaiRyo=(rousaiPermil>0)?roudouRyo(rousaiWageTotal, rousaiPermil/1000):null;
    /* ★合計は roudouGokei が 1か所で 出す★（2か所で 別々に 切り捨てない） */
    var g=roudouGokei(rousaiWageTotal, koyoWageTotal, (rousaiPermil>0)?rousaiPermil/1000:null, koyoFull);
    /* ★申告書に 書く 数字★（原文は kyuyo/lib/roudou-shinkoku.js の 頭）
       ・一般拠出金＝賃金総額×0.02/1000（★確定のみ・概算払い 無し★）
         ★どの 賃金総額を 使うかは 原文を 読み切れていない★ので ★労災の 算定基礎額★を 渡し、画面に そう 書く
       ・概算＝見込が 前年度の 50%〜200% なら 前年度の 額（今は 見込を 聞いていない＝前年度の 額）
       ・延納＝概算「のみ」で 40万円以上（片方だけなら 20万円）・3期・★端数は 1期に 合算★ */
    /* ★概算は gaisanRitsu（fy+1 の 率）で 出す★＝確定の g を 使わない（roudouSummary の 注） */
    var gaisan=null, enno=null, kibetsu=null, gaisanRiyu=null, gr=gaisanRitsu||null;
    if(!gr || !(gr.fy>0)) gaisanRiyu='概算の 年度が 分かりません';
    else if(gr.koyoFull==null) gaisanRiyu=gr.fy+'年度の 雇用保険料率が まだ 入っていません（申告書で ご確認ください）';
    else if(rousaiHyoKikanGai(gr.fy)) gaisanRiyu=gr.fy+'年度の 労災保険率が まだ 入っていません（今の 表は '+(window.RousaiRitsu?window.RousaiRitsu.NENDO_YEAR:'?')+'年度からの 物・申告書で ご確認ください）';
    else if(!(rousaiPermil>0)) gaisanRiyu='労災保険率が 入っていません';
    if(RS && !gaisanRiyu){
      var gg=roudouGokei(rousaiWageTotal, koyoWageTotal, rousaiPermil/1000, gr.koyoFull);
      if(gg.gokei!=null){
        gaisan={ base:RS.gaisanBase(null, rousaiWageTotal), gaku:gg.gokei, fy:gr.fy, koyoFull:gr.koyoFull, rousaiPermil:rousaiPermil, awaseta:gg.awaseta };   /* 見込を 聞いていない＝前年度と 同じ 賃金で 置く */
        var katahou=!(rousaiPermil>0 && gr.koyoFull!=null);
        enno=RS.ennoDekiruka(gaisan.gaku, katahou);
        if(enno.ok) kibetsu=RS.ennoKibetsu(gaisan.gaku, 3);
      }
    }
    /* ★精算＝確定 −（前年度に 納めた 概算）★
       ★額は 会社に 聞く★（申告書の 控え・領収済通知書に 書いてある）。
       ★入れていない時は 数字を 作らない★（seisan.measured=false） */
    var seisan=roudouSeisan(g.gokei);
    return { rousaiPermil:rousaiPermil, rousaiRyo:rousaiRyo, gokeiRyo:g.gokei, awaseta:g.awaseta, gaisan:gaisan, gaisanRiyu:gaisanRiyu, enno:enno, kibetsu:kibetsu, seisan:seisan };
  }
  function roudouAoa(sum, fy){
    var aoa=[['労働保険 算定基礎賃金集計表　'+fy+'年度（労働保険年度 '+fy+'-04〜'+(fy+1)+'-03）'], [(state.company||{}).name||''], [], ROUDOU_COLS.slice()];
    sum.rows.forEach(function(x){ aoa.push([x.ym, x.rousaiCount||'', x.rousaiWage||'', x.koyoCount||'', x.koyoWage||'']); });
    aoa.push(['年度計', '', sum.rousaiWageTotal||'', '', sum.koyoWageTotal||'']);
    aoa.push([]);
    var gLabel={ippan:'一般の事業',kensetsu:'建設の事業',norin:'農林水産・清酒製造'}[sum.gyoshu]||sum.gyoshu;
    aoa.push(['【保険料の概算】']);
    aoa.push(['雇用保険 業種', gLabel]);
    aoa.push(['雇用保険 全体率(‰)', sum.koyoFull!=null?(sum.koyoFull*1000):'（率未収録・申告書でご確認）']);
    aoa.push(['雇用保険料（賃金計×全体率）', sum.koyoRyo!=null?sum.koyoRyo:'—']);
    aoa.push(['労災 保険率(‰・業種別=入力)', sum.rousaiPermil>0?sum.rousaiPermil:'（未入力）']);
    aoa.push(['労災保険料（賃金計×労災率）', sum.rousaiRyo!=null?sum.rousaiRyo:'—']);
    /* ★申告書に 書くのは この 合計★（★同額なら 合計率に 乗じてから 切り捨て★＝厚労省 Q3） */
    aoa.push(['労働保険料 合計（申告書に 書く 数字）', sum.gokeiRyo!=null?sum.gokeiRyo:'（率が そろっていません）']);
    if(sum.awaseta) aoa.push(['', '※ 労災と雇用の 算定基礎額が 同額のため、合計率に 乗じてから 切り捨てました（厚生労働省 Q3）']);
    aoa.push([]);
    aoa.push(['【申告書に 書く 数字】']);
    aoa.push(['① 確定保険料（労災＋雇用）', sum.gokeiRyo!=null?sum.gokeiRyo:'（率が そろっていません）']);
    aoa.push(['② 一般拠出金（賃金総額×0.02/1000・確定のみ）', sum.ippan?sum.ippan.gaku:'—']);
    aoa.push(['', '※ 一般拠出金の 賃金総額は 労災の 算定基礎額を 使っています（申告書の 該当ページが 画像で 読めていません）']);
    aoa.push(['③ 概算保険料（'+(fy+1)+'年度）', sum.gaisan?sum.gaisan.gaku:'—']);
    aoa.push(['', sum.gaisan?('※ '+(fy+1)+'年度の 率（労災 '+sum.gaisan.rousaiPermil+'‰＋雇用 全体 '+Math.round(sum.gaisan.koyoFull*1e5)/100+'‰）× '+fy+'年度の 賃金（'+sum.gaisan.base.riyu+'）／見込額を 別に 出す 場合は 労働局の 用紙で ご確認ください')
      :('※ '+(sum.gaisanRiyu||'概算は 出せません'))]);
    aoa.push(['④ 延納（3回に 分ける）', sum.enno?(sum.enno.ok?'できます':'できません'):'—']);
    if(sum.enno) aoa.push(['', '※ '+sum.enno.riyu]);
    if(sum.kibetsu){
      aoa.push(['　第1期（端数を 含む）', sum.kibetsu.ki[0]]);
      aoa.push(['　第2期', sum.kibetsu.ki[1]]);
      aoa.push(['　第3期', sum.kibetsu.ki[2]]);
      aoa.push(['', '※ 分けた 端数は すべて 第1期に 合算します（国等の債権債務等の金額の端数計算に関する法律 第三条）']);
    }
    if(sum.seisan && sum.seisan.measured){
      aoa.push(['⑤ 前年度に 納めた 概算保険料', num((state.company||{}).zennendoGaisan)]);
      aoa.push(['　精算', sum.seisan.kubun==='fusoku'?('不足 '+sum.seisan.gaku+'円')
        :sum.seisan.kubun==='amari'?('多く 納めています '+sum.seisan.gaku+'円')
        :'ちょうど']);
      if(sum.seisan.kubun==='amari'){
        aoa.push(['', '※ 多く 納めた分は 今年度の 概算保険料に 充てられます。'
          +'お金で 戻す 場合は 申告書だけでは 戻りません＝「労働保険料・一般拠出金還付請求書」を 別に 出してください']);
      }
    }
    aoa.push([]);
    aoa.push(['※ 賃金＝総支給（通勤手当・賞与含む）。役員は労災・雇用とも対象外、雇用保険オフの人は雇用保険の対象外。労災率は業種別のため申告書の率を入力してください。']);
    return aoa;
  }
  function roudouHTML(sum, fy){
    var gLabel={ippan:'一般の事業',kensetsu:'建設の事業',norin:'農林水産・清酒製造'}[sum.gyoshu]||sum.gyoshu;
    var note='<p class="hint" style="margin:0 0 10px"><span class="help-i" data-help="koyoGyoshu">💡</span><button class="btn-ghost" data-choxlsx="roudou" style="margin-left:8px;padding:4px 10px;font-size:11px">Excel</button></p>';
    var anyData=sum.rows.some(function(x){return x.rousaiWage>0||x.koyoWage>0;});
    if(!anyData) return note+'<div class="card"><p class="hint">'+fy+'年度の確定済み明細がありません。</p></div>';
    var head='<tr>'+ROUDOU_COLS.map(function(c){return '<th>'+esc(c)+'</th>';}).join('')+'</tr>';
    var body=sum.rows.map(function(x){ return '<tr><td>'+esc(x.ym)+'</td><td class="num">'+(x.rousaiCount||'')+'</td><td class="num">'+(x.rousaiWage?yen(x.rousaiWage):'')+'</td><td class="num">'+(x.koyoCount||'')+'</td><td class="num">'+(x.koyoWage?yen(x.koyoWage):'')+'</td></tr>'; }).join('');
    body+='<tr class="dc-net"><td>年度計</td><td class="num"></td><td class="num">'+yen(sum.rousaiWageTotal)+'</td><td class="num"></td><td class="num">'+yen(sum.koyoWageTotal)+'</td></tr>';
    var koyoRateTxt=sum.koyoFull!=null?('全体 '+(sum.koyoFull*1000).toFixed(1)+'‰（労働者＋事業主・自動）'):'率未収録（申告書でご確認）';
    var ryoBox='<div class="card" style="margin-top:10px"><div class="card-h">保険料の概算</div>'
      +'<div style="display:flex;flex-wrap:wrap;gap:14px 24px;padding:4px 2px;font-size:13px">'
      +'<div><div class="hint">雇用保険（'+esc(gLabel)+'・'+koyoRateTxt+'）</div><b style="font-size:16px">'+(sum.koyoRyo!=null?yen(sum.koyoRyo):'—')+'</b></div>'
            +'<div><div class="hint" id="rousai-fuda">労災（'+esc(rousaiFudaJi(state.company))+'）</div>'
        +'<select class="finput" data-rousai-shurui="1" style="max-width:320px">'
        +'<option value="">（選んでください）</option>'
        +((window.RousaiRitsu?RousaiRitsu.list():[]).map(function(r){
            return '<option value="'+esc(r.shurui)+'"'+((state.company||{}).rousaiShurui===r.shurui?' selected':'')+'>'
              +esc(r.bunrui+'／'+r.shurui)+'（'+r.permil+'‰）</option>'; }).join(''))
        +'<option value="船舶所有者の事業"'+((state.company||{}).rousaiShurui==='船舶所有者の事業'?' selected':'')+'>船舶所有者の事業（42‰）</option>'
        +'<option value="__te__"'+(((state.company||{}).rousaiShurui==='__te__')?' selected':'')+'>一覧に無い（率を 自分で 入れる）</option>'
        +'</select>'
        +(((state.company||{}).rousaiShurui==='__te__')
          ? ('<span style="display:inline-flex;align-items:center;gap:6px;margin-left:8px"><input class="finput num" data-rousai-rate="1" inputmode="decimal" style="width:80px" value="'+esc(String((state.company||{}).rousaiRate||''))+'"><span class="hint">‰</span></span>')
          : '')
        +'<div style="margin-top:4px"><b id="roudou-rousai-ryo" style="font-size:16px">'+(sum.rousaiRyo!=null?yen(sum.rousaiRyo):'—')+'</b></div></div>'
      +'<div><div class="hint">一般拠出金（石綿）</div><b style="font-size:16px">'
        +(sum.ippan?yen(sum.ippan.gaku):'—')+'</b>'
        /* ★未測定を 画面にも 出す★（2026-09-04 指示役＝Excelを 開かない 人には 伝わらない） */
        +'<div class="hint2" style="margin-top:2px">※ 賃金総額は 労災と 同じ額で 計算（まだ 原文で 確かめられていません）</div></div>'
      +'<div><div class="hint">前年度に 納めた 概算保険料</div>'
        +'<input class="finput num" data-zennendo-gaisan="1" inputmode="numeric" style="width:130px" value="'+esc(String((state.company||{}).zennendoGaisan||''))+'">'
        +'<div style="margin-top:4px"><b id="roudou-seisan" style="font-size:16px">'+roudouSeisanJi(sum.seisan)+'</b></div></div>'
            +'</div><p class="hint" style="margin:8px 0 0">労災率が 申告書の 率と 違う 時は 労働局へ ご確認ください。</p></div>';
    return note+'<div class="card"><div class="card-h">労働保険 算定基礎賃金集計表（'+fy+'年度）</div><div class="dc-wrap"><table class="dc-tab"><thead>'+head+'</thead><tbody>'+body+'</tbody></table></div></div>'+ryoBox;
  }
  function renderRoudou(sub){ var fy=roudouFYof();
    choKaku('roudou', sub, fy+'-04', (fy+1)+'-03', function(recs){
      state._roudouSum=roudouSummary(recs, fy, state.employees); return roudouHTML(state._roudouSum, fy); }); }
  // 資格取得届・喪失届(健康保険・厚生年金保険 被保険者資格取得届/喪失届): 入社日=資格取得日、退職日翌日=資格喪失日。
  //  取得は標準報酬(取得時見込み=shahoBase)、喪失は喪失日＋理由(退職)。出典=日本年金機構。★マイナンバー不使用(基礎年金番号・整理番号は 従業員マスタの kisoNenkin / hokenshaNo)★。
  function ymdPlus1(ymd){ var m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd||'')); if(!m) return ''; // 資格喪失日=退職日の翌日(暦日繰上げ・月末/年末対応)
    var y=+m[1], mo=+m[2], d=+m[3], dim=new Date(y, mo, 0).getDate(); d++; if(d>dim){ d=1; mo++; if(mo>12){ mo=1; y++; } }
    return y+'-'+('0'+mo).slice(-2)+'-'+('0'+d).slice(-2); }
  function isKaigoNow(e, ymd){ var pc=window.PayrollCalc; var ym=String(ymd||'').slice(0,7)||state.month; return (pc&&pc.isKaigoTarget)?!!pc.isKaigoTarget(e.birthYmd, ym):false; }
  var SHIKAKU_COLS=['区分','被保険者整理番号','氏名','生年月日','資格取得日／喪失日','標準報酬月額(健保)','等級(健保)','標準報酬月額(厚年)','等級(厚年)','喪失理由','備考'];
  function shikakuRows(emps){
    var SHH=(typeof SHAKAIHOKEN_HYO!=='undefined')?SHAKAIHOKEN_HYO:(window&&window.SHAKAIHOKEN_HYO);
    var rows=[];
    (emps||[]).forEach(function(e){ var yakuin=(e.payType==='役員'); // 役員も健保・厚年の被保険者=取得/喪失の対象(備考で区別)
      var sb=shahoBasisOf(e), hoshu=(sb&&sb.hoshu>0)?sb.hoshu:0;
      var decH=(SHH&&hoshu)?SHH.gradeOfHealth(hoshu):null, decP=(SHH&&hoshu)?SHH.gradeOf(hoshu):null;
      // 取得届: 入社日あり
      if(e.joinYmd){ var notesA=[]; if(yakuin)notesA.push('役員'); if(isKaigoNow(e,e.joinYmd))notesA.push('介護保険 第2号'); if(stLabel(e))notesA.push(stLabel(e)); if(isOver70(e,String(e.joinYmd).slice(0,7)))notesA.push('70歳以上');
        rows.push({ kind:'取得', emp:e, name:e.name||'', birthYmd:e.birthYmd||'', date:e.joinYmd, decH:decH?decH.hyojun:0, decHGrade:decH?decH.tokyu:0, decP:decP?decP.hyojun:0, decPGrade:decP?decP.tokyu:0, reason:'', note:notesA.join('／') }); }
      // 喪失届: 退職日あり=喪失日を計算。★退職ボタンだけ(retired)で退職日未入力の人も静かに落とさず、要入力として拾う★
      if(e.taishokuYmd){ var lossYmd=ymdPlus1(e.taishokuYmd); var notesL=[]; if(yakuin)notesL.push('役員'); if(isOver70(e,String(e.taishokuYmd).slice(0,7)))notesL.push('70歳以上');
        rows.push({ kind:'喪失', emp:e, name:e.name||'', birthYmd:e.birthYmd||'', date:lossYmd, decH:0, decHGrade:0, decP:0, decPGrade:0, reason:'退職等', note:notesL.join('／') }); }
      else if(e.retired){ var notesR=[]; if(yakuin)notesR.push('役員'); notesR.push('退職日を入力してください'); // retired=trueだが退職日未入力→喪失届が漏れないよう要入力で表示
        rows.push({ kind:'喪失', emp:e, name:e.name||'', birthYmd:e.birthYmd||'', date:'', decH:0, decHGrade:0, decP:0, decPGrade:0, reason:'退職等', note:notesR.join('／') }); }
    });
    return rows;
  }
  function shikakuAoa(rows){
    var aoa=[['健康保険・厚生年金保険 被保険者 資格取得届／資格喪失届'], [(state.company||{}).name||''], [], SHIKAKU_COLS.slice()];
    rows.forEach(function(x){ aoa.push([ x.kind, seiriNoOf(x), x.name, x.birthYmd, x.date, x.decH||'', x.decHGrade||'', x.decP||'', x.decPGrade||'', x.reason, x.note ]); });
    aoa.push([]); aoa.push(['※ 資格取得日＝入社日、資格喪失日＝退職日の翌日。標準報酬は取得時の見込み（届出後に決定通知）。被保険者整理番号は従業員マスタ（詳細設定→社会保険）に入れた番号。基礎年金番号は各自記入。マイナンバーは扱いません（各自記入）。']);
    return aoa;
  }
  /* ★資格取得届の 電子申請 CSV に 渡す物★（2026-09-05）
     ★算定・月変・賞与と 同じ 形★＝事業所は 会社情報から、人は 従業員マスタから。
     ★このアプリは マイナンバーを お預かりしない★ので、年金機構の 相関チェックで
     郵便番号・住所（カナ）が 必須に なる（項番29・30・31）。 */
  function shutokuCsvInput(x){
    var c=state.company||{}, e=x.emp||{};
    var sk=(window.TodokedeCsv&&TodokedeCsv.splitSeiriKigou)?TodokedeCsv.splitSeiriKigou(c.seiriKigou):null;
    var sb=shahoBasisOf(e), hoshu=(sb&&sb.hoshu>0)?sb.hoshu:0;
    return {
      jimusho:{ todofuken:(window.TodokedeCsv?TodokedeCsv.KEN_CODE[c.pref]:'')||'',
        gunshiku:sk?sk.gunshiku:'', kigou:sk?sk.kigou:'', jigyoshoNo:c.jigyoshoNo||'',
        zipOya:hanSuji(c.zip).replace(/[^0-9]/g,'').slice(0,3), zipKo:hanSuji(c.zip).replace(/[^0-9]/g,'').slice(3,7),
        address:c.addr||'', name:c.name||'', nushi:c.nushi||'',
        tel1:String(c.tel||'').split('-')[0]||'', tel2:String(c.tel||'').split('-')[1]||'', tel3:String(c.tel||'').split('-')[2]||'' },
      emp:{ seiriNo:e.hokenshaNo||'', kana:e.kana||e.furiKana||'', kanji:e.name||'', birthYmd:e.birthYmd||'',
        seibetsu:e.seibetsu||'', zip:e.zip||'', jushoKana:e.jushoKana||'', jushoKanji:e.address||'' },
      shutokuYmd: x.date||'',
      /* ★今日は 画面が 渡す★（lib は 時計を 持たない＝headless の 決まり）
         原文＝「『資格取得年月日』≦『システムチェック実施日』であること」 */
      kyou: new Date().toISOString().slice(0,10),
      tsuka: hoshu, genbutsu: 0,
      bikou:{ over70: isOver70(e, String(x.date||'').slice(0,7)),
        fuyo: Number(e.fuyou||0)>0,
        nijo: false,
        tanjikan: !!stType(e),
        saikoyo: false }
    };
  }
  /* ★出せる／出せないを 実物から 出す箱★（★出来ていない物のボタンを 見せない★） */
  function shutokuCsvBox(rows){
    if(!window.TodokedeCsv||!TodokedeCsv.shutokuRow) return '';
    var toku=(rows||[]).filter(function(x){ return x.kind==='取得'; });
    if(!toku.length) return '';
    var maru=[]; toku.forEach(function(x){ maru=maru.concat(TodokedeCsv.shutokuWarn(shutokuCsvInput(x))); });
    var deru=toku.filter(function(x){ return TodokedeCsv.dasuKaShutoku(shutokuCsvInput(x)); });
    /* ★事業所の 聞き取りは 算定と 同じ 1か所★（写しを 持たない＝片方だけ 直る事故を 止める） */
    var toi=jimushoToi();
    var tomeru=toi.tarinai.slice();
    return '<div class="card" style="margin-top:10px"><div class="card-h">電子申請用の CSV（資格取得届・年金事務所へ）</div>'
      +toi.toi
      +(maru.length?('<div class="cr-warn" style="margin:8px 0 0">⚠ <b>この方は 入れていません</b><br>'
        +maru.map(esc).join('<br>')+'</div>'):'')
      +(tomeru.length?('<div class="cr-warn" style="margin:8px 0 0">⚠ <b>まだ 出せません</b><br>'+tomeru.map(esc).join('<br>')+'</div>')
        :'')
      +'<div style="margin-top:10px"><button class="btn-primary" id="b-shutoku-csv"'+((deru.length&&!tomeru.length)?'':' disabled')+'>'
      +(tomeru.length?('CSVを作る（'+tomeru.length+'件 直してから）')
        :(deru.length?('CSVを作る（'+deru.length+'人・SHFD0006.CSV）'):'出せる人が いません'))+'</button></div></div>';
  }
  /* ★資格喪失届の 電子申請 CSV に 渡す物★（2026-09-05）
     ★喪失日＝退職日の 翌日★（原文 項番14「原因が'4'（退職等）→ 資格喪失年月日＝退職日死亡日＋１日」）
     ＝うちの shikakuRows が もう ymdPlus1 で 出している（突き合わせ済み） */
  function soshitsuCsvInput(x){
    var c=state.company||{}, e=x.emp||{};
    var sk=(window.TodokedeCsv&&TodokedeCsv.splitSeiriKigou)?TodokedeCsv.splitSeiriKigou(c.seiriKigou):null;
    return {
      jimusho:{ todofuken:(window.TodokedeCsv?TodokedeCsv.KEN_CODE[c.pref]:'')||'',
        gunshiku:sk?sk.gunshiku:'', kigou:sk?sk.kigou:'', jigyoshoNo:c.jigyoshoNo||'',
        zipOya:hanSuji(c.zip).replace(/[^0-9]/g,'').slice(0,3), zipKo:hanSuji(c.zip).replace(/[^0-9]/g,'').slice(3,7),
        address:c.addr||'', name:c.name||'', nushi:c.nushi||'',
        tel1:String(c.tel||'').split('-')[0]||'', tel2:String(c.tel||'').split('-')[1]||'', tel3:String(c.tel||'').split('-')[2]||'' },
      emp:{ seiriNo:e.hokenshaNo||'', kana:e.kana||e.furiKana||'', kanji:e.name||'', birthYmd:e.birthYmd||'',
        kisoNenkin:e.kisoNenkin||'' },
      taishokuYmd: e.taishokuYmd||'',
      soshitsuYmd: x.date||'',                 /* ★退職日の 翌日★（shikakuRows が 作る） */
      gen: (window.TodokedeCsv&&TodokedeCsv.SOSHITSU_GEN)?TodokedeCsv.SOSHITSU_GEN.taishoku:'4',
      /* ★今日は 画面が 渡す★（lib は 時計を 持たない） */
      kyou: new Date().toISOString().slice(0,10),
      bikou:{ fugaito: isOver70(e, String(x.date||'').slice(0,7)) }
    };
  }
  /* ★出せる／出せないを 実物から 出す箱★ */
  function soshitsuCsvBox(rows){
    if(!window.TodokedeCsv||!TodokedeCsv.soshitsuRow) return '';
    var sos=(rows||[]).filter(function(x){ return x.kind==='喪失'; });
    if(!sos.length) return '';
    var maru=[]; sos.forEach(function(x){ maru=maru.concat(TodokedeCsv.soshitsuWarn(soshitsuCsvInput(x))); });
    var deru=sos.filter(function(x){ return TodokedeCsv.dasuKaSoshitsu(soshitsuCsvInput(x)); });
    var toi=jimushoToi();
    var tomeru=toi.tarinai.slice();
    return '<div class="card" style="margin-top:10px"><div class="card-h">電子申請用の CSV（資格喪失届・年金事務所へ）</div>'
      +'<p class="hint" style="margin:0 0 8px">※ <b>健康保険組合</b>に出す会社は、この電子申請では出せません。</p>'
      +toi.toi
      +(maru.length?('<div class="cr-warn" style="margin:8px 0 0">⚠ <b>この方は 入れていません</b><br>'
        +maru.map(esc).join('<br>')+'</div>'):'')
      +(tomeru.length?('<div class="cr-warn" style="margin:8px 0 0">⚠ <b>まだ 出せません</b><br>'+tomeru.map(esc).join('<br>')+'</div>')
        :'')
      +'<div style="margin-top:10px"><button class="btn-primary" id="b-soshitsu-csv"'+((deru.length&&!tomeru.length)?'':' disabled')+'>'
      +(tomeru.length?('CSVを作る（'+tomeru.length+'件 直してから）')
        :(deru.length?('CSVを作る（'+deru.length+'人・SHFD0006.CSV）'):'出せる人が いません'))+'</button></div></div>';
  }
  /* ★被扶養者(異動)届（2202700）の 電子申請 CSV★（2026-09-08）
     ★1枚の 届書に 入るのは 配偶者1人＋その他2人まで★（原文 項番22〜135）。
       3人目からは ★行を 分ける★＝同じ 被保険者で 2行目・3行目を 作る（原文どおり）。
     ★配偶者は その他の 表に 居ない★＝画面の 続柄で 'haigusha' を 選んだ人を 振り分ける。 */
  /* ★★従前の 改定月を 届出の 形に 直す 1か所（2026-09-14）★★
     画面の 欄は ★月（2026-04）★で 聞く＝人に 日まで 打たせない。
     ところが lib の gengoOf は ★年月日（2026-04-01）でないと 何も 返さない★
     （todokede-csv.js 49-52「読めない日付は 何も 返さない」）。
     ⇒ ★1日を 足して 渡す★。★2か所（算定・月変）で 別々に 書かない★
        （今日 何度も 踏んだ＝★作る道が 2本 在る時は 必ず ずれる★）。
     ★空なら 空のまま★＝門が「まだです」と 言うのを 邪魔しない。 */
  function zenzenKaiteiOf(e){
    var v=String((e&&e.zenzenKaiteiYmd)||'').trim();
    if(/^\d{4}-\d{2}$/.test(v)) return v+'-01';
    return v;                                   /* 既に 年月日／空 は そのまま */
  }
  function fuyoJimusho(){
    var c=state.company||{};
    var sk=(window.TodokedeCsv&&TodokedeCsv.splitSeiriKigou)?TodokedeCsv.splitSeiriKigou(c.seiriKigou):null;
    return { todofuken:(window.TodokedeCsv?TodokedeCsv.KEN_CODE[c.pref]:'')||'',
      gunshiku:sk?sk.gunshiku:'', kigou:sk?sk.kigou:'', jigyoshoNo:c.jigyoshoNo||'',
      zipOya:hanSuji(c.zip).replace(/[^0-9]/g,'').slice(0,3), zipKo:hanSuji(c.zip).replace(/[^0-9]/g,'').slice(3,7),
      address:c.addr||'', name:c.name||'', nushi:c.nushi||'',
      tel1:String(c.tel||'').split('-')[0]||'', tel2:String(c.tel||'').split('-')[1]||'', tel3:String(c.tel||'').split('-')[2]||'' };
  }
  /* ★1人の 従業員 → 届書 何枚ぶん か★（配偶者1＋その他2 ずつ 切る） */
  function fuyoInputsOf(e){
    var ks=(e&&e.kazoku||[]).filter(function(k){ return k && (k.kanji||k.kana||k.birthYmd); });
    if(!ks.length) return [];
    var hai=null, sono=[];
    ks.forEach(function(k){ if(String(k.zokugara||'')==='haigusha' && !hai) hai=k; else sono.push(k); });
    var kyou=new Date().toISOString().slice(0,10);
    var moto={ jimusho:fuyoJimusho(),
      emp:{ seiriNo:e.hokenshaNo||'', kana:e.kana||e.furiKana||'', kanji:e.name||'', birthYmd:e.birthYmd||'',
        seibetsu:e.seibetsu||'', zip:e.zip||'', jushoKanji:e.address||'', kisoNenkin:e.kisoNenkin||'' },
      ukeYmd:kyou, kyou:kyou };
    /* ★★異動の別ごとに 分ける（2026-09-14）★★
       ★1枚の 届書に 入る 異動の別は 1つ★（原文 項番21）。
       同じ月に「1人 増えて 1人 減った」は ふつうに 起きるので、
       ★人ごとの 選び★を 束ねて ★増えた／減った／変わった の 3束★に 分け、
       それぞれを 配偶者1＋その他2 で 切る。
       前は ここが idou:'1' の 決め打ちで ★増えた時しか 出せなかった★。 */
    var idouOf=function(k){ var v=String((k&&k.idou)||'1'); return (v==='2'||v==='3')?v:'1'; };
    var out=[], k2;
    ['1','2','3'].forEach(function(ido){
      var h=(hai && idouOf(hai)===ido)?hai:null;
      var ss=sono.filter(function(k){ return idouOf(k)===ido; });
      if(!h && !ss.length) return;
      if(!ss.length){ k2=Object.assign({}, moto); k2.idou=ido; k2.hai=h; k2.sonota=[]; out.push(k2); return; }
      for(var s=0;s<ss.length;s+=2){
        k2=Object.assign({}, moto);
        k2.idou=ido;
        k2.hai=(s===0)?h:null;         /* ★配偶者は 1枚目だけ★＝2枚 出すと 二重に 届け出る */
        k2.sonota=ss.slice(s,s+2);
        out.push(k2);
      }
    });
    return out;
  }
  function fuyoTodoke(){
    var out=[];
    (state.employees||[]).forEach(function(e){
      if(e.employmentType==='contractor') return;   /* 業務委託に 被扶養者届は 無い */
      fuyoInputsOf(e).forEach(function(inp){ out.push({ emp:e, inp:inp }); });
    });
    return out;
  }
  function fuyoCsvBox(){
    if(!window.TodokedeCsv||!TodokedeCsv.fuyoCsv) return '';
    var all=fuyoTodoke();
    if(!all.length) return '';
    var deru=[], maru=[];
    all.forEach(function(x){
      var d=TodokedeCsv.dasuKaFuyo(x.inp);
      if(d.ok) deru.push(x);
      else d.naze.forEach(function(w){ maru.push((x.emp.name||'（名前なし）')+'…'+w); });
    });
    var toi=jimushoToi();
    var tomeru=toi.tarinai.slice();
    var ninzu=all.reduce(function(a,x){ return a+(x.inp.hai?1:0)+x.inp.sonota.length; },0);
    return '<div class="card" style="margin-top:10px"><div class="card-h">電子申請用の CSV（被扶養者(異動)届・年金事務所へ）</div>'
      +'<p class="hint" style="margin:0 0 8px">今 <b>'+ninzu+'人</b>・届書 <b>'+all.length+'枚</b></p>'
      +toi.toi
      +(maru.length?('<div class="cr-warn" style="margin:8px 0 0">⚠ <b>この方は 入れていません</b><br>'
        +maru.slice(0,12).map(esc).join('<br>')
        +(maru.length>12?('<br>…ほか '+(maru.length-12)+'件'):'')+'</div>'):'')
      +(tomeru.length?('<div class="cr-warn" style="margin:8px 0 0">⚠ <b>まだ 出せません</b><br>'+tomeru.map(esc).join('<br>')+'</div>')
        :'')
      +'<div style="margin-top:10px"><button class="btn-primary" id="b-fuyo-csv"'+((deru.length&&!tomeru.length)?'':' disabled')+'>'
      +(tomeru.length?('CSVを作る（'+tomeru.length+'件 直してから）')
        :(deru.length?('CSVを作る（'+deru.length+'枚・SHFD0006.CSV）'):'出せる人が いません'))+'</button></div></div>';
  }
  function shikakuHTML(rows){
    var note='<p class="hint" style="margin:0 0 10px"><span class="help-i" data-help="shaho">💡</span><button class="btn-ghost" data-choxlsx="shikaku" style="margin-left:8px;padding:4px 10px;font-size:11px">Excel</button></p>';
    if(!rows.length) return note+'<div class="card"><p class="hint">入社日・退職日が入力された従業員がいません。</p></div>';
    var head='<tr>'+SHIKAKU_COLS.map(function(c){return '<th>'+esc(c)+'</th>';}).join('')+'</tr>';
    var body=rows.map(function(x){ var isLoss=(x.kind==='喪失');
      var cells=[x.kind, seiriNoOf(x), x.name, x.birthYmd, x.date, (x.decH?yen(x.decH):''), (x.decHGrade||''), (x.decP?yen(x.decP):''), (x.decPGrade||''), x.reason, x.note];
      return '<tr'+(isLoss?' style="background:#FCF3F2"':'')+'>'+cells.map(function(c,i){ return '<td class="'+((i>=5&&i<=8)?'num':'')+'">'+esc(String(c))+'</td>'; }).join('')+'</tr>';
    }).join('');
    return note+'<div class="card"><div class="card-h">資格取得届／喪失届</div><div class="dc-wrap"><table class="dc-tab"><thead>'+head+'</thead><tbody>'+body+'</tbody></table></div></div>'+shutokuCsvBox(rows)+soshitsuCsvBox(rows);
  }
  function renderShikaku(sub){ var host=$('#view-cho'); state._shikakuRows=shikakuRows(state.employees);
    /* ★家族の届出は 入社退社と 別の話★＝資格の行が 0本でも この箱は 出す */
    host.innerHTML=sub+todokedeIchiranHTML()+shikakuHTML(state._shikakuRows)+fuyoCsvBox(); }
  /* ★何が 出せるかの 表★（2026-09-05 指示役の 注文）
     ★お客さんが「何が 出せるか」を 見て 分かる★
     ★書き方の 決まり★
       ①★お客さんの 言葉で★（様式の 番号は 添えるだけ）
       ②「まだ」の 理由を 分ける
          uchi   … ★うちが 作っていない★
          nenkin … ★年金機構の 検査が 対応していない★（操作説明書 Ｑ2-5・うちの せいでは ない）
       ③★出来ていない 物の ボタンは 出さない★
     ★一番 大事★＝★「出せる」を 手書きに しない★
       ＝TodokedeCsv に ★作る 関数が 在るか★ で 決める
       ＝手で 書くと ★画面が 嘘に なる★（2026-09-04 の「◯つ」と 同じ 型） */
  var TDK_LIST = [
    { itsu:'毎年 7月10日まで（4〜6月の給与から）', nm:'算定基礎届',   yoshiki:'2225700', tsukuru:'santeiRow' },
    { itsu:'給料が大きく変わった時（3か月後）',     nm:'月額変更届',   yoshiki:'2221700', tsukuru:'gekkakuRow' },
    { itsu:'賞与を払った日から5日以内',             nm:'賞与支払届',   yoshiki:'2265700', tsukuru:'shoyoRow' },
    { itsu:'入社した時（5日以内）',                 nm:'資格取得届',   yoshiki:'2200700', tsukuru:'shutokuRow' },
    /* ★資格喪失届＝「これから 作ります」では ★嘘★★（2026-09-05 原文で 数えて 分かった）
       ★原文★ csv201.pdf 項番12 基礎年金番号（課所符号）
         「★『個人番号』に 入力がない場合 入力されていること★」
       ⇒★マイナンバーか 基礎年金番号の どちらかが 必須★／★うちは どちらも 預かっていない★
       ⇒★今の 作りでは 1件も 出せません★＝「待てば 出せる」と 読ませない
       ★取得届とは 違う★＝取得は 個人番号を 省くと 郵便番号＋住所（カナ）で 代われた（項番29-31）。
         喪失は ★住所の 欄が そもそも 無い★。
       ★戻す条件★＝司さんが「基礎年金番号を お預かりする」と 決めた日（紙 kyuyo/docs/soshitsu-2201700.md） */
    { itsu:'退社した時（5日以内）',                 nm:'資格喪失届',   yoshiki:'2201700', tsukuru:'soshitsuRow' },
    /* ★2026-09-08 出せるように なった★＝土台(fuyoRow/fuyoCsv)＋家族を入れる画面＋保管＋見張り。
       ★今 出せるのは「増えた（該当）」だけ★＝減った・変わったは まだ 画面が 無い。
       CSVを 作るのは fuyoCsv、材料が 揃っているかは dasuKaFuyo が 見る。 */
    { itsu:'家族が増えた時（5日以内）',               nm:'被扶養者(異動)届・国民年金第3号', yoshiki:'2202700', tsukuru:'fuyoCsv' },
    { itsu:'産前産後休業をとる時',                   nm:'産前産後休業取得者申出書', yoshiki:'2273700', tsukuru:null, riyu:'nenkin' },
    { itsu:'育児休業をとる時',                       nm:'育児休業等取得者申出書',   yoshiki:'2263700', tsukuru:null, riyu:'nenkin' }
  ];
  function todokedeIchiran(){
    var TD=window.TodokedeCsv;
    return TDK_LIST.map(function(x){
      /* ★土台が 在る＝出せる、では ない★（2026-09-08 実測して 直した）
         被扶養者(異動)届は ★CSVを作る土台(fuyoRow)を 先に 作った★が、
         ★家族を 入れる 画面と 保管が まだ 無い★（アプリは 扶養の「人数」しか 持っていない）。
         土台だけで「出せます」と 出すと ★押しても 空の紙が 出る＝出せない物の ボタンを 見せる★。
         ⇒ ★材料(いる物)も 見る★＝x.iru が 在る物は、その材料が 揃うまで「これから 作ります」。 */
      var dekiru=!!(TD && x.tsukuru && typeof TD[x.tsukuru]==='function');
      return { itsu:x.itsu, nm:x.nm, yoshiki:x.yoshiki, tsukuru:x.tsukuru,
        dekiru:dekiru, iru:x.iru||'', riyu:dekiru?'':(x.riyu||'uchi') };
    });
  }
  function todokedeIchiranHTML(){
    var list=todokedeIchiran();
    var gyo=list.map(function(x){
      /* ★「まだ」の 理由は 3段★（2026-09-05 に 3段目を 足した）
           uchi    … うちが まだ 作っていない
           nenkin  … 年金機構の 検査が この 届出に 対応していない（うちの せいでは ない）
           azukari … ★預かっていない 物が 要る★（基礎年金番号）＝★待っても 出せない★ */
      var fuda=x.dekiru
        ? '<span style="font-weight:700">出せます</span>'   /* ★色で 言わない★＝読ませる字は 薄い黒（司さんの決まり）。太さで 分ける */
        : (x.riyu==='nenkin'
           ? '<span class="hint2">年金機構の 検査が この 届出に 対応していません</span>'
           : x.riyu==='azukari'
             ? '<span class="hint2">基礎年金番号が 要ります（このアプリでは お預かりしていません）</span>'
             : '<span class="hint2">これから 作ります</span>');
      /* ★左に 揃える★（表の 既定が 右寄せで 読みにくかった＝2026-09-05 絵で 見て 気づいた） */
      var td='padding:6px 8px;border-bottom:1px solid var(--line,#e5e5e5);text-align:left';
      return '<tr><td class="tdk-i" style="'+td+'">'+esc(x.itsu)+'</td>'
        +'<td class="tdk-n" style="'+td+'">'+esc(x.nm)
        +'<span class="hint2" style="margin-left:6px">'+esc(x.yoshiki)+'</span></td>'
        +'<td style="'+td+'">'+fuda+'</td></tr>';
    }).join('');
    var deru=list.filter(function(x){return x.dekiru;}).length;
    /* ★スマホでは 表が 横に はみ出して ★「今」の 列（一番 大事）が 見えない★★
       （2026-09-05 幅390 の 絵で 気づいた）
       ⇒★狭い時は 表を やめて 1件ずつ 積む★（横に スクロールさせない） */
    var css='<style>'
      +'.tdk-t{width:100%;font-size:13px;border-collapse:collapse}'
      +'@media(max-width:640px){'
      +' .tdk-t,.tdk-t tbody,.tdk-t tr,.tdk-t td{display:block;width:auto}'
      +' .tdk-t thead{display:none}'
      +' .tdk-t tr{border:1px solid var(--line,#e5e5e5);border-radius:8px;padding:8px 10px;margin-bottom:8px}'
      +' .tdk-t td{border:0!important;padding:1px 0!important}'
      +' .tdk-t td.tdk-i{color:#555555;font-size:12px}'   /* ★#6a6d62は 段に 無い 4つめの 薄い黒だった（2026-09-05 実測）★ */
      +' .tdk-t td.tdk-n{font-weight:600}'
      +'}</style>';
    return css+'<div class="card" style="margin-bottom:10px"><div class="card-h">年金事務所へ出す届出（電子申請）</div>'
      +'<p class="hint" style="margin:0 0 8px">今 このアプリで 出せるのは <b>'+deru+'件</b>です。'
      +'</p>'
      +'<table class="tdk-t"><thead><tr>'
      +'<th style="text-align:left;padding:6px 8px">いつ</th>'
      +'<th style="text-align:left;padding:6px 8px">届出</th>'
      +'<th style="text-align:left;padding:6px 8px">今</th>'
      +'</tr></thead><tbody>'+gyo+'</tbody></table></div>';
  }
  function renderChoView(){ var host=$('#view-cho'); if(!host)return; var v=state.choView||'shakai'; choKesu(v); var sub=choSub(v)
    +'<div class="card" style="padding:12px;margin-bottom:10px;display:flex;align-items:center;gap:10px;flex-wrap:wrap"><b style="font-size:13px;flex:1">退職金の税金</b><button class="btn-ghost" data-taishoku-calc="1" style="white-space:nowrap">退職金を計算</button></div>';
    if(v==='dept') host.innerHTML=sub+deptSummaryHTML();
    else if(v==='daicho'){ host.innerHTML=sub+'<div class="card"><div class="card-h">賃金台帳</div><p class="hint">読込中…</p></div>'; renderChinginDaicho(sub); }
    else if(v==='santei'){ host.innerHTML=sub+todokedeIchiranHTML()+'<div class="card"><div class="card-h">算定基礎届</div><p class="hint">読込中…</p></div>'; renderSantei(sub); }
    else if(v==='gekkaku'){ host.innerHTML=sub+todokedeIchiranHTML()+'<div class="card"><div class="card-h">月額変更届</div><p class="hint">読込中…</p></div>'; renderGekkaku(sub); }
    else if(v==='roudou'){ host.innerHTML=sub+'<div class="card"><div class="card-h">労働保険</div><p class="hint">読込中…</p></div>'; renderRoudou(sub); }
    else if(v==='shikaku'){ renderShikaku(sub); }
    else if(v==='chosho'){ host.innerHTML=sub+'<div class="card"><div class="card-h">支払調書</div><p class="hint">読込中…</p></div>'; renderChosho(sub); }
    else if(v==='meibo'){ host.innerHTML=sub+roudoushaMeiboHTML(); }
    else host.innerHTML=sub+shakaiListHTML(); }

  /* ★★労働者名簿（労基法107条・労基則53条・様式第十九号）★★（2026-09-19 司さん「たせ」）
     ★法の 字は 記憶で 書かず e-Gov 法令API の 原文を 引いた★（2026-09-19 取得）
       労基法  https://laws.e-gov.go.jp/api/2/law_data/322AC0000000049
       労基則  https://laws.e-gov.go.jp/api/2/law_data/322M40000100023
     ★107条★「使用者は、各事業場ごとに労働者名簿を、各労働者（★日日雇い入れられる者を除く★）
              について調製し、労働者の氏名、生年月日、★履歴★その他厚生労働省令で定める事項を
              記入しなければならない」
     ★則53条1項★ 一 性別／二 住所／★三 従事する業務の種類★／四 雇入の年月日／
                  ★五 退職の年月日及びその事由（解雇の場合は その理由を含む）★／
                  ★六 死亡の年月日及びその原因★
     ★則53条2項★「常時★三十人未満★の労働者を使用する事業においては、前項第三号に掲げる
                  事項を記入することを要しない」
     ★109条★ 五年間 保存／★則56条一号★ 起算日＝★労働者の死亡、退職又は解雇の日★
     ★出さない★ … 日日雇い入れられる者（法107条の 括弧書き）＝★条文の 通り★
     ★決めない★ … 「30人未満なら 出さない」では なく ★欄は 出して 空でよいと 書く★ */
  function roudoushaMeiboHTML(){
    var emps=(state.employees||[]);
    var nin=emps.length;
    var miman=nin<30;   /* ★常時30人未満＝則53条2項★（★今の 名簿の 人数で 出す＝数を 隠さない★） */
    /* ★表の 作りは ★賃金台帳と 同じ `dc-tab`★★＝★新しい class を 自分で 作らない★
       （`.dc-tab` … 1列目 左寄せ・見出し 固定・横に スクロール＝名簿の 形に 合う） */
    var atama='<thead><tr><th>氏名</th><th>生年月日</th><th>性別</th><th>住所</th><th>履歴</th>'
      +'<th>従事する業務の種類</th><th>雇入の年月日</th><th>退職の年月日</th><th>退職の事由</th>'
      +'<th>死亡の年月日</th><th>死亡の原因</th></tr></thead>';
    var karappo='<span style="color:#92500A">未記入</span>';
    var mi=function(x){ return (x==null||x==='')?karappo:esc(String(x)); };
    var gyo=emps.map(function(e){
      return '<tr><td class="dc-lb">'+mi(e.name)+'</td><td>'+mi(e.birthYmd)+'</td><td>'+mi(e.seibetsu)+'</td>'
        +'<td>'+mi(e.address)+'</td><td>'+mi(e.rireki)+'</td>'
        +'<td>'+(miman?'<span class="hint2">30人未満は記入不要</span>':mi(e.gyomuShurui))+'</td>'
        +'<td>'+mi(e.joinYmd)+'</td><td>'+mi(e.taishokuYmd)+'</td><td>'+mi(e.taishokuJiyu)+'</td>'
        +'<td>'+mi(e.shiboYmd)+'</td><td>'+mi(e.shiboGenin)+'</td></tr>'; }).join('');
    return '<div class="card"><div class="card-h">労働者名簿'
      +'<span class="hint2" style="margin-left:8px">労基法107条・様式第十九号</span></div>'
      +'<p class="hint" style="margin:0 0 10px">登録 <b>'+nin+'人</b>'
      +(miman?'':'・「従事する業務の種類」の記入が<b>要ります</b>')+'</p>'
      +(nin?'<div style="overflow-x:auto"><table class="dc-tab">'+atama+'<tbody>'+gyo+'</tbody></table></div>'
           :'<p class="hint">従業員がまだ登録されていません。</p>')
      +'</div>'; }
  // K3 支払調書: 業務委託の年間支払(確定済み月次のshikyuTotal)＋源泉(tax)を人ごとに集計→区分別に提出基準判定。
  function choshoPeople(recs){ var _SC=SC(); if(!_SC) return [];
    return (state.employees||[]).filter(function(e){ return e.employmentType==='contractor'; }).map(function(e){
      var mine=recs.filter(function(r){ return r.employee_id===e.id; });
      return { name:e.name, kubun:e.houshuKubun||'none',
        annualPay:mine.reduce(function(a,r){ return a+num(r.data&&r.data.shikyuTotal); },0),
        annualGensen:mine.reduce(function(a,r){ return a+num(r.data&&r.data.tax); },0) }; }); }
  function renderChosho(sub){ var host=$('#view-cho'); if(!host)return; var _SC=SC();
    var year=parseInt(String(state.month||'').slice(0,4),10)||2026;
    if(!_SC){ host.innerHTML=sub+'<div class="card"><div class="card-h">支払調書</div><p class="hint">ライブラリ未ロード</p></div>'; return; }
    choKaku('chosho', sub, year+'-01', year+'-12', function(recs){
      recs=recs.filter(function(r){ return r.data.kind!=='bonus'; });
      state._choshoRows=_SC.choshoRows(choshoPeople(recs));
      return choshoHTML(state._choshoRows, year); }); }
  function choshoHTML(rows, year){
    var targets=rows.filter(function(r){ return r.target; }), others=rows.filter(function(r){ return !r.target; });
    var h='<div class="card"><div class="card-h">支払調書（報酬・料金等） '+year+'年<span class="help-i" data-help="houshu">💡</span></div>'
      ;
    if(!rows.length){ return h+'<div class="empty">業務委託の従業員がいません（雇用形態＝業務委託で登録）。</div></div>'; }
    h+='<div class="sec-lb">提出対象 '+targets.length+'名</div>';
    if(targets.length){
      h+='<table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr style="border-bottom:1px solid #d4eae0;color:#3D6B53"><th style="text-align:left;padding:6px 4px">氏名</th><th style="text-align:left;padding:6px 4px">区分</th><th style="text-align:right;padding:6px 4px">年間支払(税込)</th><th style="text-align:right;padding:6px 4px">源泉徴収税</th></tr></thead><tbody>';
      h+=targets.map(function(r){ return '<tr style="border-bottom:1px solid #eef6f1"><td style="padding:6px 4px">'+esc(r.name)+'</td><td style="padding:6px 4px;font-size:11px;color:#555555">'+esc(r.kubunLabel)+'</td><td style="text-align:right;padding:6px 4px">'+yen(r.annualPay)+'</td><td style="text-align:right;padding:6px 4px">'+yen(r.annualGensen)+'</td></tr>'; }).join('');
      h+='</tbody></table><div style="display:flex;justify-content:flex-end;margin-top:10px"><button class="btn" data-choxlsx="chosho" style="padding:10px 18px;border:none;border-radius:10px;background:#2E7D54;color:#fff;font-weight:700;cursor:pointer">支払調書をExcel出力</button></div>';
    } else { h+='<div class="empty">提出基準を超える対象者はいません。</div>'; }
    if(others.length){ h+='<div class="sec-lb" style="margin-top:12px">対象外 '+others.length+'名</div>'
      +'<div class="hint" style="margin:0 2px">'+others.map(function(r){ return '<div style="padding:3px 0">'+esc(r.name)+'（'+esc(r.kubunLabel)+'）… '+esc(r.reason)+'</div>'; }).join('')+'</div>'; }
    return h+'</div>'; }
  function choshoAoa(rows, year){ var co=(state.company||{});
    var aoa=[['支払調書（報酬、料金、契約金及び賞金の支払調書）'],['支払者：'+(co.name||'')],['対象年：'+year+'年（提出期限 翌年1月31日）'],[],
      ['氏名','区分','年間支払額(税込)','源泉徴収税額','摘要']];
    (rows||[]).filter(function(r){ return r.target; }).forEach(function(r){ aoa.push([r.name, r.kubunLabel, r.annualPay, r.annualGensen, '']); });
    aoa.push([]); aoa.push(['※個人番号(マイナンバー)は各自記入。本表はマイナンバーを扱いません。']);
    return aoa; }
  function downloadChoXlsx(kind){ if(!window.PayslipXlsx) return; var co=(state.company||{}).name, mlabel=monthLabel().replace(/ /g,'');
    /* ★{aoa,cols} を ほどいて 渡す★（2026-09-07 実測＝そのまま 渡していて ★アプリが 固まっていた★）
       shakaiListAOA / deptSummaryAOA は ★表と 列幅を 一緒に 返す★。 */
    if((kind==='chosho'||kind==='santei'||kind==='gekkaku'||kind==='roudou') && !choMon(kind)) return;   /* ★給与の 行を 読む 4つだけ★（社保一覧・部署別・資格は 読まない＝門の 外／台帳は 下で 自分で 読む） */
    if(kind==='shakai'){ var shk=PayslipXlsx.shakaiListAOA(shakaiRows(),{company:co,monthLabel:mlabel});
      PayslipXlsx.downloadSheets([{name:'社保一覧', aoa:shk.aoa, cols:shk.cols}], {filename:'社保一覧_'+state.month+'.xlsx'}); return; }
    if(kind==='chosho'){ var cyr=parseInt(String(state.month||'').slice(0,4),10)||2026; var crows=(state._choshoRows||[]).filter(function(r){return r.target;});
      if(!crows.length){ uiAlert('支払調書の提出対象者がいません（区分・提出基準を確認）。'); return; }
      PayslipXlsx.downloadSheets([{name:'支払調書'+cyr, aoa:choshoAoa(state._choshoRows,cyr)}], {filename:'支払調書_'+cyr+'.xlsx'}); return; }
    if(kind==='dept'){ var g=CD().deptGroups(deptRows());
      var dpt=PayslipXlsx.deptSummaryAOA(g,{company:co,monthLabel:mlabel});
      PayslipXlsx.downloadSheets([{name:'部署別集計', aoa:dpt.aoa, cols:dpt.cols}], {filename:'部署別集計_'+state.month+'.xlsx'}); return; }
    if(kind==='daicho'){ var year=nenYear(), dKuchi=_stateKuchi;
      Store.getPayslipsTashika(year+'-01',year+'-12').catch(function(e){ toast('過去の月を読み込めませんでした（' + ((e&&e.message)||'つながりません') + '）。Excelは作りません。'); return null; }).then(function(recs){
        if(!recs || _stateKuchi!==dKuchi || nenYear()!==year) return;   /* 読めない／待つ 間に 口か 年が 替わった＝作らない */
        recs=confirmedRecs(recs).filter(function(r){return r.data.kind!=='bonus';}); var L=CD().buildLedger(recs,year,state.employees); // 賃金台帳(月次)は賞与除外
        var sheets=PayslipXlsx.chinginDaichoSheets(L, year, CD(), {company:co}); if(!sheets.length){ uiAlert('確定済みの月がありません。'); return; } PayslipXlsx.downloadSheets(sheets,{filename:'賃金台帳_'+year+'.xlsx'}); }); return; }
    if(kind==='santei'){ var yr=parseInt(String(state.month||'').slice(0,4),10)||2026; var rows=state._santeiRows||[]; var withData=rows.filter(function(x){return x.hasData;});
      if(!withData.length){ uiAlert('4〜6月の確定済み明細がありません。'); return; } PayslipXlsx.downloadSheets([{name:'算定基礎届', aoa:santeiAoa(withData, yr)}], {filename:'算定基礎届_'+yr+'.xlsx'}); return; }
    if(kind==='gekkaku'){ var grows=(state._gekkakuRows||[]).filter(function(x){return x.z&&x.z.eligible;});
      if(!grows.length){ uiAlert('随時改定に「該当」する人がいません。変動月・従前の標準報酬・固定給変動の入力と、3か月の確定明細をご確認ください。'); return; }
      PayslipXlsx.downloadSheets([{name:'月額変更届', aoa:gekkakuAoa(grows)}], {filename:'月額変更届_'+state.month+'.xlsx'}); return; }
    if(kind==='roudou'){ var rsum=state._roudouSum; if(!rsum||!rsum.rows.some(function(x){return x.rousaiWage>0||x.koyoWage>0;})){ uiAlert('対象年度の確定済み明細がありません。'); return; }
      PayslipXlsx.downloadSheets([{name:'労働保険 賃金集計', aoa:roudouAoa(rsum, rsum.fy)}], {filename:'労働保険_算定基礎賃金集計_'+rsum.fy+'年度.xlsx'}); return; }
    if(kind==='shikaku'){ var srows=state._shikakuRows||[]; if(!srows.length){ uiAlert('入社日・退職日が入力された従業員がいません。'); return; }
      PayslipXlsx.downloadSheets([{name:'資格取得・喪失届', aoa:shikakuAoa(srows)}], {filename:'資格取得喪失届_'+state.month+'.xlsx'}); return; } }

  /* ---------- 年末調整(view-nen) ---------- */
  function Nen_(){ return (typeof Nenmatsu!=='undefined')?Nenmatsu:(window&&window.Nenmatsu); }
  /* ★住宅ローン控除の 表示＝計算と 同じ 値★（2026-11-06＝app の num（全角→半角）を 先に 通し、円未満 切り捨て・負は 0。源泉徴収票・報告書・Excel で 使う） */
  function nenLoanKojo(n){ var v=num(n&&n.jutakuLoan); var N=Nen_(); return (N&&N.loanKojo)?N.loanKojo(v):v; }
  function nenYear(){ return parseInt(String(state.month||'').slice(0,4),10)||2026; }
  function nenStore(eid){ var y=nenYear(); if(!state.nencho)state.nencho={}; if(!state.nencho[y])state.nencho[y]={}; if(!state.nencho[y][eid])state.nencho[y][eid]={}; return state.nencho[y][eid]; }
  function nenSetField(eid, field, val){ nenStore(eid)[field]=val; }
  // 当年1〜12月の保存履歴から 課税給与収入/源泉徴収税額/社保(天引き) を自動合算
  function nenAggregate(recs, eid){
    var rows=(recs||[]).filter(function(r){ return r.employee_id===eid; });
    var shunyu=0, genzen=0, shaho=0, months=0;
    rows.forEach(function(r){ var d=r.data||{};
      // 課税支給=月次源泉と同じ数え方(非課税は限度まで・超過分は課税)。PayslipCalc.taxableTotalで単一ソース化
      var taxable=(d.shikyu&&d.shikyu.length)? PayslipCalc.taxableTotal(d.shikyu) : num(d.shikyuTotal);
      shunyu+=taxable; genzen+=num(d.tax);
      var si=d.si||{}; shaho += (si.health!=null||si.pension!=null)?(num(si.health)+num(si.kaigo)+num(si.pension)+num(si.employ)):num(d.siTotal);
      if(d.kind!=='bonus') months++; // 賞与は「保存済み○/12か月」の月数に数えない(金額は年収入/源泉/社保に合算=年調に含める)
    });
    return { shunyu:shunyu, genzen:genzen, shaho:shaho, months:months };
  }
  // 扶養は平易ウィザードで「累積」入力(総数＋そのうち特定/老人/同居)。控除計算・件数・票の表示は
  //  排他区分(一般/特定/老人非同居/同居老親)に分解する=区分ごと満額を足すので二重計上を防ぐ(H1回帰の是正)。
  function fuyoBuckets(n){
    n=n||{}; var total=num(n.fuyoIppan), tokutei=num(n.fuyoTokutei), roujin=num(n.fuyoRoujin), doukyo=Math.min(num(n.fuyoDoukyo), num(n.fuyoRoujin));
    var roujinAlone=Math.max(0, roujin-doukyo);                 // 老人扶養(非同居)
    var ippanAlone=Math.max(0, total-tokutei-roujin);           // 一般扶養(特定でも老人でもない)
    return { ippan:ippanAlone, tokutei:tokutei, roujin:roujinAlone, doukyo:doukyo, roujinAll:roujinAlone+doukyo, total:ippanAlone+tokutei+roujinAlone+doukyo };
  }
  function haiYomeru(){ var nd=NDcl(); return !!(nd&&nd.haiYomi&&nd.haiFusoku); }
  var HAI_KARA_JI='配偶者の所得を入れてください（無ければ0）';
  function nenHaiKara(n){ return !!Nen_() && haiYomeru() && NDcl().haiFusoku(n||{}); }   /* 計算できない訳＝所得が空（でなければ 部品） */
  function nenDekinai(emps){ return (emps||[]).filter(function(e){ return !nenCompute(nenAggregate(state._nenRecs,e.id), nenStore(e.id)); }); }
  function nenNamae(es){ var a=es.map(function(e){ return e.name||'（名前なし）'; }); return a.length<=3?a.join('・'):(a.slice(0,3).join('・')+'ほか'+(a.length-3)+'名'); }
  /* ★計算できない人が1人でも居たら ファイルも反映も作らない★（出口5つが 最初に通る・止めたら true） */
  function nenTomeru(emps){
    var ng=nenDekinai(emps||state._nenEmps); if(!ng.length) return false;
    var kara=ng.filter(function(e){ return nenHaiKara(nenStore(e.id)); }), hoka=ng.filter(function(e){ return kara.indexOf(e)<0; }), ji=[];
    if(kara.length) ji.push(nenNamae(kara)+'：'+HAI_KARA_JI);
    if(hoka.length) ji.push(nenNamae(hoka)+'：年末調整の計算の部品が読み込めていません。画面を開き直してください。');
    uiAlert(ji.join('\n\n'), '年末調整を計算できない人がいます');
    return true;
  }
  function nenPayableN(){ return (state._nenEmps||[]).filter(function(e){ var c=nenCompute(nenAggregate(state._nenRecs,e.id), nenStore(e.id)); return c && c.res.kabusoku!==0; }).length; }
  function nenCompute(agg, n){
    var Nen=Nen_(); if(!Nen) return null;
    var shunyu=(n.shunyuOverride!=null&&n.shunyuOverride!=='')?num(n.shunyuOverride):agg.shunyu;
    var genzen=(n.genzenOverride!=null&&n.genzenOverride!=='')?num(n.genzenOverride):agg.genzen;
    var shahoAuto=(n.shahoOverride!=null&&n.shahoOverride!=='')?num(n.shahoOverride):agg.shaho;
    var shaho=shahoAuto+num(n.shinkokuShaho);
    var honnin=Nen.kyuyoShotokuR8(shunyu);
    var haiKojo=0, haiTok=0;
    if(n.haiEnabled){ if(!haiYomeru() || NDcl().haiFusoku(n)) return null;   /* ★所得が空のまま 0円と読まない（控除が満額になる）★ */
      var hs=NDcl().haiYomi(n.haiShotoku); if(hs<=620000) haiKojo=Nen.haiguushaKojo(honnin, !!n.haiRojin); else haiTok=Nen.haiguushaTokubetsuKojo(hs, honnin); }
    var fb=fuyoBuckets(n); var fuyo=Nen.fuyoKojo('ippan')*fb.ippan+Nen.fuyoKojo('tokutei')*fb.tokutei+Nen.fuyoKojo('roujin')*fb.roujin+Nen.fuyoKojo('doukyo')*fb.doukyo; // 累積入力→排他区分に分解して満額加算(二重計上防止)
    var tokShin=num(n.tokuteiShinzokuShotoku)>0?Nen.tokuteiShinzokuKojo(num(n.tokuteiShinzokuShotoku)):0;
    var shougai=n.shougai?Nen.shougaiKojo(n.shougai):0;
    var kafuHitori=n.hitorioya?Nen.HITORIOYA:(n.kafu?Nen.KAFU:0);
    var kinrou=n.kinrou?Nen.KINROU:0;
    var res=Nen.computeNencho({ kyuyoShunyu:shunyu, shakaiHoken:shaho,
      seimei:{ generalNew:num(n.seiGeneralNew), generalOld:num(n.seiGeneralOld), kaigo:num(n.seiKaigo), pensionNew:num(n.seiPensionNew), pensionOld:num(n.seiPensionOld) },
      jishin:{ jishin:num(n.jishinP), kyuChoki:num(n.jishinKyu) }, shokibo:num(n.shokibo),
      haiguushaKojo:haiKojo, haiguushaTokubetsuKojo:haiTok, fuyoKojo:fuyo, tokuteiShinzokuKojo:tokShin,
      shougaiKojo:shougai, kafuHitorioyaKojo:kafuHitori, kinrougakuseiKojo:kinrou, jutakuLoan:num(n.jutakuLoan), genzenZumi:genzen });
    return { shunyu:shunyu, genzen:genzen, shaho:shaho, res:res };
  }
  function nenResHTML(c, n){
    /* ★部品が読めていないだけ★（出来ていないのではない）＝何が起きたかと 直し方を書く */
    if(!c && nenHaiKara(n)) return '<div class="cr-warn">⚠ '+HAI_KARA_JI+'</div>';
    if(!c) return '<p class="hint">年末調整の計算の部品が読み込めていません。画面を開き直してください。</p>';
    var r=c.res, k=r.kabusoku; n=n||{};
    var badge = k<0 ? '<b style="color:#2E7D54">還付 '+yen(-k)+'</b>' : (k>0 ? '<b style="color:#C0392B">追加徴収 '+yen(k)+'</b>' : '<b>過不足なし</b>');
    // 二重計上ガード: 同じ19-22歳の子は「特定扶養(所得62万以下)」か「特定親族特別控除(62万超123万以下)」のどちらか一方
    var warn = (num(n.fuyoTokutei)>0 && num(n.tokuteiShinzokuShotoku)>0)
      ? '<div class="cr-warn" style="margin:0 0 6px">⚠ 「特定19-22(人)」と「特定親族の所得」を両方入力しています。同じお子さんは<b>所得62万以下＝特定扶養／62万超123万以下＝特定親族特別控除</b>のどちらか一方です（二重控除になります）。</div>' : '';
    return warn+'<div class="calc-box"><div class="ch">年末調整の結果</div>'
      +'<div class="calc-line"><span>課税給与収入(年)</span><span class="v">'+yen(c.shunyu)+'</span></div>'
      +'<div class="calc-line"><span>給与所得</span><span class="v">'+yen(r.kyuyoShotoku)+'</span></div>'
      +'<div class="calc-line"><span>所得控除の合計</span><span class="v">'+yen(r.kojoGoukei)+'</span></div>'
      +'<div class="calc-line"><span>課税給与所得金額</span><span class="v">'+yen(r.kazeiKyuyoShotoku)+'</span></div>'
      +'<div class="calc-line"><span>算出所得税額</span><span class="v">'+yen(r.sanshutuZei)+'</span></div>'
      +'<div class="calc-line"><span>年調年税額(復興税込)</span><span class="v">'+yen(r.nenchouNenzei)+'</span></div>'
      +'<div class="calc-line"><span>源泉徴収済(年)</span><span class="v">'+yen(c.genzen)+'</span></div>'
      +'<div class="calc-line net tot"><span>過不足</span><span class="v">'+badge+'</span></div></div>';
  }
  function nenRefreshEmp(eid){ var host=$('#nen-res-'+eid); if(!host)return; var agg=nenAggregate(state._nenRecs, eid); var n=nenStore(eid); host.innerHTML=nenResHTML(nenCompute(agg,n), n); nenTotal(); }
  function nenTotal(){ var el=$('#nen-total'); if(!el)return;
    var rn=$('#nen-ref-n'); if(rn) rn.textContent=nenPayableN();
    var ng=nenDekinai(state._nenEmps); if(ng.length){ el.innerHTML='<b style="color:#C0392B">出せません（'+esc(nenNamae(ng))+'）</b>'; return; }
    var t=0, emps=state._nenEmps||[]; emps.forEach(function(e){ var c=nenCompute(nenAggregate(state._nenRecs,e.id), nenStore(e.id)); if(c)t+=c.res.kabusoku; }); el.innerHTML = t<0?'<b style="color:#2E7D54">還付合計 '+yen(-t)+'</b>':(t>0?'<b style="color:#C0392B">追加徴収合計 '+yen(t)+'</b>':'過不足なし'); }
  function nf(eid, field, val, ph, wide){ return '<input class="finput num" data-eid="'+attr(eid)+'" data-nf="'+field+'" inputmode="numeric" value="'+attr(val==null?'':fmtN(val))+'" placeholder="'+(ph||'0')+'" style="'+(wide?'':'max-width:130px;')+'font-size:13px;padding:7px 8px">'; }
  // 共通「はい／いいえ」2択ピル。質問形式の真偽入力はこれで統一(単一チェックの紛らわしさを無くす)。
  //  dataAttr=クリックハンドラが読む属性名(nfbool/shfixed/tsyn等)・key=data値・on=現在真偽・eid=任意の対象ID
  function ynPill(dataAttr, key, on, eid){
    var ea=eid!=null?' data-eid="'+attr(eid)+'"':'';
    return '<span class="nw-yn">'
      +'<b class="ynb'+(on?' on':'')+'" data-'+dataAttr+'="'+attr(key)+'"'+ea+' data-v="1">はい</b>'
      +'<b class="ynb'+(on?'':' on')+'" data-'+dataAttr+'="'+attr(key)+'"'+ea+' data-v="0">いいえ</b></span>';
  }
  function NDcl(){ return (typeof NenchoDecl!=='undefined')?NenchoDecl:(window&&window.NenchoDecl); }
  // 年調の申告入力を「生活語の質問」で。data-nf/data-eid は既存ハンドラがそのまま n.* に書く=配線不要。
  //  ★従業員Web申告(★A)でも同じ NenchoDecl.FIELDS を使う=UI共有(平易・分かりやすさを崩さない方針)。
  /* 配偶者の所得の欄に出す字：0円は '0'・入っていない（前の版の 数の0 も）は 空・読めない字は 打ったまま */
  function haiRanJi(v){ var nd=NDcl(), y=(nd&&nd.haiYomi)?nd.haiYomi(v):null; return y===null?(typeof v==='string'?v:''):(y===0?'0':fmtN(y)); }
  function nenchoWizardHTML(eid, n){
    var nd=NDcl(); if(!nd) return ''; n=n||{};
    return nd.GROUPS.map(function(g){
      var rows=nd.FIELDS.filter(function(f){ return f.group===g.id && (!f.when || !!n[f.when]); }).map(function(f){
        var ji=nd.ji?nd.ji(f, nenYear()):f, help=ji.help?'<div class="nw-help">'+esc(ji.help)+'</div>':'', input;
        if(f.type==='bool') input=ynPill('nfbool', f.key, !!n[f.key], eid);
        else if(f.type==='select') input='<select class="finput m-f" data-eid="'+attr(eid)+'" data-nf="'+f.key+'" style="max-width:220px;font-size:13px">'+(f.options||[]).map(function(o){ return '<option value="'+o[0]+'"'+((n[f.key]||'')===o[0]?' selected':'')+'>'+esc(o[1])+'</option>'; }).join('')+'</select>';
        else { var unit=(f.type==='count')?'人':'円', hai=f.key==='haiShotoku'; input='<input class="finput num" data-eid="'+attr(eid)+'" data-nf="'+f.key+'" inputmode="numeric" value="'+attr(hai?haiRanJi(n[f.key]):(n[f.key]==null||n[f.key]===''?'':fmtN(n[f.key])))+'" placeholder="'+(hai?'':'0')+'" style="max-width:120px;font-size:13px;padding:7px 8px"><span class="nw-unit">'+unit+'</span>'; }
        return '<div class="nw-row"><div class="nw-q">'+esc(ji.q)+help+'</div><div class="nw-in">'+input+'</div></div>';
      }).join('');
      return '<div class="nw-group"><div class="nw-gt">'+esc(g.title)+'</div>'+rows+'</div>';
    }).join('');
  }
  function nenDetailInner(eid, n, agg){
    return '<div style="font-size:11px;color:#555555;margin-bottom:6px">自動集計を上書きする場合のみ入力（空欄=履歴から自動）</div>'
      +'<div class="nrow"><span class="nlbl">給与収入(年)</span>'+nf(eid,'shunyuOverride',n.shunyuOverride,fmtN(agg.shunyu))+'<span class="nlbl">源泉徴収済(年)</span>'+nf(eid,'genzenOverride',n.genzenOverride,fmtN(agg.genzen))+'</div>'
      +'<div class="nrow"><span class="nlbl">社保(天引・上書)</span>'+nf(eid,'shahoOverride',n.shahoOverride,fmtN(agg.shaho))+'<span class="nlbl">社保(申告追加)</span>'+nf(eid,'shinkokuShaho',n.shinkokuShaho)+'</div>'
      +'<div class="nsec" style="margin-top:10px">申告（生活語で・控除証明書の数字を写すだけ）</div>'
      +nenchoWizardHTML(eid, n)
      // 特定親族の所得(62超123万)は稀・専門的なので詳細のまま残す
      +'<div class="nw-group"><div class="nw-gt">その他（詳しい人向け）</div><div class="nw-row"><div class="nw-q">特定親族の所得<span class="nw-help">19〜22歳で所得62万超123万以下のとき</span></div><div class="nw-in">'+nf(eid,'tokuteiShinzokuShotoku',n.tokuteiShinzokuShotoku)+'<span class="nw-unit">円</span></div></div></div>';
  }
  function nenDetailHTML(eid, n, agg){
    return '<div class="nen-detail" id="nen-detail-'+attr(eid)+'" style="display:none;border-top:1px dashed #d4eae0;margin-top:8px;padding-top:8px">'+nenDetailInner(eid, n, agg)+'</div>';
  }
  // 申告フォーム(nen-detail)だけ開いた状態を保ったまま再描画（when依存行の出し入れ用）
  function nenRefreshDetail(eid){ var d=$('#nen-detail-'+eid); if(!d)return; var agg=nenAggregate(state._nenRecs, eid); d.innerHTML=nenDetailInner(eid, nenStore(eid), agg); }
  // 従業員がWeb明細から出した年末調整の申告バナー(会社が「取り込む」→n.*へ反映)
  function nenDeclBannerHTML(eid){
    var d=(state._nenDecls||{})[eid];
    if(!d||!d.decl){ // 未提出: Web明細を配布済み(=本人が申告できる)なら「依頼中」を表示して催促の目印に
      if(state._nenPubIds && state._nenPubIds[eid]) return '<div class="hint" style="margin:6px 0 0;color:#92500A">🕒 本人のWeb申告：<b>未提出</b></div>';
      return '';
    }
    var nd=NDcl(), sum=(nd&&nd.summarize)?nd.summarize(d.decl):[];
    var when=''; try{ var t=d.updatedAt||d.submittedAt; if(t) when=new Date(t).toLocaleDateString('ja-JP'); }catch(_){}
    return '<div class="nen-decl-banner" style="margin:8px 0 0;background:#EAF7F0;border:1.5px solid #C8ECD8;border-radius:10px;padding:10px 12px">'
      +'<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">'
      +'<b style="font-size:12.5px;color:#2E7D54">📝 本人がWebで年末調整の申告を提出'+(when?'（'+esc(when)+'）':'')+'</b>'
      +'<button class="btn-ghost" data-nendecl-import="'+attr(eid)+'" style="padding:6px 12px;font-size:12px;white-space:nowrap">申告内容を取り込む</button></div>'
      +(sum.length?'<div class="hint" style="margin-top:6px;color:#3D6B53;line-height:1.7">'+sum.map(esc).join('<br>')+'</div>':'<div class="hint" style="margin-top:4px">申告項目は空欄（該当なし）でした。</div>')
      +'</div>';
  }
  function nenEmpHTML(e, recs){
    var agg=nenAggregate(recs, e.id), n=nenStore(e.id);
    var warn = agg.months===0 ? '<div class="cr-warn" style="margin:6px 0 0">⚠ 当年の保存済み明細がありません。「今月を確定」で月次を保存するか、下の「年調の申告入力」で収入・源泉を手入力してください。</div>' : (agg.months<12?'<div class="hint" style="margin:4px 0 0;color:#92500A">保存済み '+agg.months+'/12か月分から集計中（不足月は手入力で補完可）</div>':'');
    return '<div class="card" style="margin-bottom:10px">'
      +'<div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b style="min-width:0;overflow-wrap:anywhere">'+esc(e.name||'(無名)')+'</b>'
      +'<button class="btn-ghost" data-ntoggle="'+attr(e.id)+'" style="padding:5px 10px;font-size:12px;white-space:nowrap;flex:none">年調の申告入力 ▾</button></div>'
      +warn
      +nenDeclBannerHTML(e.id)
      +nenDetailHTML(e.id, n, agg)
      +'<div id="nen-res-'+attr(e.id)+'" style="margin-top:8px">'+nenResHTML(nenCompute(agg,n), n)+'</div>'
      +'</div>';
  }
  function nenViewHTML(recs, year){
    state._nenRecs=recs;
    var emps=state.employees.filter(function(e){ return isActiveInMonth(e, year+'-12') || (recs||[]).some(function(r){return r.employee_id===e.id;}); });
    state._nenEmps=emps;
    var yearGuard = (year<2026||year>2027) ? '<div class="cr-warn" style="margin:0 0 8px">⚠ この年末調整の税額計算は<b>令和8・9年分（2026・2027年）専用</b>です。対象年 '+year+' 年の表は<b>持っていません</b>。このまま出すと 控除額・税額が正しくない可能性があります（対象月を令和8・9年に設定してください）。</div>' : '';
    // 本人のWeb申告 提出状況(提出済/未提出=公開済だが未申告)
    var decls=state._nenDecls||{}, pubIds=state._nenPubIds||{};
    var subN=emps.filter(function(e){ return decls[e.id]&&decls[e.id].decl; }).length;
    var unsubN=emps.filter(function(e){ return !(decls[e.id]&&decls[e.id].decl) && pubIds[e.id]; }).length;
    var declStatus = (subN||unsubN) ? '<div class="pay-row" style="margin-top:6px"><span>本人のWeb申告</span><span class="v"><b style="color:#2E7D54">提出 '+subN+'</b>'+(unsubN?' / <b style="color:#92500A">未提出 '+unsubN+'名</b>':'名')+'</span></div>'+(subN>1?'<div style="margin-top:6px"><button class="btn-ghost" data-nendecl-import-all="1" style="padding:7px 12px;font-size:12px">提出分をまとめて取り込む（'+subN+'名）</button></div>':'') : '';
    var head='<div class="card"><div class="card-h">年末調整 '+year+'年</div>'
      +yearGuard+statutoryStaleWarn()
      +declStatus
      +'<p class="hint"><b style="color:#92500A">※前職分など他の給与がある人だけ、「年調の申告入力 ▾」で 給与収入(年)／源泉徴収済(年)／社保 を上書き。</b></p>'
      +'<div class="pay-row" style="margin-top:6px"><span>全体の過不足</span><span id="nen-total" class="v">—</span></div>'
      +(function(){ // 過不足を対象月の給与明細に反映(還付=支給/追徴=控除の行を当月明細に追加)
          var refM=state.month, reflectedN=emps.filter(function(e){ return e.nenchoAdj && e.nenchoAdj.ym===refM; }).length;
          return '<div style="margin-top:8px;background:#F0FAF4;border:1px solid #C8ECD8;border-radius:10px;padding:9px 11px">'
            +'<div style="font-size:12px;color:#2E7D54">過不足を<b>'+esc(refM)+'</b>の給与明細に反映（還付＝支給／追加徴収＝控除の行を追加。税・社保は変わりません）'+(reflectedN?'　<b style="color:#2E7D54">反映済み '+reflectedN+'名</b>':'')+'</div>'
            +'<div style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap">'
            +'<button class="btn-ghost" data-nenreflectall="1" style="padding:7px 12px;font-size:12px">'+esc(refM)+'の給与に反映（<span id="nen-ref-n">'+nenPayableN()+'</span>名）</button>'
            +(reflectedN?'<button class="btn-ghost" data-nenreflectclear="1" style="padding:7px 12px;font-size:12px">'+esc(refM)+'の反映を解除</button>':'')
            +'</div></div>';
        })()
      +'<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">'
      +'<button class="btn-ghost" data-nxlsx="1" style="padding:8px 12px;font-size:12px">年末調整一覧<span class="kugiri">（源泉徴収簿）をExcel出力</span></button>'
      +'<button class="btn-ghost" data-ngensen="1" style="padding:8px 12px;font-size:12px">源泉徴収票を印刷 / PDF保存</button>'
      +'<button class="btn-ghost" data-ngensenweb="1" style="padding:8px 12px;font-size:12px">源泉徴収票を従業員へWeb交付</button>'
      +'<button class="btn-ghost" data-ngyoyo="1" style="padding:8px 12px;font-size:12px">給与支払報告書<span class="kugiri">（市区町村提出）をExcel出力</span></button></div></div>';
    if(!emps.length) return head+'<div class="card"><p class="hint">対象の従業員がいません。</p></div>';
    return head+emps.map(function(e){ return nenEmpHTML(e, recs); }).join('');
  }
  function renderNenView(){
    var host=$('#view-nen'); if(!host)return; var year=nenYear(), h=choHajime('nen');
    if(!(window.Store&&Store.getPayslipsTashika&&Nen_())){ host.innerHTML='<div class="empty-cta"><div class="ec-emoji">📅</div><div class="ec-t">年末調整のデータがまだありません</div><div class="ec-s">各月の入力を「今月を確定」で記録すると、1〜12月分がここに自動集計されます。まずは入力タブで当月を確定してください。</div><button class="btn-primary ec-btn" data-scr="scr-input">入力タブへ</button></div>'; return; }
    host.innerHTML='<div class="card"><div class="card-h">年末調整 '+year+'年</div><p class="hint">読込中…</p></div>';
    /* ★読めなかったを「0件」と言わない★（2026-08-21）
       前は 読めなくても [] を返していたので
         ・申告 … ★まだ誰も出していません★ に見える
         ・公開ずみ ★まだ公開していません★ に見える → ★二重公開★を招く
       ＝空（本当に0件）と 読めなかったを ★作り分ける★。読めなかった時は言う。 */
    var _readFail = [];
    var declP = (Store.listNenchoDecl)
      ? Store.listNenchoDecl(year).catch(function(){ _readFail.push('年末調整の申告'); return null; })
      : Promise.resolve([]);
    var pubP = (Store.listMeisaiPub)
      ? Store.listMeisaiPub(rosterIds()).catch(function(){ _readFail.push('公開ずみの明細'); return null; })
      : Promise.resolve([]);
    var recsP = Store.getPayslipsTashika(year+'-01', year+'-12').catch(function(e){ console.error('★給与の 記録を 読めません★', e); return null; });
    Promise.all([recsP, declP, pubP]).then(function(res){
      if(!choOnaji(h)) return;
      if(!res[0]){ host.innerHTML=yomenaiHTML(); return; }
      choYometa(h, res[0]);
      /* ★null＝読めなかった／[]＝読めた上で0件★ を作り分ける（混ぜない） */
      var decls=res[1]||[], pubs=res[2]||[], recs=res[0];
      state._nenDecls={}; decls.forEach(function(d){ if(d&&d.employeeId) state._nenDecls[d.employeeId]=d; }); // 従業員のWeb申告(employeeId→{decl,submittedAt,updatedAt})
      state._nenPubIds={}; pubs.forEach(function(p){ if(p&&p.employeeId) state._nenPubIds[p.employeeId]=true; }); // Web明細を配布済み=本人が申告できる
      host.innerHTML=nenViewHTML(confirmedRecs(recs), year); nenTotal();
      /* ★読めなかった物が在れば 言う★（0件と混ぜない） */
      if(_readFail.length) toast(_readFail.join('と')+'を読み込めませんでした。0件ではありません（もう一度 開き直してください）。');
    }).catch(function(e){ console.error('★年末調整を 描けません★', e); if(!choOnaji(h)) return; choKesu('nen'); host.innerHTML='<div class="card"><p class="hint">読込に失敗しました。</p></div>'; });
  }
  // 年末調整一覧(源泉徴収簿)のExcel出力。年調ビューが描画済み(state._nenEmps/_nenRecs)前提。
  function nenDownloadXlsx(){
    if(!choMon('nen')) return;
    if(nenTomeru()) return;
    if(!(window.PayslipXlsx&&Nen_())) return; var year=nenYear();
    var aoa=[ ['令和'+(year-2018)+'年分 年末調整一覧（源泉徴収簿）'], [(state.company||{}).name||''], [],
      ['氏名','支払金額','給与所得控除後','所得控除の合計','源泉徴収税額(年調後)','社会保険料等','生命保険料控除','地震保険料控除','配偶者(特別)控除','扶養親族の数','基礎控除','住宅借入金等特別控除','過不足(還付は△)'] ];
    var emps=state._nenEmps||[], t={ pay:0,zei:0,kabu:0 };
    emps.forEach(function(e){ var c=nenCompute(nenAggregate(state._nenRecs,e.id), nenStore(e.id)); if(!c)return;
      var r=c.res, kl=r.kojoList, n=nenStore(e.id);
      var fuyoN=fuyoBuckets(n).total; // 扶養親族の数=総数(累積入力のfuyoIppanが総数・二重に足さない)
      t.pay+=c.shunyu; t.zei+=r.nenchouNenzei; t.kabu+=r.kabusoku;
      aoa.push([ e.name||'', c.shunyu, r.kyuyoShotoku, r.kojoGoukei, r.nenchouNenzei, kl.shakaiHoken, kl.seimei, kl.jishin, kl.haiguusha+kl.haiTokubetsu, fuyoN, kl.kiso, nenLoanKojo(n), (r.kabusoku<0?'△'+fmtN(-r.kabusoku):fmtN(r.kabusoku)) ]);
    });
    aoa.push(['合計', t.pay, '', '', t.zei, '', '', '', '', '', '', '', (t.kabu<0?'△'+fmtN(-t.kabu):fmtN(t.kabu))]);
    PayslipXlsx.downloadSheets([{ name:'年末調整一覧', aoa:aoa, cols:[{wch:16},{wch:12},{wch:13},{wch:13},{wch:15},{wch:12},{wch:12},{wch:12},{wch:13},{wch:9},{wch:11},{wch:15},{wch:14}] }], { filename:'年末調整一覧_'+year+'.xlsx' });
  }
  // 給与支払報告書(市区町村提出): 源泉徴収票と同じ年調集計から、総括表(市区町村別 人員・支払金額)＋個人別明細書を生成。
  //  出典=地方税法317条の6(給与支払報告書)。★本人交付用と同様マイナンバー(個人番号)は扱わない=各自記入。市区町村は住所から自動抽出(要確認)。
  function extractCity(addr){
    var s=String(addr||'').trim(); if(!s) return '（住所未登録）';
    var pref='', pm=/^(東京都|北海道|(?:京都|大阪)府|.{2,3}県)/.exec(s);
    if(pm){ pref=pm[0]; s=s.slice(pref.length); } // 都道府県は残して同名別自治体(東京都府中市↔広島県府中市)を区別
    // ★市を貪欲に取る=名称途中に市を含む市(四日市市/廿日市市/野々市市)が切れない。政令市「◯◯市××区」は市に寄る(給与支払報告書の提出先は市)。市→区→町→村の順。
    var m=/^.+市/.exec(s) || /^.+区/.exec(s) || /^.+町/.exec(s) || /^.+村/.exec(s);
    var city=m ? m[0] : (s || '（住所未登録）');
    return pref+city;
  }
  var GYOYO_COLS=['提出先 市区町村','徴収区分','受給者番号','氏名','生年月日','住所','種別','支払金額','給与所得控除後の金額','所得控除の額の合計額','源泉徴収税額','社会保険料等の金額','生命保険料の控除額','地震保険料の控除額','配偶者(特別)控除の額','扶養(特定)','扶養(老人)','扶養(その他)','16歳未満扶養','基礎控除の額','特定親族特別控除の額','住宅借入金等特別控除の額','本人区分','摘要'];
  function honninKubun(e){ var a=[]; if(e.honninShogai)a.push('障害者'); if(e.honninKafuHitorioya==='kafu')a.push('寡婦'); if(e.honninKafuHitorioya==='hitorioya')a.push('ひとり親'); if(e.honninKinrou)a.push('勤労学生'); return a.join('・'); } // 本人の区分(住民税非課税判定に必要・既存フラグ)
  function gyoyoRows(recs, year, emps){
    return (emps||[]).map(function(e){
      var c=nenCompute(nenAggregate(recs, e.id), nenStore(e.id)); if(!c) return null;
      var r=c.res, kl=r.kojoList, n=nenStore(e.id), fb=fuyoBuckets(n);
      return { emp:e, city:extractCity(e.address), collect:(e.juminCollect==='ordinary'?'普通徴収':'特別徴収'), name:e.name||'', birthYmd:e.birthYmd||'', zip:e.zip||'', address:e.address||'',
        shunyu:c.shunyu, kyuyoShotoku:r.kyuyoShotoku, kojoGoukei:r.kojoGoukei, nenzei:r.nenchouNenzei,
        shakaiHoken:kl.shakaiHoken, seimei:kl.seimei, jishin:kl.jishin, haiGaku:kl.haiguusha+kl.haiTokubetsu,
        kiso:kl.kiso, tokuteiShinzoku:kl.tokuteiShinzoku, jutaku:nenLoanKojo(n), fb:fb, nensho:num(e.nenshoFuyo), honnin:honninKubun(e) };
    }).filter(Boolean).filter(function(x){ return x.shunyu>0; }); // 年内に支払のあった人のみ
  }
  function gyoyoSoukatsuAoa(rows, year){
    var co=state.company||{}, byCity={};
    rows.forEach(function(x){ var g=byCity[x.city]||(byCity[x.city]={n:0,pay:0,toku:0,futsu:0}); g.n++; g.pay+=x.shunyu; if(x.collect==='普通徴収')g.futsu++; else g.toku++; });
    var aoa=[['給与支払報告書（総括表）　令和'+(year-2018)+'年分（'+year+'年中の給与）'], ['提出者（事業所）', co.name||''], ['所在地', co.addr||''], [],
      ['提出先 市区町村','報告人員','うち特別徴収','うち普通徴収','支払金額合計','摘要']];
    var tot={n:0,pay:0,toku:0,futsu:0};
    Object.keys(byCity).sort().forEach(function(city){ var g=byCity[city]; tot.n+=g.n; tot.pay+=g.pay; tot.toku+=g.toku; tot.futsu+=g.futsu; aoa.push([city, g.n, g.toku, g.futsu, g.pay, '']); });
    aoa.push(['合計', tot.n, tot.toku, tot.futsu, tot.pay, '']);
    aoa.push([]); aoa.push(['※ 市区町村は住所から自動抽出（要確認）。徴収区分は従業員マスタの「住民税の納め方」。受給者番号・個人番号は各自記入。マイナンバーは扱いません。']);
    return aoa;
  }
  function gyoyoMeisaiAoa(rows, year){
    var aoa=[['給与支払報告書（個人別明細書）　令和'+(year-2018)+'年分'], [ (state.company||{}).name||'' ], [], GYOYO_COLS.slice()];
    rows.slice().sort(function(a,b){ return a.city<b.city?-1:a.city>b.city?1:0; }).forEach(function(x){
      aoa.push([ x.city, x.collect, '', x.name, x.birthYmd, (x.zip?'〒'+x.zip+' ':'')+x.address, '給与・賞与', x.shunyu, x.kyuyoShotoku, x.kojoGoukei, x.nenzei, x.shakaiHoken, x.seimei, x.jishin, x.haiGaku, x.fb.tokutei, x.fb.roujinAll, x.fb.ippan, x.nensho||'', x.kiso, x.tokuteiShinzoku, x.jutaku, x.honnin, '' ]);
    });
    return aoa;
  }
  function downloadGyoyoHoukoku(){
    if(!choMon('nen')) return;
    if(nenTomeru()) return;
    if(!(window.PayslipXlsx&&Nen_())) return; var year=nenYear();
    var rows=gyoyoRows(state._nenRecs, year, state._nenEmps||[]);
    if(!rows.length){ uiAlert('対象の給与データがありません。年末調整の対象月・確定明細をご確認ください。'); return; }
    PayslipXlsx.downloadSheets([ { name:'総括表', aoa:gyoyoSoukatsuAoa(rows, year) }, { name:'個人別明細書', aoa:gyoyoMeisaiAoa(rows, year) } ], { filename:'給与支払報告書_'+year+'.xlsx' });
  }
  // 源泉徴収票(従業員配布用の個票)。公式項目を揃えた印刷フォーム→印刷/PDF保存。
  function nenGensenHTML(e, year){
    var c=nenCompute(nenAggregate(state._nenRecs,e.id), nenStore(e.id)); if(!c) return '';
    var r=c.res, kl=r.kojoList, n=nenStore(e.id);
    var haiUmu = n.haiEnabled ? '有' : '無';
    var haiGaku = num(kl.haiguusha)+num(kl.haiTokubetsu);
    var fbG = fuyoBuckets(n); // 扶養は累積入力→排他区分に分解して票に表示
    var cell=function(lbl,val){ return '<td class="gl">'+esc(lbl)+'</td><td class="gv">'+yen(val)+'</td>'; };
    return '<div class="gensen">'
      +'<div class="gt">令和'+(year-2018)+'年分　給与所得の源泉徴収票</div>'
      +'<table class="gtbl">'
      +'<tr><td class="gl">支払を受ける者</td><td colspan="3">住所　'+(e.address?'<b>'+((e.zip?'〒'+esc(e.zip)+' ':'')+esc(e.address))+'</b>':'　　　　　　　　　　　　')+'　氏名　<b>'+esc(e.name||'')+'</b></td></tr>'
      +'<tr><td class="gl">種別</td><td>給与・賞与</td>'+cell('支払金額', c.shunyu)+'</tr>'
      +'<tr>'+cell('給与所得控除後の金額', r.kyuyoShotoku)+cell('所得控除の額の合計額', r.kojoGoukei)+'</tr>'
      +'<tr>'+cell('源泉徴収税額', r.nenchouNenzei)+'<td class="gl">(源泉)控除対象配偶者の有無</td><td class="gv">'+haiUmu+'</td></tr>'
      +'<tr>'+cell('配偶者(特別)控除の額', haiGaku)+'<td class="gl">控除対象扶養親族の数</td><td class="gv" style="text-align:left">特定'+fbG.tokutei+'人／老人'+fbG.roujinAll+'人／その他'+fbG.ippan+'人</td></tr>'
      +'<tr>'+cell('社会保険料等の金額', kl.shakaiHoken)+cell('生命保険料の控除額', kl.seimei)+'</tr>'
      +'<tr>'+cell('地震保険料の控除額', kl.jishin)+cell('住宅借入金等特別控除の額', nenLoanKojo(n))+'</tr>'
      +'<tr>'+cell('基礎控除の額', kl.kiso)+cell('特定親族特別控除の額', kl.tokuteiShinzoku)+'</tr>'
      +'<tr><td class="gl">摘要</td><td colspan="3" style="height:34px"></td></tr>'
      +'<tr><td class="gl">支払者</td><td colspan="3">'+esc((state.company||{}).name||'')+'　'+esc((state.company||{}).addr||'')+'</td></tr>'
      +'</table></div>';
  }
  // 源泉徴収票の共通CSS(印刷・Web交付で共用)
  function gensenCss(){
    return 'body{font-family:"Noto Sans JP",sans-serif;color:#1a1a1a;margin:0;padding:12px;}'
      +'.gensen{border:2px solid #333;border-radius:4px;padding:12px 14px;margin:0 0 16px;page-break-after:always;}'
      +'.gt{font-size:16px;font-weight:700;text-align:center;margin-bottom:10px;letter-spacing:.08em;}'
      +'.gtbl{width:100%;border-collapse:collapse;font-size:12px;}'
      +'.gtbl td{border:1px solid #999;padding:6px 8px;vertical-align:middle;}'
      +'.gtbl .gl{background:#f2f2f2;font-size:10.5px;color:#333;white-space:nowrap;width:150px;}'
      +'.gtbl .gv{font-family:"DM Mono",monospace;text-align:right;font-weight:700;}'
      +'@media print{.gensen{margin:0;border-color:#000;}}';
  }
  // 1名分の源泉徴収票を単独HTML化(Web明細ビューアのiframeにそのまま表示できる自己完結HTML)
  //   ★外の字体（Google Fonts）の link は 置かない★（2026-11-06）＝返事が 来ない 回線で 従業員の 画面が 真っ白の まま 止まった。
  //   字は 端末の 字（gensenCss の sans-serif・monospace）。11-06 より 前の 紙は 倉庫に 残る＝meisai.js sotoWoTomeru が 見せる 時に 止める。
  function nenGensenDoc(e, year){
    return '<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
      +'<style>'+gensenCss()+'</style></head><body>'+nenGensenHTML(e, year)+'</body></html>';
  }
  /* ★紙を PDF に焼く輪（1か所）★＝明細の b-print と 源泉徴収票 nenPrintGensen が使う（2026-11-06 b-print から抜き出した・中身は同じ）。
     o.isLand＝A4横／o.fix＝{w,h}＝毎頁 同じ大きさで焼く（明細）・無ければ 要素の幅と高さで焼く（源泉の包み）。
     1枚 焼けなくても ★黙って飛ばさず ng に数える★／addPage は wrote>0（前の人が失敗しても 空白の先頭頁を作らない）。
     返す＝Promise{doc, wrote, ng} */
  function pagesToPdf(pages, o){
    o=o||{};
    var isLand=!!o.isLand, pw=isLand?842:595, ph=isLand?595:842; // ★A4ページ
    /* jsPDF を作る所が転んでも 黙らせない＝Promise の中で作る（呼ぶ側の catch へ落ちる・taiketsu 任2） */
    return new Promise(function(resolve){
      var doc=new window.jspdf.jsPDF({ orientation:isLand?'landscape':'portrait', unit:'pt', format:[pw,ph] });
      var i=0, ng=0, wrote=0;
      (function next(){
        if(i>=pages.length){ resolve({ doc:doc, wrote:wrote, ng:ng }); return; }
        var el=pages[i], fx=o.fix;
        var w=fx?fx.w:(el.offsetWidth||794), h=fx?fx.h:(el.offsetHeight||1123);
        window.html2canvas(el, { scale:3, backgroundColor:'#ffffff', useCORS:true, width:w, height:h, windowWidth:w, windowHeight:h }).then(function(canvas){
          if(wrote>0){ doc.addPage([pw,ph], isLand?'landscape':'portrait'); }
          // ★A4ページのまま横幅いっぱい(比率維持=潰さない・左右余白ゼロ)。縦長でも幅いっぱいで載せ下端の空白はA4で自然に収まる
          var iw=canvas.width, ih=canvas.height;
          doc.addImage(canvas.toDataURL('image/jpeg',0.92), 'JPEG', 0, 0, pw, pw*ih/iw);
          wrote++; i++; next();
        }).catch(function(){ ng++; i++; next(); });   // ★黙って飛ばさず 欠けた人数を 数える
      })();
    });
  }
  /* ★2026-11-06★ 会社の源泉徴収票も ★ブラウザ印刷へ逃げず PDF に★（前は 新しい窓＋window.print＝iOS は URL・日付が紙に付き、
     白紙の頁が出て、戻れない）。明細の b-print と同じ 焼く輪（pagesToPdf）で焼いて、同じ 共有／開き方へ渡す。
     ・1人ずつ 幅794・padding12 の包み（.gensen をそのまま焼くと 左に寄る＝設計前 taiketsu 止1）を 見えない iframe に置いて焼く
     ・★iframe に 外の字体（fonts.googleapis 等）を 読ませない★＝返事が来ないと html2canvas の写しが 読み終わらず、
       「作成中…」のまま 永久に出来ない（taiketsu 止1・chromium/webkit で 60秒 0枚 を測った）。明細の b-print の下絵と同じく 端末の字で焼く
     ・計算できない人（nenGensenHTML が ''）と 焼けなかった人は ★黙って抜かず 人数を出す★（全員だめなら PDF を開かない）
     ・iframe は 済んだら 必ず消す／作っている間の 2度押しは 受けない */
  var nenPdfBusy=false;
  function nenPrintGensen(){
    if(nenPdfBusy) return;
    if(!choMon('nen')) return;
    if(nenTomeru()) return;
    var year=nenYear(); var emps=state._nenEmps||[];
    if(!emps.length){ uiAlert('対象の従業員がいません。'); return; }
    if(!(window.html2canvas)||!(window.jspdf&&window.jspdf.jsPDF)){
      uiAlert('PDFを作る部品が読み込めていません。アプリ（画面）を閉じて開き直してから、もう一度押してください。'); return;
    }
    /* ★押した時の 人と 年★（作る数秒の間に 年や人を 変えても 中身と字がずれない） */
    var kake=0, parts=[], names=[];
    emps.forEach(function(e){ var h=nenGensenHTML(e, year); if(h){ parts.push(h); names.push(String(e.name||'').trim()); } else kake++; });
    /* nenGensenHTML が '' になるのは 年末調整の計算の部品が無い時（入力の誤りではない）＝開き直しを言う */
    var kakeJi='年末調整の計算ができませんでした。アプリ（画面）を閉じて開き直してから、もう一度押してください。';
    if(!parts.length){ uiAlert('源泉徴収票を作れる人がいません（'+emps.length+'人すべて 計算できませんでした）。'+kakeJi); return; }
    nenPdfBusy=true;
    try{ toast('PDFを作成中…'); }catch(_){}
    var fr=document.createElement('iframe');
    fr.setAttribute('aria-hidden','true'); fr.setAttribute('tabindex','-1');
    fr.style.cssText='position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;visibility:hidden;';
    document.body.appendChild(fr);
    var keshi=function(){ nenPdfBusy=false; try{ fr.remove(); }catch(_){} };
    var idoc=fr.contentDocument||(fr.contentWindow&&fr.contentWindow.document);
    if(!idoc){ keshi(); uiAlert('PDFを作成できませんでした。時間をおいて もう一度お試しください。'); return; }
    idoc.open();
    idoc.write('<!doctype html><html lang="ja"><head><meta charset="utf-8">'
      +'<style>'+gensenCss()+'body{padding:0;background:#fff}.gwrap{width:794px;box-sizing:border-box;padding:12px;background:#fff}.gwrap .gensen{margin:0}</style></head><body>'
      +parts.map(function(h){ return '<div class="gwrap">'+h+'</div>'; }).join('')+'</body></html>');
    idoc.close();
    var yomi=new Promise(function(r){ if(idoc.readyState==='complete') r(); else { fr.addEventListener('load',function(){ r(); }); } });
    Promise.race([yomi, new Promise(function(r){ setTimeout(r,3000); })]).then(function(){
      return pagesToPdf(Array.prototype.slice.call(idoc.querySelectorAll('.gwrap')), { isLand:false });
    }).then(function(r){
      keshi();
      var nuke=kake+r.ng;
      if(r.wrote<=0){ uiAlert('PDFを作成できませんでした（'+parts.length+'人分すべて失敗）。時間をおいて もう一度お試しください。'); return; }
      /* 字と名前は ★実際に載せた人数★（焼けなかった人が居ても「3人」と言わない・taiketsu 任4） */
      var who=(r.wrote===1&&parts.length===1&&names[0])?(names[0]+'様'):(r.wrote+'人');
      var okuri={ text:'源泉徴収票 '+year+'年分 '+who, name:('源泉徴収票_'+year+'年分_'+who).replace(/[\\\/:*?"<>|\s]+/g,'_')+'.pdf' };
      var pdfBlob=r.doc.output('blob');
      var hiraku=function(){ try{ var url=URL.createObjectURL(pdfBlob); var w=window.open(url,'_blank'); if(!w){ r.doc.save(okuri.name); } setTimeout(function(){ try{URL.revokeObjectURL(url);}catch(_){} },60000); }catch(e){ try{ r.doc.save(okuri.name); }catch(_){} } return { how:'open' }; };
      if(window.FileOut && window.FileOut.sharePdf){ window.FileOut.sharePdf(pdfBlob, okuri.name, { text:okuri.text, open:hiraku }).catch(function(){ hiraku(); }); } else { hiraku(); }
      if(nuke>0){ uiAlert('⚠ '+nuke+'人分の源泉徴収票をPDFにできませんでした（その分は抜けています）。'+(kake>0?kakeJi:'時間をおいて もう一度お試しください。')); }
    }).catch(function(){ keshi(); uiAlert('PDFを作成できませんでした。時間をおいて もう一度お試しください。'); });
  }
  // 源泉徴収票を従業員へWeb交付(明細と同じpay_meisai_docsにkind=gensenで公開・電子交付同意ゲートは明細と共通)
  function nenPublishGensen(){
    var yomi=choMon('nen'); if(!yomi) return;
    if(nenTomeru()) return;
    var year=nenYear(); var emps=state._nenEmps||[];
    if(!emps.length){ uiAlert('対象の従業員がいません。'); return; }
    if(!(window.Store&&Store.publishMeisai)) return;
    uiConfirm(emps.length+'名の源泉徴収票を、従業員のWeb明細で交付します（電磁的方法・所得税法226条等）。\n・従業員はログイン＋電子交付の同意後に閲覧・PDF保存/印刷できます\n・本人交付用のためマイナンバーは記載されません\n・書面（紙）を希望する従業員には、別途書面で交付してください\nよろしいですか？').then(function(ok){ if(!ok) return;
      if(!choMon('nen', yomi)) return;   /* 確認の間に 読み直し・年替わり・口替わりが 在れば 出さない */
      if(nenTomeru(emps)) return;   /* 確認の間に 値が変わった時も 空の票を 出さない */
      var items=emps.map(function(e){ return { employeeId:e.id, name:e.name, ym:year+'-12', kind:'gensen', data:{ gensenHtml:nenGensenDoc(e, year), person:{ name:e.name }, year:year } }; });
      Store.publishMeisai(items).then(function(){ toast(emps.length+'名の源泉徴収票をWeb交付しました'); })
        /* ★失敗を黙って捨てない★（catch が無いと 交付できていないのに 誰にも伝わらない＝
           2026-08-21 に Web明細で潰したのと同じ型。ここにも在った） */
        .catch(function(err){ toast('源泉徴収票をWeb交付できませんでした（'+((err&&(err.message||err.reason))||'理由不明')+'）。もう一度 押してください。'); });
    });
  }

  /* ---------- 印刷 / PDF ---------- */
  // 明細の支給日表示。非月給の支給サイクルは支給日欄にサイクルを表示(月給は従来どおり日付=回帰ゼロ)
  function payDateForSlip(){ var c=(state.company&&state.company.payCycle)||'monthly';
    if(c==='daily') return '日払い'; if(c==='weekly') return '週払い';
    if(c==='nweeks') return payDateStr()+'（'+payCycleNOf()+'週ごと）';
    /* ★月ベースの任意／月2回★＝入れてもらった日を そのまま出す（入っていなければ 今までどおり） */
    if(needPayDays()){ var d=payDaysText(); return d?(d+'（月'+payDaysOf().length+'回）'):payDateStr(); }
    return payDateStr(); }
  function buildPeople(emps){ return emps.map(function(e){ var r=compute(e); var k=(e.kintai||[]).filter(function(x){ if(/代休取得|振替休日/.test(x.label||'')) return num(x.value)>0; return true; }); var oi=k.findIndex(function(x){return /出勤/.test(x.label||'');}); var wt={label:'労働時間',value:workedLabel(e)}; if(oi>=0)k.splice(oi+1,0,wt); else k.unshift(wt); var _p={ name:e.name, company:state.company.name, payDate:payDateForSlip(), kintai:k, shikyu:r.shikyu, kojo:r.kojo, net:r.net, shikyuTotal:r.shikyuTotal, kojoTotal:r.kojoTotal, warnings:empWarnings(e),
      /* ★県が 未選択の人は 紙にも 仮計算だと 書く★（黙って 東京の率で 出さない・2026-09-03）
         ★札が 無い時は 欄そのものを 作らない★＝凍結した 見本（ops-golden-parity）と 1バイトも 変えない為。 */
      };
    var _kari=kariNote(e); if(_kari) _p.kari=_kari; return _p; }); }

  /* ── 日払い/週払い スリップ明細(日別内訳) ── */
  function HEI(){ return (typeof ShotokuzeiHei!=='undefined')?ShotokuzeiHei:(window&&window.ShotokuzeiHei); }
  function NICHI(){ return (typeof ShotokuzeiNichi!=='undefined')?ShotokuzeiNichi:(window&&window.ShotokuzeiNichi); }
  function DP(){ return (typeof DailyPay!=='undefined')?DailyPay:(window&&window.DailyPay); }
  var WD=['日','月','火','水','木','金','土'];
  function dateLabel(ymd){ if(!ymd) return ''; var p=String(ymd).split('-'); var m=+p[1]||0, d=+p[2]||0; var wd=''; try{ var dt=new Date(+p[0],(m||1)-1,d||1); wd='（'+WD[dt.getDay()]+'）'; }catch(_){} return m+'/'+d+wd; }
  function periodLabelOf(days){ if(!days.length) return ''; var ys=days.map(function(x){return x.ymd;}).filter(Boolean).sort(); if(!ys.length) return ''; var a=ys[0],b=ys[ys.length-1]; function jp(y){ var p=y.split('-'); return '令和'+(+p[0]-2018)+'年'+(+p[1])+'月'+(+p[2])+'日'; } return a===b?jp(a):(jp(a)+' 〜 '+(+b.split('-')[1])+'月'+(+b.split('-')[2])+'日'); }
  // 従業員の日別入力→スリップ用データ。丙欄は日別税、甲乙は日額表未収録で税null(注記)。
  function hmToMin(s){ s=String(s==null?'':s).trim(); if(!s)return 0; if(/:/.test(s)){ var p=s.split(':'); return num(p[0])*60+num(p[1]); } return Math.round(num(s)*60); }
  // period(K2締め期間)を渡すと、その期間の日別だけを抜き出した「期間の報酬明細」を作る。
  //  ★期間モードでは日税を計算しない=控除ゼロ(社保/所得税は月額基準=月次明細で正式に計算)。業務委託/従業員でnoteを分岐。
  function buildDailyData(e, period){
    var dp=DP(); if(!dp) return null;
    var periodMode=!!(period && period.from); // ★期間オブジェクト(from/to有)の時だけ期間モード。.map(fn)がindexを渡す誤発火を防ぐ。
    var allEntries=(e.dailyEntries||[]).map(function(d){ return { ymd:d.ymd, min:hmToMin(d.hm), amount:num(d.amount), count:num(d.count), hikazei:!!d.hikazei }; });
    var entries=(periodMode&&window.Periods)?Periods.entriesInPeriod(allEntries, period):allEntries;
    var contractor=(e.employmentType==='contractor');
    var year=parseInt(String(state.month||'').slice(0,4),10)||2026;
    /* ★所得税の表は 支払日の 年で 選ぶ（2026-11-04 R9 押し3）★ 日払い＝その日に払う＝その日の年。週払い＝紙1枚＝1回の払い＝対象月の年と 入っている日の 一番遅い日の年の 大きい方を 全部の日に（1枚の中で 年を 混ぜない）。
       日付が 空なら 対象月の 年（前と同じ）。決まりは lib（daily-pay taxYearForDay）。月次の 年は payroll-monthly taxYearOf。 */
    var cycY=(state.company&&state.company.payCycle)||'monthly';
    function yearOfDay(ymd){ return dp.taxYearForDay(ymd,{ cycle:cycY, entries:entries, fallbackYear:year }); } // 決まりは lib（daily-pay taxYearForDay・試験で額を見る）
    var cls=e.taxClass||'ko';
    // その日の課税額→所得税(日ごと)。丙=日雇い日額表丙欄 / 甲・乙=日額表 甲乙欄(継続雇用の日払週払)。★期間モードは計算しない。
    var hei=HEI(), nichi=NICHI(), fuyou=num(e.fuyou), dayTaxFn=null, taxLabel='';
    if(!periodMode){
      if(cls==='hei'){ if(hei){ dayTaxFn=function(t,ymd){ return hei.heiTax(t,{year:yearOfDay(ymd)}); }; taxLabel='丙欄'; } }
      else if(cls==='otsu'){ if(nichi){ dayTaxFn=function(t,ymd){ return nichi.nichiTax(t,{taxClass:'otsu',year:yearOfDay(ymd)}); }; taxLabel='乙欄'; } }
      else { var depsK=fuyou+jintekiOf(e,'ko'); if(nichi){ dayTaxFn=function(t,ymd){ return nichi.nichiTax(t,{taxClass:'ko',deps:depsK,year:yearOfDay(ymd)}); }; taxLabel='甲欄'; } } // 甲=本人の人的加算を扶養数に反映(月次と整合)
    }
    var dd=dp.computeDaily(entries, { taxClass:cls, year:year, dayTaxFn:dayTaxFn });
    var cyc=(state.company&&state.company.payCycle)||'monthly';
    var days=dd.days.map(function(d){ return { dateLabel:dateLabel(d.ymd), ymd:d.ymd, hhmm:dp.hhmm(d.min), amount:d.amount }; });
    var tax=periodMode?0:dd.tax; // 期間モード=控除0(支給=手取り)。日払/週払=日ごと合算(甲/乙/丙)。
    var net=dd.totalAmount-(tax||0);
    var title, heroLabel, cycleLabel, periodLabel, payDate;
    if(periodMode){
      // ★誤用防止: 従業員の期間明細は「概算」を明記=正式な給与明細(月次)と見分けられるように。業務委託は正式な報酬明細。
      title=contractor?'報 酬 明 細':'報 酬 明 細（概算）'; heroLabel='支 給 額'; cycleLabel=period.label;
      periodLabel=periodLabelOf(days)||('令和'+(year-2018)+'年 '+period.label); payDate=period.label;
    } else {
      title=cyc==='weekly'?'週 払 給 与 明 細':'日 払 給 与 明 細'; heroLabel=cyc==='weekly'?'今 週 支 給 額':'本 日 支 給 額';
      cycleLabel=cyc==='weekly'?'週払い':'日払い'; periodLabel=periodLabelOf(days); payDate=(state.company.paydayDay?('毎回 '+state.company.paydayDay+'日ごろ'):periodLabelOf(days));
    }
    return { company:(state.company.name||''), name:(e.name||''), cycle:cyc, days:days, taxLabel:taxLabel, taxClass:cls,
      cycleLabel:cycleLabel, title:title, heroLabel:heroLabel, payDate:payDate,
      periodLabel:periodLabel, count:dd.count, totalMin:dd.totalMin, totalMinLabel:dp.hhmm(dd.totalMin), totalCount:dd.totalCount,
      totalAmount:dd.totalAmount, tax:tax, isHei:dd.isHei, net:net, single:(!periodMode&&(cyc==='daily'||dd.count<=1)),
      periodMode:periodMode, contractor:contractor, periodKey:(period&&period.key)||'' };
  }
  /* ★紙の 色は 1か所から★（2026-09-05）
     ★元は render.js の :root と ここに ★同じ 色を 2回★ 書いていた★
       ⇒ render.js だけ 濃くしても ★日別の 紙は 薄いまま★だった（実測で 気づいた）
       ＝★同じ 決まりを 2か所に 書いたら 片方を 直しても もう片方は 直らない★（今日 何度も 出た 型）
     ★罫線は 白黒で 残る 濃さ★＝--hair-lt #ECE7DC(差1.23) → ★#D8D2C2(1.51)★
     ★見張り★ kyuyo/tests/kami-shiro-kuro.mjs（1.5 未満は 赤） */
  var DAILY_CSS=((window.Render&&Render.rootFor)?Render.rootFor({}):
    ':root{--ink:#23261f;--ink2:#6a6d62;--ink3:#7d7f72;--hair:#c5beb1;--hair-lt:#cdc8bd;--hair2:#b8b0a0;--accent:#6f5a3e;--accent-soft:#b6a06d;--paper:#ffffff;}')
    +'body{font-family:"Yu Mincho","YuMincho","Hiragino Mincho ProN","MS Mincho",serif;color:var(--ink);background:#fff;}'
    +'.sheet{width:794px;min-height:1123px;margin:0 auto;padding:40px 60px;}'
    +'.tophd{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;}.mh-title{font-size:15px;letter-spacing:.32em;font-weight:500;}.mh-sub{font-size:11px;letter-spacing:.14em;margin-top:6px;color:var(--ink2);}'
    +'.tag{display:inline-block;font-family:"Yu Gothic",sans-serif;font-size:9.5px;color:#7a6a3e;border:.7px solid var(--accent-soft);border-radius:3px;padding:1px 7px;letter-spacing:.1em;vertical-align:2px;margin-left:9px;}'
    +'.iss{font-size:10px;color:var(--ink2);text-align:right;line-height:1.7;}.mh-rule{height:.6px;background:var(--hair2);margin:11px 0 16px;}'
    +'.hero1{text-align:center;}.hero2{display:grid;grid-template-columns:1fr auto;align-items:start;gap:14px;}'
    +'.h-co{font-size:12px;color:var(--ink2);letter-spacing:.12em;}.h-nm{font-size:16px;letter-spacing:.1em;margin-top:4px;}.h-nm .dono{font-size:12px;color:var(--ink2);margin-left:.3em;}'
    +'.h-lab{font-size:12px;letter-spacing:.40em;color:var(--accent);margin-top:13px;}.hero2 .h-lab{text-align:center;}.h-val{font-size:40px;margin-top:4px;font-variant-numeric:tabular-nums;}.hero2 .h-val{text-align:center;}.h-val .yen{font-size:19px;color:var(--accent);margin-right:2px;}'
    +'.kin{display:flex;justify-content:center;border-top:1px solid var(--accent-soft);border-bottom:1px solid var(--accent-soft);margin:16px 0 12px;padding:10px 0;}.k{text-align:center;padding:0 26px;}.kl{font-size:10.5px;color:var(--ink2);}.kv{font-size:15px;margin-top:4px;font-variant-numeric:tabular-nums;}'
    +'.st{font-size:13px;letter-spacing:.40em;color:var(--accent);padding-bottom:7px;border-bottom:.7px solid var(--hair2);margin:12px 0 2px;}'
    +'.cols{display:flex;gap:44px;}.col{flex:1;}'
    +'.dhead{display:grid;grid-template-columns:1fr auto auto;column-gap:26px;padding:5px 2px 6px;font-family:"Yu Gothic",sans-serif;font-size:9px;color:var(--ink3);border-bottom:.7px solid var(--hair-lt);}.dhead .c{text-align:right;}'
    +'.rd{display:grid;grid-template-columns:1fr auto auto;column-gap:26px;align-items:baseline;padding:6px 2px;border-bottom:.7px solid var(--hair-lt);}.rd .l{font-size:12px;color:var(--ink2);}.rd .h{font-size:12px;color:var(--ink3);font-variant-numeric:tabular-nums;text-align:right;min-width:52px;}.rd .v{font-size:12.5px;font-variant-numeric:tabular-nums;text-align:right;min-width:64px;}'
    +'.r{display:flex;justify-content:space-between;align-items:baseline;padding:6px 2px;border-bottom:.7px solid var(--hair-lt);}.r .l{font-size:12px;color:var(--ink2);}.r .v{font-size:12.5px;font-variant-numeric:tabular-nums;}'
    +'.rd.sum,.r.sum{border-bottom:none;border-top:1px solid var(--accent-soft);padding-top:9px;}.rd.sum .l,.r.sum .l{color:var(--ink);letter-spacing:.16em;font-size:13px;}.rd.sum .h{color:var(--ink);font-size:12px;}.rd.sum .v,.r.sum .v{font-size:15px;}'
    +'.note{margin-top:16px;font-size:9.5px;color:var(--ink3);font-family:"Yu Gothic","Hiragino Sans",sans-serif;line-height:1.6;border-top:.7px dashed var(--hair2);padding-top:9px;}'
    +'@page{size:A4 portrait;margin:0;}';
  function yenR(n){ return '<span class="yen">¥</span>'+fmtN(n); }
  // 1人分のスリップ(内側 .sheet)。複数人はこれを並べる(M2: 全員印刷が1人だけだったバグ修正)
  function dailySlipSheet(d, layout){
    var taxRow = d.periodMode
      ? (d.contractor
        ? '<div class="r"><span class="l">控除</span><span class="v" style="font-size:11px;color:#3B7A5A">なし（業務委託）</span></div><div class="r sum"><span class="l">控除計</span><span class="v">0</span></div>'
        : '<div class="r"><span class="l">社保・所得税</span><span class="v" style="font-size:10px;color:#8a7a4e">月次でまとめて</span></div><div class="r sum"><span class="l">控除計（この期間）</span><span class="v">0</span></div>')
      : (d.tax!=null)
      ? '<div class="r"><span class="l">所得税（'+(d.taxLabel||'日額表')+'）</span><span class="v">'+fmtN(d.tax)+'</span></div><div class="r sum"><span class="l">控除計</span><span class="v">'+fmtN(d.tax)+'</span></div>'
      : '<div class="r"><span class="l">所得税</span><span class="v" style="font-size:10px;color:#8a7a4e">別途</span></div><div class="r sum"><span class="l">控除計</span><span class="v">0</span></div>';
    var dhead='<div class="dhead"><span>日付</span><span class="c">労働時数</span><span class="c">支給額</span></div>';
    var dRows=d.days.map(function(x){ return '<div class="rd"><span class="l">'+esc(x.dateLabel)+'</span><span class="h">'+esc(x.hhmm)+'</span><span class="v">'+fmtN(x.amount)+'</span></div>'; }).join('')
      +'<div class="rd sum"><span class="l">支給計</span><span class="h">'+esc(d.totalMinLabel)+'</span><span class="v">'+fmtN(d.totalAmount)+'</span></div>';
    var kin='<div class="kin">'+(d.single
      ?'<div class="k"><div class="kl">労働時数</div><div class="kv">'+esc(d.totalMinLabel)+'</div></div>'+(d.totalCount>0?'<div class="k"><div class="kl">件数</div><div class="kv">'+d.totalCount+' 件</div></div>':'')
      :'<div class="k"><div class="kl">出勤</div><div class="kv">'+d.count+' 日</div></div><div class="k"><div class="kl">労働時数</div><div class="kv">'+esc(d.totalMinLabel)+'</div></div>'+(d.totalCount>0?'<div class="k"><div class="kl">件数</div><div class="kv">'+d.totalCount+' 件</div></div>':''))+'</div>';
    var top='<div class="tophd"><div><div class="mh-title">'+d.title+'</div><div class="mh-sub">'+esc(d.periodLabel)+'<span class="tag">'+d.cycleLabel+'</span></div></div><div class="iss">'+esc(d.company)+'</div></div><div class="mh-rule"></div>';
    var body;
    if(layout==='2col' && !d.single){
      var hero='<div class="hero2"><div><div class="h-co">'+esc(d.company)+'</div><div class="h-nm">'+esc(d.name)+'<span class="dono">殿</span></div></div><div><div class="h-lab">'+d.heroLabel+'</div><div class="h-val">'+yenR(d.net)+'</div></div></div>';
      body=hero+kin+'<div class="cols"><div class="col"><div class="st">日 別 支 給</div>'+dhead+dRows+'</div><div class="col"><div class="st">控 除</div>'+taxRow+'</div></div>';
    } else {
      var hero1='<div class="hero1"><div class="h-co">'+esc(d.company)+'</div><div class="h-nm">'+esc(d.name)+'<span class="dono">殿</span></div><div class="h-lab">'+d.heroLabel+'</div><div class="h-val">'+yenR(d.net)+'</div></div>';
      body=hero1+kin+(d.single?'':'<div class="st">日 別 支 給</div>'+dhead+dRows)+'<div class="st">控 除</div>'+taxRow;
    }
    var taxHow=(d.taxClass==='hei')?'「丙欄」（日雇い）':(d.taxClass==='otsu')?'「乙欄」（申告書なし）':'「甲欄」（扶養人数を反映）';
    var note=d.periodMode
      ? (d.contractor
        ? ('業務委託の報酬明細（'+esc(d.cycleLabel)+'）。控除なし＝源泉・社会保険なしで、支給がそのまま支払額です。')
        : ('この期間（'+esc(d.cycleLabel)+'）の支給の概算です。⚠ 社会保険・所得税は月額でまとめて計算するため、正式な控除は月次の給与明細で行います。月次の正式明細は月次の「支給項目」入力から別途作成され、日別入力は月次に自動集計されません。'))
      : (d.tax!=null)
      ? (d.cycleLabel+'＝所得税は日額表'+taxHow+'を日ごとに計算し合算。社会保険は月まとめ。')
      : (d.cycleLabel+'＝所得税の税額表が読み込めませんでした。所得税はこの明細に含めず別途精算してください。社会保険は月まとめ。');
    return '<div class="sheet">'+top+body+'<div class="note">'+note+'</div></div>';
  }
  // 日払い/週払いスリップ文書。list=1人 または 複数人(全員印刷)。複数はページ分割。
  function dailySlipDoc(list, layout){
    var arr=Array.isArray(list)?list.filter(Boolean):(list?[list]:[]);
    if(!arr.length) return '<html><body style="font-family:sans-serif;padding:40px;color:#7a6a3e">日別の入力がありません。入力タブで「日別」に日付・時数・金額を入れてください。</body></html>';
    var sheets=arr.map(function(d){ return dailySlipSheet(d, layout); }).join('');
    var pageBreakCss=arr.length>1?'.sheet:not(:last-child){page-break-after:always;}':'';
    return '<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8"><style>'+DAILY_CSS+pageBreakCss+'</style></head><body>'+sheets+'</body></html>';
  }
  // 日別入力(入力タブ・支給サイクルが日/週のとき)。各日=日付/労働時数(時:分)/支給額
  function dailyInputHTML(e,i){
    var cyc=(state.company&&state.company.payCycle)||'monthly';
    var isDaily=(cyc==='daily'||cyc==='weekly'), isPeriod=shimeSplit();
    if(!isDaily && !isPeriod) return ''; // 月まとめ且つ日払/週払でない=日別UIは出さない(回帰ゼロ)
    var entries=e.dailyEntries||[];
    var rows=entries.map(function(d,idx){ return '<div class="dl-row">'
      +'<input class="finput dl-f" data-dl="'+i+':'+idx+':ymd" type="date" value="'+attr(d.ymd||'')+'">'
      +'<input class="finput dl-f dl-hm" data-dl="'+i+':'+idx+':hm" value="'+attr(d.hm||'')+'" placeholder="時:分">'
      +'<input class="finput num dl-f dl-amt" data-dl="'+i+':'+idx+':amount" inputmode="numeric" value="'+attr(fmtN(d.amount))+'" placeholder="金額">'
      +'<button class="btn-ghost dl-del" data-dldel="'+i+':'+idx+'" aria-label="この日を削除">×</button></div>'; }).join('');
    var totHtml, header, note;
    if(isPeriod){ // K2 締め方=期間ごとに集計して見せる
      var periods=shimePeriods(), contractor=(e.employmentType==='contractor');
      var mLabel={half:'半月',ten:'10日締め',ndays:shimeNOf()+'日締め'}[shimeMethodOf()]||'';
      var perRows=periods.map(function(p){ var d=buildDailyData(e,p); var amt=d?d.totalAmount:0, n=d?d.count:0;
        return '<div class="dl-tot" style="display:flex;justify-content:space-between"><span>'+esc(p.label)+'（'+n+'日）</span><span>'+yen(amt)+'</span></div>'; }).join('');
      var warn=contractor?'':'<div class="cr-warn" style="margin:6px 2px 2px">⚠ 従業員の期間明細は<b>支給の概算</b>です。社会保険・所得税は月額でまとめて計算します（正式な控除は月次の給与明細で）。<br><b>月次の正式明細は月次の「支給項目」入力から別途</b>作成されます。日別入力は概算専用で、月次に自動集計されません。</div>';
      totHtml='<div class="dl-tot" style="font-weight:700">締め方＝'+esc(mLabel)+'（'+periods.length+'期間・期間ごとに報酬明細）</div>'+perRows+warn;
      header='日別（締め方＝期間ごとに集計）';
      note=contractor?'業務委託＝控除なし':'';
    } else {
      var dv=buildDailyData(e);
      totHtml=dv?('<div class="dl-tot">合計 '+(dv.count)+'日 ・ '+esc(dv.totalMinLabel)+' ・ '+yen(dv.totalAmount)+(dv.tax!=null?'（所得税 '+esc(dv.taxLabel||'日額表')+' '+yen(dv.tax)+'）':'')+'</div>'):'';
      header='日別（'+(cyc==='weekly'?'週払い':'日払い')+'）';
      note='';
    }
    return '<div class="grp"><div class="grp-h">'+header+'</div>'
      +(note?'<div class="wi-note2">'+note+'</div>':'')
      +'<div class="dl-head"><span>日付</span><span>労働時数</span><span>支給額</span><span></span></div>'
      +rows+totHtml
      +'<div class="addcustom"><button class="btn-ghost" data-dladd="'+i+'" style="padding:8px 12px">＋日を追加</button></div></div>';
  }
  // 賞与明細用: 月次明細と同じテンプレ/テーマ(ユーザー選択)で 勤怠なし・支給=賞与/控除=賞与社保+源泉
  /* ★読めない年月を そのまま 紙に 焼かない★（2026-09-06 実測）
     payYm に 年-月 以外が 入っていると お客さんの 紙に
     「令和982年0月賞与」と 出た（値は "300000"）。
     見える 選択肢からは 壊れた値に ならないが、古い控えや 前の版から 戻すと 起き得る。
     ★読めない時は 対象月に 落とす★（嫌な 数字を 従業員に 見せない）。 */
  function bonusYmSafe(){ var ym=String(bonusYmOf()||'');
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) ym=String(state.month||'');
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(ym)?ym:''; }
  function bonusMonthLabel(){ var ym=bonusYmSafe(); if(!ym) return '賞 与';
    var y=Number(ym.slice(0,4)), m=Number(ym.slice(5,7)); var k=['','一','二','三','四','五','六','七','八','九','十','十一','十二'];
    return '令 和 '+(y-2018)+' 年 '+(k[m]||m)+' 月 賞 与'; }
  /* ★賞与の 紙の 支給日を 月次と 同じ 書き方に★（2026-09-06 実測）
     支給日の欄は 2026-09-03 に 「例 2026-12-10」の形で 受け取るように 変えた（銀行へ 送る為）。
     その後 賞与の紙だけが 生の「2026-12-10」のままに なっていた。
     月次の紙は「令和8年10月25日」――★同じ会社の 紙で 書き方が 食い違っていた★。
     ★入れてもらった 自由文は 消さない★＝日付と 読めた時だけ 和暦にする。 */
  /* ★空なら 空★（2026-11-04 深夜）＝前は payDateStr()＝★月次の 対象月（state.month）の 支払日★を 出していた＝支給 2028-01 の 紙に「令和8年11月25日」・
     翌月払いの 会社は 月が 同じでも 翌月の 日（chromium で 実測・設計前 taiketsu 止め1）。黄色は bonusPayDayEmptyWarn。 */
  function bonusPayDateStr(){ var v=String((state.bonus&&state.bonus.payDay)||'').trim();
    if(!v) return '';
    var d=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
    return d?('令和'+(Number(d[1])-2018)+'年'+Number(d[2])+'月'+Number(d[3])+'日'):v; }
  function buildBonusPeople(emps){ return emps.map(function(e){ var c=computeBonus(e), mi=c.yomiMitei, gk=function(v){ return mi?'—':v; };   /* ★読めて いない 人の 額は 字の「—」★ */
    /* ★源泉が 決まらない 人も「—」★（0円と 言わない・MEISAI-MITEI）＝源泉・控除計・手取り。社保は 部品が 無い 時だけ（前月が 無いだけの 人の 社保は 決まって いる） */
    var zw=zeiWake(e,c), zk=function(v){ return zw?'—':gk(v); }, sk=function(v){ return (zw&&c.szMissing)?'—':gk(v); };
    var shikyu=[{label:'賞与',value:c.bonus}]; (c.addShikyu||[]).forEach(function(it){ shikyu.push({label:it.label||'追加支給',value:it.value}); }); // 賞与+追加支給
    var kojo=[{label:'健康保険',value:sk(c.si.health)}]; if(c.kaigoMi||c.si.kaigo>0) kojo.push({label:'介護保険',value:sk(c.si.kaigo)}); kojo.push({label:'厚生年金',value:sk(c.si.pension)}); kojo.push({label:'雇用保険',value:sk(c.si.employ)}); kojo.push({label:'源泉所得税',value:zk(c.taxAmt)});
    (c.addKojo||[]).forEach(function(it){ kojo.push({label:it.label||'控除',value:it.value}); }); // 任意控除
    return { name:e.name, company:state.company.name, payDate:bonusPayDateStr(), kintai:[], shikyu:shikyu, kojo:kojo, net:zk(c.net), shikyuTotal:c.totalGross, kojoTotal:zk(c.si.total+c.taxAmt+c.addKojoTotal) }; }); }
  // 明細デザイン(レイアウト+色)＝設定タブに表示。自動は廃止(全員ページ分割で対応)
  // テンプレの種類(縦並び/2カラム/横ストリップ)。複数人は自動でページ分割
  var TPL_OPTS=[
    ['col2_1','2カラム（1人）','tpl_cols','A4たて',0],
    ['col2_2','2カラム（2人）','tpl_cols2','A4たて',0],
    ['col2_3','2カラム（3人）','tpl_cols3','A4よこ',1],
    ['col1_1','1カラム（1人）','tpl_vstack','A4たて',0],
    ['col1_2','1カラム（2人）','tpl_vstack2','A4たて',0],
    ['col1_3','1カラム（3人）','tpl_strips','A4よこ',1]
  ];
  function renderDesign(){
    // 色(上)
    var cp=$('#color-pickers'); if(cp){
      var bar=COLOR_TARGETS.map(function(t){ var cur=state.theme[t[0]]||''; var op=state._oc===t[0]; return '<button class="cp-toggle'+(op?' open':'')+'" data-cpk="'+t[0]+'"><span class="cp-cur" style="background:'+cur+'"></span>'+t[1]+'<span class="cp-cv">▾</span></button>'; }).join('');
      var pal=''; if(state._oc){ var cur2=state.theme[state._oc]||''; pal='<div class="cp-sw">'+PALETTE.map(function(col){ var on=cur2.toLowerCase()===col.toLowerCase(); return '<span class="cw'+(on?' on':'')+'" data-ck="'+state._oc+'" data-col="'+col+'" title="'+col+'" style="background:'+col+'"></span>'; }).join('')+'</div>'; }
      // 配色プリセット行(一括切替・現在themeと3色一致でON)
      var th=state.theme||{};
      var preset='<div class="cp-preset">'+THEME_PRESETS.map(function(p,i){ var on=(String(th.accent).toLowerCase()===p.accent.toLowerCase()&&String(th.line).toLowerCase()===p.line.toLowerCase()&&String(th.ink).toLowerCase()===p.ink.toLowerCase());
        return '<button type="button" class="cp-ps'+(on?' on':'')+'" data-preset="'+i+'"><span class="cp-ps-sw"><span style="background:'+p.accent+'"></span><span style="background:'+p.line+'"></span><span style="background:'+p.ink+'"></span></span>'+p.name+'</button>'; }).join('')+'</div>';
      cp.innerHTML='<div class="cp-lb">配色プリセット</div>'+preset+'<div class="cp-lb" style="margin-top:10px">色を個別に微調整</div><div class="cp-bar">'+bar+'<button class="cp-toggle cp-reset" data-reset="1">↺ 初期に戻す</button></div>'+pal;
    }
    // テンプレの種類ギャラリー(横ストリップは横長カード=full幅)
    var tr=$('#tpl-row'); if(tr){ tr.innerHTML=TPL_OPTS.map(function(t){ var on=(state.prefer||'col2_1')===t[0];
      return '<button type="button" class="tpl-card'+(on?' on':'')+(t[4]?' land':'')+'" data-tpl="'+t[0]+'"><span class="tpl-badge">✓</span><img class="tpl-thumb" src="img/'+t[2]+'.png" alt="'+t[1]+'"><div class="tpl-meta"><div class="tpl-name">'+t[1]+'</div><div class="tpl-desc">'+t[3]+'</div></div></button>'; }).join(''); }
  }
  // 印刷: 賞与モードは「月で選ぶ」を隠し、賞与月(入力▸賞与で設定)を表示=二重管理しない(P1-19)
  function updatePrintMonthUI(){
    var isBonus=state.printMode==='bonus';
    var w=$('#p-month-wrap'), bn=$('#p-bonus-note'), bl=$('#p-bonus-label');
    if(w) w.style.display=isBonus?'none':'';
    if(bn) bn.style.display=isBonus?'':'none';
    if(bl&&isBonus){ var ym=bonusYmOf(); bl.textContent=(ym?bonusMonthLabel().replace(/ /g,''):'未設定')+'（入力 ▸ 賞与 で設定）'; }
  }
  // 日払い/週払いスリップの 1カラム/2カラム 切替UI(週払いのみ=2カラムが意味を持つ)
  function updateDailyLayoutUI(){
    var row=$('#daily-layout-row'); if(!row) return;
    var cyc=(state.company&&state.company.payCycle)||'monthly';
    var show=(state.printMode||'monthly')!=='bonus' && cyc==='weekly';
    row.style.display=show?'':'none';
    if(show) $$('.dls').forEach(function(x){ x.classList.toggle('on', x.dataset.dls===(state.dailySlipLayout||'1col')); });
  }
  /* ★従業員への公開は「一度 見えたら 見えた」★＝押す時は 必ず 確認を1枚。
     ①未確定の月では押せない ②押す時は確認、の2つで守る。
     文言は1か所に置く（確定ボタンと公開ボタンで食い違わせない）。

     ★2026-09-07 直した（司さん「やって」）★
       前は「★あとから月ごとに取り消す方法はありません★」と 書いていた。
       ★それは アプリに 道が 無かっただけ★で、倉庫は 消させてくれる（実測した）。
       ★知り合いに 渡すと、練習で押した月が 永久に 従業員に 見えたままに なる★所だった。
       ⇒「この月の確定を取り消す」を 足し、★文も 本当の事に 直した★。
       同じ画面の 別の所に「あとで直せます」とも 書いてあり、
       ★同じアプリの中で 言う事が 食い違っていた★（これで 揃った）。
       ★消えるのは Web明細の その月ぶんだけ★＝従業員のリンクと パスワードは そのまま
       （他の月は 見られる・配り直さなくてよい）。 */
  var PUBLISH_WARN='従業員が すでに 見ている場合、見た事までは 取り消せません。\n'
    + '（あとから「この月の確定を取り消す」で、Web明細から この月を 下げる事は できます）';
  var CONFIRM_MONTH_MSG='確定すると、この月の明細が従業員のWeb明細に公開されます。\n'+PUBLISH_WARN;
  var PUBLISH_MSG='この月の明細を、従業員のWeb明細に公開します。\n'+PUBLISH_WARN;
  /* ★取り消しの 確認★＝何が どう なるかを そのまま 書く（推し量らせない） */
  var UNDO_MONTH_MSG='この月の確定を取り消します。\n'
    + '・全員の「確認済」が外れ、下書きに戻ります（入力した金額は消えません）\n'
    + '・従業員のWeb明細から この月が 見えなくなります\n'
    + '・賃金台帳と年末調整の 集計対象から この月が 外れます\n'
    + '従業員のリンクとパスワードは そのままです（他の月は 今までどおり 見られます）。';
  /* 「Web明細で公開」を押せるか。★確定していない月は押せない（下書きを従業員に見せない）★
     賞与は確定の道が別なので、ここでは月次だけを見る（賞与は今までどおり）。
     ★可否も理由も monthFixedInfo() ＝入力画面の「下書き／確定済」と同じ1か所から取る★
       （前は「◯名が未確認」と出していたが、入力画面が「✓ 全員確認済」と言っている月にも
         出てしまい、同じアプリの中で言う事が食い違っていた＝実測して直した） */
  function webPubGate(){
    if((state.printMode||'monthly')!=='monthly') return { enabled:true, count:0, short:'' };
    var m=monthFixedInfo();
    return { enabled:m.fixed, count:m.need,
             short: m.fixed ? '' : (m.total===0 ? '対象者なし' : '先に今月を確定') };
  }
  /* ★「印刷 / PDF保存」を押せるか。刷る物が1枚も無いなら押させない★（2026-08-10 実測）
     押した時の実装は「下絵(iframe)の .sheet/.page を1枚ずつ焼いてPDFにする」。
     ★0枚だと保険の道に落ちて iframe.contentWindow.print() ＝【白紙のまま】ブラウザの印刷ダイアログが開く★。
     ダイアログは画面を全部ふさぐので、スマホでもパソコンでも「固まった」ようにしか見えない
     （指示役の環境で実際に固まり、原因の切り分けに時間を取らせた）。
     ★0枚かどうかだけで止める★（ここは押せるかの見た目だけ）。
       ★2026-11-06 改め★ html2canvas/jsPDF が読めていない時も ブラウザ印刷へは落とさない＝b-print の中で止めて字で言う
       （前の「ライブラリが無い時はブラウザ印刷に落ちるのが正しい」は取り消し＝iOS は URL・日付が付き、白紙の2枚目が出て、戻れない）。 */
  function printGate(pages){
    var actives=printEmps('__all');
    /* ★㉔ 月の 金額が 読めない 人が 居たら 刷らせない★（0円の 明細を 渡させない・2026-11-09）＝枚数より 先に 見る */
    if(state.printMode!=='bonus'){ var _yn=yomenaiHito(actives).length; if(_yn) return { enabled:false, pages:pages||0, short:'金額が読めない'+_yn+'名' }; }
    else if(byMiteiHito().length) return { enabled:false, pages:pages||0, short:byMijika(), ji:byJi() };   /* 前月の給与・累計を 読めて いない（YOMI-KARA-2A） */
    else { var _zm=zeiMiteiHito(), _om=keisanOchiHito(); if(_zm.length||_om.length) return { enabled:false, pages:pages||0, short:_om.length?_om.length+'名の計算ができません':_zm.length+'名の源泉が未定', ji:meisaiTomeJi(_zm,_om), dai:_om.length?'計算できない人がいます':ZEI_DAI }; }   /* ★源泉0円の 明細を 渡させない★（MEISAI-MITEI） */
    if(pages>0) return { enabled:true, pages:pages, short:'' };
    if(!actives.length) return { enabled:false, pages:0, short:'対象者なし' };
    var isBonus=(state.printMode==='bonus');
    var cyc=(state.company&&state.company.payCycle)||'monthly';
    // 日払い/週払い・期間分割は【日別の入力】から明細を作る道。入っていないと1枚も出ない
    if(!isBonus && (cyc==='daily'||cyc==='weekly'||shimeSplit())) return { enabled:false, pages:0, short:'日別の入力がありません' };
    return { enabled:false, pages:0, short:'刷る物がありません' };
  }
  // 下絵の枚数を数えて「印刷 / PDF保存」に反映する。★下絵は srcdoc で後から入る★ので
  //   描き直しの度に呼ぶ（fitFrameToPages の中からも呼ぶ＝読み込み後に数え直す）。
  function framePageCount(){
    var f=$('#frame'); if(!f) return 0;
    try{ var idoc=f.contentDocument||(f.contentWindow&&f.contentWindow.document); return idoc?idoc.querySelectorAll('.sheet,.page').length:0; }catch(e){ return 0; }
  }
  function updatePrintBtn(){
    var b=$('#b-print'); if(!b) return;
    var g=printGate(framePageCount());
    b.disabled=!g.enabled;
    b.textContent=g.enabled?'印刷 / PDF保存':('印刷 / PDF保存（'+g.short+'）');
  }
  function printStaleUI(){ var pst=$('#p-stale'); if(pst) pst.innerHTML=((state.printMode||'monthly')==='monthly')?statutoryStaleWarn():(byKaku(null),bonusStaleWarn()+bonusPayDayEmptyWarn()+(byMiteiHito().length?byJiHTML():'')+furiZeiJi(zeiMiteiHito()).map(function(j){ return '<div class="cr-warn" style="margin:8px 0;color:#C0392B">⚠ <b>'+esc(j.who)+'</b> は '+esc(j.ji)+'</div>'; }).join('')); } // 賞与の 紙は 支給月で 見る（2026-11-04 夜）
  /* ★印刷の 人は 紙の 月の 在籍で 選ぶ★（2026-11-06 止め5）＝月次は 対象月（state.month）・賞与は 支給月（bonusYmOf）。
     前は 賞与でも 対象月で 選んだ＝対象月 2026-11・支給 2026-12 で 12月入社の 人の 賞与の 紙・Excel が 出ず、11月退職の 人のが 出た
     （Web明細 publishMeisaiNow・振込・賞与の 画面は 前から 支給月）。印刷・Excel・人の 選び・0枚の 門を この1か所から 読む。 */
  function printYm(){ return (state.printMode==='bonus')?bonusYmOf():state.month; }
  function printEmps(v){ var ym=printYm(); return (v==null||v==='__all')?state.employees.filter(function(e){return isActiveInMonth(e,ym);}):[state.employees[+v]]; }
  function fillPrintEmpSel(){
    var ym=printYm(); var sel=$('#p-emp'); if(!sel) return; sel.innerHTML='<option value="__all">全員</option>'+state.employees.map(function(e,i){return isActiveInMonth(e,ym)?'<option value="'+i+'">'+esc(e.name)+'</option>':'';}).join('');
    /* ★選んだ人を 描き直しで 失わない★（2026-10-25 司さん「画面変えると また戻ってる 他の所も 確認して直せ」）
       前は 描くたびに「全員」へ 戻った＝1人を 選んで 他の 画面へ 行き 戻ると 全員の 明細に なっていた。
       ⇒ 人の id で 覚える（並びが 変わっても 別の人に ならない）。その月に 居ない人なら「全員」にして 覚えを 捨てる（下の else）。 */
    if(state._printEmpId){ var _pi=-1; state.employees.forEach(function(e,i){ if(e.id===state._printEmpId) _pi=i; });
      if(_pi>=0 && sel.querySelector('option[value="'+_pi+'"]')) sel.value=String(_pi);
      else state._printEmpId=null; }   /* ★「全員」に 落ちたら 覚えを 捨てる★＝後で 黙って その人に 戻らない（taiketsu 任意-2） */
  }
  /* ★「Web明細で公開」の 押せる/押せない を 描く★＝月次⇄賞与の 切り替えでも 呼ぶ（2026-11-06 差分 taiketsu 任意1）
     前は renderPrint だけ＝月次の 未確定の 月に 賞与へ 切り替えると「先に今月を確定」のまま 押せず、賞与の Web明細が 出せないように 見えた。 */
  function webPubBtnUI(){ var wp=$('#b-webpub'), g=webPubGate(); if(wp){ wp.disabled=!g.enabled; wp.textContent=g.enabled?'Web明細で公開':('Web明細で公開（'+g.short+'）'); } }
  function renderPrint(){
    $('#p-month').value=state.month;
    $$('.pmode').forEach(function(x){ x.classList.toggle('on', x.dataset.pmode===(state.printMode||'monthly')); });
    updatePrintMonthUI();
    updateDailyLayoutUI();
    /* ★印刷の 画面にも 古い表の 黄警告★（2026-11-04 候補③ taiketsu 止め1）＝日別の 欄は 打っても 描き直さない（下の input）ので
       最後の 日に 翌年の 日付を 打って そのまま 印刷へ 来ると 一度も 見えなかった。賞与の 紙は 支給月で 見る（bonusStaleWarn・2026-11-04 夜）。 */
    printStaleUI();
    fillPrintEmpSel();
    // ★押せない時は理由をボタンの中に（下に小さく置くと読まれない）
    webPubBtnUI();
    renderWebMeisai();
    doPreview();
    updatePrintBtn();   // 下絵が入る前の見た目。読み込み後に fitFrameToPages から数え直す
  }
  /* ★純関数: 振込の対象から「押せるか／なぜ押せないか」を決める。
   *   画面にもライブラリにも触らないので、tests/furikomi-tab.test.mjs が作り物で確かめられる。
   *   ★押せない時は必ず理由を返す＝「押せないボタンだけ置いて黙る」を作らない。 */
  function furikomiGate(transfers, committer, yomi){   /* yomi＝null か { short, ji } */
    var rows=transfers||[];
    var ready=rows.filter(function(t){return t.ready && t.amount>0;});
    var listed=rows.filter(function(t){return t.amount>0;});     // 振込一覧Excelに載る分
    /* ★委託者情報が空なら 押させない★（2026-08-28 実際に動かして見つけた）
       前は ★押せて、押してから 中で止まっていた★。★出来ていない物のボタンを見せるな★。
       ★止める所は lib にも残す★（最後の砦＝Zengin.build の checkCommitter） */
    /* ★ボタンの中の 短い字も lib から もらう★（2026-09-06 実測して 直した）
       前は 下の説明だけ 4通りに 分かれ、★ボタンの中は 4通りとも「委託者情報なし」★だった。
       ⇒ ★10桁 きちんと 入れた人（0000000000）にも「情報なし」＝嘘★／
         委託者名だけ 空の時も「情報なし」＝どこを 直すか 分からない。
       ★短い字を ここで 作らない★＝lib と 食い違わない（正本は Zengin.committerProblem）。 */
    var cp=(typeof Zengin!=='undefined'&&Zengin.committerProblem)?Zengin.committerProblem(committer||{})
      :{ long:(typeof Zengin!=='undefined'&&Zengin.checkCommitter)?Zengin.checkCommitter(committer||{}):'', short:'委託者情報なし' };
    var cm=cp.long;
    /* ★取組日が 出せない時も 押させない★（2026-09-03＝★絵を 開いて 見つけた★）
       賞与の 支給日が 自由文の 時、対象者が 居ると ★ボタンが 押せて 見えていた★
       （押すと 中で 止まる＝★出来ていない物の ボタンを 見せるな★に 反する）。 */
    var noDate=!/^[0-9]{4}$/.test(String(furiMMDDFor(furiMode())||''));
    /* ★振込先の 番号の 字が 違う人が 1人でも 居れば 全銀は 作らない★（2026-11-06 叩きの 止め1）
       ＝その人を 抜いて 作ると、番号を 入れ間違えた 人の 給料が 銀行へ 出す ファイルから 黙って 抜ける（未払い）。
       司さん 2026-10-04「1人でも 払えない人が 居れば 作らずに 止めて 警告」（計算落ちと 同じ 扱い）。 */
    var bangoNg=rows.filter(function(t){return t.amount>0 && !t.keisanOchi && t.bangoNg;});
    /* ★振込先を 途中まで 入れた 人（口座だけ 空・カナが 出せない 等）も 1人でも 居れば 作らない★（2026-11-06 叩きの 止め2・同じ 扱い） */
    var tochuu=rows.filter(function(t){return t.amount>0 && !t.keisanOchi && !t.bangoNg && t.tochuu;});
    /* ★前月の給与・累計を 読めて いない 人が 居る 賞与は 出さない★（YOMI-KARA-2A）＝「対象者なし」と 言わない */
    if(yomi) return { zengin:{ enabled:false, count:ready.length, reason:yomi.ji, short:yomi.short }, xlsx:{ enabled:false, count:listed.length, reason:yomi.ji, short:yomi.short } };
    /* ★源泉が 決まらない 人が 1人でも 居る 賞与は 作らない★（FURI-MITEI・司さん 2026-10-04 原則） */
    var zei=rows.filter(function(t){return t.zeiMitei;});
    if(zei.length){
      var zj=zei.length+'名の 源泉所得税が 決まっていません（決まるまで 振込ファイルは 作りません）', zs=zei.length+'名の源泉が未定';
      return { zengin:{ enabled:false, count:ready.length, reason:zj, short:zs }, xlsx:{ enabled:false, count:listed.length, reason:zj, short:zs } };
    }
    return {
      zengin:{ enabled:ready.length>0 && !cm && !noDate && !bangoNg.length && !tochuu.length, count:ready.length,
        /* ★理由は 手前の物から言う★＝①人がいない ②振込先が無い ③委託者情報が無い。
           （★奥の設定より先に 手前を言う★＝埋める順番を伝える） */
        reason: noDate ? (furiMode()==='bonus' ? '賞与の支給日が 年-月-日 の形ではありません' : 'この月の振込指定日を決められません')
          : bangoNg.length ? (bangoNg.length+'名の 振込先の 番号の 字が 違います（直すまで 全銀ファイルは 作りません）')
          : tochuu.length ? (tochuu.length+'名の 振込先が 途中までしか 入っていません（直すまで 全銀ファイルは 作りません）')
          : (ready.length ? (cm || '') : (listed.length ? '振込先(銀行・支店・口座)が入っていません' : '対象月に振込む人がいません')),
        // ★短い理由＝ボタンの中に入れる用。押せない理由を下まで読ませない。
        short: noDate ? '振込指定日なし' : bangoNg.length ? (bangoNg.length+'名の番号の字が違う') : tochuu.length ? (tochuu.length+'名の振込先が途中') : (ready.length ? (cm ? cp.short : '') : (listed.length ? '振込先なし' : '対象者なし')) },
      xlsx:{ enabled:listed.length>0, count:listed.length,
        reason: listed.length ? '' : '対象月に振込む人がいません',
        short: listed.length ? '' : '対象者なし' }
    };
  }
  // ── 総合振込データ(全銀ファイル + 振込一覧Excel) ──
  /* ★賞与も 振込に 出す★（2026-09-03 指示役の裁定＝甲）
     ＝★同じ道を 使う★（人の 絞り方と 口座の 見方は 月次と 同じ／金額と 対象月だけ 差し替える）。
     ★新しい 仕組みを 作らない★＝ready の 決め方も 全銀の 組み立ても そのまま。 */
  function furiMode(){ return (state.printMode==='bonus') ? 'bonus' : 'monthly'; }
  /* ★退職の 印（retired）が 在る 人を 振込に どう 扱うか★（2026-10-23 司さん「退職の 人が 振込から 黙って 落ちるのは 直さなダメ」・taiketsu 4回）
     'ireru'＝入れる／'tomeru'＝名指しで 止める（ファイルを 作らない）／'hazusu'＝入れない／null＝退職の 印が 無い（今まで 通り）
     ・在籍の 期間（入社日〜退職日）の 外 … 入れない（zaiseki.js が 読めない 時も 退職日の 後は 入れない）
     ・退職日が 在る 人 … 在籍の 人と 同じく 確定に 関係なく 入れる（入力・印刷・明細と 揃う）
         但し「退職にする」を 押した 月の 後なのに 退職日が 先の まま … どちらが 本当か 決められない＝名指しで 止める
     ・「退職にする」だけ（退職日 無し）… 確認の 字が「給与計算・印刷の 対象から 外れます」＝その月を 確定した 時だけ・押した 月まで 入れる
     ・賞与（退職日が 在る 人に 金額）… ★司さんの 決め 2026-10-23「案3」★＝賞与の 支給日に 在籍して いれば（退職日 ≧ 支給日）在籍の 人と 同じく 入れる／
         支給日より 前に 辞めた 人は 名指しで 止める／支給日 か 退職日が 年-月-日 で 読めない 時も 止める（黙って 払わない） */
  function taishokuKubun(e, ym, bonus){
    if(!e) return null;
    /* ★賞与は「退職にする」を 押していなくても 退職日が 支給月に 在れば 同じく 支給日で 決める★（taiketsu 10-23 止め1）
       退職日は 従業員の 欄で ボタンと 別に 入れられる＝案3は「退職日の 在る 人」の 決め。月次は 今の まま。 */
    if(!e.retired && !(bonus && String(e.taishokuYmd||'').slice(0,7)===ym)) return null;
    if(!isActiveInMonth(Object.assign({},e,{retired:false}),ym)) return 'hazusu';
    var t7=String(e.taishokuYmd||'').slice(0,7), r7=String(e.retiredYmd||'').slice(0,7);
    /* ★削除した 人は「退職にする」の 古い 月を 見ない★＝削除の 門が 退職日・退職月の 確定・払う日を 確かめて 通している。
       前に 押して「復帰させる」で 戻した 月が 残ると、作り直しの 振込が 止まり、一覧にも 居ないので 直せなかった（taiketsu 10-23） */
    if(e.kesita) r7='';
    if(t7 && ym>t7) return 'hazusu';
    /* 「退職にする」だけ（退職日 無し）＝確認の 字の 通り 給与計算の 対象の 外。賞与も 外す（賞与の 入力にも 札が 出ない＝残った 金額を 消せない・taiketsu 10-23） */
    if(!t7){ if(bonus) return 'hazusu'; if(r7 && ym>r7) return 'hazusu'; }
    else {
      if(bonus){
        if(!shoyoAru(e)) return 'hazusu';
        /* ★「退職にする」を 押した 月の 後なのに 退職日が 先＝どちらが 本当か 決められない＝名指しで 止める（月次と 同じ）★
           （司さんの 決め 2026-10-24・本番前 taiketsu S1＝退職日が 書き違いなら 辞めた 人に 賞与が 出る） */
        if(e.retired && r7 && ym>r7) return 'tomeru';
        var pd=String((state.bonus&&state.bonus.payDay)||'').trim(), td=String(e.taishokuYmd||'').trim(), YMD=/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
        if(!YMD.test(pd) || !YMD.test(td)) return 'tomeru';
        /* 支給日が 支給月と 違う 月＝前の 回の 日付が 残っている＝その 日付で 払うと 違う（taiketsu 10-23 止め2） */
        if(pd.slice(0,7)!==ym) return 'tomeru';
        return (td>=pd) ? 'ireru' : 'tomeru';
      }
      return (r7 && ym>r7) ? 'tomeru' : 'ireru';
    }
    return (state.confirmed && state.confirmed[ym] && state.confirmed[ym][e.id]) ? 'ireru' : 'hazusu';
  }
  function taishokuTomeruHito(mode){
    mode = mode || furiMode();
    var bonus=(mode==='bonus'), ym=bonus?bonusYmOf():state.month;
    return state.employees.filter(function(e){ return taishokuKubun(e,ym,bonus)==='tomeru'; });
  }
  function buildTransfers(mode){
    mode = mode || furiMode();
    var bonus = (mode==='bonus');
    var ym = bonus ? bonusYmOf() : state.month;
    return state.employees.filter(function(e){
      /* ★その月の 給与を 確定した 人は、退職でも 削除でも 必ず 振込に 入れる★（2026-10-23 司さん「直さなダメ」）
         ＝前は 退職の 印（retired）で 外していたので、払う日より 前に「退職にする」を 押すと・削除した 人を 払う日の 後に
           作り直すと、★確定した 給与が 振込から 黙って 落ちた★。確定＝その月に 払う 給与が 在る。
         「退職にする」は 退職日を 入れないので 在籍の 判定（isActiveInMonth）でも 先に 落ちる＝確定を 先に 見る。
         ★賞与★＝確定が 無いので 支給日で 決める（司さんの 決め 2026-10-23 案3・taishokuKubun の 賞与の 枝）。 */
      /* ★越えるのは 退職の 印だけ★＝在籍の 期間（入社日〜退職日・ボタンで 退職に した 月）の 外の 確定は 今まで 通り 入れない（taiketsu 10-23＝期間の 外の 確定で 満額が 出た） */
      var tk=taishokuKubun(e,ym,bonus); if(tk==='ireru') return true; if(tk) return false;
      if(!isActiveInMonth(e,ym) || e.retired) return false;
      /* ★賞与は「賞与を もらう人」だけ★（金額が 入っていない人は 振込に 出さない） */
      return bonus ? shoyoAru(e) : true;
    }).map(function(e){
      /* ★計算が 転んだ人を 黙って 落とさない★（2026-10-03・⑧a）
         ＝前は `catch(_){}` で net=0 に し、呼ぶ側が amount>0 で 絞る＝★compute が 転んだ人が
         振込の 画面からも ファイルからも 黙って 消えて いた＝その人だけ 未払いの まま 銀行へ★。
         ⇒ 転んだ事を 旗(keisanOchi)で 持ち回り、呼ぶ側が「◯名は 計算できなかったので 入れていません」と 出す。 */
      /* ★賞与で 計算部品(ShoyoZei)が 無い(szMissing)時は 計算落ち扱い＝振込ファイルを 作らせない★（2026-10-08 (a)2）
         ＝lib欠落だと 社保0・源泉0の フル総支給が 止まらず 銀行へ出得る（taiketsu実測）ので keisanOchi に倒す。
         既存の furiKeisanOchiKaku が「作らず 止めて警告」する（司さん 2026-10-04 原則）。
         ★源泉が 未定(taxMitei)の 人も 同じ★（FURI-MITEI 2027-01-02）＝前月の給与が 無い 人が 源泉0円の まま 銀行へ 出て いた。訳は zeiMitei で 持ち回る。 */
      var net=0, keisanOchi=false, yomiMi=false, zeiMitei=''; try{ if(bonus){ var _cb=computeBonus(e); net=_cb.net; yomiMi=_cb.yomiMitei; if(_cb.szMissing||yomiMi) keisanOchi=true;
        if(!yomiMi && (zeiMitei=zeiWake(e,_cb))) keisanOchi=true; } else { net=compute(e).net; } }catch(_){ keisanOchi=true; }
      /* ★㉔（2026-11-09）★ 月の 金額が 読めない 人・差引が 数で ない（Infinity/NaN）人も 計算落ち＝作らず 名指し（司さん 10-04 原則） */
      var yomenai=!bonus && yomenaiOf(e).length>0;
      if(yomenai || !isFinite(net)) keisanOchi=true;
      /* ★受取人名が 銀行に出せる字になるか まで見る★（2026-08-28 実際に動かして見つけた）
         カナが空だと ★漢字の氏名で代わりを埋めていた★ので、全銀に直す時に
         ★全部スペース＝名前の無い振込★になっていた。★出せない物は ready にしない★。 */
      var kana=(typeof Zengin!=='undefined'&&Zengin.toHankaku)?Zengin.toHankaku(e.furiKana||e.name):String(e.furiKana||'');
      /* ★番号の 字も lib の 1か所（Zengin.bangoProblem）で 見る★（2026-11-06）＝前は「空でない」だけ 見て ready＝
         全角の 番号は 銀行 0000 で 書き出し、口座「765-4321」は 押してから 中で 止まった。空は 下の「未入力」の 案内のまま、
         入れてあるのに 字が 違う 人は bangoNg に 理由を 持たせて 名指しで 出す（renderFuri）。 */
      var bp=(typeof Zengin!=='undefined'&&Zengin.bangoProblem)?Zengin.bangoProblem({ bankNo:e.furiBankNo, branchNo:e.furiBranchNo, account:e.furiAccount }):{ long:'', short:'', kara:false };
      var ready=!!(String(e.furiBankNo||'').trim() && String(e.furiBranchNo||'').trim() && String(e.furiAccount||'').trim() && !bp.long && String(kana).trim() && net>0 && !keisanOchi);
      /* ★振込先を 途中まで 入れた 人＝入れ間違い★（2026-11-06 ac2d5ce/92b730e の 叩きの 止め2・司さん 10-04「1人でも 払えない人が 居れば 作らずに 止めて 警告」）
         ＝銀行・支店・口座の どれかは 入れてあるのに 残りが 空、または 番号は 揃っているのに 受取人名が 銀行の 字に ならない（漢字の 氏名だけ）。
         前は「未入力」の 道に 落ちて その人を 抜いた ファイルが 出来た（カナ抜けは「未入力」と 嘘も 言った）。
         ★3つとも 空の 人は ここに 入れない★（現金払いかも＝お金の 出方の 決め＝司さんに 訊く・今まで 通り「未入力」の 案内）。 */
      var hasBango=!!(String(e.furiBankNo||'').trim() || String(e.furiBranchNo||'').trim() || String(e.furiAccount||'').trim());
      var kara=[]; if(!String(e.furiBankNo||'').trim()) kara.push('銀行コード'); if(!String(e.furiBranchNo||'').trim()) kara.push('支店コード'); if(!String(e.furiAccount||'').trim()) kara.push('口座番号');
      if(!String(kana).trim()) kara.push('受取人名(半角ｶﾅ)');
      var bangoNg=(bp.long&&!bp.kara)?bp.short:'';
      var tochuu=(hasBango && !bangoNg && kara.length && net>0 && !keisanOchi)?(kara.join('・')+'が空'):'';
      return { emp:e, name:(e.furiKana||e.name), kanaOk:!!String(kana).trim(), bankNo:e.furiBankNo, bankName:e.furiBankName, branchNo:e.furiBranchNo, branchName:e.furiBranchName, yokin:e.furiYokin, account:e.furiAccount, amount:net, ready:ready, keisanOchi:keisanOchi, yomiMitei:yomiMi, zeiMitei:zeiMitei, bangoNg:bangoNg, tochuu:tochuu };
    });
  }
  /* ── 「銀行に取り込めなかった時」の中身（普段は閉じている） ────────────────
     ★選べる中身(銀行の表・改行の種類)は lib(Zengin) から取る＝面とlibで二重に持たない。
     ★見せ方(言い方と並び順)だけ面が決める。 */
  var FURI_NL_LABEL={ CRLF:'CR+LF', NONE:'改行なし', LF:'LF', CR:'CR' };
  var furiFoldOpen=false;   // 開いているか（保存しない＝次に開いた時はまた閉じている）
  // 銀行の選択肢。★確認済みと未確認を【選ぶ前に】群で分ける（選んで初めて分かる、にしない）★
  function furiBankOptions(cur){
    var list=(typeof Zengin!=='undefined'&&Zengin.BANKS)?Zengin.BANKS:[];
    var sel=String(cur||'');
    function opts(arr){ return arr.map(function(b){ return '<option value="'+attr(b.key)+'"'+(b.key===sel?' selected':'')+'>'+esc(b.name)+'</option>'; }).join(''); }
    var ok=list.filter(function(b){return b.confirmed;}), ng=list.filter(function(b){return !b.confirmed;});
    return '<option value=""'+(sel?'':' selected')+'>選んでいません（CR+LFで作ります）</option>'   /* ★字は 削らない★（選ぶ前に 分かる・integration の 守り）。280px は 上に 重ねた 札（.sel-wrap）で 折り返して 見せる（12-08 MIKIRE） */
      +(ok.length?'<optgroup label="確認済み（公式仕様で確かめた）">'+opts(ok)+'</optgroup>':'')
      +(ng.length?'<optgroup label="未確認（公式仕様に記載なし）">'+opts(ng)+'</optgroup>':'')
      +'<option value="__other"'+(sel==='__other'?' selected':'')+'>その他の銀行（一覧にない）</option>';
  }
  /* ★選ぶ欄の 字を 折り返して 見せる 札（.sel-wrap > .sel-show）★（12-08 MIKIRE taiketsu）
     選ぶ欄（select）は 字を 折れない＝280px で「選んでいません（CR+LFで作ります）」が 切れる。字は 削れない（選ぶ前に 分かる）。
     ⇒ 細い時（〜340px・css）だけ 選ぶ欄を 透明にして 札の 上に 重ね、札に 選んだ 字を 写す（押すと 今まで通り 選ぶ欄が 開く）。 */
  function selShowSync(root){ Array.prototype.forEach.call((root||document).querySelectorAll('.sel-wrap'),function(w){ var s=w.querySelector('select'), t=w.querySelector('.sel-show'); if(s&&t){ var o=s.options[s.selectedIndex]; t.textContent=o?o.text:''; } }); }
  // 選んだ銀行についての1行。★未確認は「未確認」と正直に出し、改行は動かさない★
  function furiBankNote(cur){
    var b=(typeof Zengin!=='undefined'&&Zengin.bankOf)?Zengin.bankOf(cur):null;
    if(!b) return String(cur||'')==='__other'
      ? '一覧にない銀行は CR+LF で作ります（多数派）。取り込めなかった時だけ、下の「行の終わり」を変えてください。' : '';
    if(!b.confirmed) return esc(b.name)+' は公式仕様に改行の記載が見つかりませんでした（<b>未確認</b>）。まず CR+LF で試してください。';
    var nl=FURI_NL_LABEL[Zengin.newlineKey(b.newline)]||b.newline;
    /* ★出典は別の行に置いて、指で押せる大きさにする（22×16pxでは押せない＝実測）。
       ★ホーム画面アプリで同じ窓に開くと戻れなくなるので target="_blank" は必須。 */
    return esc(b.name)+' は <b>'+esc(nl)+'</b>（公式仕様書で確認済み）'
      +(b.source?'<br><a href="'+attr(b.source)+'" target="_blank" rel="noopener" style="display:inline-block;padding:8px 2px;min-height:24px">公式の仕様書を見る ↗</a>':'');
  }
  // 行の終わり。既定=「銀行に合わせる」＝銀行を選んでいなければ CR+LF。★選択肢は減らさない★
  function furiNewlineOptions(cur){
    var has=(typeof Zengin!=='undefined'&&Zengin.NEWLINES)?Zengin.NEWLINES:null;
    var keys=has?['CRLF','NONE','LF','CR'].filter(function(k){return has[k]!=null;}):['CRLF'];
    var v=String(cur==null?'':cur).toUpperCase();
    var auto=(!v||v==='AUTO');
    return '<option value=""'+(auto?' selected':'')+'>銀行に合わせる（既定）</option>'
      +keys.map(function(k){ return '<option value="'+k+'"'+((!auto&&Zengin.newlineKey(v)===k)?' selected':'')+'>'+esc(FURI_NL_LABEL[k]||k)+'</option>'; }).join('');
  }
  /* ★振込指定日＝その月の支給日★（2026-08-27 指示役 D）
     ─────────────────────────────────────────────────────
     前は ★会社の設定に置いた 日付の欄が1つだけ★で、対象月を変えても そのままだった。
     ⇒ ★空なら 全銀の取組日が 0000★／★先月のままなら 先月の日付が銀行へ行く★（実測）。
     いまは ★聞かずに 当てて、根拠を見せて、違う時だけ その月だけ直させる★。
     ・当てる … lib/payroll-monthly.js furikomiDateObj（支給日→銀行が休みなら寄せる）
     ・寄せ方 … 会社の設定 paydayShift（法律で決まっていない＝焼き付けない・既定は前の営業日）
     ・その月だけの直し … company.furiDateBy['YYYY-MM']（★翌月に持ち越さない★） */
  function furiOverrideOf(ym){
    var c=state.company||{}; var by=c.furiDateBy||{};
    var v=by[ym||state.month];
    /* ★昔の1個の日付（furiDate）を 黙って捨てない★＝その月の初期値として1回だけ拾う */
    if(!v && c.furiDate && /^\d{4}-\d{2}-\d{2}$/.test(c.furiDate) && c.furiDate.slice(0,7)===(ym||state.month)) v=c.furiDate;
    return (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) ? v : '';
  }
  /* ★この月の振込指定日★（決めた物 or 当てた物）。出せない時は null＝呼んだ側が止める */
  function furiDateOf(ym){
    var m=ym||state.month;
    var ov=furiOverrideOf(m);
    if(ov) return { ymd:ov, by:'決めた', moved:0, reason:'' };
    var o=PM().furikomiDateObj({month:m,company:state.company});
    if(!o) return null;
    var p=function(n){return (n<10?'0':'')+n;};
    return { ymd:o.y+'-'+p(o.m)+'-'+p(o.d), by:'当てた', moved:o.moved, reason:o.reason, shift:o.shift };
  }
  function furiMMDD(ym){ var d=furiDateOf(ym); return d?d.ymd.slice(5,7)+d.ymd.slice(8,10):''; }
  /* ★モード別の 取組日★＝月次は 会社の 支給日から／賞与は ★賞与の 支給日★から（読めた時だけ）。
     ★門番は D-1 と 同じ考え★＝読めなければ 空＝★1バイトも 作らない★。 */
  function furiMMDDFor(mode){
    if(mode==='bonus') return PM().bonusMMDD({ bonus:state.bonus, company:state.company });
    return furiMMDD(state.month);
  }
  /* ★全銀の 種別コード★（一次情報 2026-09-03＝21:総合／11:給与／12:賞与・★22は 無い★）
     ★どちらの 契約かは 会社ごと★＝設定から。★既定は 総合振込（21）＝今のまま★。 */
  function furiShubetsuFor(mode){
    var keiyaku=String((state.company&&state.company.furiKeiyaku)||'sogo');
    if(keiyaku!=='kyuyo') return '21';                 /* 総合振込＝月次も 賞与も 21 */
    return (mode==='bonus') ? '12' : '11';             /* 給与振込の 契約＝給与11／賞与12 */
  }
  /* ★賞与の 振込指定日の 箱★（2026-09-03）＝★D-1 と 同じ 見え方★に 揃える。
     賞与の 支給日は ★自由文★なので、★日付として 読めた時だけ★ 使う。
     ★元の 文字は 1文字も 消さない★（画面にも そのまま 出す）。 */
  function furiDateBoxBonus(){
    var b=state.bonus||{}, raw=String(b.payDay||'').trim();
    var o=PM().bonusDateObj({ bonus:b, company:state.company });
    var w=['日','月','火','水','木','金','土'];
    if(!o){
      return '<div class="frow"><div class="flabel">振込指定日<span class="hint2">賞与</span></div>'
        +'<div class="cr-warn" style="margin:0">賞与の振込指定日を決められませんでした。'
        +(raw?('いま入っているのは「'+esc(raw)+'」です。'):'賞与の「支給日」が空です。')
        +'銀行に送るには <b>2026-12-10</b> の形（年-月-日）が要ります。'
        +'<div style="margin-top:6px"><b class="mw-fix" data-fix-bonus-payday>賞与の 支給日を 入れる ▸</b></div></div></div>';
    }
    var p2=function(n){return (n<10?'0':'')+n;};
    var dt=new Date(o.y,o.m-1,o.d);
    var head=o.y+'年'+o.m+'月'+o.d+'日（'+w[dt.getDay()]+'）';
    var why='賞与の支給日「'+esc(raw)+'」から出しました。'
      +(o.moved?(esc(o.reason)+'で銀行が休みなので '+(o.shift==='next'?'次':'前')+'の営業日にしています。'):'');
    return '<div class="frow"><div class="flabel">振込指定日<span class="hint2">賞与</span></div>'
      +'<div><div class="bx-val" style="font-weight:700;white-space:nowrap;font-size:16px">'+esc(head)+'</div>'
      +'<p class="hint" style="margin:2px 0 6px">'+why+'</p></div></div>';
  }
  function furiDateBox(){
    var c=state.company||{};
    var mode=furiMode();
    if(mode==='bonus'){ return furiDateBoxBonus(); }
    var d=furiDateOf(state.month);
    var w=['日','月','火','水','木','金','土'];
    if(!d){
      /* ★丙（2026-09-03 指示役の裁定）＝★聞く★★
         文で「入れてください」と 言うだけだと ★人が 自分で 探す★。
         穴①で 作った ★押せる案内★と 同じ形に して、★支給日の 入れる所★まで 連れて行く。
         （★出るのを 止めない／当てずっぽうの 日付は 出さない★＝銀行へ 行く データだから） */
      return '<div class="frow"><div class="flabel">振込指定日</div>'
        +'<div class="cr-warn" style="margin:0">この月の振込指定日を決められませんでした。'
        +'会社の「支給日」が 空か、数字として 読めません（全角の数字は 読めません）。'
        +'<div style="margin-top:6px"><b class="mw-fix" data-fix-payday>会社の 支給日を 入れる ▸</b></div></div></div>';
    }
    var dt=new Date(Number(d.ymd.slice(0,4)),Number(d.ymd.slice(5,7))-1,Number(d.ymd.slice(8,10)));
    var head=d.ymd.slice(0,4)+'年'+Number(d.ymd.slice(5,7))+'月'+Number(d.ymd.slice(8,10))+'日（'+w[dt.getDay()]+'）';
    var why;
    if(d.by==='決めた'){ why='この月だけ 手で決めた日です。'; }
    else if(d.moved){ why='会社の決まり「毎月'+esc(String(c.paydayDay||''))+'日・'
      +((c.paydayRel||'next')==='next'?'翌月':'当月')+'払い」から出しました。'
      +esc(d.reason)+'で銀行が休みなので '+(d.shift==='next'?'次':'前')+'の営業日にしています。'; }
    else { why='会社の決まり「毎月'+esc(String(c.paydayDay||''))+'日・'
      +((c.paydayRel||'next')==='next'?'翌月':'当月')+'払い」から出しました。'; }
    var sh=(c.paydayShift==='next')?'next':'prev';
    return '<div class="frow"><div class="flabel">振込指定日<span class="hint2">'+esc(state.month)+'</span></div>'
      +'<div><div class="bx-val" id="furi-date-view" style="font-weight:700;white-space:nowrap;font-size:16px">'+esc(head)+'</div>'
      +'<p class="hint" id="furi-date-why" style="margin:2px 0 6px">'+why+'</p>'
      +'<div class="frow2" style="margin:0">'
        /* ★空欄を並べて 人に埋めさせない★（指示役 2026-08-27）
           空の「年/月/日」だけだと ★何を入れる所か／入れないとどうなるか★ が分からない。
           ⇒ ★見出しで「別の日にする」と言い★、★入れなかった時にどうなるかを その場に書く★。 */
        +'<div class="frow"><div class="flabel">この月だけ 別の日にする</div>'
          +'<input class="finput" type="date" id="furi-date-ovr" value="'+attr(furiOverrideOf(state.month))+'">'
          +'<p class="hint" style="margin:2px 0 0">入れなければ 上の '+esc(head)+' で出します。</p></div>'
        +'<div class="frow"><div class="flabel">支給日が銀行の休みの時</div>'
          +'<select class="finput" data-fc="paydayShift">'
          +'<option value="prev"'+(sh==='prev'?' selected':'')+'>前の営業日</option>'
          +'<option value="next"'+(sh==='next'?' selected':'')+'>次の営業日</option>'
          +'</select></div>'
      +'</div></div></div>';
  }
  function renderFuri(){
    var box=$('#furi-box'); if(!box) return; var bonusF=furiMode()==='bonus'; if(bonusF) byKaku('furi');
    /* ★賞与も 作れるように した★（2026-09-03 裁定＝甲）＝前は ここで「月次給与で作成します」と 断っていた */
    var c=state.company, tr=buildTransfers();
    var ready=tr.filter(function(t){return t.ready;}), notReady=tr.filter(function(t){return !t.ready && t.amount>0 && !t.keisanOchi && !t.bangoNg && !t.tochuu;});
    var tochuu=tr.filter(function(t){return !t.ready && t.amount>0 && !t.keisanOchi && !t.bangoNg && t.tochuu;});   /* ★途中まで 入れた 人＝「未入力」と 言わず 何が 空かで 名指し・直すまで 作らない★（2026-11-06 止め2） */
    var bangoNg=tr.filter(function(t){return !t.ready && t.amount>0 && !t.keisanOchi && t.bangoNg;});   /* ★入れてあるのに 番号の 字が 違う 人＝「未入力」と 言わず 理由で 名指し★（2026-11-06） */
    var keisanOchi=tr.filter(function(t){return t.keisanOchi && !t.yomiMitei && !t.zeiMitei;});   /* ★計算が転んだ人＝黙って落とさない（⑧a）★ */
    var taiTomeru=taishokuTomeruHito();   /* ★退職の 扱いが 決められない 人＝名指しで 出す★ */
    function fi(k,ph,extra){ return '<input class="finput" data-fc="'+k+'" value="'+attr(c[k])+'" placeholder="'+ph+'" '+(extra||'')+'>'; }
    /* ★銀行との 契約を 聞く★（2026-09-03 指示役の裁定＝甲’）
       全銀の 種別コードは ★21：総合振込／11：給与振込／12：賞与振込★（一次情報・PDF 2本で 確認）。
       ★どちらの 契約かは 会社ごと★＝アプリが 決められない ⇒★聞く（既定は 今のまま＝総合振込）★。
       ★専門用語を そのまま 出さない★＝「種別コード」ではなく「銀行とは どちらの 契約ですか？」。
       ★71/72 も 規定には 在るが 使わない★＝SMBC の 資料は 11/12 しか 書いていない＝★広く 通る方★。 */
    var keiyakuNow=String((c.furiKeiyaku||'sogo'));
    var keiyaku='<div class="sec-lb" style="margin-top:0">銀行とは どちらの 契約ですか？</div>'
      /* ★選ぶ欄（select）を やめて 縦に 並ぶ 丸★（12-08 MIKIRE taiketsu S1）＝選ぶ欄は 字を 折れず 280px で「給与振込・賞与振込の契約をしている」が 切れる／
       縮めると「どの 契約か」が 読めず 種別 11/12 と 21 を 取り違える（銀行に 弾かれ 払いが 遅れる）。★字は 1字も 削らない★ */
      +'<div class="frow"><div class="rad-col" role="radiogroup" aria-label="銀行とは どちらの 契約ですか？">'
      +'<label class="rad"><input type="radio" name="furiKeiyaku" data-fc="furiKeiyaku" value="sogo"'+(keiyakuNow!=='kyuyo'?' checked':'')+'><span>総合振込（ふつうはこちら）</span></label>'
      +'<label class="rad"><input type="radio" name="furiKeiyaku" data-fc="furiKeiyaku" value="kyuyo"'+(keiyakuNow==='kyuyo'?' checked':'')+'><span>給与振込・賞与振込の契約をしている</span></label>'
      +'</div>'+'</div>';
    var committer=keiyaku+'<div class="sec-lb" style="margin-top:0">委託者情報（自社・銀行から通知される値）</div>'
      +'<div class="frow2"><div class="frow"><div class="flabel">委託者コード<span class="hint2">10桁</span></div>'+fi('furiCode','0000000000','inputmode="numeric" maxlength="10"')+'</div>'
        +'<div class="frow"><div class="flabel">委託者名（半角ｶﾅ）</div>'+fi('furiName','ｶ)ｾﾞﾛｱｸﾄ','maxlength="40"')+'</div></div>'
      +'<div class="frow2"><div class="frow"><div class="flabel">自社 銀行名</div>'+fi('furiBankName','ﾐｽﾞﾎ')+'</div>'
        +'<div class="frow"><div class="flabel">銀行コード<span class="hint2">4桁</span></div>'+fi('furiBankNo','0001','inputmode="numeric" maxlength="4"')+'</div></div>'
      +'<div class="frow2"><div class="frow"><div class="flabel">支店名</div>'+fi('furiBranchName','ﾎﾝﾃﾝ')+'</div>'
        +'<div class="frow"><div class="flabel">支店コード<span class="hint2">3桁</span></div>'+fi('furiBranchNo','001','inputmode="numeric" maxlength="3"')+'</div></div>'
      +'<div class="frow2"><div class="frow"><div class="flabel">科目</div><select class="finput" data-fc="furiYokin"><option'+((c.furiYokin==='普通'||!c.furiYokin)?' selected':'')+'>普通</option><option'+(c.furiYokin==='当座'?' selected':'')+'>当座</option></select></div>'
        +'<div class="frow"><div class="flabel">口座番号<span class="hint2">7桁</span></div>'+fi('furiAccount','1234567','inputmode="numeric" maxlength="7"')+'</div></div>'
      +furiDateBox();
    /* ★手前が空なら、奥の設定より先に「まずここを埋めて」と言う（埋める順番を伝える）。 */
    var needBasics=!(String(c.furiCode||'').trim() && String(c.furiBankNo||'').trim()
      && String(c.furiBranchNo||'').trim() && String(c.furiAccount||'').trim());
    var lead=needBasics?'<div class="cr-warn" style="margin:0 0 10px">まず下の「委託者情報」を埋めてください。銀行から通知されている値です。</div>':'';
    /* ★賞与の 時は 賞与だと 書く★（2026-09-03）＝前は 賞与でも「2026-09・差引支給額」と 月次の 見出しだった
       （★どの お金を 送るのか 読んだ人に 分からない★）。 */
    var listHTML='<div class="sec-lb">振込対象（'
      +esc(furiMode()==='bonus' ? (bonusYmOf()+'・賞与の 差引支給額') : (state.month+'・差引支給額'))+'）</div>';
    /* ★退職の 扱いが 決められない 人は 一覧が 空でも 名指しで 出す★（止める 人しか 居ない 時に「金額を 入れた 人が いません」と 事実と 違う 事を 言っていた・taiketsu 10-23） */
    if(taiTomeru.length){
      var ttn=taiTomeru.map(function(e){ return esc(e.name||'（名前なし）'); });
      var ttwho=ttn.length<=3?ttn.join('・'):(ttn.slice(0,3).join('・')+'ほか'+(ttn.length-3)+'名');
      listHTML+='<div class="cr-warn" style="margin:0 0 8px;color:#C0392B">⚠ <b>'+ttwho+'</b> は 退職の 扱いが 決められないので 振込に 入れていません（'+(furiMode()==='bonus'?'賞与の 支給日より 前に 退職した 人（または 支給日・退職日が 年-月-日 で 読めない／支給日が 支給月と 違う 月）に 賞与の 金額が 入っています。支給日に 在籍して いれば 振込に 入ります。日付を 直すか、払わない 時は 賞与額と 追加の支給項目を 空に すると 振込と 賞与支払届から 外れます（「賞与を確定」の 前なら 年末調整・賃金台帳からも）。「退職にする」を 押した 月が 支給月より 前なのに 退職日が 後の 人は、退職日か「復帰させる」→「退職にする」で 合わせれば':'「退職にする」を 押した 月と 退職日が 合いません。退職日が 正しければ 退職日の 月を 開いて「復帰させる」→「退職にする」を 押し直す、間違いなら 退職日を 直せば')+' 作れます）</div>';
    }
    if(!tr.length){ listHTML+='<p class="hint" style="margin:0">'
      +(taiTomeru.length ? 'ほかに 振込に 入る 人は いません。' : (furiMode()==='bonus' ? '賞与の金額を入れた人がいません（「入力 ▸ 賞与」で入れてください）。' : '対象月に在籍する従業員がいません。'))
      +'</p>'; }
    else {
      listHTML+='<div style="font-size:12.5px">'+ready.map(function(t){ return '<div class="dl"><span>'+esc(t.emp.name)+'（'+esc(t.bankName||'')+' '+esc(t.branchName||'')+' '+esc(t.account||'')+'）</span><span class="v">'+yen(t.amount)+'</span></div>'; }).join('')+'</div>';
      /* ★1行に縮める（どこを直せばいいかだけ）。3人以上は「ほか○名」。 */
      if(notReady.length){
        /* ★場所を 書くだけでは 辿り着けない★（2026-09-07 司さん「やって」＝渡す前の 気になり所②）
           振込先は ★入口から 4回 開く★所に 在る
           （設定 ▸ 従業員マスタ → カード → 詳細設定 → 通勤・手当・振込・控除）。
           ★私自身が 2回 見つけられなかった★＝初めての人は まず 詰まる。
           ⇒★押せる案内に する★＝県が未選択の時と ★同じ仕組み(data-fix-emp-id)を 借りる★
             （2つ目の 仕組みを 作らない）。開く所まで 連れて行くのは
             data-fix-sub＝その 小見出しも 開く印。 */
        var nm=notReady.map(function(t){
          return '<b class="mw-fix" data-fix-emp-id="'+attr(t.emp.id)+'" data-fix-sub="teate">'+esc(t.emp.name)+' ▸</b>'; });
        var who=nm.length<=2?nm.join('・'):(nm[0]+'<b class="mw-fix" data-fix-emp-id="'+attr(notReady[1].emp.id)+'" data-fix-sub="teate">ほか'+(nm.length-1)+'名 ▸</b>');
        listHTML+='<div class="cr-warn" style="margin:8px 0 0">⚠ '+who+' は振込先が未入力（押すと その欄を 開きます）</div>';
      }
      if(bangoNg.length){
        /* ★番号の 字が 違う 人★＝入れない（銀行へ 違う 番号を 出さない）＋人ごとに 理由（lib の 短い字）＋押すと その欄へ（未入力と 同じ 仕組み） */
        var bnm=bangoNg.map(function(t){
          return '<b class="mw-fix" data-fix-emp-id="'+attr(t.emp.id)+'" data-fix-sub="teate">'+esc(t.emp.name)+'（'+esc(t.bangoNg)+'）▸</b>'; });
        listHTML+='<div class="cr-warn" style="margin:8px 0 0">⚠ '+bnm.join('・')+' は振込先の番号の字が違うので、直すまで 全銀ファイルは 作りません（銀行4桁・支店3桁・口座7桁の数字）</div>';
      }
      if(tochuu.length){
        var tnm=tochuu.map(function(t){
          return '<b class="mw-fix" data-fix-emp-id="'+attr(t.emp.id)+'" data-fix-sub="teate">'+esc(t.emp.name)+'（'+esc(t.tochuu)+'）▸</b>'; });
        listHTML+='<div class="cr-warn" style="margin:8px 0 0">⚠ '+tnm.join('・')+' は振込先が 途中までしか 入っていないので、直すまで 全銀ファイルは 作りません</div>';
      }
      /* ★計算が 転んだ人を 名指しで 出す（黙って ファイルから 落とさない・⑧a）★
         ＝compute/computeBonus が 転ぶと 金額0＝ファイルの amount>0 絞りで 消える＝未払いの まま 銀行へ、を 防ぐ。 */
      if(keisanOchi.length){
        var konm=keisanOchi.map(function(t){ return esc(t.emp.name); });
        var kowho=konm.length<=3?konm.join('・'):(konm.slice(0,3).join('・')+'ほか'+(konm.length-3)+'名');
        listHTML+='<div class="cr-warn" style="margin:8px 0 0;color:#C0392B">⚠ <b>'+kowho+'</b> は 計算できなかったので 振込に入れていません（給与の入力を 見直してから もう一度）</div>';
      }
      furiZeiJi(tr).forEach(function(j){ listHTML+='<div class="cr-warn" style="margin:8px 0 0;color:#C0392B">⚠ <b>'+esc(j.who)+'</b> は '+esc(j.ji)+'</div>'; });
    }
    var total=ready.reduce(function(a,t){return a+t.amount;},0);
    /* ★押せるかは furikomiGate が決める。押せない理由は【ボタンの中】に出す。
       （下に小さく置くと読まれない。横に置くと幅360で折り返してボタンが崩れる＝実測） */
    var gate=furikomiGate(tr, { code:c.furiCode, name:c.furiName, bankNo:c.furiBankNo, branchNo:c.furiBranchNo, account:c.furiAccount }, (bonusF&&byMiteiHito().length)?{ short:byMijika(), ji:byJi() }:null);   /* ★自社の 番号も 門へ（2026-11-06＝空・字違いの 見出しを 押させない・downloadZengin の committer と 同じ 欄）★ */
    var btns='<div class="btn-row" style="margin-top:10px;align-items:center">'
      +'<button class="btn-primary" id="b-zengin"'+(gate.zengin.enabled?'':' disabled')+'>全銀ファイル（'
        +(gate.zengin.enabled?(gate.zengin.count+'件 '+yen(total)):esc(gate.zengin.short))+'）</button>'
      +'<button class="btn-ghost" id="b-furixlsx"'+(gate.xlsx.enabled?'':' disabled')+'>振込一覧Excel'+((bonusF&&!gate.xlsx.enabled&&(byMiteiHito().length||tr.some(function(t){return t.zeiMitei;})))?'（'+esc(gate.xlsx.short)+'）':'')+'</button>'
      +'</div>';
    /* ★「銀行に取り込めなかった時」＝普段は閉じている。開かなければ今までどおり CR+LF で動く。
       開くと【銀行を選ぶ】のが主役。改行そのものは、その下の逃げ道。 */
    var fold='<div class="emp-dtgl" id="furi-fold" tabindex="0" role="button" aria-expanded="'+(furiFoldOpen?'true':'false')+'">'
      +'銀行に取り込めなかった時<span class="mco-cv" style="margin-left:auto'+(furiFoldOpen?';transform:rotate(180deg)':'')+'">▾</span></div>'
      +'<div id="furi-foldbody"'+(furiFoldOpen?'':' style="display:none"')+'>'
        +'<p class="hint" style="margin:0 0 8px">取り込めなかった時だけ変えてください。</p>'
        +'<div class="frow"><div class="flabel">銀行</div><div class="sel-wrap"><span class="finput sel-show" aria-hidden="true"></span><select class="finput" data-fc="furiBank" aria-label="銀行">'+furiBankOptions(c.furiBank)+'</select></div></div>'
        +'<p class="hint" id="furi-banknote" style="margin:4px 0 0">'+furiBankNote(c.furiBank)+'</p>'
        +'<div class="frow" style="margin-top:8px"><div class="flabel">行の終わり</div>'
          +'<select class="finput" data-fc="furiNewline">'+furiNewlineOptions(c.furiNewline)+'</select></div>'
      +'</div>';
    box.innerHTML=lead+committer+listHTML+(bonusF?byJiHTML():'')+btns+fold;
    selShowSync(box);
    if(bonusF && byAiteru('scr-furikomi')) bmEgaita('furi');   /* ★いま 見せた 額★＝ファイルを 作る 前に 倉庫の 読み直しと 比べる（YOMI-KARA-2D-1b） */
  }
  // ★ファイルの渡し口は js/file-out.js の1本だけ。種類は拡張子から必ず決まる（octet-stream にしない）。
  //   iPhone では共有シートが出て「Excelで開く」が並ぶ。PC等は今までどおり落ちる。
  /* ★lib は画面にも通信にも触らない（headless）。だから面(ここ)が2つ渡す:
   *   ① 渡し口(FileOut)そのもの ② 失敗を客に知らせるやり方
   * ★文言はここで決める。lib は符号(code)しか知らない。
   * ★押したのに何も起きない、を作らない＝失敗は必ず画面に出す。 */
  var XLSX_OUT_MSG = {
    XLSX_NOT_LOADED: 'Excel機能を読み込めませんでした。通信環境をご確認のうえ、もう一度お試しください。',
    NO_FILE_OUT: 'ファイルを渡す部品を読み込めませんでした。ページを開き直してからもう一度お試しください。',
    DELIVER_FAILED: 'ファイルを渡せませんでした。もう一度お試しください。',
  };
  if(window.PayslipXlsx){
    if(PayslipXlsx.setFileOut) PayslipXlsx.setFileOut(window.FileOut);
    if(PayslipXlsx.setErrorReporter) PayslipXlsx.setErrorReporter(function(err){
      var code=(err&&err.code)||'DELIVER_FAILED';
      var detail=(err&&err.error&&err.error.message)?('\n（' + err.error.message + '）'):'';
      uiAlert((XLSX_OUT_MSG[code]||XLSX_OUT_MSG.DELIVER_FAILED)+detail);
    });
  }
  function dlBytes(bytes, filename, type){
    if(!window.FileOut){ uiAlert('ファイルの受け渡し部品(js/file-out.js)が読み込まれていません'); return; }
    window.FileOut.deliver(bytes, filename, type?{type:type}:undefined)
      .catch(function(e){ uiAlert('ファイルを渡せませんでした：'+((e&&e.message)||e)); });
  }
  /* ★計算できない人が 1人でも 居たら ★ファイルを 作らない（止める）★★（⑧a・2026-10-04 司さん決定）
     ★訳★ … 前は「その人を 除いて、出す前に 確かめを 聞く」にしていたが、★確かめを 押し流すと 足りない
       ファイルが 銀行へ 行く＝給料の 未払いが 通る★。だから ★全員 計算できるまで 1バイトも 作らない★。
     ＝止める＝onOk を 呼ばない。名前を 出して「止めた」と 知らせる（画面の 赤い字とは 別に・箱は 見落とせない）。
     keisanOchi が 居なければ そのまま onOk を 呼ぶ。 */
  /* ★源泉が 決まらない 人の 名前と 訳★（FURI-MITEI）＝画面の 赤い字と 押した時の 窓が 同じ 字を 使う。返り＝[{who, ji}]（訳ごとに 1つ） */
  function furiZeiJi(rows){
    return [['zengetsu','前月（'+prevYmOf(bonusYmOf())+'）の給与が無く、源泉所得税が決まりません。前月の給与を保存するか、賞与の入力画面で入れてください（前月に給与を払っていないか、社会保険料を引くと 0円以下になる人は 0）'],
            ['buhin','税金を計算する部品が読み込めていません。通信が戻ってから 開き直してください']]
      .map(function(k){
        var n=rows.filter(function(t){ return t.zeiMitei===k[0]; }).map(function(t){ return t.emp.name||'（名前なし）'; });
        return n.length?{ who:n.length<=3?n.join('・'):(n.slice(0,3).join('・')+'ほか'+(n.length-3)+'名'), ji:k[1] }:null;
      }).filter(Boolean);
  }
  /* 日付・番号・「対象がありません」より 先に 止める（後だと 未定1人だけの 時に 口座の 案内が 出る＝嘘） */
  function furiZeiTomeru(mode){
    if(!buildTransfers(mode).some(function(t){ return t.zeiMitei; })) return false;
    furiKeisanOchiKaku(mode, function(){}); return true;
  }
  function furiKeisanOchiKaku(mode, onOk){
    var ko=buildTransfers(mode).filter(function(t){ return t.keisanOchi; });
    /* ★退職の 人で 入れるか 決められない 人が 居たら 作らない★（名指し・黙って 落とさない／黙って 払わない） */
    var tt=taishokuTomeruHito(mode);
    if(tt.length){
      var tn=tt.map(function(e){ return e.name||'（名前なし）'; });
      var twho=tn.length<=3?tn.join('・'):(tn.slice(0,3).join('・')+'ほか'+(tn.length-3)+'名');
      uiAlert(twho+' は 退職の 扱いが 決められないので、この 振込ファイルは 作りません。\n\n'
        +((mode||furiMode())==='bonus'
          ? '賞与の 支給日より 前に 退職した 人に 賞与の 金額が 入っています（支給日 か 退職日が 年-月-日 で 読めない 時・支給日が 支給月と 違う 月の 時も 同じ）。支給日に 在籍して いない 人の 賞与は 振込に 入れないので、この 振込ファイルは 作りません。\n日付が 間違いなら 賞与の 支給日 か 退職日を 直してください（支給日に 在籍して いれば 振込に 入ります）。\n払わない 時は 賞与額と 追加の支給項目を 空に すると、その人は 賞与の 振込と 賞与支払届から 外れます（「賞与を確定」の 前なら 年末調整・賃金台帳からも 外れます）。\n「退職にする」を 押した 月が 支給月より 前なのに 退職日が 後の 人も 止めます（どちらが 本当か 決められない）。退職日が 正しければ 退職日の 月を 開いて「復帰させる」→「退職にする」を 押し直し、間違いなら 退職日を 直してください。'
          : '「退職にする」を 押した 月と 退職日が 合いません（退職日の 方が 後の 月です）。退職日が 正しければ、退職日の 月を 開いて「復帰させる」を 押し、もう一度「退職にする」を 押してください。退職日が 間違いなら 退職日を 直してください。'),
        '退職の 人を 確かめてください');
      return;
    }
    if(!ko.length){ onOk(); return; }
    var zj=furiZeiJi(ko);
    if(zj.length){
      var hoka=ko.filter(function(t){ return !t.zeiMitei; }).map(function(t){ return t.emp.name||'（名前なし）'; });
      uiAlert(zj.map(function(j){ return j.who+' は '+j.ji+'。'; }).join('\n\n')
        +(hoka.length?'\n\n'+(hoka.length<=3?hoka.join('・'):(hoka.slice(0,3).join('・')+'ほか'+(hoka.length-3)+'名'))+' は 計算が できませんでした。入力を 見直してください。':'')
        +'\n\nこの 振込ファイルは 作りません。', hoka.length?'計算できない人がいます':'源泉所得税が決まっていない人がいます');
      return;
    }
    var nm=ko.map(function(t){ return t.emp.name||'（名前なし）'; });
    var who=nm.length<=3?nm.join('・'):(nm.slice(0,3).join('・')+'ほか'+(nm.length-3)+'名');
    uiAlert(who+' は 給与の 計算が できませんでした。\n\n給料の 払い忘れを 防ぐため、この 振込ファイルは 作りません。\n入力を 見直して、全員 計算できるように してから もう一度 出してください。', '計算できない人がいます');
    /* ★onOk は 呼ばない＝ファイルは 作らない（司さん 2026-10-04「止めて警告するべき」）★ */
  }
  /* ★賞与の ファイルを 作る 前に 倉庫を 読み直す★（2027-01-02 YOMI-KARA-2D-1b）＝開いた 後に 別の 端末で 前月の 給与や 前の 賞与が 直ると、
     古い 手取りの まま 銀行へ 出る ファイルが 出来て いた。今の 確かめを 全部 通ってから 読み、同じ 額なら 同じ 口を 頭から もう一度（sumi）＝確かめも 人も 取り直して 作る。月次は 待たない。 */
  function downloadZengin(sumi){ var E=_bmEgaita;   /* ★押した 拍の 一番 初め★ */
    if(furiMode()==='bonus' && !bonusYomeru('furi')) return;   /* ★賞与の 門（YOMI-KARA-2A 決め7）★ */
    if(typeof Zengin==='undefined'){ uiAlert('全銀モジュールが読み込まれていません'); return; }
    var c=state.company;
    /* ★取組日は その月から出す★（2026-08-27）＝会社の1個の日付を使わない。
       ★出せない時は 1バイトも作らない★（前は 空→0000 が黙って銀行へ行っていた）。 */
    var mode=furiMode();
    /* ★退職の 扱いが 決められない 人の 止めを 一番 先に★（止める 人しか 居ない 時に「振込対象がありません」や 指定日の 字で 名指しが 届かなかった・taiketsu 10-23） */
    if(taishokuTomeruHito(mode).length){ furiKeisanOchiKaku(mode, function(){}); return; }
    if(furiZeiTomeru(mode)) return;
    var d=furiMMDDFor(mode);
    if(!/^\d{4}$/.test(d)){
      uiAlert('この月の振込指定日を決められないので、全銀ファイルは作れません。\n'
        +'「振込指定日」の所で この月の日付を決めるか、会社の「支給日」を入れてください。');
      return;
    }
    var committer={ code:c.furiCode, name:c.furiName, torikumiMMDD:d, shubetsu:furiShubetsuFor(mode), bankNo:c.furiBankNo, bankName:c.furiBankName, branchNo:c.furiBranchNo, branchName:c.furiBranchName, yokin:c.furiYokin, account:c.furiAccount };
    var trAll=buildTransfers(mode);
    /* ★番号の 字が 違う人が 1人でも 居れば 作らない（門と 同じ・抜いた ファイルを 銀行へ 出さない＝2026-11-06）★ */
    var bng=trAll.filter(function(t){return t.amount>0 && !t.keisanOchi && t.bangoNg;});
    if(bng.length){ uiAlert('振込先の 番号の 字が 違う人が 居るので、全銀ファイルは 作りません（その人を 抜いた ファイルは 出しません）。\n'
      +bng.map(function(t){ return '・'+t.emp.name+'（'+t.bangoNg+'）'; }).join('\n')+'\n従業員マスタの「総合振込データ用」を 直してください。'); return; }
    /* ★振込先を 途中まで 入れた 人が 1人でも 居れば 作らない（門と 同じ・叩きの 止め2＝2026-11-06）★ */
    var tch=trAll.filter(function(t){return t.amount>0 && !t.keisanOchi && !t.bangoNg && t.tochuu;});
    if(tch.length){ uiAlert('振込先が 途中までしか 入っていない人が 居るので、全銀ファイルは 作りません（その人を 抜いた ファイルは 出しません）。\n'
      +tch.map(function(t){ return '・'+t.emp.name+'（'+t.tochuu+'）'; }).join('\n')+'\n従業員マスタの「総合振込データ用」を 直してください。'); return; }
    var tr=trAll.filter(function(t){return t.ready;});
    if(!tr.length){ uiAlert('振込対象がありません。従業員マスタの「総合振込データ用」に銀行/支店/口座を入力してください。'); return; }
    /* ★lib の門番で止まったら 1バイトも作らない★（黙って 0000 を出さない）
       ★改行は会社の設定どおり。決めるのは lib（銀行→確認済みならその形／それ以外は既定CR+LF）。 */
    var dasu=function(){
      var r;
      try { r=Zengin.build(committer, tr, { bank:c.furiBank, newline:c.furiNewline }); }
      catch(e){ uiAlert('全銀ファイルを作れませんでした。\n'+((e&&e.message)||e)); return; }
      dlBytes(r.bytes, 'furikomi_'+state.month+'.txt', 'text/plain');
      toast('全銀ファイルを作成しました（'+r.count+'件・'+yen(r.total)
        +(r.newline===Zengin.NEWLINE_DEFAULT?'':'・行の終わり='+(FURI_NL_LABEL[r.newline]||r.newline))+'）');
    };
    furiKeisanOchiKaku(mode, (mode==='bonus' && !sumi)?function(){ bonusTashikame(E,'furi',function(){ downloadZengin(true); }); }:dasu);   /* ★計算できない人が1人でも居れば ファイルを作らず止める（⑧a・司さん2026-10-04）★ */
  }
  function downloadFuriExcel(sumi){ var E=_bmEgaita;   /* ★押した 拍の 一番 初め★ */
    if(furiMode()==='bonus' && !bonusYomeru('furi')) return;   /* ★賞与の 門（YOMI-KARA-2A 決め7）★ */
    if(typeof PayslipXlsx==='undefined'||!PayslipXlsx.downloadSheets){ uiAlert('Excelモジュールが読み込まれていません'); return; }
    var tr=buildTransfers().filter(function(t){return t.amount>0;});
    if(taishokuTomeruHito().length){ furiKeisanOchiKaku(furiMode(), function(){}); return; }   /* ★名指しの 止めを 空の 確かめより 先に★（全銀と 同じ） */
    if(furiZeiTomeru(furiMode())) return;
    if(!tr.length){ uiAlert('対象がありません。'); return; }
    var dasu=function(){
      var aoa=[['氏名','受取人名(ｶﾅ)','銀行名','銀行コード','支店名','支店コード','科目','口座番号','差引支給額']];
      tr.forEach(function(t){ aoa.push([t.emp.name, t.name, t.bankName||'', t.bankNo||'', t.branchName||'', t.branchNo||'', t.yokin||'', t.account||'', t.amount]); });
      aoa.push(['合計','','','','','','','', tr.reduce(function(a,t){return a+t.amount;},0)]);
      PayslipXlsx.downloadSheets([{ name:'振込一覧', aoa:aoa, cols:[{wch:14},{wch:16},{wch:12},{wch:10},{wch:12},{wch:10},{wch:6},{wch:12},{wch:12}] }], { filename:'振込一覧_'+state.month+'.xlsx' });
    };
    furiKeisanOchiKaku(furiMode(), (furiMode()==='bonus' && !sumi)?function(){ bonusTashikame(E,'furi',function(){ downloadFuriExcel(true); }); }:dasu);   /* ★計算できない人が1人でも居れば 作らず止める（⑧a・全銀と同じ）★ */
  }
  // プレビューiframeの高さを「ページ数×1ページ高」にする=複数人/複数期間が全員見える(1ページ固定で2人目以降が隠れる問題の修正)。
  //  ★PDF本体(b-print)は各.sheetを個別に焼くので不変=ここはプレビュー表示専用。dataset.pwは向き判定用に維持。
  function fitFrameToPages(fr, pageW, pageH){
    fr.style.width=pageW+'px'; fr.style.transformOrigin='top left'; fr.dataset.pw=pageW; fr.dataset.ph=pageH;
    function apply(){ var n=1;
      try{ var idoc=fr.contentDocument; var pages=idoc?idoc.querySelectorAll('.sheet,.page'):null; n=(pages&&pages.length)||1; }catch(e){}
      var total=n*pageH; fr.style.height=total+'px'; fr.dataset.ph=total; fitPreview();
      updatePrintBtn(); }   // ★数え終わってから「印刷 / PDF保存」の可否を決める（0枚なら押させない）
    fr.onload=apply; setTimeout(apply, 80); // srcdoc読込後に測る(onload未発火の保険にsetTimeoutも)
  }
  function doPreview(){
    var emps=printEmps($('#p-emp').value);
    /* ★紙に 実際に 並べた 人数★（LINE で 添える 字の「n人」は これを 読む＝日払い・週払い・締め分割は 日の 無い 人を 紙から 落とすので
       在籍の 数とは 合わない・taiketsu 11-06 止1）。下の 3つの 道で 1回ずつ 入れる。 */
    state._printPeopleN=null;
    var isBonus=state.printMode==='bonus';
    if(isBonus) byKaku('print');
    state._shitae=isBonus?{ ban:byBan(), no:++_shitaeNo }:null;   /* ★いま 組んで いる 下絵の 番号★（紙の 中の 印と 同じに なるまで「作り途中」） */
    var cyc=(state.company&&state.company.payCycle)||'monthly';
    if(!isBonus && (cyc==='daily'||cyc==='weekly')){ // 日払い/週払い=スリップ明細(日別)。全員選択なら全員分を並べる(M2修正)
      var ddList=emps.map(function(e){ return buildDailyData(e); }).filter(function(d){ return d && d.days && d.days.length; }); var fr=$('#frame');
      state._printPeopleN=ddList.length;
      fr.srcdoc=dailySlipDoc(ddList, state.dailySlipLayout||'1col');
      fitFrameToPages(fr, 794, 1123); return; // 全員分のページを表示
    }
    if(!isBonus && shimeSplit()){ // K2 締め方=期間分割。期間×従業員 の報酬明細を並べる(期間の若い順→従業員順)
      var periods=shimePeriods(), pList=[];
      var hito={};   /* 期間×人＝同じ人が 何枚も 出る＝人で 数える。★id で 数えない★＝移行の 取り込みは 同じ 1ms に uid が 重なる 事が 在る（taiketsu 11-06 2回目 止1）＝emps の 中の 番号で 数える（全部の 期間で 同じ 並び） */
      periods.forEach(function(p){ emps.forEach(function(e,i){ var d=buildDailyData(e, p); if(d && d.days && d.days.length){ pList.push(d); hito[i]=1; } }); });
      state._printPeopleN=Object.keys(hito).length;
      var frp=$('#frame');
      frp.srcdoc=dailySlipDoc(pList, state.dailySlipLayout||'1col');
      fitFrameToPages(frp, 794, 1123); return; // 全期間×全員のページを表示
    }
    var people=isBonus?buildBonusPeople(emps):buildPeople(emps);
    if(isBonus && byAiteru('scr-print')) bmEgaita('print');   /* 出て いない 時（台帳の 取り込みの 返事）は 書かない */
    state._printPeopleN=people.length;
    var doc=isBonus?{month:bonusMonthLabel(),kind:'bonus'}:{month:monthLabel()};
    // ★1人だけの時は必ず1人用・縦向き(全幅)で。会社の複数人テンプレ(例:col1_3=3人横)のままだと1人が横幅の1/3しか
    //   埋めず両側が白(縮んで見える)ため。複数人の時は会社が選んだテンプレ(state.prefer)を使う。
    var prefer=(people.length===1)?'col2_1':state.prefer;
    var out=Render.build(people, doc, prefer, state.theme);
    var f=$('#frame'); f.srcdoc=isBonus?out.html.replace('</head>','<meta name="shitae-no" content="'+state._shitae.no+'"></head>'):out.html;
    var pw=out.orientation==='landscape'?1123:794, ph=out.orientation==='landscape'?794:1123;
    fitFrameToPages(f, pw, ph); // 複数人=複数ページを全員表示(1ページ固定で2人目以降が隠れる問題の修正)
  }
  // A4プレビューを親幅にフィット(モバイル回転/リサイズで再計算)
  function fitPreview(){
    var f=$('#frame'), wrap=$('.preview-wrap'); if(!f||!wrap||!f.dataset.pw) return;
    var pw=+f.dataset.pw, ph=+f.dataset.ph, s=Math.min(1,(wrap.clientWidth-32)/pw);
    f.style.transform='scale('+s+')';
    f.style.marginRight=(-(pw*(1-s)))+'px'; f.style.marginBottom=(-(ph*(1-s)))+'px';
  }

  /* ---------- events ---------- */
  function bind(){
    $$('.bn').forEach(function(b){ b.addEventListener('click',function(){ if(b.dataset.scr==='scr-input' && state.inputMode==='bonus') _bmBan++;   /* ★下の 入力タブで 賞与を 開いた＝読み直す★ */ akeru(b.dataset.scr); }); });
    byBind();
    // 💡 ヘルプ（全画面共通）
    document.addEventListener('click',function(e){ var hi=e.target.closest('.help-i'); if(hi){ openHelp(hi.dataset.help); return; } if(e.target.closest('[data-taishoku-calc]')){ openTaishokuCalc(null); return; } if(e.target.closest('[data-onboard-close]')){ state.onboardDone=true; renderOnboard(); return; }
      var gob=e.target.closest('[data-onboard-goto]'); if(gob){ var g=gob.dataset.onboardGoto; // はじめかたガイド: 未完ステップ→その画面へジャンプ
        if(g==='company'||g==='emp'){ showScreen('scr-settings'); var b=$('#set-seg .seg-b[data-set="'+g+'"]'); if(b)b.click(); }
        else if(g==='input'){ akeru('scr-input'); } else if(g==='print'){ akeru('scr-print'); }
        return; }
      /* ★丙＝支給日の 入れる所まで 連れて行く★（2026-09-03）。穴①と 同じ「押せる案内」。 */
      /* ★賞与の 支給日へ 連れて行く★（2026-09-03）＝穴①と 同じ「押せる案内」。 */
      /* ★電子申請用の CSV を 作って 落とす★（2026-09-03）
         ★媒体通番は「落とした時」に 上げる★（作り直す たびに 飛ばさない）／★1件も 作れない時は 上げない★ */
      /* ★月額変更届の CSV★（2026-09-04）＝算定と 同じ 決め:
         ★出せない人は 入れない★（dasuKaGekkaku）／★4.5MB 以上は 出さない★／
         ★媒体通番は 落とした 時にだけ 上げる★ */
      /* ★賞与支払届の CSV★（2026-09-05）＝算定・月変と 同じ 決め */
      if(e.target.closest('#b-shoyo-csv')){
        if(!window.TodokedeCsv){ uiAlert('部品が読めていません。開き直してください。'); return; }
        var sr=bonusHarauRows();
        if(!sr.length){ uiAlert('賞与の 対象者が いません。'); return; }
        var si2=sr.filter(function(x){ return TodokedeCsv.dasuKaShoyo(shoyoCsvInput(x)); });
        if(!si2.length){ uiAlert('電子申請に 出せる人が いませんでした。'+String.fromCharCode(10)
          +'賞与を払った日（先の日付は不可）と、1,000円以上の賞与額が要ります。'); return; }
        var sco=state.company||{};
        var srows=si2.map(function(x){ return TodokedeCsv.shoyoRow(shoyoCsvInput(x)); });
        var stsu=Number(sco.baitaiTsuban||0);
        var sf=TodokedeCsv.shoyoCsv({ jimusho:shoyoCsvInput(si2[0]).jimusho,
          baitai:{ tsuban:TodokedeCsv.nextTsuban(stsu), ymd:new Date().toISOString().slice(0,10) }, rows:srows });
        if(sf.kensa && sf.kensa.errors.length){
          uiAlert('年金機構の 決まりに 合わない所が '+sf.kensa.errors.length+'件 あります。'
            +String.fromCharCode(10)+sf.kensa.errors.slice(0,5).map(function(x){
              return (x.gyo)+'人目 項番'+x.no+' '+x.name+'／'+x.why; }).join(String.fromCharCode(10)));
          return;
        }
        if(!sf.bytes.length){ uiAlert('出せる人がいませんでした（1バイトも作っていません）。'); return; }
        if(sf.tooBig){
          uiAlert('このファイルは 4.5MB 以上になるため、電子申請できません。'
            +String.fromCharCode(10)+'人数を分けて 出してください（日本年金機構の決まりです）。');
          return;
        }
        dlBytes(sf.bytes, sf.name, 'text/csv');
        state.company.baitaiTsuban=TodokedeCsv.nextTsuban(stsu);
        persistSaveDebounced();
        return;
      }
      if(e.target.closest('#b-souko-retry')){ reloadCloud(); soukoRedraw(); return; }
      if(e.target.closest('#b-soshitsu-csv')){
        if(!window.TodokedeCsv||!TodokedeCsv.soshitsuRow){ uiAlert('部品が読めていません。開き直してください。'); return; }
        var sr2=(state._shikakuRows||[]).filter(function(x){ return x.kind==='喪失'; });
        if(!sr2.length){ uiAlert('資格喪失の 対象者が いません（従業員マスタの 退職日を 入れてください）。'); return; }
        var si3=sr2.filter(function(x){ return TodokedeCsv.dasuKaSoshitsu(soshitsuCsvInput(x)); });
        if(!si3.length){ uiAlert('電子申請に 出せる人が いませんでした。'+String.fromCharCode(10)
          +'退職日・氏名（カナ）・基礎年金番号（4桁-6桁）が 要ります。'); return; }
        var sco2=state.company||{};
        var srows2=si3.map(function(x){ return TodokedeCsv.soshitsuRow(soshitsuCsvInput(x)); });
        var stsu2=Number(sco2.baitaiTsuban||0);
        var sf2=TodokedeCsv.soshitsuCsv({ jimusho:soshitsuCsvInput(si3[0]).jimusho,
          baitai:{ tsuban:TodokedeCsv.nextTsuban(stsu2), ymd:new Date().toISOString().slice(0,10) },
          kyou:new Date().toISOString().slice(0,10), rows:srows2 });
        if(sf2.kensa && sf2.kensa.errors.length){
          uiAlert('年金機構の 決まりに 合わない所が '+sf2.kensa.errors.length+'件 あります。'
            +String.fromCharCode(10)+sf2.kensa.errors.slice(0,5).map(function(x){
              return (x.gyo)+'人目 項番'+x.no+' '+x.name+'／'+x.why; }).join(String.fromCharCode(10)));
          return;
        }
        if(!sf2.bytes.length){ uiAlert('出せる人がいませんでした（1バイトも作っていません）。'); return; }
        if(sf2.tooBig){
          uiAlert('このファイルは 4.5MB 以上になるため、電子申請できません。'
            +String.fromCharCode(10)+'人数を分けて 出してください（日本年金機構の決まりです）。');
          return;
        }
        dlBytes(sf2.bytes, sf2.name, 'text/csv');
        state.company.baitaiTsuban=TodokedeCsv.nextTsuban(stsu2);
        persistSaveDebounced();
        return;
      }
      if(e.target.closest('#b-fuyo-csv')){
        if(!window.TodokedeCsv||!TodokedeCsv.fuyoCsv){ uiAlert('部品が読めていません。開き直してください。'); return; }
        var fa=fuyoTodoke();
        if(!fa.length){ uiAlert('家族（被扶養者）を 入れた 従業員が いません。'+String.fromCharCode(10)
          +'従業員マスタの 詳細設定 ▸ 家族（被扶養者）に 入れてください。'); return; }
        var fi=fa.filter(function(x){ return TodokedeCsv.dasuKaFuyo(x.inp).ok; });
        if(!fi.length){ uiAlert('電子申請に 出せる 届書が ありませんでした。'+String.fromCharCode(10)
          +'氏名（カナ）・生年月日・続柄が 要ります（画面の ⚠ を 見てください）。'); return; }
        var fco=state.company||{};
        var frows=fi.map(function(x){ return TodokedeCsv.fuyoRow(x.inp); });
        var ftsu=Number(fco.baitaiTsuban||0);
        var ff=TodokedeCsv.fuyoCsv({ jimusho:fi[0].inp.jimusho,
          baitai:{ tsuban:TodokedeCsv.nextTsuban(ftsu), ymd:new Date().toISOString().slice(0,10) },
          kyou:new Date().toISOString().slice(0,10), rows:frows });
        /* ★1件でも 合わなければ 1バイトも 作らない★（門は 共通の CHECK）
           ★ここで 止めないと 年金機構に 出してから 弾かれる＝直しが 一番 高くつく★ */
        if(ff.kensa && ff.kensa.errors.length){
          uiAlert('年金機構の 決まりに 合わない所が '+ff.kensa.errors.length+'件 あります。'
            +String.fromCharCode(10)+ff.kensa.errors.slice(0,5).map(function(x){
              return (x.gyo)+'枚目 項番'+x.no+' '+x.name+'／'+x.why; }).join(String.fromCharCode(10)));
          return;
        }
        /* ★未測定を 緑で 返さない★＝様式を 見ていない行が 1本でも 在れば 出さない */
        if(ff.kensa && ff.kensa.mihakari){
          uiAlert('この届出の 検査が できていない行が '+ff.kensa.mihakari+'件 あります。出しません。'); return;
        }
        if(!ff.bytes.length){ uiAlert('出せる 届書が ありませんでした（1バイトも作っていません）。'); return; }
        if(ff.tooBig){
          uiAlert('このファイルは 4.5MB 以上になるため、電子申請できません。'
            +String.fromCharCode(10)+'人数を分けて 出してください（日本年金機構の決まりです）。');
          return;
        }
        dlBytes(ff.bytes, ff.name, 'text/csv');
        state.company.baitaiTsuban=TodokedeCsv.nextTsuban(ftsu);
        persistSaveDebounced();
        return;
      }
      if(e.target.closest('#b-shutoku-csv')){
        if(!window.TodokedeCsv||!TodokedeCsv.shutokuRow){ uiAlert('部品が読めていません。開き直してください。'); return; }
        var kr=(state._shikakuRows||[]).filter(function(x){ return x.kind==='取得'; });
        if(!kr.length){ uiAlert('資格取得の 対象者が いません（従業員マスタの 入社日を 入れてください）。'); return; }
        var ki=kr.filter(function(x){ return TodokedeCsv.dasuKaShutoku(shutokuCsvInput(x)); });
        if(!ki.length){ uiAlert('電子申請に 出せる人が いませんでした。'+String.fromCharCode(10)
          +'入社日・性別・郵便番号・住所（カナ）が 要ります（マイナンバーを お預かりしない為）。'); return; }
        var kco=state.company||{};
        var krows=ki.map(function(x){ return TodokedeCsv.shutokuRow(shutokuCsvInput(x)); });
        var ktsu=Number(kco.baitaiTsuban||0);
        var kf=TodokedeCsv.shutokuCsv({ jimusho:shutokuCsvInput(ki[0]).jimusho,
          baitai:{ tsuban:TodokedeCsv.nextTsuban(ktsu), ymd:new Date().toISOString().slice(0,10) },
          kyou:new Date().toISOString().slice(0,10), rows:krows });
        if(kf.kensa && kf.kensa.errors.length){
          uiAlert('年金機構の 決まりに 合わない所が '+kf.kensa.errors.length+'件 あります。'
            +String.fromCharCode(10)+kf.kensa.errors.slice(0,5).map(function(x){
              return (x.gyo)+'人目 項番'+x.no+' '+x.name+'／'+x.why; }).join(String.fromCharCode(10)));
          return;
        }
        if(!kf.bytes.length){ uiAlert('出せる人がいませんでした（1バイトも作っていません）。'); return; }
        if(kf.tooBig){
          uiAlert('このファイルは 4.5MB 以上になるため、電子申請できません。'
            +String.fromCharCode(10)+'人数を分けて 出してください（日本年金機構の決まりです）。');
          return;
        }
        dlBytes(kf.bytes, kf.name, 'text/csv');
        state.company.baitaiTsuban=TodokedeCsv.nextTsuban(ktsu);
        persistSaveDebounced();
        return;
      }
      if(e.target.closest('#b-gekkaku-csv')){
        if(!choMon('gekkaku')) return;
        var gr=(state._gekkakuRows||[]).filter(function(x){return x.hasData;});
        if(!gr.length||!window.TodokedeCsv){ uiAlert('随時改定の 対象者が いません。'); return; }
        var gi=gr.filter(function(x){ return TodokedeCsv.dasuKaGekkaku(gekkakuCsvInput(x)); });
        if(!gi.length){ uiAlert('電子申請に 出せる人が いませんでした。'+String.fromCharCode(10)
          +'3か月とも 支払基礎日数が 17日以上（短時間労働者は 11日以上）である 必要が あります。'); return; }
        var gco=state.company||{};
        var grows=gi.map(function(x){ return TodokedeCsv.gekkakuRow(gekkakuCsvInput(x)); });
        var gtsu=Number(gco.baitaiTsuban||0);
        var gf=TodokedeCsv.gekkakuCsv({ jimusho:gekkakuCsvInput(gi[0]).jimusho,
          baitai:{ tsuban:TodokedeCsv.nextTsuban(gtsu), ymd:new Date().toISOString().slice(0,10) }, rows:grows });
        /* ★年金機構の 検査で 1件でも 出たら ファイルを 作らない★（2026-09-04）
           ＝出しても 向こうで 弾かれる／★どこが 悪いかを その場で 見せる★ */
        if(gf.kensa && gf.kensa.errors.length){
          uiAlert('年金機構の 決まりに 合わない所が '+gf.kensa.errors.length+'件 あります。'
            +String.fromCharCode(10)+gf.kensa.errors.slice(0,5).map(function(x){
              return (x.gyo)+'人目 項番'+x.no+' '+x.name+'／'+x.why; }).join(String.fromCharCode(10))
            +(gf.kensa.errors.length>5?(String.fromCharCode(10)+'…ほか '+(gf.kensa.errors.length-5)+'件'):''));
          return;
        }
        if(!gf.bytes.length){ uiAlert('出せる人がいませんでした（1バイトも作っていません）。'); return; }
        if(gf.tooBig){
          uiAlert('このファイルは 4.5MB 以上になるため、電子申請できません。'
            +String.fromCharCode(10)+'人数を分けて 出してください（日本年金機構の決まりです）。');
          return;
        }
        dlBytes(gf.bytes, gf.name, 'text/csv');
        state.company.baitaiTsuban=TodokedeCsv.nextTsuban(gtsu);
        persistSaveDebounced();
        return;
      }
      if(e.target.closest('#b-santei-csv')){
        if(!choMon('santei')) return;
        var yr2=parseInt(String(state.month||'').slice(0,4),10)||2026;
        var rw=(state._santeiRows||[]).filter(function(x){return x.hasData;});
        if(!rw.length||!window.TodokedeCsv){ uiAlert('4〜6月の確定済み明細がありません。'); return; }
        var co2=state.company||{};
        /* ★従前の 標準報酬月額の ままに なる人は 入れない★（2026-09-04）
           ＝4〜6月とも 支払基礎日数が 足りない人＝★総計・平均額に 書く数字が 未測定★
             知らせる 文（santeiWarn）で「入れていません」と 言っている以上、★本当に 入れない★ */
        var iru=rw.filter(function(x){ return TodokedeCsv.dasuKa(santeiCsvInput(x, yr2)); });
        /* ★★断る 訳は「門が 弾いた 訳」を そのまま 出す（2026-09-14）★★
           ★前は 訳を 決め打ちで「支払基礎日数が 足りず」と 言っていた★。
           ところが 実測では ★従前の 改定月が 空★で 弾かれていた（日数は 足りていた）。
           ⇒ 客は ★勤怠を 直しに 行き、いくら 直しても 出ない★＝★自力で たどり着けない★。
           ⇒ ★訳を 2か所に 書かない★＝門（dasuKa）と 同じ 材料から 作る
              ＝santeiWarn（lib）が 既に 人ごとの 字を 持っている。それを 並べる。
           ＝[[feedback_botan_to_mon_no_kuchiura]] の 裏返し。 */
        if(!iru.length){
          var naze=[];
          rw.forEach(function(x){
            var inp2=santeiCsvInput(x, yr2);
            (TodokedeCsv.santeiWarn(inp2)||[]).forEach(function(w){ naze.push(w); });
          });
          uiAlert('電子申請に 出せる人が いませんでした（'+rw.length+'人 見ました）。'
            +String.fromCharCode(10)+(naze.length
              ? naze.slice(0,8).map(function(w){ return '・'+w; }).join(String.fromCharCode(10))
                + (naze.length>8?(String.fromCharCode(10)+'…ほか '+(naze.length-8)+'件'):'')
              : '訳が 出せませんでした（年金事務所へ ご確認ください）。'));
          return; }
        var rows2=iru.map(function(x){ return TodokedeCsv.santeiRow(santeiCsvInput(x, yr2)); });
        var tsu=Number(co2.baitaiTsuban||0);
        var f2=TodokedeCsv.santeiCsv({ jimusho:santeiCsvInput(iru[0], yr2).jimusho,
          baitai:{ tsuban:TodokedeCsv.nextTsuban(tsu), ymd:new Date().toISOString().slice(0,10) }, rows:rows2 });
        /* ★年金機構の 検査で 1件でも 出たら ファイルを 作らない★（2026-09-04）
           ＝出しても 向こうで 弾かれる／★どこが 悪いかを その場で 見せる★ */
        if(f2.kensa && f2.kensa.errors.length){
          uiAlert('年金機構の 決まりに 合わない所が '+f2.kensa.errors.length+'件 あります。'
            +String.fromCharCode(10)+f2.kensa.errors.slice(0,5).map(function(x){
              return (x.gyo)+'人目 項番'+x.no+' '+x.name+'／'+x.why; }).join(String.fromCharCode(10))
            +(f2.kensa.errors.length>5?(String.fromCharCode(10)+'…ほか '+(f2.kensa.errors.length-5)+'件'):''));
          return;
        }
        if(!f2.bytes.length){ uiAlert('出せる人がいませんでした（1バイトも作っていません）。'); return; }
        /* ★4.5MB 以上は 出さない★（2026-09-04 指示役の裁定＝甲）
           一次情報が ★同じ ページの 中で 割れている★ので ★両方の 読みが 揃って 許す「未満」だけ★ 通す。
           ★お客さまに 見せる 字は 厳しい側の 原文どおり★＝「ちょうど 4.5MB は 出せます」とは 書かない。 */
        if(f2.tooBig){
          uiAlert('このファイルは 4.5MB 以上になるため、電子申請できません。'
            +String.fromCharCode(10)+'人数を分けて 出してください（日本年金機構の決まりです）。');
          return;
        }
        dlBytes(f2.bytes, f2.name, 'text/csv');
        state.company.baitaiTsuban=TodokedeCsv.nextTsuban(tsu);   /* ★落とした時にだけ 上げる★ */
        persistSaveDebounced();
        return;
      }
      if(e.target.closest('[data-fix-bonus-payday]')){
        state.printMode='bonus';
        akeru('scr-input');
        setTimeout(function(){ var el=$('[data-bn="payDay"]'); if(el && el.offsetParent){ el.scrollIntoView({block:'center'}); el.focus(); } },80);
        return;
      }
      if(e.target.closest('[data-fix-payday]')){
        showScreen('scr-settings');
        var cb=$('#set-seg .seg-b[data-set="company"]'); if(cb)cb.click();
        /* ★何もしないcatchを 足さない★（見張りが 46→47 で 捕まえた・2026-09-03）＝
           見えている時だけ 指を 当てる（見えない物に focus しない）。 */
        setTimeout(function(){ var el=$('#c-payday-day'); if(el && el.offsetParent){ el.scrollIntoView({block:'center'}); el.focus(); } },60);
        return;
      }
      if(e.target.closest('[data-goto-empmaster]')){ showScreen('scr-settings'); var eb=$('#set-seg .seg-b[data-set="emp"]'); if(eb)eb.click(); return; } // 空状態CTA→従業員マスタ
      /* ★押せる案内の 受け口は ここ 1つ★（2026-09-03 穴①）。
         data-fix-emp（番号）＝最低賃金割れ／data-fix-emp-id（id）＝県未選択。
         ★id で 来た物は 番号に 直してから★ 同じ道を 通す＝★2つ目の 仕組みを 作らない★。
         ★id で 指す方が 正しい★（番号は 並び替え・絞り込みで 別人を 指す）。 */
      var fe=e.target.closest('[data-fix-emp]');
      if(!fe){
        var ft=e.target.closest('[data-fix-emp-id]');
        if(ft){ var ix=state.employees.findIndex(function(x){ return x && x.id===ft.dataset.fixEmpId; });
          if(ix>=0){ ft.setAttribute('data-fix-emp', String(ix)); fe=ft; } }
      }
      /* ★data-fix-sub が 付いていたら 中の 小見出しまで 開く★（2026-09-07）
         ＝カードを 開いただけでは 振込先に 辿り着けない（さらに 詳細設定＋小見出しの 2段 奥）。
         ★開く印は 描く側と 同じ 鍵を 使う★（'D'+id＝詳細設定／'DS'+id+key＝小見出し）。 */
      if(fe){ var fi=+fe.dataset.fixEmp; var femp=state.employees[fi];
        if(femp&&kesitaKa(femp)){ uiAlert('「'+(femp.name||'この従業員')+'」さんは削除した人です。設定の「退職者」→「削除した人」から戻してから直してください。'); return; }
        if(femp){ state.open[femp.id]=true;
          var fsub=fe.dataset.fixSub; if(fsub){ state.open['D'+femp.id]=true; state.open['DS'+femp.id+fsub]=true; }
          showScreen('scr-settings'); var eb2=$('#set-seg .seg-b[data-set="emp"]'); if(eb2)eb2.click(); renderEmpMaster(); setTimeout(function(){ var c=$('#emp-list .mco[data-i="'+fi+'"]'); if(c)c.scrollIntoView({block:'center'}); },30); } return; } // 警告→該当従業員のマスタを開く(UX#10)
      var gs=e.target.closest('[data-scr]'); if(gs && !gs.classList.contains('bn')){ akeru(gs.dataset.scr); return; } }); // CTA等 ナビ外の画面遷移
    $('#help-x').addEventListener('click',function(){ $('#help-ov').classList.remove('on'); });
    $('#help-ov').addEventListener('click',function(e){ if(e.target===this) this.classList.remove('on'); });
    document.addEventListener('change',function(ev){ if(!ev.target.classList.contains('scr-month'))return; state.month=ev.target.value||state.month; state._prevYm=null; /* 月替わりで前月比キャッシュを更新（賞与の 前月・累計は 鍵＝byKagi で 替わる） */ $$('.scr-month').forEach(function(m){ m.value=state.month; }); updatePaydayPreview(); warmLedger();
      if($('#scr-input').classList.contains('active')){$('#in-month').textContent=monthLabel();renderInputArea();}
      if($('#scr-list').classList.contains('active')) renderListActive();
      /* ★印刷は 選ぶ欄から 作り直す★（2026-10-25 taiketsu）＝前は doPreview だけで、その月に 居ない 人を 選んだ まま 下絵・Excel の 対象に していた */
      if($('#scr-print').classList.contains('active')) renderPrint(); // 印刷の月も対象月に統合(P1-18)
      if($('#scr-furikomi')&&$('#scr-furikomi').classList.contains('active')) renderFuri(); }); // ★振込も月を変えたら作り直す

    // 入力タブ: 月次給与/賞与 モード切替
    var inScr=$('#scr-input');
    function bonusEmpOf(el){ var id=el.dataset.ba||el.dataset.bp||el.dataset.by; return (state.employees||[]).find(function(x){return x.id===id;}); }
    function bonusById(id){ return (state.employees||[]).find(function(x){return x.id===id;}); }
    // "eid:idx"を解析→対象の追加支給/控除エントリを返す。arr='addShikyu'|'addKojo'
    function bxParse(v, arr){ if(!v)return null; var p=String(v).split(':'); var e=bonusById(p[0]); if(!e)return null; return { en:bonusEntry(e), idx:+p[1], arr:bonusEntry(e)[arr] }; }
    if(inScr){
      inScr.addEventListener('click',function(ev){
        if(ev.target.closest('[data-confirm-bonus]')){ bkKesu(); bonusTashikame(_bmEgaita, 'input', function(gyou){   /* ★賞与の 門（2A 決め7・2D-1a）★＝倉庫を 読み直して 画面と 同じ 時だけ */
          if(soukoMachi()||soukoNG()){ toast('クラウドに つながらないので、賞与は まだ 確定していません。「もう一度 読み込む」を 押してください。'); return; }   /* ★歯止め（灰色だけで 守らない）★ */
          if(!byZaiseki().some(function(e){ return byKazei(e)>0; }) && !zeroHito(gyou).length){ uiAlert('確定する賞与がありません'); return; }
          bonusOkuru(gyou); persistSave();
          publishMeisaiNow(true,{silent:true}).then(function(n){ toast('賞与を確定しました（年調・台帳に反映'+(n?'・従業員のWeb明細に公開）':'）')); },
            /* ★確定は出来たが 公開は出来なかった★を はっきり分けて言う（黙って同じ文にしない） */
            function(){ toast('賞与を確定しました（年調・台帳に反映）。従業員のWeb明細には公開できていません'); }); }); return; }
        if(ev.target.closest('[data-bmieru-mou]')){ if(soukoNG()) reloadCloud(); bmSusumu(); return; }   /* 確定済みの 字の［もう一度］ */
        if(ev.target.closest('[data-bonus-harau]')){ try{ downloadBonusHarau(); }catch(_){} return; } // 賞与支払届 Excel出力
        var addS=ev.target.closest('[data-bsadd]'); if(addS){ var es=bonusById(addS.dataset.bsadd); if(es){ var i1=inScr.querySelector('[data-bsaddl="'+addS.dataset.bsadd+'"]'); var l1=(i1&&i1.value||'').trim()||'特別賞与'; bonusEntry(es).addShikyu.push({label:l1,value:'',hikazei:false}); if(i1) i1.value=''; /* 足した 名前は 戻さない */ renderBonus(); } return; }
        var addK=ev.target.closest('[data-bkadd]'); if(addK){ var ek=bonusById(addK.dataset.bkadd); if(ek){ var i2=inScr.querySelector('[data-bkaddl="'+addK.dataset.bkadd+'"]'); var l2=(i2&&i2.value||'').trim()||'控除'; bonusEntry(ek).addKojo.push({label:l2,value:''}); if(i2) i2.value=''; renderBonus(); } return; }
        var dS=ev.target.closest('[data-bsx]'); if(dS){ var rS=bxParse(dS.dataset.bsx,'addShikyu'); if(rS){ rS.arr.splice(rS.idx,1); renderBonus(); } return; }
        var dK=ev.target.closest('[data-bkx]'); if(dK){ var rK=bxParse(dK.dataset.bkx,'addKojo'); if(rK){ rK.arr.splice(rK.idx,1); renderBonus(); } return; }
        var m=ev.target.closest('.imode'); if(!m)return; state.inputMode=m.dataset.imode==='bonus'?'bonus':'monthly'; if(state.inputMode==='bonus'){ _bmBan++; byMidoku(); } renderInputArea(); });
      // 入力中は値を保存のみ(再描画しない=フォーカス維持)。結果はblur(change)で更新。
      inScr.addEventListener('input',function(ev){
        var pd=ev.target.closest('[data-bn="payDay"]'); if(pd){ if(!state.bonus)state.bonus={byEmp:{}}; state.bonus.payDay=pd.value; return; }   /* ★打って いる 間に 描き直しても 支給日が 残る★ */
        var bsl=ev.target.closest('[data-bsl]'), bsv=ev.target.closest('[data-bsv]'), bkl=ev.target.closest('[data-bkl]'), bkv=ev.target.closest('[data-bkv]');
        if(bsl||bsv||bkl||bkv){ var t=bsl||bsv||bkl||bkv, isS=!!(bsl||bsv), isLbl=!!(bsl||bkl); var r=bxParse(t.dataset[bsl?'bsl':bsv?'bsv':bkl?'bkl':'bkv'], isS?'addShikyu':'addKojo'); if(r&&r.arr[r.idx]){ if(isLbl) r.arr[r.idx].label=t.value; else r.arr[r.idx].value=hanSuji(t.value).replace(/[^0-9]/g,''); } return; }
        var ba=ev.target.closest('[data-ba]'), bp=ev.target.closest('[data-bp]'), by=ev.target.closest('[data-by]'); if(!ba&&!bp&&!by)return;
        var e=bonusEmpOf(ba||bp||by); if(!e)return; var en=bonusEntry(e);
        if(ba) en.amount=hanSuji(ba.value).replace(/[^0-9]/g,''); else if(bp) en.prevAfter=hanSuji(bp.value).replace(/[^0-9]/g,''); else en.ytd=hanSuji(by.value).replace(/[^0-9]/g,'');
 });
      inScr.addEventListener('change',function(ev){
        var bsh=ev.target.closest('[data-bsh]'); if(bsh){ var rh=bxParse(bsh.dataset.bsh,'addShikyu'); if(rh&&rh.arr[rh.idx]) rh.arr[rh.idx].hikazei=bsh.checked; renderBonus(); return; }
        if(ev.target.closest('[data-bsl],[data-bsv],[data-bkl],[data-bkv]')){ renderBonus(); return; } // 追加項目のblur=再描画(整形)
        var bn=ev.target.closest('[data-bn]');
        if(bn){ if(!state.bonus)state.bonus={byEmp:{}}; if(bn.dataset.bn==='payYm'){ state.bonus.payYm=bn.value; } else { state.bonus.payDay=bn.value; } renderBonus(); return; }
        var ba=ev.target.closest('[data-ba]'), bp=ev.target.closest('[data-bp]'), by=ev.target.closest('[data-by]');
        if(ba||bp||by){ var e=bonusEmpOf(ba||bp||by); if(e){ var en=bonusEntry(e); if(ba) en.amount=hanSuji(ba.value).replace(/[^0-9]/g,''); else if(bp) en.prevAfter=hanSuji(bp.value).replace(/[^0-9]/g,''); else en.ytd=hanSuji(by.value).replace(/[^0-9]/g,''); } renderBonus(); }
      });
    }

    // 設定 seg
    $('#set-seg').addEventListener('click',function(ev){ var b=ev.target.closest('.seg-b'); if(!b)return; $$('.seg-b',this).forEach(function(x){x.classList.toggle('on',x===b);}); var s=b.dataset.set;
      $('#set-company').style.display=s==='company'?'':'none'; $('#set-emp').style.display=s==='emp'?'':'none'; $('#set-design').style.display=s==='design'?'':'none';
      if(s==='emp'){ renderEmpMaster(); loadEmpProfiles(); } if(s==='design')renderDesign(); });
    // 従業員マスタ：絞り込み(在籍中/休暇中/退職者/全員)
    $('#emp-list').addEventListener('click',function(ev){ var f=ev.target.closest('[data-empfilter]'); if(!f)return; state.empFilter=f.dataset.empfilter; renderEmpMaster(); });
    /* ★削除した人の 畳みと「戻す」★ */
    $('#emp-list').addEventListener('click',function(ev){ var kt=ev.target.closest('[data-kesita-tgl]'); if(kt){ state.open['__kesita']=!state.open['__kesita']; renderEmpMaster(); return; } var km=ev.target.closest('[data-kesita-modosu]'); if(km){ kesitaWoModosu(+km.dataset.kesitaModosu); } });
    /* ═══ 会社マスタ7問（聞いて選ばす）の押し込み ═══
       ★1問ごとに保存★＝答えた瞬間に askSave()（途中で閉じても残る）。
       ★値の持ち主は state.company の1か所★＝下の一覧も同じ値を描く。 */
    var askHost=$('#ask-host');
    if(askHost){
      askHost.addEventListener('click',function(ev){
        var t=ev.target;
        var src=t.closest('[data-ask-src]');
        if(src){ uiModal({ title:'この数はどこから？', html:askSourceHTML(src.dataset.askSrc), buttons:[{label:'閉じる',val:true,primary:true}] }); return; }
        var wd=t.closest('[data-ask-wd]');
        if(wd){
          var i=+wd.dataset.askWd, hs=(state.company.holidays||[]).slice();
          var p=hs.indexOf(i); if(p>=0) hs.splice(p,1); else hs.push(i);
          state.company.holidays=hs.sort(function(a,b){return a-b;});
          askSave(); return;
        }
        var yn=t.closest('[data-ask-yn]');
        if(yn){ state.company.shahoKanyu=yn.dataset.askYn; askSave(); return; }
        var ed=t.closest('[data-ask-editk]');
        if(ed){ state._askEdit=state._askEdit||{}; state._askEdit[ed.dataset.askEditk]=true; renderAsk(); return; }
        var ok=t.closest('[data-ask-ok]');
        if(ok){
          if(ok.disabled) return;
          var k=ok.dataset.askOk;
          if(!state.company.askOk) state.company.askOk={};
          state.company.askOk[k]=true;
          if(state._askEdit) delete state._askEdit[k];
          askSave(); return;
        }
        var ag=t.closest('[data-ask-again]');
        if(ag){ state.company.askOk={}; state._askEdit={}; askSave(); return; }
      });
      /* 打った字・選んだ物は その場で入れて、その場で返す（★答えたら結果が出る★） */
      askImeBind(askHost);
      askHost.addEventListener('input',function(ev){
        var f=ev.target.dataset&&ev.target.dataset.ask; if(!f) return;
        /* ★任意の日を打つ欄は 締め日そのもの★（別の名前で 持たない） */
        if(f==='closeN'){ f='close'; }
        /* ★変換中は 一切 触らない★（触ると「株式会社」が「株式会 ゼは」になる） */
        if(askComposing()) return;
        var v=ev.target.value;
        if(f==='paydayDay'||f==='dailyWorkH'||f==='dailyWorkM'){
          var only=hanSuji(v).replace(/[^0-9]/g,'');
          if(only!==v){ v=only; ev.target.value=only; }   // 数字だけの欄は その場で直す（描き直さない）
        }
        state.company[f]=v;
        /* ★描き直さない★＝答えの1行と ボタンだけ書き換える（焦点を外さない） */
        var qq=ASK_Q().filter(function(x){return x.key===f;})[0];
        askLive(askHost, qq&&qq.answer&&qq.answer(), f, 'data-ask-src');
      });
      askHost.addEventListener('change',function(ev){
        var f=ev.target.dataset&&ev.target.dataset.ask; if(!f) return;
        if(f==='closeN'){ f='close'; }
        var val=ev.target.value;
        /* ★「任意」を選んだら 日を打つ欄を 出す★（選んだだけでは まだ 決まっていない） */
        if(f==='close'&&val==='other'){ state.company.close=''; state._closeOther=true; askSave(); return; }
        if(f==='close'){ state._closeOther=false; }
        state.company[f]=val;
        askSave();
      });
    }

    /* ★'name','addr' を外した★（2026-08-28）＝会社名と住所の持ち主は 入口の「会社の設定」。
       欄そのものを 読むだけの箱にしたので、ここで拾う物も 無い。 */
    ['close'].forEach(function(k){ var el=$('#c-'+k); if(el) el.addEventListener('input',function(){ state.company[k]=this.value; }); });
    var pr=$('#c-payrel'); if(pr) pr.addEventListener('change',function(){ state.company.paydayRel=this.value; updatePaydayPreview(); });
    var pd=$('#c-payday-day'); if(pd) pd.addEventListener('input',function(){ state.company.paydayDay=hanSuji(this.value).replace(/[^0-9末]/g,''); updatePaydayPreview(); });
    var pcy=$('#c-paycycle'); if(pcy) pcy.addEventListener('change',function(){ state.company.payCycle=this.value; payCycleNote(); renderAsk(); });
    /* ★N週の欄★（締め方の c-shimen と 同じ作り） */
    var pcn=$('#c-paycyclen'); if(pcn) pcn.addEventListener('input',function(){ state.company.payCycleN=hanSuji(this.value).replace(/[^0-9]/g,''); this.value=state.company.payCycleN; payCycleNote(); renderAsk(); });
    /* ★支給日（10,25 のように , で区切る）★＝数と , だけ通す（打っている途中は 直さない） */
    /* ★入れたら その場で 追いつく★（穴②と 同じ考え＝丸ごと 描き直さない） */
    var kp=$('#c-pref');
    if(kp) kp.addEventListener('change',function(){
      state.company.pref=this.value; persistSaveDebounced();
      renderAsk();                       /* 問いの 進み具合も その場で */
      var cho=$('#view-cho'); if(cho && cho.offsetParent) renderChoView();   /* ★名前は renderChoView★（renderCho は 無い＝実物で 確かめた） */
    });
    var pdy=$('#c-paydays'); if(pdy) pdy.addEventListener('input',function(){ var v=hanSuji(this.value).replace(/、/g,',').replace(/[^0-9,]/g,''); if(v!==this.value) this.value=v; state.company.payDays=v; payCycleNote(); renderAsk(); });
    var shm=$('#c-shime'); if(shm) shm.addEventListener('change',function(){ state.company.shimeMethod=this.value; shimeNote(); if(state.employees)renderInput(); });
    var shn=$('#c-shimen'); if(shn) shn.addEventListener('input',function(){ state.company.shimeN=this.value; shimeNote(); if(state.employees)renderInput(); });
    // 会社の決まり：項目チップ
    $('#rule-chips').addEventListener('click',function(ev){
      var ch=ev.target.closest('[data-rule]'); if(ch){ var k=ch.dataset.rule; if(!state.company.ruleOn)state.company.ruleOn={}; state.company.ruleOn[k]=!state.company.ruleOn[k]; renderRuleChips(); renderCompanyRules(); return; }
    });
    // 会社の決まり：曜日・外す・数値
    var rh=$('#rule-host');
    rh.addEventListener('click',function(ev){
      var rt=ev.target.closest('[data-rule-toggle]'); if(rt && !ev.target.closest('.help-i')){ if(!state._ruleOpen)state._ruleOpen={}; var rk=rt.dataset.ruleToggle; state._ruleOpen[rk]=!state._ruleOpen[rk]; renderCompanyRules(); return; } // 折りたたみ開閉(💡は除く)
      var wd=ev.target.closest('.wday'); if(wd){ var i=+wd.dataset.wd; var hs=state.company.holidays||[]; var p=hs.indexOf(i); if(p>=0)hs.splice(p,1); else hs.push(i); state.company.holidays=hs; renderCompanyRules(); return; }
      if(ev.target.closest('[data-coh-add]')){ state.company.companyHolidays=(state.company.companyHolidays||[]); state.company.companyHolidays.push(''); renderCompanyRules(); return; }
      var cd=ev.target.closest('[data-coh-del]'); if(cd){ (state.company.companyHolidays||[]).splice(+cd.dataset.cohDel,1); renderCompanyRules(); return; }
      var x=ev.target.closest('[data-rule-x]'); if(x){ state.company.ruleOn[x.dataset.ruleX]=false; renderRuleChips(); renderCompanyRules(); return; }
    });
    rh.addEventListener('input',function(ev){ if(ev.target.tagName==='SELECT'||ev.target.type==='checkbox')return; var f=ev.target.dataset.cf; if(!f) return;
      /* ★割増率・みなし時間は 小数を 残す（data-dec の 欄）★＝前は「137.5」が 1375 で 保存された（㉓）。点の 2つ目からは 捨てる（prTierSet と 同じ）。 */
      var dec=ev.target.hasAttribute('data-dec'), v=hanSuji(ev.target.value).replace(dec?/[^0-9.]/g:/[^0-9]/g,'');
      if(dec){ var dot=v.indexOf('.'); if(dot>=0) v=v.slice(0,dot+1)+v.slice(dot+1).replace(/\./g,''); }
      state.company[f]=v; });
    rh.addEventListener('change',function(ev){ if(ev.target.dataset.coh!=null){ state.company.companyHolidays=(state.company.companyHolidays||[]); state.company.companyHolidays[+ev.target.dataset.coh]=ev.target.value; return; } var f=ev.target.dataset.cf; if(f==='gyoshu'){ state.company.gyoshu=ev.target.value; return; } if(f==='shahoTiming'){ state.company.shahoTiming=ev.target.value; return; } if(f==='paymentDaysMethod'){ state.company.paymentDaysMethod=ev.target.value; return; } if(f==='kekkinMethod'){ state.company.kekkinMethod=ev.target.value; return; } if(f==='kanzenGekkyu'){ state.company.kanzenGekkyu=ev.target.checked; renderCompanyRules(); return; } if(f==='daikyuDeduct'){ state.company.daikyuDeduct=ev.target.checked; return; } if(f==='shakaTokutei'){ state.company.shakaTokutei=ev.target.checked; return; } if(f==='annualHolidays'||f==='dailyWorkH'||f==='dailyWorkM'||f==='rateOt'||f==='rateHoliday'||f==='rateNight'||f==='rateOver60') renderCompanyRules(); }); // 年間労働時間(32条)/割増率(37条)の黄警告をライブ更新
    /* ═══ 従業員マスタ7問（1人ずつ聞く）の押し込み ═══
       ★1問ごとに保存★／★給料の決め方は「これで」を押すまで入れない★ */
    var eaHost = $('#emp-ask-host');
    if (eaHost) {
      eaHost.addEventListener('click', function (ev) {
        var t = ev.target, e = empAskTarget();
        var add = t.closest('[data-eask-add]');
        if (add) {
          var ne = defEmp('従業員 ' + (state.employees.length + 1));
          state.employees.push(ne); state.open[ne.id] = true;
          state._empAskId = ne.id;
          empAskSave(); return;
        }
        var again = t.closest('[data-eask-again]');
        if (again) { (state.employees || []).forEach(function (x) { x.askOk = {}; }); state._empAskId = null; empAskSave(); return; }
        if (!e) return;
        var src = t.closest('[data-eask-src]');
        if (src) { uiModal({ title: 'この数はどこから？', html: empAskSourceHTML(src.dataset.easkSrc), buttons: [{ label: '閉じる', val: true, primary: true }] }); return; }
        var ct = t.closest('[data-eask-ct]');
        if (ct) {
          e.commuteType = ct.dataset.easkCt;
          if (e.commuteType === 'none') { e.commute = ''; e.commuteKm = ''; }
          empAskSave(); return;
        }
        var tc = t.closest('[data-eask-tc]');
        if (tc) { e.taxClass = tc.dataset.easkTc; empAskSave(); return; }
        var bk = t.closest('[data-eask-bank]');
        if (bk) { if (!e.askOk) e.askOk = {}; e.askOk.bank = true; empAskSave(); return; }
        var ed = t.closest('[data-eask-editk]');
        if (ed) { state._empAskEdit = state._empAskEdit || {}; state._empAskEdit[ed.dataset.easkEditk] = true; renderEmpAsk(); return; }
        var ok = t.closest('[data-eask-ok]');
        if (ok) {
          if (ok.disabled) return;
          var k = ok.dataset.easkOk;
          /* ★給料の決め方は ここで初めて入れる★（読んだ結果を人が見て押した時だけ＝勝手に確定しない） */
          if (k === 'pay') {
            var q = EMP_ASK_Q(e).filter(function (x) { return x.key === 'pay'; })[0];
            var a = q && q.answer && q.answer();
            if (a && a.pending) {
              Object.keys(a.pending).forEach(function (kk) { if (kk !== 'id' && kk !== 'askOk') e[kk] = a.pending[kk]; });
              if (state._empAskText) delete state._empAskText[e.id];
            }
          }
          if (!e.askOk) e.askOk = {};
          e.askOk[k] = true;
          if (state._empAskEdit) delete state._empAskEdit[k];
          empAskSave(); return;
        }
      });
      askImeBind(eaHost);
      eaHost.addEventListener('input', function (ev) {
        var f = ev.target.dataset && ev.target.dataset.eask; if (!f) return;
        var e = empAskTarget(); if (!e) return;
        /* ★変換中は 一切 触らない★（名前が「山田 太」で切れる） */
        if (askComposing()) return;
        var v = ev.target.value;
        if (f === 'payText') { state._empAskText = state._empAskText || {}; state._empAskText[e.id] = v; }
        else {
          if (f === 'commute' || f === 'commuteKm' || f === 'fuyou') {
            var only = hanSuji(v).replace(/[^0-9]/g, '');
            if (only !== v) { v = only; ev.target.value = only; }
          }
          e[f] = v;
        }
        /* ★描き直さない★＝答えの1行と ボタンだけ書き換える（焦点を外さない） */
        var qq = EMP_ASK_Q(e).filter(function (x) { return x.key === f || (f === 'payText' && x.key === 'pay'); })[0];
        askLive(eaHost, qq && qq.answer && qq.answer(), (qq && qq.key) || f, 'data-eask-src');
      });
      eaHost.addEventListener('change', function (ev) {
        var f = ev.target.dataset && ev.target.dataset.eask; if (!f) return;
        var e = empAskTarget(); if (!e) return;
        if (f === 'payText') return;
        e[f] = ev.target.value;
        empAskSave();
      });
    }

    $('#b-add-emp').addEventListener('click',function(){ var e=defEmp('従業員 '+(state.employees.length+1)); state.employees.push(e); state.open[e.id]=true; if($('#emp-search'))$('#emp-search').value=''; renderEmpMaster(); });
    (function(){ var es=$('#emp-search'); if(es) es.addEventListener('input', filterEmpSearch); })(); // 氏名検索(UX#9)

    // 従業員マスタ操作
    var el=$('#emp-list');
  /* ★★従業員を 消すのは ここ 1か所★★（2026-09-15 司さん「いらん従業員なら 消せや 倉庫に 残すな」）
     ★なぜ 1か所に したか★＝★消す道が 2本 在った★
       ㋐「この従業員を削除」ボタン（門 3つ・Web明細リンクを 失効・保存する）
       ㋑★カードを 左にスワイプ★（★門は「最低1名」だけ★）
     ⇒ ㋑は ★確定した 明細が 在る人も 消せた★（賃金台帳＝労基法108条／2026-08-09 の 決め）
       ★Web明細の リンクを 失効させず★（＝お金の 紙が 見られる まま 残る）
       ★保存も 呼ばず★（＝画面から 消えても 倉庫に 残り得る）
     ⇒ ★片方だけ 直すと もう片方から 同じ事が 起きる★ので ★入口を 1つに した★。
     ★消す物★ ①名簿から 抜く ②Web明細の リンクを 失効 ③★その人の 給与明細を 倉庫からも 消す★
     ★③の 訳★＝消せるのは ★確定した 明細が 1か月も 無い人★だけ＝★未確定しか 消えない★。
       （法で 残す 物＝★確定した★賃金台帳。実測でも 本番の 孤児 9行は ★確定済み 0行★）
     ★消せたか どうかは 倉庫の 返事で 言う★＝★「消しました」と 言って 消えていない を 作らない★。 */
  /* ★確定した 明細が 在る人の「削除」★（2026-10-20・司さん「消せんのもいかん」・taiketsu 3回）
     ★消さない 物★＝人の 行（pay_employees）と 確定の 明細＝賃金台帳・源泉徴収票・年度更新に これまで 通り 出る。Web明細も 触らない（今の 退職者と 同じ＝誰が 開けるかは 変えない）。
     ★門 3つ★（退職日の 欄は 今ある 物＝新しい 日付の 入力を 作らない＝確定済みの 額を 動かす 道を 足さない）
       ①退職日が 入っている（無ければ 詳細設定へ 案内）
       ②★退職月の 給与が 確定済み★＝退職月 ∈ 確定した 月 かつ 退職月 ＝ 確定した 最後の 月
         （taiketsu 3回目＝「最後の 確定月 以降」だけだと 未確定の 退職月が 振込から 黙って 落ちた・206,521円）
         （退職月より 後に 確定が 在ると、取り消し→確定し直しで 後の 月が 台帳から 落ちる）
       ③退職月 ＜ 今日の 月（手元の 日付）
     ★保存が 落ちたら★＝印を 戻して ★もう一度 保存★（OK を 押した 時の 500ms の 保存が 先に 印つきで 届く 事が 在る＝戻した 中身で 上書きする）。
       客の 字は 中の 言葉（conflict 等）を 出さず、閉じるまで 残る 箱（uiAlert）で 言う。 */
  function _jimotoHi(){ var d=new Date(); return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2); }
  function _kesitaHozon(modosu, na, shippaiJi){
    return Promise.resolve().then(function(){ return persistSave(); })
      .catch(function(_e){ return { ok:false, reason:(_e&&_e.message)||'throw' }; })
      .then(function(h){
        if(h && h.ok !== false) return true;
        console.error('★削除した人の 保存が 落ちた＝戻して 保存し直す★', h&&h.reason);
        modosu(); renderEmpMaster();
        return Promise.resolve().then(function(){ return persistSave(); })
          .catch(function(_e){ return { ok:false }; })
          .then(function(h2){
            uiAlert(shippaiJi + (h2 && h2.ok !== false ? '' : String.fromCharCode(10) + '戻した内容もクラウドに保存できていません。画面を開き直して、「' + na + '」さんの状態を確かめてください。'));
            return false;
          });
      });
  }
  /* 退職月の 給与を 払う日（YYYY-MM-DD）＝支給日と 振込日（振込を 作る 道 furiDateOf＝その月だけ 決めた 日も 含む）の 遅い方。
     ★読めなければ null（消させない側に 倒す）★＝支給日の 欄が 読めない（空・全角・99）時、payDateObj は 25日を 返すので 先に 見る（taiketsu 10-23） */
  function kesuShiharaibi(ym){
    try{
      var ctx={ company: state.company, month: ym, otHist: state._otHist };
      if(!PM().payDayReadable || !PM().payDayReadable(ctx)) return null;
      var p=PM().payDateObj(ctx); if(!p) return null;
      var fz=furiDateOf(ym); if(!fz || !/^\d{4}-\d{2}-\d{2}$/.test(String(fz.ymd||''))) return null;
      var pd=p.y+'-'+('0'+p.m).slice(-2)+'-'+('0'+p.d).slice(-2);
      return [pd, fz.ymd].sort().pop();
    }catch(e){ return null; }
  }
  function kesitaNiSuru(i, cmz){
    var emp=state.employees[i]; if(!emp) return;
    var na=emp.name||'この従業員';
    var t=String(emp.taishokuYmd||''); var tym=t.slice(0,7);
    var saigo=cmz[cmz.length-1];
    if(!/^\d{4}-\d{2}-\d{2}$/.test(t)){ uiAlert('「'+na+'」さんには確定した給与明細が '+cmz.length+'か月分あります。削除するには、先にカードの「詳細設定 → 在籍・勤務」で退職日を入れてください（給与明細と賃金台帳は法律で保存するため残します）。'); return; }
    if(tym<saigo){ uiAlert('退職日（'+t+'）が、確定した最後の月（'+saigo+'）より前です。退職日を直してから削除してください。'); return; }
    if(cmz.indexOf(tym)<0){ uiAlert('退職月（'+tym+'）の給与を確定してから削除できます（確定前に消すと、その月の振込に出なくなるため）。' + String.fromCharCode(10) + '退職月に支払う給与が無い方は、削除せず「退職者」のままにしてください（給与を払っていない月を確定しないでください）。'); return; }
    if(tym>=todayYm()){ uiAlert('退職月（'+tym+'）が終わってから削除できます。'); return; }
    /* ★退職月の 給与を 払う日が 過ぎてから★（taiketsu 10-23 本番前＝翌月払いの 会社で 払う日より 前に 消すと、その 給与の 振込から 黙って 落ちた）
       振込は 今の 名簿から 作る（退職の 人を 外す）＝削除で 退職に 変わると その月の 振込に 出ない。払う日・振込日の 遅い方の 翌日から 消せる。 */
    var shiharai=kesuShiharaibi(tym);
    if(!shiharai || _jimotoHi().slice(0,10)<=shiharai){ uiAlert('退職月（'+tym+'）の 給与を 払う日'+(shiharai?'（'+shiharai+'）':'')+'が 過ぎてから 削除できます（払う前に 消すと、その 給与の 振込に 出なくなるため）。'); return; }
    uiConfirm('「'+na+'」を一覧から削除します（退職日 '+t+'）。' + String.fromCharCode(10) + '確定した給与明細（'+cmz.length+'か月分）と賃金台帳は法律で保存するため残り、台帳・源泉徴収票には出ます。設定の「退職者」→「削除した人」から戻せます。').then(function(ok){
      if(!ok) return;
      var maeRet=!!emp.retired;
      emp.retired=true; emp.kesita=_jimotoHi();
      renderEmpMaster();
      _kesitaHozon(function(){ delete emp.kesita; emp.retired=maeRet; }, na,
        '「'+na+'」を削除できませんでした（クラウドに保存できませんでした）。元に戻しました。通信を確かめて、もう一度「削除」を押してください。');
    });
  }
  function kesitaWoModosu(i){
    var emp=state.employees[i]; if(!emp||!kesitaKa(emp)) return;
    var na=emp.name||'この従業員', mae=emp.kesita;
    delete emp.kesita; renderEmpMaster();
    _kesitaHozon(function(){ emp.kesita=mae; }, na,
      '「'+na+'」を戻せませんでした（クラウドに保存できませんでした）。通信を確かめて、もう一度「戻す」を押してください。');
  }
  /* ★確定した 記録が 在る・読めない 時の 字★（DAICHO-KIE 12-25）
     ★退職日を 先に★＝退職日 無しの「退職にする」は 未払いの 賞与が 振込から 名指し 無しで 外れる（taishokuKubun） */
  function kesenaiJi(emp, k){
    if(!(k && k.ok)) return '確定した記録があるか確かめられなかったので、削除していません。通信を確かめて、もう一度「削除」を押してください。';
    var aru=[['給与',k.getsuji],['賞与',k.shoyo],['源泉徴収票',k.gensen],['年末調整の申告',k.nencho]].filter(function(x){ return x[1]>0; }).map(function(x){ return x[0]+x[1]+'件'; }).join('・');
    return '「'+(emp.name||'この従業員')+'」さんには確定した記録があります（'+aru+'）。保存が必要なため削除できません。' + String.fromCharCode(10)
      + (emp.retired ? '「退職者」のままにしてください。' : '辞めた方は、先に「詳細設定 → 在籍・勤務」で退職日を入れてから「退職にする」を押してください。');
  }
  var KESENAI_DAI='削除できません';
  /* ★★消すのを やめて 名簿へ 戻す 口は ここ 1つ★★（2026-12-25 KESHI-KARA）
     ⑴未送信の 印を 先に 立てる ⑵写しを 書き直して 保存（persistSave）＝閉じても 次に 送り直す ⑶★返事を 待ってから★ 窓を 出す（最長15秒）
     ★前の 形★ 写しは 人が 抜けた まま＝開き直すと 差分削除で 人が 消えた／保存の 返事を 見ずに「戻しました」と 言った。
     kuchi＝押した 時の 口（会社）。★待つ 間に 別の 会社で 入り直したら 戻さない★（前の 会社の 人を 混ぜない） */
  function modoshiHozon(emp, i, kuchi, ji){
    if(kuchi && kuchi!=='?' && _stateKuchi && _stateKuchi!=='?' && _stateKuchi!==kuchi){ console.error('★口が 替わった＝前の 会社の 人は 戻さない★'); return Promise.resolve(false); }
    if(!state.employees.some(function(e){ return e.id===emp.id; })) state.employees.splice(Math.min(i,state.employees.length),0,emp);
    renderEmpMaster();
    _henshuNo++; _syncMeta.dirty=true; _saveSyncMeta();
    var t=null, ms=(typeof window.__KIROKU_MACHI_MS__==='number') ? window.__KIROKU_MACHI_MS__ : 15000;
    var hozon=Promise.resolve().then(function(){ return persistSave(); }).catch(function(e){ return { ok:false, reason:(e&&e.message)||'throw' }; });
    return Promise.race([hozon, new Promise(function(ok){ t=setTimeout(function(){ ok({ ok:false, reason:'返事が 来ない' }); }, ms); })]).then(function(h){
      clearTimeout(t);
      var todoita=!!(h && h.ok!==false), LF=String.fromCharCode(10);
      if(!todoita) console.error('★戻した 人が まだ クラウドに 届いて いない★', h&&h.reason);
      uiAlert(ji + (todoita ? '' : LF + '戻した内容はまだクラウドに保存できていません。' + ((h&&h.reason)==='conflict'
        ? '最新を読み込んで、「'+(emp.name||'この従業員')+'」さんがいるか確かめてください。' : 'この画面を閉じずに、通信を確かめてください。')), KESENAI_DAI);
      return todoita;
    });
  }
  function kesuWoYameru(emp, i, k, kuchi){
    return modoshiHozon(emp, i, kuchi, '「'+(emp.name||'この従業員')+'」さんの削除をやめ、名簿に戻しました。' + String.fromCharCode(10) + kesenaiJi(emp, k));
  }
  var _kesuChuu=false;   /* ★確かめて いる 間の 2度押しを 受けない★ */
  /* 記録が 無いと 確かめられた 時だけ その人の 今の 番号を 返す（待つ 間に 並びが 変わる＝id で 探し直す）。他は -1 */
  function kesuTashikameru(id){
    var p=(window.Store&&Store.kirokuOf) ? Store.kirokuOf(id).catch(function(e){ return { ok:false, naze:String(e&&e.message||e) }; }) : Promise.resolve({ ok:false, naze:'口が 無い' });
    return p.then(function(k){
      var j=state.employees.findIndex(function(e){ return e.id===id; }); if(j<0) return -1;
      if(!k.ok || Store.kirokuAru(k)){
        if(!k.ok) console.warn('★記録を 確かめられない＝消さない★', k.naze);
        uiAlert(kesenaiJi(state.employees[j], k), KESENAI_DAI); return -1;
      }
      if(activeEmps().length<=1&&!state.employees[j].retired){ uiAlert('稼働中は最低1名必要です'); return -1; }
      return j;
    });
  }
  function empKesu(i){
    var emp=state.employees[i]; if(!emp) return;
    if(activeEmps().length<=1&&!emp.retired){ uiAlert('稼働中は最低1名必要です'); return; }
    var cmz=confirmedMonthsOf(emp);
    if(cmz.length){ kesitaNiSuru(i, cmz); return; }
    if(_kesuChuu) return; _kesuChuu=true;
    var _kid=emp.id; toast('確定した記録がないか確かめています…');
    kesuTashikameru(_kid).then(function(j){
      if(j<0) return -1;
      return uiConfirm('「'+(emp.name||'この従業員')+'」を削除します。元に戻せません。' + String.fromCharCode(10) + '（給与明細を確定したことがない方だけ削除できます）').then(function(ok){ if(!ok) return -1; toast('確定した記録がないか確かめています…'); return kesuTashikameru(_kid); });
    }).catch(function(e){ console.error(e); uiAlert(kesenaiJi(emp, null), KESENAI_DAI); return -1; }).then(function(j){
      _kesuChuu=false;
      if(j<0) return;
      i=j; emp=state.employees[j];
      var id=emp.id, na=(emp.name||'従業員'), _kuchiMae=_stateKuchi;
      /* ★★★『言う のも 消える のも ★済んでから★』★★★（2026-09-28・指示役1 と 決めた）
         ★★前の 形（★嘘を 言って いました★）★★
           ⑴`unpublishMeisai(id)`（★リンクを 失効★）／⑵`splice`＋描き直し
           ⑶`persistSaveDebounced()`（★500ms 後／★返事を 1回も 見ない★）
           ⑷★無条件で★「『◯◯』を 削除しました」
           ⇒ ★★倉庫へ 消しが 行って いなくても ★同じ 字が 出ます★★
           ⇒ ★★＝`:5520` の 覚書（★消せたか どうかは 倉庫の 返事で 言う★）が ★人の 行では 守られて いなかった★★
         ★★今の 形★★
           ⑴★画面から 抜く（押した 感じ）／その 行の ボタンは 止める★
           ⑵★`persistSave()` の 返事を 待つ★（★転ばない 約束＝必ず `{ok,reason}`★）
           ⑶★★`ok:false` なら ★元の 位置に 戻して★ 描き直す★★
              ＝★★画面と 倉庫が 食い違った まま に しない★★（★開き直すと 人が 戻って 見える のを 作らない★）
              ＝★★だから 客の 字は ★2つで 足ります★★（★『この端末から 消しました』は 要らない★）
           ⑷★★`ok` の 時だけ★ リンクの 失効・明細・鍵を 消す★★
              ＝★★戻す 可能性が 在る のに 先に 消しては いけません★★（★順が 大事★）
           ⑸★客の 字は 2つ／★6通りの 中身は 出しへ★★
         ★★列が 在る ので 重なりません★★（今日 入れた 直し）／`Debounced` を 使わない＝★客が 押した 1回の 決め★ */
      /* ★★★★ボタンを 止める のは ★やめました（飾りに なる ので）★★★★（2026-09-28）
         ★指示役1 の 案★ … ★二度 押されない ように その 行の ボタンを `disabled` に する★
         ★私が 書いた 字★ … 名札で 引く 形（★その 名札は 私が 今 作った 物★）
         ★★数えたら その 名札は ★私が 書いた その 1か所だけ★★★
           ＝★本物の ボタンは `class="m-del-emp"`★（`:5660` が それで 拾って います）
           ⇒ ★★＝★永久に 何も 見つけない＝★静かに 死ぬ 飾り★★★
         ★なぜ 直さず 外すか★
           ⑴★押した 感じは ★もう 在ります★★＝★札が その場で 消えます（`splice`＋描き直し）★
           ⑵★同じ 人を 二度 押せません★＝★札が もう 無い★
           ⇒ ★★＝要らない 部品★＝★『1押しで 出来て いた 物に 手順を 足すな』★★
         ★★＝『口を 確かめずに 書いた コードは 静かに 死ぬ』を ★門が 捕まえました★★
           （★黙って 空を 返す 受け皿★を 見る 門が 赤に しました）
         ★★＋もう 1つ 学びました★★ … ★覚書に ★本物に 見える 字★を 書くと
           ★字だけ 見る 門は 見本と 本物の 別が 付きません★
           ⇒ ★★＝★言葉で 言う★（この 段落が その 形）★★ */
      state.employees.splice(i,1); renderEmpMaster();
      var _modosu = function(naze){
        console.error('★人を 消せませんでした＝画面に 戻します★', naze);
        return modoshiHozon(emp, i, _kuchiMae, '「'+na+'」を消せませんでした（'+(naze||'理由不明')+'）。もう一度「削除」を押してください');
      };
      /* ★★★`window.` を 見ては いけません★★★（2026-09-28・★動く 画面で 数えた★）
         ★私が 最初に 書いた 字★ … `window.persistSave` が 在れば 呼ぶ
         ★動く 画面で 数えた 結果★ … ★`window.persistSave` ＝ undefined／`window.persistSaveDebounced` ＝ undefined★
           （`kyuyo/js/app.js` は ★2行目から 全体が 包み（IIFE）の 中★＝★窓には 出て いません★）
         ⇒ ★★＝私の 枝は ★毎回『口が ありません』に 落ちて★ ★消した 人を 毎回 戻して いました★★★
           （実測＝`soshitsu-ui` で 「⑤画面に 残り ★1人★」／8 passed, 2 failed）
         ⇒ ★★＝★包みの 中から は ★そのまま 呼ぶ★★★
         ★★＋この 紙の 中に 同じ 形が ★52か所★ 在ります★★（`if(window.persistSaveDebounced)…`）
           ＝★★どれも 1つも 走って いません＝★別件として 直します★★ */
      var _hozon = Promise.resolve().then(function(){ return persistSave(); })
        .catch(function(_e){ return { ok:false, reason:(_e&&_e.message)||'保存が 落ちました' }; });
      _hozon.then(function(h){
        if(!(h && h.ok !== false)){ return _modosu((h&&h.reason)||'クラウドに 届いて いません'); }
        /* ★保存の ok だけでは 人が 消えたと 言えない★＝倉庫を 読んで 確かめてから 明細を 消す（KESHI-KARA） */
        toast('「'+na+'」を削除しています…');
        return ((window.Store&&Store.kesuHito) ? Store.kesuHito(id, state.employees.length) : Promise.resolve({ ok:false, naze:'口が 無い' }))
          .catch(function(e){ return { ok:false, naze:String(e&&e.message||e) }; }).then(function(kh){
        if(!(kh && kh.ok===true)){
          console.error('★人の 行が 消えたか 確かめられない＝明細は 消さない★', kh&&kh.naze);
          return modoshiHozon(emp, i, _kuchiMae, '「'+na+'」さんが消えたか確かめられなかったので、名簿に戻しました。給与明細は消していません。通信を確かめて、もう一度「削除」を押してください。');
        }
        /* ★★ここから 先は ★倉庫から 人が 消えた 後★★★＝リンク・明細・鍵を 片づける */
        if(!(window.Store&&Store.deletePayslipsOf)){
          toast('「'+na+'」を削除しました。給与明細は消せませんでした（画面を開き直して、もう一度「削除」を押してください）');
          return null;
        }
        /* ★同じ 1押しで「明細」と「Web明細の 鍵」を どちらも 消す★（2026-09-18）
           ★訳★＝unpublishMeisai は ★リンクを 殺すだけで 行は 残る★。
             テスト線で 数えたら ★公開 78行 中 73行が「もう 居ない 人」★＝残骸が 貯まり続けて いた。
             ⇒ ★人を 消したら 鍵も 消す★。紙(pay_meisai_docs)は ★お金の 記録＝残す★（先の 決め）。
           ★押す回数は 増やさない★＝[[feedback_dont_add_steps_to_what_worked]]。
           ★★2026-09-28 追記＝この 覚書を ★私が 一度 消しました★★
             ＝書き直す 時に ★元の 字を 150字で 切って 見て いた★ ので 落ちた。
             ★同じ 切り方で ★`uiAlert` の 1文（辞めた方は「退職にする」を押してください）も 消えました★★
             ⇒ ★★実測＝`integration.mjs` が ★6段 赤★（★1段の 赤が 5段を 連れた★）★★
             ⇒ ★★＝『出しを 自分で 切ったら 書く』／★切った 字から 書き直すな★★ */
        return Store.deletePayslipsOf(id).then(function(r){
          /* ★止まった＝人を 名簿へ 戻す。リンクの 失効・鍵は ok の 後だけ★（戻した 人の Web明細を 切らない） */
          if(!(r&&r.ok)){ console.error('★明細を 消さずに 止めた★', r&&r.naze); return kesuWoYameru(emp, i, r&&r.kakutei ? r.kiroku : null, _kuchiMae).then(function(){ return null; }); }
          if(window.Store&&Store.unpublishMeisai){ try{ Store.unpublishMeisai(id); }catch(_){} }
          if(!(window.Store&&Store.deleteMeisaiPubOf)) return { r:r, p:{ ok:true, n:0, souko:false } };
          return Store.deleteMeisaiPubOf(id).then(function(p){ return { r:r, p:p }; })
            .catch(function(e){ return { r:r, p:{ ok:false, n:0, naze:String(e&&e.message||e) } }; });
        }).then(function(x){
          if(!x) return null;
          var r=x.r, p=x.p;
          /* ★★客の 字は 2つ／★中身は 出しへ★★★（指示役1 の ②）
             ＝★『全部 済んだ』か『済んで いない』★／★人の 行・明細・鍵 の 3つの ok は console へ★ */
          var subete = !!(r && r.ok) && !!(p && p.ok);
          console.log('★人を 消した … 人の行 ok／明細 ' + ((r&&r.ok)?'ok':'ng') + '（' + ((r&&r.n)||0) + '件・クラウド '
            + ((r&&r.souko)?'あり':'なし') + '）／鍵 ' + ((p&&p.ok)?'ok':'ng') + '（' + ((p&&p.n)||0) + '件）');
          if(subete){
            toast('「'+na+'」を削除しました'+((r&&r.souko)?'':'（この端末のみ）'));   /* 残す＝画面からは 先に 消えるので、倉庫から 消え終わった 事は この字でしか 分からない */
          } else {
            var nokori=[];
            if(!(r&&r.ok)) nokori.push('給与明細（'+((r&&r.naze)||'理由不明')+'）');
            if(!(p&&p.ok)) nokori.push('Web明細の登録（'+((p&&p.naze)||'理由不明')+'）');
            toast('「'+na+'」は消しましたが、'+nokori.join('と')+'が残りました。もう一度「削除」を押してください');
          }
          return null;
        });
        });
      }).catch(function(err){
        /* ★★ここまで 来たら 人の 行は 消えて います★★＝★戻しません（消えたのは 本当）★
           ＝★但し 黙りません★ */
        console.error('★人は 消えたが 後片づけが 落ちました★', err);
        toast('「'+na+'」は消しましたが、後片づけが落ちました（'+((err&&err.message)||'理由不明')+'）。もう一度「削除」を押してください');
      });
    });
  }


    el.addEventListener('click',function(ev){
      if(ev.target.dataset.showret){ state.showRetired=!state.showRetired; renderEmpMaster(); return; }
      var dtg=ev.target.closest('[data-dtoggle]'); if(dtg){ var de=state.employees[+dtg.dataset.dtoggle]; state.open['D'+de.id]=!state.open['D'+de.id]; renderEmpMaster(); return; } // 詳細設定の開閉
      var dsb=ev.target.closest('[data-dsub]'); if(dsb){ var pp=String(dsb.dataset.dsub).split(':'); var dse=state.employees[+pp[0]]; if(dse){ var kk='DS'+dse.id+pp[1]; state.open[kk]=!state.open[kk]; renderEmpMaster(); } return; } // 詳細のサブ折畳
      var mu=ev.target.closest('[data-moveup]'); if(mu){ moveEmp(+mu.dataset.moveup,-1); return; }
      var md=ev.target.closest('[data-movedn]'); if(md){ moveEmp(+md.dataset.movedn,1); return; }
      if(ev.target.dataset.goleave!=null){ var gl=+ev.target.dataset.goleave; var ge=state.employees[gl]; state.open[ge.id]=true; state.open['D'+ge.id]=true; renderEmpMaster(); return; } // カードの詳細(就業状況)を開く=1経路に集約
      if(ev.target.dataset.goretire!=null){ var gr=+ev.target.dataset.goretire; if(activeEmps().length<=1){ uiAlert('稼働中は最低1名必要です'); return; } uiConfirm((state.employees[gr].name||'この従業員')+' を退職にします。給与計算・印刷の対象から外れます（データは残ります）。').then(function(ok){ if(!ok)return; state.employees[gr].retired=true; state.employees[gr].retiredYmd=state.month; renderEmpMaster(); }); return; }
      var pdl=ev.target.closest('[data-patdel]'); if(pdl){ var pdid=pdl.dataset.patdel; uiConfirm('この給与パターンを削除しますか？（適用済みの従業員の設定は変わりません）').then(function(ok){ if(!ok)return; state.payPatterns=(state.payPatterns||[]).filter(function(x){return x.id!==pdid;}); renderEmpMaster(); }); return; } // パターン削除
      if(ev.target.closest('.pat-bulk')){ openBulkPatternApply(); return; } // 給与パターンを複数人へ一括適用
      var pim=ev.target.closest('[data-profimport]'); if(pim){ if(importEmpProfile(pim.dataset.profimport)){ renderEmpMaster(); } return; } // 本人の振込先を取り込む
      if(ev.target.closest('[data-profimportall]')){ var did=false; pendingProfileEmps().slice().forEach(function(e){ if(importEmpProfile(e.id)) did=true; }); if(did){ renderEmpMaster(); } return; } // 全員の振込先を取り込む
      var card=ev.target.closest('.mco');
      var tg=ev.target.closest('[data-toggle]');
      if(tg){ var ti=+tg.dataset.toggle; var e=state.employees[ti]; state.open[e.id]=!state.open[e.id]; renderEmpMaster(); return; }
      if(!card) return; var i=+card.dataset.i; var emp=state.employees[i];
      var shd=ev.target.closest('[data-shd]'); if(shd){ if(!state.open)state.open={}; var kk='SHD'+emp.id; state.open[kk]=!state.open[kk]; renderEmpMaster(); return; } // 社保「詳しく」開閉
      var sm=ev.target.closest('.sh-mode'); if(sm){ if(!emp.shaho)emp.shaho={months:[]}; emp.shaho.mode=sm.dataset.mode; if(sm.dataset.mode==='auto'&&state.open){ delete state.open['SHD'+emp.id]; } /* 自動選択で「詳しく」を畳む */ if(sm.dataset.mode==='teiji'){ autoFillTeijiMonths(emp, renderEmpMaster); } else { renderEmpMaster(); } return; }
      if(ev.target.dataset.refetch){ autoFillTeijiMonths(emp, renderEmpMaster); return; }
      if(ev.target.dataset.apply){ var ak=ev.target.dataset.apply; if(!emp.apply)emp.apply={}; emp.apply[ak]=(emp.apply[ak]===false)?true:false; renderEmpMaster(); return; }
      if(ev.target.dataset.sttype!=null){ emp.shortTimeType=ev.target.dataset.sttype; delete emp.shortTime; renderEmpMaster(); return; } // 勤務区分(通常/パート/短時間労働者)
      var shfx=ev.target.closest('[data-shfixed]'); if(shfx){ if(!emp.shaho)emp.shaho={months:[]}; emp.shaho.fixedChanged=(shfx.dataset.v==='1'); renderEmpMaster(); return; } // 固定給変動 はい/いいえ
      if(ev.target.dataset.rtik){ emp.residentTaxIkkatsu=!emp.residentTaxIkkatsu; renderEmpMaster(); return; }
      if(ev.target.dataset.taxc){ emp.taxClass=ev.target.dataset.taxc; renderEmpMaster(); return; }
      if(ev.target.dataset.emptype){ emp.employmentType=ev.target.dataset.emptype; renderEmpMaster(); return; } // 雇用形態(従業員/業務委託)。控除はcalc.jsが単一ソースで判定=applyは不変(戻すと回帰)
      if(ev.target.dataset.jumincol){ emp.juminCollect=ev.target.dataset.jumincol; renderEmpMaster(); return; } // 住民税の徴収区分(給与支払報告書 総括表の内訳用)
      if(ev.target.dataset.honnin){ var hk=ev.target.dataset.honnin; // 本人の人的加算(甲欄+1)。寡婦↔ひとり親は排他
        if(hk==='shogai') emp.honninShogai=!emp.honninShogai;
        else if(hk==='kinrou') emp.honninKinrou=!emp.honninKinrou;
        else { emp.honninKafuHitorioya=(emp.honninKafuHitorioya===hk)?'':hk; }
        renderEmpMaster(); return; }
      if(ev.target.classList.contains('wb-chip')){ var wlab=ev.target.dataset.wb; emp.wbInclude=emp.wbInclude||[]; emp.wbExclude=emp.wbExclude||[];
        if(isInBasis(emp,wlab)){ emp.wbInclude=emp.wbInclude.filter(function(x){return x!==wlab;}); if(emp.wbExclude.indexOf(wlab)<0)emp.wbExclude.push(wlab); }
        else { emp.wbExclude=emp.wbExclude.filter(function(x){return x!==wlab;}); if(emp.wbInclude.indexOf(wlab)<0)emp.wbInclude.push(wlab); }
        renderEmpMaster(); return; }
      /* ★家族（被扶養者）を 足す／消す★（2026-09-08）
         被扶養者(異動)届に 要る＝人数では 出せない。★空の1人ぶんを 足すだけ★（勝手に 埋めない）。 */
      var kzA = ev.target.closest('[data-kzadd]');
      if (kzA) { var ea = state.employees[+kzA.dataset.kzadd];
        if (ea) { ea.kazoku = ea.kazoku || []; ea.kazoku.push({ kanji: '', kana: '', seiKanji: '', meiKanji: '', seiKana: '', meiKana: '', birthYmd: '', seibetsu: '', zokugara: '', doukyo: null, zip: '', jusho: '', shunyu: '', shokugyo: '', nattaYmd: '', nattaRiyu: '', idou: '1', yametaYmd: '', yametaRiyu: '', bikou: '' });
          renderEmpMaster(); }
        return; }
      var kzD = ev.target.closest('[data-kzdel]');
      if (kzD) { var dp = String(kzD.dataset.kzdel).split(':'); var ed = state.employees[+dp[0]];
        if (ed && ed.kazoku) { ed.kazoku.splice(+dp[1], 1); renderEmpMaster(); }
        return; }

      if(ev.target.classList.contains('chip')){ var key=ev.target.dataset.chip, lab=ev.target.dataset.lab; var arr=emp[key]; var idx=arr.findIndex(function(x){return x.label===lab;}); if(idx>=0)arr.splice(idx,1); else arr.push({label:lab,value:'0'}); renderEmpMaster(); return; }
      if(ev.target.classList.contains('ac-btn')){ var g=ev.target.dataset.g; var inp=ev.target.previousElementSibling; var val=(inp.value||'').trim(); if(val){ emp[g].push({label:val,value:'0'}); renderEmpMaster(); } return; }
      if(ev.target.classList.contains('parse-go')){ var pp=PPARSE(); var pin=ev.target.previousElementSibling; var ptxt=(pin&&pin.value||'').trim(); if(!ptxt)return; // 雑入力→解釈→数字例つき確認
        var r=pp?pp.parse(ptxt):{ok:false};
        if(!r.ok){ uiAlert('「'+ptxt+'」から給料の決め方を読み取れませんでした。\n例：時給1200 ／ 月給25万 ／ 売上の3.5割か時給1200の高い方 ／ 1件1500円'); return; }
        var body='読み取り：'+r.summary+'\n\n'+parseExampleText(r)+(r.unrecognized?'\n\n※「'+r.unrecognized+'」は読み取れませんでした（あとで手で足せます）':'');
        uiModal({ title:'この内容でいいですか？', msg:body, buttons:[{label:'キャンセル',val:false},{label:'この内容で設定',val:true,primary:true}] }).then(function(ok){ if(!ok)return; applyParse(emp,r); renderEmpMaster(); });
        return; }
      if(ev.target.classList.contains('pat-save')){ uiPrompt('パターン名を入力','','例：ドライバー・事務・バイト').then(function(nm){ nm=(nm||'').trim(); if(!nm)return; if(!state.payPatterns)state.payPatterns=[]; state.payPatterns.push(makePayPattern(emp,nm)); renderEmpMaster(); }); return; } // 給与パターン保存
      if(ev.target.closest('[data-pradd]')){ ensurePayRule(emp).variable.parts.push({type:'hourly',amount:''}); renderEmpMaster(); return; } // カスタム給: 部品追加
      var prd=ev.target.closest('[data-prdel]'); if(prd){ ensurePayRule(emp).variable.parts.splice(+String(prd.dataset.prdel).split(':')[1],1); renderEmpMaster(); return; } // 部品削除
      var prta=ev.target.closest('[data-prtieradd]'); if(prta){ var _tp=ensurePayRule(emp).variable.parts[+String(prta.dataset.prtieradd).split(':')[1]]; if(_tp){ if(!_tp.tiers||!_tp.tiers.length)_tp.tiers=[{from:0,rate:''}]; _tp.tiers.push({from:'',rate:''}); } renderEmpMaster(); return; } // 段追加
      var prtd=ev.target.closest('[data-prtierdel]'); if(prtd){ var _pp=String(prtd.dataset.prtierdel).split(':'); var _tp2=ensurePayRule(emp).variable.parts[+_pp[1]]; if(_tp2&&_tp2.tiers)_tp2.tiers.splice(+_pp[2],1); renderEmpMaster(); return; } // 段削除
      if(ev.target.classList.contains('m-retire')){ if(!emp.retired){ uiConfirm((emp.name||'この従業員')+' を退職にします。給与計算・印刷の対象から外れます（データは残ります）。').then(function(ok){ if(!ok)return; emp.retired=true; emp.retiredYmd=state.month; state.open[emp.id]=false; renderEmpMaster(); }); } else { emp.retired=false; renderEmpMaster(); } return; }
      if(ev.target.classList.contains('m-del-emp')){ empKesu(i); return; }
    });
    el.addEventListener('change',function(ev){
      var card=ev.target.closest('.mco'); if(!card)return; var i=+card.dataset.i; var emp=state.employees[i];
      /* ★家族（被扶養者）の 打ち込み★（2026-09-08）
         印は data-kz="従業員の番号:家族の番号:欄の名前"。
         ★同居／別居は 1/0 の 字で 来る★ので 真偽に 直して しまう（lib が そう 受け取る）。 */
      var kzf=ev.target.closest('[data-kz]');
      if(kzf){ var kp=String(kzf.dataset.kz).split(':'); var ke=state.employees[+kp[0]];
        if(ke&&ke.kazoku&&ke.kazoku[+kp[1]]){ var fld=kp[2], v=ev.target.value;
          if(fld==='doukyo') ke.kazoku[+kp[1]].doukyo = (v==='')?null:(v==='1');
          else if(fld==='shunyu') ke.kazoku[+kp[1]].shunyu = hanSuji(v).replace(/[^0-9]/g,'');
          else ke.kazoku[+kp[1]][fld]=v;
          /* ★★姓と 名を こちらで 繋ぐ（2026-09-14 司さん）★★
             届出の 決まり＝漢字は ★全角スペース 1個★・カナは ★半角スペース 1個★。
             ★人に 区切りを 打たせない★＝打ったのは 姓と 名だけ。ここで 組み立てる。
             ★片方だけの 時は 区切りを 入れない★（空白で 終わる字を 送らない）。 */
          if(/^(sei|mei)(Kanji|Kana)$/.test(fld)){
            var kk=ke.kazoku[+kp[1]];
            [['Kanji','kanji','　'],['Kana','kana',' ']].forEach(function(z){
              var se=String(kk['sei'+z[0]]!=null?kk['sei'+z[0]]:'').trim();
              var me=String(kk['mei'+z[0]]!=null?kk['mei'+z[0]]:'').trim();
              if(kk['sei'+z[0]]==null && kk['mei'+z[0]]==null) return;  /* まだ 分けていない人は 触らない */
              kk[z[1]] = (se&&me)?(se+z[2]+me):(se||me);
            });
          }
        /* ★続柄を 変えると 職業と 理由の 選択肢が 変わる★（配偶者 4つ・それ以外 6つ）
           描き直さないと 前の 表のままで ★年金機構に 弾かれる値★が 残る。
           打つ欄（名前・住所）では 描き直さない＝★打っている 途中で 消える★のを 避ける。 */
        /* ★異動の別を 変えると 聞く欄が 変わる★（2026-09-14）
           減った→「外れた日／外れた理由」／変わった→「何を 変えたか」。
           描き直さないと ★選んだのに 欄が 出てこない★＝出せない物を 出せると 見せる形に なる。 */
        if(fld==='zokugara'||fld==='idou'){ renderEmpMaster(); }
 }
        return; }
      if(ev.target.classList.contains('sh-days')){ renderEmpMaster(); return; }
      if(ev.target.classList.contains('pat-apply')){ var pid=ev.target.value; if(!pid){ renderEmpMaster(); return; } var pat=(state.payPatterns||[]).find(function(x){return x.id===pid;}); if(pat){ uiConfirm('「'+pat.name+'」を '+(emp.name||'この従業員')+' に適用します。給与形態・決め方・支給/控除項目が置き換わります（氏名・扶養・通勤などは変わりません）。よろしいですか？').then(function(ok){ if(!ok){ renderEmpMaster(); return; } applyPayPattern(emp,pat); renderEmpMaster(); }); } return; } // 給与パターン適用
      // カスタム給の決め方(mode/部品type/固定給/部品金額)。data-f無しなので先に処理
      if(ev.target.dataset.prmode!=null){ ensurePayRule(emp).variable.mode=ev.target.value; renderEmpMaster(); return; }
      var prt=ev.target.closest('[data-prtype]'); if(prt){ var _pt=ensurePayRule(emp).variable.parts[+String(prt.dataset.prtype).split(':')[1]]; if(_pt){ _pt.type=prt.value; if(prt.value==='tiered'&&(!_pt.tiers||!_pt.tiers.length))_pt.tiers=[{from:0,rate:''},{from:'',rate:''}]; } renderEmpMaster(); return; }
      var prtc=ev.target.closest('[data-prtier]'); if(prtc){ prTierSet(emp,prtc.dataset.prtier,prtc.value); refreshShaho(i); return; } // 段の下限/率(change)
      if(ev.target.dataset.prfixed!=null){ ensurePayRule(emp).fixed=String(num(ev.target.value)); renderEmpMaster(); return; }
      var pra=ev.target.closest('[data-pramt]'); if(pra){ var _pa=ensurePayRule(emp).variable.parts[+String(pra.dataset.pramt).split(':')[1]]; if(_pa)_pa.amount=String(num(pra.value)); renderEmpMaster(); return; }
      /* ★★変動があった月（随時改定）は ここで 受ける（2026-09-16）★★
         ★前は `input` の 側に 書いて いた★＝★1度も 保存されて いなかった★。
         訳＝この欄は `type=hidden`＋`data-ym` で、★js/ym-picker.js が 隣に 作る select★が
           `change` を 出す（ym-picker.js 100行）。★`input` は 出ません★。
         ⇒ ★選んでも state に 入らない★
           ⇒ gekkakuRows（3146）の 門「s.henkoYm が 在る」で ★全員 落ちる★
           ⇒ ★★月額変更届が 誰も 出せない★★（実測 2026-09-16・描き直すと 欄が 空に 戻る）
         ★同じ 形を 3つ 数えた★ … 賞与支給月（data-bn・5098 change）＝効く／
           従前の 改定月（data-f・この listener）＝効く／★変動月だけ input 側＝壊れて いた★
         ★見張り★＝kyuyo/tests/ym-hozon.test.mjs（data-ym の 欄が change 側に 在るか） */
      if(ev.target.classList.contains('sh-henko')){
        var _c=ev.target.closest('.mco'); if(_c){ var _i=+_c.dataset.i, _e=state.employees[_i];
          if(_e){ if(!_e.shaho)_e.shaho={months:[]}; _e.shaho.henkoYm=ev.target.value; refreshZuiji(_i);
 } }
        return; }
      var f=ev.target.dataset.f; if(!f)return;
      if((f==='dept'||f==='role')&&ev.target.value==='__new'){ var label=f==='dept'?'部署':'役職'; var fld=f; uiPrompt('新しい'+label+'名を入力').then(function(nv){ nv=(nv||'').trim(); if(nv){ var list=fld==='dept'?state.depts:state.roles; if(list.indexOf(nv)<0)list.push(nv); emp[fld]=nv; } renderEmpMaster(); }); return; }
      emp[f]=ev.target.value; if(ev.target.classList.contains('num')){ emp[f]=String(num(ev.target.value)); ev.target.value=fmtN(emp[f]); }
      if(f==='workStatus'){ if(!emp.apply)emp.apply={}; var off=(emp.workStatus==='sankyu'||emp.workStatus==='ikukyu'); ['health','pension','kaigo'].forEach(function(k){ if(off) emp.apply[k]=false; else delete emp.apply[k]; }); }
      /* ★県は その場で 追いつかせる★（2026-09-03 穴②）＝警告の箱と 社会保険の 自動計算だけ 更新。
         丸ごと 描き直すと ★開いていた 札が 閉じる★ので しない。 */
      if(f==='pref'){ refreshEmpWarn(); refreshShaho(i); }
      if(f==='payType'||f==='dept'||f==='role'||f==='commuteType'||f==='workStatus'||f==='residentTaxMode'||f==='residentTaxAnnual'||f==='taishokuYmd'||f==='minWageReduce'||f==='houshuKubun') renderEmpMaster(); // minWageReduce=最賃警告再判定 / houshuKubun=源泉区分の注記・源泉プレビュー更新
    });
    el.addEventListener('input',function(ev){ var card=ev.target.closest('.mco'); if(!card)return; var i=+card.dataset.i; var emp=state.employees[i]; var t=ev.target;
      if(!emp.shaho)emp.shaho={mode:'teiji',months:[]};
      // カスタム給の固定給/部品金額を入力中に反映(再描画せずフォーカス維持)+社保ヒーロー更新
      if(t.dataset.prfixed!=null){ ensurePayRule(emp).fixed=(t.value===''?'':String(num(t.value))); refreshShaho(i); return; } // ★入力中も num（2026-11-06＝前は 数字以外を 消して 全角が 空・小数点が 消えた＝離れずに 閉じると その まま 保存）
      var _prai=t.closest('[data-pramt]'); if(_prai){ var _pav=ensurePayRule(emp).variable.parts[+String(_prai.dataset.pramt).split(':')[1]]; if(_pav)_pav.amount=(t.value===''?'':String(num(t.value))); refreshShaho(i); return; } // ★率 0.7 が 07＝7% に なっていた（2026-11-06）
      var _prti=t.closest('[data-prtier]'); if(_prti){ prTierSet(emp,_prti.dataset.prtier,t.value); refreshShaho(i); return; } // 段の下限/率(入力中・フォーカス維持)
      if(t.classList.contains('sh-pay')||t.classList.contains('sh-days')){ var k=+t.dataset.k; emp.shaho.months[k]=emp.shaho.months[k]||{}; emp.shaho.months[k][t.classList.contains('sh-pay')?'pay':'days']=t.value; refreshShaho(i); return; }
      if(t.classList.contains('sh-mikomi')){ emp.shaho.mikomi=t.value; refreshShaho(i); return; }
      if(t.classList.contains('sh-manual')){ emp.shaho.manual=t.value; refreshShaho(i); return; }
      if(t.classList.contains('sh-prevhyojun')){ emp.shaho.prevHyojun=t.value; refreshZuiji(i); return; }
      var f=t.dataset.f; if(f&&!t.matches('select')) emp[f]=t.value; var nm=card.querySelector('.mco-nm'); if(f==='name'&&nm)nm.textContent=t.value||'（無名）';
      // 基本給/時給/歩合/通勤等の変更で「社会保険(自動)」ヒーローを即再計算(タブ切替まで古い額が出るのを防ぐ)
      if(f==='base'||f==='hourly'||f==='commissionAmt'||f==='hourlyGuarantee'||f==='commute'||f==='commuteKm') refreshShaho(i); });
    // 従業員カードを左スワイプで削除
    var swX=0,swY=0,swCard=null;
    el.addEventListener('touchstart',function(ev){ swCard=ev.target.closest('.mco'); if(swCard){ swX=ev.touches[0].clientX; swY=ev.touches[0].clientY; } },{passive:true});
    el.addEventListener('touchend',function(ev){ if(!swCard)return; var c=swCard; swCard=null; var dx=ev.changedTouches[0].clientX-swX, dy=ev.changedTouches[0].clientY-swY;
      if(dx<-60 && Math.abs(dy)<40){ empKesu(+c.dataset.i); } });   /* ★ボタンと 同じ 1か所を 通す★＝門も 後始末も 同じ */

    // 入力 accordion
    var il=$('#input-list');
    il.addEventListener('click',function(e){
      if(e.target.classList.contains('econf')){ var eci=+e.target.dataset.econf; var emc=state.employees[eci]; if(!emc) return;
        if(!e.target.checked){ // 「未確定に戻す」=凍結解除(freee型)。再計算で保存値が変わりうるので確認
          uiConfirm('「確認済」を外すと、この月の保存内容（賃金台帳・年末調整の集計）が現在の入力で再計算・更新される場合があります。よろしいですか？').then(function(ok){ if(!ok){ renderInput(); return; } setConfirm(emc.id,false); renderInput(); persistSaveDebounced(); });
          return;
        }
        // ★都道府県が未選択の人は確認済みにしない（黙って東京の率で凍結させない）
        if(!String(emc.pref||'').trim()){
          e.target.checked=false;
          uiAlert(PW().prefMissingText());   /* ★文は lib 1か所★（同じ事を 2か所に 書かない・2026-09-03） */
          return; }
        /* ★㉔ 金額が 読めない 人は 確認済みに しない★（0円で 凍結させない）＝文は lib 1か所 */
        var _ymc=yomenaiOf(emc);
        if(_ymc.length){ e.target.checked=false; uiAlert(PW().yomenaiText(_ymc)); return; }
        /* ★★2026-09-25 直した（司さん「1人だけ修正の時も わざわざ 全員確定せないかんのか？」）★★
           ★前★ … `saveMonthlyPayslips()`（★force 無し★）→ `setConfirm(true)` の順
             ⇒ ★1回目は まだ 確定前なので `confirmed:false` で 書き★、
               `persistSave()` の 末尾の 2回目は ★確定済みなので 凍結で スキップ★
             ⇒ ★倉庫は `confirmed:false` の まま＝賃金台帳・年末調整に 出ない★（実測 8→8）
             ★覚書には「一括『今月を確定』と 同じ順」と 書いて あったが、
               ★一括は `force=true`・こちらは 無し★＝★順は 同じでも 結果が 違った★
           ★今★ … ★先に 確定を 立て、その人 1人だけ 名指しで 書く★
             ＝★`confirmed:true` で 倉庫に 届く★／★他の 人の 確定済みの 月には 触らない★
           ★Web明細への 公開は これまで どおり「今月を確定」だけ★（★1人の 確認では 公開しない★） */
        /* ★歯止め★＝「今月を確定」と 同じ（倉庫を 読めて いない 間は 確定しない） */
        if(soukoMachi()||soukoNG()){ e.target.checked=false; kakuteiTometa(soukoNG()?'yomi':'tsushin'); return; }
        /* ★画面が 最新かを 確かめてから 付ける★（KAKUTEI-FURUI）＝返事まで 箱は 付けない */
        e.target.checked=false;
        var _ecId=emc.id;
        kakuteiTashikame(state.month, _ecId, function(){
          setConfirm(_ecId, true); try{ saveMonthlyPayslips(false, _ecId); }catch(_){} renderInput(); persistSave(); });
        return; }
      if(e.target.dataset.reviewonly!=null){ state._reviewOnly=e.target.checked; state._inputPage=0; renderInput(); return; }
      var ipg=e.target.closest('[data-ipage]'); if(ipg){ state._inputPage=(+state._inputPage||0)+(+ipg.dataset.ipage); renderInput(); var top=$('#input-list .in-pager')||$('#input-list'); if(top&&top.scrollIntoView) try{ top.scrollIntoView({block:'start'}); }catch(_){ } return; }
      var ivw=e.target.closest('[data-ivw]'); if(ivw){ state.inputView=ivw.dataset.ivw==='table'?'table':'card'; renderInput(); return; }
      /* ★この月の確定を 取り消す★（2026-09-07 司さん「やって」）
         ★戻すのは 3つ★＝①全員の 確認済 を外す ②Web明細から その月を 下げる
                         ③下書きに 戻る（賃金台帳・年調の 集計対象から 外れる）
         ★入力した 金額は 消さない★＝下書きに 戻すだけ（消したい人は 人ごとに 直す）。
         ★倉庫が 消えたか どうかを そのまま 言う★＝「消しました」と 言って 消えていない、を 作らない
         （2026-08-21 に Web明細で 踏んだ型＝約束の 失敗を 黙って 捨てない）。 */
      var umb=e.target.closest('[data-undo-month]');
      if(umb && (soukoMachi()||soukoNG())){ toast('クラウドに つながらないので、確定は まだ 取り消していません。「もう一度 読み込む」を 押してください。'); return; }   /* ★歯止め★ */
      if(umb){ uiConfirm(UNDO_MONTH_MSG).then(function(ok){
          if(!ok) return;
          var ym=state.month;
          /* ★その月に 確定して いる 人は 在籍外でも 外す★（司さん 10-12「外したとおり確定を外す」・taiketsu＝先に 退職日を 直してから 月を 取り消すと 確定のまま 残った） */
          state.employees.forEach(function(emp){ if(isActiveInMonth(emp,ym) || (state.confirmed[ym] && state.confirmed[ym][emp.id])) setConfirm(emp.id,false); });
          persistSave(); renderInput();
          /* ★明細の 結果を 待ってから 札を 出す★（taiketsu 10-12＝明細が 落ちても 緑の「確定を取り消しました」が 出て 帯と 逆を 言った） */
          /* ★在籍の 人の 明細と 在籍外の 人の 確定外しの 両方を 待つ★（どちらが 落ちても 帯と 札が 逆を 言わない） */
          var _yasumu = function(p){ return Promise.resolve(p).then(function(){}, function(){}); };
          var _hzP = Promise.all([_yasumu(_saigoSlipP), _yasumu(_saigoZgP)]);
          /* ★待ちに 上限★（taiketsu 10-12【5】＝明細が 返らないと 札が 1枚も 出なかった）。過ぎたら「まだ 終わって いません」と 言う（落ちたら 帯が 言う） */
          var _hzMs = (typeof window.__HAZUSHI_MACHI_MS__==='number') ? window.__HAZUSHI_MACHI_MS__ : 15000;
          var _hzIu = function(fudaFn){ var _owari=false; var _tm=setTimeout(function(){ if(_owari) return; _owari=true;
              toast('下書きに 戻しました。確定の 取り消しの クラウドへの 保存が まだ 終わって いません（通信を 確かめて ください。落ちたら 下の 帯で 言います）。'); }, _hzMs);
            var go=function(){ clearTimeout(_tm); if(_owari) return; _owari=true; var n=0; _hazushiOchiN(); for(var k in _hazushi){ if(_hazushi[k]==='ochi' && k.indexOf(ym+'|')===0) n++; }
            if(n>0) toast('下書きに 戻しましたが、'+n+'名分の 確定の 取り消しを クラウドに 保存できて いません（賃金台帳・年末調整には まだ 確定のまま 入っています）。下の 帯を 見てください。');
            else fudaFn(); }; Promise.resolve(_hzP).then(go, go); };
          if(!(window.Store&&Store.unpublishMonth)){ toast('この月を 下書きに 戻しました。Web明細からは 下げられていません'); return; }
          /* ★失敗の 受け皿は .catch で 書く★＝家の 書き方に そろえる
             （scripts/silent-catch.mjs が 見ているのは .catch の 形。
               then の 2つ目でも 動くが、★見張りから 見えない書き方を しない★） */
          Store.unpublishMonth(ym).then(function(r){ _hzIu(function(){
            if(r&&r.ok) toast('この月の確定を取り消しました'+(r.n?'（Web明細から '+r.n+'件 下げました）':'（Web明細に この月は ありませんでした）'));
            else toast('下書きに戻しました。Web明細からは 下げられていません（'+((r&&r.err)||'理由不明')+'）。もう一度 押してください。');
          }); }).catch(function(err){ _hzIu(function(){
            toast('下書きに戻しました。Web明細からは 下げられていません（'+((err&&err.message)||'理由不明')+'）。もう一度 押してください。');
          }); });
        }); return; }

      var cmb=e.target.closest('[data-confirm-month]');
      /* ★歯止め★（2026-10-14 taiketsu）＝灰色（soukoTomeru）だけで 守らない。賞与・取り消しと 同じ 形 */
      if(cmb && (soukoMachi()||soukoNG())){ toast('クラウドに つながらないので、今月は まだ 確定していません。「もう一度 読み込む」を 押してください。'); return; }
      /* ★歯止め（㉔・2026-11-09）★＝県が未選択・金額が読めない も 灰色だけで 守らない（前は 押した 時に 見ていなかった） */
      if(cmb){ var _pm=PW().prefStats(activeEmployees(), ctxOf()); var _yh=yomenaiTsukiHito();
        if(_pm.missingCount){ uiAlert(PW().prefMissingText()); return; }
        if(_yh.length){ uiAlert(_yh.length+'名の 金額が 読めないので、今月は まだ 確定していません（'+_yh.slice(0,5).map(function(x){ return x.name||'名前なし'; }).join('・')+(_yh.length>5?' ほか':'')+'）。\n'+PW().yomenaiText(yomenaiOf(_yh[0]))); return; } }
      /* ★確定＝その場で従業員に公開される。月ごとに取り消す道が無いので、確認を1枚 挟む。
         「取り消せる」と誤解させない＝取り消せないことを、そのまま書く。 */
      if(cmb){ var _kmYm=state.month; uiConfirm(CONFIRM_MONTH_MSG).then(function(ok){
          if(!ok) return;
          /* ★画面が 最新かを 確かめてから 確定の 処理を 走らせる★（KAKUTEI-FURUI） */
          kakuteiTashikame(_kmYm, null, function(){
          state.employees.forEach(function(emp){ if(isActiveInMonth(emp,state.month)) setConfirm(emp.id,true); });
          /* ★★★保存を ★待ってから★ 札を 出す＝★札は 1枚★★★★（2026-09-28・指示役1）
             ★前は こう だった★ … `try{ saveMonthlyPayslips(true); }catch(_){}` の 直後に 公開して 札を 出す。
               ⇒ ★中は 約束＝`try/catch` は ★1つも 掴みません★★
               ⇒ ★保存が 落ちても 公開は 通る（紙は 画面の 値から 作る）★
               ⇒ ★緑と 赤が 争い ★後の 方が 前を 黙って 消して いた★★（上の 覚書に 実測）
             ★今は こう する★ … ★落ちた 人数を 数えて ★1枚の 文★に 入れる★
             ★お金の 判じは 1文字も 変えて いません★（★札と 順番だけ★） */
          var _maeKei = _saveFailKei; _saveFailDamaru++;
          var _kakuteiP;
          try{ _kakuteiP = saveMonthlyPayslips(true); }catch(_){ _kakuteiP = null; }
          var _kmWeb = state.month;   /* ★台帳へ 送った 月★（待つ 間に 開いている月は 替わる） */
          persistSave(); renderInput();
          var _tsugi = function(){
            var _ochita = _saveFailKei - _maeKei;
            var _ato = (_ochita > 0) ? ('。但し ' + _ochita + '名分は 台帳・年末調整に 入って いません（もう一度 確定してください）') : '';
            // ★確定した月は自動で従業員のWeb明細に公開(会社が「Web明細で公開」を押さなくても、従業員はいつでもどの月でも閲覧可)
            var _kami = kakuteiKami(_kmWeb); if(_kami.nashi.length) _ato += '。但し ' + _kami.nashi.slice(0,3).join('・') + (_kami.nashi.length>3?' ほか':'') + ' のWeb明細は出せていません';
            return publishMeisaiNow(false,{silent:true, items:_kami.items}).then(function(n){
              toast('今月を確定しました' + (n?'（従業員のWeb明細に公開）':'') + _ato);
            }, function(){
              /* ★確定は出来たが 公開は出来なかった★を はっきり分けて言う */
              toast('今月を確定しました。従業員のWeb明細には公開できていません' + _ato);
            });
          };
          var _shimai = function(){ _saveFailDamaru--; };
          (_kakuteiP && typeof _kakuteiP.then === 'function' ? _kakuteiP : Promise.resolve())
            .then(_tsugi, _tsugi).then(_shimai, _shimai);
          });
        }); return; }
      var fs=e.target.closest('[data-fillsche]');
      if(fs){ var sd=fs.dataset.fillsche;
        var hasManual=state.employees.some(function(emp){ if(!isActiveInMonth(emp,state.month))return false; var mi=kinIdx(emp,/出勤/); return mi>=0 && emp.kintai[mi].value!=='' && emp.kintai[mi].value!=null && String(emp.kintai[mi].value)!==String(sd); });
        var doFill=function(){ state.employees.forEach(function(emp){ if(!isActiveInMonth(emp,state.month))return; ensureKintai(emp); var oi=kinIdx(emp,/出勤/); if(oi>=0) emp.kintai[oi].value=sd; }); renderInput(); };
        if(hasManual){ uiConfirm('手入力した出勤日数がある人も含めて、全員の出勤を所定（'+sd+'日）で上書きします。よろしいですか？').then(function(ok){ if(ok)doFill(); }); } else { doFill(); }
        return; }
      if(e.target.closest('[data-csvimport]')){ var kf=$('#kintai-file'); if(kf){ kf.value=''; kf.click(); } return; }
      if(e.target.closest('[data-ledger-import]')){ var lb=e.target.closest('[data-ledger-import]'); lb.disabled=true; var ol=lb.textContent; lb.textContent='読み込み中…'; importLedgerForMonth().then(function(){ /* renderInputで再描画済み。失敗時はボタンを戻す */ if(lb&&lb.parentNode){ lb.disabled=false; lb.textContent=ol; } }); return; }
      if(e.target.closest('[data-migrate]')){ var mf0=$('#migrate-file'); if(mf0){ mf0.value=''; mf0.click(); } return; }
      var tg=e.target.closest('[data-toggle]');
      if(tg){ var i=+tg.dataset.toggle; var emp=state.employees[i]; state.open['I'+emp.id]=!state.open['I'+emp.id]; il.querySelector('.acc[data-i="'+i+'"]').classList.toggle('open'); return; }
      var wm=e.target.closest('.wi-mode'); if(wm){ var c1=e.target.closest('.acc'); var ci1=+c1.dataset.i; var em1=state.employees[ci1]; if(!em1.warimashi)em1.warimashi={}; em1.warimashi.mode=wm.dataset.wm; renderInput(); return; }
      if(e.target.closest('[data-dladd]')){ var dai=+e.target.closest('[data-dladd]').dataset.dladd; var dae=state.employees[dai]; if(dae){ if(!dae.dailyEntries)dae.dailyEntries=[]; dae.dailyEntries.push({ymd:'',hm:'',amount:''}); renderInput(); } return; } // 日別: 日を追加
      var dld=e.target.closest('[data-dldel]'); if(dld){ var dp2=String(dld.dataset.dldel).split(':'); var dde=state.employees[+dp2[0]]; if(dde&&dde.dailyEntries){ dde.dailyEntries.splice(+dp2[1],1); renderInput(); } return; } // 日別: 日を削除
      if(e.target.dataset.add){ var ai=+e.target.dataset.i, g=e.target.dataset.add; state.employees[ai][g].push({label:'',value:''}); renderInput(); return; }
      if(e.target.classList.contains('m-del')&&e.target.closest('#input-list')){ var card=e.target.closest('.acc'); var ci=+card.dataset.i; var g=e.target.dataset.g, ri=+e.target.dataset.ri; state.employees[ci][g].splice(ri,1); renderInput(); return; }
    });
    /* 探す 欄＝打ち終わって 少し 待ってから 描き直し、欄に 戻る（打っている 最中に 欄が 消えない 様に） */
    /* ★2026-10-23 taiketsu S1★ 日本語の 変換中（isComposing）に 描き直すと 欄が 作り直され 打っている 字が 壊れる
       ＝変換中は 描かず、変換が 決まった 時（compositionend）に 描く。待つ 間に 変換が 始まった 時も 描かない。 */
    var _iqT=null;
    function iqKaku(t){
      state._inputQ=t.value; state._inputPage=0;
      if(_iqT) clearTimeout(_iqT);
      _iqT=setTimeout(function(){ _iqT=null; var a=$('#input-list [data-inputq]'); if(a && a._henkan) return; renderInput(); var q=$('#input-list [data-inputq]'); if(q){ try{ q.focus(); var L=q.value.length; q.setSelectionRange(L,L); }catch(_){ } } },250);
    }
    il.addEventListener('compositionstart',function(e){ if(e.target.dataset && e.target.dataset.inputq!=null) e.target._henkan=true; });
    il.addEventListener('compositionend',function(e){ if(e.target.dataset==null || e.target.dataset.inputq==null) return; e.target._henkan=false; iqKaku(e.target); });
    il.addEventListener('input',function(e){
      if(e.target.dataset==null || e.target.dataset.inputq==null) return;
      if(e.isComposing || e.target._henkan) return;
      iqKaku(e.target);
    });
    il.addEventListener('input',function(e){ var card=e.target.closest('.acc,.trow'); if(!card)return; var ci=+card.dataset.i; var emp=state.employees[ci];
      var dl=e.target.closest('[data-dl]'); if(dl){ var dpp=String(dl.dataset.dl).split(':'); if(emp.dailyEntries&&emp.dailyEntries[+dpp[1]]){ var f2=dpp[2]; emp.dailyEntries[+dpp[1]][f2]=(f2==='amount')?hanSuji(e.target.value).replace(/[^0-9]/g,''):e.target.value; } return; } // 日別入力(再描画せずフォーカス維持)
      if(e.target.classList.contains('wk-f')){ emp[e.target.dataset.wkf]=hanSuji(e.target.value).replace(/[^0-9]/g,''); refreshCard(ci); return; }
      if(e.target.classList.contains('cm-f')){ emp[e.target.dataset.cmf]=hanSuji(e.target.value).replace(/[^0-9]/g,''); refreshCard(ci); return; }
      if(e.target.classList.contains('wi-f')){ if(!emp.warimashi)emp.warimashi={}; emp.warimashi[e.target.dataset.wk]=hanSuji(e.target.value).replace(/[^0-9]/g,''); refreshCard(ci); return; }
      if(e.target.classList.contains('wi-df')){ if(!emp.warimashi)emp.warimashi={}; if(!emp.warimashi.detail)emp.warimashi.detail={}; var wd=e.target.dataset.wd; emp.warimashi.detail[wd]=emp.warimashi.detail[wd]||{h:'',m:''}; emp.warimashi.detail[wd][e.target.dataset.dp]=hanSuji(e.target.value).replace(/[^0-9]/g,''); refreshCard(ci); return; }
      var g=e.target.dataset.g, ri=+e.target.dataset.ri, f=e.target.dataset.f;
      /* ★★自動計算の 行に 打たれた★★（2026-09-20 司さんの 決め＝「注意文 出せや」）
         ★前★ … 打てる／字は 残る／合計は 動かない／画面を 出て 戻るまで ★食い違ったまま★
         ★今★ … ⑴★打った 字を その場で 戻す★（★画面と 中身を 食い違わせない★）
                 ⑵★欄の すぐ下に 文を 出す★（★消えない／場所は 先に 取ってある＝画面が 動かない★）
         ★出し方の 訳★ … 世の中の 調べ（NN/g）＝★消える 知らせ（toast）は フォームの 誤りに 向かない★
           （見逃す／支援技術に 伝わらない）。★自分たちの アプリにも 同じ形は 0件だった★。 */
      if(g==='shikyu'&&f==='value'&&emp&&emp[g]&&emp[g][ri]){
        var _jk=jidouGyou(emp[g][ri].label);
        if(_jk){
          e.target.value = emp[g][ri].value;                 /* ★中の 数に 戻す★ */
          var _nt=card.querySelector('[data-note="'+g+':'+ri+'"]');
          if(_nt) _nt.textContent = jidouNote(emp, _jk);
          return;
        }
      }
      /* ★★ここから 下は ★人が 中身を 打ち変えた★ 所★★（2026-09-21・司さんの 決め ⑵）
         ★上の 自動計算の 枝は ★字を 戻すだけ★で 中身を 変えない★ので ここより 前で 帰ります。
         ⇒ ★確定済みの 月を 打ったら 印を 付け、保存を 促す★
           ＝★★『開いた』では 動かない／『打った』時だけ 紙と 記録に 届く★★
         ★確定して いない 人には 何も しません★（今までどおり） */
      if(emp && state.confirmed && state.confirmed[state.month] && state.confirmed[state.month][emp.id]){
        naoshitaShirushi(state.month, emp.id);
      }
      if(e.target.classList.contains('ck-gb')){emp[g][ri].genbutsu=e.target.checked;refreshCard(ci);return;}   /* ★現物の印★（2026-09-03） */
      if(e.target.classList.contains('ck')){emp[g][ri].hikazei=e.target.checked;refreshCard(ci);return;} if(g&&!isNaN(ri)&&f){emp[g][ri][f]=e.target.value;refreshCard(ci);} });

    // 一覧/集計
    $$('.seg-b[data-view]').forEach(function(b){ b.addEventListener('click',function(){ $$('.seg-b[data-view]').forEach(function(x){x.classList.toggle('on',x===b);}); var v=b.dataset.view; state.listView=v; $('#view-list').style.display=v==='list'?'':'none'; $('#view-sum').style.display=v==='sum'?'':'none'; var vc=$('#view-cho'); if(vc)vc.style.display=v==='cho'?'':'none'; var vn=$('#view-nen'); if(vn)vn.style.display=v==='nen'?'':'none'; renderListActive(); }); });
    // 年末調整ビュー: 入力(申告)ハンドラ
    var vnen=$('#view-nen'); if(vnen) vnen.addEventListener('input',function(e){ var f=e.target.closest('[data-nf]'); if(!f)return; if(f.tagName==='SELECT'||f.type==='checkbox')return; /* checkbox/selectはchangeに任せ二重発火を防ぐ */ nenSetField(f.dataset.eid, f.dataset.nf, f.value); nenRefreshEmp(f.dataset.eid); });
    if(vnen) vnen.addEventListener('change',function(e){ var f=e.target.closest('[data-nf]'); if(!f)return; if(f.tagName==='SELECT'||f.type==='checkbox'){ nenSetField(f.dataset.eid, f.dataset.nf, f.type==='checkbox'?f.checked:f.value); nenRefreshEmp(f.dataset.eid); } });
    if(vnen) vnen.addEventListener('click',function(e){ if(e.target.closest('[data-choyomi]')){ choYomiNaosu(); return; } var t=e.target.closest('[data-ntoggle]'); if(t){ var b=$('#nen-detail-'+t.dataset.ntoggle); if(b){ var op=b.style.display==='none'; b.style.display=op?'':'none'; t.textContent=op?'閉じる ▲':'年調の申告入力 ▾'; } return; }
      if(e.target.closest('[data-nenreflectall]')){ // 過不足を対象月の給与明細に反映(各人の過不足を凍結してe.nenchoAdjに保存)
        if(!choMon('nen')) return;
        if(nenTomeru()) return;
        var rM=state.month, did=0; (state._nenEmps||[]).forEach(function(em){ var c=nenCompute(nenAggregate(state._nenRecs,em.id), nenStore(em.id)); if(c && c.res.kabusoku!==0){ em.nenchoAdj={ ym:rM, amount:c.res.kabusoku }; did++; } });
        if(did){ renderNenView(); } else uiAlert('反映する人がいません'); return; }
      if(e.target.closest('[data-nenreflectclear]')){ if(!choMon('nen')) return; var cM=state.month, cn=0; (state._nenEmps||[]).forEach(function(em){ if(em.nenchoAdj && em.nenchoAdj.ym===cM){ em.nenchoAdj=null; cn++; } });
        if(cn){ renderNenView(); } return; }
      if(e.target.closest('[data-nendecl-import-all]')){ var ndAll=NDcl(); if(!ndAll) return; var iYomi=choMon('nen'); if(!iYomi) return;
        uiConfirm('提出された本人のWeb申告を、対象の従業員にまとめて取り込みます。\n各人の申告入力欄は本人の申告内容で置き換わります（手入力していた分は上書きされます）。よろしいですか？').then(function(ok){ if(!ok) return;
          if(!choMon('nen', iYomi)) return;
          var did=0; (state._nenEmps||[]).forEach(function(em){ var dc=(state._nenDecls||{})[em.id]; if(dc&&dc.decl){ ndAll.applyToNencho(nenStore(em.id), dc.decl); did++; } });
          if(did){ renderNenView(); } });
        return; } // 提出分を全員まとめて取り込む(一括=上書きになるため確認)
      var imp=e.target.closest('[data-nendecl-import]'); if(imp){ var ieid=imp.dataset.nendeclImport, dd=(state._nenDecls||{})[ieid], nd2=NDcl();
        if(dd&&dd.decl&&nd2){ nd2.applyToNencho(nenStore(ieid), dd.decl); // 従業員の申告をn.*へ反映(従業員の申告を正とする)
          var det=$('#nen-detail-'+ieid); if(det&&det.style.display==='none'){ det.style.display=''; var tg=vnen.querySelector('[data-ntoggle="'+ieid+'"]'); if(tg)tg.textContent='閉じる ▲'; } // 反映を見せるため開く
          nenRefreshDetail(ieid); nenRefreshEmp(ieid);
          imp.textContent='取り込み済み ✓'; imp.style.background='#EAF7F0'; imp.style.color='#2E7D54'; } // 反映済みを明示(再クリックで再取り込み可)
        return; }
      var yn=e.target.closest('[data-nfbool]'); if(yn){ var ynk=yn.dataset.nfbool, yne=yn.dataset.eid, ynv=yn.dataset.v==='1'; nenSetField(yne, ynk, ynv);
        var nd=NDcl(); var isParent=!!(nd&&nd.FIELDS.some(function(f){ return f.when===ynk; })); // この項目に依存する行があるか
        if(isParent){ nenRefreshDetail(yne); } // 依存行(配偶者の所得等)を出し入れするため申告フォームを再描画
        else { Array.prototype.forEach.call(vnen.querySelectorAll('[data-nfbool="'+ynk+'"][data-eid="'+yne+'"]'), function(p){ p.classList.toggle('on', (p.dataset.v==='1')===ynv); }); } // pillのon即更新
        nenRefreshEmp(yne); return; } // はい/いいえトグル
      var x=e.target.closest('[data-nxlsx]'); if(x){ nenDownloadXlsx(); return; }
      var g=e.target.closest('[data-ngensen]'); if(g){ nenPrintGensen(); return; }
      var gw=e.target.closest('[data-ngensenweb]'); if(gw){ nenPublishGensen(); return; }
      var gy=e.target.closest('[data-ngyoyo]'); if(gy){ downloadGyoyoHoukoku(); return; } });
    // 帳票のサブ切替(賃金台帳/社保一覧/部署別)＋Excel
    var vcho=$('#view-cho'); if(vcho) vcho.addEventListener('click',function(e){
      if(e.target.closest('[data-choyomi]')){ choYomiNaosu(); return; }
      var st=e.target.closest('[data-cho]'); if(st){ state.choView=st.dataset.cho; renderChoView(); return; }
      var dl=e.target.closest('[data-choxlsx]'); if(dl){ downloadChoXlsx(dl.dataset.choxlsx); return; } });
    if(vcho) vcho.addEventListener('input',function(e){ var zg=e.target.closest('[data-zennendo-gaisan]'); if(!zg)return;
      /* ★前年度に 納めた 概算＝精算（不足／充当）の 元★ */
      if(!state.company)state.company={}; state.company.zennendoGaisan=hanSuji(zg.value).replace(/[^0-9]/g,'');
      /* ★精算の 字だけ その場で 書き換える★（2026-10-02）＝★画面を 作り直さない★
         前は ここで renderChoView() を 呼んでいた ⇒ 労働保険は「読込中…」に 作り直してから 描く ⇒ ★打っている 欄が 消える★
         ⇒ ★1文字 打つと 焦点が 外れ、2桁以上 続けて 打てなかった★（WebKit 実測：打った値「」・焦点 BODY／954欄中 この1欄だけ）
         ⇒ 隣の 労災率の 欄と 同じ 形（state._roudouSum を 直して 字だけ 書く）に そろえた */
      var s=state._roudouSum; if(s){ s.seisan=roudouSeisan(s.gokeiRyo); var sj=$('#roudou-seisan'); if(sj) sj.textContent=roudouSeisanJi(s.seisan); } });
    if(vcho) vcho.addEventListener('change',function(e){ var sh=e.target.closest('[data-rousai-shurui]'); if(!sh)return;
      /* ★業種を 選んだら 率は そこから 出る★（手入力は 一覧に 無い時だけ） */
      if(!state.company)state.company={}; state.company.rousaiShurui=sh.value;
      if(sh.value!=='__te__') state.company.rousaiRate='';
      renderChoView(); });
    if(vcho) vcho.addEventListener('input',function(e){ var rr=e.target.closest('[data-rousai-rate]'); if(!rr)return; // 労災率(‰)入力→労災保険料だけ即時再計算(集計は再取得しない=入力フォーカス維持)
      if(!state.company)state.company={}; state.company.rousaiRate=hanSuji(rr.value).replace(/[^0-9.]/g,'');
      /* ★札も 打った値に 更新（⑧c・2026-10-03）★＝rousaiRate を 新値にした「後」に 書き換える（前だと 1文字 遅れる）。
         ＝全描画せず（焦点を外さない）札だけ textContent で。業種の change は renderChoView で丸ごと描き直す＝此処は手入力(input)の穴。 */
      var fj=$('#rousai-fuda'); if(fj) fj.textContent='労災（'+rousaiFudaJi(state.company)+'）';
      /* ★率に 依る 6つを 全部 出し直す★（2026-10-02）＝表の 描画と 同じ roudouRitsuKeisan を 呼ぶ
         前は 労災保険料 だけ 直していた ⇒ ★打っている 間の 精算は「—」のまま★（実測：開き直すと ¥22,780）
         ＋★Excel は state._roudouSum を 読む★＝合計・概算・延納・期別・精算が 古い まま 出ていた
         画面は 作り直さない（焦点を 外さない）＝字の 在る 2つ（労災保険料・精算）だけ 書き換える */
      var s=state._roudouSum; if(s){ var rk=roudouRitsuKeisan(s.rousaiWageTotal, s.koyoWageTotal, s.koyoFull, s.gaisanRitsu); Object.keys(rk).forEach(function(k){ s[k]=rk[k]; });
        var b=$('#roudou-rousai-ryo'); if(b) b.textContent=(s.rousaiRyo!=null?yen(s.rousaiRyo):'—');
        var sj=$('#roudou-seisan'); if(sj) sj.textContent=roudouSeisanJi(s.seisan); } });
    $('#view-list').addEventListener('click',function(e){ var tg=e.target.closest('[data-ltoggle]'); if(!tg)return; var id=tg.dataset.ltoggle; state.open['L'+id]=!state.open['L'+id]; $('#view-list .acc[data-lid="'+id+'"]').classList.toggle('open'); });

    // 印刷
    $('#p-emp').addEventListener('change',function(){ var v=$('#p-emp').value, pe=(v==='__all')?null:state.employees[+v]; state._printEmpId=pe?pe.id:null; doPreview(); });   /* ★選んだ人を 覚える（renderPrint が 戻す）★ */
    // #p-monthは.scr-monthに統合(P1-18)→共通ハンドラ(対象月change)が state.month同期＋renderPrint（選ぶ欄から作り直す）を行う
    $('#print-mode-seg').addEventListener('click',function(e){ var b=e.target.closest('.pmode'); if(!b)return; state.printMode=b.dataset.pmode==='bonus'?'bonus':'monthly'; if(state.printMode==='bonus') byMidoku(); $$('.pmode').forEach(function(x){ x.classList.toggle('on', x.dataset.pmode===state.printMode); }); updatePrintMonthUI(); updateDailyLayoutUI(); printStaleUI(); fillPrintEmpSel(); webPubBtnUI(); doPreview(); });   /* ★月次⇄賞与で 在籍の 月が 変わる＝人の 選びも 作り直す（止め5）・公開の 可否も 描き直す★ */
    $('#daily-layout-seg').addEventListener('click',function(e){ var b=e.target.closest('.dls'); if(!b)return; state.dailySlipLayout=b.dataset.dls==='2col'?'2col':'1col'; $$('.dls').forEach(function(x){ x.classList.toggle('on', x.dataset.dls===state.dailySlipLayout); }); doPreview(); });
    function afterDesign(){ renderDesign(); if($('#scr-print')&&$('#scr-print').classList.contains('active')) doPreview(); }
    $('#tpl-row').addEventListener('click',function(e){ var b=e.target.closest('[data-tpl]'); if(!b)return; state.prefer=b.dataset.tpl; afterDesign(); });
    $('#color-pickers').addEventListener('click',function(e){
      var ps=e.target.closest('[data-preset]'); if(ps){ var p=THEME_PRESETS[+ps.dataset.preset]; if(p){ state.theme={accent:p.accent,line:p.line,ink:p.ink}; state._oc=null; afterDesign(); } return; } // プリセット一括適用
      if(e.target.closest('[data-reset]')){ state.theme={accent:'#6f5a3e',line:'#cfc9b8',ink:'#23261f'}; state._oc=null; afterDesign(); return; } // 色のみ初期化(レイアウトは維持)
      var tg=e.target.closest('.cp-toggle:not(.cp-reset)'); if(tg){ state._oc=(state._oc===tg.dataset.cpk)?null:tg.dataset.cpk; renderDesign(); return; }
      var w=e.target.closest('.cw'); if(w){ state.theme[w.dataset.ck]=w.dataset.col; state._oc=null; afterDesign(); } });
    function markOutput(){ if(!state.onboardOutput){ state.onboardOutput=true; } } // はじめかたガイド④の達成
    // 印刷/PDF保存 = ★jsPDFで自前生成(A4ぴったり・iOSのURL/日付フッター無し・新窓を開かないので戻れる)。
    //   iOSのwebページ印刷(window.print/window.open)はフッターが必ず付き余白で2ページ化+戻れないため不採用。
    //   プレビューiframe内の各ページ(.sheet/.page)をhtml2canvasでA4寸法固定(潰れ防止)で焼き、複数人=複数ページに対応。
    /* ★共有に 添える 字と 名前★（11-06「B」）＝1人なら「給与明細 2026年10月分 山田 太郎様」・全員は 人数。★金額は 入れない★ */
    function kyuyoOkuriJi(){
      var bonus=state.printMode==='bonus', kind=bonus?'賞与明細':'給与明細';
      var ym=bonus?bonusYmSafe():String(state.month||''), mm=/^(\d{4})-(\d{2})$/.exec(ym);
      var tuki=mm?(Number(mm[1])+'年'+Number(mm[2])+'月分'):'';
      var v=$('#p-emp')?$('#p-emp').value:'__all', e=(v==='__all')?null:state.employees[+v];
      var who=e?(String(e.name||'').trim()+'様'):'';
      /* ★全員の 人数は 刷る 紙と 同じ 数え方★（printEmps＝賞与は 支給月の 在籍・月次は 対象月）。前は 対象月で 数え、賞与の 字の n人が 紙の 枚数と ずれた（Rakunally 11-06 渡し） */
      if(!e){ var n=(state._printPeopleN!=null)?state._printPeopleN:printEmps('__all').length; who=n?(n+'人'):''; }   /* 紙に 並べた 人数（doPreview）が 先 */
      var text=[kind,tuki,who].filter(function(x){ return x && x!=='様'; }).join(' ');
      var name=[kind,tuki,who].filter(function(x){ return x && x!=='様'; }).join('_').replace(/[\\\/:*?"<>|\s]+/g,'_')+'.pdf';
      return { text:text, name:name };
    }
    $('#b-print').addEventListener('click',function(){
      if(state.printMode==='bonus' && !bonusYomeru('pdf')) return;   /* ★賞与の 門（YOMI-KARA-2A 決め7）★ */
      /* ★刷る物が0枚なら、ここから先へ行かせない★（行くと白紙の印刷ダイアログが開いて「固まった」になる）。
         ボタンは押せない見た目にしてあるが、その見た目が壊れても最後にここで止める。 */
      var f=$('#frame'), idoc=f&&(f.contentDocument||f.contentWindow.document);
      var pages=idoc?idoc.querySelectorAll('.sheet,.page'):null;
      var pg=printGate((pages&&pages.length)||0);
      if(!pg.enabled){ updatePrintBtn(); uiAlert(pg.ji?pg.ji:/読めない/.test(pg.short)?('金額が読めない人が居るので刷りません（'+pg.short+'）。入力の画面の赤い枠の欄を 半角の数字で入れ直してください。'):('刷る物がまだありません（'+pg.short+'）。'), pg.dai); return; }
      /* ★2026-11-06★ 部品（html2canvas/jsPDF）が読めない時も ★ブラウザ印刷へは逃げない★（前は contentWindow.print()＝
         iOS は URL・日付が紙に付き、白紙の2枚目が出て、戻れない＝6431 の注）。止めて字で言う。
         ★markOutput より前で止める★＝作れなかったのに「はじめかた④ 出した」を済みにしない。 */
      if(!(window.html2canvas)||!(window.jspdf&&window.jspdf.jsPDF)){
        uiAlert('PDFを作る部品が読み込めていません。アプリ（画面）を閉じて開き直してから、もう一度押してください。'); return;
      }
      markOutput();
      var okuriAtPress=kyuyoOkuriJi();   /* ★押した 時の 人と 月★（PDF を 作る 数秒の 間に 選びを 変えても ずれない・taiketsu 任3） */
      var isLand=(+(f.dataset.pw||794))>900; // pw=1123→A4横
      var CW=isLand?1123:794, CH=isLand?794:1123; // ★A4寸法固定で焼く（潰れ防止）
      try{ toast('PDFを作成中…'); }catch(e){}
      /* ★焼く輪は pagesToPdf（源泉徴収票と1か所）★ ng=焼けなかった人数／wrote=実際に載せた枚数（2026-10-08 ダイコメ横断(b)5） */
      pagesToPdf(Array.prototype.slice.call(pages), { isLand:isLand, fix:{ w:CW, h:CH } }).then(function(r){
        var doc=r.doc, ng=r.ng, wrote=r.wrote;
        /* ★前は1人分のhtml2canvasが失敗すると catch で黙って飛ばし、会社が ★1人欠けたPDF★ を 気づかず 配っていた★
           （顧客側 meisai.js は 失敗を出すのに 会社一括側だけ 無警告＝非対称）。
           ⇒ 欠けた人数を 必ず 出す／全員失敗なら 空PDFを 開かず 知らせる。★金額・保存・焼くページは1つも変えない＝抜けを黙らせないだけ★。 */
        if(wrote<=0){ uiAlert('PDFを作成できませんでした（'+ng+'人分すべて失敗）。時間をおいて もう一度お試しください。'); return; }
        // ★blobを新しいタブで開く(代行請求書と同じ・iOSのWebKitBlobResourceエラー回避)。ポップアップ不可時のみsave。
        /* ★2026-11-06 司さん「B」★ iPhone・iPad は 共有に PDF と 字1行（「給与明細 2026年10月分 〇〇様」）を 渡す・url は 付けない
           （blob の 窓を 開いて その 共有から 送ると LINE に 開けない URL が 届く）。他の 端末は 下の 今までの 開き方の まま。 */
        var pdfBlob=doc.output('blob'), okuri=okuriAtPress;
        var hiraku=function(){ try{ var url=URL.createObjectURL(pdfBlob); var w=window.open(url,'_blank'); if(!w){ doc.save(okuri.name); } setTimeout(function(){ try{URL.revokeObjectURL(url);}catch(_){} },60000); }catch(e){ try{ doc.save(okuri.name); }catch(_){} } return { how:'open' }; };
        if(window.FileOut && window.FileOut.sharePdf){ window.FileOut.sharePdf(pdfBlob, okuri.name, { text:okuri.text, open:hiraku }).catch(function(){ hiraku(); }); } else { hiraku(); }
        if(ng>0){ uiAlert('⚠ '+ng+'人分の明細をPDFにできませんでした（その分は抜けています）。時間をおいて もう一度お試しください。'); }
      }).catch(function(){ uiAlert('PDFを作成できませんでした。時間をおいて もう一度お試しください。'); });   /* ★最後の段が転んでも 黙らない（taiketsu 任2）★ */
    });
    // 総合振込データ(委託者入力の保存 + 全銀/Excel ダウンロード)。#furi-boxは静的なので委譲で1回だけ配線。
    (function(){ var fb=$('#furi-box'); if(!fb) return;
      function setFc(ev){ var el=ev.target.closest&&ev.target.closest('[data-fc]'); if(el){ state.company[el.getAttribute('data-fc')]=el.value; persistSaveDebounced();
        // 銀行を選び直したら、その銀行についての1行を出し直す（選んで初めて分かる、を作らない）
        if(el.getAttribute('data-fc')==='furiBank'){ var n=$('#furi-banknote'); if(n) n.innerHTML=furiBankNote(el.value); selShowSync(fb); }
        /* ★寄せ方を変えたら その場で日付を出し直す★（選んで初めて分かる、を作らない） */
        if(el.getAttribute('data-fc')==='paydayShift'){ renderFuri(); } } }
      fb.addEventListener('input', setFc); fb.addEventListener('change', setFc);
      /* ★data-fc は 振込の画面にだけ 繋がっていた★（2026-09-03 実測＝算定基礎の 4問が 保存されず
         「入れたのに まだ 出せません」のままだった）。★帳票の 画面にも 同じ 受け口を 付ける★
         ＝★同じ 仕組みを 使い回す（2つ目を 作らない）★。 */
      var choHost=$('#view-cho');
      if(choHost){ choHost.addEventListener('input', setFc); choHost.addEventListener('change', setFc); }
      /* ★この月だけ変える★＝月ごとに持つ（翌月に持ち越さない）。空にしたら「当てた日」に戻る。 */
      function setOvr(ev){
        var el=ev.target; if(!el || el.id!=='furi-date-ovr') return;
        var c=state.company; if(!c.furiDateBy) c.furiDateBy={};
        var v=String(el.value||'');
        if(v && /^\d{4}-\d{2}-\d{2}$/.test(v)) c.furiDateBy[state.month]=v;
        else delete c.furiDateBy[state.month];
        /* ★昔の1個の日付は もう使わない★（拾い終わったら消す＝次の月に効かない） */
        if(c.furiDate) c.furiDate='';
        persistSaveDebounced(); renderFuri();
      }
      fb.addEventListener('change', setOvr);
      // ★「銀行に取り込めなかった時」の開け閉め。開いた状態は保存しない（次はまた閉じている）
      function toggleFold(){ furiFoldOpen=!furiFoldOpen;
        var body=$('#furi-foldbody'), hd=$('#furi-fold');
        if(body) body.style.display=furiFoldOpen?'':'none';
        if(hd){ hd.setAttribute('aria-expanded', furiFoldOpen?'true':'false');
          var cv=hd.querySelector('.mco-cv'); if(cv) cv.style.transform=furiFoldOpen?'rotate(180deg)':''; } }
      fb.addEventListener('click', function(ev){
        if(ev.target.closest('#b-zengin')){ downloadZengin(); }
        else if(ev.target.closest('#b-furixlsx')){ downloadFuriExcel(); }
        else if(ev.target.closest('#furi-fold')){ toggleFold(); } });
      fb.addEventListener('keydown', function(ev){ if((ev.key==='Enter'||ev.key===' ')&&ev.target.closest&&ev.target.closest('#furi-fold')){ ev.preventDefault(); toggleFold(); } });
    })();
    // 勤怠CSV: ファイル選択→UTF-8で読み、文字化け/日本語なしならShift-JISで再デコード→取込
    (function(){ var kf=$('#kintai-file'); if(!kf) return;
      kf.addEventListener('change', function(ev){ var f=ev.target.files&&ev.target.files[0]; if(!f) return;
        var rd=new FileReader(); rd.onload=function(){ var buf=rd.result, text='';
          text=csvMojiYomu(buf);   /* ★符号の見分けは 1か所(csvMojiYomu)★ */
          importKintaiCsv(text);
        }; rd.readAsArrayBuffer(f);
      });
    })();
    // 他ソフトから移行: CSV(Shift-JIS/UTF-8自動判別) または Excel(.xlsx=XLSXで読取) を1ファイルで全員取込
    (function(){ var mf=$('#migrate-file'); if(!mf) return;
      mf.addEventListener('change', function(ev){ var f=ev.target.files&&ev.target.files[0]; if(!f) return;
        if(!window.MigrateMap){ uiAlert('移行モジュールが読み込まれていません'); return; }
        var isXlsx=/\.xlsx$/i.test(f.name)||/spreadsheet/.test(f.type||'');
        var rd=new FileReader();
        if(isXlsx){
          rd.onload=function(){ if(typeof XLSX==='undefined'){ uiAlert('Excelの読み込み部品が読み込めませんでした（オフライン等）。CSVでお試しください。'); return; }
            try{ var wb=XLSX.read(rd.result,{type:'array'}); var ws=wb.Sheets[wb.SheetNames[0]]; var aoa=XLSX.utils.sheet_to_json(ws,{header:1}); importMigration(MigrateMap.parseAoa(aoa)); }
            catch(err){ uiAlert('Excelの読み込みに失敗しました: '+err.message); }
          }; rd.readAsArrayBuffer(f);
        } else {
          rd.onload=function(){ var buf=rd.result, text='';
            text=csvMojiYomu(buf);   /* ★符号の見分けは 1か所(csvMojiYomu)★ */
            importMigration(MigrateMap.parseCsv(text));
          }; rd.readAsArrayBuffer(f);
        }
      });
    })();
    // モバイルの回転/リサイズでプレビューを再フィット(再描画せず軽く)
    var _fitT; window.addEventListener('resize',function(){ if(!$('#scr-print')||!$('#scr-print').classList.contains('active'))return; clearTimeout(_fitT); _fitT=setTimeout(fitPreview,120); });
    $('#b-xlsx').addEventListener('click',function(){ if(state.printMode==='bonus' && !bonusYomeru('print')) return;   /* ★賞与の 門（YOMI-KARA-2A 決め7）★ */
      if(!window.PayslipXlsx)return; var emps=printEmps($('#p-emp').value);
      var isBonus=state.printMode==='bonus'; // 印刷の月次/賞与トグルに合わせる(賞与で月次が出る不具合を修正)
      /* ★㉔ 月の 金額が 読めない 人が 居たら 出さない★（2026-11-09）＝markOutput より 前で 止める（出していないのに「出した」に しない） */
      if(!isBonus){ var _yx=yomenaiHito(emps); if(_yx.length){ uiAlert(_yx.length+'名の 金額が 読めないので、Excel は 出していません（'+_yx.slice(0,5).map(function(x){ return x.name||'名前なし'; }).join('・')+'）。\n'+PW().yomenaiText(yomenaiOf(_yx[0]))); return; } }
      /* ★源泉が 決まらない 人・計算が 投げる 人が 在籍に 1人でも 居たら 作らない★（MEISAI-MITEI・選んだ 人に 関わらず） */
      else { var _zx=zeiMiteiHito(), _ox=keisanOchiHito(); if(_zx.length||_ox.length){ uiAlert(meisaiTomeJi(_zx,_ox), _ox.length?'計算できない人がいます':ZEI_DAI); return; } }
      markOutput();
      // ★月次は契約(オペレーション)経由で出す。セルを決めるのはエンジン側だけ＝画面とファイルがズレようがない。
      //   賞与はまだオペ化していないので従来の道（オペ化したらここも契約経由にする）。
      if(!isBonus && exportMonthlyViaOp(emps)) return;
      var people=isBonus?buildBonusPeople(emps):buildPeople(emps);
      var lbl=(isBonus?bonusMonthLabel():monthLabel()).replace(/ /g,'');
      var fn=isBonus?('賞与明細_'+bonusYmOf()+'.xlsx'):('給与明細_'+state.month+'.xlsx');
      PayslipXlsx.download(people, {company:state.company.name, monthLabel:lbl, filename:fn}); });
    // ★契約経由の月次Excel。面の仕事は「詰め替え」と「ファイルに書く」だけ。
    //   検証NGなら【ファイルを作らず】どこが悪いかをその場で言う（0円の明細を出さない）。
    /* ★契約のエラーを、客に向けた文にする（2026-08-04）
     *  悪い: 「employees[0].employmentType：次のいずれかにしてください（employee/contractor）」
     *  良い: 「山田 太郎さんの「雇用形態」が読めませんでした（設定 → 従業員マスタ で選び直してください）」
     *  ★内部の名前（employees[0] / employmentType / 決まった値の一覧）を客に見せない。
     *  ★何を・どこで直すかを書く。
     *  内部の path と code は res.errors にそのまま残っている（テストとログ用・消していない）。 */
    var OP_FIELD = {
      employmentType: { name: '雇用形態', where: '設定 → 従業員マスタ' },
      payType:        { name: '給与形態', where: '設定 → 従業員マスタ' },
      taxClass:       { name: '所得税の区分（甲・乙・丙）', where: '設定 → 従業員マスタ' },
      pref:           { name: '都道府県', where: '設定 → 従業員マスタ' },
      birthYmd:       { name: '生年月日', where: '設定 → 従業員マスタ' },
      joinYmd:        { name: '入社日', where: '設定 → 従業員マスタ' },
      taishokuYmd:    { name: '退職日', where: '設定 → 従業員マスタ' },
      fuyou:          { name: '扶養親族等の数', where: '設定 → 従業員マスタ' },
      name:           { name: '氏名', where: '設定 → 従業員マスタ' },
      gyoshu:         { name: '雇用保険の業種', where: '設定 → 会社の決まり' },
      month:          { name: '対象月', where: '画面上の「対象月」' },
    };
    function humanOpErrors(errors, emps){
      var lines=errors.slice(0,5).map(function(e){
        var m=/^employees\[(\d+)\]\.(\w+)$/.exec(e.path||'');
        var key=m?m[2]:String(e.path||'').split('.').pop();
        var f=OP_FIELD[key]||null;
        var field=f?f.name:'この項目', where=f?f.where:'設定';
        if(m){
          var i=+m[1], who=(emps&&emps[i]&&emps[i].name)?(emps[i].name+'さん'):((i+1)+'人目の方');
          return '・'+who+'の「'+field+'」が読めませんでした（'+where+' で選び直してください）';
        }
        return '・「'+field+'」が読めませんでした（'+where+' で確認してください）';
      });
      return 'Excelを作れませんでした。次の所を直すと作れます。\n\n'+lines.join('\n')
        +(errors.length>5?('\n…ほか'+(errors.length-5)+'件'):'')
        +'\n\n※直したあと、もう一度「Excel」を押してください。';
    }

    // ファイル名の「.xlsx」の前に日時を挿す（渡し口が持つ形を使う＝作り方を2箇所に書かない）
    function withStamp(name){
      if(!window.FileOut || !FileOut.stamp) return name;
      return String(name).replace(/(\.[A-Za-z0-9]+)$/, '_' + FileOut.stamp() + '$1');
    }

    function exportMonthlyViaOp(emps){
      var op=opPayrollMonthly(); if(!op) return false;               // 読めていなければ従来の道
      var res=op.engine(payrollInputs(emps));
      if(res.errors && res.errors.length){
        uiAlert(humanOpErrors(res.errors, emps));
        return true;                                                 // ★止めた（従来の道へは落とさない）
      }
      var out=op.excel.export(res); if(!out) return false;
      // ★ファイル名に日時(YYYYMMDD_HHmm)を足す＝毎回違う名前。
      //   iPhoneは同じ名前だと (1)(2) が付いて、どれが一番新しいか分からなくなるため。
      //   （社内の代行請求アプリと同じ形。時刻は現在時刻＝面の仕事なのでここで足す）
      PayslipXlsx.downloadSheets(out.sheets, { filename: withStamp(out.filename) });
      return true;
    }
    // Web明細で公開(従業員向け配布・アクセスコード方式)
    /* ★押す前に必ず確認（取り消せないので）。押せない月はそもそも押させない。 */
    $('#b-webpub').addEventListener('click',function(){
      var bon=state.printMode==='bonus', E=_bmEgaita;   /* ★押した 拍の 一番 初め★に 取る＝窓の 間に 描き直されても、見て いた 額と 比べる */
      if(bon && !bonusYomeru('print')) return;   /* ★賞与の 門（YOMI-KARA-2A 決め7）★ */
      var g=webPubGate();
      if(!g.enabled){ uiAlert('この月はまだ確定していません（'+g.short+'）。入力タブで確認してから公開してください。'); return; }
      uiConfirm(PUBLISH_MSG).then(function(ok){ if(!ok) return;
        var dasu=function(){ markOutput();
          /* 失敗は publishMeisaiNow が言う。ここで握り潰さない（未処理の失敗も残さない） */
          publishMeisaiNow(bon).catch(function(){ /* 言い終わっている */ }); };
        if(bon) bonusTashikame(E, 'print', dasu); else dasu(); });   /* ★賞与は 倉庫を 読み直して 画面と 同じ 時だけ（2D-1a）★ */
    });
    $('#webmeisai-card').addEventListener('click',function(e){
      var cp=e.target.closest('.wm-copy'); if(cp){ try{ navigator.clipboard.writeText(cp.dataset.link); toast('コピーしました'); }catch(err){} return; }
      var qb=e.target.closest('.wm-qr'); if(qb){ showMeisaiQR(qb.dataset.qrName, qb.dataset.qrUrl); return; } // 個人のQR表示/印刷
      if(e.target.closest('.wm-qrall')){ // 全員のQRを印刷(リンク+初回コード同梱)
        Store.listMeisaiPub(rosterIds()).catch(function(e){ toast('公開ずみの明細を読み込めませんでした（' + ((e&&e.message)||'つながりません') + '）。0件ではありません'); throw e; }).then(function(list){ var origin=(location.origin&&location.origin.indexOf('http')===0)?location.origin+location.pathname.replace(/[^\/]*$/,''):'';
          printQRCards((list||[]).map(function(p){ var code=(!p.hasPassword?p.initCode:''); return { name:p.name, url:origin+p.link+(code?('&c='+encodeURIComponent(code)):''), initCode:code }; })); }); // QRに初回コードを埋め込む=スキャンで自動入力
        return; }
      var ri=e.target.closest('.wm-reissue'); if(ri){ var tok=ri.dataset.token; uiConfirm('初回コードを再発行しますか？\n現在のパスワードと端末の記憶は無効になり、従業員は新しい初回コードで再設定します。').then(function(ok){ if(!ok)return;
        Store.reissueMeisaiInit(tok).catch(function(e){ toast('初回コードを再発行できませんでした（' + ((e&&e.message)||'つながりません') + '）。'); throw e; }).then(function(r){ if(!r||!r.ok){ toast('初回コードを再発行できませんでした（' + ((r&&r.reason)||'つながりません') + '）。'); return; } renderWebMeisai(); toast('初回コードを再発行しました'); }); }); return; }   /* ★r.ok を 見てから 言う★（2026-11-14・前は error でも「再発行しました」・kagikire-0gyo） */
    });
    window.addEventListener('resize',function(){ if($('#scr-print').classList.contains('active'))doPreview(); });
  }
  // Web明細リンクのQRコード(従業員がカメラで読むだけで自分の明細/申告/振込先登録へ)。lib/qr.js(MIT・vendored)でSVG生成=印刷でも鮮明。
  function qrSvg(text, px){
    var Q=(typeof qrcode!=='undefined')?qrcode:(window&&window.qrcode); if(!Q||!text) return '';
    var qr; try{ qr=Q(0,'M'); qr.addData(String(text)); qr.make(); }catch(e){ return ''; }
    var n=qr.getModuleCount(), quiet=4, total=n+quiet*2, cell=Math.max(1, Math.floor((px||200)/total)), size=cell*total, rects='';
    for(var r=0;r<n;r++)for(var c=0;c<n;c++){ if(qr.isDark(r,c)) rects+='<rect x="'+((quiet+c)*cell)+'" y="'+((quiet+r)*cell)+'" width="'+cell+'" height="'+cell+'"/>'; }
    return '<svg xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="'+size+'" viewBox="0 0 '+size+' '+size+'" shape-rendering="crispEdges" role="img" aria-label="Web明細QR"><rect width="'+size+'" height="'+size+'" fill="#fff"/><g fill="#000">'+rects+'</g></svg>';
  }
  function showMeisaiQR(name, url){
    var svg=qrSvg(url, 220); if(!svg){ uiAlert('QRコードを生成できませんでした。'); return; }
    uiModal({ title:(name?name+' さんの ':'')+'Web明細 QRコード',
      html:'<div style="text-align:center">'+svg+'<div style="font-size:11px;color:#555555;margin-top:8px;word-break:break-all">'+esc(url)+'</div></div>',
      buttons:[{label:'閉じる',val:false},{label:'このQRを印刷',val:true,primary:true}]
    }).then(function(v){ if(v) printQRCards([{ name:name, url:url }]); });
  }
  // QRカードを新窓で印刷(氏名+QR+リンク+初回コード+手順)。従業員に配る用。
  function printQRCards(items){
    items=(items||[]).filter(function(it){ return it&&it.url; }); if(!items.length){ uiAlert('公開中のWeb明細がありません。'); return; }
    var cards=items.map(function(it){ var svg=qrSvg(it.url,190);
      return '<div class="qc">'+svg+'<div class="qn">'+esc(it.name||'')+'</div>'
        +'<div class="qh">スマホのカメラでこのQRを読み取り→初回だけ自分のパスワードを決めてください（次回からはパスワードだけ）。</div>'
        +'<div class="qu">'+esc(it.url)+'</div></div>'; }).join('');
    // ★新窓(window.open)は使わない=スマホ/ホーム画面アプリで開けず「戻れない」ため。アプリ内オーバーレイで表示＋任意で印刷。
    var css='.qc{border:1px dashed #9ac3ad;border-radius:10px;padding:12px;width:230px;max-width:100%;text-align:center;page-break-inside:avoid;box-sizing:border-box}.qc svg{width:180px;height:180px}.qn{font-weight:700;font-size:14px;margin:6px 0 2px}.qi{font-size:12px;margin:2px 0}.qh{font-size:10px;color:#555555;margin:6px 0 4px;line-height:1.5}.qu{font-size:8.5px;color:#8aa89a;word-break:break-all}';
    uiModal({ title:'Web給与明細 アクセス用QRコード（従業員に配布）',
      html:'<style>'+css+'</style><div style="display:flex;flex-wrap:wrap;gap:12px;justify-content:center;max-height:62vh;overflow:auto;padding:2px">'+cards+'</div>',
      buttons:[{label:'閉じる',val:false},{label:'印刷する',val:true,primary:true}]
    }).then(function(v){ if(!v) return;
      var st=document.createElement('style'); st.id='qrprint-style';
      st.textContent='#qrprint-print{display:none}@media print{body>*{visibility:hidden!important}#qrprint-print,#qrprint-print *{visibility:visible!important}#qrprint-print{display:block!important;position:absolute;left:0;top:0;width:100%;padding:14px;box-sizing:border-box}'+css+'}';
      var pc=document.createElement('div'); pc.id='qrprint-print';
      pc.innerHTML='<h1 style="font-size:15px;margin:0 0 10px;color:#2E7D54">Web給与明細 アクセス用QRコード</h1><div style="display:flex;flex-wrap:wrap;gap:12px">'+cards+'</div>';
      document.head.appendChild(st); document.body.appendChild(pc);
      setTimeout(function(){ try{ window.print(); }catch(e){} setTimeout(function(){ pc.remove(); st.remove(); }, 800); }, 120);
    });
  }
  // 明細をWeb明細(従業員配布)に公開。★確定時に自動で呼ぶ→会社が「Web明細で公開」を押さなくても、
  //   確定した月は従業員のリンクに自動で並ぶ(従業員はいつでもどの月でも閲覧可)。手動ボタンからも呼ぶ。
  //   token/初回コード/パスワード/同意は保持(publishMeisaiが冪等upsert)。返り=公開した人数(0=対象なし/未対応)。
  /* ★直しなら 紙に 印を 1つ 載せる★
     （従業員の 画面で ★なぜ 未読に 戻ったか★ を 出す 為） */
  function naoshiTsuki(d, o){ if(o && o.naoshi) d.naoshi = { at:new Date().toISOString() }; return d; }
  /* ★［今月を確定］で Web に 出す 紙★（2027-01-02 KAKUTEI-WEB）＝台帳へ 最後に 送った 時の 写し（_saigoKami）を 出す。待った 後で 計算し直さない。
     前は 待った 後に 開いている月で 作り直した＝11月を 確定して すぐ 12月へ 替えると、確定して いない 12月の 明細が 従業員に 出て 11月は 出なかった。
     除く人＝消えた・在籍外・確定を 外した・その 紙を 直しの 道が もう 出した。nashi＝写しが 作れなかった人（名指し） */
  var _saigoKami={};
  function kakuteiKami(ym){
    var items=[], dasu=[], nashi=[];
    state.employees.forEach(function(e){ var x=_saigoKami[ym+'|'+e.id];
      if(!x || !isActiveInMonth(e,ym) || !(state.confirmed[ym]&&state.confirmed[ym][e.id]) || (_dashitaNo[ym+'|'+e.id]||0)>=x.no) return;
      if(!x.kami){ nashi.push(e.name||'名前なし'); return; }
      dasu.push(x); items.push(x.kami); });
    _dashitaHikae(ym, dasu); return { items:items, nashi:nashi }; }
  /* ★Web へは 1本ずつ★＝前の 便が 着いてから 次を 送る（並べて 投げると 古い 額が 後に 着いて 残る）。飛んで いる 便が 無ければ 今まで通り その場で 送る。
     待った 時は 送る 直前に もう一度 確定を 見る（待つ 間に 取り消した 月を 出さない）。返り＝送った 紙の 数 */
  var _webTobi=null, WEB_MACHI_MS=20000;
  function webOkuru(items, o){
    var okuru=function(){ if(!items.length) return Promise.resolve(0);
      return Promise.resolve(Store.publishMeisai(items, o)).then(function(){ return items.length; }).catch(function(err){
      /* ★失敗を0にしない★（0を返すと「0名 公開した」に見えて、
         従業員に届いていない事が 誰にも伝わらない＝前科の型）。
         ★言って★から ★投げ直す★（呼び手の失敗の道に入れる）。 */
      toast('Web明細を公開できませんでした（' + ((err && (err.message || err.reason)) || '理由不明') + '）。もう一度 押してください。');
      throw err;
    }); };
    var p=!_webTobi ? okuru() : Promise.race([ _webTobi, new Promise(function(r){ setTimeout(r, WEB_MACHI_MS); }) ]).then(function(){
      items=items.filter(function(i){ return i.kind!=='monthly' || !!(state.confirmed[i.ym]&&state.confirmed[i.ym][i.employeeId]); }); return okuru(); });
    var owari=p.then(function(){}, function(){}); _webTobi=owari; owari.then(function(){ if(_webTobi===owari) _webTobi=null; });
    return p; }
  function publishMeisaiNow(isBonus, opts){
    opts=opts||{};
    if(!(window.Store&&Store.publishMeisai)) return Promise.resolve(0);
    var ym=isBonus?bonusYmOf():state.month; if(!ym) return Promise.resolve(0);
    /* ★前月の給与か 累計を 読めて いない 賞与は 出さない★（YOMI-KARA-2A 決め7 の 二重の 守り）＝今の 失敗の 道（言って 投げる） */
    if(isBonus && !opts.items && byMiteiHito().length){ toast('Web明細は 出していません（前月の給与か今年度の賞与を読めていません）。'); return Promise.reject(new Error('前月の給与か今年度の賞与を読めていない')); }
    /* opts.ids＝その人だけ（直しの出し直し）／opts.items＝送った時の 写しを そのまま（待つ間に 月が 替わった時・人選びも 計算も しない） */
    if(opts.items && !opts.items.length) return Promise.resolve(0);
    var emps=opts.items?[]:state.employees.filter(function(e){return isActiveInMonth(e,ym) && (!opts.ids || opts.ids.indexOf(e.id)>=0);});
    /* ★㉔ 月の 金額が 読めない 人の Web明細は 出さない（出し直さない）★（2026-11-09 本番前の叩き S1・S2）
       ＝確定後に「ー５０００」等を 打つと、記録は 書かないのに 明細だけ 0円で 出し直され、従業員に 未読で 届いた。
       ⇒ その人は 外して 前の 明細を 残し、名指しで 知らせる（公開ボタン・確定の 自動公開・直しの 出し直しの 3本とも ここを 通る）。 */
    var _ymKeep=isBonus?[]:yomenaiHito(emps);
    /* ★名指しは 最後に 残る 札に 混ぜる★（toast は 1枚を 上書き＝別に 出すと「公開しました」に 消される・叩き直し T1） */
    var _ymTail=_ymKeep.length?('（'+_ymKeep.slice(0,3).map(function(x){ return x.name||'名前なし'; }).join('・')+(_ymKeep.length>3?' ほか':'')+' は 金額が 読めないので Web明細を 出していません＝前のまま。半角の数字で入れ直してください）'):'';
    if(_ymKeep.length) emps=emps.filter(function(e){ return _ymKeep.indexOf(e)<0; });
    if(!emps.length && !opts.items){ if(_ymTail) toast('Web明細は 出していません'+_ymTail); return Promise.resolve(0); }
    var kind=isBonus?'bonus':'monthly';
    var items=opts.items || emps.map(function(e){ var person=(isBonus?buildBonusPeople([e]):buildPeople([e]))[0];
        /* ★★直しなら ★紙に そう 書く★★（2026-09-22 司さん「気づくように しろや」）
           ★未読の 印だけでは ★なぜ 未読に 戻ったか★ が 分かりません★
           ⇒ ★印（気づく）★と ★訳（分かる）★の 2つを 出す */
      return { employeeId:e.id, name:e.name, ym:ym, kind:kind,
          data:naoshiTsuki({ person:person, doc:isBonus?{month:bonusMonthLabel(),kind:'bonus'}:{month:monthLabel()}, prefer:state.prefer, theme:state.theme }, opts) }; });
    return webOkuru(items, { naoshi:!!opts.naoshi }).then(function(_kazu){ if(!opts.silent) toast(_kazu+'名の'+(isBonus?'賞与':'給与')+'明細をWeb公開しました'+_ymTail); renderWebMeisai(); return _kazu; });   /* 失敗は webOkuru が 言って 投げ直す */
  }
  // Web明細: 公開状況(従業員リンク＋同意＋未読/開封)を印刷タブに表示
  // 現在の名簿(在籍+退職者)のemployee_id。Web明細一覧をこれで絞る=削除済み(名簿に無い)は出さない。退職者は名簿に残るので出る。
  function rosterIds(){ return (state.employees||[]).map(function(e){ return e.id; }); }
  function renderWebMeisai(){
    var card=$('#webmeisai-card'), host=$('#webmeisai-body'); if(!card||!host||!(window.Store&&Store.listMeisaiPub))return;
    Store.listMeisaiPub(rosterIds()).catch(function(e){ toast('公開ずみの明細を読み込めませんでした（' + ((e&&e.message)||'つながりません') + '）。0件ではありません'); throw e; }).then(function(list){
      card.style.display=list.length?'':'none'; if(!list.length){ host.innerHTML=''; return; }
      var unread=0; list.forEach(function(p){ (p.docs||[]).forEach(function(d){ if(!d.openedAt)unread++; }); });
      var origin=(location.origin&&location.origin.indexOf('http')===0)?location.origin+location.pathname.replace(/[^\/]*$/,''):'';
      host.innerHTML='<p class="hint" style="margin:-4px 0 10px">リンク（QR）は<b>本人にだけ</b>渡してください。'+(unread?'<b style="color:#92500A"> 未読 '+unread+'件</b>':' <b style="color:#2E7D54">全員が閲覧済み</b>')+'</p>'
        +'<div style="margin:0 0 10px"><button class="btn-ghost wm-qrall" style="padding:8px 12px;font-size:12px">全員のQRコードを印刷</button></div>'
        +list.map(function(p){
          var ds=(p.docs||[]).slice().sort(function(a,b){return (b.ym||'').localeCompare(a.ym||'');});
          var openedTxt=ds.map(function(d){ return esc(d.ym)+(d.kind==='bonus'?'賞':'')+(d.openedAt?'✓':'<span style="color:#C0392B">未</span>'); }).join(' ');
          var pwState=p.hasPassword?'<span style="font-size:10.5px;color:#333333">パスワード設定済</span>':'<span style="font-size:10.5px;color:#92500A">パスワード未設定</span>';
          var consentState=p.consentAt?'<span style="font-size:10.5px;color:#333333">・同意済</span>':'<span style="font-size:10.5px;color:#92500A">・未同意</span>';
          // 初回コードはリンク(?c=)に内包=従業員は入力不要。会社は「リンク(QR)を本人に渡す」だけ。漏れたら「リンク再発行」で旧リンクを無効化。
          var codeRow = '<div style="font-size:10.5px;color:#555555;margin-top:5px">'
            +'<button class="btn-ghost wm-reissue" data-token="'+attr(p.token)+'" style="padding:4px 8px;font-size:10.5px">リンク再発行（前のを無効化）</button></div>';
          // 配布用URL: パスワード未設定の間は初回コードを ?c= で埋め込む→従業員はスキャン/リンクを開くだけでコード自動入力→パスワードを決めるだけ(手間最小)。設定後はコード不要なので付けない。
          var handoutUrl = origin+p.link + ((!p.hasPassword && p.initCode) ? ('&c='+encodeURIComponent(p.initCode)) : '');
          return '<div style="border:1px solid #d4eae0;border-radius:10px;padding:9px 11px;margin-bottom:7px">'
            +'<div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b style="font-size:13px">'+esc(p.name||'(氏名未取得)')+'</b><span>'+pwState+consentState+'</span></div>'
            +'<div class="wm-link" style="display:flex;gap:6px;align-items:center;margin-top:5px"><span style="font-size:11px;color:#555555;min-width:52px">リンク</span><input class="finput" readonly value="'+attr(handoutUrl)+'" style="flex:1;font-size:11px;padding:7px 9px" onclick="this.select()"><button class="btn-ghost wm-copy" data-link="'+attr(handoutUrl)+'" style="padding:7px 10px;font-size:11px">コピー</button><button class="btn-ghost wm-qr" data-qr-url="'+attr(handoutUrl)+'" data-qr-name="'+attr(p.name||'')+'" style="padding:7px 10px;font-size:11px">QR</button></div>'
            +codeRow
            +'<div style="font-size:10.5px;color:#555555;margin-top:5px">公開: '+openedTxt+'</div></div>';
        }).join('');
    });
  }

  /* ---------- 月次明細を自動保存(定時決定4-6月の自動入力の素) ---------- */
  // 当月(state.month)の各従業員の総支給/支払基礎日数等を pay_payslips に保存(同月同人は上書き)。
  // 月次明細をStoreに保存。★freee型「確定＝凍結」★: 自動保存(force無し)は確定済みempを書かない=過去月の履歴が現マスタで黙って上書きされるのを防ぐ(D1)。
  //  確定ボタン(force=true)のときだけ確定済みも含めて現在値で保存=そのスナップショットが台帳/年調の根拠。
  /* ★★『開いた』と『人が 打った』を 分ける 印★★（2026-09-21・司さんの 決め ⑵）
     ★どこで 付くか★ … ★入力画面の 打ち込みの 所 だけ★（`#input-list` の input／click）
       ＝★描き直し・画面の 行き来・読み込み では 付きません★
     ★どこで 消えるか★ … ★紙と 記録に 届いた 後★（＝★届くまで 消さない★）
     ★月ごとに 持つ★ … 別の 月を 直しても 混ざらない
     ★倉庫には 入れない★ … ★この 端末の 今の 作業★＝残す物では ない */
  function naoshitaShirushi(ym, id){
    if(!ym || !id) return;
    if(!state._naoshita) state._naoshita = {};
    if(!state._naoshita[ym]) state._naoshita[ym] = {};
    state._naoshita[ym][id] = 1;
  }
  function naoshitaKa(ym, id){ return !!(state._naoshita && state._naoshita[ym] && state._naoshita[ym][id]); }
  /* 直しの Web明細を 正しい人・正しい月にだけ 出す為の 控え（2026-12-25・画面の中だけ）。鍵＝月|人
     _okuriNo＝確定済みとして 台帳へ 送った 回の 番号／_todoitaNo＝台帳に 届いた 一番新しい番号／_dashitaNo＝Web に 出し始めた 一番新しい番号 */
  var _okuriNo={}, _todoitaNo={}, _dashitaNo={};
  function _noAge(hako, ym, x){ var k=ym+'|'+x.id; if(x.no>(hako[k]||0)) hako[k]=x.no; }
  function _dashitaHikae(ym, retsu){ retsu.forEach(function(x){ _noAge(_dashitaNo, ym, x); }); }
  function naoshitaKesu(ym, id){ if(state._naoshita && state._naoshita[ym]) delete state._naoshita[ym][id]; }

  /* ★★★明細の 保存を ★同時 何本まで★ に する★★★（2026-09-28・★実測から★）
     ★何が 起きて いたか（WebKit run `36355182975`）★
       ・★同時に 飛んで いた 最大 ★299本★★（その 前の 回は 45本）
       ・★保存(POST)の 失敗 276本＝全部「Load request cancelled」★
       ・★送ってから 失敗まで ★25,952〜36,411ms★★
     ⇒ ★Supabase は HTTP/2＝同時に 流せる 数に 上限が 在り、超えた 分は ブラウザが 並べて 待たせる★
     ⇒ ★★客が 26〜36秒 待たずに 画面を 閉じたら ★その 保存は 切られる★★★
     ⇒ ★★＝「○名分を保存できませんでした（台帳・年末調整に入っていません）」が 出る★★
     ★★上限の 数（`SLIP_DOJI_UE`）は ★まだ 測って いません★★
       ＝★指示役1 と 決めた やり方＝★2・4・6・8 で 走らせて
         『同時に 飛んだ 最大』『閉じる 前の 失敗』『1人分が 終わるまでの 秒』を 並べて から 決める★★
       ⇒ ★★今の 5 は ★見立て★です（★字に 残します★）★★
     ★直列に しません★＝★人数が 多い 会社で 遅く なる★ */
  var SLIP_DOJI_UE = 5;
  var _slipDojiIma = 0, _slipDojiSaidai = 0, _slipMataseta = 0, _slipOkutta = 0;
  var _slipYakusokuNashi = 0;   /* ★約束を 返さなかった 回数★（★0 が 普通／1以上は 倉庫の 口が おかしい★） */
  /* ★測る 口★＝★`saidai` が 上限を 超えたら 効いて いません／0 なら 未測定★ */
  window.PayslipDojiNoKazu = function(){
    return { ue:SLIP_DOJI_UE, saidai:_slipDojiSaidai, mataseta:_slipMataseta, okutta:_slipOkutta, yakusokuNashi:_slipYakusokuNashi };
  };
  /* ★見張りから 上限を 変えられる★＝★上限そのものを 測る 為★（★判じは 変わりません★） */
  window.PayslipDojiUeSet = function(n){
    if(typeof n === 'number' && n >= 1){ SLIP_DOJI_UE = n; }
    _slipDojiIma = 0; _slipDojiSaidai = 0; _slipMataseta = 0; _slipOkutta = 0;
    _slipYakusokuNashi = 0;
    return SLIP_DOJI_UE;
  };
  /* ★約束を 返さない 物を 包む★（★数えて から★）＝★呼び出しと 同じ 文に 置ける ように 関数に した★ */
  function _slipYakusoku(v){
    if(v && typeof v.then === 'function') return v;
    _slipYakusokuNashi++;
    return Promise.resolve(v);
  }
  /* ★飛んでいる 確定の 数★（月|人）＝取り消しが 先に 届き、確定が 後から 着くと 行は 確定に 戻る。
     その 間に 送った 取り消しは「届いた」に しない＝控えを 残し、次の 保存で もう一度 守らずに 書く（HAZURE-1） */
  var _kakuteiTobu = {};
  function _slipRetsuOkuru(ym, retsu, todoita){
    if(!(retsu && retsu.length)) return Promise.resolve();
    if(_slipDojiIma === 0){ _slipDojiSaidai = 0; }   /* ★1回の 束ごとに 測る★ */
    var i = 0;
    function tsugi(){
      if(i >= retsu.length) return Promise.resolve();
      var x = retsu[i++], _tk = ym+'|'+x.id;
      /* ★列で 待つ 間に 取り消された 確定は 送らない★＝送ると、先に 届いた 取り消しを 古い 確定が 倒す（もう一度 確定した 人は 今まで通り 送る） */
      if(x.slip.confirmed && x.ban!==(_hazushiBan[_tk]||0) && !((state.confirmed[ym]||{})[x.id])) return tsugi();
      _slipDojiIma++; _slipOkutta++;
      if(_slipDojiIma > _slipDojiSaidai) _slipDojiSaidai = _slipDojiIma;
      var _oikoshi = !!_kakuteiTobu[_tk];
      if(x.slip.confirmed) _kakuteiTobu[_tk] = (_kakuteiTobu[_tk]||0)+1;
      var _oe = function(){ if(x.slip.confirmed && !--_kakuteiTobu[_tk]) delete _kakuteiTobu[_tk]; _slipDojiIma--; return tsugi(); };
      /* ★★★約束を 返さない 物も 受ける★★★（2026-09-28・★門が 止めて くれた★）
         ★踏んだ 穴★ … 前の コードは `forEach` の `try{}catch(_e){}` の ★中★ だった
           ⇒ ★約束でない 物に `.then` を 当てて 転んでも ★黙って 飲まれて いた★★
           ⇒ ★私が 列に 出した ので ★その 飲み込みが 外れ★、
             `kyuyo/tests/integration.mjs` と `kyuyo/tests/ui-smoke.mjs` が
             ★`Cannot read properties of undefined (reading 'then')` で 赤★ に なった★
           （★この 事は `naoshitara-todoku` の 覚書に ★先に 書いて 在りました★＝私が 読み落とした★）
         ★直し★ … `_slipYakusoku()` で 包む＝★転ばない★
         ★★でも 黙りません★★ … ★数えて 口に 出す★（`yakusokuNashi`）
           ＝★『飲み込んだ』と『無かった』を 混ぜない★
         ★★包みを 別の 文に しない★★（2026-09-28・★門が もう 一度 止めた★）
           ★一度 `var _p = 倉庫の 明細の 保存の 呼び;` と ★文を 切って★ 書いたら
             ★その 文に `.catch(` が 無い★★
           ⇒ `scripts/silent-catch.mjs` が ★受け皿が 無い★ と 数える（★門の 言う 通り★）
           ★★覚書に 呼びの 字を そのまま 書くと 門が ★それ自体★を 拾います★★
             ＝09-27 に 同じ 型を 踏んだ ので ★ここは 字を 変えて 書いて います★
             ＝★門は 1文字も 緩めて いません★
           ⇒ ★★＝受け皿は ★呼び出しと 同じ 文★ に 置く★★（★際に 置かない★の 兄弟） */
      return _slipYakusoku(Store.savePayslip(ym, x.id, x.slip, 'monthly', x.slip.confirmed===false && x.tori===null))
        .then(function(r){ if(r && r.reason==='kakutei-zumi') return; var _ng=!!(r && r.ok===false); if(!_ng) _noAge(_todoitaNo, ym, x); if(x.nao){ if(_ng){ x.ng=true; x.ochi.push(x); } else todoita.push(x); } if(!_oikoshi && x.tori!==null && x.tori===(_hazushiBan[ym+'|'+x.id]||0)) _hazushiTodoita(ym, x.id); })
        .catch(function(err){ if(x.nao) x.ochi.push(x); if(x.slip && x.slip.confirmed) saveFailed(err); else _hazushiOchita(ym, x.id, err); })   /* ★約束の失敗は ここでしか捕まらない★／★言うのは 確定済みの 明細だけ★（下書きは 台帳に 入らない＝「もう一度 確定して」は 誤り。通信の 失敗は 会社の 保存の 帯が 言う・2026-10-12） */
        .then(_oe, _oe);
    }
    var n = Math.min(SLIP_DOJI_UE, retsu.length);
    if(retsu.length > n) _slipMataseta += (retsu.length - n);   /* ★待たせた 本数★ */
    var ps = [];
    for(var k = 0; k < n; k++) ps.push(tsugi());
    return Promise.all(ps);
  }

  /* ★★`hitoriId` を 渡すと ★その人 1人だけ★ 書く★★（2026-09-25 司さん「1人だけ修正の時も わざわざ 全員確定せないかんのか？」）
     ★前は どうだったか（実測 2026-09-24）★
       個人の「確認」の 箱は `saveMonthlyPayslips()`（★force 無し★）を ★確定を 立てる 前★に 呼び、
       その後 `persistSave()` の 末尾で もう一度 呼ばれるが ★今度は 確定済みなので 凍結で スキップ★
       ⇒ ★倉庫の 明細は `confirmed:false` の まま 誰も 書き直さない★
       ⇒ ★賃金台帳・年末調整・算定基礎届は `confirmed!==false` で 絞る★ので ★その人は 出ない★
       ⇒ 実測＝★倉庫の 確定 8→8（2回とも）★／`confirmed=true` 18行は ★全部「今月を確定」の 分★
     ★なぜ `force` を そのまま 使わないか★
       `force` は ★その月の 全員★の 凍結を 解く＝★他の 人の 確定済みの 月まで 今の マスタで 上書き★する。
       ⇒ ★1人 直したいだけなのに 他人の 紙が 変わる★＝★D1 で 止めた 事故に 戻る★
     ⇒ ★★`hitoriId` の 人 ★だけ★ 凍結を 解いて 書く★★（他の 人は 今まで どおり） */
  function saveMonthlyPayslips(force, hitoriId){
    /* ★★★約束を 返します★★★（2026-09-28・★見張りが 捕まえた★）
       ★訳★ … ★『いつ 全部 届いたか』を 呼ぶ 側が 知る 道が ★1本も 無かった★★
       ⇒ ★★下の `setTimeout(…,0)` が ★倉庫の 返りを 待てない★ 因の 半分★★
       ★どの 道でも 約束を 返す★＝★早く 抜ける 所も `Promise.resolve()`★
         （★`undefined` を 返すと 呼ぶ 側の `await` が ★何も 待たずに 通ります★
           ＝★これで 私の 見張りは 1束目しか 見られて いませんでした★） */
    if(!(window.Store&&Store.savePayslip)) return Promise.resolve(); var ym=state.month; if(!ym) return Promise.resolve();
    var method=(state.company||{}).paymentDaysMethod||'';
    var conf=(state.confirmed&&state.confirmed[ym])||null;
    /* ★`_machi` は ★賞与の 確定★で 既に 使って いる名前（app.js:2785）なので 避ける★
       （別の 関数なので 壊れませんが ★次に 見る 人が 間違える★） */
    var _naoshiHito=[], _todoita=[], _ochita=[];   /* ★確定済みを 打った 人／記録に 届いた 人／この回で 届かなかった 人★ */
    var _yomenaiNokoshi=[];            /* ★㉔ 金額が 読めないので 確定の 記録を 書き直さなかった 人★ */
    var _slipRetsu=[];                 /* ★順番待ちの 列★（★一斉に 投げない★・2026-09-28） */
    state.employees.filter(function(e){return isActiveInMonth(e,ym);}).forEach(function(e){ try{ // 母集合を入力/印刷/集計/賃金台帳と統一(退職後/入社前の月を保存しない)
      /* ★★確定した 後に 直したら ★紙にも 記録にも 届く★★★（2026-09-21 司さん「直したなら 直らないかん やろ」）
         ★前★ … 確定済みは ★何が あっても 書かない★＝★画面だけ 新しく、紙と 記録は 古いまま★
         ★凍結が 要る 訳（★消しません★）★ … ★開いただけ／描き直しただけ★ で
           ★今の マスタで 過去月を 黙って 上書き★するのを 止める為（D1）。
         ⇒ ★★『開いた』と『人が 打った』を 分ける★★
           ・★打った 時だけ 印を 付ける★（`naoshitaShirushi`＝入力画面の 打ち込みの 所）
           ・★印が 在る 人だけ 凍結を 解く★
         ⇒ ★開くだけでは 今までどおり 動きません★（★測って 確かめた 事＝そのまま 守る★） */
      if(hitoriId && e.id!==hitoriId) return;   // ★1人だけ 書く時は その人 以外に 触らない★
      if(!force && !(hitoriId && e.id===hitoriId) && conf && conf[e.id] && !naoshitaKa(ym, e.id)) return; // 確定済み=凍結。★但し 人が 打った 人／名指しの 1人だけ 解く★
      var _nao = !!(conf && conf[e.id] && naoshitaKa(ym, e.id));   /* ★確定済みを 人が 打った 人★ */
      /* ★㉔ 確定の 記録（confirmed:true）を 読めない 金額＝0円で 書き直さない★（2026-11-09）
         ＝確定済みの 人が 後から「ー５０００」等を 打つと、凍結が 解けて 0円の まま confirmed で 書かれ、紙も 出し直された。
         ⇒ 書かずに 前の 記録を 残し、下で 1行 知らせる（下書き＝confirmed:false は 台帳・年調に 入らないので 今まで通り 書く）。 */
      if((force || (conf && conf[e.id])) && yomenaiOf(e).length){ _yomenaiNokoshi.push(e.name||'名前なし'); return; }
      var r=compute(e);
      var days=(window.PayrollCalc&&PayrollCalc.calcPaymentDays)?PayrollCalc.calcPaymentDays(e,ym,method):0;
      // 賃金台帳＋36協定履歴用の内訳(後方互換=読む側は無くても壊れない)。★かんたん/詳細 両モードを warimashiMins で統一算出
      //  =当月liveと同一ソース。旧は easyフィールドのみで詳細モードの過去月が0埋め→36協定の複数月/年が発火しない不具合を解消(F1)。
      var wm=warimashiMins(e.warimashi);
      var work={ days:kintaiVal(e,/出勤/), workMin:workedMin(e), otMin:wm.otMin, nightMin:wm.nightMin, holidayMin:wm.holidayMin };
      var si=r.si||{};
      /* ★現物の額を 月ごとに 残す★（2026-09-03＝算定基礎届の ⑫「現物によるものの額」）。
         ★印が 付いた 支給項目だけ★を 足す＝★印が 無ければ 0＝今までと 同じ★。 */
      var genbutsuTotal=(r.shikyu||[]).reduce(function(a2,x){ return a2 + (x && x.genbutsu ? num(x.value) : 0); },0);
      /* ★★中身は ★先に★ 作る★★（2026-09-21 実測で 踏んだ）
         ★門★ … `publish-fail-ui` は ★`Store.savePayslip(` から 600字 以内に `.catch(` が 在るか★を 見る
         ★何が 起きたか★ … ⑵で `.then(…)` を 1行 足したら ★658字★に なって ★受け皿が 見えなく なった★
           （縮めて 599字まで 寄せたが ★`.catch(` は 7文字 まるごと 600以内★が 要る＝★599は 際★）
         ⇒ ★★際に 置かない★★＝★長い 中身を 先に 変数へ 出し、受け皿を 呼び出しの すぐ隣に 戻す★
         ⇒ ★門は 1文字も 緩めて いません★ */
      var _slip = { name:e.name, shikyuTotal:r.shikyuTotal, genbutsuTotal:genbutsuTotal, paymentDays:days, kojoTotal:r.kojoTotal, net:r.net, kazei:r.kazei, siTotal:si.total||0,
        confirmed:!!(conf&&conf[e.id]), // ★確定フラグ=賃金台帳/年調は確定済みだけ集計(未確定の下書き月を混入させない)。旧データ(無し)は後方互換で集計対象
        shikyu:r.shikyu, kojo:r.kojo, hyojun:r.hyojun, dept:(e.dept||''), tax:num(r.incomeTax), jumin:num(r.residentTax),
        si:{ health:num(si.health), kaigo:num(si.kaigo), pension:num(si.pension), employ:num(si.employ) }, work:work };
      /* ★★★ここで ★投げません★＝列に 並べます★★★（2026-09-28・★実測から★）
         ★前は ここで 人数ぶん ★一斉に★ 投げて いました★
         ★実測（WebKit run `36355182975`）★
           ・★同時に 飛んで いた 最大 ★299本★★（前の 回は 45本）
           ・★保存(POST)の 失敗 276本＝全部「Load request cancelled」★
           ・★送ってから 失敗まで ★25,952〜36,411ms★★＝★閉じる まで 並んで 待って いた★
         ⇒ ★★Supabase は HTTP/2＝同時に 流せる 数に 上限が 在り、超えた 分は
            ブラウザが 並べて 待たせます★★（★客の 電話なら もっと 細い★）
         ⇒ ★★客が 26〜36秒 待たずに 画面を 閉じたら ★その 保存は 切られます★★★
         ⇒ ★★＝客に「○名分を保存できませんでした（台帳・年末調整に入っていません）」が 出る★★
            （`app.js` の `saveFailed` が 自分で 数えて 出して います）
         ★直し★ … ★★下で ★同時 `SLIP_DOJI_UE` 本まで★ に して 流す★★
            ＝★直列に しません★（★人数が 多い 会社で 遅く なる★） */
      /* tori＝取り消しの 控えが 在る 下書きなら その 番号（守らずに 書く＝取り消しを 必ず 届かせる）・無ければ null（下書きは 確定済みを 倒さない） */
      var _no=0; if(_slip.confirmed){ var _nk=ym+'|'+e.id; _no=_okuriNo[_nk]=(_okuriNo[_nk]||0)+1; }
      /* 直した人だけ、Web明細も ここで（台帳と 同じ時の 値で）写しておく＝使うのは 待つ間に 月が 替わった時だけ。作れなくても 台帳は 送る */
      var _utsushi=null;
      if(_slip.confirmed){ var _kami=null; try{ _kami=JSON.parse(JSON.stringify({ employeeId:e.id, name:e.name, ym:ym, kind:'monthly', data:{ person:buildPeople([e])[0], doc:{month:monthLabel()}, prefer:state.prefer, theme:state.theme } })); }catch(_k){ console.error('★Web に 出す 紙の 写しを 作れません（台帳は 送ります）★', _k); }
        _saigoKami[ym+'|'+e.id]={ id:e.id, no:_no, kami:_kami }; }   /* ★台帳と 同じ時の 紙★＝［今月を確定］が 待った 後に 出す */
      if(_nao){ try{ _utsushi=JSON.parse(JSON.stringify({ employeeId:e.id, name:e.name, ym:ym, kind:'monthly',
        data:naoshiTsuki({ person:buildPeople([e])[0], doc:{month:monthLabel()}, prefer:state.prefer, theme:state.theme }, {naoshi:true}) })); }catch(_u){ _utsushi=null; } }
      _slipRetsu.push({ id:e.id, slip:_slip, nao:_nao, name:e.name||'名前なし', no:_no, utsushi:_utsushi, ochi:_ochita, ban:(_hazushiBan[ym+'|'+e.id]||0), tori:(_slip.confirmed===false && _hazushi[ym+'|'+e.id]) ? (_hazushiBan[ym+'|'+e.id]||0) : null });
      if(_nao) _naoshiHito.push(e.id);
    }catch(_e){} });
    if(_yomenaiNokoshi.length) toast(_yomenaiNokoshi.slice(0,3).join('・')+(_yomenaiNokoshi.length>3?' ほか':'')+' は 金額が 読めないので、確定の 記録（台帳・年調・明細）は 前のままです。半角の数字で入れ直してください。');
    /* ★列を ★上限つき★ で 流す★（★測る 口は `window.PayslipDojiNoKazu`★）
       ★この 約束を ★下で 返します★★＝★呼ぶ 側が『全部 届いた』を 待てる ように なる★ */
    var _okuriP = _slipRetsuOkuru(ym, _slipRetsu, _todoita);
    /* ★★★紙にも 届ける（司さん 2026-09-21「直したなら 直らないかん やろ」）★★★
       ★記録（pay_payslips）だけ 直しても ★従業員の 紙は 古いまま★＝★半分しか 直って いない★
       ⇒ ★確定済みを 打った 人が 1人でも 居たら ★その月を 出し直す★★
       ★測って 決めた 事（やり直さない）★
         ・★出し直しは 上書き★＝★紙は 増えない★（実測）
         ・★未読の 印は 戻らない★＝★既に 読んだ 人は 気づけません★（★棚 ⑺★・知らせるかは 司さんの 決め）
       ★間合い★ … ★保存と 同じ★（`persistSave` の 中＝1字ごとには 出さない）
       ★黙って やらない★ … ★出し直した 事を 1行 出す★ */
    if(_naoshiHito.length && window.Store && Store.publishMeisai){
      /* ★★★`setTimeout(…,0)` を やめて ★保存の 約束★ に 繋ぎました★★★（2026-09-28・★実測★）
         ★何が 起きて いたか★
           `_todoita` に 入るのは ★保存が 倉庫から 返って から★（`.then` の 中）。
           ★`setTimeout(…,0)` は ★大きい 順番待ち★★＝★小さい 約束の 後／但し 通信の 前★
           ⇒ ★★雲の 道（数百ms）では ★タイマーが ずっと 先★＝`_todoita` は 空★★
           ⇒ ★★`if(!_todoita.length) return;` で ★黙って 終わって いた★★★
           ⇒ ★`_todoita` は ★この 回の 中だけの 箱★＝★次の 回に 持ち越しません★★
           ⇒ ★★＝『次の 保存で もう一度 出す』は ★一度も 働きません★★★
         ★実測（`kyuyo/tests/naoshitara-todoku.test.mjs`）★
           ★偽物の 倉庫を ★その場で 返る 約束 → 120ms★ に したら★
           ★★11 passed → ★4 failed★★★
              ✗ ⑹ 紙も 出し直す（`publishMeisai`）… ★呼ばれた 回数 ★0★★
              ✗ ⑺ 届いたら 印を 消す ／ ✗ ⑺ 未読に 戻す ／ ✗ ⑻ 紙に「直し」の 印
           ⇒ ★★＝雲を 使う お客さんでは ★毎回 死んで いました★★★
           ⇒ ★★しかも `return` が 先＝★成功も 失敗も 何も 言わない★★★
         ★見張りも 直しました★ … ★偽物の 倉庫は ★遅い（120ms）を 既定★に した★
           ＋★速い 道（0ms）も 1本 残す★（★片方だけ だと また 盲に なる★）
         ★なぜ タイマーでは 駄目で 約束なら 良いか★
           ★★『何ms 待つか』を 当てる のでは なく『★届いた★』を 待つ★★
           ＝[[feedback_matte_inai_machi]]（★待って いるつもりで 待って いない★） */
      _okuriP.then(function(){
        var _webNashi=[];   /* 台帳には 届いたが 写しが 作れず Web に 出せない 人 */
        var _nazashi=function(retsu, ato){ return retsu.length ? '（' + retsu.slice(0,3).map(function(x){ return x.name; }).join('・') + (retsu.length>3?' ほか':'') + ato + '。もう一度 直してください）' : ''; };
        /* 札を 出す 瞬間に 見る＝後の回で もう 届いた人を「保存できませんでした」と 言わない */
        var _ochiJi=function(){ return _nazashi(_ochita.filter(function(x){ return !((_todoitaNo[ym+'|'+x.id]||0)>x.no); }), ' は保存できませんでした') + _nazashi(_webNashi, 'のWeb明細は出し直せませんでした'); };
        var _ochiDake=function(){ var j=_ochiJi(); if(j) toast(j); };
        if(!_todoita.length){ if(_ochita.some(function(x){ return x.ng; })) _ochiDake(); return; }   /* ★記録に 届いて いなければ 紙も 出さない★（通信の 失敗は saveFailed が 言う） */
        var _op={ silent:true, naoshi:true };
        if(state.month===ym){ _op.ids=_todoita.map(function(x){ return x.id; }); _dashitaHikae(ym, _todoita); }
        else {
          /* 待つ間に 月を 替えた＝画面は もう 別の月。送った時の 写しを 出す（今 居ない人・確定が 外れた人・在籍外・もう 新しい回を 出した人は 除く） */
          var _dasu=_todoita.filter(function(x){
            if((_dashitaNo[ym+'|'+x.id]||0)>x.no) return false;
            var e=state.employees.filter(function(y){ return y.id===x.id; })[0];
            if(!e || !isActiveInMonth(e,ym) || !(state.confirmed[ym]&&state.confirmed[ym][x.id])) return false;
            if(!x.utsushi){ _webNashi.push(x); return false; }
            return true; });
          _op.items=_dasu.map(function(x){ return x.utsushi; }); _dashitaHikae(ym, _dasu);
        }
        publishMeisaiNow(false, _op).then(function(_n){
          _todoita.forEach(function(x){ naoshitaKesu(ym, x.id); });
          if(!_n){ _ochiDake(); return; }
          toast('確定ずみの ' + _n + '名を 直したので、賃金台帳と 従業員のWeb明細も 新しくしました。'
            + (_yomenaiNokoshi.length ? '（' + _yomenaiNokoshi.slice(0,3).join('・') + (_yomenaiNokoshi.length>3?' ほか':'') + ' は 金額が 読めないので 前のまま＝半角の数字で入れ直してください）' : '') + _ochiJi());   /* ★㉔ T1＝最後の 札に 名指しを 残す★ */
        }).catch(function(){
          /* ★印は 消さない★＝★次の 保存で もう一度 出す★（★黙って 諦めない★） */
          toast('直した内容を 従業員のWeb明細に 出し直せませんでした。もう一度 直すか「今月を確定」を 押してください。');
        });
      }).catch(function(_e){
        /* ★黙って 飲み込まない★＝★保存の 束が 転んだら 字に 出す★
           （★ここまで 来る のは `_slipRetsuOkuru` の 外で 転んだ 時だけ★） */
        console.error('★直した 人の 紙を 出し直す 所まで 行けませんでした★', _e);
      });
    }
    /* ★★約束を 返します★★＝★呼ぶ 側が『全部 届いた』を 待てる★
       ★これが 在るから 上の 出し直しも ★タイマーでなく 約束★ に 繋げました★
       ★次に 使う 所（★まだ 直って いません／指示役1 が 測りました★）★
         `:5741`「今月を確定」は ★`try{ 保存を 呼ぶ; }catch(_){}` で ★待たずに★ 札を 出す★
         ⇒ ★★「今月を確定しました」と「○名分を保存できませんでした」が ★争います★★★
            （`toast` は ★1枚の 札を 上書き★＝★後から 出た 方が 前を 黙って 消す★）
         ★実測（指示役1・人 2名／保存は 100ms で 落ちる）★
            公開 40ms … 赤が 残る（★客は 気づける★）
            公開 500ms … ★赤が 1枚も 出ない★（★客は 知れない★）
            公開 900ms … ★緑が 赤を 消す★（★客は「確定しました」だけ 見る★）
         ⇒ ★★3通りの うち 2通りで 客は 何も 知れません★★
         ⇒ ★★＝この `return` を 待って ★札を 1枚に まとめる★のが 次の 用件★★ */
    return _okuriP;
  }
  // 定時決定: 当年の4・5・6月の履歴から 総支給+支払基礎日数 を自動セット(無い月は空欄=手入力)
  function autoFillTeijiMonths(emp, cb){
    if(!(window.Store&&Store.getPayslipsTashika&&window.PayrollCalc)){ if(cb)cb(); return; }
    var yms=PayrollCalc.getTeijiYms(state.month), tKuchi=_stateKuchi, id=emp.id;
    Store.getPayslipsTashika(yms[0],yms[2]).catch(function(e){ console.error('★4〜6月の 給与を 読めません★', e); return null; }).then(function(rows){
      if(_stateKuchi!==tKuchi || PayrollCalc.getTeijiYms(state.month)[0]!==yms[0]) return;   /* 待つ 間に 口か 年が 替わった＝書かない */
      emp=(state.employees||[]).filter(function(x){ return x && x.id===id; })[0]; if(!emp) return;   /* もう 居ない 人には 書かない（読み直しで 入れ物が 替わって いれば 今の 人へ） */
      if(!rows){ toast('4〜6月の給与を読めません。標準報酬は変えていません。'); if(cb)cb(); return; }
      var mine=(rows||[]).filter(function(r){ return r.employee_id===emp.id && (!r.data||r.data.kind!=='bonus'); }); // 定時決定(標準報酬月額)は賞与を除外(法令)
      if(!emp.shaho) emp.shaho={}; emp.shaho.mode='teiji';
      emp.shaho.months=yms.map(function(ym){ var row=mine.find(function(r){return r.ym===ym;}); var d=row&&row.data;
        return { pay:(d&&d.shikyuTotal!=null)?String(d.shikyuTotal):'', days:(d&&d.paymentDays!=null)?String(d.paymentDays):'' }; });
      if(cb)cb();
    }).catch(function(){ if(cb)cb(); });
  }

  /* 統合テスト用API。★本番ブラウザには露出しない（jsdomのときだけ）★=RC1対策の自動統合テスト(tests/integration.mjs)の入口。 */
  try{ if(typeof navigator!=='undefined' && /jsdom/i.test(navigator.userAgent||'')){
    window.__PAYSLIP_TEST={ roudouSummary:roudouSummary, roudouRitsuKeisan:roudouRitsuKeisan, printGate:printGate, updatePrintBtn:updatePrintBtn, monthFixedInfo:monthFixedInfo, webPubGate:webPubGate,
      applyCloudState:applyCloudState, persistSaveDebounced:persistSaveDebounced, persistSave:persistSave, persistLoad:persistLoad, hazushiWasureru:function(){ for(var k in _hazushi) delete _hazushi[k]; },   /* ★棚(d) ロード側 newer-wins の 統合試験用（本物を呼ぶ・真似ない）／persistSave＝枠超クラウド退避の歯 quota-cloud-fallback.mjs 用（test-only露出・判定/金額は不変）★ */
      compute:compute, defEmp:defEmp, defCompany:defCompany, mergeEmp:mergeEmp, state:state, buildDailyData:buildDailyData, dailySlipDoc:dailySlipDoc, shimePeriods:shimePeriods, shimeSplit:shimeSplit, buildTransfers:buildTransfers, renderChoView:renderChoView, rousaiFudaJi:rousaiFudaJi, furiKeisanOchiKaku:furiKeisanOchiKaku, taishokuKubun:taishokuKubun, taishokuTomeruHito:taishokuTomeruHito, renderFuri:renderFuri, downloadZengin:downloadZengin, downloadFuriExcel:downloadFuriExcel,
      saveMonthlyPayslips:saveMonthlyPayslips, tabNoShirushiErabu:tabNoShirushiErabu, ensurePayRule:ensurePayRule, minWageInfo:minWageInfo, isInMinWage:isInMinWage, minWageTeate:minWageTeate, setConfirm:setConfirm, renderInput:renderInput, renderInputTableHTML:renderInputTableHTML, inputQAtaru:inputQAtaru, umeShotei:umeShotei, effShukkin:effShukkin, onboardSteps:onboardSteps, renderEmpMaster:renderEmpMaster, filterEmpSearch:filterEmpSearch, labelInputsA11y:labelInputsA11y, computeBonus:computeBonus, bonusEntry:bonusEntry, saveBonusPayslips:saveBonusPayslips, nenAggregate:nenAggregate, confirmedRecs:confirmedRecs, confirmedMonthsOf:confirmedMonthsOf, bonusYomu:bonusYomu, byHyou:byHyou, byMidoku:byMidoku, byNakami:function(){ byMiru(); return { k:_by.k, ban:byBan(), prev:_by.prev, ytd:_by.ytd }; }, yomiMitei:yomiMitei, bmFuda:bmFuda, bonusYomeru:bonusYomeru, bonusEgaku:bonusEgaku, doPreview:doPreview, nenchoWizardHTML:nenchoWizardHTML, nenStore:nenStore, nenDeclBannerHTML:nenDeclBannerHTML, makePayPattern:makePayPattern, applyPayPattern:applyPayPattern, openBulkPatternApply:openBulkPatternApply, applyEmpProfile:applyEmpProfile, empProfileStripHTML:empProfileStripHTML, importEmpProfile:importEmpProfile, qrSvg:qrSvg, itemSuggestOptions:itemSuggestOptions, itemSuggestHTML:itemSuggestHTML, bonusItemSuggestOptions:bonusItemSuggestOptions, bonusItemSuggestHTML:bonusItemSuggestHTML, santeiKisoRow:santeiKisoRow, santeiRows:santeiRows, santeiCsvInput:santeiCsvInput, todokedeIchiran:todokedeIchiran, todokedeIchiranHTML:todokedeIchiranHTML, shutokuCsvInput:shutokuCsvInput, shutokuCsvBox:shutokuCsvBox, fuyoInputsOf:fuyoInputsOf, fuyoTodoke:fuyoTodoke, fuyoCsvBox:fuyoCsvBox, fuyoJimusho:fuyoJimusho, soshitsuCsvInput:soshitsuCsvInput, soshitsuCsvBox:soshitsuCsvBox, santeiAoa:santeiAoa, stType:stType, stLabel:stLabel, santeiRule:santeiRule, gekkakuTh:gekkakuTh, shahoBasisOf:shahoBasisOf, bonusHarauRows:bonusHarauRows, shoyoCsvInput:shoyoCsvInput, shoyoCsvBox:shoyoCsvBox, bonusHarauAoa:bonusHarauAoa, gekkakuRows:gekkakuRows, gekkakuCsvInput:gekkakuCsvInput, gekkakuCsvBox:gekkakuCsvBox, gekkakuAoa:gekkakuAoa, ymAddLocal:ymAddLocal, extractCity:extractCity, gyoyoRows:gyoyoRows, gyoyoMeisaiAoa:gyoyoMeisaiAoa, gyoyoSoukatsuAoa:gyoyoSoukatsuAoa, roudouRows:roudouRows, roudouSummary:roudouSummary, roudouGokei:roudouGokei, rousaiPermilOf:rousaiPermilOf, roudouHTML:roudouHTML, roudouAoa:roudouAoa, roudouFYof:roudouFYof, ymdPlus1:ymdPlus1, shikakuRows:shikakuRows, shikakuAoa:shikakuAoa, fuyoBuckets:fuyoBuckets, nenCompute:nenCompute, renderNenView:renderNenView, nenGensenHTML:nenGensenHTML, nenGensenDoc:nenGensenDoc, applyMigrationRows:applyMigrationRows, buildEmpFromRow:buildEmpFromRow, prevYmOf:prevYmOf, applyLedgerToEmployees:applyLedgerToEmployees, importLedgerForMonth:importLedgerForMonth, applyKintaiRows:applyKintaiRows, importKintaiCsv:importKintaiCsv, ledgerRowCount:ledgerRowCount, ledgerImportBanner:ledgerImportBanner, payRuleCtx:payRuleCtx, monthYmdRange:monthYmdRange, shahoKanyuWarn:shahoKanyuWarn, fullTimeWeeklyH:fullTimeWeeklyH, shoteiMonthlyWage:shoteiMonthlyWage, empWarnings:empWarnings, laborLimitItems:laborLimitItems, prorateNote:prorateNote, buildPeople:buildPeople, ctxOf:ctxOf, basePayNoteOnly:basePayNoteOnly, nenDownloadXlsx:nenDownloadXlsx,
      /* ★2026-09-06 賞与の 紙の 年月日を 見張る為★（★見られない物は 見張れない★）
         kyuyo/tests/shoyo-kami-hizuke.test.mjs */
      /* ★★2026-09-21 司さん「直したなら 直らないかん やろ」を 見張る 為★★
         kyuyo/tests/naoshitara-todoku.test.mjs
         （★見られない 物は 見張れない★＝印の 付け方と 見方を 出す） */
      naoshitaShirushi:naoshitaShirushi, naoshitaKa:naoshitaKa, publishMeisaiNow:publishMeisaiNow,
      buildBonusPeople:buildBonusPeople, bonusMonthLabel:bonusMonthLabel, bonusPayDateStr:bonusPayDateStr, payDateStr:payDateStr, koyoRateNote:koyoRateNote, kaigoRateOf:kaigoRateOf,
      /* ★2026-08-28 支給サイクルの「任意（N週ごと）」を 実際に押して確かめる為★
         （kyuyo/tests/paycycle-nweeks.test.mjs。★見られない物は 見張れない★） */
      payDateForSlip:payDateForSlip, payCycleLabel:payCycleLabel, ASK_Q:ASK_Q, payDaysOf:payDaysOf, payDaysText:payDaysText }; }
  }catch(e){}
  /* ---------- 永続化(localStorage既定・window.SUPA設定でSupabaseにも保存) ---------- */
  var PKEY='payslip_state_v1';
  /* ★★この タブの 印（写しを 最後に 書いたのが この タブか を 見る）★★（2026-10-24 本番前 taiketsu 止め）
     store.js は「自分が 送った 会社の 時刻」を タブ（sessionStorage）に 控え、開き直しで 自分の 書きと 判じる。
     ところが 写し（payslip_state_v1）は 端末で 1つ＝古い タブが 後から 上書きすると、控えの 時刻を 自分の 書きと 見て
     ★古い タブの 中身を 送り直し、この タブで 保存済みの 編集が 黙って 消えた★。
     ⇒ 写しに 書いた タブの 印（_tab）を 入れ、★印が この タブと 同じ 時だけ★ 自分の 書きを 信じる（違えば 倉庫を 採る＝前の 動き）。
     ★印を 引き継ぐのは 開き直し（reload）の 時だけ★＝タブの 複製・閉じた タブを 戻す 時は sessionStorage が 写るので 新しい 印に する。 */
  var TABKEY='rk_tab_v1', _tabId=null, _utsushiTab=null;
  /* ★★写しの 持ち主（2026-11-14・前に 入った 人の 写しを 別の 人に 出さない・書かない）★★
     写し（PKEY）は 端末に 1つ。ログアウトは 写しを 残す＝次に 入った 別の 人に A の 人・会社が 出て、新規なら B の 倉庫へ 書かれた（試験 maeno-hito-utsushi ①）。
     _stateKuchi＝今の state の 持ち主：口（uid）／'?'（ログインして 使ったが 口の 印が 無い 古い 写し）／null（ログイン前の 手元の 写し＝初回アップ してよい）。
     倉庫の 答えが 来たら _kuchiAwase が 今の 口と 合わせ、違えば 写し 一式を 脇の 棚（TANA_KEY@持ち主）へ 移して state を 既定に 戻す（消さない＝移すだけ）。
     決まるまで store は 書かない（Store.kuchiKanri の 閉じた 門）。 */
  var _stateKuchi=null, _utsushiTomeru=false, TANA_KEY='payslip_tana_v1';
  /* ★写しの 名簿（案a・2026-10-25）★＝{u:口, t:[ms…]}＝この 写しの 中身を 書いた 者が 送った 会社の 時刻。store.js の setMaeKakiFn の 覚書を 見る。
     開き直しで 写しから 読み、送る たびに store の 名簿と 合わせて 書く（新しい タブの 送り直しが 会社の 書きの 前に 殺されても 前の 時刻を 落とさない・taiketsu 任意-1） */
  var _okuttaUtsushi=null, OKUTTA_UTSUSHI_UE=8;
  function _okuttaKatachi(o){
    if(!o || typeof o!=='object' || typeof o.u!=='string' || !o.u || !Array.isArray(o.t)) return null;
    return { u:o.u, t:o.t.filter(function(x){ return typeof x==='number' && isFinite(x); }).slice(-OKUTTA_UTSUSHI_UE) };
  }
  function _maeKakiUke(ok){
    var n=_okuttaKatachi(ok); if(!n) return;
    var t=(_okuttaUtsushi && _okuttaUtsushi.u===n.u) ? _okuttaUtsushi.t.slice() : [];
    n.t.forEach(function(x){ if(t.indexOf(x)<0) t.push(x); });
    _okuttaUtsushi={ u:n.u, t:t.slice(-OKUTTA_UTSUSHI_UE) };
    if(!_utsushiKaku(snapshot())) console.error('★送る 時刻を 写しに 書けません（このブラウザの空き容量）＝押して すぐ 閉じると 開き直しで クラウドを 採ります★');
  }
  /* ★純関数★＝前の 印を 引き継ぐのは 開き直し（reload）で 印が 在る 時だけ。それ以外は null（新しい 印を 作る） */
  function tabNoShirushiErabu(nav, mae){ return (nav==='reload' && mae) ? String(mae) : null; }
  (function(){
    var nav='';
    try{ nav=(typeof window!=='undefined' && window.__RK_NAV__) || ((performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || {}).type || ''; }
    catch(_eN){ console.error('★開き方（reload か）を 読めません＝新しい タブの 印に します★', _eN); }
    try{ _tabId=tabNoShirushiErabu(nav, sessionStorage.getItem(TABKEY)); }
    catch(_eT){ console.error('★タブの 印を 読めません＝新しい 印に します★', _eT); }
    if(!_tabId){ _tabId=String(Date.now())+'-'+Math.random().toString(36).slice(2,10);
      try{ sessionStorage.setItem(TABKEY,_tabId); }catch(_eW){ console.error('★タブの 印を 残せません（開き直すと 自分の 書きを 信じない＝前の 動き）★', _eW); } }
  })();
  /* ★★ロード側 newer-wins 用の 同期メタ（2026-10-07 棚(d)・司さん方針）★★
     ★別キーに持つ★＝クラウド(pay_companies settings)へ漏らさない（snapshot/realSave に混ぜない）。
       dirty＝手元に クラウド未確定の編集が 在る／baseCoUA＝最後に取り込んだ 会社 updated_at。
     ★離脱で クラウド保存を 取りこぼしても、編集の度に dirty=true を同期書きするので 次回ロードで 消失を止められる★。
     ★旧localStorage(メタ無し)＝既定 dirty=false＝初回はクラウド採用（＝現行挙動・taiketsu 後方互換）★。 */
  var SMKEY='payslip_syncmeta_v1';
  var _syncMeta={ dirty:false, baseCoUA:null };
  var _loadLocalKept=0;   /* ★診断＝ロードで「ローカルが新しいので保持した」回数（読み取り専用・判じに使わない）★ */
  var _drainKai=0;        /* ★診断＝online/可視で 未送信を 送り直した回数（Phase3・読み取り専用）★ */
  var _metaKuchi=null;   /* ★同期の 印を 書いた 持ち主（口）★＝写し 本体が 無い 時に 持ち主を 決める（2026-11-14） */
  function _loadSyncMeta(){ _metaKuchi=null; try{ var m=JSON.parse(localStorage.getItem(SMKEY)||'null'); if(m&&typeof m==='object'){ if(typeof m.kuchi==='string' && m.kuchi) _metaKuchi=m.kuchi; _syncMeta.dirty=!!m.dirty; _syncMeta.baseCoUA=(m.baseCoUA==null?null:String(m.baseCoUA)); } }catch(e){} }
  /* ★書けたかを 返す★（2026-10-11）＝前は catch が空。未送信の 印（dirty=true）だけ 書けずに 閉じると、次に 開いた時 dirty=false で 読まれ クラウドが 手元の 編集を 上書きする 道が 在る */
  /* ★印が 書けない 旗★（2026-10-11 taiketsu）＝立っている 間は「保存できた」でも 帯を 消さない（中身の 控えが 書けても 印が 無ければ 次の 読み込みで 負ける）。
     降ろすのは ★クラウドに 届いた 時★と ★次の 編集で 印が 書けた 時★だけ。 */
  var _inKakenai=false;
  /* ★編集の 番号★（taiketsu 10-11 指摘A）＝_kakenaiNo＝印が 最後に 書けなかった 編集の 番号。
     クラウドの ok で 旗を 降ろすのは「その 保存が 中身を 取った 時の 番号 ≧ _kakenaiNo」の 時だけ（古い 保存の ok は 後の 編集を 運んでいない） */
  var _henshuNo=0, _kakenaiNo=0;
  /* ★端末の 写し（PKEY）に「その 中身が 元に した 基準の 時刻」を 一緒に 書く★（2026-10-12 taiketsu）
     ★なぜ 写しの 中か★ … 基準を 印（SMKEY）だけに 持つと、写しと 基準が 別々に 動く：
       ①写しが 書けない（容量）のに 基準だけ 進む ②同じ 端末の 古い タブが 閉じる時に 古い 写しを 書き、基準は 新しいまま
       ＝開き直すと 古い 写しが「据置」と 判じられて 勝ち、倉庫の 新しい 中身と 人を 消す。
     ⇒ 写しと 基準を ★1回の setItem で★ 書く＝どちらも 同じ 時の 物。開き直しは 写しの 中の 基準を 使う（persistLoad）。
     ★_syncBase は 写しにだけ 足す★（snapshot＝クラウドへ 送る 中身には 混ぜない）。 */
  function _utsushiKaku(s, base){
    if(_utsushiTomeru) return false;   /* ★前の 人の 写しを 棚へ 移せなかった ページ★＝写しを 上書きしない（前の 人の 中身を 消さない・taiketsu S4） */
    var o=Object.assign({}, s); o._syncBase=(base===undefined)?_syncMeta.baseCoUA:base; o._tab=_tabId;
    if(_stateKuchi && _stateKuchi!=='?') o._kuchi=_stateKuchi;   /* ★写しの 持ち主（口）★＝次に 開いた 時、違う 口なら 棚へ 移す */
    if(_okuttaUtsushi){ o._okutta=_okuttaUtsushi; }   /* ★名簿も 同じ 1回の setItem で（案a）★ */
    try{ localStorage.setItem(PKEY, JSON.stringify(o)); _utsushiTab=_tabId; return true; }catch(e){ return false; }   /* ★書けたら 写しは この タブの 物★（同じ 画面の 中の 2回目の 読み直しでも 自分の 書きを 信じる・taiketsu 任意1） */
  }
  var IN_KAKENAI_JI='⚠ この端末に 保存できません（このブラウザの空き容量）＝クラウドに 保存できるまで 閉じないでください';
  function _saveSyncMeta(){
    if(_utsushiTomeru) return false;   /* ★前の 人の 写しを 棚へ 移せなかった ページ★＝前の 人の 印も 上書きしない */
    try{ var _m={ dirty:_syncMeta.dirty, baseCoUA:_syncMeta.baseCoUA }; if(_stateKuchi && _stateKuchi!=='?') _m.kuchi=_stateKuchi;
      localStorage.setItem(SMKEY, JSON.stringify(_m)); return true; }catch(e){ console.error('★未送信の 印を この端末に 書けません★', e); return false; } }
  if(typeof window!=='undefined') window.PayslipSyncMeta=function(){ return { dirty:_syncMeta.dirty, baseCoUA:_syncMeta.baseCoUA, loadLocalKept:_loadLocalKept, drainKai:_drainKai }; };   /* 診断用（window代入＝投げない＝try不要） */
  // 保存時はcomputeが書く一時フィールド(_prorate/_wari/_shahoExemptThisMonth等)を除外→DB/LS汚染防止(in-memoryは描画用に保持)
  function stripTransient(e){ var o={}; for(var k in e){ if(Object.prototype.hasOwnProperty.call(e,k)&&k.charAt(0)!=='_') o[k]=e[k]; } return o; }
  function snapshot(){ var _o=_snapshotNakami(); try{ Object.defineProperty(_o, '_kuchi', { value:_stateKuchi, enumerable:false }); }catch(_eK){ console.error('★写しに 持ち主の 印を 付けられません★', _eK); } return _o; }   /* ★持ち主の 印は 数えない 形で＝倉庫の 設定には 混ざらない・store の realSave が 今の 口と 比べる★ */
  function _snapshotNakami(){ return { v:1, company:state.company, employees:(state.employees||[]).map(stripTransient), month:state.month, theme:state.theme, prefer:state.prefer, depts:state.depts, roles:state.roles, showRetired:state.showRetired, bonus:state.bonus, confirmed:state.confirmed, nencho:state.nencho, onboardDone:state.onboardDone, onboardOutput:state.onboardOutput, payPatterns:state.payPatterns }; }
  var _saveT=null;
  /* ★★保存できなかった時の 帯（#save-alert）を 出し入れする 1か所★★（2026-10-02）
     ★なぜ★ … 失敗の 字は #save-status（入力画面の 帯の 中）にしか 書かれず、
       ★設定・一覧・印刷・振込の 4画面では 1文字も 出なかった★（客は 保存できていないのに 気づかない）。
       toast は 1枚を 上書きする（後の 札が 前の 札を 黙って 消す）ので ★失敗の 知らせには 使わない★。
     ★判じ★ … ★字（⚠ など）では 決めない★＝呼ぶ 側が 種類を 渡す（'ng'＝出す／'ok'＝保存できた ので 消す）。
       ★それ以外（種類なし）では 今の まま★＝失敗の 間に 別の 字が 入っても 帯は 消えない。 */
  function hozonFuda(kind, t){
    var el=document.getElementById('save-alert'); if(!el) return;
    if(kind==='ng'){ el.textContent=t; el.hidden=false; }
    else if(kind==='ok'){ el.hidden=true; el.textContent=''; }
    else return;
    saFit();
  }
  /* ★帯の 高さを 字で 置く（--sa-h）★＝入力画面の「今月を確定」の 帯（同じく 下のナビの 上に 貼り付く）を その分 持ち上げる
     ★無いと★ … 確定の 帯の 下の 警告の 箱が ★この 帯を 隠した★（2026-10-02 WebKit 実測・帯の 真ん中に DIV.cr-warn）
     ★高さは 決め打ちに しない★＝実物を 測る（--bn-h と 同じ 手）／隠れている 時は 0
     ★呼ぶ 所は 2つ★ … 帯を 出し入れした 時（hozonFuda）と ★幅が 変わった 時（bnFit と 同じ 受け手）★＝折り返しで 高さが 変わる */
  function saFit(){
    var el=document.getElementById('save-alert');
    var h=(el&&!el.hidden)?Math.round(el.getBoundingClientRect().height):0;
    // 包まない＝転んだら 黙らずに 出る（何もしない catch を 増やさない）
    document.documentElement.style.setProperty('--sa-h', h+'px');
  }
  // ★保留した保存を 出す時に「その時点の 新しい中身」を 渡す★(store.js の saveHold が呼ぶ)。
  //  これが無いと、読み込み前の 古い一覧で 倉庫を 上書きしてしまう(2026-09-03 P0)。
  /* ★書く 口は この 画面が 決める★と store に 届け出る（決まるまで 書かない 閉じた 門）。付かないと 前の 人の 写しを 書く 道が 開く＝黙らない */
  try{ if(window.Store&&Store.kuchiKanri) Store.kuchiKanri(); else if(window.Store&&Store.cloudSaveState) console.error('★書く 口の 門を 届け出る 口が ありません★'); }
  catch(e){ console.error('★書く 口の 門を 届け出られません★', e); }
  try{ if(window.Store&&Store.setSnapshotFn) Store.setSnapshotFn(function(){ return snapshot(); }); }
  catch(e){ /* ★黙らない★＝この口が 付かないと 保留した保存が 古い一覧を 出す恐れがある */
    console.error('★保存の 保留に「新しい中身」を 渡す口が 付きませんでした★', e);
    var _ss=document.getElementById('save-status'); if(_ss) _ss.textContent='⚠ クラウド保存の 準備に 失敗（開き直してください）';
    hozonFuda('ng', '⚠ クラウド保存の 準備に 失敗（開き直してください）');
  }
  /* ★会社を 書く 前に 名簿を 写しへ 書く 口（案a）★＝付かないと 押して すぐ 閉じた 時に 消した 人が 戻る＝黙らない */
  try{ if(window.Store&&Store.setMaeKakiFn) Store.setMaeKakiFn(_maeKakiUke); else console.error('★送る 時刻を 写しに 書く 口が ありません★'); }
  catch(e){ console.error('★送る 時刻を 写しに 書く 口が 付きませんでした★', e); }
  function persistSave(){
    if(_ooi) return _ooiNoMaHozon();   /* ★確定の 前の 確かめの 間は 倉庫へ 送らない★（KAKUTEI-FURUI 決め4） */
    var snap=snapshot(), lsOk=true, _kumoP=null, _koNo=_henshuNo;   /* ★この 保存が 運ぶ 編集の 番号★（store は 送る 直前に 取り直す＝これより 新しい 事は 在っても 古い 事は 無い） */
    lsOk=_utsushiKaku(snap);
    var d=new Date(), hhmm=('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2);
    /* kind＝'ng'（保存できなかった）／'ok'（保存できた）＝★どの画面でも 見える 帯★（hozonFuda）にも 渡す */
    var setS=function(t, kind){
      /* ★印が 書けない 間は「保存できた」と 言わない★＝帯も 字も「閉じないで」に（クラウドに 届いた 時は 下で 旗を 降ろしてから 言い直す） */
      /* ★確定を 外した 人の 明細が 落ちて いる 間も「保存できた」と 言わない★（帯は 通るまで 残す・2026-10-12） */
      if(_inKakenai){ state._savedAt=null; if(kind==='ok'){ t=IN_KAKENAI_JI; kind='ng'; } else if(kind==='ng' && t.indexOf('閉じないで')<0){ t=t+'＝クラウドに 保存できるまで 閉じないでください'; } }
      /* ★取り消しが 落ちて いる 間：ok は 取り消しの 字に／ng は 後ろへ 足す（前の 字を 消さない）★ */
      if(_hazushiOchiN()>0){ if(kind==='ok'){ t=_hazushiJi(); kind='ng'; state._savedAt=null; } else if(kind==='ng' && t.indexOf(HAZUSHI_MEJIRUSHI)<0){ t=t+HAZUSHI_KUGIRI+_hazushiJi(); } }
      var e=document.getElementById('save-status'); if(e) e.textContent=t; hozonFuda(kind, t); };
    if(!lsOk) setS('⚠ 保存できません（このブラウザの空き容量）', 'ng'); // 容量超過を握り潰さず表示
    if(window.Store&&Store.cloudSaveState){
      // ★クラウド保存の成否を待ってから表示(失敗を「保存済」と嘘表示しない)
      /* ★雲に保存できていないのに 黙らない★（この端末にしか無い状態になる）
         受け皿は ★その呼び出しの直後★に置く（外側に置くと どの呼び出しの受け皿か分からない） */
      /* ★★★約束を ★返す★ ように した★★★（2026-09-28・★『言う のは 済んでから』の 為★）
         ★何の ため か★ … `empKesu`（人を 消す）は 今まで
           `persistSaveDebounced()` を 呼んで ★返事を 1回も 見ずに★
           「『◯◯』を 削除しました」と 言って いました。
           ⇒ ★★倉庫へ 消しが 行って いなくても ★同じ 字が 出ます★★
           ⇒ ★★＝★『消しました』と 言って 消えて いない★★＝`:5520` の 覚書が 禁じて いる 事
         ★判じは 1文字も 変えて いません★＝★`setS` の 3分け・覆いの 箱は そのまま★
         ★返る 物★ … `{ok, reason}`（`Store.cloudSaveState` の 返り）
           ・転んだ 時は ★言ってから 投げ直す★（今まで通り）＝★受けた 側が 決められる★
         ★呼ぶ 側が 返りを 見なくても 今まで通り 動きます★（★`persistSaveDebounced` は そのまま★） */
      _kumoP = Promise.resolve().then(function(){
        return Store.cloudSaveState(snap).catch(function(e){
          toast('クラウドに保存できませんでした（' + ((e&&e.message)||'つながりません') + '）。この端末にだけ残っています。');
          throw e;
        });
      })
      .then(function(r){
        // no-user=未ログイン=クラウド対象外(ローカル保存が正)→警告しない。ログイン中の実失敗のみ警告。
        if(r&&r.ok===false&&r.reason==='conflict'){ // ★楽観ロック: 上書きせず警告(データ消失防止)。neverSynced=別端末更新でなく"クラウド未読込"→文言を分ける
          setS(r.neverSynced ? '⚠ クラウドに保存済みのデータがあります（未読込）' : '⚠ 別の端末で更新されました（クラウド未保存）', 'ng');
          /* ★★★客の 行き止まりを 直す★★★（2026-09-28・実測から）
             ★前の 形★ … 
                ⇒ ★★１回 訊いて「いいえ」を 押したら ★二度と 訊かない★★
                ⇒ ★その後 保存は 全部 失敗／出るのは 小さな ⚠ の 字だけ★
                ⇒ ★★★お客さんは 何も 保存できない まま 気づかない★★★
             ★実測（なぜ 続くか）★
                ★１回 conflict に なると 控え（）が
                  ★二度と 新しく ならない★★（ の conflict の 道に
                  ★控えを 書く 所が 一つも 無い★）
                ★実物（09-27・同じ 走り）★ … ★覆い 65回／控えは 65回とも 同じ 値★
                ⇒ ★★「一度 転んだら 開き直すまで 保存できない」★★
             ★直し（★お金の 計算には 触りません★）★
                ★★逃げ道を 毎回 出す★★＝★訊くのは 連続しないよう 間を 空ける★
                ★★でも ★二度と 訊かない★のは やめる★★
             ★間を 空ける 訳★ … ★保存は 0.5秒ごとに 走る★
                ⇒ ★毎回 訊くと ★箱が 出たままに なる★★
                ⇒ ★★ー★前の 箱を 閉じて から＋30秒 空いたら また 訊く★★ */
          var _cfIma = Date.now();
          var _cfMae = state._conflictAskedAt || 0;
          var _cfAku = 30000;   /* ★間を 空ける ms（★箱が 出たままに ならない 為★） */
          if(!state._conflictHako && (_cfIma - _cfMae) > _cfAku){
            state._conflictAskedAt = _cfIma;
            state._conflictHako = true;   /* ★箱が 出て いる 間は 重ならせない★ */
            var _cfMsg = r.neverSynced
              ? 'クラウドにこの会社の保存済みデータがあります（まだ読み込めていません）。\n\n最新を読み込みますか？\n・はい＝クラウドの最新を読込（この端末の未保存の編集は失われます）\n・いいえ＝このまま（ローカルには残ります・クラウド保存は保留）'
              : 'この会社の設定・従業員データが、別の端末で更新されています。\n\n最新を読み込みますか？\n・はい＝最新を読込（この端末の未保存の編集は失われます）\n・いいえ＝このまま（ローカルには残ります・クラウド保存は保留）';
            uiConfirm(_cfMsg).then(function(ok){
              state._conflictHako = false;   /* ★箱が 閉じた★ */
              if(ok) location.reload();
            }, function(_e){
              /* ★★黙って 飲み込まない★★＝★箱が 転んだら 字に 出す★
                 ★旗を 戻す のは 必須★（★戻さないと 二度と 訊けない★） */
              state._conflictHako = false;
              console.error('★覆いの 箱が 出せません★', _e);
            });
          }
        }
        /* ★わざと 書かなかった 物は 失敗では ない★（no-user＝未ログイン／held-skipped＝読み込み後に 古い一覧を 出さなかった／
           held-skipped-maboroshi＝幻の 人を 書かなかった）＝★帯に 出すと 嘘の 警告が 全画面に 広がる★ので 名前で 除く。
           ★知らない 理由は 失敗として 出す★（出す 側に 倒す） */
        /* ★読み込みが 落ちた ままなので 書かなかった★（2026-10-14・store.js realSave）＝中の 言葉（load-failed）を 出さない */
        else if(r&&r.ok===false&&r.reason==='load-failed'){ setS('⚠ クラウドを 読み込めていないので、クラウドには まだ 保存していません（明細も）。「もう一度 読み込む」を 押してください', 'ng'); }
        /* ★口が まだ 決まって いないので 書かなかった★（2026-11-14 taiketsu 止め-2）＝★「自動保存済」と 言わない★（倉庫へは 届いて いない） */
        else if(r&&r.ok===false&&r.reason==='kuchi-mada'){ setS('⚠ ログインの 確かめが 済んでいないので、クラウドには まだ 保存していません。画面を 開き直してください', 'ng');   /* ★「もう一度 読み込む」は 読み込みが 落ちた 時しか 出ない＝言わない（taiketsu 任意1）★ */ }
        else if(r&&r.ok===false&&r.reason!=='no-user'&&r.reason!=='held-skipped'&&r.reason!=='held-skipped-maboroshi'){ setS('⚠ クラウド未保存（'+(r.reason||'通信エラー')+'）', 'ng'); }
        else if(lsOk){ state._savedAt=hhmm; setS('自動保存済 '+hhmm, 'ok'); }
        /* ★自分の 保存が 会社を 書けたら 基準の 時刻を 進める★（2026-10-12）＝前は 読み込みでしか 進まず、1回でも 届いた 後に 閉じると
           送れなかった 編集が 開き直しで conflict→クラウドに 負けて 黙って 消えた。
           ★新しい 基準を 入れた 写し（今の 中身＝送った 中身 ⊆ 今）が 書けた 時だけ 進める★（書けなければ 開き直しは conflict＝クラウド＝消えない） */
        var _metaKaeta=false;
        if(r && r.coUA!=null){ var _nb=String(r.coUA); if(_utsushiKaku(snapshot(), _nb)){ _syncMeta.baseCoUA=_nb; _metaKaeta=true; } }
        if(r&&r.ok===true){ var _maeKakenai=_inKakenai; if(_koNo>=_kakenaiNo) _inKakenai=false; else _maeKakenai=false;
          /* ★未送信の 印を 消すのは この 保存が 最後の 編集まで 運んだ 時だけ★（前は 古い 保存の ok でも 消した） */
          if(_koNo>=_henshuNo){ _syncMeta.dirty=false; _metaKaeta=true; }
          if(_maeKakenai && lsOk){ state._savedAt=hhmm; setS('自動保存済 '+hhmm, 'ok'); } }   /* ★クラウドに 届いた＝旗を 降ろして 言い直す★ */
        if(_metaKaeta) _saveSyncMeta();
        return r;                       /* ★★返事を そのまま 返す★★＝★呼んだ 側が 言い回しを 決められる★ */
      }).catch(function(e){
        if(lsOk) setS('⚠ ローカルのみ保存（クラウド通信エラー）', 'ng');
        /* ★★飲み込みません★★＝★呼んだ 側が『届いて いない』と 言える 形で 返す★
           （★投げ直すと 今までの 呼び出し（返りを 見ない 物）が ★未処理の 転び★に なります★
             ⇒ ★だから ★値で 返す★＝`ok:false`★） */
        return { ok:false, reason:(e&&e.message)||'通信エラー' };
      });
    } else if(lsOk){ state._savedAt=hhmm; setS('自動保存済 '+hhmm, 'ok'); }
    /* ★★★ここを 飛ばすと 明細の 保存が 止まります★★★（2026-09-28・★自分の 直しで 1回 踏んだ★）
       ★踏んだ 形★ … 雲の 枝で `return` した ⇒ ★この 行に 来なく なった★
       ⇒ ★★＝★人の 保存は 通る のに 明細が 保存されない★★＝★お金の 紙が 出なく なる★
       ⇒ ★★＝『返り値を 足す』直しは ★`return` の 位置で お金を 壊せます★★
       ⇒ ★だから ★返すのは 一番 下 1か所だけ★★ */
    /* ★その場で 投げたら 古い 約束を 残さない★（taiketsu 10-12【6】＝前の 返らない 約束を 待ち続け、札が 出なかった）。その月の 控えは 落ちた 扱いで 帯 */
    /* ★在籍外の 人は 確定だけを 外しに 行く★（司さん 10-12「外したとおり確定を外す」）＝saveMonthlyPayslips は 在籍の 人しか 送らない */
    try{ _saigoZgP = _hazushiZaisekiGai(); }catch(e){ _saigoZgP = null; console.error('★在籍外の 人の 確定を 外しに 行けません★', e); }
    try{ _saigoSlipP = saveMonthlyPayslips(); }catch(e){ _saigoSlipP = null; console.error('★明細の 保存が その場で 転びました★', e);
      var _ymS=state.month, _kae=false; for(var _k in _hazushi){ if(_k.indexOf(_ymS+'|')===0 && _hazushi[_k]==='machi'){ _hazushi[_k]='ochi'; _kae=true; } } if(_kae){ _hazushiKaku(); _hazushiObi(); } }
    /* ★雲が 在れば その 返事／無ければ ★手元に 書けたか★を 返す★ */
    return _kumoP || Promise.resolve({ ok:!!lsOk, reason: lsOk ? null : 'local' });
  }
  function _misoushinTateru(){ _henshuNo++; _syncMeta.dirty=true; _inKakenai=!_saveSyncMeta(); if(_inKakenai){ _kakenaiNo=_henshuNo; state._savedAt=null; hozonFuda('ng', IN_KAKENAI_JI); }   /* ★小さな 字（#save-status）にも 古い「自動保存済」を 残さない★ */ }
  function persistSaveDebounced(){ _misoushinTateru(); if(_saveT)clearTimeout(_saveT); _saveT=setTimeout(persistSave, 500); }   /* ★編集の度に dirty=true を同期書き＝離脱で取りこぼしても次回ロードで消失を止める（棚d）★ */
  /* ═══ ★古い 画面の まま 月給を 確定させない★（2027-01-01 KAKUTEI-FURUI v9）═══
     順＝月と 人を 控える→欄を 確定（blur）→対象者と 額を 控える→覆い→★読むだけの 確かめ★→覆いを 外す→（最新なら 同じ 拍で）確定の 処理→溜めた 保存。
     ★確定の 処理が 先・溜めた 保存が 後★＝逆だと、落ちた 取り消しの 控えが 残る 人の 下書きが 確定の 行を 倒す（30人×8回で 6回・測った）。 */
  var KAKUTEI_MACHI_MS=10000;
  var _ooi=null;   /* 覆いが 出て いる 間だけ { el, inert:[], ato:溜めた 保存の 約束 } */
  function _ooiTomeru(ev){   /* ★板の 間は 窓の 外の click・input・keydown を 先取りで 止める★（inert の 無い 古い iPhone も 打てない） */
    var t=ev.target; if(t && t.closest && t.closest('.ui-modal-ov')) return;
    ev.stopImmediatePropagation(); if(ev.cancelable) ev.preventDefault();
  }
  function _ooiDasu(){
    var el=document.createElement('div'); el.className='kt-ooi'; el.setAttribute('role','status');
    var ji=document.createElement('div'); ji.className='kt-ooi-ji'; ji.textContent='確かめています'; el.appendChild(ji);
    _ooi={ el:el, inert:[], ato:null };
    ['click','input','keydown'].forEach(function(n){ window.addEventListener(n, _ooiTomeru, true); });
    [].slice.call(document.body.children).forEach(function(c){
      if(c.classList.contains('ui-modal-ov') || c.id==='app-toast' || c.hasAttribute('inert')) return;
      c.setAttribute('inert',''); _ooi.inert.push(c); });
    document.body.appendChild(el);
  }
  /* ★覆いを 外す★（門も 開く）。返り＝覆いの 間に 溜まった 保存（無ければ null） */
  function _ooiHazusu(){
    var o=_ooi; _ooi=null; if(!o) return null;
    ['click','input','keydown'].forEach(function(n){ window.removeEventListener(n, _ooiTomeru, true); });
    o.inert.forEach(function(c){ c.removeAttribute('inert'); });
    if(o.el.parentNode) o.el.parentNode.removeChild(o.el);
    return o.ato;
  }
  /* ★覆いの 間の 保存★＝端末の 写しと 未送信の 印だけ。返り＝覆いの 後に 1回 送った 結果の 約束（削除の 道が then で 待つ） */
  function _ooiNoMaHozon(){
    _misoushinTateru(); _utsushiKaku(snapshot());
    if(!_ooi.ato){ var a={}; a.p=new Promise(function(ok){ a.ok=ok; }); _ooi.ato=a; }
    return _ooi.ato.p;
  }
  function _tameOkuru(ato){
    if(!ato) return;
    try{ ato.ok(persistSave()); }
    catch(e){ console.error('★覆いの 後の 保存が その場で 転びました★', e); ato.ok({ ok:false, reason:(e&&e.message)||'throw' }); }
  }
  /* ★対象者と 額の 控え★＝compute の 結果 全体（合計だけだと 控除だけ 動いた 時を 素通りする） */
  function _kakuteiHikae(ym, hitoriId){
    return JSON.stringify(state.employees.filter(function(e){ return isActiveInMonth(e,ym) && (!hitoriId || e.id===hitoriId); })
      .map(function(e){ var r; try{ r=compute(e); }catch(x){ r='転'+((x&&x.message)||x); } return [e.id, r]; }));
  }
  /* ★確定の 処理の 直前の 見直し★＝月・人・県・読めない 金額・額 が 押した 時の まま か */
  function _kakuteiOnaji(ym, hitoriId, hikae){
    if(state.month!==ym) return false;
    if(hitoriId){
      var em=state.employees.filter(function(e){ return e.id===hitoriId; })[0];
      if(!em || !isActiveInMonth(em,ym) || !String(em.pref||'').trim() || yomenaiOf(em).length) return false;
    } else if(PW().prefStats(activeEmployees(), ctxOf()).missingCount || yomenaiTsukiHito().length) return false;
    return _kakuteiHikae(ym, hitoriId)===hikae;
  }
  function _kakuteiSaishin(){
    if(window.Store && Store.saishinKa) return Store.saishinKa(_syncMeta.baseCoUA);
    return (window.Store && Store.mode==='supabase') ? { k:'fumei', naze:'hiraki' } : { k:'saishin' };   /* ★クラウドなのに 確かめの 口が 無い＝最新と 言わない★／端末だけ＝比べる 相手が 無い */
  }
  var KAKUTEI_TOME_JI={
    chigau:'別の画面か端末で変更されています。画面を読み込み直してから、もう一度確定してください。まだ保存できていない入力と、台帳から取り込んだ内容は消えるので、入れ直してください',
    login:'ログインし直してください',
    yomi:'「もう一度 読み込む」を押してください',
    hiraki:'画面を開き直してください',
    tsushin:'通信を確かめて、もう一度押してください',
    kawatta:'画面が変わりました。額を見て、もう一度押してください' };
  function kakuteiTometa(naze){ return uiAlert('まだ確定していません。\n'+(KAKUTEI_TOME_JI[naze]||KAKUTEI_TOME_JI.tsushin)); }
  /* ym・hitoriId＝押した 拍の 月と 人（今月の 確定は null）／hon＝今までの 確定の 処理 */
  function kakuteiTashikame(ym, hitoriId, hon){
    if(_ooi) return;
    var ae=document.activeElement; if(ae && ae!==document.body && ae.blur) ae.blur();   /* ★打ちかけの 欄を 確定してから 額を 控える★ */
    var hikae=null, tm=null, tashi, cfMochi=!state._conflictHako;   /* cfMochi＝競合の 窓の 印を この 道が 立てたか */
    if(cfMochi) state._conflictHako=true;   /* ★待つ 間と 止めた 窓の 間に 競合の 窓を 重ねない★ */
    var kireta=new Promise(function(ok){ tm=setTimeout(function(){ ok({ k:'fumei', naze:'tsushin' }); }, KAKUTEI_MACHI_MS); });
    try{ hikae=_kakuteiHikae(ym, hitoriId); _ooiDasu(); tashi=Promise.resolve(_kakuteiSaishin()); }catch(e){ tashi=Promise.reject(e); }
    Promise.race([ tashi, kireta ])
      .catch(function(e){ console.error('★確定の 前の 確かめが 転びました★', e); return { k:'fumei', naze:'tsushin' }; })
      .then(function(r){
        clearTimeout(tm);
        var naze='tsushin', ato=null;
        try{ naze = r.k==='saishin' ? (_kakuteiOnaji(ym, hitoriId, hikae) ? null : 'kawatta') : (r.k==='chigau' ? 'chigau' : r.naze); }
        catch(e){ naze='tsushin'; console.error('★確定の 前の 見直しが 転びました★', e); }
        finally{ ato=_ooiHazusu(); }   /* ★どの 終わり方でも 必ず 外す★ */
        if(cfMochi && naze!=='chigau') state._conflictHako=false;
        try{ if(!naze){ _misoushinTateru(); hon(); } }
        finally{ _tameOkuru(ato); }   /* ★確定の 処理より 後★ */
        if(!naze) return;
        renderInput();
        kakuteiTometa(naze).then(function(){ if(cfMochi) state._conflictHako=false; });
      })
      .catch(function(e){ console.error('★確定の 処理が 転びました★', e); });
  }
  // 旧テンプレ名→新テンプレ名(実体準拠)への移行。保存済みstate.preferを吸収
  var PREFER_MIGRATE={cols:'col2_1',cols2:'col2_2',cols3:'col2_3',vstack:'col1_1',vstack2:'col1_2',strips:'col1_3'};
  function migPrefer(p){ return PREFER_MIGRATE[p]||p||'col2_1'; }
  function persistLoad(){ _utsushiYomu(); reloadCloud(); }
  /* ★写しの 持ち主を 決める★（写しと 同期の 印だけを 見る） */
  function _utsushiKuchi(s){
    if(s && typeof s==='object'){
      if(typeof s._kuchi==='string' && s._kuchi) return s._kuchi;
      var ok=_okuttaKatachi(s._okutta); if(ok) return ok.u;   /* ★印の 無い 前の 写し★＝名簿の 口 */
    }
    if(_metaKuchi) return _metaKuchi;   /* ★写しは 無いが 同期の 印を 書いた 口★（倉庫を 採って 何も 押さずに 閉じた 人） */
    if(_syncMeta.baseCoUA!=null || _syncMeta.dirty) return '?';   /* ★ログインして 使った 跡は 在るが 口が 分からない★ */
    return null;
  }
  /* ★端末の 写しを state へ 読む★（起動と、棚から 戻す 時の 同じ 順＝taiketsu N3） */
  function _utsushiYomu(){
    _loadSyncMeta();   /* ★手元の同期メタ(dirty/baseCoUA)を先に読む＝ロード側 newer-wins の材料（棚d）★ */
    var s=null; try{ s=JSON.parse(localStorage.getItem(PKEY)||'null'); }catch(e){}
    /* ★基準の 時刻は 写しの 中の 物を 使う★（写しと 同じ 時に 書いた 基準＝古い タブや 書けなかった 写しと 食い違わない・2026-10-12）。無い 写し（前の 形）は 印の 物のまま */
    if(s && typeof s==='object' && Object.prototype.hasOwnProperty.call(s,'_syncBase')) _syncMeta.baseCoUA=(s._syncBase==null?null:String(s._syncBase));
    _utsushiTab=(s && typeof s==='object' && s._tab!=null) ? String(s._tab) : null;   /* ★写しを 最後に 書いた タブ★（自分の 書きを 信じるかの 門） */
    _okuttaUtsushi=(s && typeof s==='object') ? _okuttaKatachi(s._okutta) : null;     /* ★写しの 名簿（案a）★＝壊れた 形は 捨てる */
    if(s&&s.employees&&s.employees.length){
      if(s.company) state.company=Object.assign(defCompany(), s.company); state.employees=s.employees.map(mergeEmp);
      if(s.month) state.month=s.month; if(s.theme) state.theme=s.theme; if(s.prefer) state.prefer=migPrefer(s.prefer);
      if(s.depts) state.depts=s.depts; if(s.roles) state.roles=s.roles; if(s.showRetired!=null) state.showRetired=s.showRetired;
      if(s.bonus) state.bonus=s.bonus;
      if(s.confirmed) state.confirmed=s.confirmed;
      if(s.nencho) state.nencho=s.nencho;
      if(s.payPatterns) state.payPatterns=s.payPatterns;
      if(s.onboardDone) state.onboardDone=true; if(s.onboardOutput) state.onboardOutput=true;
    }
    /* ★確定の 取り消しの 控えを 読む★（写しの 名簿を 読んだ 後＝写しに 人が 居れば 片付けて よい・開き直しても 黙らない） */
    if(s&&s.employees&&s.employees.length) _hazushiMeiboOk=true;
    _hazushiYomu(); try{ if(_hazushiOchiN()>0) _hazushiObi(); }catch(e){ console.error('★確定の 取り消しの 帯を 出せません★', e); }
    _stateKuchi=_utsushiKuchi(s);
  }
  /* ★★今の 口と 写しの 持ち主を 合わせる★★（倉庫の 答えの 後・applyCloudState の 前）
     uid＝その 読み込み 自身の 口（無い＝ログイン前・口が 確かめられない＝何も しない＝門は 閉じた まま）。
     '?'＝読めた 時だけ 決める：写しが 0人か 倉庫の 人と 1人でも 重なれば その 口（A 本人の 未送信を 残す・taiketsu S3）、重ならなければ 違う 口。読めない 時は 決めない。 */
  function _kuchiAwase(uid, cs, yometa){
    try{
      if(!uid) return;
      var mochi=_stateKuchi;
      if(mochi==='?'){
        if(!yometa) return;
        var cIds={}; ((cs&&cs.employees)||[]).forEach(function(e){ if(e&&e.id) cIds[e.id]=1; });
        var mine=state.employees||[];
        /* ★0人の 写しは 会社も 読まれない★（_utsushiYomu は 人が 居る 写しだけ state へ 入れる）＝0人なら state は 既定＝この 口と 決めても 前の 人の 会社は 渡らない（11-14 ⑬ で 測った） */
        if(!mine.length || mine.some(function(e){ return e&&cIds[e.id]; })) mochi=uid;
      }
      if(mochi!=null && mochi!==uid){
        var utsuseta=_tanaNiUtsusu(mochi);
        _stateShokiNi();
        if(utsuseta) _tanaKaraModosu(uid);
      } else if(mochi==null && _utsushiKara()){
        _tanaKaraModosu(uid);   /* ★写しが 空（前の 人が 棚へ 移して 何も 書かずに 閉じた）＝この 口の 棚が 在れば 戻す★（A→B→A） */
      }
      if(_stateKuchi!==uid) choKesu('');   /* ★口が 替わった＝前の 口の 読みの 印と 行を 捨てる★（この 後 必ず 描き直す） */
      _stateKuchi=uid;
      if(window.Store&&Store.setKakuKuchi) Store.setKakuKuchi(uid);
    }catch(e){ console.error('★口の 合わせが 落ちました＝この ページは クラウドに 書きません★', e); }
  }
  /* ★写し 一式（中身・同期の 印・確定の 取り消しの 控え）を 持ち主の 棚へ 移す★＝★棚に 書けた 時だけ 元を 消す★（taiketsu S4） */
  function _tanaNiUtsusu(mochi){
    var pk=null, sm=null, hz=null;
    try{ pk=localStorage.getItem(PKEY); sm=localStorage.getItem(SMKEY); hz=localStorage.getItem(HAZUSHI_KEY); }catch(e){ console.error('★写しを 読めません★', e); }
    if(pk==null && sm==null && hz==null) return true;
    var key=TANA_KEY+'@'+(mochi==='?' ? ('?'+Date.now()) : mochi);   /* ★口の 分からない 写しは 上書きしない★（taiketsu S3） */
    try{ localStorage.setItem(key, JSON.stringify({ v:1, kuchi:mochi, t:Date.now(), state:pk, meta:sm, hazushi:hz })); }
    catch(e){
      _utsushiTomeru=true;
      console.error('★前に 入った 人の 写しを 棚へ 移せません（このブラウザの空き容量）＝写しは そのまま 残し、この ページは 端末に 書きません★', e);
      hozonFuda('ng', IN_KAKENAI_JI);
      return false;
    }
    try{ localStorage.removeItem(PKEY); localStorage.removeItem(SMKEY); localStorage.removeItem(HAZUSHI_KEY); }
    catch(e){ console.error('★写しを 棚へ 移した 後に 元を 消せません★', e); }
    console.error('★前に 入った 人の 写しを 棚へ 移しました（'+key+'）＝この 口には 出しません・書きません★');
    return true;
  }
  function _utsushiKara(){ try{ return localStorage.getItem(PKEY)==null && localStorage.getItem(SMKEY)==null && localStorage.getItem(HAZUSHI_KEY)==null; }catch(e){ return false; } }
  /* ★state を 誰の 物でも ない 既定に 戻す★（会社 既定・人 0・確定/年調/賞与/型 空・同期の 印 clean・名簿 null・取り消しの 控え 空） */
  function _stateShokiNi(){
    var sh=JSON.parse(_STATE_SHOKI), souko=state._souko;
    Object.keys(state).forEach(function(k){ delete state[k]; });
    Object.assign(state, sh); state.company=Object.assign(defCompany(), sh.company||{}); state._souko=souko;
    if(_saveT){ clearTimeout(_saveT); _saveT=null; }   /* ★前の 人の 待ちの 保存は 出さない★ */
    _syncMeta.dirty=false; _syncMeta.baseCoUA=null;
    _okuttaUtsushi=null; _utsushiTab=null;
    for(var k in _hazushi){ delete _hazushi[k]; } _hazushiMeiboOk=false; _kaishaYonda=false;
    for(var k2 in _zgIchu){ delete _zgIchu[k2]; } for(var k3 in _zgYasumi){ delete _zgYasumi[k3]; }
  }
  /* ★今の 口の 棚が 在れば 写しへ 戻して 読み直す★（A→B→A で A の 未送信の 直しを newer-wins で 拾う＝消さない）。全部 書けたら 棚を 消す */
  function _tanaKaraModosu(uid){
    var key=TANA_KEY+'@'+uid, o=null;
    try{ o=JSON.parse(localStorage.getItem(key)||'null'); }catch(e){ console.error('★棚を 読めません★', e); return; }
    if(!o || typeof o!=='object') return;
    try{
      if(o.state!=null) localStorage.setItem(PKEY, o.state);
      if(o.meta!=null) localStorage.setItem(SMKEY, o.meta);
      if(o.hazushi!=null) localStorage.setItem(HAZUSHI_KEY, o.hazushi);
      localStorage.removeItem(key);
    }catch(e){ console.error('★棚から 写しへ 戻せません（棚は 残します）★', e); }
    _utsushiYomu();
  }
  function applyCloudState(cs){
    var _hitoCs=!!(cs&&cs.employees&&cs.employees.length), _hitoTe=!!(state.employees&&state.employees.length);
    /* ★倉庫に 会社の 行が 在り 人が 0人＋手元も 0人（2026-11-14 会社設定の 上書き）★
       前は 0人で false を 返し、auth.js の 初回アップが 端末の 既定の 会社（振込元 空）で 倉庫の 会社を 上書きしていた。
       ・このページで 1回目（_kaishaHatsu）＝倉庫の 会社を 採る。読み込みの 途中に 入れた 会社の 直しは 入らないので、
         倉庫と も 既定と も 違う 時だけ 窓で 1回 言う（帯は 次の 保存で 消える＝taiketsu 止め1）。
       ・2回目から（_kaishaNido）＝手元の 直しは 読んだ 後の 物＝reconcile に 任せ、下の「手元 0人なら 倉庫」倒しは 外す。 */
    var _kaishaAri=!_hitoCs && !_hitoTe && !!(cs&&cs.company);
    var _kaishaHatsu=_kaishaAri && !_kaishaYonda, _kaishaNido=_kaishaAri && _kaishaYonda;
    if(!_hitoCs && !_kaishaAri) return false;
    var _kaishaKieru=false;
    if(_kaishaHatsu){ try{
      /* ★鍵の 順を 揃えて 比べる★（倉庫の jsonb は 入れ子の 鍵の 順が 変わる＝順だけの 違いで 窓を 出さない・taiketsu 任意B） */
      var _jun=function(v){ if(Array.isArray(v)) return v.map(_jun); if(v&&typeof v==='object'){ var o={}; Object.keys(v).sort().forEach(function(k){ o[k]=_jun(v[k]); }); return o; } return v; };
      var _jJ=function(c){ return JSON.stringify(_jun(Object.assign(defCompany(), c||{}))); };
      var _teJ=_jJ(state.company);
      _kaishaKieru=(_teJ!==_jJ(null)) && (_teJ!==_jJ(cs.company));
    }catch(e){ _kaishaKieru=false; } }
    /* ★★ロード側 newer-wins（2026-10-07 棚(d)・司さん方針）★★
       前は ★updated_at を見ず クラウドで 無条件上書き★＝離脱で クラウド保存を 取りこぼすと
       次回ロードで ★古いクラウドが 新しいローカル編集を 消していた★（remote-always-wins 退化）。
       判じは store.js の 純関数 Store.reconcileOnLoad（app と 試験が 同じ本物を 呼ぶ）。 */
    var dec=null;
    if(_kaishaHatsu) dec={ apply:'cloud', push:false, conflict:false, protect:'cloud' };
    else try{ if(window.Store&&Store.reconcileOnLoad){ dec=Store.reconcileOnLoad({
      localDirty:_syncMeta.dirty, baseCoUA:_syncMeta.baseCoUA, cloudCoUA:cs._coUA,
      /* ★写しを 最後に 書いたのが この タブの 時だけ 自分の 書きを 信じる★（別の タブが 上書きした 写しで この タブの 控えを 使わない） */
      /* ★もう 1つ＝写しの 中の 名簿（案a）★＝中身と 一緒に 動くので タブの 門は 要らない（新しい タブ・アプリを 払った 後でも 効く）。口（uid）が 同じ 時だけ */
      isOwnUA:function(ua){
        if(Store.isOwnCompanyUA && _utsushiTab && _utsushiTab===_tabId && Store.isOwnCompanyUA(ua)) return true;
        return !!(Store.okuttaNiAruKa && Store.okuttaNiAruKa(_okuttaUtsushi, cs._uid, ua));
      }
    }); } }catch(e){ console.error('★reconcileOnLoad が 呼べません（これまでの道で クラウド適用に 倒す）★', e); dec=null; }
    /* ★手元が 0人なら 手元を 採らない★（taiketsu 10-25 止める-1）＝写しが 0人だと 開き直しで 写しを 読まず 会社も 既定の まま（振込元が 空）。
       それを 送ると 倉庫の 会社の 設定を 既定値で 上書きし、人は 0人なので 差分削除も 走らず 消した 人も 消えない。⇒ 倉庫を 採る（消した 人は 戻る＝前の 動き） */
    if(dec && dec.apply==='local' && !_hitoTe && !_kaishaNido){
      console.error('★手元が 0人なので クラウドを 採ります（会社の 設定を 既定値で 上書きしない）★');
      dec={ apply:'cloud', push:false, conflict:true, protect:'cloud' };
    }
    var protect=(dec&&dec.protect)||'replace';
    /* ★保護ドメイン(confirmed/nencho/bonus/payPatterns)の 扱い★（司さん②・2026-10-07＝絶対に消さない/巻き戻さない）
       protect='replace'＝クラウドで置換(手元に未送信編集なし＝失う物なし・値の巻き戻し無し)／
       'local'＝union・葉はローカル優先(オフライン保全)／'cloud'＝union・葉はクラウド優先(記録は消さず・値は巻き戻さない)。
       ★prefer を 取り違えると 賞与/年調の値が 巻き戻る（taiketsu 2026-10-07）＝向きは reconcile が 決める★。 */
    function _mamoru(){
      if(protect==='replace'){
        if(cs.confirmed)state.confirmed=cs.confirmed; if(cs.nencho)state.nencho=cs.nencho;
        if(cs.bonus)state.bonus=cs.bonus; if(cs.payPatterns)state.payPatterns=cs.payPatterns; return;
      }
      var pf=(protect==='local')?'a':'b';
      try{ if(window.Store&&Store.unionNeverLose){
        state.confirmed=Store.unionNeverLose(state.confirmed, cs.confirmed, pf);
        state.nencho=Store.unionNeverLose(state.nencho, cs.nencho, pf);
        state.bonus=Store.unionNeverLose(state.bonus, cs.bonus, pf);
        state.payPatterns=Store.unionNeverLose(state.payPatterns, cs.payPatterns, pf);
      } }catch(e){ console.error('★保護ドメインの union が 落ちました（消失なし・片方は 残る）★', e); }
    }
    /* ★消失を止める核（stage1）＝手元が新しく、クラウドが据置(cloud==base)の時だけ ローカルを保持して 送り直す★
       ＝離脱で 取りこぼした 保存の 回収。★両方編集(conflict)は reconcile が apply='cloud' を返す★＝stage1 では
       ローカル優先で 上書きしない（「次の保存で 他端末が追加した 従業員を 黙って消す」穴 taiketsu A を避ける）。
       Q1「競合でローカル優先」は Phase4(tombstone)＋司さんの判断後の 次段。 */
    if(dec && dec.apply==='local'){
      _loadLocalKept++;
      _mamoru();                      /* protect='local'＝クラウドの保護ドメインも 取り込む（据置なので ほぼ同値・消さない保険） */
      if(dec.push) persistSaveDebounced();   /* 据置＝安全に 送り直し（presence削除も クラウド未進行で 安全） */
      $$('.scr-month').forEach(function(m){ m.value=state.month; }); fillCompany(); warmLedger();
      var actL=$('.screen.active'); if(actL)showScreen(actL.id);
      _hazushiMeiboOk=true; _kaishaYonda=true;
      return true;
    }
    /* apply==='cloud'（未送信編集なし=replace／未同期・競合=union・向きは protect）＝クラウドで 置換。保護は _mamoru が 向きどおり。 */
    state.company=cs.company?Object.assign(defCompany(),cs.company):state.company; state.employees=cs.employees.map(mergeEmp);
    if(cs.month)state.month=cs.month; if(cs.theme)state.theme=cs.theme; if(cs.prefer)state.prefer=migPrefer(cs.prefer);
    if(cs.depts)state.depts=cs.depts; if(cs.roles)state.roles=cs.roles; if(cs.showRetired!=null)state.showRetired=cs.showRetired;
    if(cs.onboardDone)state.onboardDone=true;
    _mamoru();   /* ★confirmed/nencho/bonus/payPatterns＝replace か union（向きは reconcile・消さない/巻き戻さない）★ */
    _syncMeta.baseCoUA=(cs._coUA==null?null:String(cs._coUA)); _syncMeta.dirty=false; _saveSyncMeta();   /* ★クラウドを採った＝基準を更新・cleanに（棚d）★ */
    _okuttaUtsushi=null;   /* ★中身が 倉庫の 物に 替わった＝写しの 名簿は もう この 中身の 物では ない（案a）★ */
    state._prevYm=null; // クラウド復元で前月比キャッシュを無効化(stale防止)
    $$('.scr-month').forEach(function(m){ m.value=state.month; }); fillCompany(); warmLedger(); var act=$('.screen.active'); if(act)showScreen(act.id); _hazushiMeiboOk=true; _kaishaYonda=true;
    if(_kaishaKieru) uiAlert('読み込みの途中に入れた会社の設定は入っていません。もう一度入れてください。', '会社の設定');
    return true; }
  /* ★倉庫の 答えが 来るまで 人の 一覧を 描かない★（2026-09-05 指示役の裁定・案D）
     ★なぜ★＝前は ★端末の 写しで 先に 描き、あとから 倉庫の 本物で 丸ごと 差し替えて★いた。
       ★実測★（候補を 1つずつ 4秒 遅らせて 確定ボタンの 上端を 測った）
         法定データ 0px ／ 確定明細 0px ／ ★倉庫の 状態 3737px★
         前＝従業員 1人「県が未選択」→ 後＝従業員 19人 ＝★1人と 嘘を 見せていた★
       ⇒★裁定④（先に描いて後で消すと 一瞬 嘘が見える）と 同じ形★
     ★state._souko の 3つの 顔★
       'machi' … まだ 答えが 来ていない（★読み込み中と はっきり 出す・押させない★）
       'ok'   … 来た（写しのままで よい 時も 含む）
       'ng'   … ★つながらなかった★（★失敗と 言う・押させない★）
     ★お知らせの 帯と 枠は 先に 出す★＝画面は すぐ 出る。 */
  function reloadCloud(){
    bkKesu();
    if(!(window.Store&&Store.cloudLoadState)){ state._souko='ok'; byMidoku(); bonusEgaku(); return Promise.resolve(false); }
    state._souko='machi'; byMidoku();   /* ★始めと 全部の 終わりで 賞与の 読みを 未読へ★（YOMI-KARA-2A 決め3） */
    var _yondaUid=null;
    return Store.cloudLoadState(function(u){ _yondaUid=u; }).then(function(cs){
      _kuchiAwase(_yondaUid, cs, true);   /* ★applyCloudState の 前★＝前の 人の 写しを この 口に 混ぜない */
      var r=applyCloudState(cs);
      state._souko='ok';
      if(bonusDeteru()) _bmBan++;
      if(!r && !bonusAiteru()) soukoRedraw();   /* 写しのままでも ★読み込み中を 解く★ */
      byOwari();                            /* applyCloudState の 描きは 'ok' の 前＝賞与の 画面は ここで もう一度 描く */
      return r;
    }).catch(function(){
      _kuchiAwase(_yondaUid, null, false);  /* ★読めなくても 口が 分かれば 前の 人の 写しは 移す★ */
      state._souko='ng';                    /* ★黙って 空にしない＝失敗と 言う★ */
      if(!bonusAiteru()) soukoRedraw();
      byOwari();
      return false;
    });
  }
  /* 倉庫の 顔が 変わったら 今 見ている 画面だけ 描き直す（★開いていない 画面は 触らない★） */
  function soukoRedraw(){
    var act=$('.screen.active'); if(act) showScreen(act.id);
  }
  /* ★人の 一覧を 描いてよいか★（machi / ng の 間は 描かない＝二度 描かない） */
  function soukoMachi(){ return state._souko==='machi'; }
  function soukoNG(){ return state._souko==='ng'; }
  /* ★読み込み中／つながらない を はっきり 出す★（★空の 一覧を 出さない＝0人に 見せない★） */
  function soukoHTML(){
    if(soukoNG()){
      return '<div class="cr-warn" style="margin:0 0 10px">⚠ <b>クラウドに つながりませんでした</b>。'
        +'この端末に 残っている 写しは 古いことが あるので、<b>まだ 出しません</b>。'
        +'<div style="margin-top:8px"><button class="btn-ghost" id="b-souko-retry">もう一度 読み込む</button></div></div>';
    }
    return '<div class="cal-box" style="margin:0 0 10px"><div style="font-size:12.5px;color:#333333">'
      +'<b>読み込み中です</b>（あなたの 従業員を クラウドから 読んでいます）。'
      +'<br>読み終わるまで <b>「今月を確定」は 押せません</b>（途中の 数字で 確定しない ため）。</div></div>';
  }
  window.PayslipReloadCloud=reloadCloud; window.PayslipPersistSave=persistSave;

  // 中央(Supabase statutory)の法定データをlibに注入=全国ユーザーへ一括反映。取れなければlibのハードコードのまま(フォールバック=オフラインでも動く)。
  function hydrateStatutory(){
    if(!(window.Store&&Store.getStatutory)) return Promise.resolve(false);
    return Store.getStatutory().then(function(rows){
      if(!rows||!rows.length) return false; // 空=フォールバック
      var sh=SHH(), sa=SAI(), kh=KH(), applied=0;
      // ★どの kind:year を中央のどの出典で上書きしたかを控える（provenance で客に出す）
      rows.forEach(function(r){ if(r&&r.kind) _statSource[r.kind+':'+r.year]={ source_url:r.source_url||null, verified_at:r.verified_at||null }; });
      // 数値表libのbare参照(index.htmlで先にロード済み・calc.js等は同一オブジェクト参照なので変異が伝播)
      var dn=(typeof ShotokuzeiDensan!=='undefined'?ShotokuzeiDensan:window.ShotokuzeiDensan);
      var hi=(typeof ShotokuzeiHei!=='undefined'?ShotokuzeiHei:window.ShotokuzeiHei);
      var hn=NICHI();
      var sz=(typeof SZ==='function'?SZ():(window.ShoyoZei));
      var nn=(typeof Nen_==='function'?Nen_():(window.Nenmatsu));
      var wm=(typeof Warimashi!=='undefined'?Warimashi:window.Warimashi);
      /* ★2026-09-11 指示役1＝労災だけ 流し込む口が 無かった★
         他9種は 中央を 直せば 次に 客が 開いた時に 届くのに、★労災だけ 届かなかった★
         ＝ファイルを 直して 配信するまで 変わらない 状態だった。
         （労災は index.html:201 で 読み込み済・計算でも rousaiPermilOf が 使っている） */
      var rr=(typeof RousaiRitsu!=='undefined'?RousaiRitsu:window.RousaiRitsu);
      rows.forEach(function(r){ try{
        if(r.kind==='saitei_chingin' && sa&&sa.hydrate){ sa.hydrate(r.data, r.year); applied++; }   /* ★年度も渡す＝古い中央で 新しいlibを 潰さない（2026-09-11）★ */
        else if(r.kind==='shakaihoken' && sh&&sh.hydrate){ sh.hydrate(r.year, r.data); applied++; }
        else if(r.kind==='koyo' && kh&&kh.hydrate){ kh.hydrate(r.year, r.data); applied++; }
        else if(r.kind==='shotokuzei_densan' && dn&&dn.hydrate){ dn.hydrate(r.year, r.data); applied++; }
        else if(r.kind==='shotokuzei_hei' && hi&&hi.hydrate){ hi.hydrate(r.year, r.data); applied++; }
        else if(r.kind==='shotokuzei_nichi' && hn&&hn.hydrate){ hn.hydrate(r.year, r.data); applied++; }
        else if(r.kind==='shoyo' && sz&&sz.hydrate){ sz.hydrate(r.year, r.data); applied++; }
        else if(r.kind==='nenmatsu' && nn&&nn.hydrate){ nn.hydrate(r.year, r.data); applied++; }
        else if(r.kind==='warimashi' && wm&&wm.hydrate){ wm.hydrate(r.data); applied++; }
        else if(r.kind==='rousai_ritsu' && rr&&rr.hydrate){ rr.hydrate(r.year, r.data); applied++; }
        /* ★2026-09-11 司さんの指摘で 直した★＝ここには「請求/見積=Exally側」と 書いてあったが ★誤り★。
           ★請求書は Rakunally の 中に 在る（rakually/seikyu/）★。率の 唯一の正も
           kyuyo/lib/shouhizei-ritsu.js を 請求書側が そのまま 読んでいる（seikyu/lib/seikyu-tax.js）。
           ⇒ 消費税の 流し込みは ★請求書の画面側（seikyu/js/seikyu-app.js の hydrateShouhizei）★で やる。
           給与明細では 消費税を 使わないので ここでは 流し込まない（それ自体は そのまま）。 */
      /* ★落ちた行を 黙らない（⑧a・診断）★＝倉庫は「訂正の上書き」の道＝落ちると 内蔵（権威の既定）で進むが、
         ★訂正が 当たらなかった事★は 残す（客向けの 印は 棚1件＝「古い値で動いている」を 画面に出す）。 */
      }catch(e){ console.error('★法定率の 流し込みが 1行 落ちました（内蔵の値で 進みます・' + ((r&&r.kind)||'?') + '/' + ((r&&r.year)||'?') + '）', e); } });
      if(applied){ var act=$('.screen.active'); if(act&&act.id) showScreen(act.id); } // 値が変わった可能性→表示中を再描画
      return applied>0;
    }).catch(function(){ return false; });
  }
  window.PayslipHydrateStatutory=hydrateStatutory;

  /* init */
  persistLoad();
  hydrateStatutory(); // 中央の法定データを非同期で注入(失敗時はlibのハードコードで動く)
  $$('.scr-month').forEach(function(m){ m.value=state.month; });
  fillCompany(); bind(); showScreen('scr-settings');
  // A11y: 描画のたび見た目ラベルを入力のaria-labelへ伝播(全画面/再描画/将来の入力を自動カバー)
  try{ var _a11yObs=new MutationObserver(function(){ if(_a11yObs._t) return; _a11yObs._t=setTimeout(function(){ _a11yObs._t=null; labelInputsA11y(document); },0); }); _a11yObs.observe(document.body,{childList:true,subtree:true}); }catch(e){}
  labelInputsA11y(document);
  // A11y: フォーカスした div/b/span トグルを Enter/Space で発火(委譲clickを叩く)。ネイティブ操作要素は素通り。
  document.addEventListener('keydown', function(e){
    if(e.key!=='Enter' && e.key!==' ' && e.key!=='Spacebar') return;
    var t=e.target; if(!t||!t.matches) return;
    if(t.tagName==='INPUT'||t.tagName==='SELECT'||t.tagName==='TEXTAREA'||t.tagName==='BUTTON'||t.tagName==='A') return;
    if(t.matches(A11Y_TOGGLE_SEL)){ e.preventDefault(); t.click(); }
  });
  // 変更を自動保存(入力/選択/クリック後・離脱時)
  ['input','change','click'].forEach(function(ev){ document.addEventListener(ev, persistSaveDebounced, true); });
  window.addEventListener('beforeunload', persistSave);
  /* ★★iPhone 等 beforeunload が 出ない 端末の 為＝hidden/pagehide で 早出し★★（2026-10-03・指示役と）
     ★訳★ … iOS Safari は beforeunload を 発火しない。上の デバウンス(500ms)の 途中で 閉じ／ホームへ 戻ると
       ★待っている 保存が 倉庫に 届かない★（localStorage には 残る）。hidden/pagehide は 発火するので、
       ★待ち(_saveT)が 在る時だけ★ ★ページが 生きている内に★ 早出しする（keepalive は 使わない＝
       人の写しが 64KB を 超え得る／(a)だけで ほぼ塞がる）。
     ★_saveT を 必ず 消す★＝でないと 500ms 後に もう1本＝1操作2本に なる（指示役①）。
     ★これは「iPhone で 本当に 届く」の 保証では ない★＝早出しの 受け手を 足すだけ（実機の 確認は 別）。 */
  var _flushMachi = function(){ if(_saveT){ clearTimeout(_saveT); _saveT=null; persistSave(); } };
  document.addEventListener('visibilitychange', function(){ if(document.visibilityState==='hidden') _flushMachi(); });
  window.addEventListener('pagehide', _flushMachi);
  /* ★★Phase3（2026-10-07 司さん・棚d）＝離脱時の送信を「保証」にしない＝未送信(dirty)を 戻ってきた時に 必ず送る★★
     ＝iPhone は Background Sync 不可＝「次回ロード／オンライン復帰／タブに戻った時」が本線。
     ・次回ロードの drain は stage1 の applyCloudState（手元が新しければ 保持して push）が担う。
     ・ここで online（線が戻った）と visibilitychange=visible（タブに戻った）を足す＝離脱イベントが
       発火しない端末でも 開き直し/復帰で 未送信が 送られる。persistSaveDebounced は 500ms で畳む＝連打しても1本。 */
  var _drainIfDirty = function(){ if(_syncMeta.dirty){ _drainKai++; persistSaveDebounced(); } };
  window.addEventListener('online', _drainIfDirty);
  document.addEventListener('visibilitychange', function(){ if(document.visibilityState==='visible') _drainIfDirty(); });
  /* ★★下の 帯（`.botnav`）の 高さを 字で 置く★★（2026-09-25）
     ★訳★ … 下に 貼り付く 物（`bottom:0`）は ★下の 帯の 裏に 回ります★
       （09-25 実測＝「今月を確定」の 下の 警告の 箱が ★帯に 切られて いた★）
     ★高さは 決め打ちに しない★ … `.botnav` は `padding-bottom:env(safe-area-inset-bottom)`＝
       ★端末と 画面の 幅で 変わる★（門の 出しでも 帯 53／54／59px と 違って いた）
     ⇒ ★実物を 測って `--bn-h` に 入れる★／★幅が 変わったら 測り直す★
     ★`--envbar-h`（テスト環境の 帯）と 同じ 手★＝1か所で 測って 字に する。 */
  (function(){
    function bnFit(){
      var n=document.querySelector('.botnav');
      var h=n?Math.round(n.getBoundingClientRect().height):0;
      try{ document.documentElement.style.setProperty('--bn-h', h+'px'); }catch(_){ /* 古い browser */ }
      bkFit();
      saFit();   /* ★幅が 変わると 帯の 折り返しも 変わる★＝同じ 受け手で 測り直す */
    }
    bnFit();
    window.addEventListener('resize', bnFit);
    if(window.visualViewport) window.visualViewport.addEventListener('resize', bnFit);
  })();
  if(location.hash.indexOf('emp')>=0){ var b=$('#set-seg .seg-b[data-set="emp"]'); if(b)b.click(); if(state.employees[0]){state.open[state.employees[0].id]=true;} renderEmpMaster(); }
  if(location.hash==='#emphelp'){ openHelp('fuyou'); }
  if(location.hash==='#carcommute'){ var ec=state.employees[0]; if(ec){ec.commuteType='car';ec.commuteKm='12';ec.commute='15000';state.open[ec.id]=true;} var b2=$('#set-seg .seg-b[data-set="emp"]'); if(b2)b2.click(); renderEmpMaster(); }
  if(location.hash==='#input'){ if(state.employees[0]){var e0=state.employees[0]; e0.warimashi.mode='easy'; e0.warimashi.otH='45';e0.warimashi.otM='0';e0.warimashi.nightH='2';e0.warimashi.nightM='0'; state.open['I'+e0.id]=true;} showScreen('scr-input'); }
  if(location.hash==='#inputd'){ if(state.employees[0]){var ed=state.employees[0]; ed.warimashi.mode='detail'; ed.warimashi.detail={ot:{h:'43',m:''},otNight:{h:'2',m:''},over60:{h:'',m:''},over60Night:{h:'',m:''},night:{h:'',m:''},holiday:{h:'',m:''},holidayNight:{h:'1',m:''}}; state.open['I'+ed.id]=true;} showScreen('scr-input'); }
  warmLedger();   /* ★立ち上がった その時に 数え始める★（入力画面を 開く 前に 答えを 用意する） */
  var sm=$('#store-mode'); if(sm) sm.textContent='保存先: '+(((window.Store?Store.mode:'local')==='supabase')?'クラウド':'この端末だけ（他の端末では 見えません）');
})();
