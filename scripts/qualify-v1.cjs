'use strict';
// Research only. Run on synthetic inputs, never user projects. Each candidate
// group has its own registry-resolved exact lock and isolated installation.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process'),{createRequire}=require('node:module');
const assert=require('node:assert/strict'),zlib=require('node:zlib');
const {performance}=require('node:perf_hooks');
const groups={
  javascript:['acorn','eslint-scope','terser'],
  html:['parse5'],
  php:['php-parser'],
  json:['jsonc-parser'],
  css:['lightningcss','css-tree'],
  svg:['svgo','saxes']
};
const root=process.env.CROSSMINIFY_RESEARCH_ROOT||path.resolve(__dirname,'..');
const baseRequire=createRequire(path.join(root,'package.json'));
const bytes=s=>({raw:Buffer.byteLength(s),gzip:zlib.gzipSync(s).length,brotli:zlib.brotliCompressSync(s).length});
function measure(fn,n=12){
  fn();fn();const samples=[];let result;
  for(let i=0;i<n;i++){const start=performance.now();result=fn();samples.push(performance.now()-start);}
  samples.sort((a,b)=>a-b);return {medianMs:samples[Math.floor(n/2)],result};
}
async function probe(group){
  const checks=[];
  async function check(name,fn){try{checks.push({name,passed:true,evidence:await fn()});}catch(e){checks.push({name,passed:false,error:String(e)});}}
  if(group==='javascript'){
    const acorn=require('acorn'),scope=require('eslint-scope'),terser=require('terser');
    const source='const key="outer";function read(key){return key;}export const result=read(key);';
    const options={ecmaVersion:'latest',sourceType:'module',ranges:true,locations:true};
    await check('Lexical identity and shadowed references',()=>{
      const q=measure(()=>scope.analyze(acorn.parse(source,options),{ecmaVersion:2022,sourceType:'module',ignoreEval:false,optimistic:false}));
      const variables=q.result.scopes.flatMap(s=>s.variables).filter(v=>v.name==='key');
      assert.equal(variables.length,2);
      assert(variables.every(v=>v.references.some(r=>r.isRead()&&r.resolved===v)));
      assert.notEqual(variables[0].identifiers[0].start,variables[1].identifiers[0].start);
      return {bindings:variables.length,medianMs:q.medianMs};
    });
    await check('Direct eval and with are not treated as closed lexical scopes',()=>{
      const s='function f(){let value=1;eval("value=2");return value;}with(obj){value;}';
      const m=scope.analyze(acorn.parse(s,{...options,sourceType:'script'}),{ecmaVersion:2022,sourceType:'script',ignoreEval:false});
      assert(m.scopes.some(s=>s.type==='with'&&s.dynamic));
      assert(m.scopes.some(s=>s.type==='function'&&s.dynamic));
      return m.scopes.map(s=>({type:s.type,dynamic:s.dynamic}));
    });
    await check('Modern JavaScript syntax and minification',()=>{
      const s='export class Example { #value=1; static { this.answer=42; } get value(){return this.#value ?? 0;} }';
      acorn.parse(s,options);const q=measure(()=>terser.minify_sync(s,{module:true,compress:{unsafe:false},mangle:true}));
      acorn.parse(q.result.code,options);return {source:bytes(s),output:bytes(q.result.code),medianMs:q.medianMs};
    });
  }else if(group==='html'){
    const html=await import('parse5');
    await check('Source offsets, implied nodes, duplicate attributes and embedded SVG',()=>{
      const source='<!doctype html><table><tr><td class="first" CLASS="second">x</td></tr></table><svg><use href="#shape"/></svg><script>const s="<tag>";</script>';
      const errors=[];const q=measure(()=>html.parse(source,{sourceCodeLocationInfo:true,onParseError:e=>errors.push(e.code)}));
      const nodes=[];function walk(n){nodes.push(n);for(const child of n.childNodes||[])walk(child);if(n.content)walk(n.content);}walk(q.result);
      const td=nodes.find(n=>n.tagName==='td'),tbody=nodes.find(n=>n.tagName==='tbody'),svg=nodes.find(n=>n.tagName==='svg');
      assert.equal(td.attrs.find(a=>a.name==='class').value,'first');
      const loc=td.sourceCodeLocation.attrs.class;
      // Duplicate attributes can affect which token location is reported. Do not
      // promote this API for rewriting such attributes without resolving it.
      const raw=source.slice(loc.startOffset,loc.endOffset);
      assert.equal(tbody.sourceCodeLocation,null);assert.equal(svg.namespaceURI,'http://www.w3.org/2000/svg');
      assert(errors.includes('duplicate-attribute'));
      assert(nodes.some(n=>n.nodeName==='#text'&&n.value==='const s="<tag>";'));
      return {duplicateAttributeLocation:raw,errors:[...new Set(errors)],medianMs:q.medianMs};
    });
    await check('Source offsets for unambiguous attributes and UTF-16',()=>{
      const s='<p title="日本語" data-key="private">A&amp;B</p>';
      const d=html.parseFragment(s,{sourceCodeLocationInfo:true}),n=d.childNodes[0],loc=n.sourceCodeLocation.attrs['data-key'];
      assert.equal(s.slice(loc.startOffset,loc.endOffset),'data-key="private"');assert.equal(n.childNodes[0].value,'A&B');
      return {start:loc.startOffset,end:loc.endOffset};
    });
  }else if(group==='php'){
    const Engine=require('php-parser');
    const parser=new Engine({parser:{suppressErrors:false,extractDoc:true},ast:{withPositions:true,withSource:true}});
    await check('Mixed PHP, HTML, match, dictionary lookup and source ranges',()=>{
      const s='<?php $lang=match($route){"/fr"=>"fr",default=>"en"}; $data=json_decode(file_get_contents(__DIR__."/data/".$lang.".json"),true); ?><p><?= $data["title"] ?></p>';
      const q=measure(()=>parser.parseCode(s,'fixture.php')),nodes=[];
      const walk=n=>{if(!n||typeof n!=='object')return;if(Array.isArray(n)){n.forEach(walk);return;}if(n.kind)nodes.push(n);for(const [k,v] of Object.entries(n))if(k!=='loc')walk(v);};walk(q.result);
      assert(nodes.some(n=>n.kind==='match'));assert(nodes.some(n=>n.kind==='inline'));assert(nodes.some(n=>n.kind==='offsetlookup'));
      const key=nodes.find(n=>n.kind==='string'&&n.value==='title');assert(key?.loc?.start&&key.loc.end);
      assert.equal(s.slice(key.loc.start.offset,key.loc.end.offset),'"title"');
      return {nodeKinds:[...new Set(nodes.map(n=>n.kind))].sort(),medianMs:q.medianMs};
    });
    await check('Malformed PHP rejected',()=>{assert.throws(()=>parser.parseCode('<?php function ( {','bad.php'));return true;});
  }else if(group==='json'){
    const json=require('jsonc-parser');
    await check('Raw numeric lexemes, duplicate keys, escaped keys and nested paths',()=>{
      const s='{"large":900719925474099312345,"same":1,"same":2,"nested":{"\\u006bey":"x"}}';
      const errors=[],options={allowTrailingComma:false,disallowComments:true};
      const q=measure(()=>json.parseTree(s,errors,options));assert.equal(errors.length,0);
      const properties=q.result.children;assert.equal(properties.filter(n=>n.children[0].value==='same').length,2);
      const number=properties[0].children[1];assert.equal(s.slice(number.offset,number.offset+number.length),'900719925474099312345');
      const nested=properties[3].children[1].children[0].children[0];
      assert.equal(nested.value,'key');assert.equal(s.slice(nested.offset,nested.offset+nested.length),'"\\u006bey"');
      assert.deepEqual(json.getNodePath(properties[3].children[1].children[0].children[1]),['nested','key']);
      return {properties:properties.length,medianMs:q.medianMs};
    });
    await check('Strict JSON mode reports comments and trailing commas',()=>{
      for(const s of ['{"a":1,}','{/* comment */"a":1}']){const errors=[];json.parseTree(s,errors,{allowTrailingComma:false,disallowComments:true});assert(errors.length);assert.throws(()=>JSON.parse(s));}return true;
    });
  }else if(group==='css'){
    const lightning=require('lightningcss'),tree=require('css-tree');
    const source='@import "./base.css";@keyframes pulse{from{opacity:.5}to{opacity:1}}.panel:is(#hero,[data-state="open"]){--gap:clamp(2px, 2vw, 8px);padding:var(--gap);background:url("../img/a.svg?v=2#p");animation:pulse 2s; color:color-mix(in srgb,#abc 50%,#def);border:1px solid rgb(230 229 228 / .7)}';
    await check('CSS Tree source ranges and typed CSS nodes',()=>{
      const q=measure(()=>tree.parse(source,{positions:true,parseCustomProperty:true})),nodes=[];
      tree.walk(q.result,n=>nodes.push(n));const id=nodes.find(n=>n.type==='IdSelector'&&n.name==='hero');
      assert(id?.loc);assert.equal(source.slice(id.loc.start.offset,id.loc.end.offset),'#hero');
      assert(nodes.some(n=>n.type==='ClassSelector'&&n.name==='panel'));
      assert(nodes.some(n=>n.type==='Url'&&n.value==='../img/a.svg?v=2#p'));
      assert(nodes.some(n=>n.type==='Declaration'&&n.property==='--gap'));
      return {nodes:nodes.length,medianMs:q.medianMs,output:bytes(tree.generate(q.result))};
    });
    await check('Lightning CSS selectors, custom properties, variable uses and URLs',()=>{
      const seen={selectors:[],declarations:[],urls:[],variables:[],rules:[]};
      const q=lightning.transform({filename:'styles/main.css',code:Buffer.from(source),minify:false,errorRecovery:false,visitor:{
        Selector(s){seen.selectors.push(s);},Declaration(d){seen.declarations.push(d);},Url(u){seen.urls.push(u);},Variable(v){seen.variables.push(v);},Rule(r){seen.rules.push(r.type);}
      }});
      const json=JSON.stringify(seen);for(const name of ['panel','hero','data-state','--gap','../img/a.svg?v=2#p','pulse'])assert(json.includes(name),name);
      assert(seen.variables.length>0);return {counts:Object.fromEntries(Object.entries(seen).map(([k,v])=>[k,v.length])),output:bytes(q.code)};
    });
    await check('Computed CSS values versus existing engine and original',async()=>{
      const {chromium}=baseRequire('playwright'),CleanCSS=baseRequire('clean-css');
      const s=source.replace('@import "./base.css";','').replace('background:url("../img/a.svg?v=2#p");','');
      const lc=measure(()=>lightning.transform({filename:'fixture.css',code:Buffer.from(s),minify:true,errorRecovery:false}).code.toString());
      const cc=measure(()=>new CleanCSS({rebase:false,inline:['none'],level:2}).minify(s).styles);
      const variants={original:s,lightning:lc.result,cleanCss:cc.result};
      const browser=await chromium.launch();
      try{
        const results={};
        for(const [name,css] of Object.entries(variants)){
          const styles=[];for(const width of [360,768,1440]){const page=await browser.newPage({viewport:{width,height:800}});try{
            await page.setContent('<style>'+css+'</style><div class="panel" id="hero"></div>');
            styles.push(await page.locator('#hero').evaluate(e=>{const s=getComputedStyle(e);return ['paddingTop','color','borderTopColor','borderTopWidth','animationName','animationDuration'].map(k=>s[k]);}));
          }finally{await page.close();}}
          results[name]={...bytes(css),styles};
        }
        for(const name of ['lightning','cleanCss'])results[name].matchesOriginal=JSON.stringify(results[name].styles)===JSON.stringify(results.original.styles);
        results.lightning.medianMs=lc.medianMs;results.cleanCss.medianMs=cc.medianMs;
        // A measured difference is useful negative evidence, not a workflow error.
        return results;
      }finally{await browser.close();}
    });
  }else if(group==='svg'){
    const {optimize}=require('svgo'),{SaxesParser}=require('saxes');
    const source='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><clipPath id="clip"><rect width="24" height="24"/></clipPath></defs><path id="shape" clip-path="url(#clip)" fill="#123456" d="M 0 0 L 24 0 L 24 24 L 0 24 Z"/></svg>';
    const config={multipass:false,plugins:[{name:'convertPathData',params:{floatPrecision:8}}]};
    await check('SVG targeted optimization preserves IDs and fragment references',()=>{
      const q=measure(()=>optimize(source,config).data);
      const ids=[],refs=[];const parser=new SaxesParser({xmlns:true});parser.on('opentag',n=>{if(n.attributes.id)ids.push(n.attributes.id.value);if(n.attributes['clip-path'])refs.push(n.attributes['clip-path'].value);});parser.write(q.result).close();
      assert.deepEqual(ids,['clip','shape']);assert.deepEqual(refs,['url(#clip)']);assert(Buffer.byteLength(q.result)<Buffer.byteLength(source));
      return {original:bytes(source),output:bytes(q.result),medianMs:q.medianMs};
    });
    await check('SVG rendered pixels across sizes',async()=>{
      const {chromium}=baseRequire('playwright'),browser=await chromium.launch();
      try{const page=await browser.newPage();
        const optimized=optimize(source,config).data;
        const comparisons=await page.evaluate(async({source,optimized})=>{
          async function render(svg,size){const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));try{const image=new Image();image.src=url;await image.decode();const canvas=document.createElement('canvas');canvas.width=canvas.height=size;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,size,size);return ctx.getImageData(0,0,size,size).data;}finally{URL.revokeObjectURL(url);}}
          const result=[];for(const size of [32,128,512]){const a=await render(source,size),b=await render(optimized,size);let different=0;for(let i=0;i<a.length;i+=4)if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2]||a[i+3]!==b[i+3])different++;result.push({size,different});}return result;
        },{source,optimized});
        assert(comparisons.every(c=>c.different===0));return comparisons;
      }finally{await browser.close();}
    });
    await check('Independent strict XML namespace validation',()=>{
      assert.throws(()=>new SaxesParser({xmlns:true}).write('<svg xmlns="http://www.w3.org/2000/svg"><x:bad/></svg>').close());return true;
    });
  }
  return checks;
}
function command(args,cwd){
  const r=spawnSync(process.platform==='win32'?'npm.cmd':'npm',args,{cwd,encoding:'utf8',timeout:180000,maxBuffer:16*1024*1024});
  return {status:r.status,stdout:r.stdout||'',stderr:r.stderr||'',error:r.error?.message};
}
const write=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n');
async function run(){
  const output=path.join(root,'research-output','v1');fs.mkdirSync(output,{recursive:true});
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'crossminify-v1-'));
  const baseline=JSON.parse(fs.readFileSync(path.join(root,'package-lock.json'),'utf8'));
  const names=[...new Set([...Object.keys(baseline.packages[''].dependencies),...Object.values(groups).flat()])];
  const report={schema:1,node:process.version,platform:process.platform+'-'+process.arch,baseline:Object.fromEntries(names.map(n=>[n,baseline.packages['node_modules/'+n]?.version||null])),registry:{},groups:{}};
  const save=()=>write(path.join(output,'qualification.json'),report);
  try{
    for(const name of names){
      const r=command(['view',name+'@latest','version','engines','license','deprecated','repository','dist.unpackedSize','--json'],temp);
      if(r.status!==0){report.registry[name]={error:r.stderr||r.error||'Registry request failed'};continue;}
      try{const meta=JSON.parse(r.stdout);if(typeof meta.version!=='string'||!/^\d+\.\d+\.\d+$/.test(meta.version))throw Error('No stable exact version');report.registry[name]=meta;
        const dates=command(['view',name,'time','--json'],temp);if(dates.status===0)try{const t=JSON.parse(dates.stdout);meta.published=t[meta.version];meta.modified=t.modified;}catch{}
      }catch(e){report.registry[name]={error:String(e)};}
    }
    save();
    for(const [group,packages] of Object.entries(groups)){
      const dest=path.join(output,group),work=path.join(temp,group);fs.mkdirSync(dest,{recursive:true});fs.mkdirSync(work);
      const record=report.groups[group]={status:'pending',versions:{}};
      try{
        for(const name of packages){const meta=report.registry[name];if(!meta?.version||meta.deprecated)throw Error(name+': unavailable or deprecated stable version');record.versions[name]=meta.version;}
        write(path.join(work,'package.json'),{name:'crossminify-research-'+group,version:'0.0.0',private:true,dependencies:record.versions});
        const lock=command(['install','--package-lock-only','--ignore-scripts','--engine-strict','--no-audit','--no-fund'],work);write(path.join(dest,'resolution.json'),lock);
        if(lock.status!==0)throw Error('Candidate lock resolution failed');
        fs.copyFileSync(path.join(work,'package.json'),path.join(dest,'package.json'));fs.copyFileSync(path.join(work,'package-lock.json'),path.join(dest,'package-lock.json'));
        const install=command(['ci','--ignore-scripts','--engine-strict','--no-audit','--no-fund'],work);write(path.join(dest,'install.json'),install);if(install.status!==0)throw Error('Candidate installation failed');
        const audit=command(['audit','--omit=dev','--audit-level=high','--json'],work);write(path.join(dest,'audit.json'),audit);
        if(audit.status!==0)throw Error('Audit not clean at high severity or audit service unavailable');
        fs.copyFileSync(__filename,path.join(work,'probe.cjs'));
        const child=spawnSync(process.execPath,[path.join(work,'probe.cjs'),'--probe',group],{cwd:work,env:{...process.env,CROSSMINIFY_RESEARCH_ROOT:root},encoding:'utf8',timeout:180000,maxBuffer:16*1024*1024});
        write(path.join(dest,'probe-process.json'),{status:child.status,stdout:child.stdout,stderr:child.stderr,error:child.error?.message});
        if(child.status!==0)throw Error('Candidate probe process failed');
        record.checks=JSON.parse(child.stdout);record.status=record.checks.every(c=>c.passed)?'probed':'limitations-found';
      }catch(e){record.status='blocked';record.error=String(e);}
      save();
    }
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
  console.log(JSON.stringify(report,null,2));
  // Research outcomes are evidence, not production admission. Explicitly
  // distinguish unavailable evaluations and failed checks from success.
  if(Object.values(report.groups).every(g=>g.status==='blocked'))process.exitCode=1;
}
if(process.argv[2]==='--probe')probe(process.argv[3]).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e);process.exitCode=1;});
else run().catch(e=>{console.error(e);process.exitCode=1;});
