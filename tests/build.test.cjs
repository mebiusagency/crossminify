'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {build}=require('../build.cjs');
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'crossminify-'));const out=root+'-out';t.after(async()=>{await fs.rm(root,{recursive:true,force:true});await fs.rm(out,{recursive:true,force:true});});return{root,out};}
const passthrough={CleanCSS:class{minify(s){return {styles:s,errors:[],warnings:[]};}},terser:{minify:async s=>({code:s})},htmlMinify:s=>s};
test('legacy pipeline preserves sources, PHP, binary assets, config, aliases and report separation',async t=>{const{root,out}=await fixture(t);const original='<html><body><?php echo "hello"; ?><div class="brightPanel"></div></body></html>';await fs.writeFile(path.join(root,'index.php'),original);await fs.writeFile(path.join(root,'style.css'),'.brightPanel{color:red;border:1px solid red}');await fs.writeFile(path.join(root,'style.min.css'),'OLD');await fs.writeFile(path.join(root,'main.js'),'document.querySelector(".brightPanel")');await fs.writeFile(path.join(root,'generator.py'),'private');await fs.writeFile(path.join(root,'main.js.map'),'secret');await fs.writeFile(path.join(root,'.htaccess'),'Options -Indexes');const data=Buffer.from([31,139,8,0]);await fs.writeFile(path.join(root,'asset.bin'),data);let checked=0;const engines={CleanCSS:class{constructor(o){assert.deepEqual(o.level[2].skipProperties,['border']);assert.equal(o.rebase,false);assert.deepEqual(o.inline,['none']);checked++;}minify(s){return {styles:s,errors:[],warnings:[]};}},terser:{minify:async(s,o)=>{assert.equal(o.mangle.toplevel,true);checked++;return{code:s};}},htmlMinify:(s,o)=>{assert(o.ignoreCustomFragments.every(x=>x instanceof RegExp));assert.equal(o.removeAttributeQuotes,true);checked++;return s;}};const r=await build(root,out,engines,{css:{level:{2:{skipProperties:['border']}}},js:{mangle:{toplevel:true}},html:{removeAttributeQuotes:true,ignoreCustomFragments:['<\\?[\\s\\S]*?\\?>']},cross:{assumeClosedWorld:true,regenerateMinAliases:true,allowTopLevelMangle:true}});assert.equal(checked,3);assert.equal(r.renamed,1);assert.equal(await fs.readFile(path.join(root,'index.php'),'utf8'),original);assert.equal(await fs.readFile(path.join(root,'style.min.css'),'utf8'),'OLD');assert.equal(await fs.readFile(path.join(out,'style.css'),'utf8'),await fs.readFile(path.join(out,'style.min.css'),'utf8'));assert.deepEqual(await fs.readFile(path.join(out,'asset.bin')),data);assert.equal(await fs.readFile(path.join(out,'.htaccess'),'utf8'),'Options -Indexes');assert(r.excluded.includes('generator.py'));assert(r.excluded.includes('main.js.map'));});
test('failed URL integrity aborts without output',async t=>{const{root,out}=await fixture(t);await fs.writeFile(path.join(root,'style.css'),'@font-face{font-family:a;src:url(fonts/a.woff2)}');await assert.rejects(build(root,out,{...passthrough,CleanCSS:class{minify(s){return {styles:s.replace('fonts/a.woff2','C:/broken/a.woff2'),errors:[],warnings:[]};}}},{css:{},js:{},html:{}}),/CSS URLs changed/);await assert.rejects(fs.stat(out),/ENOENT/);});
test('no output inside source and no overwrite of existing output',async t=>{const{root,out}=await fixture(t);await fs.writeFile(path.join(root,'index.html'),'<p>Hello</p>');await assert.rejects(build(root,path.join(root,'out'),passthrough,{css:{},js:{},html:{}}),/outside/);await fs.mkdir(out);await fs.writeFile(path.join(out,'keep.txt'),'keep');await assert.rejects(build(root,out,passthrough,{css:{},js:{},html:{}}),/EEXIST/);assert.equal(await fs.readFile(path.join(out,'keep.txt'),'utf8'),'keep');});
test('renamed resource bytes are unchanged and path is rewritten',async t=>{const{root,out}=await fixture(t);await fs.writeFile(path.join(root,'index.html'),'<img src="banner.png?v=2">');await fs.writeFile(path.join(root,'banner.png'),Buffer.from([1,2,3]));const r=await build(root,out,passthrough,{css:{},js:{},html:{},cross:{privateAssets:['banner.png']}});assert.equal(r.renamedFiles,1);const target=r.fileMap['banner.png'];assert.deepEqual(await fs.readFile(path.join(out,target)),Buffer.from([1,2,3]));assert((await fs.readFile(path.join(out,'index.html'),'utf8')).includes(target+'?v=2'));await assert.rejects(fs.stat(path.join(out,'banner.png')),/ENOENT/);assert.deepEqual(await fs.readFile(path.join(root,'banner.png')),Buffer.from([1,2,3]));});
test('report outcomes and path operations count each exported file once',()=>{
 const {describeFile,summarizeFiles}=require('../report.cjs');
 const entries=[
   ['media/card.svg','card.svg',false,false],
   ['media/hero.svg','media/f0.svg',false,false],
   ['media/back.svg','f1.svg',true,false],
   ['index.html','index.html',true,false],
   ['robots.txt','robots.txt',false,true],
   ['other.txt','other.txt',false,false]
 ].map(values=>({type:'svg',sourceBytes:1,outputBytes:1,...describeFile(...values)}));
 const report=summarizeFiles(entries);
 assert.deepEqual([report.renamedOnly,report.movedOnly,report.renamedAndMoved,report.pathChanged],[1,1,1,3]);
 assert.deepEqual([report.transformed,report.preserved,report.unchanged,report.files],[4,1,1,6]);
 assert.equal(report.contentChanged,2);
});
test('top-level and property mangling are disabled by default for classic scripts',async t=>{const{root,out}=await fixture(t);await fs.writeFile(path.join(root,'main.js'),'const globalState=1;');let checked=false;await build(root,out,{...passthrough,terser:{minify:async(s,o)=>{assert.equal(o.toplevel,false);assert.equal(o.mangle.toplevel,false);assert.equal(o.mangle.properties,false);checked=true;return{code:s};}}},{css:{},js:{toplevel:true,mangle:{toplevel:true,properties:{}}},html:{}});assert(checked);});
test('local SRI fails before build',async t=>{const{root,out}=await fixture(t);await fs.writeFile(path.join(root,'index.html'),'<script src="main.js" integrity="sha256-abc"></script>');await fs.writeFile(path.join(root,'main.js'),'console.log(1)');await assert.rejects(build(root,out,passthrough,{css:{},js:{},html:{}}),/Subresource Integrity/);await assert.rejects(fs.stat(out),/ENOENT/);});

