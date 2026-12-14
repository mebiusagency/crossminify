'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),http=require('node:http'),{execFileSync}=require('node:child_process');
const {build}=require('../build.cjs');
const {readSettings}=require('../settings.cjs');
let engines,playwright;try{engines=require('../engines.cjs');}catch(e){if(process.env.REQUIRE_REAL_ENGINES==='1')throw e;}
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
test('real optimizers neither fetch referenced remote assets nor execute project scripts', {skip:!engines}, async t=>{
  const {root,out}=await fixture(t);
  let requests=0;
  const server=http.createServer((request,response)=>{
    requests++;
    response.writeHead(200,{'Content-Type':'text/css'});
    response.end('.unexpected{color:red}');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url='http://127.0.0.1:'+server.address().port+'/sentinel.css';
  await fs.writeFile(path.join(root,'outside.css'),'@import "'+url+'"; p { color: blue; }');
  await fs.writeFile(path.join(root,'offline.js'),'fetch('+JSON.stringify(url)+');');
  await fs.writeFile(path.join(root,'offline.html'),'<!doctype html><html><head><style>@import "'+url+'";</style></head>'+
    '<body><script>fetch('+JSON.stringify(url)+');</script></body></html>');
  await build(root,out,engines,{...settings,html:{...settings.html,minifyCSS:true,minifyJS:true},cross:{enableIdentifiers:false}});
  assert.equal(requests,0);
  for(const name of ['outside.css','offline.js','offline.html']){
    assert((await fs.readFile(path.join(out,name),'utf8')).includes(url));
  }
});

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

test('real Compact and Flat layouts preserve stylesheet, module and binary dependency graph', {skip:!engines}, async t=>{
  for(const layout of ['compact','flat']){
    const {root,out,files}=await fixture(t);
    const binary=Buffer.from([0,1,2,3,255]);await fs.mkdir(path.join(root,'media'));await fs.writeFile(path.join(root,'media','cover.bin'),binary);
    files['index.html']=files['index.html'].replace('</body>','<script type="module">fetch("/media/cover.bin")</script></body>');
    await fs.writeFile(path.join(root,'index.html'),files['index.html']);
    const r=await build(root,out,engines,{...settings,cross:{privateAssets:['styles/theme.css','styles/base.css','scripts/main.mjs','scripts/feature.mjs','media/cover.bin'],layout}});
    assert.equal(r.renamedFiles,5,JSON.stringify(r.skippedFiles));
    for(const [p,s] of Object.entries(files))assert.equal(await fs.readFile(path.join(root,p),'utf8'),s,p);
    for(const target of Object.values(r.fileMap)){assert.equal(target.includes('/'),layout==='compact');await fs.access(path.join(out,target));}
    assert.deepEqual(await fs.readFile(path.join(out,r.fileMap['media/cover.bin'])),binary);
    const css=await fs.readFile(path.join(out,r.fileMap['styles/theme.css']),'utf8');
    const expected=require('node:path').posix.relative(require('node:path').posix.dirname(r.fileMap['styles/theme.css']),'assets/banner.svg');
    assert(css.includes(expected),css);
    const html=await fs.readFile(path.join(out,'index.html'),'utf8');assert(html.includes(r.fileMap['scripts/main.mjs']));assert(html.includes(r.fileMap['media/cover.bin']));
    assert(r.resourceDependencies.some(e=>e.from==='scripts/main.mjs'&&e.target==='scripts/feature.mjs'));
  }
});
test('real Compact dynamic directory family preserves auto-included binary bytes and runtime suffix expression', {skip:!engines}, async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'crossminify-family-')),out=root+'-out',legacyOut=root+'-legacy-out';
  t.after(()=>Promise.all([root,out,legacyOut].map(dir=>fs.rm(dir,{recursive:true,force:true}))));
  await fs.mkdir(path.join(root,'media','luma'),{recursive:true});await fs.writeFile(path.join(root,'media','luma','one.dat'),Buffer.from([1,2,3]));await fs.writeFile(path.join(root,'media','luma','two.dat'),Buffer.from([4,5,6]));
  const js='function loadResource(id){const resource="/media/luma/"+id+".dat";return fetch(resource)}';await fs.writeFile(path.join(root,'main.js'),js);await fs.writeFile(path.join(root,'index.html'),'<script src="main.js"></script>');
  const exportFolder=(directory,key)=>{
    const values={'obfuscation.fileRenaming':true,'obfuscation.layout':'compact',[key]:['media/luma']};
    return build(root,directory,engines,readSettings({get:(name,fallback)=>values[name]??fallback}));
  };
  const r=await exportFolder(out,'obfuscation.selectedFolders');
  const legacy=await exportFolder(legacyOut,'obfuscation.privateDirectoryFamilies');
  assert.deepEqual(r.fileMap,legacy.fileMap);
  for(const name of ['index.html','main.js',...Object.values(r.fileMap)]){
    assert.deepEqual(await fs.readFile(path.join(out,name)),await fs.readFile(path.join(legacyOut,name)),name);
  }
  assert.equal(r.renamedFiles,0);assert.equal(r.changedPaths,2,JSON.stringify(r.skippedFiles));
  assert.equal(r.summary.movedOnly,2);const dest=r.fileMap['media/luma/one.dat'];assert(dest.endsWith('/one.dat'));
  const output=await fs.readFile(path.join(out,'main.js'),'utf8');assert(output.includes('/'+dest.slice(0,-'one.dat'.length)));assert(!output.includes('/media/luma/'));
  assert.deepEqual(await fs.readFile(path.join(out,dest)),Buffer.from([1,2,3]));assert.deepEqual(await fs.readFile(path.join(out,r.fileMap['media/luma/two.dat'])),Buffer.from([4,5,6]));assert.equal(await fs.readFile(path.join(root,'main.js'),'utf8'),js);
});
