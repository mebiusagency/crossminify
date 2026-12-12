'use strict';
const fs=require('node:fs/promises'), path=require('node:path');
const {rename,parseJS}=require('./rename.cjs'),{preserveMatcher}=require('./settings.cjs');
const {renameAssets,normalizeBinaryExtensions}=require('./assets.cjs');
const {scanMarkup,edits}=require('./markup.cjs');
const {analyzeProject}=require('./analysis.cjs');
const {privateObjectKeys}=require('./flow.cjs');
const {phpKeys,minifyPHP,phpInstructionSpans,maskPhpInstructions,locationSensitivePHP,obfuscatePhpLocals,obfuscatePhpPrivateMethods,withPhpAnalysis}=require('./php.cjs'),{minifyJSON}=require('./json.cjs'),{minifyCss,whitespaceSelectors,changesWhitespace}=require('./css-fidelity.cjs'),{minifySVG}=require('./svg.cjs');
const postcss=require('postcss'), valueParser=require('postcss-value-parser');
const {snapshot,verifySnapshot,digest}=require('./integrity.cjs'),{summarizeFiles}=require('./report.cjs'),{requiresModule,withJavaScriptAnalysis}=require('./script-mode.cjs');
function cssUrls(s){const out=[];const ast=postcss.parse(s,{map:false});const read=(value,isImport=false)=>{const v=valueParser(value);v.walk(n=>{if(n.type==='function'&&n.value.toLowerCase()==='url'){const a=n.nodes.filter(x=>x.type!=='space'&&x.type!=='comment');out.push(a.length===1?a[0].value:valueParser.stringify(a));return false;}});if(isImport){const n=v.nodes.find(x=>x.type!=='space'&&x.type!=='comment');if(n?.type==='string')out.push(n.value);}};ast.walkDecls(d=>read(d.value));ast.walkAtRules('import',n=>read(n.params,true));return new Set(out);}
function canonicalCssUrl(value){
  // Clean-CSS can remove redundant leading ./ segments. Only normalize a
  // simple local path; schemes, escaped paths, queries and fragments must
  // retain their original semantics.
  const match=/^((?:\.\/)+)([A-Za-z0-9_.-][A-Za-z0-9_./-]*)([?#][\s\S]*)?$/.exec(value);
  return match?match[2]+(match[3]||''):value;
}
function verifyCssUrls(before,after,p){const a=new Set([...cssUrls(before)].map(canonicalCssUrl)),b=new Set([...cssUrls(after)].map(canonicalCssUrl));if(a.size!==b.size||[...a].some(x=>!b.has(x)))throw Error(p+': CSS URLs changed; build cancelled. Missing: '+JSON.stringify([...a].filter(x=>!b.has(x)))+'; unexpected: '+JSON.stringify([...b].filter(x=>!a.has(x))));}
const codeExt=new Set(['.css','.js','.mjs','.cjs','.html','.htm','.php']);
const assetExt=new Set(['.svg','.png','.jpg','.jpeg','.webp','.avif','.gif','.ico','.woff','.woff2','.ttf','.otf','.mp4','.webm','.ogv','.mp3','.ogg','.wav','.bin','.gz','.br','.json','.xml','.txt','.pdf','.webmanifest']);
const auditExt=new Set(['.svg','.json','.xml','.txt','.webmanifest']);
const denyNames=new Set(['package.json','package-lock.json','composer.json','composer.lock','readme.txt','license.txt','changelog.txt','debug.log']);
const publicNames=new Set(['.htaccess','.well-known']);
const suffix=p=>path.extname(p).toLowerCase();
const copy=v=>JSON.parse(JSON.stringify(v??{}));
function substitute(v,root){if(typeof v==='string')return v.replaceAll('${workspaceRoot}',root).replaceAll('${workspaceFolder}',root);if(Array.isArray(v))return v.map(x=>substitute(x,root));if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,substitute(x,root)]));return v;}
const phpBlocks=s=>phpInstructionSpans(s).map(span=>s.slice(span.start,span.consumedEnd));
const processingInstructions=s=>s.match(/<\?(?!xml\b)[\s\S]*?(?:\?>|$)/gi)??[];
async function collect(root,additionalBinaryExtensions=[]){const custom=new Set(normalizeBinaryExtensions(additionalBinaryExtensions)),files=[],excluded=[];async function scan(dir){for(const x of (await fs.readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){const f=path.join(dir,x.name),rel=path.relative(root,f);if(x.isSymbolicLink()||x.name==='node_modules'||x.name==='vendor'||(x.name.startsWith('.')&&!publicNames.has(x.name))){excluded.push(rel);continue;}if(x.isDirectory()){await scan(f);continue;}if(!x.isFile()){excluded.push(rel);continue;}const e=suffix(f);if(denyNames.has(x.name.toLowerCase())||/\.map(?:\.gz|\.br)?$/i.test(f)||/\.(?:css|js|html|php)\.(?:gz|br)$/i.test(f)||(!codeExt.has(e)&&!assetExt.has(e)&&!custom.has(e)&&x.name!=='.htaccess')){excluded.push(rel);continue;}files.push({f,rel,e});}}await scan(root);return {files,excluded};}
function minifyOptions(settings,root){return {css:{...substitute(copy(settings.css),root),rebase:false,inline:['none']},js:copy(settings.js),html:copy(settings.html)};}
function safeJS(options,ext,allow){const cfg=copy(options);if(ext==='.mjs')cfg.module=true;if(!allow&&ext!=='.mjs'){cfg.toplevel=false;cfg.module=false;if(cfg.mangle&&typeof cfg.mangle==='object')cfg.mangle={...cfg.mangle,toplevel:false,properties:false};if(cfg.compress&&typeof cfg.compress==='object')cfg.compress={...cfg.compress,toplevel:false};}else if(!allow&&cfg.mangle&&typeof cfg.mangle==='object')cfg.mangle={...cfg.mangle,properties:false};return cfg;}
function protectHtmlWhitespace(source,options,projectRules){
  if(!options.collapseWhitespace)return;
  const rules=[...projectRules],dynamicTags=new Set();
  let hasStyleAttribute=false;
  scanMarkup(source,tag=>{
    for(const attribute of tag.attrs){
      if(attribute.name==='style'&&attribute.value&&(attribute.value.includes('<?')||whitespaceSelectors('x{'+attribute.value+'}').length))hasStyleAttribute=true;
      if(['class','id','style'].includes(attribute.name)&&attribute.value?.includes('<?'))dynamicTags.add(tag.name);
      if(/^on/.test(attribute.name)&&attribute.value&&changesWhitespace(attribute.value))rules.push([]);
    }
    if(tag.dynamic)dynamicTags.add(tag.name);
  },(kind,body)=>{
    if(kind==='style')rules.push(...whitespaceSelectors(body));
    if(kind==='script'&&changesWhitespace(body))rules.push([]);
  });
  if(!rules.length&&!hasStyleAttribute)return;
  const protectedTag=(tag,attributes)=>{
    const name=tag?.toLowerCase();
    if(!name)return false;
    if(dynamicTags.has(name))return true;
    const attr=key=>attributes?.find(a=>a.name.toLowerCase()===key)?.value||'';
    const style=attr('style');
    if(hasStyleAttribute&&style&&whitespaceSelectors('x{'+style+'}').length)return true;
    const id=attr('id').toLowerCase(),classes=attr('class').toLowerCase(),classNames=classes.split(/[ \t\r\n\f]+/);
    return rules.some(compound=>compound.every(([type,value])=>{
      const normalized=value.toLowerCase();
      if(type==='tag')return name===normalized;
      if(type==='id')return id===normalized||id.includes('&');
      return classNames.includes(normalized)||classes.includes('&');
    }));
  };
  const allow=(tag,attributes,defaultFn)=>!protectedTag(tag,attributes)&&defaultFn(tag);
  options.canCollapseWhitespace=allow;
  options.canTrimWhitespace=allow;
}
function rewriteScopedIdentifiers(files,cross,globalMap){
  const keepNames=new Set([...(cross.keepIdentifiers||[]),...globalMap.keys(),...globalMap.values()]);
  const keepBindings=new Set([...(cross.privateJsonBindings||[]),...(cross.privateIdKeyObjects||[])]);
  const mappings=[];
  const isolatedPhp=[...files.keys()].filter(file=>/\.php$/i.test(file)).length===1&&
    !cross.excludedPaths.some(file=>/\.php$/i.test(file))&&!cross.opaqueInputs.length&&
    ![...files.keys(),...cross.excludedPaths].some(file=>/(?:^|[\\/])(?:\.htaccess|web\.config)$/i.test(file));
  function rewrite(source,file,offset,privateProgram=false){
    if(!source.includes('const')||!source.includes('{'))return source;
    let plan;
    try{plan=privateObjectKeys(parseJS(source),keepNames,keepBindings,{privateProgram});}catch{return source;}
    if(!plan.edits.length)return source;
    for(const mapping of plan.mappings)mappings.push({file,kind:'js-property',...mapping,bindingOffset:offset+mapping.bindingOffset});
    return edits(source,plan.edits);
  }
  for(const [file,source] of files){
    if(/\.[mc]?js$/i.test(file)){
      const privateProgram=cross.analysis.flows.size===1&&cross.analysis.flows.get(file.replaceAll('\\','/'))?.closed===true;
      files.set(file,rewrite(source,file,0,privateProgram));
    }
    else if(/\.(?:html?|php)$/i.test(file)&&source.includes('const')){
      const changes=[];
      scanMarkup(source,()=>{},(kind,body,tag,offset)=>{
        if(kind!=='script'||tag.attrs.some(a=>a.name==='src'||a.name==='type'&&
          !/^(?:module|application\/javascript|text\/javascript)$/i.test(a.value||'')))return;
        const output=rewrite(body,file,offset);
        if(output!==body)changes.push([offset,offset+body.length,output]);
      });
      if(changes.length)files.set(file,edits(source,changes));
    }
    if(/\.php$/i.test(file)){
      const transforms=isolatedPhp?[obfuscatePhpLocals,obfuscatePhpPrivateMethods]:[obfuscatePhpLocals];
      for(const transform of transforms){
        const result=transform(files.get(file),keepNames);
        if(result.mappings.length){
          files.set(file,result.source);
          for(const mapping of result.mappings)mappings.push({file,...mapping});
        }
      }
    }
  }
  return mappings;
}

function build(root,out,engines,settings,log,progress){
  return withPhpAnalysis(()=>withJavaScriptAnalysis(()=>buildProject(root,out,engines,settings,log,progress)));
}
async function buildProject(root,out,engines,settings,log=()=>{},progress=()=>{}){
  const started=Date.now();progress('Scanning source files');
  root=path.resolve(root);out=path.resolve(out);const outputRelative=path.relative(root,out);if(!outputRelative||(!outputRelative.startsWith('..'+path.sep)&&outputRelative!=='..'&&!path.isAbsolute(outputRelative)))throw Error('Output must be outside the source directory.');
  // Resolve the output parent to prevent a symlink from bypassing the source boundary.
  const realRoot=await fs.realpath(root),realParent=await fs.realpath(path.dirname(out));const physicalOut=path.join(realParent,path.basename(out)),physicalRelative=path.relative(realRoot,physicalOut);if(!physicalRelative||(!physicalRelative.startsWith('..'+path.sep)&&physicalRelative!=='..'&&!path.isAbsolute(physicalRelative)))throw Error('Output must be outside the source directory.');
  root=realRoot;out=physicalOut;
  const cfg=settings.cross||{};const collected=await collect(root,cfg.additionalBinaryExtensions),excluded=collected.excluded;const omitMatcher=preserveMatcher(cfg.omit||[]),omitted=collected.files.filter(f=>omitMatcher(f.rel)).map(f=>f.rel),omittedSet=new Set(omitted);const files=collected.files.filter(f=>!omittedSet.has(f.rel)),byRel=new Map(files.map(f=>[f.rel,f]));
  const opaqueInputs=excluded.filter(p=>/\.(?:tsx?|jsx|vue|svelte|astro|twig|jinja2?|mustache|hbs|erb|ejs|jsp|aspx|py|rb)$/i.test(p));
  const matches=preserveMatcher(cfg.preserve||[]),preserved=files.filter(f=>matches(f.rel)).map(f=>f.rel),preservedSet=new Set(preserved);
  const skipMinify=preserveMatcher(cfg.skipMinify||[]),keepPath=preserveMatcher(cfg.keepPaths||[]);
  const keepPaths=files.filter(f=>keepPath(f.rel)||preservedSet.has(f.rel)).map(f=>f.rel),noMinify=files.filter(f=>skipMinify(f.rel)).map(f=>f.rel),noMinifySet=new Set(noMinify);
  const cross={...cfg,opaqueInputs,excludedPaths:[...excluded,...omitted],keepPaths,recordDependencies:true};const enabled=settings.enabled||{};
  const aliases=new Map(), text=new Map(),snapshots=new Map(),entries=[];
  const unique=new Set();for(const f of files){const n=f.rel.replaceAll('\\','/').toLowerCase();if(unique.has(n))throw Error('Case-insensitive path collision: '+f.rel);unique.add(n);}
  const crypto=require('node:crypto'), hash=b=>crypto.createHash('sha256').update(b).digest('hex');
  for(const f of files){snapshots.set(f.rel,await snapshot(f.f,root));const original=f.rel.replace(/\.min(?=\.(?:css|js|mjs|cjs|html|htm|php)$)/i,'');if(cfg.regenerateMinAliases&&!preservedSet.has(f.rel)&&!preservedSet.has(original)&&original!==f.rel&&byRel.has(original)){aliases.set(f.rel,original);continue;}if(codeExt.has(f.e)||auditExt.has(f.e)||path.basename(f.rel)==='.htaccess'){const raw=await fs.readFile(f.f);const s=raw.toString('utf8');if(!Buffer.from(s,'utf8').equals(raw))throw Error(`${f.rel}: Non-UTF-8 encoding.`);if(hash(raw)!==snapshots.get(f.rel).sha256)throw Error(`${f.rel}: Source changed during build (SHA-256 content mismatch); rerun the command.`);text.set(f.rel,s);}}
  for(const [p,s] of text)if(suffix(p)==='.php'&&locationSensitivePHP(s)&&!preservedSet.has(p)){preservedSet.add(p);preserved.push(p);if(!keepPaths.includes(p))keepPaths.push(p);}
  if(![...text.keys()].some(p=>codeExt.has(suffix(p))||/\.(?:json|svg)$/i.test(p)))throw Error('No HTML, PHP, CSS, JavaScript, JSON or SVG files found.');
  for(const [p,s] of text)if(['.html','.htm','.php'].includes(suffix(p)))scanMarkup(s,t=>{if(t.attrs.some(a=>a.name==='integrity')&&t.attrs.some(a=>['src','href'].includes(a.name)&&a.value&&!/^(?:[a-z][\w+.-]*:|\/\/)/i.test(a.value)))throw Error(p+': local Subresource Integrity must be regenerated after minification.');});
  if(omitted.length){const audit=renameAssets(text,collected.files.map(f=>f.rel),{auditOnly:true});const targets=new Set(omitted.map(p=>p.replaceAll('\\','/')));const refs=(audit.dependencies||[]).filter(e=>targets.has(e.target));if(refs.length)throw Error('Cannot omit referenced resources: '+refs.map(e=>e.from+' -> '+e.target).join('; '));}
  progress('Analyzing project dependencies');
  const analysis=analyzeProject(text,files.map(f=>f.rel),{incomplete:opaqueInputs.length>0||omitted.length>0||aliases.size>0});cross.analysis=analysis;
  const autoDictionary=analysis.dictionaryOptions;
  const autoDictionaryApplied=cfg.enableIdentifiers!==false&&!preserved.some(p=>text.has(p))&&!!autoDictionary&&!['privateJsonFiles','privateJsonKeys','privateJsonBindings','privatePhpJsonBindings','jsonKeyAttributes','privateNestedJsonKeys'].some(k=>Object.hasOwn(cfg,k));
  if(autoDictionaryApplied)Object.assign(cross,autoDictionary);
  for(const [key,values] of Object.entries(analysis.identifierOptions||{}))if(!Object.hasOwn(cfg,key))cross[key]=values;
  progress('Analyzing identifiers and resource paths');
  // Audit opaque SVG and metadata too. Existing .min variants are regenerated from their original.
  const preservedText=preserved.some(p=>text.has(p)),untouched={files:text,map:new Map(),skipped:{},notes:[]};
  const asset=preservedText?untouched:renameAssets(text,files.map(f=>f.rel),cross);
  if(asset.identifierEvidence)cross.analysis={...analysis,...asset.identifierEvidence};
  const r=(preservedText||cfg.enableIdentifiers===false)?{files:asset.files,map:new Map(),skipped:[],skippedDetails:{},notes:[],profile:'disabled'}:rename(asset.files,cross);
  const phpKeyMap=new Map([...r.map].filter(([key])=>(cross.privateJsonKeys||[]).includes(key)));
  for(const [p,s] of text){
    if(suffix(p)!=='.php')continue;
    const expected=phpKeys(s,phpKeyMap,cross.privatePhpJsonBindings||[]),actual=r.files.get(p);
    if(expected!==actual&&JSON.stringify(phpBlocks(expected))!==JSON.stringify(phpBlocks(actual)))throw Error(`${p}: PHP block changed; build cancelled.`);
  }
  const scopedIdentifiers=cfg.enableIdentifiers===false||preservedText?[]:rewriteScopedIdentifiers(r.files,cross,r.map);
  const notes=[...r.notes,...asset.notes];if(preservedText)notes.push('Cross-file renaming disabled because preserved text files may reference transformed identifiers or paths.');if(omitted.length)notes.push('Explicitly omitted files passed recognized static reference checks; external or unresolved dynamic consumers are not covered.');
  const opts=minifyOptions(settings,root);
  const whitespaceRules=[];
  if(opts.html.collapseWhitespace)for(const [p,s] of r.files){
    if(suffix(p)==='.css')whitespaceRules.push(...whitespaceSelectors(s));
    if(/\.[mc]?js$/i.test(p)&&changesWhitespace(s))whitespaceRules.push([]);
  }
  if(files.some(f=>['.gz','.br'].includes(f.e)))notes.push('Precompressed resources detected. Verify Content-Encoding on the production server.');
  if(!cfg.allowTopLevelMangle)notes.push('CrossMinify disables top-level/property mangling for classic scripts by default to protect cross-file globals.');
  if(settings.css?.rebase!==false)notes.push('CSS URL rebasing disabled to preserve relative paths.');
  if(opts.js.sourceMap||opts.css.sourceMap)throw Error('Source maps are not supported in production builds.');
  progress('Minifying project files');
  const results=new Map();
  const cssMin=(s,p,options=opts.css)=>minifyCss(s,options,engines.CleanCSS,(before,after)=>verifyCssUrls(before,after,p),note=>notes.push(p+': '+note));
  for(const [p,s] of r.files){const e=suffix(p);let value=s;
    if(preservedSet.has(p)||noMinifySet.has(p)){if(codeExt.has(e)&&/sourceMappingURL\s*=/.test(s))throw Error(`${p}: Source map reference detected.`);results.set(p,s);continue;}
    if(e==='.json'&&enabled.json===true){try{value=minifyJSON(s);}catch{notes.push(p+': invalid JSON preserved without minification.');}}
    else if(e==='.svg'&&enabled.svg===true){try{value=minifySVG(s,{paths:analysis.svgPathsSafe});}catch(error){notes.push(p+': SVG preserved without minification ('+error.message+').');}}
    else if(e==='.css'&&enabled.css!==false)value=cssMin(s,p);
    else if(['.js','.mjs','.cjs'].includes(e)&&enabled.javascript!==false){const q=await engines.terser.minify(s,safeJS(opts.js,e==='.js'&&requiresModule(s)?'.mjs':e,cfg.allowTopLevelMangle));if(typeof q.code!=='string')throw Error(`${p}: Terser produced no code.`);value=q.code;}
    else if(['.html','.htm','.php'].includes(e)&&(e==='.php'?enabled.php!==false:enabled.html!==false)){
      if(e==='.php'&&locationSensitivePHP(s)){notes.push(`${p}: PHP location-sensitive code preserved without minification.`);value=s;}
      else if(e==='.php'&&!/<(?:!doctype\s+html|html\b)/i.test(s)){notes.push(`${p}: PHP fragment receives token-only minification; HTML tags preserved.`);value=minifyPHP(s,note=>notes.push(p+': '+note));}
      else{const h={...opts.html};for(const k of ['ignoreCustomFragments','ignoreCustomComments','customEventAttributes','customAttrAssign','customAttrSurround'])if(Array.isArray(h[k]))h[k]=h[k].map(x=>typeof x==='string'?new RegExp(x):x);
        protectHtmlWhitespace(s,h,whitespaceRules);
        const masked=e==='.php'?maskPhpInstructions(s):null;
        const php=e==='.php'?(masked?.blocks??[]):processingInstructions(s);
        h.ignoreCustomFragments=[...(masked?[masked.pattern]:[]),...(h.ignoreCustomFragments??[]),/<\?[\s\S]*?(?:\?>|$)/g];
        if(enabled.css===false)h.minifyCSS=false;if(enabled.javascript===false)h.minifyJS=false;
        if(h.minifyCSS===true)h.minifyCSS={...opts.css,rebase:false,inline:['none']};else if(h.minifyCSS&&typeof h.minifyCSS==='object')h.minifyCSS={...h.minifyCSS,rebase:false,inline:['none']};
        if(h.minifyJS===true)h.minifyJS=safeJS(opts.js,'.js',cfg.allowTopLevelMangle);else if(h.minifyJS&&typeof h.minifyJS==='object')h.minifyJS=safeJS(h.minifyJS,'.js',cfg.allowTopLevelMangle);
        value=await engines.htmlMinify(masked?.masked??s,h,note=>notes.push(p+': '+note));
        if(masked)value=masked.restore(value);
        const actual=e==='.php'?phpBlocks(value):processingInstructions(value);
        if(JSON.stringify(actual)!==JSON.stringify(php))throw Error(`${p}: PHP fragments changed; build cancelled.`);
        if(e==='.php')value=minifyPHP(value,note=>notes.push(p+': '+note));
      }
    }
    // Never publish source map directives, even if input already contains one.
    if(codeExt.has(e)&&/sourceMappingURL\s*=/.test(value))throw Error(`${p}: Source map reference detected.`);
    results.set(p,value);log(`${p} (${Buffer.byteLength(s)} to ${Buffer.byteLength(value)} bytes)`);
  }
  progress('Checking source integrity');
  // Verify original sources still match what we analyzed before generating any output.
  for(const f of files)await verifySnapshot(f.f,root,snapshots.get(f.rel));
  progress('Exporting and verifying files');
  await fs.mkdir(out,{recursive:false});
  try{
    for(const f of files){
      const target=asset.map.get(f.rel.replaceAll('\\','/'))||f.rel.replaceAll('\\','/'),dest=path.join(out,target);
      await verifySnapshot(f.f,root,snapshots.get(f.rel),{full:false});
      await fs.mkdir(path.dirname(dest),{recursive:true});
      const original=aliases.has(f.rel)?undefined:text.get(f.rel);
      const transformed=aliases.has(f.rel)?results.get(aliases.get(f.rel)):results.get(f.rel);
      const write=aliases.has(f.rel)||results.has(f.rel)&&(codeExt.has(f.e)||transformed!==original);
      if(write)await fs.writeFile(dest,transformed,'utf8');
      else await fs.copyFile(f.f,dest);
      const sourceBytes=Number(snapshots.get(f.rel).size),outputBytes=(await fs.stat(dest)).size;
      const baseline=snapshots.get(f.rel);
      // Verify copies against the original build snapshot, not against a
      // source that could have changed since analysis.
      const contentChanged=aliases.has(f.rel)?baseline.sha256!==await digest(dest):write&&transformed!==original;
      if(!write||preservedSet.has(f.rel)){
        if(outputBytes!==sourceBytes||baseline.sha256!==await digest(dest))throw Error(f.rel+': Copied resource integrity check failed (SHA-256 or size mismatch).');
      }
      await verifySnapshot(f.f,root,baseline,{full:false});
      entries.push({source:f.rel.replaceAll('\\','/'),target,type:f.e.slice(1)||'other',sourceBytes,outputBytes,contentChanged,pathChanged:target!==f.rel.replaceAll('\\','/')});
    }
    for(const f of files)await verifySnapshot(f.f,root,snapshots.get(f.rel));
  }catch(e){await fs.rm(out,{recursive:true,force:true});throw e;}

  return {schemaVersion:1,features:{identifiers:cfg.enableIdentifiers!==false,fileRenaming:cfg.fileRenamingEnabled??Boolean(cfg.autoPrivateAssets||cfg.privateAssets?.length||cfg.privateDirectoryFamilies?.length),blockedByPreservedText:preservedText},layout:cfg.layout||'original',durationMs:Date.now()-started,summary:summarizeFiles(entries),fileDetails:entries,renamed:r.map.size+scopedIdentifiers.length,scopedIdentifiers,skipped:r.skipped,skippedDetails:r.skippedDetails,profile:r.profile,notes,excluded,preserved,omitted,noMinify,keepPaths,aliases:[...aliases],files:files.length,map:Object.fromEntries(r.map),renamedFiles:asset.map.size,fileMap:Object.fromEntries(asset.map),skippedFiles:asset.skipped,resourceDependencies:asset.dependencies||[],analysis:{...analysis.report,dictionaryApplied:autoDictionaryApplied&&!preservedText&&cfg.enableIdentifiers!==false}};
}
module.exports={build,collect,minifyOptions,verifyCssUrls};