test('a symlink or junction cannot redirect the output inside the sources',async t=>{const{root,out}=await fixture(t);await fs.writeFile(path.join(root,'index.html'),'<p>Hello</p>');const link=out+'-link';await fs.symlink(root,link,process.platform==='win32'?'junction':'dir');t.after(()=>fs.rm(link,{force:true,recursive:true}));await assert.rejects(build(root,path.join(link,'nested'),passthrough,{css:{},js:{},html:{}}),/outside/);await assert.rejects(fs.stat(path.join(root,'nested')),/ENOENT/);});

test('preserved files are copied unchanged and prevent unsafe cross-file changes',async t=>{const{root,out}=await fixture(t);const source='<div class="brightPanel"></div>';await fs.writeFile(path.join(root,'index.html'),source);await fs.writeFile(path.join(root,'style.css'),'.brightPanel{color:red}');const r=await build(root,out,passthrough,{css:{},js:{},html:{},cross:{preserve:['index.html']}});assert.equal(r.renamed,0);assert.deepEqual(r.preserved,['index.html']);assert.equal(await fs.readFile(path.join(out,'index.html'),'utf8'),source);assert.equal(await fs.readFile(path.join(out,'style.css'),'utf8'),'.brightPanel{color:red}');});
test('public preservation is byte-exact and protects only dependencies of known metadata',async t=>{
  const {root,out}=await fixture(t);
  const named=new Map([
    ['.htaccess','Options -Indexes\r\n'],
    ['web.config','<configuration><system.webServer><directoryBrowse enabled="false"/></system.webServer></configuration>'],
    ['robots.txt','User-agent: *\r\nDisallow: /images/*-preview.png$\r\n'],
    ['sitemap-static.xml','<urlset><url><loc>https://example.test/images/&#x63;atalog.png</loc></url></urlset>'],
    ['manifest.json','{ "icons": [{ "src": "/images/\\u0069nstall.png" }] }\n'],
    ['site.webmanifest','{ "icons": [{ "src": "/images/brand.png" }] }'],
    ['.well-known/acme-challenge/sample-token','public verification token\n']
  ]);
  const images=['gallery-preview','catalog','install','brand','unrelated'];
  const sources=new Map([...named,
    ['index.html','<!doctype html><link rel="stylesheet" href="theme.css"><p class="independentPanel">'+
      images.map(name=>'<img src="images/'+name+'.png">').join('')+'</p>'],
    ['theme.css','.independentPanel{color:red}'],
    ...images.map(name=>['images/'+name+'.png',Buffer.from([1,2,3])]),
    ['.well-known/.env','PRIVATE=1'],
    ['.well-known/credentials.json','{ "private": "token" }'],
    ['.well-known/private.pem','secret key']
  ]);
  for(const [file,content] of sources){
    const target=path.join(root,file);
    await fs.mkdir(path.dirname(target),{recursive:true});
    await fs.writeFile(target,content);
  }
  const options={css:{},js:{},html:{},enabled:{json:true},cross:{
    autoPrivateAssets:true,layout:'flat'
  }};
  const result=await build(root,out,passthrough,options);
  assert.deepEqual(new Set(result.preserved.map(file=>file.replaceAll('\\','/'))),new Set(named.keys()));
  assert(!result.features.blockedByPreservedText);
  assert(result.map.independentPanel);
  assert(result.fileMap['images/unrelated.png']);
  assert(result.fileMap['theme.css']);
  for(const name of images.slice(0,-1))assert(!result.fileMap['images/'+name+'.png']);
  for(const [file,original] of named)assert.deepEqual(await fs.readFile(path.join(out,file)),Buffer.from(original));
  for(const file of ['.env','credentials.json','private.pem']){
    assert(result.excluded.includes(path.join('.well-known',file)));
    await assert.rejects(fs.stat(path.join(out,'.well-known',file)),/ENOENT/);
  }
  await assert.rejects(build(root,out+'-missing',passthrough,{
    ...options,cross:{...options.cross,omit:['images/install.png']}
  }),/Cannot omit referenced resources/);
  const alternate=out+'-alternate';
  t.after(()=>fs.rm(alternate,{force:true,recursive:true}));
  const override=await build(root,alternate,passthrough,{
    ...options,cross:{...options.cross,preserve:[],omit:['robots.txt']}
  });
  assert.equal(override.preserved.length,0);
  assert.deepEqual(override.omitted,['robots.txt']);
  await assert.rejects(fs.stat(path.join(alternate,'robots.txt')),/ENOENT/);
  assert.equal(await fs.readFile(path.join(alternate,'manifest.json'),'utf8'),'{"icons":[{"src":"/images/\\u0069nstall.png"}]}');
});
test('a preserved static stylesheet protects its own selectors and resources only',async t=>{
  const {root,out}=await fixture(t);
  const retained='.fixedPanel{background:url(referenced.png)}';
  await Promise.all([
    fs.writeFile(path.join(root,'index.html'),'<link href="fixed.css" integrity="sha256-authored"><link href="theme.css">'+
      '<p class="fixedPanel freshPanel"><img src="referenced.png"><img src="independent.png"></p>'),
    fs.writeFile(path.join(root,'fixed.css'),retained),
    fs.writeFile(path.join(root,'theme.css'),'.freshPanel{color:blue}'),
    fs.writeFile(path.join(root,'referenced.png'),Buffer.from([1])),
    fs.writeFile(path.join(root,'independent.png'),Buffer.from([2]))
  ]);
  const result=await build(root,out,passthrough,{css:{},js:{},html:{},
    cross:{preserve:['fixed.css'],autoPrivateAssets:true,layout:'flat'}});
  assert(result.map.freshPanel);
  assert(!result.map.fixedPanel);
  assert(!result.fileMap['referenced.png']);
  assert(result.fileMap['independent.png']);
  assert.equal(await fs.readFile(path.join(out,'fixed.css'),'utf8'),retained);
});
test('one build checksum buffer handles binary sizes and partial final reads',async t=>{
  const {root,out}=await fixture(t);
  const binaries=[Buffer.alloc(0),Buffer.alloc(128*1024+17,0xab),Buffer.from([1,2,3])];
  await fs.writeFile(path.join(root,'index.html'),'<p>Local binary export</p>');
  for(const [index,binary] of binaries.entries())await fs.writeFile(path.join(root,index+'.bin'),binary);
  await build(root,out,passthrough,{css:{},js:{},html:{}});
  for(const [index,binary] of binaries.entries())assert.deepEqual(await fs.readFile(path.join(out,index+'.bin')),binary);
});
test('a preserved HTML page protects entity-encoded references while independent paths move',async t=>{
  const {root,out}=await fixture(t);
  const retained='<img class="fixed&#80;anel" src="&#114;eferenced.png">';
  await Promise.all([
    fs.writeFile(path.join(root,'help.html'),retained),
    fs.writeFile(path.join(root,'index.html'),'<p class="fixedPanel freshPanel"><img src="referenced.png"><img src="independent.png"></p>'),
    fs.writeFile(path.join(root,'referenced.png'),Buffer.from([1])),
    fs.writeFile(path.join(root,'independent.png'),Buffer.from([2]))
  ]);
  const result=await build(root,out,passthrough,{css:{},js:{},html:{},
    cross:{preserve:['help.html'],autoPrivateAssets:true,layout:'flat'}});
  assert(result.map.freshPanel);
  assert(!result.map.fixedPanel);
  assert(!result.fileMap['referenced.png']);
  assert(result.fileMap['independent.png']);
  assert.equal(await fs.readFile(path.join(out,'help.html'),'utf8'),retained);
});

