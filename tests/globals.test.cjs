'use strict';

const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {projectGlobals}=require('../globals.cjs');
const {build}=require('../build.cjs');
const {readSettings}=require('../settings.cjs');
const {scanMarkup}=require('../markup.cjs');
const engines=require('../engines.cjs');

const config=values=>({get:(key,fallback)=>values[key]??fallback});
function plan(entries,keepIdentifiers=[]){
  const files=new Map(Object.entries(entries));
  const result=projectGlobals(files,new Map(),{keepIdentifiers},{enabled:true,immutable:new Set()});
  return {files,...result,names:Object.fromEntries(result.renamed.map(x=>[x.original,x.replacement]))};
}

test('classic functions and global bindings are renamed across scripts, module consumers and inline script blocks',()=>{
  const {files,names,renamed}=plan({
    'index.html':'<script src="logic/state.js"></script><script src="logic/consume.js"></script>'+
      '<script type="module" src="entry.js"></script><script>window.snapshot={privateTotal,localRead:computeTotal(2)};</script>',
    'logic/state.js':'let privateTotal=0; var sharedStatus=1; function computeTotal(amount){return privateTotal+=amount;}',
    'logic/consume.js':'sharedStatus++;const localCopy=computeTotal(3);window.output=localCopy;'+
      'window.twice=window["computeTotal"](sharedStatus);window.shadow=((privateTotal)=>privateTotal+1)(4);',
    'entry.js':'import "./module-consumer.mjs";',
    'module-consumer.mjs':'export const moduleValue=computeTotal(privateTotal);'
  });
  const {computeTotal,privateTotal,sharedStatus}=names;
  assert(computeTotal&&privateTotal&&sharedStatus);
  assert(renamed.some(item=>item.original==='computeTotal'&&item.kind==='global-function'&&item.files.length===4));
  const context=vm.createContext({});
  context.window=context;
  for(const name of ['logic/state.js','logic/consume.js'])vm.runInContext(files.get(name),context);
  scanMarkup(files.get('index.html'),()=>{},(kind,body,tag)=>{
    if(kind==='script'&&!tag.attrs.some(a=>a.name==='src'))vm.runInContext(body,context);
  });
  assert.equal(context.output,3);
  assert.equal(context.twice,5);
  assert.equal(context.shadow,5);
  assert.equal(context.snapshot.privateTotal,5);
  assert.equal(context.snapshot.localRead,7);
  assert.match(files.get('module-consumer.mjs'),new RegExp('export const moduleValue='+computeTotal+'\\('+privateTotal+'\\)'));
});

test('public names, unresolved external scripts, alternate owners and reflection retain their declarations',()=>{
  const entry='<script src="entry.js"></script>';
  const publicAndObserved=plan({
    'index.html':entry,
    'entry.js':'function publicHook(){} function userAction(){} var snapshotCounter=0;'+
      'window.publicHook=publicHook; const alias=userAction; window.label=alias.name; console.log(snapshotCounter++);'
  });
  assert(!publicAndObserved.names.publicHook);
  assert(!publicAndObserved.names.userAction);
  assert(publicAndObserved.names.snapshotCounter);
  for(const unknown of ['<script src="https://cdn.invalid/plugin.js"></script>','<script>globalThis[location.hash.slice(1)]()</script>',
    '<script type="importmap">{"imports":{}}</script>','<button onclick="runtimeCounter++"></button>']){
    const result=plan({'index.html':entry+unknown,'entry.js':'var runtimeCounter=0; console.log(runtimeCounter);'});
    assert(!result.names.runtimeCounter,unknown);
  }
  const multiple=plan({
    'index.html':entry+'<script src="shared.js"></script>',
    'other.html':'<script src="shared.js"></script>',
    'entry.js':'let localState=42;',
    'shared.js':'window.output=typeof localState;'
  });
  assert(!multiple.names.localState);
  const external=plan({'index.html':entry,'entry.js':'function publicHook(){} publicHook();'},['publicHook']);
  assert(!external.names.publicHook);
});

