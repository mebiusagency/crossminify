'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const test=require('node:test');
const engines=require('../engines.cjs');
const {minifyFile}=require('../single-file.cjs');
const {readSettings}=require('../settings.cjs');
const {build}=require('../build.cjs');

const config=values=>readSettings({get:(key,fallback)=>values[key]??fallback});
async function fixture(t,files){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'crossminify-single-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  for(const [name,source] of Object.entries(files)){
    const target=path.join(root,name);
    await fs.mkdir(path.dirname(target),{recursive:true});
    await fs.writeFile(target,source);
  }
  return root;
}

test('creates a verified sibling for all six languages and preserves the sources and other files',async t=>{
  const sources={
    'page.html':['<p class = "public-card"  title="Keep me">A  B</p>','<p class="public-card" title="Keep me">A  B</p>'],
    'entry.php':['<?php echo "A  B" ; ?>','<?php echo"A  B";?>'],
    'theme.css':['.public-card { color: red; }','.public-card{color:red}'],
    'widget.js':['window.showNotice ( "Ready" ) ;','window.showNotice("Ready");'],
    'data.json':['{ "publicKey" : 9007199254740993, "text": "A  B" }','{"publicKey":9007199254740993,"text":"A  B"}'],
    'icon.svg':['<svg xmlns="http://www.w3.org/2000/svg"  viewBox = "0 0 12 8"><path d = "M 0 0 L 12 0 L 12 8 Z" fill = "#123456" /></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 8"><path d="M 0 0 L 12 0 L 12 8 Z" fill="#123456"/></svg>']
  };
  const root=await fixture(t,{...Object.fromEntries(Object.entries(sources).map(([name,[source]])=>[name,source])),'other.txt':'  untouched  \n'});
  const settings=config({'minification.svg':true,'obfuscation.fileRenaming':true,'obfuscation.layout':'flat',
    'obfuscation.selectedFiles':['theme.css'],'options':{allowTopLevelMangle:true}});
  for(const [name,[before,after]] of Object.entries(sources)){
    const extension=path.extname(name),original=path.join(root,name);
    const result=await minifyFile(original,root,engines,settings);
    assert.equal(result.output,path.join(root,name.slice(0,-extension.length)+'.min'+extension));
    assert.equal(await fs.readFile(result.output,'utf8'),after,name);
    assert.equal(await fs.readFile(original,'utf8'),before,name);
    assert.equal(result.sourceBytes,Buffer.byteLength(before));
    assert.equal(result.outputBytes,Buffer.byteLength(after));
    assert(result.reductionPercent>0,name);
  }
  assert.equal(await fs.readFile(path.join(root,'other.txt'),'utf8'),'  untouched  \n');
  assert.equal((await fs.readdir(root)).length,13);
});

test('preserves JavaScript globals and external property names, honors locals and compile constants',async t=>{
  const source='function showProduct(productName) { console.log(productName); return { title: productName }; }\n'+
    'if (!window.PRODUCTION) window.development = true;\n'+
    'window.applicationResult = showProduct(window.initialName);';
  const root=await fixture(t,{'public.js':source,'readable.js':source,'conflict.js':'window.PRODUCTION=false; if (!window.PRODUCTION) showDevelopment();'});
  const transforms={
    'javascript.removeConsole':true,
    'advanced.javascript':{toplevel:true,mangle:{toplevel:true,properties:true},compress:{toplevel:true,unsafe:true}}
  };
  const result=await minifyFile(path.join(root,'public.js'),root,engines,config(transforms));
  const code=await fs.readFile(result.output,'utf8');
  assert.match(code,/function showProduct\([a-z]\)/);
  assert.doesNotMatch(code,/productName|\bconsole\b|\bdevelopment\b/);
  const context={window:{initialName:'Record'}};
  vm.runInNewContext(code,context);
  assert.equal(context.window.applicationResult.title,'Record');
  assert.equal(context.showProduct.name,'showProduct');
  assert(result.notes.some(note=>note.includes('properties')));

  const readable=await minifyFile(path.join(root,'readable.js'),root,engines,config({'javascript.renameLocalVariables':false,
    'javascript.compileConstants':['window.PRODUCTION = false']}));
  const unrenamed=await fs.readFile(readable.output,'utf8');
  assert.match(unrenamed,/function showProduct\(productName\)/);
  assert.match(unrenamed,/development/);
  await assert.rejects(minifyFile(path.join(root,'conflict.js'),root,engines,config({
    'javascript.compileConstants':['window.PRODUCTION = true']})),/Compile constants conflict/);
  const fallback=await minifyFile(path.join(root,'conflict.js'),root,engines,config({}));
  assert(fallback.notes.some(note=>note.includes('Conflicting default compile constants')));
  assert.match(await fs.readFile(fallback.output,'utf8'),/showDevelopment/);
});