test('JSON minification preserves exact numeric literals, duplicate keys, strings and escapes',async t=>{const{root,out}=await fixture(t);await fs.writeFile(path.join(root,'index.html'),'<p>Hello</p>');const source='{\n "number": 900719925474099312345, "key": "a  b\\n", "key": "\\u0061", "negative": -0, "exp": 1e+20\n}';await fs.writeFile(path.join(root,'data.json'),source);await fs.writeFile(path.join(root,'invalid.json'),'{bad}');const r=await build(root,out,passthrough,{css:{},js:{},html:{},enabled:{json:true}});assert.equal(await fs.readFile(path.join(out,'data.json'),'utf8'),'{"number":900719925474099312345,"key":"a  b\\n","key":"\\u0061","negative":-0,"exp":1e+20}');assert.equal(await fs.readFile(path.join(root,'data.json'),'utf8'),source);assert.equal(await fs.readFile(path.join(out,'invalid.json'),'utf8'),'{bad}');assert(r.notes.some(n=>n.includes('invalid.json')));});

test('flat layout copies binary bytes to a new location and preserves sources',async t=>{const{root,out}=await fixture(t);await fs.mkdir(path.join(root,'media'));await fs.writeFile(path.join(root,'media','cover.png'),Buffer.from([1,2,3]));await fs.writeFile(path.join(root,'index.html'),'<img src="media/cover.png">');const r=await build(root,out,passthrough,{css:{},js:{},html:{},cross:{layout:'flat',privateAssets:['media/cover.png']}});const target=r.fileMap['media/cover.png'];assert(target&&!target.includes('/'));assert.deepEqual(await fs.readFile(path.join(out,target)),Buffer.from([1,2,3]));assert.deepEqual(await fs.readFile(path.join(root,'media','cover.png')),Buffer.from([1,2,3]));assert((await fs.readFile(path.join(out,'index.html'),'utf8')).includes(target));});