test('a dormant script loader does not prevent renaming, but an invoked loader does',()=>{
  const body='function installTracking(){const child=document.createElement("script");document.head.append(child);}' +
    'let privateState=42; window.output=privateState;';
  for(const active of [false,true]){
    const {names}=plan({'index.html':'<script src="entry.js"></script>',
      'entry.js':body+(active?'installTracking();':'')});
    assert.equal(Boolean(names.privateState),!active);
  }
});

test('shorthand keys, lexical shadowing, and destructuring assignments preserve their values',()=>{
  const {files,names}=plan({'index.html':'<script src="entry.js"></script>',
    'entry.js':'let {count: entryCount, privateKey=7}=window.state;({privateKey}=window.state);'+
      'function measure({privateKey}){return privateKey;} const result=measure({privateKey}); window.output=[entryCount,result];'});
  assert(names.entryCount&&names.privateKey&&names.measure);
  const ctx=vm.createContext({state:{count:5,privateKey:42}});ctx.window=ctx;
  vm.runInContext(files.get('entry.js'),ctx);
  assert.deepEqual(Array.from(ctx.output),[5,42]);
});

test('sloppy block functions share a name with classic global declarations across scripts',()=>{
  const {files,names,preserved}=plan({
    'index.html':'<script src="state.js"></script><script src="handler.js"></script><script src="consumer.js"></script>',
    'state.js':'var sharedHandler; const privateOffset=2;',
    'handler.js':'if(true){function sharedHandler(){return 40;}}',
    'consumer.js':'window.output=sharedHandler()+privateOffset;'
  });
  assert(names.privateOffset);
  assert(preserved.some(item=>item.name==='sharedHandler'&&item.reasons.includes('legacy block function binding')));
  const context=vm.createContext({});
  context.window=context;
  for(const name of ['state.js','handler.js','consumer.js'])vm.runInContext(files.get(name),context);
  assert.equal(context.output,42);
});

test('writes through global object properties preserve public names inside assignment patterns',()=>{
  const {files,names}=plan({
    'index.html':'<script src="entry.js"></script>',
    'entry.js':`var publicCount, privateKey='counter';
      ({[window.privateKey]:[window.publicCount]}=window.payload);
      window.output=publicCount;`
  });
  assert(!names.publicCount);
  assert(names.privateKey);
  assert.match(files.get('entry.js'),/window\.publicCount/);
  const context=vm.createContext({payload:{counter:[42]}});
  context.window=context;
  vm.runInContext(files.get('entry.js'),context);
  assert.equal(context.output,42);
});

async function fixture(t,entries){
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'crossminify-global-'));
  t.after(()=>fs.rm(tmp,{recursive:true,force:true}));
  const root=path.join(tmp,'source');
  await fs.mkdir(root);
  for(const [name,value] of Object.entries(entries))await fs.writeFile(path.join(root,name),value);
  return {root,out:path.join(tmp,'export')};
}

