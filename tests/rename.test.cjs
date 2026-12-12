'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {rename}=require('../rename.cjs'),{renameAssets}=require('../assets.cjs'),{scanMarkup}=require('../markup.cjs');
const base=()=>new Map([['index.html','<!doctype html><section id="sectionAnchor"><div id="panelBox" class="brightPanel" data-action="open"><label for="panelBox">Name</label><button aria-controls="panelBox">Open</button></div><a href="#sectionAnchor">Jump</a></section>'],['main.js','const e=document.getElementById("panelBox");e.classList.add("brightPanel");e.style.setProperty("--accentTone","blue");e.dataset.action="open";'],['style.css',':root{--accentTone:red}.brightPanel{color:var(--accentTone);animation:glowPulse 1s}#panelBox{display:flex}#sectionAnchor{height:100vh}@keyframes glowPulse{from{opacity:0}to{opacity:1}}[data-action]{display:block}']]);
test('synchronized CSS, HTML, DOM, ARIA and data attributes; public anchor preserved',()=>{const r=rename(base(),{privateDataAttributes:['data-action']});for(const n of ['panelBox','brightPanel','--accentTone','glowPulse','data-action'])assert(r.map.has(n),n);assert(!r.map.has('sectionAnchor'));assert(r.files.get('index.html').includes('aria-controls="'+r.map.get('panelBox')+'"'));assert(r.files.get('main.js').includes('dataset.'+r.map.get('data-action').slice(5)));assert(r.files.get('style.css').includes('@keyframes '+r.map.get('glowPulse')));});
test('dynamic selector vetoes classes, IDs and data only',()=>{const f=base();f.set('main.js',f.get('main.js')+';document.querySelector(selector);');const r=rename(f,{privateDataAttributes:['data-action']});for(const n of ['panelBox','brightPanel','data-action'])assert(!r.map.has(n),n);assert(r.map.has('--accentTone'));});
test('public fragments, partial selectors, residual strings and method aliases remain',()=>{let f=base();f.set('style.css',f.get('style.css')+'[class^=bright]{display:block}');let r=rename(f);assert(!r.map.has('brightPanel'));f=base();f.set('main.js',f.get('main.js')+';const byId=document.getElementById;');assert(!rename(f).map.has('panelBox'));f=base();f.set('style.css',f.get('style.css')+'.brightPanel:after{content:"var(--accentTone)"}');assert(!rename(f).map.has('--accentTone'));});
test('HTML scanner preserves raw text, PHP and quoted attributes',()=>{const s='<div title="a > b" class="x" aria-label="<?= $value ?>"><textarea><p class="x"></textarea></div>';const names=[];scanMarkup(s,t=>names.push(t.name));assert.deepEqual(names,['div','textarea']);const r=rename(new Map([['index.php',s],['style.css','.x{color:red}']]),{assumeClosedWorld:true});assert(r.files.get('index.php').includes('<?= $value ?>'));assert(!r.map.has('x'));});
test('unresolved PHP and external code fail closed by default',()=>{let f=base();f.set('index.php','<?php include "dynamic.php"; ?>');assert.equal(rename(f).map.size,0);f=base();f.set('index.html',f.get('index.html')+'<script src="https://example.com/runtime.js"></script>');assert.equal(rename(f).map.size,0);});
test('inline scripts and styles are synchronized',()=>{const f=new Map([['page.html','<div class="cardTitle"></div><style>.cardTitle{color:red}</style><script>document.querySelector(".cardTitle");</script>']]);const r=rename(f);const n=r.map.get('cardTitle');assert(n);assert.equal(r.files.get('page.html').split(n).length-1,3);});
test('SVG IDs are opt-in; local fragment and url references follow mapping',()=>{const f=new Map([['icon.svg','<?xml version="1.0"?><svg><defs><clipPath id="privateClip"><rect/></clipPath></defs><g clip-path="url(#privateClip)"><use href="#privateClip"/></g></svg>']]);assert(!rename(f).map.has('privateClip'));const r=rename(f,{renamePublicIds:true});assert(r.map.has('privateClip'));assert.equal(r.files.get('icon.svg').split(r.map.get('privateClip')).length-1,3);});
test('private JSON key contract preserves exact value bytes and nested keys',()=>{const f=new Map([['data.json','{"greetingKey":9007199254740993123,"nested":{"greetingKey":42},"other":1}'],['main.js','console.log(dictionary.greetingKey)']]);let r=rename(f,{privateJsonKeys:['greetingKey'],privateJsonFiles:['data.json'],privateJsonBindings:['dictionary']});assert(!r.map.has('greetingKey'));f.set('data.json','{"greetingKey":9007199254740993123,"other":1}');r=rename(f,{privateJsonKeys:['greetingKey'],privateJsonFiles:['data.json'],privateJsonBindings:['dictionary']});assert(r.map.has('greetingKey'));assert(r.files.get('data.json').includes('9007199254740993123'));assert(r.files.get('main.js').includes('dictionary.'+r.map.get('greetingKey')));});
test('private font families synchronize CSS and fonts.load literals',()=>{const f=new Map([['style.css','@font-face{font-family:"Fancy Family";src:url(font.woff2)}.title{font-family:Fancy Family,sans-serif}'],['main.js','document.fonts.load(\'12px "Fancy Family"\');']]);const r=rename(f,{privateFontFamilies:['Fancy Family']});assert(r.map.has('Fancy Family'));assert(![...r.files.values()].some(s=>s.includes('Fancy Family')));});
test('identifier collisions are avoided, even escaped JavaScript literals',()=>{const f=new Map([['index.html','<div class="longName m0"></div>'],['style.css','.longName{color:red}'],['main.js','console.log("\\u006d1");']]);const r=rename(f);assert(!['m0','m1'].includes(r.map.get('longName')));assert.equal(new Set(r.map.values()).size,r.map.size);});
test('asset references resolve relative paths, srcset, imports and cache queries',()=>{const f=new Map([['index.html','<link href="css/theme.css?v=1" rel="stylesheet"><img src="media/banner.png#x" srcset="media/banner.png 1x, media/large.png 2x">'],['css/theme.css','a{background:url(../media/banner.png)}'],['scripts/app.js','import x from "./module.js";'],['scripts/module.js','export default 1;']]);const list=[...f.keys(),'media/banner.png','media/large.png'];const r=renameAssets(f,list,{privateAssets:['media/banner.png','media/large.png','css/theme.css','scripts/module.js']});assert.equal(r.map.size,4);assert(r.files.get('index.html').includes(r.map.get('css/theme.css')+'?v=1'));assert(r.files.get('css/theme.css').includes('../'+r.map.get('media/banner.png')));assert(r.files.get('scripts/app.js').includes('./'+r.map.get('scripts/module.js').split('/').pop()));});
test('assets remain unchanged on dynamic paths, public files, sidecars and residual paths',()=>{const f=new Map([['index.html','<img src="media/banner.png">'],['main.js','fetch(name+".png")']]);let r=renameAssets(f,[...f.keys(),'media/banner.png'],{privateAssets:['media/banner.png']});assert.equal(r.map.size,0);f.set('main.js','fetch("media/banner.png")');r=renameAssets(f,[...f.keys(),'media/banner.png'],{privateAssets:['media/banner.png']});assert.equal(r.map.size,0);r=renameAssets(f,[...f.keys(),'media/banner.png','media/banner.png.gz','robots.txt'],{privateAssets:['media/banner.png','robots.txt']});assert.equal(r.map.size,0);});
test('declarative ID bindings replace object keys, comparisons and data values consistently',()=>{const f=new Map([['index.html','<section id="sectionPanel" data-target="sectionPanel"><a href="#sectionPanel">Open</a></section>'],['main.js','const table={sectionPanel:1};function go(sectionKey,selectorValue){if(sectionKey==="sectionPanel")return document.getElementById(sectionKey);return document.querySelector(selectorValue)}'],['style.css','[data-target="sectionPanel"]#sectionPanel{color:red}']]);const r=rename(f,{renamePublicIds:true,privateDataAttributes:['data-target'],idValueAttributes:['data-target'],privateIdBindings:['sectionKey'],privateIdKeyObjects:['table'],trustedSelectorBindings:['selectorValue']});assert(r.map.has('sectionPanel'));assert(r.map.has('data-target'));assert(![...r.files.values()].some(s=>s.includes('sectionPanel')));});
test('declarative PHP and JS dictionary key bindings preserve PHP strings and values',()=>{const f=new Map([['index.php','<?php $dict = []; /* $dict["notAKey"] */ ?><p data-copy="greetingKey"><?= $dict["greetingKey"] ?></p>'],['data.json','{"greetingKey":"Hello","other":2}'],['main.js','const result=dictionary[el.dataset.copy];']]);const r=rename(f,{assumeClosedWorld:true,privateJsonKeys:['greetingKey'],privateJsonFiles:['data.json'],privateJsonBindings:['dictionary'],privatePhpJsonBindings:['dict'],jsonKeyAttributes:['data-copy']});const n=r.map.get('greetingKey');assert(n);assert(r.files.get('index.php').includes('$dict["'+n+'"]'));assert(r.files.get('index.php').includes('/* $dict["notAKey"] */'));assert.equal(JSON.parse(r.files.get('data.json'))[n],'Hello');});
test('same name in multiple supported namespaces can share a mapping',()=>{const f=new Map([['index.html','<div id="pulseName"></div>'],['style.css','#pulseName{animation:pulseName 1s}@keyframes pulseName{to{opacity:0}}']]);const r=rename(f);assert(r.map.has('pulseName'));assert(![...r.files.values()].some(s=>s.includes('pulseName')));});

