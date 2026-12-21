'use strict';
const fs=require('node:fs/promises'), path=require('node:path');
const {rename,parseJS}=require('./rename.cjs'),{preserveMatcher,preserveDefaults}=require('./settings.cjs');
const {renameAssets,normalizeBinaryExtensions,isServerConfig,passiveServerConfig}=require('./assets.cjs');
const {scanMarkup,edits}=require('./markup.cjs');
const {analyzeProject,phpAssetEdits}=require('./analysis.cjs');
const {privateObjectKeys}=require('./flow.cjs');
const {compileEmbeddedConstants,projectGlobals,withCompileConstants}=require('./globals.cjs');
const {phpKeys,minifyPHP,phpInstructionSpans,maskPhpInstructions,locationSensitivePHP,obfuscatePhpLocals,obfuscatePhpPrivateMethods,withPhpAnalysis}=require('./php.cjs'),{minifyJSON,rewriteStructuredData}=require('./json.cjs'),{minifyCss,whitespaceSelectors,changesWhitespace}=require('./css-fidelity.cjs'),{minifySVG}=require('./svg.cjs');
const postcss=require('postcss'), valueParser=require('postcss-value-parser');
const {snapshot,verifySnapshot,createDigest}=require('./integrity.cjs'),{describeFile,summarizeFiles}=require('./report.cjs'),{requiresModule,withJavaScriptAnalysis,releaseJavaScriptAnalysis}=require('./script-mode.cjs');
function cssUrls(source){const out=[];const ast=typeof source==='string'?postcss.parse(source,{map:false}):source;const read=(value,isImport=false)=>{const v=valueParser(value);v.walk(n=>{if(n.type==='function'&&n.value.toLowerCase()==='url'){const a=n.nodes.filter(x=>x.type!=='space'&&x.type!=='comment');out.push(a.length===1?a[0].value:valueParser.stringify(a));return false;}});if(isImport){const n=v.nodes.find(x=>x.type!=='space'&&x.type!=='comment');if(n?.type==='string')out.push(n.value);}};ast.walkDecls(d=>read(d.value));ast.walkAtRules('import',n=>read(n.params,true));return new Set(out);}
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
const denyNames=new Set([
  'package.json','package-lock.json','npm-shrinkwrap.json','composer.json','composer.lock',
  'readme','readme.txt','readme.md','license','license.txt','license.md','changelog','changelog.txt','changelog.md',
  'contributing.md','agents.md','dockerfile','makefile','gemfile','rakefile','procfile','debug.log'
]);
const unsupportedSources=new Set((
  '.phtml .php3 .php4 .php5 .phar .inc .shtml .shtm .ts .tsx .jsx .vue .svelte .astro .twig .jinja .jinja2 .mustache .hbs .erb .ejs .jsp .asp .aspx .ashx .asmx .cgi .fcgi .cfm .cfml '+
  '.py .pyc .rb .pl .sh .ps1 .bat .cmd .exe .dll .so .dylib .c .h .cc .cpp .cs .java .class .go .rs .swift .kt .scala .lua '+
  '.scss .sass .less .styl .coffee'
).split(' '));
const developmentExt=new Set('.crt .cer .p8 .ppk .ini .conf .config .yaml .yml .toml .lock .log .bak .sql .db .sqlite .sqlite3'.split(' '));
const dependencyDirs=new Set(['node_modules','vendor','bower_components','__pycache__']);
const publicNames=new Set(['.htaccess','.well-known']);
const sensitiveName=/^(?:(?:secrets?|credentials?|private[-_]?key|service[-_]?account)(?:[._-].*)?|id_(?:rsa|dsa|ecdsa|ed25519)(?:[._-].*)?)$/i;
const sensitiveExtension=/\.(?:key|pem|pfx|p12|jks|keystore|kdbx)$/i;
const serverFile=/^(?:\.htaccess|web\.config)$/i;
const suffix=p=>path.extname(p).toLowerCase();
const incompleteExport='.crossminify-incomplete';
const inside=(root,file)=>{
  const relative=path.relative(root,file);
  return relative!==''&&relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative);
};
const copy=v=>JSON.parse(JSON.stringify(v??{}));
function substitute(v,root){if(typeof v==='string')return v.replaceAll('${workspaceRoot}',root).replaceAll('${workspaceFolder}',root);if(Array.isArray(v))return v.map(x=>substitute(x,root));if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,substitute(x,root)]));return v;}
const phpBlocks=s=>phpInstructionSpans(s).map(span=>s.slice(span.start,span.consumedEnd));
const processingInstructions=s=>s.match(/<\?(?!xml\b)[\s\S]*?(?:\?>|$)/gi)??[];
function excludedName(name){
  const lower=name.toLowerCase();
  return dependencyDirs.has(lower)||sensitiveName.test(name)||
    sensitiveExtension.test(name)||name.startsWith('.')&&!publicNames.has(lower);
}
function excludedFile(name){
  if(isServerConfig(name))return false;
  const base=name.toLowerCase().replace(/(?:\.(?:gz|br))+$/,'');
  return excludedName(base)||denyNames.has(base)||unsupportedSources.has(suffix(base))||developmentExt.has(suffix(base))||
    /\.map$/.test(base)||base!==name.toLowerCase()&&/\.(?:css|js|html|php)$/.test(base);
}
async function collect(root){
  const files=[],excluded=[];
  async function scan(dir){
    for(const entry of (await fs.readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
      const {name}=entry,f=path.join(dir,name),rel=path.relative(root,f);
      if(entry.isSymbolicLink()||excludedName(name)){
        excluded.push(rel);
        continue;
      }
      if(entry.isDirectory()){
        await scan(f);
        continue;
      }
      if(!entry.isFile()||excludedFile(name)){
        excluded.push(rel);
        continue;
      }
      files.push({f,rel,e:suffix(f)});
    }
  }
  await scan(root);
  return {files,excluded};
}
async function classifyResource(file){
  // Read only a prefix. A text BOM or printable sample is insufficient
  // evidence to treat an unknown extension as a binary rename candidate.
  const buffer=Buffer.alloc(8192), handle=await fs.open(file,'r');
  try{
    const {bytesRead}=await handle.read(buffer,0,buffer.length,0);
    if(!bytesRead)return 'empty';
    const sample=buffer.subarray(0,bytesRead);
    if(/^(?:efbbbf|fffe|feff|0000feff)/.test(sample.subarray(0,4).toString('hex')))return 'opaque';
    return sample.some(byte=>byte<32&&![9,10,12,13,27].includes(byte))?'binary':'opaque';
  }finally{await handle.close();}
}
function preservedMetadata(file,source){
  if(source.length>2_000_000)return null;
  const refs=[],rules=[];
  if(isServerConfig(file))return passiveServerConfig(file,source)?{refs,rules}:null;
  const name=path.basename(file).toLowerCase(),e=suffix(file);
  if(e==='.json'||e==='.webmanifest'){
    try{
      JSON.parse(source);
      // Include duplicate keys and values as well as decoded URL characters.
      for(const token of source.matchAll(/"(?:[^"\\]|\\[\s\S])*"/g))refs.push(JSON.parse(token[0]));
    }catch{return null;}
  }else if(e==='.xml'){
    try{
      const {SaxesParser}=require('saxes'),parser=new SaxesParser({xmlns:true});
      let root;
      parser.on('doctype',()=>{throw Error('Opaque XML metadata');});
      parser.on('processinginstruction',()=>{throw Error('Opaque XML processing instruction');});
      parser.on('opentag',tag=>{
        root??=tag.local;
        for(const attribute of Object.values(tag.attributes))refs.push(attribute.value);
      });
      for(const type of ['text','cdata'])parser.on(type,value=>refs.push(value.trim()));
      parser.write(source).close();
      if(!['urlset','sitemapindex','rss','feed'].includes(root))return null;
    }catch{return null;}
  }else if(e==='.css'){
    if(/\\|(?:image-set|src|image)\s*\(/i.test(source))return null;
    try{refs.push(...cssUrls(source));}catch{return null;}
  }else if(e==='.html'||e==='.htm'){
    const errors=[];
    const document=require('parse5').parse(source,{onParseError:error=>errors.push(error.code)});
    if(errors.some(error=>error!=='missing-doctype'))return null;
    const pending=[document];
    while(pending.length){
      const {tagName,attrs=[],childNodes=[]}=pending.pop();
      if(['base','embed','iframe','frame','frameset','object','script','style','svg','math','template','noscript'].includes(tagName))return null;
      if(tagName==='link'&&attrs.some(a=>a.name==='rel'&&/\bstylesheet\b/i.test(a.value))&&
        attrs.some(a=>a.name==='href'&&/^(?:[a-z][\w+.-]*:|\/\/)/i.test(a.value)))return null;
      for(const {name,value} of attrs){
        if(name==='style'||/^on/i.test(name)||/^\s*(?:javascript|vbscript):/i.test(value))return null;
        if(name==='srcset'||name==='imagesrcset'){
          if(/\bdata:/i.test(value))return null;
          refs.push(...value.split(',').map(part=>part.trim().split(/\s+/,1)[0]));
        }else refs.push(value);
      }
      pending.push(...childNodes);
    }
  }else if(name==='robots.txt'){
    for(const line of source.split(/\r?\n/)){
      const text=line.split('#',1)[0].trim();
      const match=/^(allow|disallow|sitemap)\s*:\s*(.*?)\s*$/i.exec(text);
      if(!match||!match[2])continue;
      const value=match[2];
      if(match[1].toLowerCase()==='sitemap'){refs.push(value);continue;}
      if(value.length>512||(value.match(/\*/g)||[]).length>4||!/^\/[A-Za-z0-9_./~*-]*\$?$/.test(value))return null;
      const pattern=value.replace(/[-/\\^$+?.()|[\]{}]/g,'\\$&').replace(/\*+/g,'.*').replace(/\\\$$/,'$');
      rules.push(new RegExp('^'+pattern));
    }
  }else if(e==='.txt'||!e&&file.replaceAll('\\','/').startsWith('.well-known/')){
    refs.push(...source.split(/\s+/));
  }else return null;
  const decoded=new Set(refs);
  for(const reference of refs){
    try{decoded.add(decodeURIComponent(reference));}catch{}
  }
  return {refs:[...decoded],rules};
}
function metadataTargets(from,references,paths){
  const result=new Set();
  for(const reference of references){
    if(!reference||/^[#?]|[<>\s\\]/.test(reference))continue;
    try{
      const url=new URL(reference,'https://project.invalid/'+from.replaceAll('\\','/'));
      if(!/^https?:$/.test(url.protocol))continue;
      const pathname=decodeURIComponent(url.pathname).slice(1);
      if(paths.has(pathname))result.add(pathname);
    }catch{}
  }
  return result;
}
function minifyOptions(settings,root){return {css:{...substitute(copy(settings.css),root),rebase:false,inline:['none']},js:copy(settings.js),html:copy(settings.html)};}
function phpScriptFragments(source){
  const fragments=[];
  scanMarkup(source,()=>{},(kind,body,tag,offset)=>{
    if(kind!=='script'||!/<\?(?:php\s+|=)CROSSMINIFY_PHP_+\d+__\?>/i.test(body))return;
    const end=offset+body.length,closing=/^<\/script\s*>/i.exec(source.slice(end));
    if(!closing)return;
    const block=source.slice(tag.start,end+closing[0].length);
    fragments.push(new RegExp(block.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'g'));
  });
  return fragments;
}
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
      const proof=cross.analysis.php.get(file.replaceAll('\\','/'));
      const templateBindings=new Set(isolatedPhp&&proof?.pathSafe&&!proof.partials.size?proof.variables.map(variable=>variable.name):[]);
      const locals=(content,names)=>obfuscatePhpLocals(content,names,templateBindings);
      const transforms=isolatedPhp?[locals,obfuscatePhpPrivateMethods]:[locals];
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

async function minifySource(s,p,{engines,opts,enabled,analysis,definitions,whitespaceRules,notes,
  moduleFiles,allowTopLevelMangle,embeddedTopLevelMangle,isolated=false}){
  const e=suffix(p);let value=s;
  if(e==='.json'&&enabled.json===true){try{value=minifyJSON(s);}catch(error){
    if(isolated)throw Error(p+': Invalid JSON.',{cause:error});
    notes.push(p+': invalid JSON preserved without minification.');
  }}
  else if(e==='.svg'&&enabled.svg===true){try{value=minifySVG(s,{paths:analysis.svgPathsSafe,
    imageFormatting:analysis.imageSvgFormatting.has(p.replaceAll('\\','/'))});}catch(error){
    if(isolated)throw Error(p+': SVG could not be minified ('+error.message+').',{cause:error});
    notes.push(p+': SVG preserved without minification ('+error.message+').');
  }}
  else if(e==='.css'&&enabled.css!==false)value=minifyCss(s,opts.css,engines.CleanCSS,
    (before,after)=>verifyCssUrls(before,after,p),note=>notes.push(p+': '+note));
  else if(['.js','.mjs','.cjs'].includes(e)&&enabled.javascript!==false){
    const module=moduleFiles.has(p)||e==='.js'&&requiresModule(s);
    const options=isolated?{...opts.js,module:e==='.mjs'||module}:safeJS(opts.js,module?'.mjs':e,allowTopLevelMangle);
    const q=await engines.terser.minify(s,withCompileConstants(options,definitions,s));
    if(typeof q.code!=='string')throw Error(`${p}: Terser produced no code.`);value=q.code;
  }
  else if(['.html','.htm','.php'].includes(e)&&(e==='.php'?enabled.php!==false:enabled.html!==false)){
    if(e==='.php'&&locationSensitivePHP(s)){notes.push(`${p}: PHP location-sensitive code preserved without minification.`);value=s;}
    else if(e==='.php'&&(isolated||!/<(?:!doctype\s+html|html\b)/i.test(s))){
      notes.push(`${p}: PHP ${isolated?'file':'fragment'} receives token-only PHP minification; HTML tags preserved.`);
      value=minifyPHP(await compileEmbeddedConstants(s,definitions,engines.terser),note=>notes.push(p+': '+note));
    }
    else{const h={...opts.html};for(const k of ['ignoreCustomFragments','ignoreCustomComments','customEventAttributes','customAttrAssign','customAttrSurround'])if(Array.isArray(h[k]))h[k]=h[k].map(x=>typeof x==='string'?new RegExp(x):x);
      protectHtmlWhitespace(s,h,whitespaceRules);
      const masked=e==='.php'?maskPhpInstructions(s):null;
      const php=e==='.php'?(masked?.blocks??[]):processingInstructions(s);
      h.ignoreCustomFragments=[...(masked?[...phpScriptFragments(masked.masked),masked.pattern]:[]),...(h.ignoreCustomFragments??[]),/<\?[\s\S]*?(?:\?>|$)/g];
      if(enabled.css===false)h.minifyCSS=false;if(enabled.javascript===false)h.minifyJS=false;
      if(h.minifyCSS===true)h.minifyCSS={...opts.css,rebase:false,inline:['none']};else if(h.minifyCSS&&typeof h.minifyCSS==='object')h.minifyCSS={...h.minifyCSS,rebase:false,inline:['none']};
      if(h.minifyJS===true)h.minifyJS=safeJS(opts.js,'.js',embeddedTopLevelMangle);
      else if(h.minifyJS&&typeof h.minifyJS==='object'&&!isolated)h.minifyJS=safeJS(h.minifyJS,'.js',embeddedTopLevelMangle);
      const input=masked?.masked??s;
      const compactData=enabled.json===true&&analysis.structuredTextSafe&&
        (e!=='.php'||analysis.php.get(p.replaceAll('\\','/'))?.pathSafe);
      value=await engines.htmlMinify(compactData?rewriteStructuredData(input,minifyJSON):input,h,note=>notes.push(p+': '+note),definitions);
      if(masked)value=masked.restore(value);
      const actual=e==='.php'?phpBlocks(value):processingInstructions(value);
      if(JSON.stringify(actual)!==JSON.stringify(php))throw Error(`${p}: PHP fragments changed; build cancelled.`);
      if(e==='.php')value=minifyPHP(value,note=>notes.push(p+': '+note));
    }
  }
  else if(['.html','.htm','.php'].includes(e)&&!(e==='.php'&&locationSensitivePHP(s)))value=await compileEmbeddedConstants(value,definitions,engines.terser);
  // Never publish source map directives, even if input already contains one.
  if(codeExt.has(e)&&/sourceMappingURL\s*=/.test(value))throw Error(`${p}: Source map reference detected.`);
  return value;
}

function build(root,out,engines,settings,log,progress){
  return withPhpAnalysis(()=>withJavaScriptAnalysis(()=>buildProject(root,out,engines,settings,log,progress)));
}
async function buildProject(root,out,engines,settings,log=()=>{},progress=()=>{}){
  const started=Date.now();progress('Scanning source files');
  root=path.resolve(root);out=path.resolve(out);if(out===root||inside(root,out))throw Error('Output must be outside the source directory.');
  // Resolve the output parent to prevent a symlink from bypassing the source boundary.
  const realRoot=await fs.realpath(root),realParent=await fs.realpath(path.dirname(out));const physicalOut=path.join(realParent,path.basename(out));if(physicalOut===realRoot||inside(realRoot,physicalOut))throw Error('Output must be outside the source directory.');
  root=realRoot;out=physicalOut;
  const cfg=settings.cross||{},matches=preserveMatcher(cfg.preserve??preserveDefaults);
  const collected=await collect(root),excluded=collected.excluded;const omitMatcher=preserveMatcher(cfg.omit||[]),omitted=collected.files.filter(f=>omitMatcher(f.rel)).map(f=>f.rel),omittedSet=new Set(omitted);const files=collected.files.filter(f=>!omittedSet.has(f.rel)),byRel=new Map(files.map(f=>[f.rel,f]));
  const opaqueInputs=excluded.filter(p=>unsupportedSources.has(suffix(p.replace(/(?:\.(?:gz|br))+$/i,''))));
  const preserved=files.filter(f=>matches(f.rel)).map(f=>f.rel),preservedSet=new Set(preserved);
  const skipMinify=preserveMatcher(cfg.skipMinify||[]),keepPath=preserveMatcher(cfg.keepPaths||[]);
  const keepPaths=files.filter(f=>keepPath(f.rel)||preservedSet.has(f.rel)).map(f=>f.rel),noMinify=files.filter(f=>skipMinify(f.rel)).map(f=>f.rel),noMinifySet=new Set(noMinify);
  const binaryPaths=new Set(),opaqueResources=[];
  const legacyBinary=new Set(normalizeBinaryExtensions(cfg.additionalBinaryExtensions||[]));
  const cross={...cfg,opaqueInputs,binaryPaths,opaqueResources,excludedPaths:[...excluded,...omitted],keepPaths,recordDependencies:true};const enabled=settings.enabled||{};
  const aliases=new Map(),text=new Map(),snapshots=new Map(),entries=[],opaquePreserved=[];
  // Source and export checks within a build run sequentially.
  const checksum=createDigest();
  const unique=new Set();
  for(const f of files){
    if(path.sep==='/'&&f.rel.includes('\\'))throw Error('Source path contains a literal backslash: '+f.rel);
    const n=f.rel.replaceAll('\\','/').toLowerCase();
    if(unique.has(n))throw Error('Case-insensitive path collision: '+f.rel);
    unique.add(n);
  }
  const crypto=require('node:crypto'), hash=b=>crypto.createHash('sha256').update(b).digest('hex');
  for(const f of files){
    const original=f.rel.replace(/\.min(?=\.(?:css|js|mjs|cjs|html|htm|php)$)/i,'');
    if(cfg.regenerateMinAliases&&!preservedSet.has(f.rel)&&!preservedSet.has(original)&&original!==f.rel&&byRel.has(original)){
      aliases.set(f.rel,original);
    }
    const readText=!aliases.has(f.rel)&&(codeExt.has(f.e)||auditExt.has(f.e)||isServerConfig(f.rel)||!f.e&&f.rel.replaceAll('\\','/').startsWith('.well-known/')&&preservedSet.has(f.rel));
    let raw;
    const read=readText?async file=>{
      raw=await fs.readFile(file);
      return hash(raw);
    }:checksum;
    snapshots.set(f.rel,await snapshot(f.f,root,read));
    if(!readText){
      if(!assetExt.has(f.e)&&!codeExt.has(f.e)){
        const kind=legacyBinary.has(f.e)?'binary':await classifyResource(f.f);
        if(kind==='binary')binaryPaths.add(f.rel);
        if(kind==='opaque'){
          opaqueInputs.push(f.rel);
          opaqueResources.push(f.rel);
        }
      }
      continue;
    }
    const source=raw.toString('utf8');
    if(!Buffer.from(source,'utf8').equals(raw)){
      if(!preservedSet.has(f.rel))throw Error(`${f.rel}: Non-UTF-8 encoding.`);
      opaquePreserved.push(f.rel);
      continue;
    }
    text.set(f.rel,source);
  }
  for(const [p,s] of text)if(suffix(p)==='.php'&&locationSensitivePHP(s)&&!preservedSet.has(p)){preservedSet.add(p);preserved.push(p);if(!keepPaths.includes(p))keepPaths.push(p);}
  if(!files.length)throw Error('No deployable files found.');
  const knownPaths=new Set(collected.files.map(f=>f.rel.replaceAll('\\','/'))),metadataEdges=[];
  const preservedReferences=new Set(),indexingRules=[];
  for(const file of preserved){
    if(!text.has(file))continue;
    const metadata=preservedMetadata(file,text.get(file));
    if(!metadata){opaquePreserved.push(file);continue;}
    for(const value of metadata.refs)preservedReferences.add(value);
    for(const target of metadataTargets(file,metadata.refs,knownPaths)){
      metadataEdges.push({from:file.replaceAll('\\','/'),target,kind:'preserved-reference'});
    }
    indexingRules.push(...metadata.rules);
  }
  cross.preservedFiles=preservedSet;
  cross.preservedReferences=preservedReferences;
  cross.indexingRules=indexingRules;
  if(preservedReferences.size){
    const names=new Set(cross.keepIdentifiers);
    for(const value of preservedReferences)for(const match of value.match(/[\w-]+/g)||[])names.add(match);
    cross.keepIdentifiers=[...names];
  }
  const preservedKeys=new Map(preserved.map(file=>[file.replaceAll('\\','/'),file]));
  for(const [p,s] of text)if(['.html','.htm','.php'].includes(suffix(p)))scanMarkup(s,t=>{
    const unsafeIntegrity=t.attrs.some(a=>a.name==='integrity')&&t.attrs.some(a=>{
      if(!['src','href'].includes(a.name)||!a.value||/^(?:[a-z][\w+.-]*:|\/\/)/i.test(a.value))return false;
      const dependencies=metadataTargets(p,[a.value],knownPaths);
      return dependencies.size!==1||[...dependencies].some(target=>!preservedKeys.has(target));
    });
    if(unsafeIntegrity){
      throw Error(p+': local Subresource Integrity must be regenerated after minification.');
    }
    if(!['script','object','iframe','embed'].includes(t.name))return;
    const active=t.attrs.filter(attribute=>['src','data'].includes(attribute.name)).map(attribute=>attribute.value);
    for(const target of metadataTargets(p,active,knownPaths)){
      const file=preservedKeys.get(target);
      if(file&&text.has(file)&&!opaquePreserved.includes(file))opaquePreserved.push(file);
    }
  });
  if(omitted.length){
    const inventory=collected.files.map(f=>f.rel);
    const audit=renameAssets(text,inventory,{auditOnly:true});
    // Resolve mounted social URLs against the original inventory as well.
    // This is a read-only dependency check, not authorization to rewrite.
    const social=analyzeProject(text,inventory).report.edges.filter(e=>['social-media','public-social-metadata'].includes(e.kind));
    const targets=new Set(omitted.map(p=>p.replaceAll('\\','/')));
    const refs=[...(audit.dependencies||[]),...metadataEdges,...social].filter(e=>targets.has(e.target));
    if(refs.length)throw Error('Cannot omit referenced resources: '+refs.map(e=>e.from+' -> '+e.target).join('; '));
  }
  progress('Analyzing project dependencies');
  const analysis=analyzeProject(text,files.map(f=>f.rel),{incomplete:opaqueInputs.length>0||omitted.length>0||aliases.size>0,
    assetUrlAttributes:cross.assetUrlAttributes});cross.analysis=analysis;
  cross.metadataEdges=metadataEdges;
  const autoDictionary=analysis.dictionaryOptions;
  const autoDictionaryApplied=cfg.enableIdentifiers!==false&&!opaquePreserved.length&&!!autoDictionary&&!['privateJsonFiles','privateJsonKeys','privateJsonBindings','privatePhpJsonBindings','jsonKeyAttributes','privateNestedJsonKeys'].some(k=>Object.hasOwn(cfg,k));
  if(autoDictionaryApplied)Object.assign(cross,autoDictionary);
  for(const [key,values] of Object.entries(analysis.identifierOptions||{}))if(!Object.hasOwn(cfg,key))cross[key]=values;
  progress('Analyzing identifiers and resource paths');
  // Audit opaque SVG and metadata too. Existing .min variants are regenerated from their original.
  const preservedText=opaquePreserved.length>0,untouched={files:text,map:new Map(),skipped:{},notes:[]};
  const asset=preservedText?untouched:renameAssets(text,files.map(f=>f.rel),cross);
  if(asset.identifierEvidence)cross.analysis={...analysis,...asset.identifierEvidence};
  const r=(preservedText||cfg.enableIdentifiers===false)?{files:asset.files,map:new Map(),skipped:[],skippedDetails:{},notes:[],profile:'disabled'}:rename(asset.files,cross);
  const phpKeyMap=new Map([...r.map].filter(([key])=>(cross.privateJsonKeys||[]).includes(key)));
  for(const [p,s] of text){
    if(suffix(p)!=='.php')continue;
    const relocated=edits(s,phpAssetEdits(p,analysis.php.get(p.replaceAll('\\','/'))?.assetReads,asset.map));
    const expected=phpKeys(relocated,phpKeyMap,cross.privatePhpJsonBindings||[]),actual=r.files.get(p);
    if(expected!==actual&&JSON.stringify(phpBlocks(expected))!==JSON.stringify(phpBlocks(actual)))throw Error(`${p}: PHP block changed; build cancelled.`);
  }
  const scopedIdentifiers=cfg.enableIdentifiers===false||preservedText?[]:rewriteScopedIdentifiers(r.files,cross,r.map);
  const configuredDefinitions=enabled.javascript===false?{}:settings.compileConstants;
  const javascriptOptions=[settings.js,settings.html?.minifyJS];
  const reservedNames=javascriptOptions.flatMap(options=>[...(options?.mangle?.reserved||[]),
    ...Object.keys(options?.compress?.global_defs||{}).map(name=>name.replace(/^@/,'').split('.')[0])]);
  const incomplete=preservedText||opaqueInputs.length>0||omitted.length>0||aliases.size>0;
  const globals=projectGlobals(r.files,asset.map,cross,{enabled:cfg.enableIdentifiers!==false&&!incomplete,incomplete,
    definitions:configuredDefinitions,immutable:preservedSet,reservedNames,
    keepFunctions:javascriptOptions.some(options=>options?.keep_fnames||options?.mangle?.keep_fnames||options?.compress?.keep_fnames)});
  const conflicts=[...(globals.definitionConflicts||[])].sort();
  if(conflicts.length&&!settings.compileConstantsInherited){
    throw Error('JavaScript compile constants collide with project globals, writes or unresolved access: '+conflicts.join(', ')+'.');
  }
  const definitions=conflicts.length?Object.fromEntries(Object.entries(configuredDefinitions)
    .filter(([name])=>!globals.definitionConflicts.has(name))):configuredDefinitions;
  const sharedGlobalFiles=new Set(globals.renamed.flatMap(item=>item.files));
  scopedIdentifiers.push(...globals.renamed);
  const notes=[...r.notes,...asset.notes];if(preservedText)notes.push('Cross-file renaming disabled because preserved files have unresolved references: '+opaquePreserved.join(', ')+'.');if(omitted.length)notes.push('Explicitly omitted files passed recognized static reference checks; external or unresolved dynamic consumers are not covered.');
  if(conflicts.length)notes.push('Default JavaScript compile constants skipped for project globals, writes or unresolved access: '+conflicts.join(', ')+'.');
  if(opaqueResources.length)notes.push('Cross-file changes are limited because these copied resources may contain untracked references: '+opaqueResources.join(', ')+'.');
  const opts=minifyOptions(settings,root);
  const whitespaceRules=[];
  if(opts.html.collapseWhitespace)for(const [p,s] of r.files){
    if(suffix(p)==='.css')whitespaceRules.push(...whitespaceSelectors(s));
    if(/\.[mc]?js$/i.test(p)&&changesWhitespace(s))whitespaceRules.push([]);
  }
  if(files.some(f=>['.gz','.br'].includes(f.e)))notes.push('Precompressed resources detected. Verify Content-Encoding on the production server.');
  if(!cfg.allowTopLevelMangle)notes.push('Classic script globals are renamed only by the project analysis. Unproven names are protected from per-file mangling.');
  if(settings.css?.rebase!==false)notes.push('CSS URL rebasing disabled to preserve relative paths.');
  if(opts.js.sourceMap||opts.css.sourceMap)throw Error('Source maps are not supported in production builds.');
  releaseJavaScriptAnalysis();
  progress('Minifying project files');
  const results=new Map();
  for(const [p,s] of r.files){
    if(preservedSet.has(p)||noMinifySet.has(p)){
      if(codeExt.has(suffix(p))&&/sourceMappingURL\s*=/.test(s))throw Error(`${p}: Source map reference detected.`);
      results.set(p,s);
      continue;
    }
    const value=await minifySource(s,p,{engines,opts,enabled,analysis,definitions,whitespaceRules,notes,
      moduleFiles:globals.moduleFiles,allowTopLevelMangle:cfg.allowTopLevelMangle&&!sharedGlobalFiles.has(p),
      embeddedTopLevelMangle:cfg.allowTopLevelMangle});
    results.set(p,value);log(`${p} (${Buffer.byteLength(s)} to ${Buffer.byteLength(value)} bytes)`);
  }
  progress('Checking source integrity');
  // Verify original sources still match what we analyzed before generating any output.
  for(const f of files)await verifySnapshot(f.f,root,snapshots.get(f.rel),{checksum});
  progress('Exporting and verifying files');
  await fs.mkdir(out,{recursive:false});
  try{
    const marker=path.join(out,incompleteExport),directories=new Set([out]);
    await fs.writeFile(marker,'CrossMinify export validation is incomplete. Rebuild before deploying.\n',{flag:'wx'});
    for(const f of files){
      const source=f.rel.replaceAll('\\','/'),target=asset.map.get(source)||source,dest=path.resolve(out,target);
      if(path.isAbsolute(target)||!inside(out,dest)||dest===marker)throw Error('Invalid export path: '+target);
      await verifySnapshot(f.f,root,snapshots.get(f.rel),{full:false,checksum});
      const directory=path.dirname(dest);
      if(!directories.has(directory)){
        await fs.mkdir(directory,{recursive:true});
        directories.add(directory);
      }
      const original=aliases.has(f.rel)?undefined:text.get(f.rel);
      const transformed=aliases.has(f.rel)?results.get(aliases.get(f.rel)):results.get(f.rel);
      const write=!preservedSet.has(f.rel)&&(aliases.has(f.rel)||results.has(f.rel)&&(codeExt.has(f.e)||transformed!==original));
      if(write)await fs.writeFile(dest,transformed,'utf8');
      else await fs.copyFile(f.f,dest);
      const sourceBytes=Number(snapshots.get(f.rel).size),outputBytes=(await fs.stat(dest)).size;
      const baseline=snapshots.get(f.rel);
      // Verify copies against the original build snapshot, not against a
      // source that could have changed since analysis.
      const contentChanged=aliases.has(f.rel)?baseline.sha256!==await checksum(dest):write&&transformed!==original;
      if(!write||preservedSet.has(f.rel)){
        if(outputBytes!==sourceBytes||baseline.sha256!==await checksum(dest))throw Error(f.rel+': Copied resource integrity check failed (SHA-256 or size mismatch).');
      }
      await verifySnapshot(f.f,root,baseline,{full:false,checksum});
      entries.push({source,target,type:f.e.slice(1)||'other',sourceBytes,outputBytes,
        ...describeFile(source,target,contentChanged,preservedSet.has(f.rel))});
    }
    for(const f of files)await verifySnapshot(f.f,root,snapshots.get(f.rel),{checksum});
    await fs.rm(marker);
  }catch(error){
    try{await fs.rm(out,{recursive:true,force:true});}
    catch(cleanup){throw new AggregateError([error,cleanup],error.message+' Cleanup failed for the incomplete export at '+out+'.');}
    throw error;
  }

  const summary=summarizeFiles(entries);
  return {schemaVersion:1,features:{identifiers:cfg.enableIdentifiers!==false,fileRenaming:cfg.fileRenamingEnabled??Boolean(cfg.autoPrivateAssets||cfg.privateAssets?.length||cfg.privateDirectoryFamilies?.length),blockedByPreservedText:preservedText},layout:cfg.layout||'original',durationMs:Date.now()-started,summary,fileDetails:entries,renamed:r.map.size+scopedIdentifiers.length,scopedIdentifiers,skipped:r.skipped,skippedDetails:r.skippedDetails,globalIdentifiersPreserved:globals.preserved,profile:r.profile,notes,excluded,preserved,omitted,noMinify,keepPaths,aliases:[...aliases],files:files.length,map:Object.fromEntries(r.map),renamedFiles:summary.renamedOnly+summary.renamedAndMoved,movedFiles:summary.movedOnly+summary.renamedAndMoved,changedPaths:summary.pathChanged,fileMap:Object.fromEntries(asset.map),signatureCollisions:asset.signatureCollisions||[],skippedFiles:asset.skipped,resourceDependencies:asset.dependencies||[],dependencyIssues:asset.dependencyIssues||[],analysis:{...analysis.report,dictionaryApplied:autoDictionaryApplied&&!preservedText&&cfg.enableIdentifiers!==false}};
}
module.exports={build,collect,minifyOptions,minifySource,verifyCssUrls,excludedName,denyNames};