test('default constants remove production guards in every profile and honor lexical shadows',async t=>{
  const source=`if(!window.PRODUCTION)globalThis.developmentOnly=true;
    if(!window . PRODUCTION)globalThis.spacedDevelopmentOnly=true;
    if(!window.PR\\u004fDUCTION)globalThis.escapedDevelopmentOnly=true;
    globalThis.localResult=(function(window){window.PRODUCTION=false;return !window.PRODUCTION?'local':'broken';})({});
    {const window={PRODUCTION:false};if(!window.PRODUCTION)globalThis.blockResult='local';}`;
  const module=`if(!window.PRODUCTION)globalThis.moduleDevelopmentOnly=true; export const ready=true;`;
  const moduleShadow=`const window={PRODUCTION:false}; export const development=!window.PRODUCTION;`;
  const markup='<script>'+source+'</script><script type="module">if(!window.PRODUCTION)globalThis.inlineDevelopmentOnly=true;</script>';
  const local={};
  local.window=local;
  vm.runInNewContext(source,local);
  assert(local.developmentOnly&&local.spacedDevelopmentOnly&&local.escapedDevelopmentOnly);
  for(const profile of ['safe','balanced','advanced']){
    const {root,out}=await fixture(t,{
      'index.html':'<script src="app.js"></script><script type="module" src="entry.mjs"></script>'+
        '<script type="module" src="shadow.mjs"></script>'+markup,
      'app.js':source+"const PRODUCTION=false;if(!PRODUCTION)globalThis.lexicalResult='local';",
      'entry.mjs':module,'shadow.mjs':moduleShadow,'fragment.php':'<?php $name="site"; ?>'+markup
    });
    await build(root,out,engines,readSettings(config({profile})));
    for(const name of ['app.js','index.html','fragment.php']){
      const text=await fs.readFile(path.join(out,name),'utf8');
      assert.doesNotMatch(text,/developmentOnly/i,profile+' '+name);
      const context=vm.createContext({window:{}});
      if(name==='app.js')vm.runInContext(text,context);
      else scanMarkup(text,()=>{},(kind,body)=>{if(kind==='script'&&body)vm.runInContext(body,context);});
      assert.equal(context.localResult,'local');
      assert.equal(context.blockResult,'local');
      if(name==='app.js')assert.equal(context.lexicalResult,'local');
    }
    const compiledModule=await fs.readFile(path.join(out,'entry.mjs'),'utf8');
    assert.doesNotMatch(compiledModule,/moduleDevelopmentOnly/);
    const shadow=await fs.readFile(path.join(out,'shadow.mjs'),'utf8');
    assert.equal((await import('data:text/javascript,'+encodeURIComponent(shadow))).development,true);
  }
});

test('default constants do not change compression when no reference is free',async t=>{
  const source='globalThis.example=function(window){if(!window.PRODUCTION)doWork();};';
  const opts={'advanced.javascript':{compress:false,mangle:false}};
  const outputs=[];
  for(const custom of [{},{'javascript.compileConstants':[]}]){
    const {root,out}=await fixture(t,{'app.js':source});
    await build(root,out,engines,readSettings(config({...opts,...custom})));
    outputs.push(await fs.readFile(path.join(out,'app.js'),'utf8'));
  }
  assert.equal(...outputs);
});

test('inherited property constants preserve runtime mutations and disabled JavaScript minification',async t=>{
  const js="if(!window.PRODUCTION)globalThis.developmentOnly=true;";
  for(const [entries,options] of [
    ...['window.PRODUCTION=false;', 'delete window.PRODUCTION;', '[window["PRODUCTION"]]=[false];',
      'self.PRODUCTION=false;', 'this.PRODUCTION=false;', 'var PRODUCTION=false;',
      'const alias=window; alias.PRODUCTION=false;', 'Object.defineProperty(window,"PRODUCTION",{value:false});',
      'window["PRODU"+"CTION"]=false;'].map(state=>[{
        'app.js':js,'state.js':state,'index.html':'<script src="state.js"></script><script src="app.js"></script>'
      },{}]),
    [{'app.js':js},{'minification.javascript':false}]
  ]){
    const {root,out}=await fixture(t,entries);
    const report=await build(root,out,engines,readSettings(config(options)));
    assert.match(await fs.readFile(path.join(out,'app.js'),'utf8'),/developmentOnly/);
    assert.equal(report.notes.some(note=>note.includes('Default JavaScript compile constants skipped')),Boolean(entries['state.js']));
  }
});

test('qualified compile constants remain configurable and reject writes',async t=>{
  const entries={'app.js':'if(!config.production)globalThis.developmentOnly=true;'};
  const opt={'javascript.compileConstants':['config.production = true']};
  const clean=await fixture(t,entries);
  await build(clean.root,clean.out,engines,readSettings(config(opt)));
  assert.doesNotMatch(await fs.readFile(path.join(clean.out,'app.js'),'utf8'),/developmentOnly/);
  const changed=await fixture(t,{...entries,'state.js':'config.production=false;'});
  await assert.rejects(build(changed.root,changed.out,engines,readSettings(config(opt))),/compile constants collide.*config\.production/);
});