test('CSS math custom property compaction preserves required whitespace and unrelated values',()=>{const {compactMathCustomProperties}=require('../css-math.cjs');const css=':root{--gap:clamp(\n12px,\ncalc(2vw + max(\n4px,min(1vh,12px))),\n48px);--other:var(--x,\n 1px);--text:"a  b";--comment:calc(1px /* keep */ +\n 2px)}';const out=compactMathCustomProperties(css);assert(out.includes('--gap:clamp(12px,calc(2vw + max(4px,min(1vh,12px))),48px)'));assert(out.includes('--other:var(--x,\n 1px)'));assert(out.includes('--text:"a  b"'));assert(out.includes('/* keep */'));assert.equal(compactMathCustomProperties(css,{format:'beautify'}),css);assert.equal(compactMathCustomProperties(css,{level:{1:{removeWhitespace:false}}}),css);});

test('SVG compaction preserves XML text, attribute values, comments, geometry and namespaces',()=>{const {minifySVG}=require('../svg.cjs');const input='<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" \n width = "12.123456" ><title> a  b </title><!--keep--><path \n d = "M 0 0 L 12.123456 2" /></svg>';const out=minifySVG(input);assert(out.length<input.length);assert(out.includes('<svg xmlns="http://www.w3.org/2000/svg" width="12.123456">'));assert(out.includes('<title> a  b </title><!--keep-->'));assert(out.includes('<path d="M 0 0 L 12.123456 2"/>'));assert.throws(()=>minifySVG('<!DOCTYPE svg [<!ENTITY x "x">]><svg>&x;</svg>'));assert.throws(()=>minifySVG('<svg><g></svg>'));});
test('SVG minification is optional and sources remain unchanged',async t=>{const{root,out}=await fixture(t);const src='<svg xmlns="http://www.w3.org/2000/svg"><path \n d = "M 0 0" /></svg>';await fs.writeFile(path.join(root,'index.html'),'<img src="icon.svg">');await fs.writeFile(path.join(root,'icon.svg'),src);await build(root,out,passthrough,{css:{},js:{},html:{},cross:{enableIdentifiers:false},enabled:{svg:true}});const optimized=await fs.readFile(path.join(out,'icon.svg'),'utf8');assert.equal(optimized,'<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>');assert.deepEqual(require('../svg.cjs').pathTokens('M0 0'),require('../svg.cjs').pathTokens('M 0 0'));assert.equal(await fs.readFile(path.join(root,'icon.svg'),'utf8'),src);});
test('JSON-only and SVG-only projects export without an HTML entry point',async t=>{
  for(const [file,source,expected] of [
    ['data.json','{ "exact": 900719925474099312345 }','{"exact":900719925474099312345}'],
    ['logo.svg','<svg xmlns="http://www.w3.org/2000/svg"><path d = "M 0 0" /></svg>','<svg xmlns="http://www.w3.org/2000/svg"><path d="M 0 0"/></svg>']
  ]){
    const {root,out}=await fixture(t);
    await fs.writeFile(path.join(root,file),source);
    const report=await build(root,out,passthrough,{css:{},js:{},html:{},enabled:{json:true,svg:true}});
    assert.equal(report.files,1);
    assert.equal(await fs.readFile(path.join(out,file),'utf8'),expected);
    assert.equal(await fs.readFile(path.join(root,file),'utf8'),source);
  }
});

test('preserved binary files keep original paths without disabling unrelated identifier mangling',async t=>{const{root,out}=await fixture(t);await fs.mkdir(path.join(root,'media'));await fs.writeFile(path.join(root,'media','cover.png'),Buffer.from([1,2,3]));await fs.writeFile(path.join(root,'index.html'),'<img class="brightPanel" src="media/cover.png">');await fs.writeFile(path.join(root,'style.css'),'.brightPanel{color:red}');const r=await build(root,out,passthrough,{css:{},js:{},html:{},cross:{preserve:['media/cover.png'],autoPrivateAssets:true}});assert(r.map.brightPanel);assert(!r.fileMap['media/cover.png']);assert.deepEqual(await fs.readFile(path.join(out,'media','cover.png')),Buffer.from([1,2,3]));});
test('omission blocks recognized references and permits unused assets',async t=>{const{root,out}=await fixture(t);await fs.writeFile(path.join(root,'index.html'),'<img src="cover.png">');await fs.writeFile(path.join(root,'cover.png'),Buffer.from([1]));await fs.writeFile(path.join(root,'draft.png'),Buffer.from([2]));await assert.rejects(build(root,out,passthrough,{css:{},js:{},html:{},cross:{omit:['cover.png']}}),/Cannot omit referenced resources/);const r=await build(root,out,passthrough,{css:{},js:{},html:{},cross:{omit:['draft.png']}});assert.deepEqual(r.omitted,['draft.png']);await assert.rejects(fs.access(path.join(out,'draft.png')));assert.deepEqual(await fs.readFile(path.join(root,'draft.png')),Buffer.from([2]));});
test('skip-minification and keep-path exclusions are independent',async t=>{const{root,out}=await fixture(t);await fs.writeFile(path.join(root,'index.html'),'<link href="theme.css"><p class="brightPanel">Hello</p>');const source='.brightPanel { color: red; }\n';await fs.writeFile(path.join(root,'theme.css'),source);const r=await build(root,out,passthrough,{css:{},js:{},html:{},cross:{skipMinify:['theme.css'],keepPaths:['theme.css'],autoPrivateAssets:true}});assert(r.map.brightPanel);assert(!r.fileMap['theme.css']);assert.equal(await fs.readFile(path.join(out,'theme.css'),'utf8'),source.replace('brightPanel',r.map.brightPanel));});