test('ambiguous asset stem in user-visible markup is preserved, rather than rewriting the text',()=>{const f=new Map([['index.html','<img src="media/banner.png" alt="banner">']]);const r=renameAssets(f,[...f.keys(),'media/banner.png'],{privateAssets:['media/banner.png']});assert.equal(r.map.size,0);assert.equal(r.files.get('index.html'),f.get('index.html'));assert.match(r.skipped['media/banner.png'],/Unresolved filename or stem/);});

test('unhandled escaped JavaScript URLs preserve the original asset name',()=>{for(const [p,source] of [['main.js','fetch("media/b\\u0061nner.png")'],['page.html','<script>fetch("media/b\\u0061nner.png")</script>']]){const f=new Map([['index.html','<img src="media/banner.png">'],[p,source]]);const r=renameAssets(f,[...f.keys(),'media/banner.png'],{privateAssets:['media/banner.png']});assert.equal(r.map.size,0,p);assert.equal(r.files.get('index.html'),f.get('index.html'));assert.match(r.skipped['media/banner.png'],/Unresolved filename or stem/);}});

test('static string expressions resolve dynamic import without executing code',()=>{const f=new Map([['index.html','<script type="module" src="scripts/main.js"></script>'],['scripts/main.js','import("./" + "feature.js")'],['scripts/feature.js','export const value=1']]);const r=renameAssets(f,[...f.keys()],{privateAssets:['scripts/feature.js']});assert.equal(r.map.size,1,JSON.stringify(r.skipped));assert(r.files.get('scripts/main.js').includes('./'+r.map.get('scripts/feature.js').split('/').pop()));});
test('absolute static fetch concatenation can be rewritten',()=>{const f=new Map([['index.html','<img src="/media/cover.png">'],['main.js','fetch("/media/" + "cover.png")']]);const r=renameAssets(f,[...f.keys(),'media/cover.png'],{privateAssets:['media/cover.png']});assert.equal(r.map.size,1,JSON.stringify(r.skipped));assert(r.files.get('main.js').includes('/'+r.map.get('media/cover.png')));});
test('static string evaluation does not execute calls or guess runtime identifiers',()=>{const {staticString}=require('../static-paths.cjs'),{parseJS}=require('../rename.cjs');const expr=s=>parseJS(s).body[0].expression;assert.equal(staticString(expr('"/media/"+"cover.png"')),'/media/cover.png');assert.equal(staticString(expr('"/media/"+id+".png"')),undefined);assert.equal(staticString(expr('makePath()')),undefined);});

