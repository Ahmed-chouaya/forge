const { chromium } = require('/home/milgraph/Projects/forge/node_modules/playwright');
(async()=>{const b=await chromium.launch();const fs=require('fs');const files=fs.readdirSync('.').filter(f=>/^\d\d-.*\.html$/.test(f));
for(const f of files){for(const w of (f.startsWith('12')?[1300]:f.startsWith('00')?[900]:[1440,390])){const p=await b.newPage({viewport:{width:w,height:900}});await p.goto('file://'+process.cwd()+'/'+f);await p.waitForTimeout(900);
 const r=await p.evaluate(()=>({hs:document.documentElement.scrollWidth>innerWidth,tiny:[...document.querySelectorAll('body *')].filter(e=>e.children.length===0&&e.textContent.trim()&&parseFloat(getComputedStyle(e).fontSize)<11).length,lit:document.querySelectorAll('.btn.lit').length,dots:(document.body.innerText.match(/·/g)||[]).length}));
 await p.screenshot({path:`shots/${f.replace('.html','')}-${w}.png`,fullPage:f.startsWith('00')||f.startsWith('12')||w===390});console.log(f,w,JSON.stringify(r))}}await b.close()})()