test('build report measures actual exported byte sizes, path and content changes',async t=>{
  const {root,out}=await fixture(t);await fs.writeFile(path.join(root,'index.html'),'<img src="media/cover.bin">');await fs.mkdir(path.join(root,'media'));await fs.writeFile(path.join(root,'media','cover.bin'),Buffer.from([1,2,3,4]));
  await fs.writeFile(path.join(root,'data.json'),'{ "number": 123 }');await fs.writeFile(path.join(root,'unused.txt'),'ignored');
  const phases=[];const r=await build(root,out,passthrough,{css:{},js:{},html:{},enabled:{json:true},cross:{privateAssets:['media/cover.bin'],omit:['unused.txt'],layout:'flat'}},()=>{},p=>phases.push(p));
  assert.equal(r.summary.files,3);assert.equal(r.summary.pathChanged,1);assert.equal(r.summary.byType.bin.contentChanged,0);assert.equal(r.summary.byType.bin.sourceBytes,4);
  assert.equal(r.summary.outputBytes,r.fileDetails.reduce((sum,f)=>sum+f.outputBytes,0));assert.equal(r.summary.savedBytes,r.summary.sourceBytes-r.summary.outputBytes);
  for(const f of r.fileDetails){assert.equal((await fs.stat(path.join(out,f.target))).size,f.outputBytes);assert.equal((await fs.stat(path.join(root,f.source))).size,f.sourceBytes);}
  assert.deepEqual(phases,['Scanning source files','Analyzing project dependencies','Analyzing identifiers and resource paths','Minifying project files','Checking source integrity','Exporting and verifying files']);
});
test('binary modifications during analysis fail closed and do not leave output',async t=>{
  const{root,out}=await fixture(t);await fs.writeFile(path.join(root,'index.html'),'<p>Hello</p>');const file=path.join(root,'asset.bin');await fs.writeFile(file,Buffer.from([1,2,3]));
  await assert.rejects(build(root,out,{...passthrough,htmlMinify:async s=>{await fs.writeFile(file,Buffer.from([4,5,6,7]));return s;}},{css:{},js:{},html:{}}),/Source changed during build/);
  await assert.rejects(fs.stat(out),/ENOENT/);
});
test('preserved and non-minified scripts cannot bypass source map directive guard',async t=>{
  const{root,out}=await fixture(t);await fs.writeFile(path.join(root,'main.js'),'console.log(1);\n//# sourceMappingURL=main.js.map');
  for(const cross of [{preserve:['main.js']},{skipMinify:['main.js']}])await assert.rejects(build(root,out,passthrough,{css:{},js:{},html:{},cross}),/Source map reference/);
});

test('explicit ES modules select module parsing while classic script global protection remains',async t=>{
  const{root,out}=await fixture(t);await fs.writeFile(path.join(root,'entry.mjs'),'const answer=await Promise.resolve(42);export {answer};');let checked=false;
  await build(root,out,{...passthrough,terser:{minify:async(s,o)=>{assert.equal(o.module,true);assert.equal(o.mangle.properties,false);checked=true;return {code:s};}}},{css:{},js:{mangle:{properties:{}}},html:{}});
  assert(checked);
});

test('CSS URL integrity accepts only redundant simple relative dot prefixes',()=>{
  const {verifyCssUrls}=require('../build.cjs');
  verifyCssUrls('@import "./base.css";a{background:url(./images/cover.png?v=2#x)}','@import url(base.css);a{background:url(images/cover.png?v=2#x)}','style.css');
  for(const [a,b] of [['./cover.png','/cover.png'],['../cover.png','cover.png'],['./https:example','https:example'],['./cover.png?v=1','cover.png?v=2'],['./cover.png#x','cover.png#y']])assert.throws(()=>verifyCssUrls('a{background:url("'+a+'")}','a{background:url("'+b+'")}','style.css'),/CSS URLs changed/);
});

test('module-only syntax in .js uses module semantics but valid classic scripts do not',async t=>{
  const{root,out}=await fixture(t);await fs.writeFile(path.join(root,'module.js'),'const answer=await Promise.resolve(42);export {answer};');await fs.writeFile(path.join(root,'classic.js'),'var answer=42;');const modes=[];
  await build(root,out,{...passthrough,terser:{minify:async(s,o)=>{modes.push([s.includes('await'),o.module]);return {code:s};}}},{css:{},js:{},html:{}});
  assert.deepEqual(modes,[[false,false],[true,true]]);
});