test('compact and flat relocate selected stylesheets and leaf assets and rewrite static URLs',()=>{for(const layout of ['compact','flat']){const f=new Map([['index.html','<img src="media/photos/cover.png"><link href="styles/theme.css" rel="stylesheet">'],['styles/theme.css','a{background:url(../media/photos/cover.png)}']]);const r=renameAssets(f,[...f.keys(),'media/photos/cover.png'],{layout,privateAssets:['media/photos/cover.png','styles/theme.css']});assert.equal(r.map.size,2,JSON.stringify(r.skipped));const next=r.map.get('media/photos/cover.png'),sheet=r.map.get('styles/theme.css');assert(next&&!next.startsWith('media/'));assert.equal(next.includes('/'),layout==='compact');assert(r.files.get('index.html').includes(next));assert(r.files.get('index.html').includes(sheet));const relative=require('node:path').posix.relative(require('node:path').posix.dirname(sheet),next);assert(r.files.get('styles/theme.css').includes('url('+relative+')'));}});
test('relocation is conservative when local server configuration is present',()=>{const f=new Map([['index.html','<img src="media/cover.png">'],['.htaccess','RewriteEngine On']]);const r=renameAssets(f,[...f.keys(),'media/cover.png'],{layout:'flat',privateAssets:['media/cover.png']});assert.equal(r.map.size,0);});
test('flat relocation extends a signature occupied by an existing directory on a case-insensitive filesystem',()=>{
 const file='media/cover.png',f=new Map([['index.html','<img src="media/cover.png">']]);
 const settings={layout:'flat',privateAssets:[file]};
 const normal=renameAssets(f,[...f.keys(),file],settings).map.get(file);
 const reserved=normal.toUpperCase()+'/other.txt';
 const result=renameAssets(f,[reserved,file,...f.keys()],settings);
 assert.match(normal,/^[a-z0-9]{4}\.png$/);
 assert.match(result.map.get(file),new RegExp('^'+normal.slice(0,4)+'[a-z0-9]\\.png$'));
 assert.deepEqual(result.signatureCollisions[0].conflicts,[{signature:normal.slice(0,4),path:normal,reason:'occupied-path'}]);
 const longer=renameAssets(f,[reserved,result.map.get(file).toUpperCase()+'/other.txt',file,...f.keys()],settings);
 assert.match(longer.map.get(file),new RegExp('^'+normal.slice(0,4)+'[a-z0-9]{2}\\.png$'));
 assert.equal(longer.signatureCollisions[0].conflicts.length,2);
});
test('asset and directory signatures survive noncolliding additions, edits, deletions and input order',()=>{
 const first='pictures/gallery/frame.svg',second='pictures/gallery/card.svg',third='media/untouched.png';
 const original=new Map([['index.html','<img src="'+first+'"><img src="'+second+'">'],[first,'<svg/>'],[second,'<svg/>']]);
 const changed=new Map([['index.html','<img src="'+third+'"><img src="'+first+'">'],[third,'bytes'],[first,'<svg><path/></svg>']]);
 for(const layout of ['original','compact','flat']){
  const settings={layout,privateAssets:[first,second,third]};
  const before=renameAssets(original,[...original.keys()],settings);
  const after=renameAssets(changed,[...changed.keys()].reverse(),{...settings,privateAssets:[...settings.privateAssets].reverse()});
  const windows=renameAssets(original,[...original.keys()].map(file=>file.replaceAll('/','\\')),settings);
  assert.equal(after.map.get(first),before.map.get(first));
  assert.equal(windows.map.get(first),before.map.get(first));
  assert.match(before.map.get(first).split('/').at(-1),/^[a-z0-9]{4}\.svg$/);
  if(layout==='compact')assert(before.map.get(first).split('/').slice(0,-1).every(name=>/^[a-z0-9]{4}$/.test(name)));
 }
});
test('two signatures with the same four characters resolve identically in either order',()=>{
 const a='assets/sample-1025.svg',b='assets/sample-568.svg';
 const docs=new Map([['index.html','<img src="'+b+'"><img src="'+a+'">'],[a,'<svg/>'],[b,'<svg/>']]);
 const run=files=>renameAssets(docs,files,{layout:'flat',privateAssets:files.filter(file=>file.endsWith('.svg'))});
 const before=run([...docs.keys()]),after=run([...docs.keys()].reverse());
 assert.deepEqual(after.map,before.map);
 assert.deepEqual(after.signatureCollisions,before.signatureCollisions);
 assert.equal(before.map.get(a),'ar37.svg');
 assert.match(before.map.get(b),/^ar37[a-z0-9]\.svg$/);
 assert.deepEqual(before.signatureCollisions[0].conflicts,[{signature:'ar37',source:a}]);
});

test('static local path bindings are rewritten at the initializer without runtime code',()=>{const f=new Map([['index.html','<img src="/media/cover.png">'],['main.js','function load(){const directory="/media/";const resource=directory+"cover.png";return fetch(resource)}']]);const r=renameAssets(f,[...f.keys(),'media/cover.png'],{privateAssets:['media/cover.png']});assert.equal(r.map.size,1,JSON.stringify(r.skipped));assert(r.files.get('main.js').includes('const resource="/'+r.map.get('media/cover.png')+'"'));assert(r.files.get('main.js').includes('fetch(resource)'));});
test('unknown, shared, global and eval-observable path bindings are preserved',()=>{for(const code of ['function load(id){const resource="/media/"+id+".png";return fetch(resource)}','function load(){const resource="/media/cover.png";console.log(resource);return fetch(resource)}','const resource="/media/cover.png";fetch(resource)','function load(){const resource="/media/cover.png";eval("resource");return fetch(resource)}']){const f=new Map([['index.html','<img src="/media/cover.png">'],['main.js',code]]);const r=renameAssets(f,[...f.keys(),'media/cover.png'],{privateAssets:['media/cover.png']});assert.equal(r.map.size,0,code);assert.equal(r.files.get('main.js'),code);}});

