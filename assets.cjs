'use strict';
const path=require('node:path').posix,postcss=require('postcss'),valueParser=require('postcss-value-parser');
const {scanMarkup,edits,finitePhpOutput,finiteMarkupValue}=require('./markup.cjs'),{parseJS,walk,syntaxIndex}=require('./script-mode.cjs');
const {finiteStringPlan,finiteStringEdits,singleUseLocalStrings,preserveMatcher}=require('./static-paths.cjs');
const {jsonScript,structuredDocument,structuredResourceURLs,socialMediaTag,socialResourceURL,relocatedSocialURL}=require('./json.cjs');
const {signatureAllocator}=require('./signatures.cjs');
const norm=p=>p.replaceAll('\\','/');
const isServerConfig=p=>/(?:^|\/)(?:\.htaccess|web\.config)$/i.test(norm(p));
function passiveServerConfig(file,source){
  if(typeof source!=='string')return false;
  if(/(?:^|\/)\.htaccess$/i.test(norm(file))){
    return source.split(/\r?\n/).every(line=>/^\s*(?:#.*|Options\s+-Indexes\s*)?$/i.test(line));
  }
  return /^\s*(?:<\?xml\s+version=(?:"1\.0"|'1\.0')(?:\s+encoding=(?:"UTF-8"|'UTF-8'))?\s*\?>\s*)?<configuration\s*(?:\/>|>\s*(?:<system\.webServer>\s*<directoryBrowse\s+enabled=(?:"false"|'false')\s*\/>\s*<\/system\.webServer>\s*)?<\/configuration>)\s*$/.test(source);
}
const allowed=new Set('.css .js .mjs .cjs .svg .png .jpg .jpeg .webp .avif .gif .ico .woff .woff2 .ttf .otf .mp4 .webm .ogv .mp3 .ogg .wav .bin .json .xml .txt .pdf'.split(' '));
const types={
  images:new Set('.svg .png .jpg .jpeg .webp .avif .gif .ico'.split(' ')),
  fonts:new Set('.woff .woff2 .ttf .otf'.split(' ')),
  video:new Set('.mp4 .webm .ogv'.split(' ')),
  audio:new Set('.mp3 .ogg .wav'.split(' ')),
  binary:new Set('.bin'.split(' ')),
  code:new Set('.css .js .mjs .cjs'.split(' ')),
  data:new Set('.json .xml .txt .pdf'.split(' '))
};
const assetType=ext=>Object.keys(types).find(k=>types[k].has(ext));
// Custom binary formats are explicit project settings, not product-specific
// extension lists. Never reclassify recognized source or metadata formats.
function normalizeBinaryExtensions(values=[]){
  if(!Array.isArray(values))throw Error('Invalid setting crossminify.assets.additionalBinaryExtensions: expected an array.');
  const reserved=new Set([...allowed,...'.html .htm .php .phtml .php3 .php4 .php5 .phar .ts .tsx .jsx .vue .svelte .astro .twig .jinja .jinja2 .mustache .hbs .erb .ejs .jsp .aspx .py .rb .pl .sh .ps1 .bat .cmd .exe .dll .so .map .gz .br .webmanifest .env .pem .key .p12 .pfx .crt .cer .ini .conf .config .yaml .yml .toml .lock'.split(' ')]);
  const result=new Set();
  for(const raw of values){
    if(typeof raw!=='string'||!/^\.[a-z][a-z0-9]{0,15}$/i.test(raw))throw Error('Invalid setting crossminify.assets.additionalBinaryExtensions: use a suffix such as .dat.');
    const ext=raw.toLowerCase();if(ext==='.bin')continue;
    if(reserved.has(ext))throw Error('Invalid setting crossminify.assets.additionalBinaryExtensions: reserved extension '+ext+'.');
    result.add(ext);
  }
  return [...result];
}
const urlAttrs=new Set(['src','href','poster','data','xlink:href','srcset','imagesrcset']);
const member=n=>n?.type==='MemberExpression'?(n.computed?n.property.value:n.property.name):undefined;
const literal=n=>n?.type==='Literal'&&typeof n.value==='string';
const locationIndependentProofs=new Set(['finite-dom-url','canonical-url','derived-media-url','finite-fetch','path-suffix-fetch','unreferenced-function']);
const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const derivedPairs=analysis=>(analysis?.report.flows||[]).flatMap(flow=>
  flow.provedUrls.flatMap(proof=>(proof.derivedPairs||[]).map(pair=>({consumer:flow.file,...pair}))));
// Match known unreserved URL characters in their literal or escaped spelling.
// The original request is passed through untouched if the URL is not mapped.
function urlPathPattern(pathname){
  return [...pathname].map(char=>char==='/'?'\\/':'(?:'+esc(char)+'|%'+
    char.charCodeAt(0).toString(16).replace(/[a-f]/g,digit=>'['+digit+digit.toUpperCase()+']')+')').join('');
}
function routedDictionaryArgument(source,argument,route,plan,map){
  const input=source.slice(argument.start,argument.end),base=source.slice(route.base.start,route.base.end);
  const use=plan.target==='.'?'':plan.target+'/';
  const prefix='/'+route.directory+'/';
  if(route.selector.finite){
    const selector=source.slice(route.selector.start,route.selector.end);
    const finite=Object.fromEntries(route.selector.finite.map(key=>[key+'.json','/'+map.get(route.directory+'/'+key+'.json')]));
    return base+'+('+JSON.stringify(finite)+')[('+selector+')+".json"]';
  }
  const renamed=plan.members.some(file=>path.basename(file)!==path.basename(map.get(file)));
  if(route.decode&&renamed){
    const table=folder=>JSON.stringify(Object.fromEntries(plan.members.map(file=>[
      folder+path.basename(file),path.basename(map.get(file),'.json')
    ])));
    const short='p.startsWith('+JSON.stringify(prefix)+')&&'+table('')+'[p.slice('+prefix.length+')]';
    const full=table(prefix)+'[p]';
    return '((s,b)=>{try{const u=new URL(s,document.baseURI);if(u.origin===document.location.origin&&u.pathname.startsWith(b+"/")){'+
      'const p=decodeURI(u.pathname.slice(b.length)),f='+(full.length<short.length?full:short)+';'+
      'if(typeof f==="string"){u.pathname=b+'+JSON.stringify('/'+use)+'+f+".json";return u.href}}}catch{}return s})('+input+','+base+')';
  }
  const names=plan.members.map(file=>urlPathPattern(path.basename(file,'.json'))).join('|');
  const pattern=urlPathPattern('/'+route.directory+'/')+'((?:'+names+')'+urlPathPattern('.json')+')';
  // Directory plans retain basenames. Capture the original escaped spelling
  // of the matched file and keep its query and fragment on the URL object.
  return `((s,b)=>{try{const u=new URL(s,document.baseURI);if(u.origin===document.location.origin&&u.pathname.startsWith(b+"/")){const m=/^${pattern}$/.exec(u.pathname.slice(b.length));if(m){u.pathname=b+${JSON.stringify('/'+use)}+m[1];return u.href}}}catch{}return s})(${input},${base})`;
}
function renameAssets(text,paths,options={}){
  const analysis=options.analysis;
  const inventory=paths.map(norm);
  const autoPhp=p=>analysis?.sources.get(norm(p))===text.get(p)?analysis?.php.get(norm(p)):undefined;
  const inferredEdges=[...(analysis?.report.edges||[]),...(options.metadataEdges||[])]
    .filter(e=>e.kind!=='dataset-url'||!(options.assetUrlAttributes||[]).includes(e.attribute));
  const inferredProtected=new Set(inferredEdges.filter(e=>e.preserve!==false).map(e=>e.target));
  const inbound=new Map();
  for(const edge of inferredEdges){
    if(!inbound.has(edge.target))inbound.set(edge.target,[]);
    inbound.get(edge.target).push(edge);
  }
  const publicStructured=new Set(inferredEdges.filter(e=>e.kind==='public-structured-data').map(e=>e.target));
  const publicSocial=new Set(inferredEdges.filter(e=>e.kind==='public-social-metadata').map(e=>e.target));
  const custom=new Set(normalizeBinaryExtensions(options.additionalBinaryExtensions||[]));
  const supported=new Set([...allowed,...custom]);
  const binaryPaths=new Set([...(options.binaryPaths||[])].map(norm));
  const isBinary=p=>binaryPaths.has(p)||types.binary.has(path.extname(p).toLowerCase())||custom.has(path.extname(p).toLowerCase());
  const canRename=p=>binaryPaths.has(p)||supported.has(path.extname(p).toLowerCase());
  const trustedPhp=preserveMatcher(options.trustedPhpTemplates||[]),isTrustedPhp=p=>path.extname(p).toLowerCase()==='.php'&&trustedPhp(p);
  const dynamicMatcher=preserveMatcher(options.dynamicAssetPaths||[]),dynamicProtected=new Set(paths.map(norm).filter(dynamicMatcher));
  // An explicit scope is a user assertion about all unresolved runtime URLs.
  // With no matching paths, retain the default global safety barriers.
  const scopedDynamic=dynamicProtected.size>0;
  const selected=new Set((options.privateAssets||[]).map(norm));
  if(options.autoPrivateAssets)for(const p of inventory)if(canRename(p))selected.add(p);
  const all=new Map(inventory.map(p=>[p.toLowerCase(),p]));
  const proposed=new Map(),skip=Object.create(null),notes=new Set(),hits=new Map(),edges=new Map();
  const dependencyIssues=new Map(),excluded=new Set((options.excludedPaths||[]).map(norm));
  const layout=options.layout||'original';if(!['original','compact','flat'].includes(layout))throw Error('Invalid project layout.');
  // Reference-bearing assets also need their outgoing URLs rebased.
  const movable=new Set([...'.css .js .mjs .svg .png .jpg .jpeg .webp .avif .gif .ico .woff .woff2 .ttf .otf .mp4 .webm .ogv .mp3 .ogg .wav .bin'.split(' '),...custom]);
  // An inferred JavaScript-only dictionary is parsed by proven readers.
  // Scalar consumers cannot resolve paths against the dictionary's own URL.
  const movableDictionaries=new Set(analysis?.dictionaryOptions?.privateNestedJsonKeys?
    analysis.dictionaryOptions.privateJsonFiles:[]);
  for(const proof of analysis?.php.values()||[])for(const read of proof.assetReads||[]){
    if(read.target&&path.extname(read.target)==='.json')movableDictionaries.add(read.target);
  }
  const occupied=new Set();
  for(const file of [...paths,...(options.excludedPaths||[])]){
    for(let p=norm(file).toLowerCase();p!=='.'&&!occupied.has(p);p=path.dirname(p))occupied.add(p);
  }
  const signatures=signatureAllocator(occupied),dirMap=new Map();
  const relocateDir=dir=>{
    if(dir==='.')return '.';
    if(!dirMap.has(dir)){
      const parent=relocateDir(path.dirname(dir));
      dirMap.set(dir,parent&&signatures.allocate(dir,'directory',name=>[path.join(parent,name)])?.[0]);
    }
    return dirMap.get(dir);
  };
  const serverConfig=[...paths,...(options.excludedPaths||[])].some(p=>isServerConfig(p)&&!passiveServerConfig(p,text.get(p)));
  const preservedFiles=options.preservedFiles||new Set();
  const indexingRules=options.indexingRules||[];
  const changesIndexing=(from,to)=>indexingRules.some(rule=>rule.test('/'+from)!==rule.test('/'+to));
  const attrs=new Set([...urlAttrs,...(options.assetUrlAttributes||[]),...(analysis?.rewriteableAssetAttributes||[])]);
  const familyPlans=new Map(),familyOf=new Map(),keptPaths=new Set([...(options.keepPaths||[]).map(norm),...dynamicProtected]);
  const enabledType=p=>{const e=path.extname(p).toLowerCase();return options.assetTypes?.[isBinary(p)?'binary':assetType(e)]!==false;};
  const familyExt=new Set([...'.png .jpg .jpeg .webp .avif .gif .ico .woff .woff2 .ttf .otf .mp4 .webm .ogv .mp3 .ogg .wav .bin'.split(' '),...custom]);
  const inferredFamilies=new Map();
  if(options.autoPrivateAssets&&layout!=='original')for(const edge of inferredEdges){
    if(!edge.familyDirectory)continue;
    const members=inferredFamilies.get(edge.familyDirectory)||new Set();
    members.add(edge.target);
    inferredFamilies.set(edge.familyDirectory,members);
  }
  const configuredFamilies=new Set((options.privateDirectoryFamilies||[]).map(norm));
  for(const raw of [...new Set([...configuredFamilies,...inferredFamilies.keys()])].sort()){
    const dir=norm(raw);const members=inventory.filter(p=>p.startsWith(dir+'/')).sort();
    const inferred=inferredFamilies.get(dir);
    const automatic=inferred?.size===members.length&&members.every(p=>inferred.has(p)&&
      !(inbound.get(p)||[]).some(edge=>edge.preserve!==false&&edge.familyDirectory!==dir));
    const permitted=automatic||layout==='compact'&&configuredFamilies.has(dir);
    if(!permitted||serverConfig||!dir.split('/').every(x=>/^[\w-]+$/.test(x))||!members.length||
      members.some(p=>path.dirname(p)!==dir||!(isBinary(p)||familyExt.has(path.extname(p).toLowerCase())||automatic&&path.extname(p)==='.json')||!/^[-\w.]+$/.test(path.basename(p))||
        familyOf.has(p)||keptPaths.has(p)||!automatic&&inferredProtected.has(p)||!enabledType(p))||
      (options.excludedPaths||[]).some(p=>norm(p)===dir||norm(p).startsWith(dir+'/'))){
      skip[dir+'/']='Directory family requires a complete private leaf directory without server configuration';continue;
    }
    const target=layout==='flat'?'.':relocateDir(dir);
    if(!target){skip[dir+'/']='No compatible directory signature';continue;}
    const renamable=automatic&&!configuredFamilies.has(dir)&&members.every(p=>path.extname(p)==='.json')&&
      inferredEdges.filter(edge=>edge.familyDirectory===dir).every(edge=>['php-json-read','path-suffix-fetch'].includes(edge.kind))&&
      [...analysis.flows.values()].every(flow=>[...flow.proofs.values()].every(proof=>
        proof.familyDirectory!==dir||proof.dictionaryRoute?.decode||proof.dictionaryRoute?.selector.finite));
    if(!renamable&&members.some(p=>occupied.has(path.join(target,path.basename(p)).toLowerCase()))){
      skip[dir+'/']='Directory family location has a filename collision';continue;
    }
    familyPlans.set(dir,{target,members,renamable,automatic:automatic&&!(layout==='compact'&&configuredFamilies.has(dir))});
    const destinations=members.map(file=>renamable?
      signatures.allocate(file,'file',name=>[path.join(target,name+'.json')])?.[0]:path.join(target,path.basename(file)));
    if(destinations.some(file=>!file)){familyPlans.delete(dir);skip[dir+'/']='No compatible dictionary signature';continue;}
    for(const [index,file] of members.entries()){
      const next=destinations[index];
      occupied.add(next.toLowerCase());proposed.set(file,next);familyOf.set(file,dir);
    }
  }
  const related=[],relatedGroups=[],sourcesByFile=new Map(),pairGroups=new Map();
  const routedArguments=new Map(),structuredResidual=new Map(),cssResidual=new Map(),scriptResidual=new Map();
  const observedPairs=derivedPairs(analysis);
  const markerSites=new Map();
  for(const [consumer,flow] of analysis?.flows||[])markerSites.set(consumer,flow.mediaMarkerTests||[]);
  const mediaMarkers=new Set(observedPairs.flatMap(pair=>pair.markers||[]));
  const singleMarker=mediaMarkers.size===1?[...mediaMarkers][0]:null;
  const markerSources=new Set(singleMarker?observedPairs.filter(pair=>('/'+pair.source).includes(singleMarker)).map(pair=>pair.source):[]);
  const compileMarker=singleMarker&&markerSources.size<=48&&observedPairs.every(({consumer,markers})=>{
    if(!markers?.includes(singleMarker))return true;
    const sites=(markerSites.get(consumer)||[]).filter(site=>site.marker===singleMarker);
    return sites.length&&sites.every(site=>site.string);
  })?singleMarker:null;
  const takenBasenames=compileMarker?new Set(paths.map(file=>path.basename(norm(file)).toLowerCase())):null;
  const mediaFallbacks=new Map();
  for(const [consumer,flow] of analysis?.flows||[])for(const proof of flow.proofs.values()){
    for(const {target,markers} of proof.mediaFallbacks||[]){
      if(!mediaFallbacks.has(target))mediaFallbacks.set(target,{consumers:new Set(),markers:new Set()});
      const item=mediaFallbacks.get(target);
      item.consumers.add(consumer);
      for(const marker of markers)item.markers.add(marker);
    }
  }
  for(const pair of observedPairs){
    if(!pairGroups.has(pair.source))pairGroups.set(pair.source,[]);
    pairGroups.get(pair.source).push(pair);
    for(const file of [pair.source,pair.target]){
      if(!sourcesByFile.has(file))sourcesByFile.set(file,new Set());
      sourcesByFile.get(file).add(pair.source);
    }
  }
  if(!serverConfig)for(const source of [...pairGroups.keys()].sort()){
    const group=pairGroups.get(source);
    const targets=[...new Set(group.map(pair=>pair.target))].sort(),members=[source,...targets];
    const consumers=new Set(group.map(pair=>pair.consumer)),sourceDir=path.dirname(source);
    if(targets.includes(source)||!/\.(?:png|jpe?g|webp|avif|gif|mp4|webm|ogv|mp3|ogg|wav)$/i.test(path.extname(source)))continue;
    if(targets.some(file=>!isBinary(file)||path.relative(sourceDir,path.dirname(file)).startsWith('..')))continue;
    const originalStem=path.basename(source,path.extname(source)),tails=new Map(),used=new Set();
    for(const file of members){
      const base=path.basename(file).slice(originalStem.length);
      let suffix=base;
      if(layout==='flat'){
        let discriminator=1;
        const extensionChain=base.replace(/^-[A-Za-z0-9]+/,'');
        while(used.has(suffix.toLowerCase()))suffix='-'+(discriminator++).toString(36)+extensionChain;
        used.add(suffix.toLowerCase());
      }
      tails.set(file,suffix);
    }
    if(members.some(file=>sourcesByFile.get(file).size!==1||!selected.has(file)||familyOf.has(file)||keptPaths.has(file)||!enabledType(file)||
      !file.split('/').every(part=>/^[A-Za-z0-9_][\w.-]*$/.test(part))||/\.min\./i.test(file)||
      ['.br','.gz'].some(suffix=>all.has(file.toLowerCase()+suffix))||
      all.has(file.replace(/(\.[^.]+)$/i,'.min$1').toLowerCase())||
      (inbound.get(file)||[]).some(edge=>edge.preserve!==false&&
        !(edge.kind==='derived-media-url'&&consumers.has(edge.from)))))continue;
    const dir=layout==='flat'?'.':layout==='compact'?relocateDir(sourceDir):sourceDir;
    if(!dir)continue;
    const markers=[...new Set(group.flatMap(pair=>pair.markers||[]))];
    const rewrittenMarker=compileMarker&&markers.includes(compileMarker)&&markerSources.has(source)?compileMarker:null;
    const markerSuffix=markers.filter(marker=>marker!==rewrittenMarker&&('/'+source).includes(marker)).join('_');
    if(markerSuffix.length>64)continue;
    const destinations=signatures.allocate(source,'media-group',name=>{
      const stem=name+(markerSuffix&&!/^[_-]/.test(markerSuffix)?'_':'')+markerSuffix;
      return members.map(file=>path.join(dir,layout==='flat'?'.':path.relative(sourceDir,path.dirname(file)),stem+tails.get(file)));
    },files=>!markers.some(marker=>marker!==rewrittenMarker&&('/'+source).includes(marker)!==('/'+files[0]).includes(marker)),
    file=>rewrittenMarker&&takenBasenames.has(path.basename(file).toLowerCase()));
    if(!destinations)continue;
    for(const [i,file] of members.entries()){
      proposed.set(file,destinations[i]);
      occupied.add(destinations[i].toLowerCase());
      familyOf.set(file,source);
    }
    for(const pair of group){
      const value='/$1'+tails.get(pair.target);
      related.push({...pair,flatReplacement:value===pair.replacement.value?null:{...pair.replacement,value}});
    }
    relatedGroups.push({source,members,marker:rewrittenMarker,consumers});
  }
  for(const p of [...selected].sort()){if(familyOf.has(p))continue;if(!enabledType(p)){skip[p]='Asset category path preserved by settings';continue;}if(publicStructured.has(p)){skip[p]='Asset has a public URL in structured data';continue;}if(publicSocial.has(p)){skip[p]='Asset has an unproven social metadata URL';continue;}if(keptPaths.has(p)||inferredProtected.has(p)){skip[p]=inferredProtected.has(p)?'Path protected by project dependency analysis':dynamicProtected.has(p)?'Path protected by explicit dynamic URL scope':'Path explicitly preserved';continue;}const e=path.extname(p).toLowerCase();if(!all.has(p.toLowerCase())||all.get(p.toLowerCase())!==p||!canRename(p)||!p.split('/').every(x=>/^[\w.-]+$/.test(x)&&x!=='.'&&x!=='..')||p.split('/').some(x=>x.startsWith('.'))||/^(?:robots\.txt|sitemap\.xml|manifest\.json)$/i.test(path.basename(p))||/\.min\./i.test(p)||all.has(p.toLowerCase()+'.gz')||all.has(p.toLowerCase()+'.br')||all.has(p.replace(/(\.[^.]+)$/i,'.min$1').toLowerCase())){skip[p]='Unsupported, missing, public or paired file';continue;}
    if(layout!=='original'&&(!isBinary(p)&&!movable.has(e)&&!movableDictionaries.has(p)||serverConfig)){skip[p]='Relocation is limited to supported assets without local server configuration';continue;}
    const dir=layout==='flat'?'.':layout==='compact'?relocateDir(path.dirname(p)):path.dirname(p);
    const next=dir&&signatures.allocate(p,'file',name=>[path.join(dir,name+e)])?.[0];
    if(!next){skip[p]='No compatible file signature';continue;}
    proposed.set(p,next);
  }
  if(options.autoPrivateAssets&&serverConfig){for(const p of proposed.keys())skip[p]='Automatic asset selection is disabled by local server configuration';return {files:new Map(text),map:new Map(),skipped:skip,notes:['Automatic asset renaming disabled because local server configuration may define public paths.'],dependencies:[]};}
  if(!options.auditOnly&&options.opaqueInputs?.length&&!options.assumeClosedWorld){for(const p of proposed.keys())skip[p]='Excluded executable or template inputs';return {files:new Map(text),map:new Map(),skipped:skip,notes:[options.opaqueResources?.length?'Asset renaming disabled because copied resources may contain untracked references.':'Asset renaming disabled because executable/template files were excluded.']};}
  if(!proposed.size&&!options.auditOnly&&!options.recordDependencies)return {files:new Map(text),map:new Map(),skipped:skip,notes:[],dependencies:[]};
  const pathsByName=new Set(inventory);
  const candidateStems=new Set([...proposed.keys()].map(file=>path.basename(file,path.extname(file)).toLowerCase()));
  // Unknown consumers still veto the whole plan. A proven relocation-only
  // failure, however, must not veto an unrelated candidate.
  const globalBlocks=new Set(),localBlocks=new Map(),scriptBlocks=new Set();
  const block=msg=>{globalBlocks.add(msg);notes.add(msg);};
  const blockMove=(p,msg)=>{const key=norm(p);if(!localBlocks.has(key))localBlocks.set(key,new Set());localBlocks.get(key).add(msg);notes.add(msg);};
  const blockDynamic=(p,msg,node)=>{const proof=node&&analysis?.flows.get(norm(p))?.proofs.get(require('./flow.cjs').nodeKey(node));if(proof){notes.add(msg+' (bounded project flow: '+proof.kind+')');if(proposed.has(norm(p)))blockMove(p,msg+'; preserve the consumer location');return;}if(!scopedDynamic){block(msg);return;}notes.add(msg+' (explicit dynamic URL scope)');if(proposed.has(norm(p)))blockMove(p,msg+'; preserve the consumer location');};
  const blockScripts=msg=>{scriptBlocks.add(msg);notes.add(msg);};
  const familyHits=new Set();
  const movingScripts=layout!=='original'&&[...proposed.keys()].some(p=>['.js','.mjs'].includes(path.extname(p).toLowerCase()));
  function structuredUrls(body,file){
    for(const {target,reference} of structuredResourceURLs(structuredDocument(body),pathsByName).targets){
      edges.set(JSON.stringify([file,target,reference]),{from:norm(file),target,reference,kind:'public-structured-data'});
      blockMove(target,file+': public URL in structured data');
    }
  }
  function rewriteStructuredURLs(body,file,offset,map,audit){
    if(!analysis){
      if(audit)structuredUrls(body,file);
      return body;
    }
    const block=analysis.structuredData?.get(norm(file))?.get(offset);
    if(block?.body!==body)return body;
    const changes=[],hit=[];
    for(const {target,reference,field} of block.targets){
      if(!field||!map.has(target))continue;
      const location=/^((?:(?:https?:)?\/\/[^/?#]+)?)(\/[^?#]*)([\s\S]*)$/i.exec(reference);
      if(!location){
        if(audit)blockMove(target,file+': structured URL has an unsupported spelling');
        continue;
      }
      const next=location[1]+block.site.prefix+'/'+map.get(target)+location[3];
      changes.push([field.offset,field.offset+field.length,JSON.stringify(next)]);
      hit.push(target);
    }
    let output=body;
    try{
      if(changes.length)output=block.template.restore(edits(block.template.text,changes));
      if(audit&&(block.external.length||block.mediaKeys.length)){
        const irrelevant=[...block.external,...block.mediaKeys].map(({offset,length})=>[offset,offset+length,'""']);
        structuredResidual.set(JSON.stringify([file,output]),block.template.restore(edits(block.template.text,[...changes,...irrelevant])));
      }
    }catch{
      if(audit)for(const target of hit)blockMove(target,file+': structured URL rewrite could not be verified');
      return body;
    }
    if(audit)for(const target of hit)hits.set(target,(hits.get(target)||0)+1);
    return output;
  }
  function url(v,p,map,audit,relativeOnly=false,document){if(typeof v!=='string'||!v||/^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(v))return v;if(/[\s%&\\{}<>'"]/.test(v)){if(audit&&map.has(norm(p)))block(p+': unsupported outgoing URL syntax');return v;}if(relativeOnly&&!/^(?:\.\.?\/|\/)/.test(v)){if(audit&&map.has(norm(p)))block(p+': unsupported module specifier');return v;}
    const m=/^([^?#]*)([?#].*)?$/.exec(v);if(!m||!m[1])return v;const from=norm(p),base=document||from,root=m[1].startsWith('/');const full=root?path.normalize(m[1].slice(1)):path.normalize(path.join(path.dirname(base),m[1]));if(full.startsWith('../')){if(audit&&map.has(base)&&!root&&(serverConfig||path.dirname(map.get(base))!==path.dirname(base))){if(serverConfig)block(p+': relative path outside project');else blockMove(p,p+': relative path outside project');}return v;}
    if(audit&&pathsByName.has(full)){const key=JSON.stringify([from,full,v]);edges.set(key,{from,target:full,reference:v});}
    else if(audit&&options.recordDependencies&&(relativeOnly||supported.has(path.extname(full).toLowerCase()))){
      const actual=all.get(full.toLowerCase());
      const kind=actual?'case-mismatch':excluded.has(full)?'excluded-input':'missing-input';
      dependencyIssues.set(JSON.stringify([from,full,v]),{origin:'source',kind,from,target:full,reference:v,...(actual?{actual}:{})});
    }
    if(audit&&map.has(base)&&!root&&!pathsByName.has(full)&&(serverConfig||path.dirname(map.get(base))!==path.dirname(base))){if(serverConfig)block(p+': unresolved outgoing relative path');else blockMove(p,p+': unresolved outgoing relative path');}
    const newFrom=map.get(base)||base;if(!map.has(full)&&path.dirname(newFrom)===path.dirname(base))return v;
    if(audit&&map.has(full))hits.set(full,(hits.get(full)||0)+1);const target=map.get(full)||full,r=root?'/'+target:path.relative(path.dirname(newFrom),target);return (!root&&(relativeOnly||v.startsWith('./'))&&!r.startsWith('.')?'./':'')+r+(m[2]||'');}
  function srcset(v,p,map,audit){if(/data:|[<>%{}]/i.test(v))return v;return v.split(',').map(part=>part.replace(/^(\s*)(\S+)/,(_,s,u)=>s+url(u,p,map,audit))).join(',');}
  function css(s,p,map,audit){const a=postcss.parse(s,{from:p,map:false});function rewrite(v,imp=false){const parsed=valueParser(v);parsed.walk(n=>{if(n.type==='function'&&n.value.toLowerCase()==='url'){const x=n.nodes.filter(t=>t.type!=='space'&&t.type!=='comment');if(x.length===1&&['word','string'].includes(x[0].type))x[0].value=url(x[0].value,p,map,audit);else if(audit&&map.has(norm(p)))block(p+': unresolved CSS URL');return false;}});if(imp){const n=parsed.nodes.find(t=>t.type!=='space'&&t.type!=='comment');if(n?.type==='string')n.value=url(n.value,p,map,audit);else if(!(n?.type==='function'&&n.value.toLowerCase()==='url')&&audit&&map.has(norm(p)))block(p+': unsupported CSS import');}return parsed.toString();}
    if(audit&&map.has(norm(p))&&layout!=='original')a.walkDecls(n=>{if(/(?:image-set|src|image)\s*\(/i.test(n.value))block(p+': unsupported CSS resource function');});
    a.walkDecls(n=>n.value=rewrite(n.value));a.walkAtRules('import',n=>n.params=rewrite(n.params,true));
    const output=a.toString();
    if(audit&&proposed.size){
      a.walkComments(node=>node.remove());
      const selector=require('postcss-selector-parser')();
      a.walkRules(rule=>{
        if(![...rule.selector.matchAll(/[.#]([\w-]+)/g)].some(match=>candidateStems.has(match[1].toLowerCase())))return;
        try{
          const parsed=selector.astSync(rule.selector);
          parsed.walkIds(node=>{node.value='';});
          parsed.walkClasses(node=>{node.value='';});
          rule.selector=parsed.toString();
        }catch{}
      });
      cssResidual.set(JSON.stringify([p,output]),a.toString());
    }
    return output;
  }
  function js(s,p,map,audit){const ast=parseJS(s),changes=[];
    if(compileMarker&&markerSites.get(norm(p))?.length){
      const byExtension=new Map();
      for(const group of relatedGroups)if(group.marker===compileMarker&&group.consumers.has(norm(p))&&map.has(group.source)){
        const file=map.get(group.source),extension=path.extname(file);
        if(!byExtension.has(extension))byExtension.set(extension,[]);
        byExtension.get(extension).push(esc(path.basename(file,extension)));
      }
      if(byExtension.size){
        // The existing substring also applies to the deployment prefix and
        // query. Add only known output basenames in the URL pathname.
        const alternatives=[...byExtension].map(([extension,names])=>
          (names.length===1?names[0]:'(?:'+names.join('|')+')')+esc(extension));
        const match=alternatives.length===1?alternatives[0]:'(?:'+alternatives.join('|')+')';
        const pattern='/'+esc(compileMarker)+'|^[\\w+.-]+:\\/\\/[^?#]*\\/'+match+'(?:[?#]|$)/';
        for(const site of markerSites.get(norm(p)))if(site.marker===compileMarker){
          changes.push([site.start,site.end,pattern+'.test('+s.slice(site.inputStart,site.inputEnd)+')']);
        }
      }
    }
    const rewrittenCompanions=new Set();
    if(layout==='flat')for(const {consumer,source,target,flatReplacement} of related){
      if(consumer===norm(p)&&flatReplacement&&map.has(source)&&map.has(target)){
        const {start,end,value}=flatReplacement;
        if(!rewrittenCompanions.has(start)){
          rewrittenCompanions.add(start);
          changes.push([start,end,JSON.stringify(value)]);
        }
      }
    }
    const relocating=audit&&layout!=='original'&&map.has(norm(p))&&['.js','.mjs'].includes(path.extname(p).toLowerCase());
    const index=syntaxIndex(ast),{parents,nodes}=index,bindings=singleUseLocalStrings(ast,walk,index);
    let fetchAmbiguous=false,urlAmbiguous=false,requireAmbiguous=false;
    for(let i=0;i<nodes.length;i++){
      const n=nodes[i],parent=index.ancestors[i];
      if(n.type!=='Identifier')continue;
      if(n.name==='fetch'&&!(parent?.type==='CallExpression'&&parent.callee===n))fetchAmbiguous=true;
      if(n.name==='URL'&&!(parent?.type==='NewExpression'&&parent.callee===n))urlAmbiguous=true;
      if(n.name==='require'&&!(parent?.type==='CallExpression'&&parent.callee===n))requireAmbiguous=true;
    }
    const familyExpression=(n,proof)=>{
      const expr=bindings.get(n)?.node||n;let prefix,suffix,node;
      if(expr?.type==='TemplateLiteral'&&expr.expressions.length===1){prefix=expr.quasis[0].value.cooked;suffix=expr.quasis[1].value.cooked;node=expr.quasis[0];}
      else if(expr?.type==='BinaryExpression'&&expr.operator==='+'&&expr.left?.type==='BinaryExpression'&&expr.left.operator==='+'&&literal(expr.left.left)&&literal(expr.right)){prefix=expr.left.left.value;suffix=expr.right.value;node=expr.left.left;}
      if(typeof prefix!=='string'||typeof suffix!=='string'||!/^\.[a-z0-9]+$/i.test(suffix))return false;
      for(const [dir,plan] of familyPlans){if(prefix!=='/'+dir+'/'||!plan.members.some(p=>p.endsWith(suffix)))continue;
        if(plan.automatic&&proof?.familyDirectory!==dir)return false;
        if(!plan.members.every(p=>map.has(p)))return true;
        if(audit)familyHits.add(dir);
        const replacement=plan.target==='.'?'/':'/'+plan.target+'/';
        changes.push([node.start,node.end,node.type==='TemplateElement'?replacement:JSON.stringify(replacement)]);
        return true;
      }
      return false;
    };
    const resolvedUrls=n=>finiteStringPlan(n,bindings,12,64);
    const replace=(n,relative=true,document,known=resolvedUrls(n))=>{
      if(!known){if(audit)block(p+': dynamic module/URL expression');return;}
      changes.push(...finiteStringEdits(known,original=>url(original,p,map,audit,relative,document)));
    };
    // Root-relative URL values are independent of the script's directory.
    // Only direct, recognizable DOM lookups are eligible for these rewrites.
    // Other object properties and unknown branches retain the existing guards.
    const documentAmbiguous=nodes.some((n,i)=>{
      if(n.type!=='Identifier'||n.name!=='document')return false;
      const parent=index.ancestors[i],call=parents.get(parent);
      return !(parent?.type==='MemberExpression'&&parent.object===n)||
        ['querySelector','getElementById'].includes(member(parent))&&!(call?.type==='CallExpression'&&call.callee===parent);
    });
    const flow=analysis?.flows.get(norm(p));
    const currentScriptBases=new Map(),approvedCurrentScript=new Set();
    if(flow?.closed&&!serverConfig&&!urlAmbiguous&&!documentAmbiguous){
      walk(ast,node=>{
        const [relative,address]=node.arguments||[],current=address?.object;
        if(node.type!=='NewExpression'||node.callee.type!=='Identifier'||node.callee.name!=='URL'||
          node.arguments.length!==2||!literal(relative)||!/^(?:\.\.?\/)+$/.test(relative.value)||
          address?.computed||member(address)!=='src'||current?.computed||member(current)!=='currentScript'||
          current.object?.type!=='Identifier'||current.object.name!=='document')return;
        const directory=path.normalize(path.join(path.dirname(norm(p)),relative.value)).replace(/\/$/,'');
        if(directory==='..'||directory.startsWith('../'))return;
        currentScriptBases.set(node,{relative,directory});
        approvedCurrentScript.add(current.property);
      });
      if([...parents.keys()].some(node=>(node.type==='Identifier'&&node.name==='currentScript'||
        literal(node)&&node.value==='currentScript')&&!approvedCurrentScript.has(node))){
        currentScriptBases.clear();
        approvedCurrentScript.clear();
      }
    }
    const blockScriptDynamic=(message,node)=>{
      const proof=flow?.proofs.get(require('./flow.cjs').nodeKey(node));
      if(currentScriptBases.size&&proof&&locationIndependentProofs.has(proof.kind)&&
        (proof.kind!=='path-suffix-fetch'||proof.localOnly))return;
      blockDynamic(p,message,node);
    };
    const directDOM=n=>!documentAmbiguous&&n?.type==='CallExpression'&&n.callee.type==='MemberExpression'&&n.callee.object?.type==='Identifier'&&n.callee.object.name==='document'&&['querySelector','getElementById'].includes(member(n.callee))&&literal(n.arguments[0]);
    const rewriteAbsolute=n=>{const known=resolvedUrls(n);if(!known?.values.every(v=>v.startsWith('/')&&!v.startsWith('//')&&!/[\\%&{}<>\s'"]/.test(v)))return false;replace(n,false,undefined,known);return true;};
    const simpleUrlAttrs=new Set(['src','href','poster','data','xlink:href']);
    walk(ast,n=>{
      if(audit&&movingScripts){
        if(n.type==='Identifier'&&!approvedCurrentScript.has(n)&&['currentScript','scripts','importScripts','serviceWorker','Worker','SharedWorker','eval','Function'].includes(n.name))blockScripts(p+': potentially observable script location');
        const parent=parents.get(n);
        const dormantCreation=currentScriptBases.size&&literal(n)&&n.value==='script'&&parent?.type==='CallExpression'&&
          parent.arguments[0]===n&&member(parent.callee)==='createElement'&&parent.callee.object?.name==='document';
        if(literal(n)&&!dormantCreation&&/(?:^|[^a-z])(?:script|currentScript|importScripts|serviceWorker)(?:$|[^a-z])/i.test(n.value))blockScripts(p+': possible script discovery or location inspection');
        if(n.type==='TemplateElement'&&/(?:^|[^a-z])(?:script|currentScript|importScripts|serviceWorker)(?:$|[^a-z])/i.test(n.value.cooked??n.value.raw))blockScripts(p+': possible script discovery or location inspection');
      }
      if(relocating&&n.type==='MetaProperty'&&n.meta?.name==='import'){const parent=parents.get(n),call=parents.get(parent);if(!(parent?.type==='MemberExpression'&&member(parent)==='url'&&call?.type==='NewExpression'&&call.callee?.type==='Identifier'&&call.callee.name==='URL'&&call.arguments[1]===parent))blockMove(p,p+': unsupported import.meta usage');}
      if(relocating&&n.type==='Identifier'&&['eval','Function','Worker','SharedWorker','require','__dirname','__filename'].includes(n.name))blockMove(p,p+': potentially location-dependent execution');
      if(['ImportDeclaration','ExportNamedDeclaration','ExportAllDeclaration'].includes(n.type)&&n.source)replace(n.source);if(n.type==='ImportExpression')replace(n.source);if(n.type==='NewExpression'&&n.callee.type==='Identifier'&&n.callee.name==='URL'){
        const current=currentScriptBases.get(n),base=n.arguments[1];
        if(current&&map.has(norm(p))){
          const nextDir=path.dirname(map.get(norm(p)));
          if(nextDir!==path.dirname(norm(p))){
            const relative=path.relative(nextDir,current.directory);
            const reference=relative.startsWith('..')?relative+'/':relative?'./'+relative+'/':'./';
            changes.push([current.relative.start,current.relative.end,JSON.stringify(reference)]);
          }
        }else if(base?.type==='MemberExpression'&&base.object?.type==='MetaProperty'&&base.object.meta.name==='import'&&member(base)==='url'){
          if(urlAmbiguous){if(audit)block(p+': ambiguous URL constructor');}else replace(n.arguments[0],false);
        }else if(!literal(n.arguments[0])&&audit)blockScriptDynamic(p+': dynamic URL constructor',n);
      }
      if(n.type==='CallExpression'&&((n.callee.type==='Identifier'&&['fetch','require'].includes(n.callee.name))||['fetch','open','setAttribute'].includes(member(n.callee)))){const m=member(n.callee)||n.callee.name;if(m==='require'){if(requireAmbiguous){if(audit)block(p+': ambiguous require binding');}else replace(n.arguments[0]);}else if(m==='setAttribute'){if(!literal(n.arguments[0])){if(audit)blockDynamic(p,p+': dynamic URL attribute',n);}else if(attrs.has(n.arguments[0].value)){if(directDOM(n.callee.object)&&simpleUrlAttrs.has(n.arguments[0].value)&&rewriteAbsolute(n.arguments[1])){}else if(!literal(n.arguments[1])&&audit)blockDynamic(p,p+': dynamic URL attribute',n);}}else if(m==='fetch'){
        const builtin=n.callee.type==='Identifier'&&!fetchAmbiguous;
        const proof=builtin&&!serverConfig?analysis?.flows.get(norm(p))?.proofs.get(require('./flow.cjs').nodeKey(n)):null;
        const argument=n.arguments[0],value=proof?.staticArgument;
        const route=proof?.dictionaryRoute,plan=route&&familyPlans.get(route.directory);
        if(plan&&route.targets.length===plan.members.length&&plan.members.every(file=>route.targets.includes(file)&&map.has(file))){
          const output=routedDictionaryArgument(s,argument,route,plan,map);
          changes.push([argument.start,argument.end,output]);
          const entries=routedArguments.get(norm(p))||[];
          entries.push({output,targets:[...route.selected.map(file=>map.get(file)),...route.fallbackTargets]});
          routedArguments.set(norm(p),entries);
          if(audit)familyHits.add(route.directory);
          return;
        }
        const known=resolvedUrls(argument)??(typeof value==='string'?{leaves:[{target:argument,value}],values:[value]}:null);
        if(!known){
          if(!(builtin&&familyExpression(n.arguments[0],proof))&&audit)blockScriptDynamic(p+': dynamic fetch',n);
        }else if(builtin&&proof?.kind==='finite-fetch'&&proof.document){
          replace(n.arguments[0],false,proof.document,known);
        }else if(builtin&&known.values.every(value=>value.startsWith('/')&&!value.startsWith('//'))){
          replace(n.arguments[0],false,undefined,known);
        }else if(!literal(n.arguments[0])&&audit)blockScriptDynamic(p+': unresolved document-relative fetch',n);
      }}
      if(n.type==='AssignmentExpression'&&n.left.type==='MemberExpression'&&attrs.has(member(n.left))){if(n.operator==='='&&directDOM(n.left.object)&&simpleUrlAttrs.has(member(n.left))&&rewriteAbsolute(n.right)){}else if(!literal(n.right)&&audit)blockScriptDynamic(p+': dynamic URL assignment',n);}});
    const output=edits(s,changes);
    if(audit&&flow?.domBindings?.size&&analysis.sources.get(norm(p))===s){
      const visible=[];
      let counter=0;
      for(const [name,spans] of flow.domBindings)if(candidateStems.has(name.toLowerCase())){
        const placeholder=' crossminifyDomBinding'+(counter++)+' ';
        for(const [start,end] of spans)if(!changes.some(edit=>start<edit[1]&&edit[0]<end)){
          visible.push([start,end,placeholder]);
        }
      }
      if(visible.length)scriptResidual.set(p,edits(s,[...changes,...visible]));
    }
    return output;
  }
  // Finite PHP URL values cannot be rewritten inside PHP instructions.
  // Record their edges and protect only the resolved original targets.
  function auditFiniteUrl(a,p){
    if(!a.quote||a.name.endsWith('srcset'))return false;
    const values=finiteMarkupValue(a.value);
    if(!values||!values.every(v=>v===''||/^\/?(?!\/)[A-Za-z0-9_.-][A-Za-z0-9_./-]*(?:[?#][A-Za-z0-9_.?=/-]*)?$/.test(v)))return false;
    for(const v of values){
      if(!v)continue;
      url(v,p,new Map(),true);
      const bare=v.split(/[?#]/,1)[0],full=bare.startsWith('/')?path.normalize(bare.slice(1)):path.normalize(path.join(path.dirname(norm(p)),bare));
      if(proposed.has(full))blockMove(full,p+': finite PHP URL preserves the original resource path');
    }
    return true;
  }
  function html(s,p,map,audit){
    const changes=[],svg=/\.svg$/i.test(p),from=norm(p);
    const reads=autoPhp(p)?.assetReads;
    if(reads?.length){
      const readEdits=require('./analysis.cjs').phpAssetEdits(p,reads,map);
      const rewritten=new Set(readEdits.map(([start])=>start));
      changes.push(...readEdits);
      if(audit)for(const {target,targets,start} of reads)for(const file of targets||[target])if(map.has(file)){
        if(rewritten.has(start))hits.set(file,(hits.get(file)||0)+1);
        else blockMove(file,p+': PHP asset read requires a compatible destination');
      }
    }
    const movingSvg=audit&&svg&&layout!=='original'&&map.has(from);
    if(movingSvg&&/<(?:!doctype|\?xml-stylesheet)\b/i.test(s))blockMove(p,p+': SVG has an external processing context');
    scanMarkup(s,t=>{
      const record=analysis?.socialData?.get(from)?.get(t.start);
      // The reference is authorized only at its original, proven source span.
      const social=record&&t.attrs.some(a=>a.valueStart===record.content.valueStart&&a.value===record.reference)?
        record:socialResourceURL(t,pathsByName);
      if(audit&&!options.assumeClosedWorld&&socialMediaTag(t)&&(t.dynamic||
        t.attrs.some(a=>a.name==='content'&&/<\?|[{}]/.test(a.value||'')))){
        block(p+': unresolved dynamic social media URL');
      }
      if(social?.target){
        if(audit){
          edges.set(JSON.stringify([from,social.target,social.reference]),{from,target:social.target,reference:social.reference});
          if(!social.rewritable)blockMove(social.target,p+': unproven social metadata URL');
        }
        if(social.rewritable&&map.has(social.target)){
          const value=relocatedSocialURL(social,map.get(social.target));
          changes.push([social.content.valueStart,social.content.valueEnd,value]);
          if(audit)hits.set(social.target,(hits.get(social.target)||0)+1);
        }
      }
      if(movingSvg&&(['script','foreignobject','animate','animatetransform','animatemotion','set'].includes(t.name)||
        t.attrs.some(a=>a.name==='xml:base'||a.name==='style'||a.name.startsWith('on')||
          a.value&&/url\s*\(/i.test(a.value)&&!/^(?:\s*url\(\s*#[A-Za-z_][\w-]*\s*\)\s*)$/i.test(a.value)))){
        blockMove(p,p+': SVG has unsupported location-dependent markup');
      }
      if(t.name==='base'&&audit)block(p+': HTML base URL');if(audit&&(options.autoPrivateAssets||familyPlans.size||movingScripts)&&t.name==='script'&&t.attrs.some(a=>a.name==='src'&&/^(?:[a-z][\w+.-]*:|\/\/)/i.test(a.value||'')))block(p+': external script may reference internal assets');if(audit&&layout!=='original'&&t.name==='script'&&t.attrs.some(a=>a.name==='type'&&a.value?.toLowerCase()==='importmap'))block(p+': import map may depend on module locations');if(audit&&layout!=='original'&&t.attrs.some(a=>a.name==='style'||/^on/.test(a.name)))block(p+': unresolved inline attribute paths');if(t.dynamic&&audit&&!options.assumeClosedWorld){if(autoPhp(p)?.pathSafe&&t.dynamicPhp&&!t.dynamicOther){}else if(isTrustedPhp(p)&&t.dynamicPhp&&!t.dynamicOther)blockDynamic(p,p+': dynamic PHP markup');else block(p+': dynamic markup');}for(const a of t.attrs){if(!attrs.has(a.name)||a.value==null||a.valueStart===social?.content.valueStart)continue;if(/[<>{}%]/.test(a.value)){if(audit&&!auditFiniteUrl(a,p)&&!options.assumeClosedWorld){if(autoPhp(p)?.safeUrls.has(a.value)){}else if(isTrustedPhp(p)&&a.value.includes('<?'))blockDynamic(p,p+': dynamic PHP URL markup');else block(p+': dynamic URL markup');}continue;}const v=a.name.endsWith('srcset')?srcset(a.value,p,map,audit):url(a.value,p,map,audit);if(v!==a.value)changes.push([a.valueStart,a.valueEnd,v]);}},(kind,body,t,offset)=>{if(kind==='php'&&audit&&!options.assumeClosedWorld&&finitePhpOutput(body)===null){if(autoPhp(p)?.pathSafe){}else if(isTrustedPhp(p))blockDynamic(p,p+': opaque PHP paths');else block(p+': opaque PHP paths');}if(kind==='script'&&jsonScript(t)){const value=rewriteStructuredURLs(body,p,offset,map,audit);if(value!==body)changes.push([offset,offset+body.length,value]);}if(kind==='style'){const v=css(body,p,map,audit);if(v!==body)changes.push([offset,offset+body.length,v]);}if(kind==='script'&&body.trim()&&!t.attrs.some(a=>a.name==='src')&&(!t.attrs.some(a=>a.name==='type')||t.attrs.some(a=>a.name==='type'&&/^(?:module|text\/javascript|application\/javascript)$/i.test(a.value||'')))){try{const v=js(body,p,map,audit);if(v!==body)changes.push([offset,offset+body.length,v]);}catch{if(audit)block(p+': unsupported inline script');}}});return edits(s,changes);}
  function transform(map,audit){routedArguments.clear();return new Map([...text].map(([p,s])=>{const e=path.extname(p).toLowerCase();return [p,preservedFiles.has(p)?s:e==='.css'?css(s,p,map,audit):['.html','.htm','.php','.svg'].includes(e)?html(s,p,map,audit):['.js','.mjs','.cjs'].includes(e)?js(s,p,map,audit):s];}));}
  for(const e of inferredEdges){const reference=e.reference||e.target;edges.set(JSON.stringify([e.from,e.target,reference]),{from:e.from,target:e.target,reference});}
  const trial=transform(proposed,true),map=new Map();
  // Audits without candidates need the dependency scan, but cannot reject or
  // rewrite a filename. This also applies to the verification rescan.
  if(!proposed.size)return {files:trial,map,skipped:skip,notes:[...notes],dependencies:[...edges.values()],dependencyIssues:[...dependencyIssues.values()]};
  // Audit cooked JavaScript strings as well as raw text: escaped characters can
  // hide a reference from a lexical search (including template literals).
  const residualText=[...(options.preservedReferences||[])];
  const privateDictionaries=new Set(analysis?.dictionaryOptions?.privateJsonFiles||[]);
  const domCommands=new Set(['blur','close','focus','load','pause','play','showModal']);
  function collectJS(s,changes,offset=0,flow){
    const ast=parseJS(s);
    for(const [start,end] of ast.commentSpans)if(!/^\/[/\*][@#]/.test(s.slice(start,end))){
      changes.push([offset+start,offset+end,' ']);
    }
    walk(ast,(node,parent)=>{
      if(flow?.closed&&literal(node)&&typeof node.value==='string'&&/^[a-z][A-Za-z]*$/.test(node.value)&&
        parent?.type==='CallExpression'&&['addEventListener','removeEventListener'].includes(member(parent.callee))&&
        parent.arguments[0]===node){
        changes.push([offset+node.start,offset+node.end,'""']);return;
      }
      if(literal(node))residualText.push(node.value);
      if(node.type==='TemplateElement')residualText.push(node.value.cooked??node.value.raw);
      // The named member in a style declaration access is syntax. Keep
      // computed keys, standalone style values and all string occurrences.
      if(node.type==='MemberExpression'&&!node.computed&&node.property.name==='style'&&
        (parent?.type==='MemberExpression'&&parent.object===node&&!parent.computed||
          parent?.type==='CallExpression'&&isObjectAssign(parent.callee)&&parent.arguments[0]===node)){
        changes.push([offset+node.property.start,offset+node.property.end,'']);
      }
      if(flow?.closed&&node.type==='MemberExpression'&&!node.computed&&domCommands.has(node.property.name)&&
        parent?.type==='CallExpression'&&parent.callee===node&&parent.arguments.length===0){
        changes.push([offset+node.property.start,offset+node.property.end,'']);
      }
    });
  }
  function isObjectAssign(node){return member(node)==='assign'&&node.object?.type==='Identifier'&&node.object.name==='Object';}
  for(const [p,s] of trial){
    const e=path.extname(p).toLowerCase(),changes=[];
    if(privateDictionaries.has(norm(p))){
      // The dictionary proof identifies lexical readers. Keep filenames,
      // URL expressions and bare names as evidence, without interpreting a
      // whole prose value as a sequence of potential filename stems.
      try{
        JSON.parse(s,(_key,value)=>{
          if(typeof value==='string'&&(!/\s/.test(value)||/[./\\%]/.test(value)))residualText.push(value);
          return value;
        });
        continue;
      }catch{}
    }
    if(['.js','.mjs','.cjs'].includes(e)){
      let residual=scriptResidual.get(p)??s;
      for(const {output} of routedArguments.get(norm(p))||[])residual=residual.replace(output,'null');
      collectJS(residual,changes,0,analysis?.flows.get(norm(p)));
      residualText.push(edits(residual,changes));
      continue;
    }
    if(e==='.css'){
      residualText.push(cssResidual.get(JSON.stringify([p,s]))??s);
      continue;
    }
    if(['.html','.htm','.php','.svg'].includes(e))scanMarkup(s,tag=>{
      const site=analysis?.socialData?.get(norm(p))?.values().next().value?.site;
      // Do not mistake a known property name or an explicitly external media
      // URL for a local file stem. Unknown/unproven metadata stays evidence.
      if(site&&analysis.socialTextSafe){
        const social=socialResourceURL(tag,pathsByName,site);
        if(social){
          changes.push([social.key.valueStart,social.key.valueEnd,'']);
          if(social.external)changes.push([social.content.valueStart,social.content.valueEnd,'']);
        }
      }
      for(const attr of tag.attrs)if(['class','id'].includes(attr.name)&&typeof attr.value==='string'&&
        /^[\w -]+$/.test(attr.value))changes.push([attr.valueStart,attr.valueEnd,'']);
      if(tag.name!=='link')return;
      const rel=tag.attrs.find(attribute=>attribute.name==='rel');
      if(rel&&/^(?:apple-touch-icon(?:-precomposed)?|stylesheet|icon)$/i.test(rel.value)){
        changes.push([rel.valueStart,rel.valueEnd,'']);
      }
    },(kind,body,t,offset)=>{
      if(kind==='style'){
        const projected=cssResidual.get(JSON.stringify([p,body]));
        if(projected!==undefined&&projected!==body)changes.push([offset,offset+body.length,projected]);
        return;
      }
      if(kind==='script'&&jsonScript(t)){
        const projected=structuredResidual.get(JSON.stringify([p,body]));
        if(projected!==undefined&&projected!==body)changes.push([offset,offset+body.length,projected]);
        return;
      }
      if(kind==='script'&&body.trim()&&!t.attrs.some(a=>a.name==='src')&&
        (!t.attrs.some(a=>a.name==='type')||t.attrs.some(a=>a.name==='type'&&/^(?:module|text\/javascript|application\/javascript)$/i.test(a.value||'')))){
        try{collectJS(body,changes,offset);}catch{block(p+': unsupported inline script');}
      }
    });
    residualText.push(edits(s,changes));
  }

  // A full basename match also matches its stem because a dot is a token
  // boundary. Index ordinary stems once and retain the exact search for
  // names containing punctuation, including names with more than one dot.
  const simple=/^[\w-]+$/;
  const stems=new Set([...proposed.keys()].map(file=>path.basename(file,path.extname(file)).toLowerCase()).filter(name=>simple.test(name)));
  let observed;
  function hasResidual(name){
    const key=name.toLowerCase();
    if(simple.test(name)&&stems.has(key)){
      if(!observed){
        observed=new Set();
        for(const text of residualText)for(const match of text.matchAll(/[\w-]+/g)){
          const token=match[0].toLowerCase();
          if(stems.has(token))observed.add(token);
        }
      }
      return observed.has(key);
    }
    const pattern=new RegExp('(^|[^\\w-])'+esc(name)+'(?=$|[^\\w-])','i');
    return residualText.some(text=>pattern.test(text));
  }
  for(const [p,v] of proposed){if(familyOf.has(p))continue;const stem=path.basename(p,path.extname(p));if(localBlocks.has(p))skip[p]=[...localBlocks.get(p)].join('; ');else if(!hits.get(p))skip[p]='No recognized internal reference';else if(globalBlocks.size)skip[p]='Unresolved dynamic path or unsupported base URL: '+[...globalBlocks].join('; ');else if(scriptBlocks.size&&['.js','.mjs'].includes(path.extname(p).toLowerCase()))skip[p]='Script location may be observable';else if(changesIndexing(p,v))skip[p]='Path covered by preserved robots rules';else if(hasResidual(stem))skip[p]='Unresolved filename or stem occurrence';else map.set(p,v);}
  for(const [file,{markers}] of mediaFallbacks){
    if(map.has(file)&&[...markers].some(marker=>('/'+file).includes(marker)!==('/'+map.get(file)).includes(marker))){
      map.delete(file);skip[file]='Fallback source observes the original path marker';
    }
  }
  for(const [dir,plan] of familyPlans){
    const unresolved=hasResidual(path.basename(dir))||plan.renamable&&plan.members.some(file=>hasResidual(path.basename(file)));
    if(!familyHits.has(dir)&&!plan.members.some(p=>hits.get(p))||globalBlocks.size||
      plan.members.some(p=>localBlocks.has(p)||changesIndexing(p,proposed.get(p)))||unresolved){
      for(const p of plan.members)skip[p]='Unresolved directory family reference';
    }else for(const p of plan.members)map.set(p,proposed.get(p));
  }
  for(const {source,members} of relatedGroups){
    const stem=path.basename(source,path.extname(source));
    if(!hits.get(source)||globalBlocks.size||members.some(file=>localBlocks.has(file)||changesIndexing(file,proposed.get(file)))||hasResidual(stem)){
      for(const file of members)skip[file]='Unresolved derived media relationship';
    }else for(const file of members)map.set(file,proposed.get(file));
  }
  if(layout==='flat'&&related.length){
    // One pathname expression serves all responsive alternatives. Each
    // surviving member must use the same replacement at that expression.
    const rules=new Map();
    const keyOf=pair=>JSON.stringify([pair.consumer,pair.replacement.start,pair.source,pair.target]);
    const replacements=new Map(related.map(pair=>[keyOf(pair),pair.flatReplacement?.value]));
    for(const pair of observedPairs){
      const key=JSON.stringify([pair.consumer,pair.replacement.start]);
      if(!rules.has(key))rules.set(key,[]);
      rules.get(key).push(pair);
    }
    let removed;
    do{
      removed=false;
      for(const rule of rules.values()){
        const values=new Set(rule.map(pair=>map.has(pair.source)?
          replacements.get(keyOf(pair))??pair.replacement.value:pair.replacement.value));
        if(values.size<2)continue;
        for(const pair of rule){
          if(!map.has(pair.source))continue;
          removed=true;
          for(const file of [pair.source,...pairGroups.get(pair.source).map(item=>item.target)]){
            map.delete(file);
            skip[file]='Shared derived media rule preserves the group';
          }
        }
      }
    }while(removed);
  }
  // Rebuild using only the accepted candidates. Unmoved dependencies are
  // rebased against their original paths by url(); the independent edge
  // verification below remains mandatory for partial relocation plans.
  let output=map.size===proposed.size?trial:transform(map,false),identifierEvidence;
  // Independently rescan the planned output using its virtual destination paths.
  // This verifies the actual supported edges, not just the requested mapping.
  if(map.size){
    const virtual=new Map([...output].map(([p,s])=>[map.get(norm(p))||norm(p),s]));
    const targets=paths.map(p=>map.get(norm(p))||norm(p));
    const afterAnalysis=analysis?require('./analysis.cjs').analyzeProject(virtual,targets,{verifyDestinations:true}):undefined;
    const rescanned=renameAssets(virtual,targets,{auditOnly:true,assetUrlAttributes:options.assetUrlAttributes||[],analysis:afterAnalysis,metadataEdges:options.metadataEdges});
    const after=new Set((rescanned.dependencies||[]).map(e=>JSON.stringify([e.from,e.target])));
    // The fallback still issues its original request. Check each rewritten
    // fetch argument at the output site before admitting its explicit edges.
    const destinations=new Set(targets);
    for(const [source,routes] of routedArguments){
      const file=map.get(source)||source,content=virtual.get(file),argumentsFound=new Set();
      walk(parseJS(content),node=>{
        if(node.type==='CallExpression'&&node.callee?.type==='Identifier'&&node.callee.name==='fetch'&&node.arguments.length===1){
          argumentsFound.add(content.slice(node.arguments[0].start,node.arguments[0].end));
        }
      });
      for(const route of routes)if(argumentsFound.has(route.output))for(const target of route.targets){
        if(destinations.has(target))after.add(JSON.stringify([file,target]));
      }
    }
    const missing=[...edges.values()].filter(e=>!after.has(JSON.stringify([map.get(e.from)||e.from,map.get(e.target)||e.target])));
    // Verify each relocated social tag, including repeated properties and the
    // exact URL suffix. Another edge to the same asset must not mask a stale
    // Open Graph or Twitter Card reference.
    for(const [from,records] of analysis?.socialData||[]){
      const counts=new Map();
      for(const record of afterAnalysis?.socialData.get(map.get(from)||from)?.values()||[]){
        const key=JSON.stringify([record.key.value.toLowerCase(),record.target,record.reference]);
        counts.set(key,(counts.get(key)||0)+1);
      }
      for(const record of records.values()){
        const target=map.get(record.target);
        if(!target||!record.rewritable)continue;
        const key=JSON.stringify([record.key.value.toLowerCase(),target,relocatedSocialURL(record,target)]);
        if(!counts.get(key))missing.push({from,target:record.target,reference:record.reference});
        else counts.set(key,counts.get(key)-1);
      }
    }
    // Verify the relations computed from the rewritten source and markup.
    // Authorization came from the original observations, before editing.
    const pairsAfter=new Set();
    for(const [consumer,flow] of afterAnalysis?.flows||[])for(const {source,target} of flow.mediaRelations||[]){
      pairsAfter.add(JSON.stringify([consumer,source,target]));
    }
    for(const {source,target,consumer} of related)if(map.has(source)&&
      !pairsAfter.has(JSON.stringify([map.get(consumer)||consumer,map.get(source),map.get(target)])))missing.push({from:source,target});
    for(const [file,{consumers}] of mediaFallbacks)if(map.has(file))for(const consumer of consumers){
      if(!pairsAfter.has(JSON.stringify([map.get(consumer)||consumer,map.get(file),map.get(file)])))missing.push({from:consumer,target:file});
    }
    if(missing.length){
      for(const {from,target,reference} of missing)dependencyIssues.set(JSON.stringify(['build',from,target,reference]),
        {origin:'build',kind:'relocation-rejected',from,target,...(reference?{reference}:{})});
      for(const p of map.keys())skip[p]='Static reference verification rejected relocation';
      map.clear();output=new Map(text);
      notes.add('Relocation rolled back because recognized dependency edges were not preserved: '+missing.map(e=>e.from+' -> '+e.target).join('; '));
    }
    else if(afterAnalysis){
      for(const [file,source] of output){
        const key=norm(file),flow=afterAnalysis.flows.get(map.get(key)||key);
        if(source===text.get(file)||!analysis.flows.get(key)?.closed||!flow?.closed)continue;
        // Keep proof offsets aligned with the actual input to identifier
        // rewriting. The identifier pass still uses the original file keys.
        identifierEvidence??={sources:new Map(analysis.sources),flows:new Map(analysis.flows)};
        identifierEvidence.sources.set(key,source);
        identifierEvidence.flows.set(key,flow);
      }
    }
  }
  const exported=new Set(map.values());
  const signatureCollisions=signatures.collisions.filter(item=>item.destinations.some(destination=>
    item.kind==='directory'?[...exported].some(file=>file.startsWith(destination+'/')):exported.has(destination)));
  return {files:output,map,skipped:skip,notes:[...notes],dependencies:[...edges.values()],dependencyIssues:[...dependencyIssues.values()],identifierEvidence,signatureCollisions};
}
module.exports={renameAssets,normalizeBinaryExtensions,isServerConfig,passiveServerConfig};