test('the local variable setting example changes the parameter and its use only when enabled',async t=>{
  const properties=require('../package.json').contributes.configuration.find(group=>group.title==='JavaScript').properties;
  const description=properties['crossminify.javascript.renameLocalVariables'].markdownDescription;
  const example=description.match(/`([^`]+)` → `([^`]+)`/);
  assert(example,'The setting must show a before and after example');
  const [,before,after]=example;
  const source='window.render='+before+';';
  const root=await fixture(t,{'rename.js':source,'keep.js':source});
  for(const [name,enabled,expected] of [['rename.js',true,after],['keep.js',false,before]]){
    const settings=config({'javascript.renameLocalVariables':enabled});
    const result=await minifyFile(path.join(root,name),root,engines,settings);
    assert.equal(await fs.readFile(result.output,'utf8'),'window.render='+expected+';');
  }
});

test('preserves ESM and CommonJS contracts with the original dependency',async t=>{
  const root=await fixture(t,{
    'dependency.mjs':'export const value = 14;',
    'entry.mjs':'import { value } from "./dependency.mjs";\nexport function calculate(multiplier) { return value * multiplier; }\n',
    'entry.cjs':'exports.calculate = function (multiplier) { return 14 * multiplier; };\n'
  });
  const settings=config({'profile':'advanced','advanced.javascript':{module:true,mangle:{properties:true,toplevel:true}}});
  const result=await minifyFile(path.join(root,'entry.mjs'),root,engines,settings);
  const {pathToFileURL}=require('node:url');
  assert.equal((await import(pathToFileURL(result.output).href)).calculate(3),42);
  assert.match(await fs.readFile(result.output,'utf8'),/["']\.\/dependency\.mjs["']/);
  const common=await minifyFile(path.join(root,'entry.cjs'),root,engines,settings);
  assert.equal(require(common.output).calculate(3),42);
});

test('honors engine precedence and keeps external CSS selectors, precise values and URLs',async t=>{
  const root=await fixture(t,{
    'index.html':'<!-- Build note --><link rel = "stylesheet" href = "style.css"><p class = "public">A  B</p>',
    'style.css':'.public { --scale: 1.2300001; color: oklch(0.5123456 0.09123456 230.12345); animation: slide 1s; background-image: url("assets/paper.png"); } @keyframes slide { to { opacity: 0.1234567; } }'
  });
  const settings=config({'profile':'advanced','html.attributeQuotes':'keep','html.comments':'keep',
    'advanced.html':{removeComments:true,removeAttributeQuotes:true,removeEmptyAttributes:true},
    'advanced.css':{rebase:true,inline:['all'],level:2}});
  const html=await minifyFile(path.join(root,'index.html'),root,engines,settings);
  const doc=await fs.readFile(html.output,'utf8');
  assert.doesNotMatch(doc,/Build note/);
  assert.match(doc,/href=style\.css/);
  assert.match(doc,/class=public>A  B</);
  const css=await minifyFile(path.join(root,'style.css'),root,engines,settings);
  const style=await fs.readFile(css.output,'utf8');
  for(const token of ['.public','--scale:1.2300001','oklch(0.5123456 0.09123456 230.12345)','slide','assets/paper.png','0.1234567']){
    assert(style.includes(token),token);
  }
  assert(css.notes.some(note=>note.includes('rule merging')));
});

test('refuses disabled, excluded, invalid, already minified and occupied inputs without writes',async t=>{
  const root=await fixture(t,{
    'assets/skip.css':'p { margin: 0; }','assets/remove.css':'p { margin: 0; }',
    'manifest.json':'{ "name": "Protected" }','package.json':'{}','readme.txt':'text',
    'icon.svg':'<svg/>','admin.php':'<?php echo __FILE__; ?>','broken.json':'{',
    'min.min.js':'x()','existing.js':'x ( )','existing.min.js':'HANDWRITTEN',
    'blocked.js':'x ( )'
  });
  await fs.mkdir(path.join(root,'blocked.min.js'));
  const settings=config({'exclusions.skipMinification':['assets/skip.css'],'exclusions.omit':['assets/remove.css']});
  const before=await fs.readdir(root);
  for(const [file,message] of [
    ['assets/skip.css',/exclusions\.skipMinification/],['assets/remove.css',/exclusions\.omit/],
    ['manifest.json',/exclusions\.preserve/],['package.json',/protected input/],['readme.txt',/Select an HTML/],
    ['icon.svg',/minification\.SVG/],['admin.php',/filename/],['broken.json',/Invalid JSON/],
    ['min.min.js',/original file/],['existing.js',/already exists/],['blocked.js',/already exists/],
    ['missing.js',/ENOENT/]
  ])await assert.rejects(minifyFile(path.join(root,file),root,engines,settings),message);
  assert.deepEqual(await fs.readdir(root),before);
  assert.equal(await fs.readFile(path.join(root,'existing.min.js'),'utf8'),'HANDWRITTEN');
});

test('a concurrent destination claim creates just one complete output',async t=>{
  const root=await fixture(t,{'script.js':'window.answer = 42;'});
  const tasks=[1,2].map(()=>minifyFile(path.join(root,'script.js'),root,engines,config({})));
  const results=await Promise.allSettled(tasks);
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
  assert.match(results.find(result=>result.status==='rejected').reason.message,/already exists/);
  assert.deepEqual((await fs.readdir(root)).sort(),['script.js','script.min.js']);
  assert.equal(await fs.readFile(path.join(root,'script.min.js'),'utf8'),'window.answer=42;');
});

test('rejects a changed source before committing the sibling',async t=>{
  const root=await fixture(t,{'script.js':'window.answer = 42;'});
  const original=path.join(root,'script.js');
  const changing={...engines,terser:{minify:async(...args)=>{
    const output=await engines.terser.minify(...args);
    await fs.writeFile(original,'window.answer = 21;');
    return output;
  }}};
  await assert.rejects(minifyFile(original,root,changing,config({})),/Source changed/);
  assert.deepEqual(await fs.readdir(root),['script.js']);
  assert.equal(await fs.readFile(original,'utf8'),'window.answer = 21;');
});

test('a generated sibling goes through the existing whole-project file policy',async t=>{
  const root=await fixture(t,{'site/index.html':'<p class="card">Hello</p><link rel="stylesheet" href="style.min.css">',
    'site/style.css':'.card { color: red; }'});
  const site=path.join(root,'site'),out=path.join(root,'export');
  await minifyFile(path.join(site,'style.css'),site,engines,config({}));
  const report=await build(site,out,engines,config({}));
  assert(report.map.card);
  assert.equal(await fs.readFile(path.join(out,'style.min.css'),'utf8'),'.'+report.map.card+'{color:red}');
  assert.equal(await fs.readFile(path.join(site,'style.min.css'),'utf8'),'.card{color:red}');
  assert.equal(report.files,3);
});

test('the minified file works with unmodified HTML, CSS and JavaScript dependencies',async t=>{
  if(process.env.REQUIRE_BROWSER!=='1')return t.skip('Run with REQUIRE_BROWSER=1 to check browser behavior');
  const root=await fixture(t,{
    'index.html':'<!doctype html><link rel="stylesheet" href="theme.css"><p class="public">A  B</p><script src="dep.js"></script><script src="entry.min.js"></script>',
    'theme.css':'.public { white-space: pre; color: rgb(7, 45, 98); }',
    'dep.js':'function external(value) { return value + "!"; }',
    'entry.js':'document.querySelector(".public").textContent = external ( document.querySelector(".public").textContent );'
  });
  await minifyFile(path.join(root,'entry.js'),root,engines,config({}));
  const {pathToFileURL}=require('node:url');
  const {chromium}=require('playwright');
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage();
    await page.goto(pathToFileURL(path.join(root,'index.html')).href);
    assert.equal(await page.locator('.public').textContent(),'A  B!');
    assert.equal(await page.locator('.public').evaluate(element=>getComputedStyle(element).color),'rgb(7, 45, 98)');
  }finally{await browser.close();}
});