test('static dependency report includes moved and unmoved resources with original reference context',()=>{const f=new Map([['index.html','<link href="styles/theme.css" rel="stylesheet"><img src="media/cover.png?v=2">'],['styles/theme.css','a{background:url(../media/cover.png)}']]);const r=renameAssets(f,[...f.keys(),'media/cover.png'],{privateAssets:['media/cover.png']});assert.equal(r.map.size,1);assert(r.dependencies.some(e=>e.from==='index.html'&&e.target==='styles/theme.css'));assert(r.dependencies.some(e=>e.from==='index.html'&&e.reference==='media/cover.png?v=2'));assert(r.dependencies.some(e=>e.from==='styles/theme.css'&&e.target==='media/cover.png'));});

test('moving a stylesheet rebases URLs to unchanged assets and imports',()=>{const f=new Map([['index.html','<link rel="stylesheet" href="styles/theme.css">'],['styles/theme.css','@import "./base.css";a{background:url(../media/cover.png?v=2#x)}'],['styles/base.css','a{color:red}']]);const r=renameAssets(f,[...f.keys(),'media/cover.png'],{layout:'flat',privateAssets:['styles/theme.css']});assert.equal(r.map.size,1,JSON.stringify(r.skipped));assert(r.files.get('styles/theme.css').includes('./styles/base.css'));assert(r.files.get('styles/theme.css').includes('url(media/cover.png?v=2#x)'));});
test('moving stylesheets with unresolved or unsupported relative URLs fails closed',()=>{for(const css of ['a{background:url(../unknown.png)}','a{background:url(../media/a%20b.png)}','a{background:image-set("one.png" 1x)}']){const f=new Map([['index.html','<link href="styles/theme.css">'],['styles/theme.css',css]]);const r=renameAssets(f,[...f.keys()],{layout:'flat',privateAssets:['styles/theme.css']});assert.equal(r.map.size,0,css);assert.equal(r.files.get('styles/theme.css'),css);}});

test('relocation of explicit ES modules rebases imports and import.meta resource URLs',()=>{const f=new Map([['index.html','<script type="module" src="scripts/start.mjs"></script>'],['scripts/start.mjs','import {value} from "./dependency.mjs";const resource=new URL("../media/cover.png",import.meta.url);console.log(value,resource);'],['scripts/dependency.mjs','export const value=3;']]);const r=renameAssets(f,[...f.keys(),'media/cover.png'],{layout:'flat',privateAssets:['scripts/start.mjs']});assert.equal(r.map.size,1,JSON.stringify(r.skipped));assert(r.files.get('scripts/start.mjs').includes('./scripts/dependency.mjs'));assert(r.files.get('scripts/start.mjs').includes('media/cover.png'));assert(r.files.get('index.html').includes(r.map.get('scripts/start.mjs')));});
test('module relocation preserves observable module locations and unknown specifiers',()=>{for(const code of ['console.log(import.meta.url)','import "bare-package"','import "./missing.mjs"','const w=new Worker("./worker.mjs")']){const f=new Map([['index.html','<script type="module" src="scripts/start.mjs"></script>'],['scripts/start.mjs',code]]);const r=renameAssets(f,[...f.keys()],{layout:'flat',privateAssets:['scripts/start.mjs']});assert.equal(r.map.size,0,code);}});

test('finite conditional path alternatives preserve the condition and rewrite both branches',()=>{const f=new Map([['index.html','<img src="/media/cover.png"><img src="/media/thumb.png">'],['main.js','fetch(selectImage() ? "/media/cover.png" : "/media/"+"thumb.png")']]);const r=renameAssets(f,[...f.keys(),'media/cover.png','media/thumb.png'],{privateAssets:['media/cover.png','media/thumb.png']});assert.equal(r.map.size,2,JSON.stringify(r.skipped));assert(r.files.get('main.js').includes('selectImage() ? "/'+r.map.get('media/cover.png')+'" : "/'+r.map.get('media/thumb.png')+'"'));});
test('unknown conditional branches are preserved',()=>{const f=new Map([['index.html','<img src="/media/cover.png">'],['main.js','fetch(flag?"/media/cover.png":getPath())']]);const r=renameAssets(f,[...f.keys(),'media/cover.png'],{privateAssets:['media/cover.png']});assert.equal(r.map.size,0);});
test('relative module imports retain an explicit dot prefix after flattening',()=>{const f=new Map([['index.html','<script type="module" src="scripts/start.mjs"></script>'],['scripts/start.mjs','import "../helper.mjs";'],['helper.mjs','export const value=3;']]);const r=renameAssets(f,[...f.keys()],{layout:'flat',privateAssets:['scripts/start.mjs']});assert.equal(r.map.size,1,JSON.stringify(r.skipped));assert(r.files.get('scripts/start.mjs').includes('./helper.mjs'));});
test('module relocation is blocked when an import map may change scope resolution',()=>{const f=new Map([['index.html','<script type="importmap">{"scopes":{"/scripts/":{}}}</script><script type="module" src="scripts/start.mjs"></script>'],['scripts/start.mjs','export const value=3;']]);assert.equal(renameAssets(f,[...f.keys()],{layout:'flat',privateAssets:['scripts/start.mjs']}).map.size,0);});

