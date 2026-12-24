// node toru.mjs <mae|ato> : TEST に 配信された 部品で 紙を 描き、画面(webkit)と PDF を 保存（倉庫は 触らない・ログインなし）
import fs from 'node:fs'; import {pathToFileURL} from 'node:url';
const tag=process.argv[2],OUT='e';fs.mkdirSync(OUT,{recursive:true});
const pw=await import('playwright');
const b=await pw.webkit.launch();
try{await Promise.all(['hin','kou','kin'].map(async kata=>{
 const pg=await b.newPage({viewport:{width:794,height:1123},deviceScaleFactor:2});
 await pg.goto('https://rakually-test.vercel.app/seikyu/index.html',{waitUntil:'load'});
 await pg.waitForFunction(()=>window.SeikyuTax&&window.SeikyuPaper&&window.SeikyuPdf&&window.SeikyuTemplates&&window.SeikyuCols&&window.KamiJi);
 const o=await pg.evaluate(async kata=>{
  const w=window,P=w.SeikyuPaper,T=w.SeikyuTemplates,X=w.SeikyuTax,C=w.SeikyuCols;
  const ver=[...document.scripts].map(s=>s.src).find(s=>/seikyu-paper/.test(s));
  const L=(name,qty,unit,price)=>({name,qty:String(qty),unit,price:String(price),amount:String(qty*price),rate:10,memo:''});
  const lines=[L('エアコン取付工事',2,'台',48000),L('配管部材',1,'式',18400),L('出張費',1,'回',10000)];
  const tax=X.compute({lines,taxMode:'exclusive',rounding:'floor'}),tp=T.kumiTemplate({kata,no:true,memo:true,koujo:false});
  const h=P.build({inv:{no:'2026-1001',issue_ymd:'2026-12-01',kind:'invoice',lines,totals:{grandTotal:tax.grandTotal},data:{}},tax,partner:{name:'例野工業株式会社',honor:'御中'},org:{yago:'合同会社見本',addr:'東京都架空区見本台1-2-3',tel:'090-0000-0000',invoiceNo:'T9000000000009',bank:'見本銀行 架空支店 普通 1002003'},template:tp,theme:tp.theme,cols:C.normalizeSpec(tp.cols)}).html;
  const by=await w.SeikyuPdf.build(h,{base:'../'});let s='';for(const x of by)s+=String.fromCharCode(x);
  return{ver,pdf:btoa(s),h:w.KamiJi?h.replace('</head>',()=>w.KamiJi.faces(h)+'</head>'):h,atarashii:!!w.KamiJi};
 },kata);
 fs.writeFileSync(`${OUT}/${tag}_${kata}.pdf`,Buffer.from(o.pdf,'base64'));
 await pg.setContent(o.h,{waitUntil:'load'});
 const ji=await pg.evaluate(async()=>{const f=[...document.fonts];await Promise.all(f.map(x=>x.load())).catch(()=>{});await document.fonts.ready;return f.filter(x=>x.status==='loaded').length+'/'+f.length});
 await pg.screenshot({path:`${OUT}/${tag}_${kata}_gamen.png`});
 console.log(tag,kata,'新しい字='+o.atarashii,'字体',ji,o.ver);
}))}finally{await b.close()}
