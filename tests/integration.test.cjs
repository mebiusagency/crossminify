'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),http=require('node:http'),{execFileSync}=require('node:child_process');
const {build}=require('../build.cjs');
let engines,playwright;try{engines={CleanCSS:require('clean-css'),terser:require('terser'),htmlMinify:require('html-minifier').minify};}catch(e){if(process.env.REQUIRE_REAL_ENGINES==='1')throw e;}
try{playwright=require('playwright');}catch(e){if(process.env.REQUIRE_BROWSER==='1')throw e;}
const settings={css:{level:1},js:{compress:true,mangle:true},html:{collapseWhitespace:true,removeComments:true,removeAttributeQuotes:true},cross:{privateAssets:['assets/banner.svg','styles/theme.css','scripts/feature.mjs']}};
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'crossminify-real-')),out=root+'-out';t.after(async()=>{await fs.rm(root,{recursive:true,force:true});await fs.rm(out,{recursive:true,force:true});});const files={
 'index.html':'<!doctype html><html><head><link rel="stylesheet" href="styles/theme.css?v=1"></head><body><button id="openPanel" aria-controls="resultPanel">Open</button><div id="resultPanel" class="resultPanel">Closed</div><img src="assets/banner.svg" alt="Decorative icon"><script type="module" src="scripts/main.mjs"></script></body></html>',
 'styles/theme.css':'@import "base.css"; :root { --accentTone: rgb(255,0,0); } .resultPanel { color:var(--accentTone); background-image:url(../assets/banner.svg); } .revealedPanel { color:rgb(0,128,0); }',
 'styles/base.css':'button { font-size: 16px; }',
 'scripts/main.mjs':'import {label} from "./feature.mjs"; const button=document.getElementById("openPanel"); const panel=document.getElementById(button.getAttribute("aria-controls")); button.addEventListener("click",()=>{panel.classList.add("revealedPanel");panel.textContent=label;});',
 'scripts/feature.mjs':'export const label="Opened";',
 'assets/banner.svg':'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>'};for(const [p,s] of Object.entries(files)){const target=path.join(root,p);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,s);}return{root,out,files};}