test('size reporting separates all web text from unchanged heavy resources without cherry-picking',()=>{
  const {summarizeFiles,notificationText,summaryLines,successLines}=require('../report.cjs');
  const summary=summarizeFiles([
    {type:'js',sourceBytes:1000,outputBytes:200,contentChanged:true,pathChanged:false},
    {type:'css',sourceBytes:1000,outputBytes:1000,contentChanged:false,pathChanged:false},
    {type:'svg',sourceBytes:100,outputBytes:100,contentChanged:false,pathChanged:false},
    {type:'bin',sourceBytes:100000,outputBytes:100000,contentChanged:false,pathChanged:true},
    {type:'webp',sourceBytes:10000,outputBytes:10000,contentChanged:false,pathChanged:false}
  ]);
  assert.equal(summary.webText.files,3);
  assert.equal(summary.webText.sourceBytes,2100);
  assert.equal(summary.webText.savedBytes,800);
  assert.equal(summary.otherFiles.sourceBytes,110000);
  assert.equal(summary.otherFiles.savedBytes,0);
  assert.equal(summary.savedBytes,800);
  assert.equal(summary.webText.sourceBytes+summary.otherFiles.sourceBytes,summary.sourceBytes);
  assert.equal(summary.webText.outputBytes+summary.otherFiles.outputBytes,summary.outputBytes);
  const r={summary,renamed:0,skipped:[],skippedFiles:{},omitted:[],excluded:[],resourceDependencies:[],notes:[]};
  assert.equal(notificationText(r),'Successfully CrossMinified ✓');
  assert.deepEqual(successLines(r),[
    '✅ Successfully CrossMinified',
    '📉 38.1% minification (CSS 0%, JS 80%, SVG 0%)',
    '🔒 0 identifiers obfuscated',
    '🏷️ 1 file path changed',
    '5 files exported'
  ]);
  assert(summaryLines(r).some(line=>line.includes('Other files')&&line.includes('unchanged')));
  assert(summaryLines(r).some(line=>line.includes('CSS:')&&line.includes('unchanged')));
});
test('size reporting distinguishes growth, tiny reductions, empty categories and unchanged content',()=>{
  const {summarizeFiles,sizeChange}=require('../report.cjs');
  const s=summarizeFiles([{type:'js',sourceBytes:10,outputBytes:12,contentChanged:true}]);
  assert.equal(sizeChange(s),'20.0% larger');
  assert.equal(sizeChange(s.otherFiles),'no files');
  assert.equal(sizeChange(summarizeFiles([{type:'js',sourceBytes:1000000,outputBytes:999999}])),'<0.1% smaller');
  assert.equal(sizeChange(summarizeFiles([{type:'js',sourceBytes:0,outputBytes:1}])),'size increased from 0 bytes');
  assert.equal(sizeChange(summarizeFiles([{type:'js',sourceBytes:12,outputBytes:12}])),'unchanged');
});

test('compact feedback distinguishes disabled options and aggregates HTML and JS variants',()=>{
  const {summarizeFiles,successLines}=require('../report.cjs');
  const summary=summarizeFiles([{type:'htm',sourceBytes:100,outputBytes:50},{type:'html',sourceBytes:100,outputBytes:70},{type:'mjs',sourceBytes:100,outputBytes:20},{type:'cjs',sourceBytes:100,outputBytes:40}]);
  assert.deepEqual(successLines({summary,renamed:0,renamedFiles:0,features:{identifiers:false,fileRenaming:false}}),[
    '✅ Successfully CrossMinified',
    '📉 55.0% minification (HTML 40%, JS 70%)',
    '🔒 0 identifiers obfuscated (disabled)',
    '🏷️ 0 file paths changed (disabled)',
    '4 files exported'
  ]);
});

test('automatically included binary resources follow selection, layout and exclusion rules',async t=>{
  const {root,out}=await fixture(t);
  const bytes=Buffer.from([0,2,128,255]),names=['models/scene.glb','models/geometry.mesh','data/table.dat'];
  const markup=names.map(name=>'<object data="'+name+'"></object>').join('');
  await fs.writeFile(path.join(root,'index.html'),markup);
  for(const name of [...names,'drafts/spare.custom']){
    await fs.mkdir(path.dirname(path.join(root,name)),{recursive:true});
    await fs.writeFile(path.join(root,name),bytes);
  }
  const crypto=require('node:crypto'),digest=data=>crypto.createHash('sha256').update(data).digest('hex');
  let number=0;
  async function check(cross,renamed){
    const directory=out+'-'+number++;
    t.after(()=>fs.rm(directory,{recursive:true,force:true}));
    const report=await build(root,directory,passthrough,{css:{},js:{},html:{},cross});
    assert.deepEqual(Object.keys(report.fileMap).sort(),[...renamed].sort(),JSON.stringify(report.skippedFiles));
    const html=await fs.readFile(path.join(directory,'index.html'),'utf8');
    for(const name of names){
      const target=report.fileMap[name]||name;
      assert(html.includes('data="'+target+'"'));
      if(renamed.includes(name)){
        const folder=path.posix.dirname(target);
        if(cross.layout==='original')assert.equal(folder,path.posix.dirname(name));
        if(cross.layout==='compact')assert.notEqual(folder,path.posix.dirname(name));
        if(cross.layout==='flat')assert.equal(folder,'.');
      }
      assert.equal(digest(await fs.readFile(path.join(directory,target))),digest(bytes));
      assert.equal(digest(await fs.readFile(path.join(root,name))),digest(bytes));
    }
    assert.equal(report.summary.webText.files,1);
    assert.equal(report.summary.otherFiles.savedBytes,0);
    return {report,directory};
  }
  for(const layout of ['original','compact','flat']){
    await check({layout,privateAssets:names},names);
    await check({layout,autoPrivateAssets:true},names);
  }
  await check({},[]);
  await check({autoPrivateAssets:true,assetTypes:{binary:false}},[]);
  await check({autoPrivateAssets:true,keepPaths:['models/scene.glb']},names.slice(1));
  await check({autoPrivateAssets:true,keepPaths:['models/**']},['data/table.dat']);
  await check({autoPrivateAssets:true,keepPaths:['**/*.glb']},names.slice(1));
  const {report,directory}=await check({autoPrivateAssets:true,omit:['drafts/**']},names);
  assert.deepEqual(report.omitted.map(name=>name.replaceAll('\\','/')),['drafts/spare.custom']);
  await assert.rejects(fs.access(path.join(directory,'drafts','spare.custom')),{code:'ENOENT'});
  const {signatureAllocator}=require('../signatures.cjs');
  const first=signatureAllocator(new Set()).allocate(names[0],'file',id=>['models/'+id+'.glb'])[0];
  await fs.writeFile(path.join(root,first),bytes);
  const collision=await check({layout:'original',privateAssets:names},names);
  assert.notEqual(collision.report.fileMap[names[0]],first);
  assert.equal(digest(await fs.readFile(path.join(collision.directory,first))),digest(bytes));
});