test('opt-in nested JSON key mangling updates static chains including array indices without reserializing values',()=>{const f=new Map([['data.json','{"navigation":{"homeLabel":"Hello"},"items":[{"entryLabel":9007199254740993123}]}'],['main.js','console.log(dictionary.navigation.homeLabel,dictionary.items[0].entryLabel)']]);const r=rename(f,{privateNestedJsonKeys:true,privateJsonKeys:['navigation','homeLabel','items','entryLabel'],privateJsonFiles:['data.json'],privateJsonBindings:['dictionary']});for(const name of ['navigation','homeLabel','items','entryLabel'])assert(r.map.has(name),JSON.stringify(r.skippedDetails));assert(r.files.get('data.json').includes('9007199254740993123'));assert(r.files.get('main.js').includes('dictionary.'+r.map.get('items')+'[0].'+r.map.get('entryLabel')));});
test('nested JSON renaming preserves containers with untracked aliases or dynamic access',()=>{for(const js of ['const alias=dictionary.navigation;console.log(alias.homeLabel)','console.log(dictionary.navigation[key])','Object.keys(dictionary.navigation)','dictionary.navigation.homeLabel="changed"','JSON.stringify(dictionary)']){const f=new Map([['data.json','{"navigation":{"homeLabel":"Hello"}}'],['main.js',js]]);const r=rename(f,{privateNestedJsonKeys:true,privateJsonKeys:['navigation','homeLabel'],privateJsonFiles:['data.json'],privateJsonBindings:['dictionary']});assert.equal(r.map.size,0,js);}});
test('escaped JSON strings reserve generated names and unresolved key occurrences',()=>{const f=new Map([['data.json','{"greetingKey":"\\u006d0"}'],['external.json','{"\\u0067reetingKey":1}'],['main.js','console.log(dictionary.greetingKey)']]);const r=rename(f,{privateJsonKeys:['greetingKey'],privateJsonFiles:['data.json'],privateJsonBindings:['dictionary']});assert(!r.map.has('greetingKey'));});

test('automatic asset scope considers referenced files but preserves public and unreferenced paths',()=>{const f=new Map([['index.html','<img src="media/cover.png"><link href="styles/theme.css">'],['styles/theme.css','a{color:red}'],['robots.txt','User-agent: *']]);const r=renameAssets(f,[...f.keys(),'media/cover.png','media/unused.png'],{autoPrivateAssets:true});assert(r.map.has('media/cover.png'));assert(r.map.has('styles/theme.css'));assert(!r.map.has('robots.txt'));assert(!r.map.has('media/unused.png'));});
test('automatic asset scope fails closed with external scripts or server configuration',()=>{for(const f of [new Map([['index.html','<img src="media/cover.png"><script src="https://example.com/app.js"></script>']]),new Map([['index.html','<img src="media/cover.png">'],['.htaccess','RewriteEngine On']])]){const r=renameAssets(f,[...f.keys(),'media/cover.png'],{autoPrivateAssets:true});assert.equal(r.map.size,0);}});

test('explicit private directory family preserves dynamic suffixes and relocates all members atomically',()=>{for(const js of ['function load(id){return fetch("/media/luma/"+id+".bin")}','function load(id){const resource="/media/luma/"+id+".bin";return fetch(resource)}']){const f=new Map([['index.html','<script src="main.js"></script>'],['main.js',js]]);const paths=[...f.keys(),'media/luma/one.bin','media/luma/two.bin'];const r=renameAssets(f,paths,{layout:'compact',privateDirectoryFamilies:['media/luma']});assert.equal(r.map.size,2,JSON.stringify(r.skipped));const next=r.map.get('media/luma/one.bin');assert(next.endsWith('/one.bin'));assert.equal(r.map.get('media/luma/two.bin'),next.replace('one.bin','two.bin'));assert(r.files.get('main.js').includes('/'+next.slice(0,-'one.bin'.length)));assert(r.files.get('main.js').includes('+id+".bin"'));}});
test('private directory family rejects unknown consumers, nested contents and excluded files',()=>{const f=new Map([['main.js','function load(id){return fetch("/media/luma/"+id+".bin")}']]);const paths=[...f.keys(),'media/luma/one.bin'];for(const extra of [{excludedPaths:['media/luma/secret.txt']},{layout:'flat'}])assert.equal(renameAssets(f,paths,{layout:'compact',privateDirectoryFamilies:['media/luma'],...extra}).map.size,0);assert.equal(renameAssets(f,[...paths,'media/luma/sub/two.bin'],{layout:'compact',privateDirectoryFamilies:['media/luma']}).map.size,0);f.set('other.js','fetch(getResource())');assert.equal(renameAssets(f,[...f.keys(),'media/luma/one.bin'],{layout:'compact',privateDirectoryFamilies:['media/luma']}).map.size,0);});

test('graph records static dependencies without requesting any renames',()=>{const f=new Map([['index.html','<link href="styles/theme.css">'],['styles/theme.css','a{background:url(../media/cover.png)}']]);const r=renameAssets(f,[...f.keys(),'media/cover.png'],{recordDependencies:true});assert.equal(r.map.size,0);assert(r.dependencies.some(e=>e.from==='index.html'&&e.target==='styles/theme.css'));assert(r.dependencies.some(e=>e.from==='styles/theme.css'&&e.target==='media/cover.png'));assert.deepEqual(r.files,f);});