async function serve(root){const types={'.html':'text/html','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript','.svg':'image/svg+xml'};const missing=[];const server=http.createServer(async(req,res)=>{try{const name=new URL(req.url,'http://localhost').pathname;const p=path.resolve(root,'.'+name);if(!p.startsWith(root+path.sep))throw Error('outside');const data=await fs.readFile(p);res.writeHead(200,{'Content-Type':types[path.extname(p)]||'application/octet-stream'});res.end(data);}catch{missing.push(req.url);res.writeHead(404);res.end();}});await new Promise(r=>server.listen(0,'127.0.0.1',r));return {url:`http://127.0.0.1:${server.address().port}/index.html`,missing,close:()=>new Promise(r=>server.close(r))};}
test('real minifiers preserve files, import/URL graph and source', {skip:!engines}, async t=>{const{root,out,files}=await fixture(t);const r=await build(root,out,engines,settings);assert.equal(r.renamedFiles,3,JSON.stringify(r.skippedFiles));assert(r.renamed>=3);for(const [p,s] of Object.entries(files))assert.equal(await fs.readFile(path.join(root,p),'utf8'),s);const html=await fs.readFile(path.join(out,'index.html'),'utf8');assert(html.includes(r.fileMap['styles/theme.css']+'?v=1'));const css=await fs.readFile(path.join(out,r.fileMap['styles/theme.css']),'utf8');assert(css.includes('base.css'));assert(css.includes('../'+r.fileMap['assets/banner.svg']));assert.equal(await fs.readFile(path.join(out,r.fileMap['assets/banner.svg']),'utf8'),files['assets/banner.svg']);});
test('Chromium behavior, computed styles, module imports and resource loading match', {skip:!engines||!playwright||process.env.REQUIRE_BROWSER!=='1'}, async t=>{const{root,out}=await fixture(t);await build(root,out,engines,settings);const a=await serve(root),b=await serve(out);t.after(()=>Promise.all([a.close(),b.close()]));const browser=await playwright.chromium.launch({headless:true});t.after(()=>browser.close());async function check(s){const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));await page.goto(s.url,{waitUntil:'networkidle'});const panel=page.getByText('Closed');assert.equal(await panel.evaluate(e=>getComputedStyle(e).color),'rgb(255, 0, 0)');await page.getByRole('button',{name:'Open'}).click();await page.getByText('Opened').waitFor();assert.equal(await page.getByText('Opened').evaluate(e=>getComputedStyle(e).color),'rgb(0, 128, 0)');assert(await page.locator('img').evaluate(e=>e.complete&&e.naturalWidth===10));assert.deepEqual(errors,[]);assert.deepEqual(s.missing.filter(p=>p!=='/favicon.ico'),[]);await page.close();}await check(a);await check(b);});
test('PHP lint and real HTML minification preserve PHP execution', {skip:!engines||process.env.REQUIRE_PHP!=='1'}, async t=>{const{root,out}=await fixture(t);const php='<!doctype html><html><body><?php $dictionary=json_decode(file_get_contents(__DIR__."/strings.json"), true); ?><p data-copy="greetingKey"><?= $dictionary["greetingKey"] ?></p></body></html>';await fs.writeFile(path.join(root,'index.php'),php);await fs.writeFile(path.join(root,'strings.json'),'{"greetingKey":"Hello from PHP"}');const r=await build(root,out,engines,{...settings,cross:{assumeClosedWorld:true,privateJsonKeys:['greetingKey'],privateJsonFiles:['strings.json'],privatePhpJsonBindings:['dictionary'],jsonKeyAttributes:['data-copy']}});assert(r.map.greetingKey);execFileSync('php',['-l',path.join(out,'index.php')]);const result=execFileSync('php',[path.join(out,'index.php')],{encoding:'utf8'});assert(result.includes('Hello from PHP'));assert(!result.includes('greetingKey'));});

test('real CSS level-2 optimization preserves modern border color and numeric precision', {skip:!engines}, async t=>{
  const {root,out}=await fixture(t);
  await fs.writeFile(path.join(root,'styles','modern.css'),'.modernPanel { border: 1px solid oklch(60% .2 30); width: 1.23456789px; transform: translateX(0px); }');
  await build(root,out,engines,{...settings,css:{compatibility:'*,-properties.zeroUnits',level:{1:{replaceZeroUnits:false,roundingPrecision:false},2:{skipProperties:['border']}}}});
  const css=await fs.readFile(path.join(out,'styles','modern.css'),'utf8');
  const ast=require('postcss').parse(css,{map:false});
  const declarations=new Map();ast.walkDecls(d=>declarations.set(d.prop,d.value));
  assert.match(declarations.get('border')||'',/oklch\(/i);
  assert.equal(declarations.get('width'),'1.23456789px');
});
test('real multipass JS compression preserves observable behavior and explicit build definitions', {skip:!engines}, async t=>{
  const {root,out}=await fixture(t);
  const source='const inputValue=7; const intermediate=inputValue*3; globalThis.answer=__BUILD_DEBUG__ ? -1 : intermediate+2;';
  await fs.writeFile(path.join(root,'scripts','calculation.js'),source);
  await build(root,out,engines,{...settings,js:{mangle:true,compress:{passes:3,collapse_vars:true,reduce_vars:true,unsafe:false,global_defs:{__BUILD_DEBUG__:false}}}});
  const output=await fs.readFile(path.join(out,'scripts','calculation.js'),'utf8');
  const vm=require('node:vm');const before={__BUILD_DEBUG__:false},after={};
  vm.runInNewContext(source,before);vm.runInNewContext(output,after);
  assert.equal(after.answer,before.answer);assert.equal(after.answer,23);
  assert(!output.includes('__BUILD_DEBUG__'));
});
