'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {parsePHP,phpKeys,minifyPHP,phpTokens}=require('../php.cjs');
const {lexical}=require('../flow.cjs'),{analyzeProject}=require('../analysis.cjs'),{build}=require('../build.cjs'),{readSettings}=require('../settings.cjs');
const {minifySVG,pathTokens,compactPath,geometryTokens}=require('../svg.cjs');
const {edits}=require('../markup.cjs');
const settings=readSettings({get:(k,d)=>({'profile':'advanced','minification.svg':true,'obfuscation.fileRenaming':true,'obfuscation.fileRenamingScope':'referenced','obfuscation.layout':'flat'})[k]??d});
test('SVG compacts exact integer path coordinates without rounding',()=>{
  const source='M 10000 20000 L -30000 14.123456789 Z';
  const output=compactPath(source);
  assert(output.includes('1e4'));
  assert(output.includes('14.123456789'));
  assert.deepEqual(geometryTokens(pathTokens(output)),geometryTokens(pathTokens(source)));
});
test('SVG chooses a shorter attribute quote without changing the XML value',()=>{
 const input='<svg xmlns="http://www.w3.org/2000/svg" data-title="Frame &quot;large&quot; &amp; small"/>';
 const output=minifySVG(input);
 assert(output.includes(`data-title='Frame "large" &amp; small'`));
});
test('SVG compacts multiline paths and zero-axis relative lines without changing decimal geometry',()=>{
 const d='M 2 3\r\nl 5 0\tl 0 -7 L .00000012 4e+003';
 const source='<svg xmlns="http://www.w3.org/2000/svg"><path d="'+d+'"/></svg>';
 const output=minifySVG(source,{paths:true});
 assert.match(output,/h5v-7L12e-8 4e3/);
 assert.deepEqual(geometryTokens(pathTokens(output.match(/\bd="([^"]+)"/)[1])),geometryTokens(pathTokens(d)));
});
test('SVG shortens an initial curve only when its explicit control equals the current point',()=>{
 const d='M 2 3 C 2 3 6 8 7 9 C 7 9 10 11 12 13 l 1 1 q 0 0 3 4';
 const output=compactPath(d);
 assert.match(output,/S6 8 7 9C7 9 10 11 12 13/);
 assert.match(output,/t3 4$/);
 assert.deepEqual(geometryTokens(pathTokens(output)),geometryTokens(pathTokens(d)));
});
test('isolated graphics discard structural indentation while keeping text and style observations',()=>{
 const drawing='<svg xmlns="http://www.w3.org/2000/svg">\n <g>\n  <path d="M0 0H2V2Z"/>\n </g>\n</svg>';
 assert.equal(minifySVG(drawing,{paths:true,imageFormatting:true}),drawing.replace(/>\s+</g,'><'));
 assert.equal(minifySVG(drawing,{paths:true}),drawing);
 const observed=drawing.replace('<g>','<style>g:empty{opacity:0}</style><g>');
 assert.equal(minifySVG(observed,{paths:true,imageFormatting:true}),observed);
});
async function fixture(t,files){const root=await fs.mkdtemp(path.join(os.tmpdir(),'crossminify-foundation-')),out=root+'-out';t.after(async()=>{await fs.rm(root,{recursive:true,force:true});await fs.rm(out,{recursive:true,force:true});});for(const [p,s] of files){const f=path.join(root,p);await fs.mkdir(path.dirname(f),{recursive:true});await fs.writeFile(f,s);}return{root,out};}
test('source edits retain offsets, same-position ordering and overlap checks',()=>{
  assert.equal(edits('😀abc',[[4,5,'C'],[2,3,'A'],[2,2,'1'],[2,2,'2']]),'😀21AbC');
  assert.equal(edits('abc',[[0,0,'['],[3,3,']'],[1,2,'']]),'[ac]');
  assert.throws(()=>edits('abc',[[1,3,'x'],[0,2,'y']]),/Overlapping source edits/);
});
test('HTML engine keeps protected content and established advanced settings',async t=>{
  const json=String.raw`{"text":"\u003c/script>"}`;
  const html='<!doctype html><html><head><style>p { color: hsl(0,0%,90%); }</style><style>em { color: blue; }</style></head>'+
    '<body><!-- keep: authored --><!-- discard --><p title="short">Text</p><pre> A  B </pre>'+
    '<textarea> C\n D </textarea><div title="{{ untouched value }}"></div>'+
    '<script type="application/ld+json">'+json+'</script>'+
    '<script>globalThis.result = 1 + 2;</script><script>globalThis.other = 3 + 4;</script></body></html>';
  const {root,out}=await fixture(t,new Map([['index.html',html]]));
  const config={'obfuscation.identifiers':false,'advanced.html':{
    removeComments:true,removeAttributeQuotes:true,ignoreCustomComments:['^ keep:'],
    ignoreCustomFragments:['{{[^}]+}}'],mergeStyles:true,mergeScripts:true
  }};
  await build(root,out,require('../engines.cjs'),readSettings({get:(k,d)=>config[k]??d}));
  const result=await fs.readFile(path.join(out,'index.html'),'utf8');
  assert(result.includes('<!-- keep: authored -->'));
  assert(!result.includes('<!-- discard -->'));
  assert(result.includes('title=short'));
  assert(result.includes('<pre> A  B </pre>'));
  assert(result.includes('<textarea> C\n D </textarea>'));
  assert(result.includes('{{ untouched value }}'));
  assert(result.includes(json));
  assert.equal(result.match(/<style>/g)?.length,2);
  assert.equal(result.match(/<script>/g)?.length,2);
  assert(result.includes('color:hsl(0,0%,90%)'));
  assert(result.includes('globalThis.result=3'));
});
test('PHP parser rewrites actual dictionary keys, not matching comments or string contents',()=>{
 const s='<?php $dict = []; /* $dict["privateKey"] */ $literal=\'$dict["privateKey"]\'; ?><p><?= $dict["privateKey"] ?></p>';
 const out=phpKeys(s,new Map([['privateKey','m0']]),['dict']);assert(out.includes('$dict["m0"]'));assert(out.includes('/* $dict["privateKey"] */'));assert(out.includes('\'$dict["privateKey"]\''));parsePHP(out);
 let unknown=0;phpKeys('<?php echo $dict[$dynamic];',new Map([['privateKey','m0']]),['dict'],()=>unknown++);assert(unknown>0);
});
test('PHP token minification preserves exact significant tokens, literals, comments and HTML',()=>{
 const s='<?php\n  $number = 1234567890123456789;\n  $x = 2;  // keep this comment\n  $value = [ 1, 2, 3 ];\n  echo ( $x + $value[ 0 ] );\n?>\n<p> A  B </p>';
 const out=minifyPHP(s);assert(out.length<s.length);const tokens=x=>phpTokens(x).filter(t=>t.type!=='T_WHITESPACE').map(t=>[t.type,t.value]);assert.deepEqual(tokens(out),tokens(s));assert(out.includes('1234567890123456789'));assert(out.includes('<p> A  B </p>'));assert.equal(minifyPHP('<?php\n echo __LINE__;'), '<?php\n echo __LINE__;');
});
test('mixed PHP treats closing-tag spellings inside PHP strings as literal text',async t=>{
  const source=`<!doctype html><html><body>
    <?php $literal = ' ?> <div> some  spaces </div> '; echo $literal; ?>
    <p title="<?= htmlspecialchars(' ?> "literal" ', ENT_QUOTES) ?>">Text</p>
    <script>globalThis.result = <?= json_encode('</script> inside PHP', JSON_HEX_TAG) ?>;</script>
    </body></html>`;
  const {root,out}=await fixture(t,new Map([['index.php',source]]));
  await build(root,out,require('../engines.cjs'),settings);
  const result=await fs.readFile(path.join(out,'index.php'),'utf8');
  const significant=code=>phpTokens(code).filter(token=>!['T_WHITESPACE','T_INLINE_HTML'].includes(token.type)).map(token=>[token.type,token.value]);
  assert.deepEqual(significant(result),significant(source));
  assert(result.length<source.length);
  if(process.env.REQUIRE_PHP==='1'){
    const run=dir=>require('node:child_process').execFileSync('php',[path.join(dir,'index.php')],{encoding:'utf8'});
    const visible=markup=>require('parse5').parse(markup).childNodes.flatMap(function values(node){
      if(node.tagName==='script'){
        const context={};require('node:vm').runInNewContext(node.childNodes[0].value,context);
        return [context.result];
      }
      return [...(node.attrs||[]).map(attr=>attr.value),...(node.value?.trim()?[node.value.trim()]:[]),...(node.childNodes||[]).flatMap(values)];
    });
    assert.deepEqual(visible(run(out)),visible(run(root)));
  }
});
test('native PHP execution agrees with token-only minification, including interpolation', {skip:process.env.REQUIRE_PHP!=='1'},async t=>{
 const source='<?php\n $name = "world";\n $values = [ 1, 2, 3 ];\n echo "hello $name";\n // Keep newline\n echo ( $values[ 0 ] + $values[ 1 ] );\n?>\n<p> A  B </p>';
 const out=minifyPHP(source);assert(out.length<source.length);const {root}=await fixture(t,new Map([['a.php',source],['b.php',out]]));const run=p=>require('node:child_process').execFileSync('php',[path.join(root,p)],{encoding:'utf8'});assert.equal(run('a.php'),run('b.php'));
});
test('PHP private locals retain public parameters, interpolation and reflective scopes',async t=>{
  const source=`<?php
    function renderFirst($publicName) {
      $longCaption = $publicName;
      $keptLocal = 5;
      return "$longCaption: $keptLocal";
    }
    function renderSecond($publicName) {
      $longCaption = strtoupper($publicName);
      return $longCaption;
    }
    function observe() {
      $reflectiveValue = 'visible';
      return compact('reflectiveValue');
    }
    function capture() {
      $capturedValue = 'closure';
      return (function () use ($capturedValue) { return $capturedValue; })();
    }
    echo json_encode([renderFirst(publicName: 'first'), renderSecond(publicName: 'second'), observe(), capture()]);`;
  const {root,out}=await fixture(t,new Map([['index.php',source]]));
  const result=await build(root,out,require('../engines.cjs'),{...settings,cross:{keepIdentifiers:['keptLocal']}});
  const candidate=await fs.readFile(path.join(out,'index.php'),'utf8');
  const changed=result.scopedIdentifiers.filter(entry=>entry.kind==='php-local');
  assert.equal(changed.length,2);
  assert.notEqual(changed[0].binding,changed[1].binding);
  assert(!candidate.includes('$longCaption'));
  for(const name of ['$publicName','$reflectiveValue','$capturedValue','$keptLocal'])assert(candidate.includes(name));
  if(process.env.REQUIRE_PHP==='1'){
    const run=dir=>require('node:child_process').execFileSync('php',[path.join(dir,'index.php')],{encoding:'utf8'});
    assert.equal(run(out),run(root));
  }
});
test('PHP private associative keys follow literal accesses without changing escaping arrays',async t=>{
  const source=`<?php
    function render() {
      $captions = ['privateHeading' => 'Title', 'keepDescription' => 'Description'];
      return $captions["privateHeading"] . $captions['keepDescription'];
    }
    function exportArray() {
      $captions = ['exportedHeading' => 'Title'];
      return $captions;
    }
    function selectCaption($key) {
      $captions = ['dynamicHeading' => 'Title'];
      return $captions[$key];
    }
    echo json_encode([render(), exportArray(), selectCaption('dynamicHeading')]);`;
  const {root,out}=await fixture(t,new Map([['index.php',source]]));
  const report=await build(root,out,require('../engines.cjs'),{...settings,cross:{keepIdentifiers:['keepDescription']}});
  const candidate=await fs.readFile(path.join(out,'index.php'),'utf8');
  const keys=report.scopedIdentifiers.filter(entry=>entry.kind==='php-array-key');
  assert.deepEqual(keys.map(entry=>entry.original),['privateHeading']);
  assert(!candidate.includes('privateHeading'));
  for(const name of ['keepDescription','exportedHeading','dynamicHeading'])assert(candidate.includes(name));
  if(process.env.REQUIRE_PHP==='1'){
    const run=dir=>require('node:child_process').execFileSync('php',[path.join(dir,'index.php')],{encoding:'utf8'});
    assert.equal(run(out),run(root));
  }
});
test('direct private PHP method calls can be renamed in an isolated final class',async t=>{
  for(const observed of [false,true]){
    const source=`<?php
      final class Formatter {
        private function formatCaption($value) { return '[' . $value . ']'; }
        public function render($value) { return $this->FORMATCAPTION($value); }
      }
      $helper = new Formatter();
      echo $helper->render(value: 'ready');
      ${observed?'echo method_exists($helper, "formatCaption") ? ": present" : ": missing";':''}`;
    const {root,out}=await fixture(t,new Map([['index.php',source]]));
    const report=await build(root,out,require('../engines.cjs'),{...settings,cross:{}});
    assert.equal(report.scopedIdentifiers.filter(entry=>entry.kind==='php-method').length,observed?0:1);
    const candidate=await fs.readFile(path.join(out,'index.php'),'utf8');
    assert.equal(/formatCaption/i.test(candidate),observed);
    assert.match(candidate,/function render\(\$value\)/);
    if(process.env.REQUIRE_PHP==='1'){
      const run=dir=>require('node:child_process').execFileSync('php',[path.join(dir,'index.php')],{encoding:'utf8'});
      assert.equal(run(out),run(root));
    }
  }
});
test('scope identities distinguish shadowed variables and writes',()=>{
 const ast=require('acorn').parse('const key="outer"; function read(key){return key;} let state=1;state++;console.log(key);',{ecmaVersion:'latest',sourceType:'module'});const x=lexical(ast),keys=x.bindings.filter(b=>b.token.name==='key');assert.equal(keys.length,2);assert(keys.every(b=>b.refs.length===1&&x.resolve(b.refs[0])===b));assert(keys.every(b=>!b.written));assert(x.bindings.find(b=>b.token.name==='state').written);
});
test('private JavaScript object keys use lexical identity and preserve escaped objects',async t=>{
  const script=`
    function first(){const record={privateLabel:"first",protectedLabel:"kept"};return record.privateLabel+record.protectedLabel;}
    function second(){const record={privateLabel:"second"};return record["privateLabel"];}
    function shorthand(){const privateCaption="third";const record={privateCaption};return record.privateCaption;}
    function escaped(){const record={exposedLabel:"fourth"};return record;}
    function dynamic(key){const record={dynamicLabel:"fifth"};return record[key];}
    function assigned(){const record={mutableLabel:"sixth"};[record.mutableLabel]=["six"];return record.mutableLabel;}
    function named(){const record={observerLabel:()=>1};return record.observerLabel.name;}
    globalThis.output=[first(),second(),shorthand(),Object.keys(escaped())[0],dynamic("dynamicLabel"),assigned(),named()];`;
  const inline='function inline(){const record={embeddedLabel:"inline"};return record.embeddedLabel;}globalThis.embedded=inline();';
  const html='<html><body><script>'+inline+'</script><script src="logic.js"></script></body></html>';
  const {root,out}=await fixture(t,new Map([['index.html',html],['logic.js',script]]));
  const result=await build(root,out,require('../engines.cjs'),{...settings,cross:{keepIdentifiers:['protectedLabel']},enabled:{javascript:false}});
  const read=(file)=>fs.readFile(path.join(out,file),'utf8');
  const candidate=await read('logic.js'),markup=await read('index.html');
  const run=s=>{const context={};require('node:vm').runInNewContext(s,context);return JSON.stringify(context);};
  assert.equal(run(candidate),run(script));
  assert.equal(run(markup.match(/<script>([\s\S]*?)<\/script>/)[1]),run(inline));
  assert.equal(result.scopedIdentifiers.filter(entry=>entry.kind==='js-property').length,4);
  const homonyms=result.scopedIdentifiers.filter(entry=>entry.original==='privateLabel');
  assert.equal(homonyms.length,2);
  assert.notEqual(homonyms[0].bindingOffset,homonyms[1].bindingOffset);
  assert.notEqual(homonyms[0].replacement,homonyms[1].replacement);
  for(const name of ['protectedLabel','exposedLabel','dynamicLabel','mutableLabel','observerLabel'])assert(candidate.includes(name));
});
test('HTML5 positions and isolated documents support separate DOM flow domains',()=>{
 const f=new Map([['a.html','<!doctype html><html><body><a id="one" href="#alpha">A</a><div id="alpha"></div><script src="a.js"></script></body></html>'],['b.html','<!doctype html><html><body><a id="two" href="#beta">B</a><div id="beta"></div><script src="b.js"></script></body></html>'],['a.js','const a=document.getElementById("one");const href=a.getAttribute("href");document.querySelector(href);'],['b.js','const a=document.getElementById("two");const href=a.getAttribute("href");document.querySelector(href);']]);
 const r=analyzeProject(f,[...f.keys()]);assert.equal(r.report.documents.length,2);assert(r.report.flows.every(x=>x.closed),JSON.stringify(r.report));assert(r.report.flows.find(x=>x.file==='a.js').selectorLookups.some(x=>x.values.includes('alpha')));assert(!r.report.flows.find(x=>x.file==='a.js').selectorLookups.some(x=>x.values.includes('beta')));
 const shared=new Map(f);shared.set('b.html',shared.get('b.html').replace('src="b.js"','src="a.js"'));shared.delete('b.js');assert(!analyzeProject(shared,[...shared.keys()]).report.flows[0].selectorLookups.some(x=>x.values.includes('beta')));
 f.set('a.html',f.get('a.html').replace('id="one"','id="one" ID="other"'));assert(analyzeProject(f,[...f.keys()]).report.flows.every(x=>!x.closed));
});
test('automatically infer private dataset names and local font families',async t=>{
 const files=new Map([['index.html','<!doctype html><html><head><link rel="stylesheet" href="styles.css"></head><body><p id="messageNode" data-caption="Ready">Wait</p><script src="entry.js"></script></body></html>'],['styles.css','@font-face{font-family:"Display Family";src:url(font.woff2)}p{font-family:"Display Family",serif}'],['entry.js','const item=document.getElementById("messageNode");item.textContent=item.dataset.caption;document.fonts.load(\'16px "Display Family"\');'],['font.woff2',Buffer.from([1,2,3])]]);
 const {root,out}=await fixture(t,files),r=await build(root,out,require('../engines.cjs'),settings);assert(r.map['data-caption'],JSON.stringify(r.skippedDetails));assert(r.map['Display Family'],JSON.stringify(r.skippedDetails));const html=await fs.readFile(path.join(out,'index.html'),'utf8'),js=await fs.readFile(path.join(out,r.fileMap['entry.js']||'entry.js'),'utf8');assert(html.includes(r.map['data-caption']));assert(js.includes(r.map['data-caption'].slice(5)));assert(!js.includes('Display Family'));
});
test('document flow supports an independent declaration-only script and preserves shared effects',async t=>{
  for(const mutates of [false,true]){
    const helper=mutates?'document.querySelector("p").setAttribute("data-caption","changed");':
      'const initialColor="blue"; function utility(value){return value;}';
    const files=new Map([
      ['index.html','<!doctype html><html><body><p id="messageNode" data-caption="Ready">Wait</p>'+
        '<script src="helper.js"></script><script src="entry.js"></script></body></html>'],
      ['entry.js','const item=document.getElementById("messageNode");item.textContent=item.dataset.caption;'],
      ['helper.js',helper]
    ]);
    const {root,out}=await fixture(t,files);
    const report=await build(root,out,require('../engines.cjs'),{...settings,cross:{}});
    assert.equal(Boolean(report.map['data-caption']),!mutates);
    assert.equal(report.analysis.flows.every(flow=>flow.closed),!mutates);
  }
});
test('scripts shared across directory bases can prove root paths while preserving relative ambiguity',()=>{
  const files=new Map([
    ['east/index.html','<!doctype html><script src="../shared.js"></script>'],
    ['west/index.html','<!doctype html><script src="../shared.js"></script>'],
    ['shared.js','fetch("/assets/root.bin");fetch("./branch.bin");']
  ]);
  const analysis=analyzeProject(files,[...files.keys(),'assets/root.bin','east/branch.bin','west/branch.bin']);
  const [flow]=analysis.report.flows;
  assert.equal(flow.closed,true);
  assert.deepEqual(flow.provedUrls.map(proof=>proof.targets),[['assets/root.bin']]);
});
test('local declaration-only module imports participate in the document dependency graph',async t=>{
  for(const unsafe of [false,true]){
    const addition=unsafe?'document.querySelector("p").setAttribute("data-caption","changed");':'';
    const {root,out}=await fixture(t,new Map([
      ['index.html','<!doctype html><html><body><p id="captionNode" data-caption="Ready">Wait</p>'+
        '<script type="module" src="modules/entry.mjs"></script></body></html>'],
      ['modules/entry.mjs','import {label} from "./helper.mjs";const node=document.getElementById("captionNode");'+
        'node.textContent=label+node.dataset.caption;'],
      ['modules/helper.mjs','export const label="Status: ";'+addition]
    ]));
    const report=await build(root,out,require('../engines.cjs'),settings);
    assert.equal(Boolean(report.map['data-caption']),!unsafe);
    assert.equal(report.analysis.edges.some(e=>e.kind==='module-import'&&e.target==='modules/helper.mjs'),!unsafe);
    if(!unsafe&&process.env.REQUIRE_BROWSER==='1'){
      const {chromium}=require('playwright'),browser=await chromium.launch();
      try{
        const page=await browser.newPage();
        await page.route('https://example.test/**',async route=>{
          const file=new URL(route.request().url()).pathname.slice(1);
          await route.fulfill({contentType:file.endsWith('.html')?'text/html':'text/javascript',body:await fs.readFile(path.join(out,file),'utf8')});
        });
        await page.goto('https://example.test/index.html');
        await page.getByText('Status: Ready',{exact:true}).waitFor();
      }finally{await browser.close();}
    }
  }
});
test('automatically coordinate nested JSON keys for a proven local JavaScript reader',async t=>{
  for(const escape of [false,true]){
    const js='const dictionary=await fetch("./data/copy-table.json").then(response=>response.json());'+
      'globalThis.result=[dictionary.headingSection.labelText,dictionary.rowsSection[0].entryTitle,dictionary.rowsSection.length];'+
      (escape?'globalThis.exposed=dictionary.headingSection;':'');
    const data='{"headingSection":{"labelText":"Welcome"},"otherSection":{"labelText":"Separate"},'+
      '"rowsSection":[{"entryTitle":"Item"}],"exactNumber":90071992547409931234}';
    const {root,out}=await fixture(t,new Map([
      ['index.html','<!doctype html><html><body><script type="module" src="entry.mjs"></script></body></html>'],
      ['entry.mjs',js],['data/copy-table.json',data]
    ]));
    const config={...settings,cross:{},enabled:{json:true,javascript:false}};
    const report=await build(root,out,require('../engines.cjs'),config);
    const candidate=await fs.readFile(path.join(out,'entry.mjs'),'utf8'),output=await fs.readFile(path.join(out,'data/copy-table.json'),'utf8');
    assert.equal(report.analysis.dictionaryApplied,!escape);
    if(!escape){
      for(const name of ['headingSection','rowsSection','entryTitle'])assert(report.map[name],JSON.stringify(report.skippedDetails));
    }
    assert.equal(report.map.labelText,undefined);
    assert.equal(report.map.length,undefined);
    assert(output.includes('90071992547409931234'));
    const run=async(source,json)=>{
      const context={fetch:()=>Promise.resolve({json:()=>JSON.parse(json)})};
      await require('node:vm').runInNewContext('(async()=>{'+source+'})()',context);
      return JSON.stringify([context.result,context.exposed]);
    };
    assert.equal(await run(candidate,output),await run(js,data));
  }
});
test('a proven JSON dictionary moves with its JavaScript reader in Compact and Flat layouts',async t=>{
  for(const layout of ['compact','flat']){
    const js='const copy=await fetch("./data/copy-table.json").then(response=>response.json());'+
      'globalThis.result=copy.headingSection.entryTitle;';
    const {root,out}=await fixture(t,new Map([
      ['index.html','<!doctype html><html><body><script type="module" src="scripts/entry.mjs"></script></body></html>'],
      ['scripts/entry.mjs',js],['data/copy-table.json','{"headingSection":{"entryTitle":"Ready"}}']
    ]));
    const report=await build(root,out,require('../engines.cjs'),{...settings,cross:{...settings.cross,layout}});
    const data=report.fileMap['data/copy-table.json'],script=report.fileMap['scripts/entry.mjs'];
    assert(data&&script,JSON.stringify(report.skippedFiles));
    const contents=await fs.readFile(path.join(out,data),'utf8'),candidate=await fs.readFile(path.join(out,script),'utf8');
    const context={fetch:url=>{
      assert.equal(new URL(url,'https://example.test/index.html').pathname,'/'+data);
      return Promise.resolve({json:()=>JSON.parse(contents)});
    }};
    await require('node:vm').runInNewContext('(async()=>{'+candidate+'})()',context);
    assert.equal(context.result,'Ready');
    assert(report.map.headingSection&&report.map.entryTitle);
  }
});
test('independent JavaScript readers share proven dictionary keys without conflating homonyms',async t=>{
  const first='const eastCopy=await fetch("/data/copy-table.json").then(response=>response.json());'+
    'globalThis.result=eastCopy.eastSection.captionText;';
  const second='const westCopy=await fetch("/data/copy-table.json").then(response=>response.json());'+
    'globalThis.result=westCopy.westSection.captionText;';
  const data='{"eastSection":{"captionText":"East"},"westSection":{"captionText":"West"}}';
  const {root,out}=await fixture(t,new Map([
    ['east/index.html','<!doctype html><script type="module" src="../modules/east.mjs"></script>'],
    ['west/index.html','<!doctype html><script type="module" src="../modules/west.mjs"></script>'],
    ['modules/east.mjs',first],['modules/west.mjs',second],['data/copy-table.json',data]
  ]));
  const result=await build(root,out,require('../engines.cjs'),{...settings,cross:{}});
  assert.equal(result.analysis.dictionaryApplied,true);
  assert(result.map.eastSection&&result.map.westSection);
  assert.equal(result.map.captionText,undefined);
  const dictionary=JSON.parse(await fs.readFile(path.join(out,'data/copy-table.json'),'utf8'));
  for(const [file,expected] of [['east','East'],['west','West']]){
    const js=await fs.readFile(path.join(out,'modules',file+'.mjs'),'utf8');
    const context={fetch:()=>Promise.resolve({json:()=>dictionary})};
    await require('node:vm').runInNewContext('(async()=>{'+js+'})()',context);
    assert.equal(context.result,expected);
  }
});
test('finite dataset URL identity transfer enables automatic file rename; path observation preserves original',async t=>{
 for(const observe of [false,true]){const files=new Map([['index.html','<!doctype html><html><body><img id="photoNode" data-image="assets/picture.png"><script src="entry.js"></script></body></html>'],['entry.js','const photo=document.getElementById("photoNode");photo.src=photo.dataset.image;'+(observe?'console.log(photo.currentSrc);':'')],['assets/picture.png',Buffer.from([1,2,3])]]);const {root,out}=await fixture(t,files),r=await build(root,out,require('../engines.cjs'),settings);if(observe)assert(!r.fileMap['assets/picture.png']);else{assert(r.fileMap['assets/picture.png'],JSON.stringify(r.skippedFiles));const html=await fs.readFile(path.join(out,'index.html'),'utf8');assert(html.includes(r.fileMap['assets/picture.png']));assert.deepEqual(await fs.readFile(path.join(out,r.fileMap['assets/picture.png'])),Buffer.from([1,2,3]));}}
});
test('bounded fetch alternatives keep document-relative paths when files move',async t=>{
  for(const layout of ['original','compact','flat','history','observed']){
    const source='async function load(){const second="../downloads/"+"second-payload.bin?download=1#item";'+
      'return fetch(globalThis.preferFirst?"../downloads/first-payload.bin?download=1#item":second);}' +
      (layout==='history'?'history.replaceState(null,"","/another/");':'')+
      (layout==='observed'?'load().then(response=>response.url);':'load();');
    const {root,out}=await fixture(t,new Map([
      ['views/index.html','<!doctype html><html><body><script src="../scripts/entry.js"></script></body></html>'],
      ['scripts/entry.js',source],
      ['downloads/first-payload.bin',Buffer.from([1,2,3])],
      ['downloads/second-payload.bin',Buffer.from([4,5,6])]
    ]));
    const preserve=layout==='history'||layout==='observed';
    const result=await build(root,out,require('../engines.cjs'),{...settings,cross:{...settings.cross,layout:preserve?'flat':layout}});
    const script=await fs.readFile(path.join(out,result.fileMap['scripts/entry.js']||'scripts/entry.js'),'utf8');
    for(const [name,data] of [['first-payload',Buffer.from([1,2,3])],['second-payload',Buffer.from([4,5,6])]]){
      const original='downloads/'+name+'.bin';
      const renamed=result.fileMap[original];
      if(preserve){
        assert.equal(renamed,undefined);
        continue;
      }
      assert(renamed,JSON.stringify(result.skippedFiles));
      const relative=path.posix.relative('views',renamed);
      assert(script.includes(relative+'?download=1#item'));
      assert.deepEqual(await fs.readFile(path.join(out,renamed)),data);
      assert(result.resourceDependencies.some(edge=>edge.from==='scripts/entry.js'&&edge.target===original));
      const request=await require('node:vm').runInNewContext(script,{
        preferFirst:name==='first-payload',fetch:argument=>new URL(argument,'https://example.test/views/index.html')
      });
      assert.equal(request.pathname,'/'+renamed);
      assert.equal(request.search,'?download=1');
      assert.equal(request.hash,'#item');
    }
  }
});
test('bounded template URLs keep their condition evaluation when files move',async t=>{
  const js='async function load(){const url=`../media/${globalThis.choose()?"first-atlas":"second-atlas"}.bin?revision=2#frame`;'+
    'return fetch(url);}load();';
  const {root,out}=await fixture(t,new Map([
    ['views/index.html','<!doctype html><html><body><script src="../scripts/entry.js"></script></body></html>'],
    ['scripts/entry.js',js],['media/first-atlas.bin',Buffer.from([1])],['media/second-atlas.bin',Buffer.from([2])]
  ]));
  const result=await build(root,out,require('../engines.cjs'),settings);
  const candidate=await fs.readFile(path.join(out,result.fileMap['scripts/entry.js']||'scripts/entry.js'),'utf8');
  for(const [choice,name] of [[true,'first-atlas'],[false,'second-atlas']]){
    let evaluations=0;
    const target=result.fileMap['media/'+name+'.bin'];
    assert(target,JSON.stringify(result.skippedFiles));
    const request=await require('node:vm').runInNewContext(candidate,{
      choose:()=>{evaluations++;return choice;},
      fetch:argument=>new URL(argument,'https://example.test/views/index.html')
    });
    assert.equal(evaluations,1);
    assert.equal(request.pathname,'/'+target);
    assert.equal(request.search,'?revision=2');
    assert.equal(request.hash,'#frame');
  }
});
test('bounded selector templates follow renamed classes and retain one condition evaluation',async t=>{
  const js='function display(){const selector=`.choice-${globalThis.choose()?"first":"second"}`;'+
    'return document.querySelector(selector);}display();';
  const {root,out}=await fixture(t,new Map([
    ['index.html','<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body>'+
      '<p class="choice-first">First</p><p class="choice-second">Second</p><script src="logic.js"></script></body></html>'],
    ['style.css','.choice-first{color:red}.choice-second{color:blue}'],['logic.js',js]
  ]));
  const report=await build(root,out,require('../engines.cjs'),{...settings,cross:{}});
  const candidate=await fs.readFile(path.join(out,'logic.js'),'utf8');
  for(const [choice,name] of [[true,'choice-first'],[false,'choice-second']]){
    let evaluations=0;
    assert(report.map[name],JSON.stringify(report.skippedDetails));
    const selector=require('node:vm').runInNewContext(candidate,{
      choose:()=>{evaluations++;return choice;},document:{querySelector:value=>value}
    });
    assert.equal(selector,'.'+report.map[name]);
    assert.equal(evaluations,1);
  }
});
test('complete finite fetch directory families move without contracts or renamed suffixes',async t=>{
  for(const [layout,complete,unbounded] of [['compact',true,false],['flat',true,false],['compact',false,false],['compact',true,true]]){
    const page=value=>'<!doctype html><html><body><p id="entryNode" data-file-key="'+value+'">Ready</p>'+
      '<script src="logic/entry.js"></script></body></html>';
    const source='const node=document.getElementById("entryNode");'+
      'fetch(`/downloads/${node.dataset.fileKey}.bin`);'+
      (unbounded?'fetch(`/downloads/${globalThis.unknown}.bin`);':'');
    const files=new Map([['east.html',page('firstLeaf')],['west.html',page('secondLeaf')],['logic/entry.js',source],
      ['downloads/firstLeaf.bin',Buffer.from([1,2])],['downloads/secondLeaf.bin',Buffer.from([3,4])]]);
    if(!complete)files.set('downloads/unobserved.bin',Buffer.from([5,6]));
    const {root,out}=await fixture(t,files);
    const report=await build(root,out,require('../engines.cjs'),{...settings,cross:{...settings.cross,layout,enableIdentifiers:false}});
    const js=await fs.readFile(path.join(out,report.fileMap['logic/entry.js']||'logic/entry.js'),'utf8');
    for(const key of ['firstLeaf','secondLeaf']){
      const original='downloads/'+key+'.bin',moved=report.fileMap[original];
      if(!complete||unbounded){assert.equal(moved,undefined);continue;}
      assert(moved,JSON.stringify(report.skippedFiles));
      assert.equal(path.posix.basename(moved),key+'.bin');
      if(layout==='flat')assert.equal(moved,key+'.bin');
      let requested;
      require('node:vm').runInNewContext(js,{
        document:{getElementById:()=>({dataset:{fileKey:key}})},fetch:url=>{requested=url;}
      });
      assert.equal(requested,'/'+moved);
      assert.deepEqual(await fs.readFile(path.join(out,moved)),files.get(original));
    }
  }
});
test('isolated program bindings and object keys preserve their observable values',async t=>{
  for(const [suffix,rename] of [['',true],[';setTimeout("record.longPrivateLabel",1);',false],[';window.record=record;',false]]){
    const source='const record={longPrivateLabel:"same value"}, privateCaption="Title", publicLabel="Label";'+
      'const privateHeading=document.querySelector("h1");'+
      'const privateLabels=new Map([["title",privateCaption]]);'+
      'document.title=privateLabels.get("title")+record.longPrivateLabel+privateHeading.textContent;window.form={publicLabel}'+suffix+';';
    const {root,out}=await fixture(t,new Map([
      ['index.html','<!doctype html><script src="logic.js"></script>'],['logic.js',source]
    ]));
    const result=await build(root,out,require('../engines.cjs'),settings);
    assert.equal(result.scopedIdentifiers.some(x=>x.kind==='js-property'&&x.original==='longPrivateLabel'),rename);
    assert.equal(result.scopedIdentifiers.some(x=>x.kind==='js-binding'&&x.original==='privateCaption'),!suffix.includes('setTimeout'));
    assert.equal(result.scopedIdentifiers.some(x=>x.kind==='js-binding'&&x.original==='privateHeading'),!suffix.includes('setTimeout'));
    assert.equal(result.scopedIdentifiers.some(x=>x.kind==='js-binding'&&x.original==='privateLabels'),!suffix.includes('setTimeout'));
    assert(!result.scopedIdentifiers.some(x=>x.kind==='js-binding'&&x.original==='publicLabel'));
    const script=await fs.readFile(path.join(out,result.fileMap['logic.js']||'logic.js'),'utf8');
    const vm=require('node:vm');
    const inspect=s=>{const document={querySelector:()=>({textContent:'Heading'})},window={};vm.runInNewContext(s,{document,window,setTimeout:()=>{}});return [document.title,window.form.publicLabel];};
    assert.deepEqual(inspect(source),inspect(script));
  }
});
test('known resource metadata and JavaScript syntax do not keep unrelated matching file stems',async t=>{
  for(const unknown of [false,true]){
    const {root,out}=await fixture(t,new Map([
      ['index.html','<!doctype html><link rel="stylesheet" href="style.css?v=1">'+
       '<link rel="apple-touch-icon" href="assets/apple-touch-icon.png"><script src="ui.js"></script>'],
      ['style.css','body{background:black}'],
      ['assets/apple-touch-icon.png',Buffer.from([1,2,3])],
      ['ui.js','// edit the style here\nObject.assign(document.body.style,{color:"red"});'+
        (unknown?'window.label="style";':'')]
    ]));
    const result=await build(root,out,require('../engines.cjs'),settings);
    assert.equal(Boolean(result.fileMap['style.css']),!unknown,JSON.stringify(result.skippedFiles));
    assert(result.fileMap['assets/apple-touch-icon.png']);
    const html=await fs.readFile(path.join(out,'index.html'),'utf8');
    assert(/\brel=(?:"apple-touch-icon"|apple-touch-icon)(?=\s|>)/.test(html));
    assert(html.includes((result.fileMap['style.css']||'style.css')+'?v=1'));
  }
});
test('classic script relocation keeps a proven currentScript directory base',async t=>{
  for(const observed of [false,true]){
    const entry='runtime/bootstrap.js';
    const source='document.title=new URL("../",document.currentScript.src).pathname;'+
      (observed?'document.title+=document.currentScript.src;':'');
    const {root,out}=await fixture(t,new Map([
      ['index.html','<!doctype html><script src="'+entry+'"></script>'],[entry,source]
    ]));
    const result=await build(root,out,require('../engines.cjs'),{...settings,cross:{...settings.cross,layout:'flat'}});
    assert.equal(Boolean(result.fileMap[entry]),!observed,JSON.stringify(result.skippedFiles));
    const destination=result.fileMap[entry]||entry;
    const script=await fs.readFile(path.join(out,destination),'utf8');
    const vm=require('node:vm');
    const inspect=(code,file)=>{
      const document={currentScript:{src:'https://fixture.test/deploy/'+file+'?v=1'}};
      vm.runInNewContext(code,{document,URL});
      return document.title;
    };
    assert.equal(inspect(source,entry),inspect(script,destination));
  }
});
test('exact SVG path compaction preserves decimal lexemes, colors, IDs and public references',()=>{
 const d='M 0 0 L 10.123456789 0.5000 L 10.123456789 -0.400 Z';const source='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path id="shape" fill="hsl(0,0%,90%)" d="'+d+'"/></svg>',out=minifySVG(source,{paths:true});assert(out.length<source.length);assert(out.includes('hsl(0,0%,90%)'));assert(out.includes('id="shape"'));assert.deepEqual(geometryTokens(pathTokens(d)),geometryTokens(pathTokens(compactPath(d))));assert(out.includes('10.123456789'));assert(out.includes('V-.4'));for(const d of ['M 0 0 L 3','M 0 0,'])assert.equal(compactPath(d),d);
});
test('SVG arc compaction preserves exact radii, angles, flags and destinations',()=>{
  const d='M 0 0 A 12.3456789123456789 5.000 45.1250 01 20.25 20.50 a 3 3 0 0 0 -7.5 2';
  const compact=compactPath(d);
  assert(compact.length<d.length);
  assert(compact.includes('12.3456789123456789'));
  assert.deepEqual(pathTokens(d),pathTokens(compact));
  assert.equal(pathTokens('M0 0 A 1 2 3 2 0 4 5'),null);
  assert.equal(pathTokens('M0 0 A -1 2 3 0 0 4 5'),null);
});
test('SVG path proposals follow exact element names and original namespaces',()=>{
  const pathData='M 0 0 L 10 10 Z';
  const source='<svg xmlns="http://www.w3.org/2000/svg"><PATH d="'+pathData+'"/>'+
    '<g xmlns="urn:synthetic"><path d="'+pathData+'"/></g><path d="'+pathData+'"/></svg>';
  assert.equal(minifySVG(source,{paths:true}),source.replace(/<path d="M 0 0 L 10 10 Z"\/><\/svg>$/,'<path d="M0 0 10 10Z"/></svg>'));
});
test('isolated SVG image IDs are inferred only within the document scope',async t=>{
 const svg='<svg xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="internalClip"><rect width="10" height="10"/></clipPath></defs><path clip-path="url(#internalClip)" d="M 0 0 L 10.123456789 10 Z"/></svg>';
 const files=new Map([['index.html','<!doctype html><html><body><img src="art.svg"></body></html>'],['art.svg',svg]]),{root,out}=await fixture(t,files),r=await build(root,out,require('../engines.cjs'),settings);assert(r.map.internalClip,JSON.stringify(r.skippedDetails));const s=await fs.readFile(path.join(out,r.fileMap['art.svg']||'art.svg'),'utf8');assert(s.includes('url(#'+r.map.internalClip+')'));assert(!s.includes('internalClip'));assert(s.includes('10.123456789'));
});
test('SVG assets relocate with their outgoing references in Compact and Flat layouts',async t=>{
  for(const layout of ['compact','flat']){
    const staticSvg='<svg xmlns="http://www.w3.org/2000/svg"><image href="../img/tile.png?v=2#piece"/></svg>';
    const complexSvg='<svg xmlns="http://www.w3.org/2000/svg" xml:base="../"><image href="img/tile.png"/></svg>';
    const {root,out}=await fixture(t,new Map([
      ['index.html','<!doctype html><html><body><img src="graphics/card.svg"><img src="graphics/complex.svg"></body></html>'],
      ['graphics/card.svg',staticSvg],['graphics/complex.svg',complexSvg],['img/tile.png',Buffer.from([1,2,3])]
    ]));
    const config={...settings,cross:{...settings.cross,layout,keepPaths:['img/tile.png']}};
    const report=await build(root,out,require('../engines.cjs'),config);
    const moved=report.fileMap['graphics/card.svg'];
    assert(moved,JSON.stringify(report.skippedFiles));
    assert.equal(report.fileMap['graphics/complex.svg'],undefined);
    const href=path.posix.relative(path.posix.dirname(moved),'img/tile.png')+'?v=2#piece';
    assert((await fs.readFile(path.join(out,moved),'utf8')).includes('href="'+href+'"'));
    assert.equal(await fs.readFile(path.join(out,'graphics/complex.svg'),'utf8'),complexSvg);
  }
});
test('exact SVG rendered pixels match at multiple resolutions', {skip:process.env.REQUIRE_BROWSER!=='1'},async()=>{
 const {chromium}=require('playwright'),browser=await chromium.launch();try{const page=await browser.newPage();const source='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path fill="hsl(0,0%,90%)" d="M 0.123456789 0 L 24.00 0 L 24 24 L 0.123456789 24 Z"/><path fill="none" stroke="black" d="M 26 3 A 1.123456789 3.5 30.625 01 29 18 M .317 .43 L .56 .78"/></svg>',optimized=minifySVG(source,{paths:true});assert(optimized.length<source.length);assert(optimized.includes('M.317.43'));const differences=await page.evaluate(async({source,optimized})=>{async function pixels(s,size){const url=URL.createObjectURL(new Blob([s],{type:'image/svg+xml'}));try{const image=new Image();image.src=url;await image.decode();const canvas=document.createElement('canvas');canvas.width=canvas.height=size;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,size,size);return ctx.getImageData(0,0,size,size).data;}finally{URL.revokeObjectURL(url);}}const result=[];for(const size of [32,128,512]){const a=await pixels(source,size),b=await pixels(optimized,size);let count=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i])count++;result.push(count);}return result;},{source,optimized});assert.deepEqual(differences,[0,0,0]);}finally{await browser.close();}
});