test('eligible classic JavaScript files can be moved without changing document-relative behavior',()=>{
  const f=new Map([['index.html','<script src="scripts/interface.js"></script>'],['pages/info.html','<script src="../scripts/interface.js"></script>'],['scripts/interface.js','document.addEventListener("DOMContentLoaded",()=>{document.getElementById("panel").textContent="Ready"})']]);
  const r=renameAssets(f,[...f.keys()],{layout:'flat',privateAssets:['scripts/interface.js']});
  assert.equal(r.map.size,1,JSON.stringify(r.skipped));const next=r.map.get('scripts/interface.js');assert(!next.includes('/'));assert(r.files.get('index.html').includes(next));assert(r.files.get('pages/info.html').includes('../'+next));
});
test('script relocation is blocked when code may inspect script locations',()=>{
  for(const code of ['console.log(document.currentScript.src)','console.log(document.scripts)','document.querySelector("script")','document["currentScript"]','new Worker("worker.js")']){
    const f=new Map([['index.html','<script src="scripts/interface.js"></script>'],['scripts/interface.js','console.log("Ready")'],['watcher.js',code]]);
    const r=renameAssets(f,[...f.keys()],{layout:'flat',privateAssets:['scripts/interface.js']});assert.equal(r.map.size,0,code);
  }
});
test('ambiguous URL and require bindings cannot rewrite local resource references',()=>{
  for(const js of ['function load(URL){return new URL("./cover.png",import.meta.url)}','function load(require){return require("./cover.png")}']){
    const f=new Map([['index.html','<img src="scripts/cover.png">'],['scripts/start.mjs',js]]);const r=renameAssets(f,[...f.keys(),'scripts/cover.png'],{privateAssets:['scripts/cover.png']});assert.equal(r.map.size,0,js);
  }
});

test('asset category exclusions retain paths without disabling other file candidates',()=>{
 const f=new Map([['index.html','<img src="assets/cover.png"><video src="assets/clip.mp4"></video><link rel="stylesheet" href="styles/theme.css">'],['styles/theme.css','a{color:red}']]);
 const r=renameAssets(f,[...f.keys(),'assets/cover.png','assets/clip.mp4'],{autoPrivateAssets:true,assetTypes:{images:false,video:false}});
 assert.equal(r.map.size,1,JSON.stringify(r.skipped));assert(r.map.has('styles/theme.css'));assert.equal(r.skipped['assets/cover.png'],'Asset category path preserved by settings');assert(r.files.get('index.html').includes('assets/clip.mp4'));
});
test('directory family relocation is atomic when an asset category is preserved',()=>{
 const f=new Map([['main.js','fetch("/media/luma/"+id+".bin")']]);
 const r=renameAssets(f,[...f.keys(),'media/luma/one.bin'],{layout:'compact',privateDirectoryFamilies:['media/luma'],assetTypes:{binary:false}});assert.equal(r.map.size,0);
});
test('automatic renaming respects excluded server configuration as well as included configuration',()=>{
 const f=new Map([['index.html','<img src="assets/cover.png">']]);assert.equal(renameAssets(f,[...f.keys(),'assets/cover.png'],{autoPrivateAssets:true,excludedPaths:['web.config']}).map.size,0);
});

test('finite conditional DOM strings are rewritten without evaluating the condition',()=>{
  const f=new Map([['index.html','<div id="firstPanel" class="activeCard"></div><div id="secondPanel" class="idleCard"></div>'],['style.css','.activeCard{color:red}.idleCard{color:blue}#firstPanel,#secondPanel{display:block}'],['main.js','document.querySelector(check() ? ".activeCard" : ".idleCard");document.getElementById(check() ? "firstPanel" : "secondPanel");']]);
  const r=rename(f);for(const name of ['activeCard','idleCard','firstPanel','secondPanel'])assert(r.map.has(name),name);
  assert(r.files.get('main.js').includes('check() ? ".'+r.map.get('activeCard')+'" : ".'+r.map.get('idleCard')+'"'));
  assert(r.files.get('main.js').includes('check() ? "'+r.map.get('firstPanel')+'" : "'+r.map.get('secondPanel')+'"'));
  f.set('main.js','document.querySelector(check() ? ".activeCard" : unknown());');
  const guarded=rename(f);assert(!guarded.map.has('activeCard'));assert(!guarded.map.has('idleCard'));
});

test('finite PHP text and boolean attributes do not disable unrelated names',()=>{
  const html='<div class="cardPanel"<?= $mode === "small" ? " hidden" : "" ?>><?= $mode !== "small" ? "Large" : "Small" ?></div>';
  const f=new Map([['index.php',html],['style.css','.cardPanel{color:red}']]);
  const r=rename(f);assert(r.map.has('cardPanel'),JSON.stringify(r.skippedDetails));
  assert(r.files.get('index.php').includes('<?= $mode === "small" ? " hidden" : "" ?>'));
  for(const php of ['<?= $untrusted ?>','<?= $mode === "small" ? " class" : "" ?>','<?php include "fragment.php"; ?>']){
    const g=new Map([['index.php','<div class="cardPanel"'+(php.includes('class')?php:'')+'>'+(php.includes('class')?'':php)+'</div>'],['style.css','.cardPanel{color:red}']]);
    assert(!rename(g).map.has('cardPanel'),php);
  }
  assert(!rename(new Map([['index.php','<div class="cardPanel"></div><?php echo "<div>"; ?>']])).map.has('cardPanel'));
});
test('static concatenated selectors and identifiers are synchronized without executing JavaScript',()=>{
  const f=new Map([['index.html','<div class="cardPanel" id="detailPanel"></div>'],['main.js','document.querySelector("."+"cardPanel");document.getElementById("detail"+"Panel");']]);
  const r=rename(f);assert(r.map.has('cardPanel'));assert(r.map.has('detailPanel'));
  assert(r.files.get('main.js').includes('querySelector(".'+r.map.get('cardPanel')+'")'));
  assert(r.files.get('main.js').includes('getElementById("'+r.map.get('detailPanel')+'")'));
});