test('unsupported text is copied, keeps paths conservative and accepts a legacy binary classification',async t=>{
  const {root,out}=await fixture(t), payload='site,assets/model.mesh\n';
  await fs.mkdir(path.join(root,'assets'));
  await fs.writeFile(path.join(root,'assets','model.mesh'),payload);
  await fs.writeFile(path.join(root,'index.html'),'<object data="assets/model.mesh"></object>');
  const settings={css:{},js:{},html:{},cross:{autoPrivateAssets:true}};
  const safe=await build(root,out,passthrough,settings);
  assert(!safe.fileMap['assets/model.mesh']);
  assert(safe.notes.some(note=>note.includes('untracked references')));
  assert.equal(await fs.readFile(path.join(out,'assets','model.mesh'),'utf8'),payload);
  const legacy=out+'-legacy';
  t.after(()=>fs.rm(legacy,{recursive:true,force:true}));
  const configured=await build(root,legacy,passthrough,{...settings,cross:{...settings.cross,additionalBinaryExtensions:['.mesh']}});
  assert(configured.fileMap['assets/model.mesh'],JSON.stringify(configured.skippedFiles));
  assert.equal(await fs.readFile(path.join(legacy,configured.fileMap['assets/model.mesh']),'utf8'),payload);
});

test('automatic inventory keeps implicit source and secret exclusions, including with legacy extensions',async t=>{
  const {root,out}=await fixture(t);
  const denied=['.env','service-account.json','keys/server.ppk','src/template.phtml','src/view.tsx','src/program.go',
    'deploy/settings.toml','server.sqlite','main.mjs.map.br','script.js.gz','npm-shrinkwrap.json',
    'vendor/package.bin','node_modules/package.bin','.git/config','private.key.gz'];
  for(const name of denied){
    const target=path.join(root,name);
    await fs.mkdir(path.dirname(target),{recursive:true});
    await fs.writeFile(target,'private fixture');
  }
  await fs.mkdir(path.join(root,'.well-known'),{recursive:true});
  await fs.writeFile(path.join(root,'.well-known','verification'),'public fixture');
  await fs.writeFile(path.join(root,'public.csv'),'title,data\n');
  await fs.writeFile(path.join(root,'module.wasm'),Buffer.from([0,97,115,109,1,0,0,0]));
  const report=await build(root,out,passthrough,{cross:{additionalBinaryExtensions:['.go','.ppk','.sqlite']}});
  for(const name of denied)await assert.rejects(fs.access(path.join(out,name)),{code:'ENOENT'},name);
  assert.equal(await fs.readFile(path.join(out,'.well-known','verification'),'utf8'),'public fixture');
  assert.equal(await fs.readFile(path.join(out,'public.csv'),'utf8'),'title,data\n');
  assert.deepEqual(await fs.readFile(path.join(out,'module.wasm')),await fs.readFile(path.join(root,'module.wasm')));
  assert.equal(report.summary.webText.files,0);
});

