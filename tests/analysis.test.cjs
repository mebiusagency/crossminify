'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {analyzeProject}=require('../analysis.cjs'),{build}=require('../build.cjs'),{readSettings}=require('../settings.cjs');
const config=overrides=>readSettings({get:(k,d)=>Object.hasOwn(overrides,k)?overrides[k]:d});
// Independently authored synthetic project. No customer paths or content.
const project=()=>new Map([
 ['index.php',`<?php
 $route = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
 $locale = match ($route) {'/second' => 'two', default => 'one'};
 $dictionary = json_decode(file_get_contents(__DIR__ . "/translations/$locale.json"), true);
 ?><!doctype html><html><head><title><?= $dictionary['pageTitle'] ?></title><link rel="stylesheet" href="styles/theme.css"><link rel="icon" href="assets/site-icon.ico"></head><body><a class="jumpButton" href="#tileAlpha">Jump</a><div id="tileAlpha" class="tileCard" data-copy="headingLabel"><?= $dictionary['headingLabel'] ?></div><div id="tileBeta" class="tileCard">Other</div><img id="photoNode" data-load="assets/view.jpg"><button data-choice="one">One</button><button data-choice="two">Two</button><script src="logic/entry.js"></script></body></html>`],
 ['styles/theme.css',':root{--accentColor:red}.tileCard{color:var(--accentColor);font-family:demo}.highlighted{color:blue}@font-face{font-family:demo;src:url(../fonts/display.woff2)}'],
 ['logic/entry.js',`function unusedLoader(target){const script=document.createElement('script');script.src=target;document.head.appendChild(script)}
 const links=document.querySelectorAll('.jumpButton');
 function handle(event){const fragment=event.currentTarget.getAttribute('href');document.querySelector(fragment).classList.add('highlighted')}
 links.forEach(link=>link.addEventListener('click',handle));
 const panels={tileAlpha:1,tileBeta:2};Object.entries(panels).forEach(([key,count])=>{document.getElementById(key).title=String(count)});
 const picture=document.getElementById('photoNode');picture.src=picture.dataset.load;
 function companion(node){const current=node.currentSrc;const address=new URL(current,document.baseURI);address.pathname=address.pathname.replace(/\\/([^/]+)\\.(jpg|png)$/i,'/aux/$1.bin');return fetch(address)}
 picture.addEventListener('load',()=>companion(picture));
 const basePath=new URL('../',document.currentScript.src).pathname.replace(/\\/$/,'');
 async function refresh(code){const table=await fetch(\`\${basePath}/translations/\${code}.json\`).then(response=>response.json());document.querySelectorAll('[data-copy]').forEach(node=>node.textContent=table[node.dataset.copy]);document.title=table.pageTitle;}
 document.querySelectorAll('[data-choice]').forEach(button=>button.addEventListener('click',()=>refresh(button.dataset.choice)));
 window.addEventListener('popstate',()=>{const route=location.pathname.slice(basePath.length);refresh(route==='/second'?'two':route.slice(1)||'one')});`],
 ['translations/one.json','{"pageTitle":"First page","headingLabel":"Hello"}'],['translations/two.json','{"pageTitle":"Second page","headingLabel":"Welcome"}']
]);
const resources=['assets/view.jpg','assets/aux/view.bin','fonts/display.woff2','assets/site-icon.ico'];
const analyze=f=>analyzeProject(f,[...f.keys(),...resources]);
async function fixture(t,f=project(),extra=resources){const root=await fs.mkdtemp(path.join(os.tmpdir(),'crossminify-analysis-')),out=root+'-out';t.after(async()=>{await fs.rm(root,{recursive:true,force:true});await fs.rm(out,{recursive:true,force:true});});for(const [p,s] of [...f,...extra.map(p=>[p,Buffer.from([1,2,3,4])])]){const dest=path.join(root,p);await fs.mkdir(path.dirname(dest),{recursive:true});await fs.writeFile(dest,s);}return{root,out};}
const opts=config({'profile':'advanced','obfuscation.fileRenaming':true,'obfuscation.fileRenamingScope':'referenced','obfuscation.layout':'flat'});
async function browserFetchesFixture(root,out,document,source,target,viewport,cancelledFallback=[]){
 const browser=await require('playwright').chromium.launch();
 try{
   for(const [directory,asset,fallback] of [[root,source,cancelledFallback[0]],[out,target,cancelledFallback[1]]]){
     const page=await browser.newPage({viewport});
     const origin='https://fixture.test';
     const errors=[];
     // Keep the mock image transfer open until the fixture's script has run.
     const parsed=page.waitForEvent('domcontentloaded');
     page.on('pageerror',error=>errors.push(String(error)));
     page.on('requestfailed',request=>{
       if(request.resourceType()==='image'&&request.url()===origin+'/'+fallback&&request.failure()?.errorText==='net::ERR_ABORTED')return;
       errors.push(request.url());
     });
     try{
       await page.route(origin+'/**',async route=>{
         const file=new URL(route.request().url()).pathname.slice(1);
         const extension=path.extname(file);
         if(extension==='.png')await parsed;
         const contentType={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.png':'image/png','.css':'text/css'}[extension]||
          'application/octet-stream';
         try{await route.fulfill({contentType,body:await fs.readFile(path.join(directory,file))});}
         catch{await route.fulfill({status:404});}
       });
       const [response]=await Promise.all([page.waitForResponse(origin+'/'+asset),page.goto(origin+'/'+document)]);
       assert.equal(response.status(),200);
       assert.deepEqual(await response.body(),Buffer.from([1,2,3,4]));
       assert.deepEqual(errors,[]);
     }finally{await page.close();}
   }
 }finally{await browser.close();}
}
test('project graph derives PHP dictionaries, DOM lookup values and related binary resources without configuration',()=>{
 const a=analyze(project()),f=a.report.flows[0];assert.equal(a.report.files,9);assert.equal(a.php.size,1);assert(f.closed,JSON.stringify(f.diagnostics));
 assert(f.selectorLookups.some(x=>x.values.includes('tileAlpha')));assert(f.idLookups.some(x=>x.values.includes('tileBeta')));
 for(const kind of ['unreferenced-function','derived-media-url','finite-dom-url','path-suffix-fetch'])assert(f.provedUrls.some(x=>x.kind===kind),kind);
 assert(a.protectedPaths.has('assets/view.jpg'));assert(a.protectedPaths.has('assets/aux/view.bin'));assert(!a.protectedPaths.has('fonts/display.woff2'));
 assert.deepEqual(new Set(a.dictionaryOptions.privateJsonKeys),new Set(['pageTitle','headingLabel']));assert.deepEqual(a.dictionaryOptions.jsonKeyAttributes,['data-copy']);
});
test('real build automatically rewrites proven groups, preserves derived names and keeps the original files',async t=>{
 const f=project(),{root,out}=await fixture(t,f),engines=require('../engines.cjs');const r=await build(root,out,engines,opts);
 for(const name of ['tileCard','highlighted','--accentColor','headingLabel','pageTitle'])assert(r.map[name],name+': '+JSON.stringify(r.skippedDetails[name]));
 assert(!r.map.tileAlpha);assert(!r.map.tileBeta);assert(r.fileMap['fonts/display.woff2'],JSON.stringify(r.skippedFiles));assert(r.fileMap['assets/site-icon.ico']);assert(!r.fileMap['assets/view.jpg']);assert(!r.fileMap['assets/aux/view.bin']);assert(r.analysis.dictionaryApplied);
 for(const [p,s] of f)assert.equal(await fs.readFile(path.join(root,p),'utf8'),s);
 assert.deepEqual(await fs.readFile(path.join(out,'assets/aux/view.bin')),Buffer.from([1,2,3,4]));
 assert.match(r.fileMap['translations/one.json'],/^[0-9a-z]{4,}\.json$/);
 assert.deepEqual(JSON.parse(await fs.readFile(path.join(out,r.fileMap['translations/one.json']),'utf8')),{[r.map.pageTitle]:'First page',[r.map.headingLabel]:'Hello'});
 const dictionary=r.scopedIdentifiers.find(item=>item.kind==='php-template-local'&&item.original==='$dictionary');
 assert(dictionary,'The proven template dictionary binding is renamed independently of its keys');
 assert((await fs.readFile(path.join(out,'index.php'),'utf8')).includes(dictionary.replacement+'[\''+r.map.headingLabel+'\']'));
});
test('opaque templates, external scripts and hidden mutations do not acquire a closed-world proof',()=>{
 for(const [kind,mutate] of [
 ['php',f=>f.set('index.php',f.get('index.php')+'<?php include $unknown; ?>')],
 ['external',f=>f.set('index.php',f.get('index.php')+'<script src="https://example.invalid/runtime.js"></script>')],
 ['other-page',f=>f.set('other.html','<p>Other</p>')],
 ['computed',f=>f.set('logic/entry.js',f.get('logic/entry.js')+';picture[unknownProperty]=unknownValue;')],
 ['alias',f=>f.set('logic/entry.js',f.get('logic/entry.js')+';const externalFetch=window.fetch;externalFetch(unknownValue);')]
 ]){const f=project();mutate(f);const a=analyze(f);assert(!a.report.flows[0].closed,kind);assert.equal(a.dictionaryOptions,null,kind);assert.equal(a.report.flows[0].provedUrls.length,0,kind);}
});
test('dictionary escapes and competing data attribute uses retain original keys',()=>{
 for(const append of [';window.dictionary=table;',';console.log(Object.keys(table));',';document.querySelectorAll("[data-copy]").forEach(el=>console.log(el.dataset.copy));']){
  const f=project();if(append.includes('table'))f.set('logic/entry.js',f.get('logic/entry.js').replace('document.title=table.pageTitle;','document.title=table.pageTitle;'+append));else f.set('logic/entry.js',f.get('logic/entry.js')+append);
  assert.equal(analyze(f).dictionaryOptions,null,append);
 }
 const f=project();f.set('styles/theme.css',f.get('styles/theme.css')+'[data-copy^="heading"]{color:blue}');assert.equal(analyze(f).dictionaryOptions,null);
});
test('unknown runtime media sources do not get a finite derived-file proof',()=>{
 const f=project();f.set('logic/entry.js',f.get('logic/entry.js')+';picture.dataset.load=location.pathname;');const a=analyze(f);
 assert(!a.report.flows[0].provedUrls.some(p=>p.kind==='derived-media-url'));
});
test('a statically proven media companion keeps its relative location and shared stem',async t=>{
 for(const [layout,child,extra,move] of [
   ['original','metadata/','',true],['compact','metadata/','',true],['flat','','',true],
   ['flat','metadata/','',true],['compact','metadata/','console.log(preview.currentSrc);',false]
 ]){
   const source='imagery/preview-card.png',target='imagery/'+child+'preview-card.mesh';
   const unrelated='imagery/other-card.png';
   const html='<!doctype html><html><body><img id="preview" src="'+source+'?size=2"><img src="'+unrelated+'">'+
    '<script src="logic/entry.js"></script></body></html>';
   const script='const preview=document.getElementById("preview");'+
     'preview.addEventListener("load",()=>{const address=new URL(preview.currentSrc,document.baseURI);'+
     'address.pathname=address.pathname.replace(/\\/([^/]+)\\.(png)$/,"/'+child+'$1.mesh");fetch(address);});'+extra;
   const {root,out}=await fixture(t,new Map([['index.html',html],['logic/entry.js',script]]),[source,target,unrelated]);
   const report=await build(root,out,require('../engines.cjs'),{...opts,cross:{...opts.cross,layout,enableIdentifiers:false}});
   assert.equal(Boolean(report.fileMap[source]),move,JSON.stringify(report.skippedFiles));
   assert.equal(Boolean(report.fileMap[target]),move,JSON.stringify(report.skippedFiles));
   if(!move)continue;
   assert(report.fileMap[unrelated]);
   const markup=await fs.readFile(path.join(out,'index.html'),'utf8');
   assert(markup.includes(report.fileMap[source]+'?size=2'));
   const output=await fs.readFile(path.join(out,report.fileMap['logic/entry.js']||'logic/entry.js'),'utf8');
   let load,requested;
   const preview={currentSrc:'https://example.test/'+report.fileMap[source]+'?size=2',addEventListener:(_,callback)=>{load=callback;}};
   require('node:vm').runInNewContext(output,{URL,document:{baseURI:'https://example.test/',getElementById:()=>preview},fetch:address=>{requested=address;}});
   load();
   assert.equal(requested.pathname,'/'+report.fileMap[target]);
   assert.equal(requested.search,'?size=2');
   assert.deepEqual(await fs.readFile(path.join(out,report.fileMap[target])),Buffer.from([1,2,3,4]));
 }
});
test('responsive image alternatives and their companions relocate together',async t=>{
 const images=['gallery/card-one.png','gallery/card-two.png'];
 const companions=['gallery/sidecar/card-one.bin','gallery/sidecar/card-two.bin'];
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0c0AAAAASUVORK5CYII=','base64');
 const candidates=images.map((image,index)=>image+' '+(index+1)+'x').join(', ');
 const independent='gallery/independent.png';
 for(const [attribute,observation,keep,move] of [
   ['srcset',false,false,true],['data-srcset',false,false,true],['data-srcset',true,false,false],['srcset',false,true,false]
 ]){
   const html='<!doctype html><img id="preview" '+attribute+'="'+candidates+'"><img src="'+independent+'"><script src="logic/entry.js"></script>';
   const script='const preview=document.getElementById("preview");preview.addEventListener("load",()=>{'+
    'const selected=preview.currentSrc;const address=new URL(selected,document.baseURI);'+
    'address.pathname=address.pathname.replace(/\\/([^/]+)\\.(png)$/,"/sidecar/$1.bin");fetch(address);});'+
    (attribute==='data-srcset'?'preview.srcset=preview.dataset.srcset;':'')+
    (observation?'console.log(preview.currentSrc);':'');
   const {root,out}=await fixture(t,new Map([['index.html',html],['logic/entry.js',script]]),[...images,...companions,independent]);
   await Promise.all(images.map(file=>fs.writeFile(path.join(root,file),png)));
   const report=await build(root,out,require('../engines.cjs'),keep?{...opts,cross:{...opts.cross,keepPaths:[images[1]]}}:opts);
   for(const file of [...images,...companions])assert.equal(Boolean(report.fileMap[file]),move,JSON.stringify(report.skippedFiles));
   if(keep)assert(report.fileMap[independent],JSON.stringify(report.skippedFiles));
   if(move&&attribute==='data-srcset'&&process.env.REQUIRE_BROWSER==='1'){
     await browserFetchesFixture(root,out,'index.html',companions[0],report.fileMap[companions[0]]);
   }
 }
});
test('picture sources and their fallback retain a shared derived pathname',async t=>{
 const image='photos/leaf.png',fallback='photos/fallback.png';
 const companion='photos/data/leaf.bin',fallbackCompanion='photos/data/fallback.bin';
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0c0AAAAASUVORK5CYII=','base64');
 const html='<!doctype html><link rel="stylesheet" href="layout.css"><style>source[srcset]{width:1px}</style><picture><source id="wide" media="(min-width: 700px)" srcset="'+image+'"><img id="hero" src="'+fallback+'"></picture><script type="module" src="logic/entry.mjs"></script>';
 const script='import "./metadata.mjs";const image=document.getElementById("hero");image.addEventListener("load",()=>{'+
   'const url=new URL(image.currentSrc,document.baseURI);'+
   'url.pathname=url.pathname.replace(/\\/([^/]+)\\.(png)$/,"/data/$1.bin");fetch(url);});';
 for(const [complete,observed,lazy,exposed,styleObserver] of [[true,false,false,false],[false,false,false,false],[true,true,false,false],[true,false,true,false],[true,true,true,false],[true,false,true,true],[true,false,true,false,true]]){
   const helper='export const expectedFormat = "image/png";'+(observed?'console.log(document.querySelector("img").currentSrc);':'');
   const page=lazy?html.replace(' srcset=', ' data-srcset='):html;
   let entry=lazy?script.replace('image.addEventListener("load",()=>{','function loadCompanion(){')
     .replace('fetch(url);});','return fetch(url);}image.addEventListener("load",loadCompanion);')+
     'const wide=document.getElementById("wide");wide.srcset=wide.dataset.srcset;':script;
   if(exposed)entry+='globalThis.loadAsset=loadCompanion;';
   const style='img[aria-label^="example"]{display:block}'+
     (styleObserver?'picture:has(source[data-srcset*="photos/"]) img{display:block}':'');
   const files=new Map([['index.html',page],['layout.css',style],['logic/entry.mjs',entry],['logic/metadata.mjs',helper],[image,png],[fallback,png]]);
   const {root,out}=await fixture(t,files,complete?[companion,fallbackCompanion]:[fallbackCompanion]);
   const report=await build(root,out,require('../engines.cjs'),opts);
   const move=complete&&!observed&&!exposed&&!styleObserver;
   for(const file of [image,fallback,fallbackCompanion])assert.equal(Boolean(report.fileMap[file]),move,JSON.stringify(report.skippedFiles));
   if(move&&process.env.REQUIRE_BROWSER==='1'){
     await browserFetchesFixture(root,out,'index.html',companion,report.fileMap[companion],{width:900,height:600},lazy?[fallback,report.fileMap[fallback]]:[]);
     if(!lazy)await browserFetchesFixture(root,out,'index.html',fallbackCompanion,report.fileMap[fallbackCompanion],{width:500,height:600});
   }
 }
});
test('bounded image ancestors scope PHP media preservation to actual receivers',async t=>{
 const image='photos/card.png',alternate='photos/cover.png',logo='brand/logo.svg';
 const companions=['photos/data/card.bin','photos/data/cover.bin','brand/data/logo.bin'];
 const page=`<?php $label = 'Gallery'; ?><!doctype html><title><?= $label ?></title>
   <picture id="card-group"><img src="${image}"></picture><div class="cover"><img src="${alternate}"></div>
   <div id="brand"><img id="brand-mark" src="${logo}"></div><script src="logic/entry.js"></script>`;
 const script=String.raw`function loadCompanion(media){const url=new URL(media.currentSrc,document.baseURI);
   url.pathname=url.pathname.replace(/\/([^/]+)\.(png|svg)$/,'/data/$1.bin');return fetch(url);}
   document.querySelectorAll('picture img').forEach(image=>image.addEventListener('load',()=>loadCompanion(image)));
   const cover=document.querySelector('.cover img');cover.addEventListener('load',()=>loadCompanion(cover));`;
 for(const [layout,mutation] of [['original',''],['compact',''],['flat',''],
   ['flat','document.getElementById("card-group").append(document.getElementById("brand-mark"));'],
   ['flat','document.getElementById("brand").classList.add("cover");']]){
   const files=new Map([['index.php',page],['logic/entry.js',mutation+script],[logo,'<svg xmlns="http://www.w3.org/2000/svg"/>']]);
   const {root,out}=await fixture(t,files,[image,alternate,...companions]);
   const r=await build(root,out,require('../engines.cjs'),{...opts,cross:{...opts.cross,layout}});
   for(const file of [image,alternate,...companions])assert.equal(r.fileMap[file],undefined);
   assert.equal(Boolean(r.fileMap[logo]),!mutation,JSON.stringify(r.skippedFiles));
 }
});
test('flat relocation synchronizes PHP reads with JavaScript and mixed markup',async t=>{
 const php=`<?php $dictionary=json_decode(file_get_contents(__DIR__ . '/data/copy.json'), true); ?>
 <!doctype html><title><?= $dictionary['title'] ?></title><img src="vectors/mark.svg">
 <?php readfile(__DIR__ . '/vectors/mark.svg'); ?><script src="logic/entry.js"></script>`;
 const files=new Map([['index.php',php],['logic/entry.js','fetch("/data/copy.json");'],
   ['vectors/mark.svg','<svg xmlns="http://www.w3.org/2000/svg"></svg>'],['data/copy.json','{"title":"Gallery"}']]);
 const {root,out}=await fixture(t,files,[]);
 const report=await build(root,out,require('../engines.cjs'),opts);
 for(const name of ['vectors/mark.svg','data/copy.json']){
   assert.match(report.fileMap[name]||'',/^[0-9a-z]{4,}\.[a-z]+$/,JSON.stringify(report.skippedFiles));
 }
 const html=await fs.readFile(path.join(out,'index.php'),'utf8');
 assert(html.includes(report.fileMap['vectors/mark.svg']));
 assert(html.includes(report.fileMap['data/copy.json']));
 if(process.env.REQUIRE_PHP==='1'){
   const run=file=>require('node:child_process').execFileSync('php',[file],{encoding:'utf8'});
   assert(run(path.join(out,'index.php')).includes('<title>Gallery</title>'));
 }
});
test('public structured URLs and private PHP-inlined SVG identifiers are resolved independently',async t=>{
 const document=`<?php
 $description=json_decode(file_get_contents(__DIR__ . '/content.json'), true);
 ?><!doctype html><html><head><title>Workshop</title><script type="application/ld+json">
 {
   "image": "https://example.test/visual/%70ublic.svg",
   "description": "<?= $description['caption'] ?>",
   "range": <?= json_encode($description['range'], JSON_UNESCAPED_UNICODE) ?>,
   "value": 10.123456789012345
 }
 </script></head><body><img src="visual/public.svg"><?php readfile(__DIR__ . '/visual/emblem.svg'); ?>
 <script src="logic/entry.js"></script></body></html>`;
 const svg='<svg xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="localClippingShape"><rect width="18" height="22"/></clipPath></defs>'+
  '<path clip-path="url(#localClippingShape)" d="M0 0H18V22Z"/></svg>';
 for(const observed of [false,true]){
   const js='const localClippingShape=document.getElementById("localClippingShape");'+
    'localClippingShape.setAttribute("clipPathUnits","userSpaceOnUse");'+(observed?'console.log(document.querySelector("script").textContent);':'');
   const data=new Map([['index.php',document],['logic/entry.js',js],['content.json','{"caption":"Studio","range":[1,2]}'],
     ['visual/public.svg','<svg xmlns="http://www.w3.org/2000/svg"/>'],['visual/emblem.svg',svg]]);
   const {root,out}=await fixture(t,data,[]);
   const report=await build(root,out,require('../engines.cjs'),opts);
   assert.equal(report.fileMap['visual/public.svg'],undefined);
   assert.match(report.skippedFiles['visual/public.svg'],/public URL in structured data/);
   assert(report.map.localClippingShape,JSON.stringify(report.skippedDetails));
   const contents=await fs.readFile(path.join(out,'index.php'),'utf8');
   const output=contents.match(/<script type="?application\/ld\+json"?>([\s\S]+?)<\/script>/)[1];
   assert(output.includes('10.123456789012345'));
   assert.equal(/"image"\s+?:\s+/.test(output)||/\n\s*"image"/.test(output),observed);
   if(process.env.REQUIRE_PHP==='1'){
     const run=file=>require('node:child_process').execFileSync('php',[file],{encoding:'utf8'});
     const rendered=run(path.join(out,'index.php')).match(/<script type="?application\/ld\+json"?>([\s\S]+?)<\/script>/)[1];
     assert.deepEqual(JSON.parse(rendered),{image:'https://example.test/visual/%70ublic.svg',description:'Studio',
       range:[1,2],value:10.123456789012345});
   }
 }
});
test('structured media follows the declared site origin and mount without rewriting page or external identities',async t=>{
 const logo='visual/emblem.svg',other='visual/public.svg';
 const site='https://example.test/shop/',external='https://external.test/shop/'+logo;
 const data={'@context':'https://schema.org','@graph':[
   {'@type':'WebSite',url:site,'@id':site+'#site'},
   {'@type':'Organization',url:site+'index.html',logo:site+'visual/%65mblem.svg?v=2#piece',sameAs:[external]},
   {'@type':'ImageObject','@id':site+other,contentUrl:site+other}
 ]};
 for(const [ambiguous,keep,observed] of [[false,false,false],[true,false,false],[false,true,false],[false,false,true]]){
   const canonical='<link rel="canonical" href="'+site+'index.html">'+
    (ambiguous?'<link rel="canonical" href="https://other.test/index.html">':'');
   const html='<!doctype html><html><head><title>Workshop</title>'+canonical+
    '<link rel="stylesheet" href="screen.css"><script type="application/ld+json">'+JSON.stringify(data)+
    '</script></head><body><img id="emblem" src="'+logo+'"><img src="'+other+'">'+
    (observed?'<script src="logic/view.js"></script>':'')+'</body></html>';
   const files=new Map([['index.html',html],['screen.css','#emblem{display:block}'],[other,'<svg/>'],
    [logo,'<svg xmlns="http://www.w3.org/2000/svg"><path id="piece" d="M0 0H2V2Z"/></svg>']]);
   if(observed)files.set('logic/view.js','console.log(document.querySelector("script").textContent);');
   const {root,out}=await fixture(t,files,[]);
   const report=await build(root,out,require('../engines.cjs'),{...opts,cross:{...opts.cross,preserve:keep?[logo]:[]}});
   const moved=report.fileMap[logo];
   assert.equal(Boolean(moved),!ambiguous&&!keep&&!observed,JSON.stringify(report.skippedFiles));
   assert.equal(report.fileMap[other],undefined);
   const generated=await fs.readFile(path.join(out,'index.html'),'utf8');
   const graph=JSON.parse(generated.match(/<script type="?application\/ld\+json"?>(.*?)<\/script>/s)[1]);
   const expected=structuredClone(data);
   if(moved)expected['@graph'][1].logo=site+moved+'?v=2#piece';
   assert.deepEqual(graph,expected);
   assert(generated.includes(site+'index.html'));
   assert((await fs.readFile(path.join(out,moved||logo),'utf8')).includes('id="piece"'));
 }
});

test('social media metadata and JSON-LD follow the same resource in all layouts',async t=>{
 const site='https://shop.example.test/catalog/',image='photos/poster.JPG',audio='sounds/ambient.mp3',video='clips/screening.mp4';
 const graph={'@context':'https://schema.org','@graph':[
  {'@type':'WebSite',url:site},{'@type':'Organization',image:site+image}]};
 const tags=[
  ['property','og:url',site+'index.html'],
  ['property','og:image',site+image+'?v=7#preview'],
  ['property','og:image:secure_url',site+image+'?v=8'],
  ['name','twitter:image',site+image+'?v=9'],
  ['property','og:image:url','/catalog/'+image+'?v=10'],
  ['property','og:video',site+video],
  ['name','twitter:player:stream',site+video+'?q=1'],
  ['property','og:audio',site+audio],
  ['property','og:image', 'https://cdn.example.test/catalog/'+image+'?external=1'],
  ['property','og:title','Launch announcement'],
  ['name','twitter:player',site+'index.html']
 ];
 const html='<!doctype html><html><head><title>Workshop</title><link rel="canonical" href="'+site+'index.html">'+
  tags.map(([attr,key,value])=>'<meta '+attr+'="'+key+'" content="'+value+'">').join('')+
  '<script type="application/ld+json">'+JSON.stringify(graph)+'</script></head><body></body></html>';
 const files=new Map([['index.html',html]]);
 function metadata(source){
  const tree=require('parse5').parse(source),result=[],nodes=[tree];
  while(nodes.length){
   const node=nodes.shift();
   if(node.tagName==='meta'){
    const key=node.attrs.find(a=>['name','property'].includes(a.name));
    result.push([key.name,key.value,node.attrs.find(a=>a.name==='content').value]);
   }
   if(node.childNodes)nodes.unshift(...node.childNodes);
  }
  return result;
 }
 for(const layout of ['original','compact','flat']){
  const {root,out}=await fixture(t,files,[image,video,audio]);
  const report=await build(root,out,require('../engines.cjs'),{...opts,cross:{...opts.cross,layout}});
  for(const file of [image,video,audio]){
   const moved=report.fileMap[file];assert(moved,JSON.stringify(report.skippedFiles));
   assert.deepEqual(await fs.readFile(path.join(out,moved)),Buffer.from([1,2,3,4]));
   assert.deepEqual(await fs.readFile(path.join(root,file)),Buffer.from([1,2,3,4]));
  }
  const generated=await fs.readFile(path.join(out,'index.html'),'utf8');
  const expected=tags.map(([attr,key,value])=>[attr,key,
   value.startsWith(site)||value.startsWith('/catalog/')?[image,video,audio].reduce((v,file)=>v.replace(file,report.fileMap[file]),value):value]);
  assert.deepEqual(metadata(generated),expected);
  const completedGraph=JSON.parse(generated.match(/<script type="?application\/ld\+json"?>(.*?)<\/script>/s)[1]);
  assert.equal(completedGraph['@graph'][1].image,site+report.fileMap[image]);
  assert(report.analysis.edges.some(e=>e.kind==='social-media'&&e.target===image));
 }
});
test('PHP canonical and WebSite metadata authorize share-media relocation without interpreting PHP',async t=>{
 const site='https://gallery.example.test/',image='illustrations/exhibit.jpg';
 const graph={'@context':'https://schema.org','@type':'WebSite',url:site,image:site+image};
 const source='<?php\n $requestPath = parse_url($_SERVER[\'REQUEST_URI\'], PHP_URL_PATH);\n ?>'+
  '<!doctype html><html><head><title>Workshop</title>'+
  '<link rel="canonical" href="'+site.slice(0,-1)+'<?= $requestPath ?>">'+
  '<meta property="og:url" content="'+site.slice(0,-1)+'<?= $requestPath ?>">'+
  '<meta property="og:image" content="'+site+image+'?v=4">'+
  '<script type="application/ld+json">'+JSON.stringify(graph)+'</script></head><body></body></html>';
 const {root,out}=await fixture(t,new Map([['index.php',source]]),[image]);
 const report=await build(root,out,require('../engines.cjs'),opts);
 const moved=report.fileMap[image];assert(moved,JSON.stringify(report.skippedFiles));
 const output=await fs.readFile(path.join(out,'index.php'),'utf8');
 assert(output.includes(site+moved+'?v=4'));
 assert(output.includes(site+moved+'"'));
 assert(output.includes(site.slice(0,-1)+'<?='));
});
test('a proven PHP request path does not authorize arbitrary dynamic social media URLs',async t=>{
 const site='https://gallery.example.test/',image='media/hero.jpg';
 const graph={'@context':'https://schema.org','@type':'WebSite',url:site};
 const source='<?php $requestPath = parse_url($_SERVER[\'REQUEST_URI\'], PHP_URL_PATH); ?>'+
  '<!doctype html><html><head><title>Workshop</title>'+
  '<link rel="canonical" href="'+site.slice(0,-1)+'<?= $requestPath ?>">'+
  '<meta property="og:image" content="'+site.slice(0,-1)+'<?= $requestPath ?>">'+
  '<script type="application/ld+json">'+JSON.stringify(graph)+'</script>'+
  '</head><body><img src="'+image+'"></body></html>';
 const {root,out}=await fixture(t,new Map([['index.php',source]]),[image]);
 const report=await build(root,out,require('../engines.cjs'),opts);
 assert.equal(report.fileMap[image],undefined);
 assert.match(report.skippedFiles[image],/unresolved dynamic social media URL/);
 assert.deepEqual(await fs.readFile(path.join(out,image)),Buffer.from([1,2,3,4]));
});
test('omission rejects a social-only media reference under a declared mount',async t=>{
 const site='https://example.test/shop/',image='media/hero.jpg';
 const html='<!doctype html><link rel="canonical" href="'+site+'index.html">'+
  '<meta name="twitter:image" content="'+site+image+'?v=1">';
 const {root,out}=await fixture(t,new Map([['index.html',html]]),[image]);
 await assert.rejects(build(root,out,require('../engines.cjs'),{...opts,cross:{...opts.cross,omit:[image]}}),/Cannot omit referenced resources/);
});
test('social metadata preserves ambiguous, explicitly kept and observable URLs',async t=>{
 const site='https://example.test/shop/',image='media/hero.jpg';
 const cases=[
  {head:'<meta property="og:url" content="'+site+'index.html">',move:true},
  {head:'',move:false},
  {head:'<link rel="canonical" href="'+site+'index.html"><link rel="canonical" href="https://other.test/index.html">',move:false},
  {head:'<link rel="canonical" href="'+site+'index.html">',keep:true,move:false},
  {head:'<link rel="canonical" href="'+site+'index.html">',script:'console.log(document.querySelector("meta[property]").content);',move:false},
  {head:'<link rel="canonical" href="'+site+'index.html">',style:'meta[content$=".jpg"]{display:none}',move:false}
 ];
 for(const item of cases){
  const html='<!doctype html><html><head><title>Workshop</title>'+item.head+
   '<meta property="og:image" content="'+site+image+'">'+
   (item.style?'<link rel="stylesheet" href="screen.css">':'')+'</head><body>'+
   '<img src="'+image+'">'+(item.script?'<script src="logic/view.js"></script>':'')+'</body></html>';
  const files=new Map([['index.html',html]]);
  if(item.script)files.set('logic/view.js',item.script);
  if(item.style)files.set('screen.css',item.style);
  const {root,out}=await fixture(t,files,[image]);
  const report=await build(root,out,require('../engines.cjs'),{...opts,cross:{...opts.cross,preserve:item.keep?[image]:[]}});
  const moved=report.fileMap[image];
  assert.equal(Boolean(moved),item.move,JSON.stringify({item,skipped:report.skippedFiles}));
  const output=await fs.readFile(path.join(out,'index.html'),'utf8');
  assert(output.includes(site+(moved||image)));
 }
});

test('only direct writes to identified non-media metadata allow social asset relocation',async t=>{
 const site='https://example.test/shop/',image='media/share.jpg';
 const select='document.querySelector(\'meta[property="og:title"]\')';
 const cases=[
  {script:select+'.content="Updated";document.querySelector(\'meta[name="description"]\').content="Updated";',move:true},
  {script:'console.log('+select+'.content);',move:false},
  {script:select+'.content+="!";',move:false},
  {script:'document.querySelector("meta[property]").content="Updated";',move:false},
  {script:'document.querySelector(\'meta[property="og:image"]\').content="Updated";',move:false},
  {script:'const selector=\'meta[property="og:title"]\';document.querySelector(selector).content="Updated";',move:false},
  {script:select+'.content="Updated";console.log(document.querySelector(\'meta[property="og:image"]\').content);',move:false},
  {script:select+'.content="Updated";',extra:'<meta name="og:image" property="og:title" content="Other">',move:false}
 ];
 for(const item of cases){
  const graph={'@context':'https://schema.org','@type':'WebSite',url:site,image:site+image};
  const source='<!doctype html><html><head><title>Workshop</title>'+
   '<link rel="canonical" href="'+site+'index.html">'+
   '<meta name="description" content="Description"><meta property="og:title" content="Title">'+
   '<meta property="og:image" content="'+site+image+'?v=3#preview">'+(item.extra||'')+
   '<script type="application/ld+json">'+JSON.stringify(graph)+'</script>'+
   '</head><body><script src="logic/view.js"></script></body></html>';
  const {root,out}=await fixture(t,new Map([['index.html',source],['logic/view.js',item.script]]),[image]);
  const report=await build(root,out,require('../engines.cjs'),opts);
  const moved=report.fileMap[image];
  assert.equal(Boolean(moved),item.move,JSON.stringify({item,skipped:report.skippedFiles}));
  const output=await fs.readFile(path.join(out,'index.html'),'utf8');
  assert(output.includes(site+(moved||image)+'?v=3#preview'));
  assert(output.includes(site+(moved||image)+'"'));
  assert.deepEqual(await fs.readFile(path.join(out,moved||image)),Buffer.from([1,2,3,4]));
  assert.equal(report.dependencyIssues.length,0);
 }
});

test('a DOM identifier and its same-spelled const binding are distinct',async t=>{
 const html='<!doctype html><div id="detailPanel"></div><script src="logic/entry.js"></script>';
 const lookup='const detailPanel=document.getElementById("detailPanel");detailPanel.textContent="Found";';
 for(const opaque of [false,true]){
   const js=lookup+(opaque?'window[location.hash.slice(1)];':'');
   const {root,out}=await fixture(t,new Map([['index.html',html],['logic/entry.js',js]]),[]);
   const report=await build(root,out,require('../engines.cjs'),opts);
   assert.equal(Boolean(report.map.detailPanel),!opaque,JSON.stringify(report.skippedDetails));
 }
});
test('CSS class names are independent of pseudo-class and native visibility keywords',async t=>{
 const html='<!doctype html><link rel="stylesheet" href="screen.css"><main id="panel" class="active visible">Panel</main><script src="logic/entry.js"></script>';
 const css='.active:active{color:rgb(17,19,23)}.visible{visibility:visible}';
 for(const observed of [false,true]){
   const js='const panel=document.getElementById("panel");Object.assign(panel.style,{visibility:"visible"});'+
    'panel.classList.add("active","visible");'+(observed?'console.log("visible");':'');
   const files=new Map([['index.html',html],['screen.css',css],['logic/entry.js',js]]);
   const {root,out}=await fixture(t,files,[]);
   const report=await build(root,out,require('../engines.cjs'),opts);
   assert(report.map.active,JSON.stringify(report.skippedDetails));
   assert.equal(Boolean(report.map.visible),!observed,JSON.stringify(report.skippedDetails));
   const output=await fs.readFile(path.join(out,report.fileMap['screen.css']||'screen.css'),'utf8');
   assert(output.includes('.'+report.map.active+':active'));
   assert(output.includes('visibility:visible'));
 }
});
test('flat relocation keeps a bounded PHP dictionary family and JavaScript consumer in sync',async t=>{
 const php=`<?php
 $route=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH);
 $locale=match($route){'/second'=>'two',default=>'one'};
 $dictionary=json_decode(file_get_contents(__DIR__ . "/data/copy/$locale.json"), true);
 ?><!doctype html><title><?= $dictionary['title'] ?></title><script src="logic/entry.js"></script>`;
 const files=new Map([['index.php',php],['logic/entry.js','fetch("/data/copy/one.json");'],
   ['data/copy/one.json','{"title":"Gallery"}'],['data/copy/two.json','{"title":"Studio"}']]);
 const {root,out}=await fixture(t,files,[]);
 const r=await build(root,out,require('../engines.cjs'),opts);
 assert.match(r.fileMap['data/copy/one.json']||'',/^[0-9a-z]{4,}\.json$/,JSON.stringify(r.skippedFiles));
 assert.match(r.fileMap['data/copy/two.json'],/^[0-9a-z]{4,}\.json$/);
 if(process.env.REQUIRE_PHP==='1')for(const [uri,title] of [['/','Gallery'],['/second','Studio']]){
   const run=file=>require('node:child_process').execFileSync('php',[file],{encoding:'utf8',env:{...process.env,REQUEST_URI:uri}});
   assert(run(path.join(out,'index.php')).includes(`<title>${title}</title>`));
 }
});
test('script-root dictionary routing moves the known URLs and forwards unmatched navigation inputs',async t=>{
 const php=`<?php
 $route=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH);
 $locale=match($route){'/second'=>'two',default=>'one'};
 $dictionary=json_decode(file_get_contents(__DIR__ . "/data/copy/$locale.json"), true);
 ?><!doctype html><title><?= $dictionary['title'] ?></title><script src="logic/entry.js"></script>`;
 const script=`const root=new URL('../',document.currentScript.src).pathname.replace(/\\/$/,'');
 async function openEntry(route){
   const data=await fetch(\`\${root}/data/copy/\${route}.json\`).then(response=>response.json());
   document.title=data.title;
 }
 openEntry(location.pathname.slice(1));`;
 const files=new Map([['index.php',php],['logic/entry.js',script],['outside.json','{"title":"Other"}'],
   ['data/copy/one.json','{"title":"Gallery"}'],['data/copy/two.json','{"title":"Studio"}']]);
 const {root,out}=await fixture(t,files,[]);
 const view=await build(root,out,require('../engines.cjs'),opts);
 const one=view.fileMap['data/copy/one.json'],two=view.fileMap['data/copy/two.json'];
 assert.match(one||'',/^[0-9a-z]{4,}\.json$/,JSON.stringify(view.skippedFiles));
 assert.match(two,/^[0-9a-z]{4,}\.json$/);
 assert.equal(view.fileMap['outside.json'],undefined);
 const origin='https://example.test',mount='/exhibit/';
 const entry=view.fileMap['logic/entry.js']||'logic/entry.js';
 const compiled=await fs.readFile(path.join(out,entry),'utf8');
 for(const [route,expected] of [['one',one],['%74wo',two],['./two',two],
   ['unknown','data/copy/unknown.json'],['../../outside','data/copy/../../outside.json']]){
   const urls=[],location={origin,pathname:'/'+route},document={location,baseURI:origin+mount+'index.php',currentScript:{src:origin+mount+entry}};
   await require('node:vm').runInNewContext(compiled,{URL,document,location,fetch(input){
     urls.push(input);return Promise.resolve({json:()=>Promise.resolve({title:'Loaded'})});
   }});
   const relative=expected.startsWith('data/')?mount+expected:origin+mount+expected;
   assert.deepEqual(urls,[relative]);
 }
 files.set('logic/entry.js',script.replace('openEntry(location.pathname.slice(1));','openEntry("two");'));
 const finite=await fixture(t,files,[]);
 const result=await build(finite.root,finite.out,require('../engines.cjs'),opts);
 assert(result.fileMap['data/copy/two.json'],JSON.stringify({skips:result.skippedFiles,notes:result.notes}));
 const finiteEntry=result.fileMap['logic/entry.js']||'logic/entry.js';
 const js=await fs.readFile(path.join(finite.out,finiteEntry),'utf8');
 assert(!js.includes('decodeURI'));
 const urls=[],document={baseURI:origin+mount+'index.php',currentScript:{src:origin+mount+finiteEntry}};
 await require('node:vm').runInNewContext(js,{URL,document,fetch(input){
   urls.push(input);return Promise.resolve({json:()=>Promise.resolve({title:'Loaded'})});
 }});
 assert.deepEqual(urls,[mount+result.fileMap['data/copy/two.json']]);
});
test('awaited media companions preserve current-source comparisons and filename predicates',async t=>{
 const image='photos/card_narrow.png',companion='photos/data/card_narrow.bin';
 const markup='<!doctype html><img id="card" src="'+image+'"><script src="logic/entry.js"></script>';
 const script=String.raw`const image=document.getElementById('card');
 image.addEventListener('load',async()=>{
   const before=image.currentSrc;
   const url=new URL(before,document.baseURI);
   url.pathname=url.pathname.replace(/\/([^/]+)\.(png)$/,'/data/$1.bin');
   const response=await fetch(url);
   const bytes=await response.arrayBuffer();
   const same=image.currentSrc===before;
   const narrow=before.includes('_narrow');
 });`;
 for(const [suffix,canMove] of [['',true],[' const observed=response.url;',false]]){
   const source=suffix?script.replace('const same=',suffix+' const same='):script;
   const {root,out}=await fixture(t,new Map([['index.html',markup],['logic/entry.js',source]]),[image,companion]);
   const result=await build(root,out,require('../engines.cjs'),opts);
   assert.equal(Boolean(result.fileMap[image]),canMove,JSON.stringify(result.skippedFiles));
   assert.equal(Boolean(result.fileMap[companion]),canMove);
   if(canMove)assert(!result.fileMap[image].includes('_narrow'));
 }
});
test('a media event resolves a video source element and its derived companion',async t=>{
 const movie='reels/teaser.mp4',companion='reels/data/teaser.bin';
 const markup='<!doctype html><video id="reel"><source src="'+movie+'"></video><script src="logic/entry.js"></script>';
 const js=String.raw`const video=document.querySelector('video');
 video.addEventListener('loadeddata',event=>{
   const media=event.currentTarget;
   const url=new URL(media.currentSrc,document.baseURI);
   url.pathname=url.pathname.replace(/\/([^/]+)\.(mp4)$/,'/data/$1.bin');
   fetch(url);
 });`;
 const {root,out}=await fixture(t,new Map([['index.html',markup],['logic/entry.js',js]]),[movie,companion]);
 const r=await build(root,out,require('../engines.cjs'),opts);
 assert(r.fileMap[movie]&&r.fileMap[companion],JSON.stringify(r.skippedFiles));
 const entry=r.fileMap['logic/entry.js']||'logic/entry.js';
 const output=await fs.readFile(path.join(out,entry),'utf8');
 const origin='https://example.test/',requests=[];
 let handler;
 const video={currentSrc:origin+r.fileMap[movie],addEventListener(name,fn){assert.equal(name,'loadeddata');handler=fn;}};
 require('node:vm').runInNewContext(output,{URL,document:{baseURI:origin,querySelector:()=>video},fetch(url){requests.push(url.href);}});
 handler({currentTarget:video});
 assert.deepEqual(requests,[origin+r.fileMap[companion]]);
});
test('one private helper relocates companions for finite media arguments',async t=>{
 const images=['gallery/north-card.png','gallery/south-card.png'];
 const companions=['gallery/notes/north-card.bin','gallery/notes/south-card.bin'];
 const markup='<!doctype html><img id="north" src="'+images[0]+'"><img id="south" src="'+images[1]+'"><script src="logic/entry.js"></script>';
 const script=String.raw`function loadCompanion(media){
   const url=new URL(media.currentSrc,document.baseURI);
   url.pathname=url.pathname.replace(/\/([^/]+)\.(png)$/,'/notes/$1.bin');
   fetch(url);
 }
 const north=document.getElementById('north'),south=document.getElementById('south');
 north.addEventListener('load',()=>loadCompanion(north));
 south.addEventListener('load',()=>loadCompanion(south));`;
 for(const escape of ['', ' window.consume=loadCompanion;']){
  const {root,out}=await fixture(t,new Map([['index.html',markup],['logic/entry.js',script+escape]]),[...images,...companions]);
  const result=await build(root,out,require('../engines.cjs'),opts);
  for(const file of [...images,...companions])assert.equal(Boolean(result.fileMap[file]),!escape,JSON.stringify(result.skippedFiles));
  if(escape)continue;
  const entry=result.fileMap['logic/entry.js']||'logic/entry.js';
  const compiled=await fs.readFile(path.join(out,entry),'utf8');
  const origin='https://example.test/',requests=[],handlers=[];
  const lookup=Object.fromEntries(images.map((file,index)=>[result.map[path.basename(file,'-card.png')]||path.basename(file,'-card.png'),{
   currentSrc:origin+result.fileMap[file],addEventListener(name,fn){assert.equal(name,'load');handlers[index]=fn;}
  }]));
  require('node:vm').runInNewContext(compiled,{URL,document:{baseURI:origin,getElementById:id=>lookup[id]},fetch(url){requests.push(url.href);}});
  handlers.forEach(handle=>handle());
  assert.deepEqual(requests,companions.map(file=>origin+result.fileMap[file]));
 }
});
test('responsive paths stay consistent through private records, caches and callbacks',async t=>{
 const images=['gallery/display-wide.png','gallery/display-tall.png'];
 const bins=['gallery/payload/display-wide.bin','gallery/payload/display-tall.bin'];
 const fallback='static/standby.svg';
 const html='<!doctype html><picture><source media="(orientation: portrait)" data-srcset="'+images[1]+
   '"><img src="'+fallback+'" data-src="'+images[0]+'"></picture><script src="logic/view.js"></script>';
 const source=String.raw`const staged=new WeakMap();
  const views=[...document.querySelectorAll('picture img')].map(element=>({element}));
  function matches(record,element){
    return record?.address===element.currentSrc;
  }
  async function loadPayload(element){
    const address=element.currentSrc;
    if(!address||matches(staged.get(element),element))return;
    const record={address};
    staged.set(element,record);
    const link=new URL(address,document.baseURI);
    link.pathname=link.pathname.replace(/\/([^/]+)\.(png)$/,'/payload/$1.bin');
    const response=await fetch(link);
    const data=await response.arrayBuffer();
    Object.assign(record,{size:data.byteLength});
    const visible=[];
    for(const {element} of views)visible.push({element,record:staged.get(element)});
    for(const item of visible){
      const {element,record}=item;
      if(matches(record,element))document.title=element.currentSrc.includes('-tall')?'Portrait':'Landscape';
    }
    if(typeof window.trackChoice==='function')trackChoice('display',{title: 'ready'});
  }
  for(const {element} of views){
    element.addEventListener('load',()=>loadPayload(element));
    element.parentElement.querySelectorAll('[data-srcset]').forEach(source=>source.srcset=source.dataset.srcset);
    element.src=element.dataset.src;
  }`;
 for(const [suffix,move] of [['',true],[';window.externalCache=staged;',false],[
   ';document.querySelector("picture img").getAttribute("src");',false
 ],[';for(const {element} of views)console.log(element.currentSrc);',false]]){
  const {root,out}=await fixture(t,new Map([['index.html',html],['logic/view.js',source+suffix],
   [fallback,'<svg xmlns="http://www.w3.org/2000/svg"/>']]),[...images,...bins]);
  const result=await build(root,out,require('../engines.cjs'),opts);
  for(const file of [...images,...bins])assert.equal(Boolean(result.fileMap[file]),move,JSON.stringify(result.skippedFiles));
  assert.equal(Boolean(result.fileMap[fallback]),move);
  if(!move)continue;
  const request=[],sourceElement={dataset:{srcset:result.fileMap[images[1]]}};
  const origin='https://example.test/',node={parentElement:{querySelectorAll:()=>[sourceElement]},
    dataset:{src:result.fileMap[images[0]]},addEventListener(_,callback){this.load=callback;}};
  const script=await fs.readFile(path.join(out,result.fileMap['logic/view.js']||'logic/view.js'),'utf8');
  const document={baseURI:origin,querySelectorAll:()=>[node]};
  require('node:vm').runInNewContext(script,{URL,document,window:{},fetch(url){
    request.push(url.href);
    return Promise.resolve({arrayBuffer:()=>Promise.resolve(new ArrayBuffer(4))});
  }});
  for(const [i,title] of ['Landscape','Portrait'].entries()){
    assert(!result.fileMap[images[i]].includes('-tall'));
    node.currentSrc=origin+result.fileMap[images[i]];
    await node.load();
    await node.load();
    assert.equal(document.title,title);
  }
  node.currentSrc=origin+result.fileMap[images[0]]+'?note=-tall';
  await node.load();
  assert.equal(document.title,'Portrait');
  node.currentSrc=origin+result.fileMap[fallback];
  await node.load();
  assert.deepEqual(request,[...bins.map(file=>origin+result.fileMap[file]),
    origin+result.fileMap[bins[0]]+'?note=-tall',origin+result.fileMap[fallback]]);
 }
});
test('multiple media consumers relocate distinct companions atomically and preserve explicitly kept groups',async t=>{
 const images=['gallery/north-card.png','gallery/south-card.png'];
 const companions=['gallery/notes/north-card.bin','gallery/notes/south-card.bin'];
 const alternate='gallery/alternate/north-card.bin';
 const listener=(receiver,dir)=>receiver+'.addEventListener("load",()=>{const address=new URL('+receiver+
   '.currentSrc,document.baseURI);address.pathname=address.pathname.replace(/\\/([^/]+)\\.(png)$/,"/'+dir+'/$1.bin");fetch(address);});';
 for(const [layout,several,keep] of [
   ['original',true,false],['compact',true,false],['flat',false,false],['flat',true,false],['flat',true,true]
 ]){
   const html='<!doctype html><img id="north" src="'+images[0]+'?preview=yes"><img id="south" src="'+images[1]+
    '"><script src="logic/cards.js"></script>';
   const script='const north=document.getElementById("north"),south=document.getElementById("south");'+
    listener('north','notes')+listener('north',several?'alternate':'notes')+listener('south','notes');
   const files=new Map([['index.html',html],['logic/cards.js',script]]);
   const {root,out}=await fixture(t,files,[...images,...companions,alternate]);
   const report=await build(root,out,require('../engines.cjs'),{...opts,cross:{
    ...opts.cross,layout,enableIdentifiers:false,keepPaths:keep?[alternate]:[]
   }});
   const result=file=>report.fileMap[file]||file;
   assert.equal(Boolean(report.fileMap[images[0]]),!keep,JSON.stringify(report.skippedFiles));
   assert.equal(Boolean(report.fileMap[companions[0]]),!keep);
   assert.equal(Boolean(report.fileMap[alternate]),several&&!keep);
   assert.notEqual(result(companions[0]),result(alternate));
   assert(report.fileMap[images[1]]);
   assert(report.fileMap[companions[1]]);
   const requests=[];
   const preview=(source,suffix='')=>({
    currentSrc:'https://fixture.test/'+result(source)+suffix,addEventListener:(_,run)=>run()
   });
   const nodes={north:preview(images[0],'?preview=yes'),south:preview(images[1])};
   const output=await fs.readFile(path.join(out,result('logic/cards.js')),'utf8');
   require('node:vm').runInNewContext(output,{
    URL,document:{baseURI:'https://fixture.test/',getElementById:id=>nodes[id]},fetch:url=>requests.push(url.pathname+url.search)
   });
   assert.deepEqual(requests,['/'+result(companions[0])+'?preview=yes',
    '/'+result(several?alternate:companions[0])+'?preview=yes','/'+result(companions[1])]);
 }
});
test('media paths move only when every page that can observe them proves its consumers',async t=>{
 const source='gallery/main-card.png',target='gallery/notes/main-card.bin';
 const template=script=>'<!doctype html><img id="preview" src="/'+source+'"><script src="/'+script+'"></script>';
 const scene='const preview=document.getElementById("preview");preview.addEventListener("load",()=>{'+
  'const address=new URL(preview.currentSrc,document.baseURI);'+
  'address.pathname=address.pathname.replace(/\\/([^/]+)\\.(png)$/,"/notes/$1.bin");fetch(address);});';
 for(const observe of [false,true]){
   const files=new Map([
     ['index.html',template('logic/home.js')],['secondary/index.html',template('logic/secondary.js')],
     ['logic/home.js',scene],['logic/secondary.js',scene+(observe?'console.log(preview.currentSrc);':'')]
   ]);
   const {root,out}=await fixture(t,files,[source,target]);
   const report=await build(root,out,require('../engines.cjs'),{...opts,cross:{...opts.cross,enableIdentifiers:false}});
   assert.equal(Boolean(report.fileMap[source]),!observe,JSON.stringify(report.skippedFiles));
   assert.equal(Boolean(report.fileMap[target]),!observe);
   if(!observe)for(const page of ['index.html','secondary/index.html']){
     assert((await fs.readFile(path.join(out,page),'utf8')).includes('/'+report.fileMap[source]));
   }
 }
});
test('immutable URL prefixes propagate through local modules and named reexports',async t=>{
 const files=new Map([
   ['index.html','<!doctype html><script type="module" src="scripts/start.mjs"></script>'],
   ['scripts/start.mjs','import {assetRoot as base} from "../shared/paths.mjs";fetch(base+"sample-card.png");'],
   ['shared/paths.mjs','export {collection as assetRoot} from "./directories.mjs";'],
   ['shared/directories.mjs','export const collection="/illustrations/";']
 ]);
 const source='illustrations/sample-card.png';
 const {root,out}=await fixture(t,files,[source]);
 const engine=require('../engines.cjs');
 const report=await build(root,out,engine,opts);
 const target=report.fileMap[source];
 assert(target,JSON.stringify(report.skippedFiles));
 const output=await fs.readFile(path.join(out,report.fileMap['scripts/start.mjs']),'utf8');
 assert(output.includes('/'+target));
 assert.deepEqual(await fs.readFile(path.join(out,target)),Buffer.from([1,2,3,4]));
 assert(report.analysis.edges.some(edge=>edge.kind==='module-import'&&edge.target==='shared/directories.mjs'));
 assert(report.analysis.flows.some(flow=>flow.file==='scripts/start.mjs'&&flow.closed));
 if(process.env.REQUIRE_BROWSER==='1')await browserFetchesFixture(root,out,'index.html',source,target);

 files.set('shared/directories.mjs','import {assetRoot} from "./paths.mjs";export const collection=assetRoot;');
 const cyclical=analyzeProject(files,[...files.keys(),source]);
 assert(!cyclical.report.flows.find(flow=>flow.file==='scripts/start.mjs').closed);
});
test('parser-ordered classic scripts share immutable URL prefixes across pages',async t=>{
 const configuration='<script src="logic/config.js"></script>';
 const entry='<script src="logic/gallery.js"></script>';
 const source='images/gallery-card.png';
 for(const [second,rename] of [
   [configuration+entry,true],
   [entry+configuration,false],
   [configuration.replace('<script ','<script async ')+entry,false]
 ]){
   const files=new Map([
     ['index.html','<!doctype html>'+configuration+entry],
     ['gallery.html','<!doctype html>'+second],
     ['logic/config.js','const galleryRoot="/images/";'],
     ['logic/gallery.js','fetch(galleryRoot+"gallery-card.png");']
   ]);
   const {root,out}=await fixture(t,files,[source]);
   const result=await build(root,out,require('../engines.cjs'),opts);
   assert.equal(Boolean(result.fileMap[source]),rename,JSON.stringify(result.skippedFiles));
   if(rename){
     const transformed=await fs.readFile(path.join(out,result.fileMap['logic/gallery.js']||'logic/gallery.js'),'utf8');
     assert(transformed.includes('/'+result.fileMap[source]));
     if(process.env.REQUIRE_BROWSER==='1')await browserFetchesFixture(root,out,'gallery.html',source,result.fileMap[source]);
   }
 }
});
test('modules coordinate immutable imports and bounded prefetch effects across the graph',async t=>{
 const files=new Map([
   ['index.html','<!doctype html><script type="module" src="scripts/start.mjs"></script>'],
   ['scripts/start.mjs','import "./prefetch.mjs";import {root} from "./config.mjs";fetch(root+"first-card.png");'],
   ['scripts/prefetch.mjs','import {root} from "./config.mjs";fetch(root+"second-card.png");'],
   ['scripts/config.mjs','export const root="./illustrations/";']
 ]);
 const sources=['illustrations/first-card.png','illustrations/second-card.png'];
 const {root,out}=await fixture(t,files,sources);
 const report=await build(root,out,require('../engines.cjs'),opts);
 for(const source of sources)assert(report.fileMap[source],JSON.stringify(report.skippedFiles));
 const effects=report.analysis.flows.filter(flow=>flow.file!=='scripts/config.mjs');
 assert.equal(effects.length,2);
 assert(effects.every(flow=>flow.closed&&flow.provedUrls.some(proof=>proof.kind==='finite-fetch')));
 if(process.env.REQUIRE_BROWSER==='1')for(const source of sources){
   await browserFetchesFixture(root,out,'index.html',source,report.fileMap[source]);
 }

 files.set('scripts/start.mjs','import "./prefetch.mjs";window.fetch=()=>Promise.resolve();');
 const unsafe=analyzeProject(files,[...files.keys(),...sources]);
 assert(!unsafe.report.flows.find(flow=>flow.file==='scripts/prefetch.mjs').closed);
});
test('parser-ordered classic effects compose writes to a shared URL configuration',async t=>{
 const element=file=>'<script src="/logic/'+file+'.js"></script>';
 const ordered=element('defaults')+element('theme')+element('request');
 const before=element('defaults')+element('request')+element('theme');
 const image='illustrations/story-card.png',themed='illustrations/theme/story-card.png';
 for(const [second,override,rename] of [[ordered,'galleryRoot+"theme/";',true],
  [before,'galleryRoot+"theme/";',false],[ordered,'location.pathname;',false]]){
   const files=new Map([
     ['index.html','<!doctype html>'+ordered],
     ['second.html','<!doctype html>'+second],
     ['logic/defaults.js','let galleryRoot="/illustrations/";'],
     ['logic/theme.js','galleryRoot='+override],
     ['logic/request.js','fetch(galleryRoot+"story-card.png");']
   ]);
   const {root,out}=await fixture(t,files,[image,themed]);
   const result=await build(root,out,require('../engines.cjs'),opts);
   assert.equal(Boolean(result.fileMap[themed]),rename,JSON.stringify(result.skippedFiles));
   assert(!result.fileMap[image]);
   if(rename&&process.env.REQUIRE_BROWSER==='1'){
     await browserFetchesFixture(root,out,'second.html',themed,result.fileMap[themed]);
   }
 }
});
test('static PHP partials contribute DOM identifiers without changing include paths',async t=>{
 for(const [htmlFragment,supported] of [
   ['<section id="includedPanel" class="includedCard" data-caption="Ready">Wait</section>',true],
   ['</body><section id="includedPanel" class="includedCard" data-caption="Ready">Wait</section>',false],
   ['<section id="includedPanel" class="includedCard" data-caption="Ready"><?= $unknown ?></section>',false]
 ]){
   const files=new Map([
     ['index.php','<!doctype html><html><head><link rel="stylesheet" href="theme.css"></head><body>'+
       '<?php require __DIR__ . "/partials/panel.php"; ?><script src="logic/entry.js"></script></body></html>'],
     ['partials/panel.php',htmlFragment],
     ['theme.css','.includedCard{color:blue}'],
     ['logic/entry.js','const node=document.getElementById("includedPanel");node.textContent=node.dataset.caption;']
   ]);
   const {root,out}=await fixture(t,files,[]);
   const result=await build(root,out,require('../engines.cjs'),opts);
   assert.equal(Boolean(result.map.includedCard),supported);
   assert.equal(Boolean(result.map['data-caption']),supported);
   assert.equal(result.analysis.edges.some(edge=>edge.kind==='php-template-include'),supported);
   assert(!result.fileMap['partials/panel.php']);
   if(supported&&process.env.REQUIRE_PHP==='1'){
     const run=cwd=>require('node:child_process').execFileSync('php',['index.php'],{cwd,encoding:'utf8'});
     const original=run(root),output=run(out);
     assert(original.includes('>Wait</section>'));
     assert(output.includes('>Wait</section>'));
     assert(output.includes(result.map.includedCard));
   }
 }
});
test('PHP partial resources use the requesting page base and keep relative URLs intact',async t=>{
 const page='pages/index.php',partial='pages/partials/navigation.php';
 const relative='pages/preview-card.png',direct='pages/partials/preview-card.png',absolute='images/header-icon.png';
 const files=new Map([
   [page,'<!doctype html><body><main><?php require __DIR__ . "/partials/navigation.php"; ?></main></body>'],
   [partial,'<nav class="siteNavigation"><a href="../home.php">Home</a><img src="preview-card.png" alt="Preview">'+
    '<img src="/images/header-icon.png" alt="Header"></nav>'],
   ['home.php','<!doctype html><body>Home</body>']
 ]);
 const {root,out}=await fixture(t,files,[relative,direct,absolute]);
 const report=await build(root,out,require('../engines.cjs'),opts);
 assert(!report.fileMap[relative]);
 assert(!report.fileMap[direct]);
 assert(report.fileMap[absolute]);
 for(const resource of [relative,direct])assert(report.analysis.edges.some(edge=>
  edge.kind==='php-template-relative-url'&&edge.target===resource));
 if(process.env.REQUIRE_PHP==='1'){
   const run=cwd=>require('node:child_process').execFileSync('php',[page],{cwd,encoding:'utf8'});
   const output=run(out);
   assert(output.includes('href="../home.php"'));
   assert(output.includes('src="preview-card.png"'));
   assert(output.includes('src="/'+report.fileMap[absolute]+'"'));
 }
});
test('bounded PHP include variants contribute nested markup and preserve all request-relative assets',async t=>{
 const page='pages/index.php',outer='pages/partials/long.php',leaf='pages/partials/blocks/card.php';
 const files=new Map([
   [page,'<?php $request = parse_url($_SERVER["REQUEST_URI"], PHP_URL_PATH);'+
    '$variant = match ($request) {"/short" => "short", default => "long"}; ?>'+
    '<!doctype html><body><main><?php require __DIR__ . "/partials/$variant.php"; ?></main>'+
    '<script src="/logic/show.js"></script></body>'],
   [outer,'<section><?php require __DIR__ . "/blocks/card.php"; ?></section>'],
   ['pages/partials/short.php','<div id="briefPanel" data-caption="Brief">Short</div>'],
   [leaf,'<div id="fullPanel" data-caption="Detail">Long<img src="cover-card.png" alt="Cover"></div>'],
   ['logic/show.js','const panel=document.getElementById("briefPanel")??document.getElementById("fullPanel");panel.title=panel.dataset.caption;']
 ]);
 const resources=['pages/cover-card.png','pages/partials/cover-card.png','pages/partials/blocks/cover-card.png'];
 const {root,out}=await fixture(t,files,resources);
 const report=await build(root,out,require('../engines.cjs'),opts);
 assert(report.map['data-caption'],JSON.stringify(report.analysis.unresolved));
 assert(report.map.briefPanel);
 assert(report.map.fullPanel);
 assert(report.analysis.edges.some(edge=>edge.kind==='php-template-include'&&edge.from===outer&&edge.target===leaf));
 for(const resource of resources){
   assert(!report.fileMap[resource]);
   assert(report.analysis.edges.some(edge=>edge.kind==='php-template-relative-url'&&edge.target===resource));
 }
 if(process.env.REQUIRE_PHP==='1')for(const [route,title,id] of [['/short','Short','briefPanel'],['/long','Long','fullPanel']]){
   const run=cwd=>require('node:child_process').execFileSync('php',
    ['-r','$_SERVER["REQUEST_URI"]=$argv[1];require $argv[2];',route,page],{cwd,encoding:'utf8'});
   assert(run(root).includes('>'+title));
   const result=run(out);
   assert(result.includes('>'+title));
   assert(result.includes(report.map[id]));
 }
 for(const [file,source] of [
   [leaf,'<article><?php require $external; ?></article>'],
   [outer,'<section><?php require __DIR__ . "/long.php"; ?></section>'],
   [outer,'<section><button><?php require __DIR__ . "/blocks/card.php"; ?></button></section>']
 ]){
   const changed=new Map(files).set(file,source);
   const unsafe=analyzeProject(changed,[...changed.keys(),...resources]);
   assert(!unsafe.report.flows.find(flow=>flow.file==='logic/show.js').closed);
 }
});
test('previously rewritable root-relative literal fetch remains rewritable',async t=>{
 const f=new Map([['index.html','<!doctype html><html><body><script src="logic/entry.js"></script></body></html>'],['logic/entry.js','fetch("/assets/known.png");']]);const{root,out}=await fixture(t,f,['assets/known.png']);const r=await build(root,out,require('../engines.cjs'),opts);assert(r.fileMap['assets/known.png'],JSON.stringify(r.skippedFiles));
});
test('PHP renderer preserves dictionary contents for both routes', {skip:process.env.REQUIRE_PHP!=='1'},async t=>{
 const {root,out}=await fixture(t);const r=await build(root,out,require('../engines.cjs'),opts);assert(r.map.headingLabel);
 const {execFileSync}=require('node:child_process');for(const route of ['/','/second']){const run=dir=>execFileSync('php',['-r','$_SERVER["REQUEST_URI"]=$argv[1];require "index.php";',route],{cwd:dir,encoding:'utf8'});const a=run(root),b=run(out);const title=s=>s.match(/<title>(.*?)<\/title>/s)[1];assert.equal(title(b),title(a));assert(b.includes(route==='/second'?'Welcome':'Hello'));}
});
test('browser keeps dynamic fragments, derived media fetches and styles equivalent', {skip:process.env.REQUIRE_BROWSER!=='1'},async t=>{
 const f=new Map([
  ['index.html','<!doctype html><html><head><link rel="stylesheet" href="styles/theme.css"><link rel="icon" href="assets/site-icon.ico"></head><body><a class="jumpButton" href="#tileAlpha">Jump</a><div id="tileAlpha" class="tileCard">Ready</div><img id="photoNode" data-load="assets/view.png"><script src="logic/entry.js"></script></body></html>'],
  ['styles/theme.css',':root{--accentColor:red}.tileCard{color:var(--accentColor)}.highlighted{color:blue}'],
  ['logic/entry.js',`const links=document.querySelectorAll('.jumpButton');function handle(event){event.preventDefault();const fragment=event.currentTarget.getAttribute('href');document.querySelector(fragment).classList.add('highlighted')}links.forEach(link=>link.addEventListener('click',handle));const picture=document.getElementById('photoNode');function companion(node){const current=node.currentSrc;const address=new URL(current,document.baseURI);address.pathname=address.pathname.replace(/\\/([^/]+)\\.(jpg|png)$/i,'/aux/$1.bin');return fetch(address)}picture.addEventListener('load',async()=>{const result=await companion(picture);document.body.dataset.loaded=await result.text()});picture.src=picture.dataset.load;`]
 ]);
 const {root,out}=await fixture(t,f,[]);await fs.mkdir(path.join(root,'assets','aux'),{recursive:true});
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0c0AAAAASUVORK5CYII=','base64');
 await fs.writeFile(path.join(root,'assets','view.png'),png);await fs.writeFile(path.join(root,'assets','aux','view.bin'),'loaded');await fs.writeFile(path.join(root,'assets','site-icon.ico'),png);
 const r=await build(root,out,require('../engines.cjs'),opts);assert(r.map.tileCard);assert(r.map.highlighted);assert(r.fileMap['assets/site-icon.ico']);assert(!r.fileMap['assets/view.png']);
 const http=require('node:http'),{chromium}=require('playwright');
 const server=async dir=>{const missing=[];const s=http.createServer(async(req,res)=>{try{const p=path.resolve(dir,'.'+new URL(req.url,'http://localhost').pathname);if(!p.startsWith(dir+path.sep))throw Error('outside');const data=await fs.readFile(p);res.setHeader('content-type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.ico':'image/png','.bin':'application/octet-stream'})[path.extname(p)]||'application/octet-stream');res.end(data);}catch{missing.push(req.url);res.statusCode=404;res.end();}});await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>s.close(resolve)));return{url:'http://127.0.0.1:'+s.address().port+'/index.html',missing};};
 const a=await server(root),b=await server(out),browser=await chromium.launch();t.after(()=>browser.close());
 const inspect=async x=>{const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));try{await page.goto(x.url);await page.waitForFunction(()=>document.body.dataset.loaded==='loaded');const before=await page.getByText('Ready').evaluate(e=>getComputedStyle(e).color);await page.getByText('Jump').click();const after=await page.getByText('Ready').evaluate(e=>getComputedStyle(e).color);assert.deepEqual(errors,[]);assert.deepEqual(x.missing,[]);return{before,after,loaded:await page.locator('img').evaluate(e=>e.naturalWidth)};}finally{await page.close();}};
 const original=await inspect(a),optimized=await inspect(b);assert.deepEqual(optimized,original);assert.equal(original.before,'rgb(255, 0, 0)');assert.equal(original.after,'rgb(0, 0, 255)');assert.equal(original.loaded,1);
});

test('incomplete inputs do not authorize inferred template or JavaScript transformations',()=>{
 const f=project(),a=analyzeProject(f,[...f.keys(),...resources],{incomplete:true});
 assert.equal(a.php.size,0);assert.equal(a.dictionaryOptions,null);assert(a.report.flows.every(x=>!x.closed&&x.provedUrls.length===0));
});