test('finite PHP text and boolean attributes do not disable unrelated paths',()=>{
  const html='<div class="cardPanel"<?= $mode === "small" ? " hidden" : "" ?>><img src="assets/photo.png"><?= $mode !== "small" ? "Large" : "Small" ?></div>';
  const f=new Map([['index.php',html],['style.css','.cardPanel{color:red}']]);
  const a=renameAssets(f,[...f.keys(),'assets/photo.png'],{layout:'flat',autoPrivateAssets:true});
  assert(a.map.has('assets/photo.png'),JSON.stringify(a.skipped));
  f.set('index.php',html+'<?= $untrusted ?>');assert.equal(renameAssets(f,[...f.keys(),'assets/photo.png'],{autoPrivateAssets:true}).map.size,0);
});
test('partial relocation preserves a stylesheet with a missing relative target and moves independent assets',()=>{
  for(const layout of ['compact','flat']){
    const f=new Map([['index.html','<link href="styles/theme.css"><img src="media/cover.png"><img src="media/thumbnail.png">'],['styles/theme.css','a{background:url(../missing.png)}b{background:url(../media/cover.png)}']]);
    const r=renameAssets(f,[...f.keys(),'media/cover.png','media/thumbnail.png'],{layout,autoPrivateAssets:true});
    assert(!r.map.has('styles/theme.css'),JSON.stringify(r.skipped));assert(r.map.has('media/cover.png'),JSON.stringify(r.skipped));assert(r.map.has('media/thumbnail.png'));
    assert(r.files.get('styles/theme.css').includes('url(../missing.png)'));
    const rel=require('node:path').posix.relative('styles',r.map.get('media/cover.png'));assert(r.files.get('styles/theme.css').includes('url('+rel+')'));
  }
});
test('observable script location preserves scripts but not independent images',()=>{
  const f=new Map([['index.html','<script src="scripts/interface.js"></script><img src="media/cover.png">'],['scripts/interface.js','console.log(document.currentScript.src)']]);
  const r=renameAssets(f,[...f.keys(),'media/cover.png'],{layout:'flat',autoPrivateAssets:true});
  assert(!r.map.has('scripts/interface.js'));assert(r.map.has('media/cover.png'),JSON.stringify(r.skipped));
});
test('finite absolute DOM URL assignments rewrite both paths and retain unknown consumers',()=>{
  const f=new Map([['index.html','<img id="imagePanel" src="/media/cover.png"><img src="/media/thumb.png">'],['main.js','document.getElementById("imagePanel").src = choose() ? "/media/cover.png" : "/media/thumb.png";document.getElementById("imagePanel").setAttribute("src", "/media/" + "thumb.png");']]);
  const paths=[...f.keys(),'media/cover.png','media/thumb.png'];const r=renameAssets(f,paths,{layout:'flat',autoPrivateAssets:true});
  assert(r.map.has('media/cover.png'),JSON.stringify(r.skipped));assert(r.map.has('media/thumb.png'),JSON.stringify(r.skipped));
  assert(r.files.get('main.js').includes('choose() ? "/'+r.map.get('media/cover.png')+'" : "/'+r.map.get('media/thumb.png')+'"'));
  assert(r.files.get('main.js').includes('setAttribute("src", "/'+r.map.get('media/thumb.png')+'")'));
  for(const js of ['document.getElementById("imagePanel").src=choose()?"/media/cover.png":unknown();','arbitraryObject.src=choose()?"/media/cover.png":"/media/thumb.png";']){
    f.set('main.js',js);assert.equal(renameAssets(f,paths,{layout:'flat',autoPrivateAssets:true}).map.size,0,js);
  }
});

test('finite PHP class and ID values protect only the names they can produce',()=>{
  const html='<div class="staticPanel"><div class="card<?= $mode === "small" ? "Small" : "Large" ?>" id="panel<?= $mode === "small" ? "One" : "Two" ?>"></div></div>';
  const f=new Map([['index.php',html],['style.css','.staticPanel{color:red}.cardSmall,.cardLarge,#panelOne,#panelTwo{display:block}']]);
  const r=rename(f);assert(r.map.has('staticPanel'),JSON.stringify(r.skippedDetails));
  for(const name of ['cardSmall','cardLarge','panelOne','panelTwo'])assert(!r.map.has(name),name);
  assert(r.files.get('index.php').includes('card<?= $mode === "small" ? "Small" : "Large" ?>'));
  f.set('index.php','<div class="staticPanel" title="<?= $unknown ?>"></div>');assert(!rename(f).map.has('staticPanel'));
});
test('finite PHP URL alternatives preserve their targets without blocking independent assets',()=>{
  for(const layout of ['original','compact','flat']){
    const html='<img src="assets/photo<?= $mode === "small" ? "Small" : "Large" ?>.png"><img src="assets/independent.png">';
    const f=new Map([['index.php',html]]),paths=['index.php','assets/photoSmall.png','assets/photoLarge.png','assets/independent.png'];
    const r=renameAssets(f,paths,{layout,autoPrivateAssets:true});
    assert(r.map.has('assets/independent.png'),JSON.stringify(r.skipped));assert(!r.map.has('assets/photoSmall.png'));assert(!r.map.has('assets/photoLarge.png'));
    assert(r.dependencies.some(e=>e.target==='assets/photoSmall.png'));assert(r.dependencies.some(e=>e.target==='assets/photoLarge.png'));
    assert(r.files.get('index.php').includes('photo<?= $mode === "small" ? "Small" : "Large" ?>.png'));
    f.set('index.php','<img src="assets/<?= $unknown ?>.png"><img src="assets/independent.png">');assert.equal(renameAssets(f,paths,{layout,autoPrivateAssets:true}).map.size,0);
  }
});
test('shadowed document does not authorize dynamic asset rewriting',()=>{
  const f=new Map([['index.html','<img src="/media/cover.png"><img src="/media/thumb.png">'],['main.js','function update(document){document.getElementById("panel").src = choose() ? "/media/cover.png" : "/media/thumb.png";}']]);
  assert.equal(renameAssets(f,[...f.keys(),'media/cover.png','media/thumb.png'],{layout:'flat',autoPrivateAssets:true}).map.size,0);
});