test('native compile constants remove development branches in scripts and HTML/PHP, leaving locals and console policy independent',async t=>{
  const js="if(typeof __DEV__==='undefined'||__DEV__){globalThis.developmentOnly()}"+
    "function local(__DEV__){return __DEV__} globalThis.output=[local(true),FEATURE_NAME,RETRY_COUNT,EMPTY_VALUE];console.log('log-kept');";
  const script='<script>'+js+'</script>';
  for(const production of [false,true]){
    const {root,out}=await fixture(t,{'index.html':'<!doctype html>'+script+'<script src="app.js"></script>',
      'app.js':js,'fragment.php':'<section>'+script+'</section>'});
    const options=production?{'javascript.compileConstants':['__DEV__ = false','FEATURE_NAME = "feature"',
      'RETRY_COUNT = 0','EMPTY_VALUE = null'],'javascript.removeConsole':true}:{};
    await build(root,out,engines,readSettings(config(options)));
    for(const name of ['app.js','index.html','fragment.php']){
      const text=await fs.readFile(path.join(out,name),'utf8');
      assert.equal(text.includes('developmentOnly'),!production,name);
      if(!production)continue;
      if(name!=='fragment.php')assert(!text.includes('log-kept'),name);
      const context=vm.createContext({console:{log(){}}});
      if(name==='app.js')vm.runInContext(text,context);
      else scanMarkup(text,()=>{},(kind,body)=>{if(kind==='script'&&body)vm.runInContext(body,context);});
      assert.deepEqual(Array.from(context.output),[true,'feature',0,null]);
    }
  }
});

test('native constants reject conflicting project writes before any output is created',async t=>{
  const {root,out}=await fixture(t,{
    'index.html':'<script src="settings.js"></script><script src="app.js"></script>',
    'settings.js':'var SOME_FLAG=true;','app.js':'if(SOME_FLAG)work();'
  });
  await assert.rejects(build(root,out,engines,readSettings(config({'javascript.compileConstants':['SOME_FLAG = false']}))),
    /compile constants collide.*SOME_FLAG/);
  await assert.rejects(fs.stat(out),{code:'ENOENT'});
});

test('native constants reject sloppy block declarations and destructured global object writes',async t=>{
  for(const declaration of ['if(true){function BUILD_FLAG(){}}','[window.BUILD_FLAG]=[true];']){
    const {root,out}=await fixture(t,{
      'index.html':'<script src="state.js"></script><script src="entry.js"></script>',
      'state.js':declaration,'entry.js':'if(BUILD_FLAG)run();'
    });
    await assert.rejects(build(root,out,engines,readSettings(config({'javascript.compileConstants':['BUILD_FLAG = false']}))),
      /compile constants collide.*BUILD_FLAG/);
    await assert.rejects(fs.stat(out),{code:'ENOENT'});
  }
});

test('native constants respect module-level shadows and preserve inline PHP instructions',async t=>{
  const module='const LOCAL_FLAG=true; if(LOCAL_FLAG)globalThis.moduleRuns(); if(OTHER_FLAG)globalThis.removed();';
  const instruction='<?php echo json_encode("server-value"); ?>';
  const {root,out}=await fixture(t,{
    'index.html':'<script type="module" src="entry.js"></script><script type="module">'+module+'</script>',
    'entry.js':module,
    'page.php':'<!doctype html><html><body><script>if(OTHER_FLAG){const serverValue='+instruction+';}</script></body></html>'
  });
  await build(root,out,engines,readSettings(config({'javascript.compileConstants':['LOCAL_FLAG = false','OTHER_FLAG = false']})));
  for(const name of ['index.html','entry.js']){
    const text=await fs.readFile(path.join(out,name),'utf8');
    assert(text.includes('moduleRuns'),name);
    assert(!text.includes('removed'),name);
  }
  assert.match(await fs.readFile(path.join(out,'page.php'),'utf8'),/echo json_encode\("server-value"\)/);
});
