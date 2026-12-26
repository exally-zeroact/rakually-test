/* seikyu-aoa.js — ★Excelに出す時の中身（行と列の並び・列幅）を作る唯一の場所★
 * ==============================================================================
 * ここは ★表の中身を作るだけ★。SheetJS も Blob も触らない（＝素のNodeで全部測れる）。
 * 実際に .xlsx を組むのは seikyu/js/seikyu-xlsx.js。
 *
 * ★渡した相手の画面で ######## にしない★
 *   日付や金額の列に幅を付けずに出すと、相手のExcelで列が狭く ######## になる（既知の前科）。
 *   だから列幅(cols)をここで必ず返す。
 *
 * ★数は数のまま出す★
 *   金額を "1,234円" のような文字で出すと、相手が足し算できない＝Excelで渡す意味が消える。
 *   桁区切りは書式(z)で付ける。
 *
 * ★税率の数字を1つも書かない★（区分は totals.byRate をそのまま並べる）
 *
 * 【利用】ブラウザ window.SeikyuAoa ／ Node require('./seikyu-aoa.js')
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./seikyu-cols.js'), require('./seikyu-carry.js'), require('./seikyu-doc.js'), require('./seikyu-paper.js'));
  else root.SeikyuAoa = factory(root.SeikyuCols, root.SeikyuCarry, root.SeikyuDoc, root.SeikyuPaper);
})(typeof self !== 'undefined' ? self : this, function (COLS, CARRY, DOC, PAPER) {
  'use strict';
  if (!COLS) throw new Error('seikyu-cols.js を先に読んでください');
  /* ★振込先の分け方は紙と同じ物を使う★（seikyu-paper.js の bankLines） */
  if (!PAPER) throw new Error('seikyu-paper.js を先に読んでください');

  var YEN_FMT = '#,##0';        // 金額（桁区切り・小数なし）
  var NUM_FMT = '#,##0.###';    // 数量（0.5 のような端数も出す）

  function jpDate(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
    if (!m) return '';
    return +m[1] + '年' + (+m[2]) + '月' + (+m[3]) + '日';
  }
  function honorOf(p) {
    var h = (p && (p.honor || p.keisho)) || '';
    if (!h || h === '（なし）' || h === '(なし)' || h === 'なし') return '';
    return h;
  }

  /**
   * build({ inv, tax, partner, org }) → { aoa, cols, numFmt, name }
   *   aoa    … 行の配列（値は数のまま）
   *   cols   … 列幅（[{wch:…}]）★これが無いと相手の画面で ######## になる★
   *   numFmt … [{r,c,z}] 数の書式（桁区切り）。呼ぶ側がセルに当てる
   *   name   … シート名
   */
  function build(o) {
    o = o || {};
    var inv = o.inv || {};
    var tax = o.tax || {};
    var p = o.partner || {};
    var g = o.org || {};
    var isQuote = (inv.doc_type === 'quote');
    var heading = isQuote ? '見積書' : '請求書';

    var aoa = [];
    var numFmt = [];
    function push(row) { aoa.push(row); return aoa.length - 1; }
    function money(r, c) { numFmt.push({ r: r, c: c, z: YEN_FMT }); }
    function qty(r, c) { numFmt.push({ r: r, c: c, z: NUM_FMT }); }

    push([heading]);
    push([]);
    /* ★番号を 出すか は 紙と 同じ 1か所★（PAPER.noDasu・2026-10-14） */
    var noDasu = !(PAPER && PAPER.noDasu) || PAPER.noDasu(o);
    if (noDasu) push(['No.', inv.no || '（未採番）']);
    push([(isQuote ? '見積日' : '請求日'), jpDate(inv.issue_ymd) || '（未入力）']);
    if (inv.due_ymd) push(['お支払期限', jpDate(inv.due_ymd)]);
    push([]);
    push(['宛先', (p.name || '（取引先が未選択）') + (honorOf(p) ? ' ' + honorOf(p) : '')]);
    if (p.addr) push(['', p.addr]);
    push(['自社', g.yago || '（自社情報が未入力）']);
    if (g.addr) push(['', g.addr]);
    if (g.tel) push(['', 'TEL ' + g.tel]);
    if (g.invoiceNo) push(['', '登録番号 ' + g.invoiceNo]);
    push([]);
    /* ★控除と繰越は 紙と 同じ物から 読む★（2026-11-01・紙 281,260 なのに Excel 292,600 だった）
       ・出すかは PAPER.showDeductOf（紙と同じ1か所）
       ・額は seikyu-doc.js の billedOf／payableOf が唯一の正（ここで 足し引きしない）
       ・★読めない控除は 0 にせず「（未確認）」★ */
    var carry = o.carry || null;
    var gen = o.gensen || null;
    var showDeduct = !!(PAPER && PAPER.showDeductOf) && PAPER.showDeductOf(inv, o);
    var deduct = (o.deduct === undefined || o.deduct === null) ? null : Number(o.deduct);
    if (deduct !== null && !Number.isFinite(deduct)) deduct = null;
    if (!showDeduct && deduct === null) deduct = undefined;   // 控除の話が無い紙＝今まで通り
    var hasDeduct = showDeduct && (deduct === null || deduct !== 0);
    var LB = (PAPER && PAPER.labelsOf) ? PAPER.labelsOf(o) : { dedHead: '控除', dedSum: '控除計', finalLabel: '合計' };
    /* ★頭の額は 紙の grandBlock と 同じ式★＝繰越を足し、控除を引いた後 */
    var headBilled = (showDeduct && deduct === null) ? null : DOC.billedOf(tax, carry, deduct);
    var gr = push([(isQuote ? (o.theme && o.theme.kyuKao ? '御' : 'ご') + '見積金額（税込）' : (o.theme && o.theme.kyuKao ? '御' : 'ご') + '請求金額（税込）'), headBilled === null ? '（未確認）' : headBilled]);
    if (headBilled !== null) money(gr, 1);
    if (inv.data && inv.data.subject) push(['件名', inv.data.subject]);
    push([]);

    /* ★列は会社が決めた並び（items）どおりに出す★ 紙とExcelで並びが違うと突き合わせできない。 */
    var spec = COLS.normalizeSpec((o.cols && o.cols.items && o.cols.items.length) ? o.cols : {
      items: ['#', '品名・内容', '数量', '単位', '単価', '金額', '税率'],
      widths: { '#': 28, '品名・内容': 220, '数量': 56, '単位': 44, '単価': 80, '金額': 100, '税率': 56 },
      aligns: {},
    });
    if (COLS.validate(spec.items).length) {
      spec = COLS.normalizeSpec({ items: ['#', '品名・内容', '数量', '単位', '単価', '金額', '税率'] });
    }
    var items = spec.items;

    push(items.slice());
    var lines = Array.isArray(tax.lines) ? tax.lines : [];
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var row = [];
      var fmts = [];
      for (var c = 0; c < items.length; c++) {
        var cell = COLS.cellOf(ln, items[c], i);
        if (cell.text === '') { row.push(''); continue; }
        if (cell.kind === 'money') { row.push(Number(cell.text)); fmts.push([c, 'money']); continue; }
        if (cell.kind === 'num') {
          var n = Number(cell.text);
          if (Number.isFinite(n)) { row.push(n); fmts.push([c, 'qty']); continue; }
        }
        row.push(cell.text);
      }
      var r = push(row);
      for (var f = 0; f < fmts.length; f++) {
        if (fmts[f][1] === 'money') money(r, fmts[f][0]); else qty(r, fmts[f][0]);
      }
    }
    if (!lines.length) { var e0 = items.map(function () { return ''; }); e0[Math.min(1, e0.length - 1)] = '明細がまだ1行もありません'; push(e0); }

    /* 合計は「金額の列」に揃えて出す（無ければ右端） */
    var amtCol = items.findIndex ? items.findIndex(function (k) { return COLS.roleOf(k) === 'amount'; }) : -1;
    if (amtCol < 0) amtCol = items.length - 1;
    var labCol = Math.max(0, amtCol - 1);
    function sumRow(label, v) {
      var row = items.map(function () { return ''; });
      row[labCol] = label; row[amtCol] = Number(v) || 0;
      var r = push(row); money(r, amtCol);
    }
    function textRow(label, text) {
      var row = items.map(function () { return ''; });
      row[labCol] = label; row[amtCol] = text;
      push(row);
    }
    /* ★控除の 行（紙の deductBlock と 同じ 中身）★
       ★読めない額は（未確認）★＝紙の deductBlock と 同じ（紙も 2026-11-02 から ¥0 と 刷らない）。
       Excel は 自分で null／空を 見分けて 0 を作らない。 */
    if (showDeduct) {
      var dLines = Array.isArray(o.deductLines) ? o.deductLines : [];
      push([]);
      var hd = items.map(function () { return ''; }); hd[labCol] = LB.dedHead; push(hd);
      dLines.forEach(function (d) {
        var a = d ? d.amount : null;
        var n = (a === null || a === undefined || a === '') ? NaN : Number(a);
        var nm = String((d && d.name) || '') || '控除';
        if (Number.isFinite(n)) sumRow(nm, n); else textRow(nm, '（未確認）');
      });
      if (deduct === null) textRow(LB.dedSum, '（未確認）'); else sumRow(LB.dedSum, deduct);
    }

    push([]);
    sumRow('小計', tax.subtotal);
    sumRow('消費税', tax.taxTotal);
    /* ★控除を引く紙は ここが「中計」★（紙の sumsRows 型A と同じ並び・言葉）
       小計 → 消費税 → 中計 → 控除（マイナスを付けない・司さん 08-31）→ 合計 */
    sumRow(hasDeduct ? '中計' : '合計', tax.grandTotal);
    if (hasDeduct) {
      if (deduct === null) {
        textRow('控除', '（未確認）');
        textRow(LB.finalLabel, '（未確認）');
      } else {
        sumRow('控除', deduct);
        sumRow(LB.finalLabel, DOC.billedOf(tax, null, deduct));
      }
    }

    /* ★源泉徴収は Excel にも出す★
       紙にだけ出して Excel に出さないと、Excel で数えた人だけ違う額を振り込む。 */
    if (gen && gen.on) {
      sumRow(gen.label, -Math.abs(Number(gen.amount) || 0));
      /* ★差引は「合計請求額（繰越こみ）− 源泉」★ 順番は seikyu-doc.js が唯一の正。
         紙と Excel で別々に足し引きすると、必ずどちらかが間違う。 */
      var pay = (showDeduct && deduct === null) ? null : DOC.payableOf(tax, carry, gen, deduct);
      if (pay === null) {
        var rp = items.map(function () { return ''; });
        rp[labCol] = gen.netLabel; rp[amtCol] = '（未確認）';   // ★0を作らない★
        push(rp);
      } else {
        sumRow(gen.netLabel, pay);
      }
    }

    /* ★繰越も同じ★ 読めていない所は ★0にせず「（未確認）」と字で置く★ */
    if (carry && carry.state === 'first') {
      sumRow('', '');
      var rf = push((function () { var r = items.map(function () { return ''; }); r[labCol] = carry.label || '前回の請求はありません'; return r; })());
      if (rf) { /* 文字なので金額の書式は付けない */ }
    } else if (carry) {
      CARRY.ROWS.forEach(function (r) {
        if (r.key === 'thisTotal') return;                 // 上の「合計」と同じ
        var val = carry[r.key];
        if (val === null || val === undefined) {
          var row = items.map(function () { return ''; });
          row[labCol] = r.label; row[amtCol] = '（未確認）';   // ★0を作らない★
          push(row);
          return;
        }
        sumRow(r.label, val);
      });
      if (carry.label) {
        var rn = items.map(function () { return ''; });
        rn[labCol] = carry.label + ((carry.prevNo && noDasu) ? '（前回 No. ' + carry.prevNo + '）' : '');
        push(rn);
      }
    }

    push([]);
    push(['区分', '対象額', '消費税']);
    var byRate = Array.isArray(tax.byRate) ? tax.byRate : [];
    for (var k = 0; k < byRate.length; k++) {
      var b = byRate[k];
      var rr = push([Number(b.pct) + '% 対象', Number(b.base) || 0, Number(b.tax) || 0]);
      money(rr, 1); money(rr, 2);
    }
    // ★非課税と対象外は別の行（同じ0%でも意味が違う）
    var nt = (tax.nontaxable && Number(tax.nontaxable.base)) || 0;
    if (nt !== 0) { var rn2 = push(['非課税', nt, '']); money(rn2, 1); }
    var ex = (tax.exempt && Number(tax.exempt.base)) || 0;
    if (ex !== 0) { var re = push(['消費税の対象外', ex, '']); money(re, 1); }
    if (!byRate.length && ex === 0 && nt === 0) push(['区分はまだありません', '', '']);

    /* ★振込先の分け方は 紙と同じ物を呼ぶ★（司さん 2026-08-16「全共通にしとんか？」）
       ＝1行目 銀行/支店/種別/口座番号、★2行目 名義★。
       Excel でも同じ形にする（紙だけ直すと、Excel を見た人には違う紙に見える）。 */
    /* ★相手ごとに 出す口座を 決めるのも 紙と同じ物を呼ぶ★（2026-09-02＝banksFor が唯一の正）
       ここを 呼ばないと ★紙は 2口座・Excel は 3口座★ という食い違いが 出る。 */
    var bl = PAPER.banksFor(g, p).lines;
    if (bl.length) {
      push([]);
      bl.forEach(function (line, i) { push([i === 0 ? 'お振込先' : '', line]); });
    }
    if (inv.data && inv.data.memo) { push([]); push(['備考', inv.data.memo]); }

    /* ★列幅★ 会社が決めた幅(pt)から Excel の文字幅(wch)に直す。
       ★これが無いと相手の画面で ######## になる★（列を足しても必ず幅を付ける）。 */
    var cols = items.map(function (k) {
      var w = Number((spec.widths || {})[k]);
      if (!Number.isFinite(w)) w = COLS.BASE_W[k] || 80;
      w = COLS.clampWidth(w);
      return { wch: Math.max(6, Math.min(60, Math.round(w / 5.5))) };
    });

    /* chijimu＝入り切らない数は セルの中で 字を小さくして 収める（書く側＝SeikyuOut.chijimeru） */
    return { aoa: aoa, cols: cols, numFmt: numFmt, merges: tsunagu(aoa, cols, numFmt), chijimu: true, name: heading, YEN_FMT: YEN_FMT, NUM_FMT: NUM_FMT };
  }

  /* 書式どおりの字数。'#,##0.###' は 整数でも 末尾に「.」が 付く（Excel の 決まり） */
  function numLen(v, z) {
    var s = v.toLocaleString('en-US', { maximumFractionDigits: z === NUM_FMT ? 3 : 0 });
    if (z === NUM_FMT && s.indexOf('.') < 0) s += '.';
    return s.length;
  }
  /* ★「名前｜額」だけの行（ご請求金額・繰越）は 右の空きマスと つなぐ★（EXCEL-HABA-A）
     縮めるだけだと 一番大事な額が 小さい字になる。1つでも 入り切らない時だけ、揃えて 全部 つなぐ。
     PAGE_WCH＝A4 縦の 1頁に 入る字数（本物の Excel で 測った 82 の 内側）。越えるなら つながない＝額が 2頁に またがらない。 */
  var PAGE_WCH = 80;
  function tsunagu(aoa, cols, numFmt) {
    var gyo = numFmt.filter(function (f) { return f.c === 1 && aoa[f.r].length === 2 && typeof aoa[f.r][1] === 'number'; });
    var need = gyo.reduce(function (n, f) { return Math.max(n, numLen(aoa[f.r][1], f.z)); }, 0);
    if (cols.length < 3 || need <= cols[1].wch) return [];
    var e = 1, w = cols[1].wch;
    while (w < need && e < cols.length - 1) { e++; w += cols[e].wch; }
    if (cols[0].wch + w > PAGE_WCH) return [];
    return gyo.map(function (f) { return { s: { r: f.r, c: 1 }, e: { r: f.r, c: e } }; });
  }

  return { build: build, numLen: numLen, YEN_FMT: YEN_FMT, NUM_FMT: NUM_FMT, jpDate: jpDate, honorOf: honorOf };
});