test('unique local static selector and ID aliases are resolved without relaxing dynamic guards',()=>{
  const f=base();f.set('main.js',f.get('main.js')+';function select(){const selectorName="."+"brightPanel";return document.querySelector(selectorName)}function find(){const elementName="panelBox";return document.getElementById(elementName)}');
  const r=rename(f);assert(r.map.has('brightPanel'));assert(r.map.has('panelBox'));
  assert(r.files.get('main.js').includes('const selectorName=".'+r.map.get('brightPanel')+'"'));
  assert(r.files.get('main.js').includes('const elementName="'+r.map.get('panelBox')+'"'));
  f.set('main.js',f.get('main.js')+';function unknown(value){const selectorName2=value;return document.querySelector(selectorName2)}');
  assert(!rename(f).map.has('brightPanel'));
});
test('explicit PHP template contracts scope opaque output without relaxing unrelated markup',()=>{
  const f=base();f.set('views/page.php','<?php $value=loadText(); ?><p aria-label="<?= $value ?>"><?= $value ?></p>');
  assert.equal(rename(f).map.size,0);
  const options={trustedPhpTemplates:['views/*.php']},r=rename(f,options);
  assert(r.map.has('--accentTone'));assert(r.map.has('brightPanel'));assert.equal(r.files.get('views/page.php'),f.get('views/page.php'));
  f.set('untrusted.php','<?php include $name; ?>');assert.equal(rename(f,options).map.size,0);
  f.delete('untrusted.php');f.set('views/page.php','<p class="<?= $value ?>">Text</p>');assert(!rename(f,options).map.has('brightPanel'));
});
test('explicit dynamic URL scopes preserve all declared assets and dynamic consumers but allow unrelated static paths',()=>{
  const f=new Map([['index.html','<link rel="stylesheet" href="styles/theme.css"><script src="scripts/start.js"></script><img src="media/hero.png">'],['styles/theme.css','@font-face{font-family:demo;src:url(../fonts/display.woff2)}'],['scripts/start.js','function getMedia(name){return fetch("/media/"+name+".png")}']]);
  const paths=[...f.keys(),'media/hero.png','media/other.png','fonts/display.woff2'];
  const options={autoPrivateAssets:true,layout:'flat'};
  assert.equal(renameAssets(f,paths,options).map.size,0);
  const r=renameAssets(f,paths,{...options,dynamicAssetPaths:['media/**']});
  assert(r.map.has('fonts/display.woff2'),JSON.stringify(r.skipped));
  assert(!r.map.has('media/hero.png'));assert(!r.map.has('media/other.png'));assert(!r.map.has('scripts/start.js'));
  assert.equal(r.files.get('scripts/start.js'),f.get('scripts/start.js'));
  assert.equal(renameAssets(f,paths,{...options,dynamicAssetPaths:['missing/**']}).map.size,0);
  f.set('other.php','<?php include $page; ?>');assert.equal(renameAssets(f,[...paths,'other.php'],{...options,dynamicAssetPaths:['media/**']}).map.size,0);
});
test('scoped PHP and runtime paths require both explicit contracts',()=>{
  const f=new Map([['views/page.php','<?php $text=loadText(); ?><img src="<?= $asset ?>"><p aria-label="<?= $text ?>"><?= $text ?></p><link rel="stylesheet" href="../styles/theme.css">'],['styles/theme.css','@font-face{font-family:demo;src:url(../fonts/display.woff2)}']]);
  const paths=[...f.keys(),'media/hero.png','fonts/display.woff2'],options={autoPrivateAssets:true,layout:'flat'};
  for(const extra of [{trustedPhpTemplates:['views/page.php']},{dynamicAssetPaths:['media/**']}])assert.equal(renameAssets(f,paths,{...options,...extra}).map.size,0);
  const r=renameAssets(f,paths,{...options,trustedPhpTemplates:['views/page.php'],dynamicAssetPaths:['media/**']});
  assert(r.map.has('fonts/display.woff2'),JSON.stringify(r.skipped));assert(!r.map.has('media/hero.png'));
  assert(r.files.get('views/page.php').includes('<?= $asset ?>'));
});
test('dynamic path contract cannot waive external module or script-location checks',()=>{
  const f=new Map([['index.html','<img src="images/cover.png"><script type="module" src="scripts/start.mjs"></script>'],['scripts/start.mjs','import(name);fetch(url);']]);
  const paths=[...f.keys(),'images/cover.png','media/one.bin'];
  assert.equal(renameAssets(f,paths,{autoPrivateAssets:true,layout:'flat',dynamicAssetPaths:['media/**']}).map.size,0);
});

test('JSON structural key spans retain duplicate properties, nesting, escapes and large numeric tokens',()=>{
  const {jsonStructure,minifyJSON}=require('../json.cjs');
  const source='{"\\u006bey":900719925474099312345, "key":2,"items":[{"key":"literal"}]}';
  const structure=jsonStructure(source);
  assert.deepEqual(structure.keys.map(k=>[k.name,k.path,k.depth,source.slice(k.offset,k.offset+k.length)]),[
    ['key',['key'],1,'"\\u006bey"'],['key',['key'],1,'"key"'],['items',['items'],1,'"items"'],['key',['items',0,'key'],3,'"key"']
  ]);
  assert.equal(minifyJSON(source),'{"\\u006bey":900719925474099312345,"key":2,"items":[{"key":"literal"}]}');
  for(const invalid of ['{"a":1,}','{/* comment */"a":1}'])assert.throws(()=>jsonStructure(invalid));
});
test('JSON AST key edits preserve all duplicate values and original numeric spelling',()=>{
  const source='{"\\u0067reetingKey":900719925474099312345,"greetingKey":1e+002}';
  const f=new Map([['data.json',source],['main.js','console.log(dictionary.greetingKey)']]);
  const r=rename(f,{privateJsonKeys:['greetingKey'],privateJsonFiles:['data.json'],privateJsonBindings:['dictionary']});
  const name=r.map.get('greetingKey');assert(name,JSON.stringify(r.skippedDetails));
  assert.equal(r.files.get('data.json'),'{"'+name+'":900719925474099312345,"'+name+'":1e+002}');
});