test('timestamp-only changes to text and binary files during build do not cancel export',async t=>{
  const {root,out}=await fixture(t),page=path.join(root,'index.php'),font=path.join(root,'font.woff2');
  const html='<!doctype html><html><body>Example</body></html>',bytes=Buffer.from([1,2,3,4]);
  await fs.writeFile(page,html);await fs.writeFile(font,bytes);
  const old=new Date('2001-01-01T00:00:00Z'),later=new Date('2002-01-01T00:00:00Z');
  const touch=async time=>{for(const file of [page,font])await fs.utimes(file,time,time);};
  const r=await build(root,out,{...passthrough,htmlMinify:async s=>{await touch(old);return s;}},{css:{},js:{},html:{}},()=>{},phase=>{
    if(phase==='Exporting and verifying files')for(const file of [page,font])require('node:fs').utimesSync(file,later,later);
  });
  assert.equal(r.files,2);assert.equal(await fs.readFile(path.join(out,'index.php'),'utf8'),html);
  assert.deepEqual(await fs.readFile(path.join(out,'font.woff2')),bytes);
  assert.deepEqual(await fs.readFile(font),bytes);assert.equal(await fs.readFile(page,'utf8'),html);
});
test('same-size content edits with restored mtime still cancel build',async t=>{
  const {root,out}=await fixture(t),file=path.join(root,'asset.bin');
  await fs.writeFile(path.join(root,'index.html'),'<p>Hello</p>');await fs.writeFile(file,Buffer.from([1,2,3]));
  const time=new Date('2001-01-01T00:00:00Z');await fs.utimes(file,time,time);
  await assert.rejects(build(root,out,{...passthrough,htmlMinify:async s=>{await fs.writeFile(file,Buffer.from([4,5,6]));await fs.utimes(file,time,time);return s;}},{css:{},js:{},html:{}}),/SHA-256 content mismatch/);
  await assert.rejects(fs.stat(out),/ENOENT/);
});
test('a same-size edit after preflight is rejected and partial export removed',async t=>{
  const {root,out}=await fixture(t),file=path.join(root,'asset.bin');
  await fs.writeFile(path.join(root,'index.html'),'<p>Hello</p>');await fs.writeFile(file,Buffer.from([1,2,3]));
  await assert.rejects(build(root,out,passthrough,{css:{},js:{},html:{}},()=>{},phase=>{
    if(phase==='Exporting and verifying files')require('node:fs').writeFileSync(file,Buffer.from([4,5,6]));
  }),/Source changed during build|Copied resource integrity check failed/);
  await assert.rejects(fs.stat(out),/ENOENT/);
});
test('source integrity full verification detects same-size changes regardless of timestamp hints',async t=>{
  const fixtureRoot=(await fixture(t)).root,root=await fs.realpath(fixtureRoot),file=path.join(root,'asset.bin'),{snapshot,verifySnapshot}=require('../integrity.cjs');
  await fs.writeFile(file,Buffer.from([1,2,3]));const before=await snapshot(file,root);
  const nextTime=new Date('2003-01-01T00:00:00Z');await fs.utimes(file,nextTime,nextTime);
  await verifySnapshot(file,root,before,{full:false});await verifySnapshot(file,root,before);
  await fs.writeFile(file,Buffer.from([9,8,7]));const stat=await fs.lstat(file,{bigint:true});
  // Simulate filesystem timestamp hints that failed to expose a content edit.
  before.mtime=stat.mtimeNs;before.ctime=stat.ctimeNs;
  await assert.rejects(verifySnapshot(file,root,before),/SHA-256 content mismatch/);
});

test('a source snapshot requires stable bytes when metadata changes during a read',async t=>{
  const {root:fixtureRoot}=await fixture(t),{snapshot,digest}=require('../integrity.cjs');
  const root=await fs.realpath(fixtureRoot);
  const file=path.join(root,'asset.bin');
  await fs.writeFile(file,Buffer.from([1,2,3]));
  let first=true;
  await snapshot(file,root,async value=>{
    const sum=await digest(value);
    if(first){first=false;await fs.utimes(value,new Date(1000),new Date(1000));}
    return sum;
  });
  first=true;
  await assert.rejects(snapshot(file,root,async value=>{
    const sum=await digest(value);
    if(first){first=false;await fs.writeFile(value,Buffer.from([4,5,6]));}
    return sum;
  }),/Source changed during build/);
});

test('literal backslashes in POSIX source filenames are rejected before export',{skip:path.sep!=='/'},async t=>{
  const {root,out}=await fixture(t);
  await fs.writeFile(path.join(root,'figure\\caption.svg'),'<svg/>');
  await assert.rejects(build(root,out,passthrough,{css:{},js:{},html:{}}),/literal backslash/);
  await assert.rejects(fs.stat(out),/ENOENT/);
});

test('unavailable literal dependencies retain their origin and portable path evidence',async t=>{
  const {root,out}=await fixture(t);
  await fs.writeFile(path.join(root,'index.html'),'<img src="missing.png"><img src="PHOTO.png"><a href="credentials.json">Download</a><a href="/article">Article</a>');
  await fs.writeFile(path.join(root,'photo.png'),Buffer.from([1]));
  await fs.writeFile(path.join(root,'credentials.json'),'{}');
  const report=await build(root,out,passthrough,{css:{},js:{},html:{}});
  assert.deepEqual(report.dependencyIssues,[
    {origin:'source',kind:'missing-input',from:'index.html',target:'missing.png',reference:'missing.png'},
    {origin:'source',kind:'case-mismatch',from:'index.html',target:'PHOTO.png',reference:'PHOTO.png',actual:'photo.png'},
    {origin:'source',kind:'excluded-input',from:'index.html',target:'credentials.json',reference:'credentials.json'}
  ]);
});

test('a failed export write keeps the source and removes the marked partial directory',async t=>{
  const {root,out}=await fixture(t);
  const source='<p>Hello</p>';
  await fs.writeFile(path.join(root,'index.html'),source);
  await fs.writeFile(path.join(root,'asset.bin'),Buffer.from([1]));
  t.mock.method(fs,'copyFile',async()=>{
    assert.match(await fs.readFile(path.join(out,'.crossminify-incomplete'),'utf8'),/incomplete/);
    throw Error('Simulated output write failure');
  });
  await assert.rejects(build(root,out,passthrough,{css:{},js:{},html:{}}),/Simulated output write failure/);
  assert.equal(await fs.readFile(path.join(root,'index.html'),'utf8'),source);
  await assert.rejects(fs.stat(out),/ENOENT/);
});
