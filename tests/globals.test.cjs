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

async function fixture(t,entries){
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'crossminify-global-'));
  t.after(()=>fs.rm(tmp,{recursive:true,force:true}));
  const root=path.join(tmp,'source');
  await fs.mkdir(root);
  for(const [name,value] of Object.entries(entries))await fs.writeFile(path.join(root,name),value);
  return {root,out:path.join(tmp,'export')};
}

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
