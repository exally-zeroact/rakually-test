import {pathToFileURL} from 'node:url';
const pw=await import('playwright');
import fs from 'node:fs';
const css=fs.readFileSync('kyuyo/css/fonts-google.css','utf8');
const url=[...css.matchAll(/@font-face \{[^}]*Noto Sans JP[^}]*\}/g)].map(m=>m[0]).filter(t=>/U\+0?000-00ff|U\+0-ff|U\+20-7e|U\+0020/i.test(t)).map(t=>t.match(/url\(([^)]+)/)[1])[0];
console.log('url',url);
const FF=(w)=>`@font-face{font-family:K;font-weight:${w};src:url(${url}) format('woff2')}`;
const V={'範囲 400 700':FF('400 700'),'別々 400 と 700':FF('400')+FF('700'),'範囲 100 900':FF('100 900')};
await Promise.all(['webkit','chromium'].map(async en=>{const b=await pw[en].launch();try{await Promise.all(Object.entries(V).map(async([n,c])=>{
 const pg=await b.newPage({viewport:{width:500,height:120},deviceScaleFactor:2});const out=[];
 for(const w of [400,700]){await pg.setContent(`<style>${c} body{margin:0;font:${w} 80px K}</style>136,840`);await pg.evaluate(async()=>{await Promise.all([...document.fonts].map(f=>f.load()));await document.fonts.ready});await pg.waitForTimeout(200);
  const png=(await pg.screenshot()).toString('base64');
  out.push(w+'='+await pg.evaluate(async p=>{const i=new Image();i.src='data:image/png;base64,'+p;await i.decode();const k=document.createElement('canvas');k.width=i.width;k.height=i.height;const x=k.getContext('2d');x.drawImage(i,0,0);const d=x.getImageData(0,0,k.width,k.height).data;let s=0;for(let j=0;j<d.length;j+=4)s+=255-d[j];return Math.round(s/255)},png));}
 console.log(en,n,out.join(' '));}))}finally{await b.close()}}));
