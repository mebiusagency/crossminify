'use strict';
// Bounded project analysis. Never execute source code. Every proof has a
// finite domain, a recognized syntax and a specific consumer.
const path=require('node:path').posix,{scanMarkup,edits}=require('./markup.cjs'),{analyzeScript}=require('./flow.cjs'),{parseJS,walk:visit}=require('./script-mode.cjs');
const {jsonStructure,jsonScript,structuredDocument,structuredResourceURLs,socialMediaTag,socialResourceURL}=require('./json.cjs'),{staticString}=require('./static-paths.cjs');
const norm=p=>p.replaceAll('\\','/'),ext=p=>path.extname(p).toLowerCase();
const max=64,strings=values=>values.length<=max&&values.every(v=>typeof v==='string'&&v.length<=16384)?{kind:'strings',values:[...new Set(values)]}:null;
const ident='[A-Za-z_][A-Za-z0-9_]*',atom="(?:'[^'\\\\<>$;]*'|\"[^\"\\\\<>$;]*\")";
const rx=s=>new RegExp('^'+s+'$'),literal=s=>rx(atom).test(s)?s.slice(1,-1):undefined;
const variable=s=>rx('\\$'+ident).test(s)?s.slice(1):undefined;
const attrBoolean=/^\s+(?:hidden|disabled|checked|selected|readonly|multiple|required|autofocus|open|inert|controls|muted|loop|autoplay|novalidate|formnovalidate|playsinline)\s*$/i;
const standardUrls=new Set(['src','href','poster','data','xlink:href','srcset','imagesrcset']);
const partialContainers=new Set(['body','header','main','footer','div','aside','section','article','nav']);
const partialTags=new Set(['a','article','aside','b','blockquote','br','button','code','dd','div','dl','dt','em','figcaption',
  'figure','footer','h1','h2','h3','h4','h5','h6','header','hr','i','img','li','main','nav','ol','p','pre','section',
  'small','span','strong','ul']);
const partialVoidTags=new Set(['br','hr','img']);
function partialUrl(tag,attribute){
  return tag.name==='a'&&attribute.name==='href'||tag.name==='img'&&attribute.name==='src';
}
function localPath(from,value){
  if(typeof value!=='string'||!value||/^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(value)||/[\\%&{}<>\s'\"]/.test(value))return null;
  const bare=value.split(/[?#]/,1)[0];if(!bare)return null;
  const p=path.normalize(bare.startsWith('/')?bare.slice(1):path.join(path.dirname(from),bare));
  return p==='..'||p.startsWith('../')||p==='.'?null:p;
}
function partialOperand(source){
  const match=/^<\?php\s+(?:include|require)(?:_once)?\b\s*([\s\S]+?)\s*;\s*\?>$/i.exec(source);
  if(!match)return null;
  const expression=match[1].trim();
  return expression.startsWith('(')&&expression.endsWith(')')?expression.slice(1,-1).trim():expression;
}
function partialSlot(node,root){
  let container=node.parentNode;
  while(partialContainers.has(container?.tagName)&&container.tagName!=='body')container=container.parentNode;
  return Boolean(root&&container===root)||container?.tagName==='body';
}
function resolvePhpDisk(file,source,files,get=()=>undefined){
  const lookup=/^__DIR__\s*\.\s*\[([^\[\]]+)\]\s*\[\s*\$([A-Za-z_][A-Za-z0-9_]*)\s*\](?:\s*\.\s*'(\.json)')?$/.exec(source);
  if(lookup){
    const domain=get(lookup[2]),values=new Map();
    if(domain?.kind!=='strings')return null;
    for(const arm of lookup[1].split(',')){
      const m=/^\s*'([A-Za-z0-9_-]+)'\s*=>\s*'(\/[A-Za-z0-9_./-]+)'\s*$/.exec(arm);
      if(!m||values.has(m[1]))return null;
      values.set(m[1],m[2]);
    }
    const resolved=domain.values.map(key=>values.get(key));
    if(resolved.some(p=>!p||p.split('/').includes('..')))return null;
    const targets=resolved.map(p=>path.join(path.dirname(file),p.slice(1)+(lookup[3]||'')));
    return targets.every(p=>files.has(p))?[...new Set(targets)]:null;
  }
  const match=/^__DIR__\s*\.\s*(["'])([^"'\\<>;]+)\1$/.exec(source);
  if(!match||!match[2].startsWith('/'))return null;
  let values=[match[2]];
  if(match[1]==='"'){
    const refs=[...match[2].matchAll(/\$([A-Za-z_][A-Za-z0-9_]*)/g)];
    if(refs.length>1)return null;
    if(refs.length){
      const domain=get(refs[0][1]);
      if(domain?.kind!=='strings'||!domain.values.every(v=>/^[A-Za-z0-9_-]+$/.test(v)))return null;
      values=domain.values.map(v=>match[2].replace(refs[0][0],v));
    }
  }
  if(values.some(v=>!/^\/[A-Za-z0-9_./-]+$/.test(v)||v.split('/').includes('..')))return null;
  const targets=values.map(v=>path.normalize(path.join(path.dirname(file),v.slice(1))));
  return targets.every(p=>files.has(p))?[...new Set(targets)]:null;
}
function staticPhpPartial(source){
  if(typeof source!=='string'||source.length>256_000||/<!DOCTYPE/i.test(source))return null;
  const expected=new Map();
  for(const match of source.matchAll(/<\?[\s\S]*?\?>/g)){
    const operand=partialOperand(match[0]);
    if(!operand)return null;
    expected.set(match.index,{operand,end:match.index+match[0].length});
  }
  if((source.match(/<\?/g)||[]).length!==expected.size||expected.size>max)return null;
  const errors=[],fragment=require('parse5').parseFragment(source,{sourceCodeLocationInfo:true,onParseError:error=>errors.push(error)});
  if(errors.some(error=>error.code!=='unexpected-question-mark-instead-of-tag-name'||
    !expected.has(error.startOffset-1)))return null;
  const open=new Set(),close=new Set(),pending=[fragment],operands=[];
  while(pending.length){
    const node=pending.pop();
    if(node.tagName){
      const location=node.sourceCodeLocation;
      if(!partialTags.has(node.tagName)||!location?.startTag||!location.endTag&&!partialVoidTags.has(node.tagName))return null;
      open.add(location.startTag.startOffset);
      if(location.endTag)close.add(location.endTag.startOffset);
    }
    if(node.nodeName==='#comment'){
      const location=node.sourceCodeLocation,include=expected.get(location?.startOffset);
      if(include){
        if(include.end!==location.endOffset||!partialSlot(node,fragment))return null;
        operands.push(include.operand);
        expected.delete(location.startOffset);
      }
    }
    if(node.childNodes)for(const child of node.childNodes)pending.push(child);
  }
  const tags=[];
  let valid=true;
  scanMarkup(source,tag=>{
    if(!open.delete(tag.start)||tag.dynamic||tag.attrs.some(attribute=>{
      if(/^(?:class|id|role|title|lang|dir|hidden|aria-[\w-]+)$/.test(attribute.name))return false;
      if(partialUrl(tag,attribute))return !attribute.quote||!/^(?:https?:\/\/|#|\/(?!\/)|\.\.?\/)?[\w./-]+(?:[?#][\w.?=/&-]*)?$/i.test(attribute.value);
      if(tag.name==='img'&&/^(?:alt|width|height|loading|decoding)$/.test(attribute.name))return false;
      return !/^data-[\w-]+$/.test(attribute.name)||typeof attribute.value!=='string'||!/^[-\w ]*$/.test(attribute.value);
    }))valid=false;
    tags.push(tag);
  });
  for(const match of source.matchAll(/<\/\s*[A-Za-z]/g))if(!close.delete(match.index))return null;
  return valid&&!open.size&&!close.size&&!expected.size?{tags,operands}:null;
}
function phpProof(file,source,files,all=new Set(files.keys())){
  const vars=new Map(),edges=[],assetReads=[],safeUrls=new Set(),tags=[],raw=[],top=new Set(),keyUses=[],partials=new Map(),blocks=[...source.matchAll(/<\?(?!xml\b)[\s\S]*?\?>/gi)];
  if(!blocks.length||blocks.length>2048||source.length>2_000_000)return null;
  try{require('./php.cjs').parsePHP(source);}catch{return null;}
  // Refuse ambiguous delimiters and incomplete fragments.
  if((source.match(/<\?(?!xml\b)/gi)||[]).length!==blocks.length)return null;
  scanMarkup(source,t=>tags.push(t),(kind,body,t,offset)=>{if(kind==='php'&&!t&&Number.isInteger(offset))top.add(offset);else if(t&&Number.isInteger(offset))raw.push({kind,body,t,start:offset,end:offset+body.length});});
  const get=n=>vars.get(n),addEdge=(target,kind)=>edges.push({from:file,target,kind});
  const resolveDisk=s=>resolvePhpDisk(file,s,files,get);
  function recordAssetRead(target,kind,operand,start){
    const adjustable=/^__DIR__\s*\.\s*(['"])\/[A-Za-z0-9_./-]+\1$/.test(operand);
    edges.push({from:file,target,kind,preserve:!adjustable});
    if(adjustable)assetReads.push({target,start,end:start+operand.length});
  }
  function recordDictionaryRead(targets,operand,start){
    const template=/^__DIR__\s*\.\s*"\/[A-Za-z0-9_/-]+\/\$([A-Za-z_][A-Za-z0-9_]*)\.json"$/.exec(operand);
    const directory=path.dirname(targets[0]);
    if(template&&directory!=='.'&&targets.every(target=>path.dirname(target)===directory)){
      for(const target of targets)edges.push({from:file,target,kind:'php-json-read',preserve:true,familyDirectory:directory});
      assetReads.push({targets,start,end:start+operand.length,selector:template[1]});
    }else for(const target of targets)recordAssetRead(target,'php-json-read',operand,start);
  }
  const executablePartials=new Set();
  function collectPartial(target,ancestors){
    if(target===file||ext(target)!=='.php'||partials.has(target)||partials.size>=max||ancestors.length>=16)return false;
    const fragment=staticPhpPartial(files.get(target));
    if(!fragment)return false;
    partials.set(target,fragment.tags);
    edges.push({from:ancestors.at(-1),target,kind:'php-template-include'});
    const bases=[...ancestors,target];
    // Included markup uses the URL of the requesting page. Every PHP file
    // in the chain can also be requested directly.
    for(const tag of fragment.tags)for(const attribute of tag.attrs){
      if(!partialUrl(tag,attribute)||attribute.value.startsWith('/'))continue;
      for(const base of bases){
        const resource=localPath(base,attribute.value);
        if(all.has(resource))edges.push({from:base,target:resource,kind:'php-template-relative-url'});
      }
    }
    if(fragment.operands.length)executablePartials.add(target);
    for(const operand of fragment.operands){
      const children=resolvePhpDisk(target,operand,files);
      if(children?.length!==1||!collectPartial(children[0],bases))return false;
    }
    return true;
  }
  const table=s=>{
    const parts=s.split(',').map(x=>x.trim()).filter(Boolean);if(!parts.length||parts.length>max)return null;
    const out=new Map();for(const part of parts){const m=rx('('+atom+'|default)\\s*=>\\s*('+atom+')').exec(part);if(!m)return null;const k=m[1]==='default'?'default':literal(m[1]);if(out.has(k))return null;out.set(k,literal(m[2]));}return out;
  };
  const expr=(s,depth=0)=>{
    if(depth>8)return null;s=s.trim();const l=literal(s);if(l!==undefined)return strings([l]);
    const v=variable(s);if(v)return get(v)||null;
    let m=rx('\\$(' +ident+')\\s*\\[\\s*('+atom+')\\s*\\]').exec(s);
    if(m){const d=get(m[1]),k=literal(m[2]);if(d?.kind!=='dict'||!d.values.every(o=>Object.hasOwn(o,k)))return null;for(const target of d.targets)keyUses.push({from:file,target,key:k,kind:'php-json-key'});const values=d.values.map(o=>o[k]);return values.every(x=>typeof x==='string')?strings(values):{kind:'json',values};}
    m=rx('\\$(' +ident+')\\s*(?:===|!==)\\s*'+atom+'\\s*\\?\\s*(.+?)\\s*:\\s*(.+)').exec(s);
    if(m&&get(m[1])){const a=expr(m[2],depth+1),b=expr(m[3],depth+1);return a?.kind==='strings'&&b?.kind==='strings'?strings([...a.values,...b.values]):null;}
    m=rx('strtoupper\\(\\s*\\$(' +ident+')\\s*\\)').exec(s);
    if(m){const d=get(m[1]);return d?.kind==='strings'&&d.values.every(v=>/^[\x00-\x7f]*$/.test(v))?strings(d.values.map(v=>v.toUpperCase())):null;}
    m=rx('\\[([^\\[\\]]+)\\]\\s*\\[\\s*\\$(' +ident+')\\s*\\]').exec(s);
    if(m){const t=table(m[1]),d=get(m[2]);return t&&d?.kind==='strings'&&d.values.every(v=>t.has(v))?strings(d.values.map(v=>t.get(v))):null;}
    m=/^json_encode\(\s*(.+?)\s*,\s*JSON_UNESCAPED_UNICODE\s*\)$/.exec(s);
    if(m){const d=expr(m[1],depth+1);return d&&['strings','json'].includes(d.kind)?strings(d.values.map(v=>JSON.stringify(v))):null;}
    return null;
  };
  function setup(body,offset){
    const prefix=/^<\?php\s+/i.exec(body)?.[0];
    if(!prefix)return false;
    const code=body.slice(prefix.length,-2).trimEnd();
    if(!code.endsWith(';'))return false;
    const statements=code.slice(0,-1).split(';');if(statements.length>max)return false;
    let position=offset+prefix.length;
    for(const stmt of statements){const m=rx('\\s*\\$(' +ident+')\\s*=\\s*([\\s\\S]+?)\\s*').exec(stmt);if(!m||vars.has(m[1]))return false;let d=null,s=m[2];
      // A URL path is opaque. It can select a finite match arm, but its raw
      // output is accepted only in an explicitly external double-quoted URL
      // under the normal well-formed HTTP URI input model.
      if(/^parse_url\(\s*\$_SERVER\s*\[\s*(['"])REQUEST_URI\1\s*\]\s*,\s*PHP_URL_PATH\s*\)$/.test(s))d={kind:'request-uri-path'};
      else {let a=rx('match\\s*\\(\\s*\\$(' +ident+')\\s*\\)\\s*\\{([\\s\\S]+)\\}').exec(s);
        if(a&&get(a[1])){const t=table(a[2]);if(t?.has('default'))d=strings([...t.values()]);}
        else if((a=/^json_decode\(\s*file_get_contents\(\s*([\s\S]+?)\s*\)\s*,\s*true\s*\)$/d.exec(s))){const targets=resolveDisk(a[1]);if(targets&&targets.every(p=>ext(p)==='.json'))try{const values=targets.map(p=>JSON.parse(files.get(p)));if(values.every(v=>v&&typeof v==='object'&&!Array.isArray(v))){d={kind:'dict',values,targets};recordDictionaryRead(targets,a[1],position+stmt.lastIndexOf(s)+a.indices[1][0]);}}catch{}}
        else d=expr(s);
      }
      if(!d)return false;vars.set(m[1],d);position+=stmt.length+1;
    }return true;
  }
  const outputs=new Map(),uriContexts=[];let pathSafe=true,partialSlots;
  function includesSlot(start,end){
    if(!partialSlots){
      partialSlots=new Map();
      const doc=require('parse5').parse(source,{sourceCodeLocationInfo:true});
      const pending=[doc];
      while(pending.length){
        const node=pending.pop(),location=node.sourceCodeLocation;
        if(node.nodeName==='#comment'&&location&&partialSlot(node))partialSlots.set(location.startOffset,location.endOffset);
        if(node.childNodes)pending.push(...node.childNodes);
      }
    }
    return partialSlots.get(start)===end;
  }
  for(const block of blocks){const body=block[0],start=block.index,end=start+body.length;
    const tag=tags.find(t=>t.start<=start&&end<=t.end),attr=tag?.attrs.find(a=>a.valueStart!==null&&a.valueStart<=start&&end<=a.valueEnd),rawContext=raw.find(r=>r.start<=start&&end<=r.end);
    if(!tag&&!rawContext&&!top.has(start))return null;
    const partial=partialOperand(body);
    if(partial&&!tag&&!rawContext){
      const paths=resolveDisk(partial);
      if(!paths?.length||!includesSlot(start,end)||!paths.every(target=>collectPartial(target,[file])))return null;
      continue;
    }
    if(start===blocks[0].index&&!source.slice(0,start).trim()&&!tag&&!rawContext&&/^<\?php\s/i.test(body)&&!/^<\?php\s+echo\b/i.test(body)){if(!setup(body,start))return null;continue;}
    const include=/^<\?php\s+readfile\(\s*([\s\S]+?)\s*\)\s*;\s*\?>$/id.exec(body);
    if(include&&!tag&&!rawContext){
      const targets=resolveDisk(include[1]);
      if(!targets||targets.length!==1||ext(targets[0])!=='.svg')return null;
      const [target]=targets,svg=files.get(target);
      if(/<\?(?!xml\b)|<!DOCTYPE/i.test(svg)||!/^\s*(?:<\?xml[^?]*\?>\s*)?<svg\b[\s\S]*<\/svg>\s*$/i.test(svg))return null;
      try{require('./svg.cjs').minifySVG(svg);}catch{return null;}
      recordAssetRead(target,'php-inline-svg',include[1],start+include.indices[1][0]);
      continue;
    }
    const echo=/^<\?(?:=\s*|php\s+echo\s+)([\s\S]*?)\s*;?\s*\?>$/i.exec(body);if(!echo)return null;
    const d=expr(echo[1]);if(!d)return null;
    if(d.kind==='request-uri-path'){
      const externalPrefix=/^https?:\/\/[A-Za-z0-9.-]+(?::\d+)?$/i;
      const attrPrefix=attr&&attr.value.slice(0,start-attr.valueStart),rawPrefix=rawContext?.body.slice(0,start-rawContext.start).match(/"(https?:\/\/[A-Za-z0-9.:-]+)$/i)?.[1];
      const jsonScript=rawContext?.kind==='script'&&rawContext.t.attrs.some(a=>a.name==='type'&&a.value==='application/ld+json');
      if(!(attr?.quote==='"'&&externalPrefix.test(attrPrefix)&&(attr.name==='href'&&tag.name==='link'&&tag.attrs.some(a=>a.name==='rel'&&a.value==='canonical')||attr.name==='content'&&tag.name==='meta')||jsonScript&&externalPrefix.test(rawPrefix||'')))return null;
      outputs.set(start,d);uriContexts.push(start);continue;
    }
    if(d.kind!=='strings'||d.values.some(v=>/[<\u0000]/.test(v)))return null;
    if(attr){if(!attr.quote||d.values.some(v=>v.includes(attr.quote)))return null;}
    else if(tag){if(!/^[\s/>]$/.test(source[end]||'')||!d.values.every(v=>v===''||attrBoolean.test(v)))return null;}
    else if(rawContext&&!['title','textarea'].includes(rawContext.kind)&&!(rawContext.kind==='script'&&rawContext.t.attrs.some(a=>a.name==='type'&&a.value==='application/ld+json')))return null;
    outputs.set(start,d);
  }
  // PHP URL output is either external or a finite local set. Do not rewrite
  // inside PHP. Record and preserve all exact local targets.
  for(const tag of tags)for(const a of tag.attrs){if(!standardUrls.has(a.name)||!a.value?.includes('<?'))continue;
    if(a.name.endsWith('srcset')||tag.name==='script'&&a.name==='src'){pathSafe=false;continue;}
    const matches=blocks.filter(b=>a.valueStart<=b.index&&b.index+b[0].length<=a.valueEnd);let vals=[''],at=0,external=false;
    for(const b of matches){const d=outputs.get(b.index);if(d?.kind==='request-uri-path'){external=true;break;}if(d?.kind!=='strings'||vals.length*d.values.length>max){vals=null;break;}const i=b.index-a.valueStart;vals=vals.flatMap(v=>d.values.map(x=>v+a.value.slice(at,i)+x));at=i+b[0].length;}
    if(external){if(/^https?:\/\//i.test(a.value))safeUrls.add(a.value);else pathSafe=false;continue;}
    if(!vals){pathSafe=false;continue;}
    vals=vals.map(v=>v+a.value.slice(at));let safe=true;
    for(const v of vals){if(!v||v.startsWith('#'))continue;if(/^https?:\/\//i.test(v)){try{const u=new URL(v);if(/[%\\]/.test(u.pathname)){safe=false;break;}for(const p of all)if(u.pathname.endsWith('/'+p))addEdge(p,'php-url');continue;}catch{safe=false;break;}}const target=localPath(file,v);if(!target||!all.has(target)){safe=false;break;}addEdge(target,'php-url');}
    if(safe)safeUrls.add(a.value);else pathSafe=false;
  }
  return {edges,assetReads,keyUses,safeUrls,pathSafe,partials,executablePartials,uriContextOffsets:new Set(uriContexts),dictionaryBindings:[...vars].filter(([,d])=>d.kind==='dict').map(([binding,d])=>({binding,files:d.targets,keys:Object.keys(d.values[0]).filter(k=>d.values.every(o=>Object.hasOwn(o,k)))})),uriContexts:uriContexts.length,variables:[...vars].map(([name,d])=>({name,kind:d.kind,values:d.kind==='strings'?d.values.length:d.kind==='dict'?d.values.length:null}))};
}
function phpAssetEdits(file,reads,map){
  const changes=[];
  const base=path.dirname(norm(file));
  for(const {target,targets,selector,start,end} of reads||[]){
    if(targets){
      const next=targets.map(p=>map.get(p));
      if(next.some(p=>!p))continue;
      const directory=path.dirname(next[0]);
      if(next.some(p=>path.dirname(p)!==directory))continue;
      const relative=path.relative(base,directory);
      if(relative==='..'||relative.startsWith('../'))continue;
      const prefix='/'+(relative?relative+'/':'');
      if(next.every((p,i)=>path.basename(p)===path.basename(targets[i]))){
        changes.push([start,end,'__DIR__."'+prefix+'$'+selector+'.json"']);
      }else{
        const table=targets.map((file,i)=>"'"+path.basename(file,'.json')+"'=>'"+prefix+path.basename(next[i],'.json')+"'").join(',');
        changes.push([start,end,"__DIR__.["+table+'][$'+selector+"].'.json'"]);
      }
      continue;
    }
    const to=map.get(target);
    if(!to)continue;
    const relative=path.relative(base,to);
    if(!relative||relative==='..'||relative.startsWith('../'))continue;
    changes.push([start,end,"__DIR__.'/"+relative+"'"]);
  }
  return changes;
}
const member=n=>n?.type==='MemberExpression'?(n.computed?n.property.value:n.property.name):undefined;
function privateNestedDictionary(candidates,files,edges){
  const [first]=candidates,targets=new Set(first.files);
  if(candidates.some(candidate=>!candidate.readPaths.length||candidate.files.length!==targets.size||
    candidate.files.some(file=>!targets.has(file))))return null;
  const readers=new Set(candidates.map(candidate=>candidate.script));
  const readPaths=candidates.flatMap(candidate=>candidate.readPaths);
  if(first.files.some(file=>/(?:^|\/)(?:\.well-known\/|manifest\.json$)/i.test(file))||
    edges.some(edge=>targets.has(edge.target)&&edge.kind!=='finite-fetch'))return null;
  for(const [file,source] of files){
    if(readers.has(file)||targets.has(file))continue;
    const lower=source.toLowerCase();
    if(first.files.some(target=>lower.includes(path.basename(target).toLowerCase())))return null;
  }
  const allowedPaths=new Map(),names=new Map(),conflicts=new Set();
  for(const parts of readPaths)for(const [index,name] of parts.entries()){
    if(typeof name!=='string'||!/^[_A-Za-z][\w]*$/.test(name)||['__proto__','prototype','constructor'].includes(name))continue;
    const prefix=parts.slice(0,index+1);
    const shape=JSON.stringify(prefix.map(part=>typeof part==='number'?null:part));
    if(names.has(name)&&names.get(name)!==shape)conflicts.add(name);
    names.set(name,shape);
    allowedPaths.set(JSON.stringify(prefix.map(String)),name);
  }
  for(const file of targets){
    const source=files.get(file);if(typeof source!=='string')return null;
    let data,structure;
    try{data=JSON.parse(source);structure=jsonStructure(source);}catch{return null;}
    for(const parts of readPaths){
      let value=data;
      for(const part of parts){
        if(!value||typeof value!=='object'||!Object.hasOwn(value,part))return null;
        value=value[part];
      }
      if(value!==null&&typeof value==='object')return null;
    }
    const actualPaths=new Set();
    for(const key of structure.keys){
      const location=JSON.stringify(key.path.map(String));
      actualPaths.add(location);
      if(names.has(key.name)&&!allowedPaths.has(location))conflicts.add(key.name);
    }
    for(const [location,name] of allowedPaths)if(!actualPaths.has(location))conflicts.add(name);
  }
  const privateJsonKeys=[...names.keys()].filter(name=>!conflicts.has(name));
  if(!privateJsonKeys.length)return null;
  return {privateJsonFiles:first.files,privateJsonKeys,privateJsonBindings:[...new Set(candidates.map(c=>c.binding))],
    inferredJsonBindingsByFile:Object.fromEntries(candidates.map(c=>[c.script,[c.binding]])),privateNestedJsonKeys:true};
}
// These scripts can provide constants and simple functions without changing
// the DOM, replacing browser globals, or invoking user code at declaration.
const browserBindings=new Set(['fetch','URL','document','location','window','globalThis','self','Object','Array','String',
  'Function','Reflect','history','navigation','Document','Element','eval','navigator','performance','CSS','Image','Audio',
  'Worker','SharedWorker','XMLHttpRequest','WebSocket','EventSource']);
const helperName=node=>node?.type==='Identifier'&&!browserBindings.has(node.name);
const helperValue=node=>node?.type==='Literal'&&!node.regex||staticString(node)!==undefined;
function declarationOnlyScript(ast){
  function declarationOnly(node){
    if(node.type==='ExportNamedDeclaration'&&!node.source)return !node.declaration||declarationOnly(node.declaration);
    if(node.type==='ExportDefaultDeclaration')return helperValue(node.declaration)||
      node.declaration.type==='FunctionDeclaration'&&declarationOnly(node.declaration);
    if(node.type==='EmptyStatement'||node.type==='ExpressionStatement'&&node.directive)return true;
    if(node.type==='VariableDeclaration'&&node.kind==='const'){
      return node.declarations.every(declaration=>helperName(declaration.id)&&helperValue(declaration.init));
    }
    if(node.type!=='FunctionDeclaration'||!helperName(node.id)||node.params.some(param=>param.type!=='Identifier'))return false;
    const [statement,...rest]=node.body.body;
    return statement?.type==='ReturnStatement'&&!rest.length&&(helperValue(statement.argument)||
      statement.argument?.type==='Identifier'&&node.params.some(parameter=>parameter.name===statement.argument.name));
  }
  return ast.body.every(declarationOnly);
}
function stylesObserveAssetValues(styles,assetAttributes){
  for(const source of styles){
    // Imported or escaped syntax and attr() can observe the original value.
    if(/\\|@import\b|\battr\s*\(/i.test(source))return true;
    if(!source.includes('['))continue;
    try{
      const ast=require('postcss').parse(source,{map:false}),selectors=require('postcss-selector-parser')();
      let observes=false;
      ast.walkAtRules(rule=>{if(rule.params.includes('[')){observes=true;return false;}});
      if(observes)return true;
      ast.walkRules(rule=>{
        if(!rule.selector.includes('['))return;
        selectors.astSync(rule.selector).walkAttributes(attribute=>{
          const name=attribute.attribute.toLowerCase();
          if(attribute.operator&&(standardUrls.has(name)||assetAttributes.has(name)))observes=true;
        });
        if(observes)return false;
      });
      if(observes)return true;
    }catch{return true;}
  }
  return false;
}
function phpPictureProjection(source,proof,files){
  if(!source.includes('<?'))return source;
  if(!proof?.pathSafe||proof.partials.size)return null;
  // The supported PHP proof allows quoted values, plain text and statically
  // included SVG. Only standalone graphics that cannot leave HTML's SVG
  // foreign-content mode are transparent to this projection.
  const graphicTags=new Set(['svg','g','defs','clippath','rect','mask','path','circle','ellipse','line','polygon','polyline']);
  for(const edge of proof.edges)if(edge.kind==='php-inline-svg'){
    let safe=true;
    scanMarkup(files.get(edge.target),tag=>{if(!graphicTags.has(tag.name))safe=false;},()=>{safe=false;});
    if(!safe)return null;
  }
  const spans=require('./php.cjs').phpInstructionSpans(source);
  return edits(source,spans.map(({start,end,consumedEnd})=>[start,consumedEnd,' '.repeat(consumedEnd-start)]));
}
function earlierClassicStrings(script,contexts,scripts,helpers){
  let common;
  for(const [,context] of contexts){
    if(context.classicSync.length!==context.scripts.length)return new Map();
    const position=context.classicSync.indexOf(script);
    if(position<0)return new Map();
    const strings=new Map(),seen=new Set();
    for(let i=0;i<position;i++){
      const file=context.classicSync[i];
      if(!helpers.has(file))return new Map();
      for(const node of scripts.get(file).body){
        if(node.type==='VariableDeclaration'&&node.kind==='const')for(const entry of node.declarations){
          const name=entry.id.name;
          if(seen.has(name))return new Map();
          seen.add(name);
          const value=staticString(entry.init);
          if(value!==undefined)strings.set(name,value);
        }
        if(node.type==='FunctionDeclaration'){
          const name=node.id.name;
          if(seen.has(name))return new Map();
          seen.add(name);
        }
      }
    }
    if(!common)common=strings;
    else for(const [name,value] of common)if(strings.get(name)!==value)common.delete(name);
  }
  return common||new Map();
}
function orderedClassicEffects(page,context,scripts,paths){
  if(context.classicSync.length!==context.scripts.length||context.scripts.length<2||
    new Set(context.classicSync).size!==context.classicSync.length||!/\.html?$/i.test(page))return null;
  const states=new Map(),values=new Map(),mutable=new Set();
  let hasWrite=false,hasRequest=false;
  const evaluate=node=>staticString(node,0,identifier=>values.get(identifier.name));
  for(const file of context.classicSync){
    const ast=scripts.get(file);
    const before=new Map(values);
    let writes=false,requests=false;
    for(const node of ast.body){
      if(node.type==='EmptyStatement'||node.type==='ExpressionStatement'&&node.directive)continue;
      if(node.type==='VariableDeclaration'&&['const','let'].includes(node.kind)){
        for(const entry of node.declarations){
          const value=evaluate(entry.init);
          if(!helperName(entry.id)||['undefined','Infinity','NaN'].includes(entry.id.name)||
            values.has(entry.id.name)||value===undefined)return null;
          values.set(entry.id.name,value);
          if(node.kind==='let')mutable.add(entry.id.name);
        }
        writes=true;
        continue;
      }
      if(node.type!=='ExpressionStatement')return null;
      const effect=node.expression;
      if(effect.type==='AssignmentExpression'&&effect.operator==='='&&effect.left.type==='Identifier'&&mutable.has(effect.left.name)){
        const value=evaluate(effect.right);
        if(value===undefined)return null;
        values.set(effect.left.name,value);
        writes=true;
        hasWrite=true;
        continue;
      }
      if(effect.type==='CallExpression'&&!effect.optional&&effect.callee.type==='Identifier'&&effect.callee.name==='fetch'&&
        effect.arguments.length===1&&paths.has(localPath(page,evaluate(effect.arguments[0])))){
        requests=true;
        hasRequest=true;
        continue;
      }
      return null;
    }
    // Keep requests separate from mutations so each request uses its entry
    // state, and never extend that state to callbacks or asynchronous code.
    if(writes&&requests)return null;
    states.set(file,requests?before:new Map());
  }
  return hasWrite&&hasRequest?states:null;
}
function commonClassicState(file,contexts){
  let common;
  for(const [,context] of contexts){
    const state=context.classicEffects?.get(file);
    if(!state)return null;
    if(!common)common=new Map(state);
    else for(const [name,value] of common)if(state.get(name)!==value)common.delete(name);
  }
  return common||null;
}
function declarationModules(scripts){
  const proofs=new Map();
  function dependency(file,node,stack=new Set()){
    const reference=node.source?.value;
    if(typeof reference!=='string'||!/^(?:\.\.?\/|\/(?!\/))/.test(reference)||
      /[?#]/.test(reference)||node.attributes?.length)return null;
    const target=localPath(file,reference);
    if(!target||!['.js','.mjs'].includes(ext(target)))return null;
    const proof=inspect(target,stack);
    if(!proof)return null;
    const values=new Map();
    for(const specifier of node.specifiers){
      if(specifier.type==='ImportNamespaceSpecifier')continue;
      const key=specifier.type==='ImportDefaultSpecifier'?'default':specifier.imported?.name??specifier.local?.name;
      if(!proof.exports.has(key))return null;
      values.set(specifier.type==='ExportSpecifier'?specifier.exported.name:specifier.local,proof.exports.get(key));
    }
    return {from:file,target,reference,values,node,requests:proof.requests};
  }
  function inspect(file,stack){
    if(proofs.has(file))return proofs.get(file);
    const ast=scripts.get(file);
    if(!ast||ast.sourceType!=='module'||stack.has(file)||stack.size>=32)return null;
    const next=new Set([...stack,file]),bindings=new Map(),exports=new Map(),links=[],aliases=[];
    let requests=false;
    const fetchShadowed=ast.body.some(node=>node.type==='ImportDeclaration'&&
      node.specifiers.some(specifier=>specifier.local?.name==='fetch'));
    for(const node of ast.body){
      if(node.type!=='ImportDeclaration'&&!(node.type==='ExportNamedDeclaration'&&node.source))continue;
      const link=dependency(file,node,next);
      if(!link){proofs.set(file,null);return null;}
      links.push(link);
      requests||=link.requests;
      for(const [name,value] of link.values)(node.type==='ImportDeclaration'?bindings:exports).set(name.name??name,value);
    }
    const stringValue=node=>staticString(node,0,identifier=>bindings.get(identifier.name));
    for(const node of ast.body){
      if(node.type==='ImportDeclaration'||node.type==='ExportNamedDeclaration'&&node.source)continue;
      if(node.type==='ExportNamedDeclaration'&&!node.declaration){aliases.push(...node.specifiers);continue;}
      const call=node.type==='ExpressionStatement'&&node.expression;
      if(!fetchShadowed&&call?.type==='CallExpression'&&!call.optional&&call.callee.type==='Identifier'&&
        call.callee.name==='fetch'&&call.arguments.length===1){
        const url=stringValue(call.arguments[0]);
        if(typeof url==='string'&&url&&!/^(?:[a-z][\w+.-]*:|\/\/|[?#])/i.test(url)&&
          !/[\\%&{}<>\s'"]/.test(url)){
          requests=true;
          continue;
        }
      }
      const declaration=node.type==='ExportNamedDeclaration'||node.type==='ExportDefaultDeclaration'?node.declaration:node;
      if(declaration.type==='VariableDeclaration'&&declaration.kind==='const'){
        for(const entry of declaration.declarations){
          const value=stringValue(entry.init);
          if(!helperName(entry.id)||value===undefined&&!helperValue(entry.init)){proofs.set(file,null);return null;}
          bindings.set(entry.id.name,value);
          if(node.type==='ExportNamedDeclaration')exports.set(entry.id.name,value);
        }
      }else if(!declarationOnlyScript({body:[node]})){proofs.set(file,null);return null;}
      else if(node.type==='ExportDefaultDeclaration')exports.set('default',stringValue(declaration));
      else if(declaration.type==='FunctionDeclaration'){
        bindings.set(declaration.id.name,undefined);
        if(node.type==='ExportNamedDeclaration')exports.set(declaration.id.name,undefined);
      }
    }
    for(const alias of aliases){
      if(!bindings.has(alias.local.name)){proofs.set(file,null);return null;}
      exports.set(alias.exported.name,bindings.get(alias.local.name));
    }
    const result={exports,links,requests};
    proofs.set(file,result);
    return result;
  }
  return {dependency,inspect:file=>inspect(file,new Set())};
}
function structuredSite(file,context,proof,allowOpenGraph=false){
  if(context.tags.some(tag=>tag.name==='base'))return null;
  const links=context.tags.filter(tag=>tag.name==='link'&&tag.attrs.some(attr=>
    attr.name==='rel'&&attr.value?.toLowerCase().split(/\s+/).includes('canonical')));
  let hrefs;
  if(links.length===1)hrefs=links[0].attrs.filter(attr=>attr.name==='href');
  else if(!links.length&&allowOpenGraph){
    const identities=context.tags.filter(tag=>tag.name==='meta'&&tag.attrs.some(attr=>
      ['name','property'].includes(attr.name)&&attr.value?.toLowerCase()==='og:url'));
    if(identities.length!==1||identities[0].attrs.filter(attr=>['name','property'].includes(attr.name)).length!==1)return null;
    hrefs=identities[0].attrs.filter(attr=>attr.name==='content');
  }else return null;
  if(hrefs.length!==1||!hrefs[0].value)return null;
  const href=hrefs[0],source=href.value;
  const dynamic=/^(https?:\/\/[A-Za-z0-9.:-]+)<\?[\s\S]+\?>$/.exec(source);
  if(dynamic&&!proof?.uriContextOffsets?.has(href.valueStart+dynamic[1].length))return null;
  let canonical;
  try{canonical=new URL(dynamic?dynamic[1]:source);}catch{return null;}
  if(!['http:','https:'].includes(canonical.protocol)||canonical.username||canonical.password||canonical.search||canonical.hash)return null;
  const roots=new Set();
  for(const {document} of context.structured)for(const value of document.sites){
    try{
      const url=new URL(value);
      if(url.origin===canonical.origin&&!url.username&&!url.password&&!url.search&&!url.hash&&
        /^\/(?:[A-Za-z0-9._-]+\/)*$/.test(url.pathname))roots.add(url.pathname.slice(0,-1));
    }catch{}
  }
  if(roots.size===1){
    const [prefix]=roots;
    if(dynamic||canonical.pathname.startsWith(prefix+'/'))return {origin:canonical.origin,prefix};
    return null;
  }
  if(dynamic||roots.size)return null;
  const suffix='/'+file;
  if(canonical.pathname.endsWith(suffix)){
    const prefix=canonical.pathname.slice(0,-suffix.length);
    if(/^(?:\/[A-Za-z0-9._-]+)*$/.test(prefix))return {origin:canonical.origin,prefix};
  }
  if(/^index\.(?:php|html?)$/i.test(file)&&canonical.pathname==='/')return {origin:canonical.origin,prefix:''};
  return null;
}
function analyzeProject(text,paths,options={}){
  const files=new Map([...text].map(([p,s])=>[norm(p),s])),all=new Set(paths.map(norm)),dirs=new Set(),php=new Map(),edges=[],assetAttributes=new Set(),dictionaries=[],issues=[],scripts=new Map(),flows=new Map(),tags=[],documents=[],documentContexts=new Map(),svgTags=[],structuredData=new Map(),socialData=new Map();let closed=!options.incomplete;
  for(const p of all)for(let d=path.dirname(p);d!=='.';d=path.dirname(d))dirs.add(d);
  for(const [p,s] of files){
    if(ext(p)==='.php'){let proof;try{proof=phpProof(p,s,files,all);}catch{}if(proof&&!options.incomplete){php.set(p,proof);edges.push(...proof.edges);}else if(s.includes('<?'))issues.push({file:p,kind:'unresolved-php'});}
    if(ext(p)==='.json')try{const d=JSON.parse(s);if(d&&typeof d==='object'&&!Array.isArray(d))dictionaries.push({file:p,keys:Object.keys(d)});}catch{}
    if(['.js','.mjs','.cjs'].includes(ext(p)))try{const ast=parseJS(s);scripts.set(p,ast);visit(ast,n=>{if(n.type!=='AssignmentExpression'||n.operator!=='='||!['src','srcset','poster','href'].includes(member(n.left)))return;const r=n.right,l=n.left.object;if(l?.type==='Identifier'&&r?.type==='MemberExpression'&&member(r.object)==='dataset'&&r.object.object?.type==='Identifier'&&r.object.object.name===l.name&&typeof member(r)==='string'){const a='data-'+member(r).replace(/[A-Z]/g,c=>'-'+c.toLowerCase());if(/^data-[a-z][a-z0-9-]*$/.test(a))assetAttributes.add(a);}});}catch{closed=false;issues.push({file:p,kind:'unresolved-js'});}
  }
  // A dataset-to-URL edge proves a potential consumer, not exclusive ownership.
  // Preserve those paths until all consumers can be proven and rewritten.
  const protectedPaths=new Set(edges.map(e=>e.target));
  const includedPartials=new Set([...php.values()].flatMap(proof=>[...proof.partials.keys()]));
  const executablePartials=new Set([...php.values()].flatMap(proof=>[...proof.executablePartials]));
  for(const file of executablePartials)if(!php.has(file)){
    php.set(file,{pathSafe:true,safeUrls:new Set(),partials:new Map(),dictionaryBindings:[],keyUses:[],uriContexts:0,variables:[]});
  }
  for(let i=issues.length-1;i>=0;i--)if(issues[i].kind==='unresolved-php'&&executablePartials.has(issues[i].file))issues.splice(i,1);
  const isDocument=p=>['.html','.htm','.php'].includes(ext(p))&&!includedPartials.has(p);
  const styles=[];
  for(const [file,source] of files)if(ext(file)==='.css')styles.push(source);
  // Each page gets its own DOM and media domain. A script may be shared by
  // pages in the same directory, but never by pages with incompatible URL bases.
  for(const [p,s] of files)if(isDocument(p)){
    const ctx={tags:[],mediaSources:new Map(),imageAncestors:null,domParents:null,mediaPaths:new Set(),mediaComplete:true,scripts:[],moduleRoots:[],moduleMembers:new Set(),classicSync:[],structured:[]};
    documents.push(p);documentContexts.set(p,ctx);
    if(ext(p)==='.php'&&s.includes('<?')&&!php.get(p)?.pathSafe)closed=false;
    const documentMarkup=ext(p)!=='.php'?s:phpPictureProjection(s,php.get(p),files);
    if(documentMarkup!==null){
      // An HTML5 tree independently validates source positions, duplicate
      // attributes and inert template boundaries before granting flow proofs.
      try{const errors=[],doc=require('parse5').parse(documentMarkup,{sourceCodeLocationInfo:true,onParseError:e=>errors.push(e.code)});const locations=new Set(),imageAncestors=new Map();let unsafe=errors.some(e=>e!=='missing-doctype');
        const sourceSets=new Map(),dynamicClasses=new Set(),domParents=new Map(),stack=[doc];
        while(stack.length){
          const n=stack.pop(),start=n.sourceCodeLocation?.startTag?.startOffset;
          if(['template','frameset'].includes(n.tagName))unsafe=true;
          if(n.tagName&&start!==undefined){
            locations.add(start);
            domParents.set(start,n.parentNode?.sourceCodeLocation?.startTag?.startOffset);
          }
          if(n.tagName==='img'&&start!==undefined){
            const classes=new Set(),positions=[];let picture=false,unmodeledClass=false,complete=true;
            for(let parent=n.parentNode;parent?.tagName;parent=parent.parentNode){
              if(positions.length===32){complete=false;break;}
              if(parent.tagName==='picture')picture=true;
              if(parent.namespaceURI!=='http://www.w3.org/1999/xhtml')unmodeledClass=true;
              positions.push(parent.sourceCodeLocation?.startTag?.startOffset);
              const names=parent.attrs.find(a=>a.name==='class')?.value;
              for(const name of names?.toLowerCase().split(/\s+/)||[])if(name)classes.add(name);
            }
            if(complete)imageAncestors.set(start,{classes,positions,picture,unmodeledClass});
          }
          if(n.tagName==='picture'){
            // Only direct preceding source siblings can supply currentSrc.
            const sources=[],images=[];
            for(const child of n.childNodes){
              const offset=child.sourceCodeLocation?.startTag?.startOffset;
              if(child.tagName==='img')images.push(offset);
              if(!images.length&&child.tagName==='source'){
                const srcset=child.attrs.find(a=>a.name==='srcset');
                sources.push([offset,'srcset',srcset?.value]);
              }
            }
            for(const image of images)ctx.mediaSources.set(image,images.length===1?sources:null);
          }else if(['audio','video'].includes(n.tagName)){
            ctx.mediaSources.set(start,n.childNodes.filter(child=>child.tagName==='source').map(child=>[
              child.sourceCodeLocation?.startTag?.startOffset,'src',child.attrs.find(a=>a.name==='src')?.value
            ]));
          }
          if(n.childNodes)stack.push(...n.childNodes);
        }
        scanMarkup(s,t=>{
          if(!locations.has(t.start))unsafe=true;
          if(t.name==='source')sourceSets.set(t.start,t.attrs);
          if(t.attrs.some(attribute=>attribute.name==='class'&&attribute.value?.includes('<?')))dynamicClasses.add(t.start);
        });
        for(const [media,sources] of ctx.mediaSources){
          ctx.mediaSources.set(media,sources?.every(([start,key,value])=>sourceSets.has(start)&&sourceSets.get(start).find(a=>a.name===key)?.value===value)?
            sources.map(([start])=>start):null);
        }
        if(!unsafe){
          for(const data of imageAncestors.values())if(data.positions.some(start=>dynamicClasses.has(start)))data.unmodeledClass=true;
          ctx.imageAncestors=imageAncestors;
          ctx.domParents=domParents;
        }
        if(unsafe&&ext(p)!=='.php'){closed=false;issues.push({file:p,kind:'html-tree-uncertainty'});}
      }catch{if(ext(p)!=='.php'){closed=false;issues.push({file:p,kind:'html-tree-fallback'});}}
    }
  }
  for(const [p,s] of files)if(isDocument(p)||ext(p)==='.svg'){
    const ctx=documentContexts.get(p);
    const mediaTags=ctx?.mediaSources.size?new Map():null;
    scanMarkup(s,t=>{
      tags.push(t);if(ctx)ctx.tags.push(t);else svgTags.push(t);
      if(mediaTags&&['img','audio','video','source'].includes(t.name))mediaTags.set(t.start,t);
      if(['base','iframe','object','embed','template','noscript'].includes(t.name)||t.dynamicOther||t.dynamic&&!php.has(p)||t.attrs.some(a=>/^on/i.test(a.name)||/^(?:javascript|vbscript):/i.test((a.value||'').trim())))closed=false;
      if(t.name==='script'){
        const src=t.attrs.find(a=>a.name==='src');if(src){
          const target=localPath(p,src.value);
          if(!ctx||!target||!scripts.has(target))closed=false;
          else{
            const type=t.attrs.find(a=>a.name==='type')?.value?.trim().toLowerCase();
            const isModule=type==='module';
            ctx.scripts.push(target);
            if(isModule){ctx.moduleRoots.push(target);ctx.moduleMembers.add(target);}
            else if(scripts.get(target).body.some(node=>node.type==='ImportDeclaration'||node.type.startsWith('Export')))closed=false;
            else if((!type||['text/javascript','application/javascript'].includes(type))&&
              !t.attrs.some(a=>['async','defer','nomodule','language','blocking','for','event'].includes(a.name))){
              ctx.classicSync.push(target);
            }
          }
        }
      }
      for(const a of t.attrs){const media=['img','video','audio','source'].includes(t.name)&&(['src','srcset','poster'].includes(a.name)||assetAttributes.has(a.name));
        if(ctx&&media&&a.value){if(a.value.includes('<?'))ctx.mediaComplete=false;else for(const v of a.name.endsWith('srcset')?a.value.split(',').map(x=>x.trim().split(/\s+/,1)[0]):[a.value]){const target=localPath(p,v);if(target&&all.has(target))ctx.mediaPaths.add(target);else if(v&&!/^data:/i.test(v))ctx.mediaComplete=false;}}
        if(!assetAttributes.has(a.name)||!a.value||a.value.includes('<?'))continue;const values=a.name.endsWith('srcset')?a.value.split(',').map(x=>x.trim().split(/\s+/,1)[0]):[a.value];for(const v of values){const target=localPath(p,v);if(target&&all.has(target)){protectedPaths.add(target);edges.push({from:p,target,kind:'dataset-url',attribute:a.name});}}
      }
    },(kind,body,t,offset)=>{
      if(kind==='style')styles.push(body);
      if(ctx&&kind==='script'&&jsonScript(t)){
        const document=structuredDocument(body);
        if(document)ctx.structured.push({document,offset,body});
      }
      if(kind==='script'&&body.trim()&&!t.attrs.some(a=>a.name==='src')&&!t.attrs.some(a=>a.name==='type'&&/^(?:application\/(?:ld\+)?json)$/i.test(a.value||'')))closed=false;
    });
    if(ctx)ctx.documentTagCount=ctx.tags.length;
    if(ctx?.structured.length){
      const site=structuredSite(p,ctx,php.get(p)),blocks=new Map();
      for(const {document,offset,body} of ctx.structured){
        const {targets,external}=structuredResourceURLs(document,all,site);
        for(const {target,reference,field} of targets){
          const preserve=!field;
          edges.push({from:p,target,reference,kind:preserve?'public-structured-data':'structured-media',preserve});
          if(preserve)protectedPaths.add(target);
        }
        blocks.set(offset,{body,template:document.template,targets,external,mediaKeys:document.mediaKeys,site});
      }
      structuredData.set(p,blocks);
    }
    if(ctx){
      const site=structuredSite(p,ctx,php.get(p),true),records=new Map();
      for(const tag of ctx.tags){
        const record=socialResourceURL(tag,all,site);
        if(!record)continue;
        records.set(tag.start,record);
        if(record.target){
          const preserve=!record.rewritable;
          edges.push({from:p,target:record.target,reference:record.reference,kind:preserve?'public-social-metadata':'social-media',preserve});
          if(preserve)protectedPaths.add(record.target);
        }
      }
      if(records.size)socialData.set(p,records);
    }
    if(mediaTags)ctx.mediaSources=new Map([...ctx.mediaSources].map(([media,sources])=>[
      mediaTags.get(media),sources?.map(start=>mediaTags.get(start))??null
    ]));
  }
  for(const [p,context] of documentContexts)for(const fragment of php.get(p)?.partials.values()||[]){
    context.tags.push(...fragment);
    tags.push(...fragment);
    for(const tag of fragment)if(tag.name==='img'){
      const source=tag.attrs.find(attribute=>attribute.name==='src');
      if(source){
        const target=localPath(p,source.value);
        if(all.has(target))context.mediaPaths.add(target);
        else context.mediaComplete=false;
      }
    }
  }
  const modules=declarationModules(scripts);
  const helperScripts=new Set(),requestModules=new Set();
  for(const [file,ast] of scripts){
    if(declarationOnlyScript(ast)){helperScripts.add(file);continue;}
    const proof=modules.inspect(file);
    if(proof?.requests)requestModules.add(file);
    else if(proof)helperScripts.add(file);
  }
  const safeImports=new Map(),importedStrings=new Map();
  for(const ctx of documentContexts.values())for(const root of ctx.moduleRoots){
    const visited=new Set([root]);
    function record(link){
      const pending=[link];
      while(pending.length){
        const {from,target,reference,node,values}=pending.pop();
        edges.push({from,target,reference,kind:'module-import',preserve:false});
        if(node.type==='ImportDeclaration'){
          if(!safeImports.has(from))safeImports.set(from,new Set());
          safeImports.get(from).add(node);
          if(!importedStrings.has(from))importedStrings.set(from,new Map());
          const strings=importedStrings.get(from);
          for(const [token,value] of values)if(typeof value==='string')strings.set(token,value);
        }
        if(visited.has(target))continue;
        visited.add(target);
        ctx.moduleMembers.add(target);
        if(!ctx.scripts.includes(target))ctx.scripts.push(target);
        const proof=modules.inspect(target);
        for(const child of proof.links)pending.push(child);
      }
    }
    for(const node of scripts.get(root).body){
      if(node.type!=='ImportDeclaration')continue;
      const link=modules.dependency(root,node,visited);
      if(!link)continue;
      record(link);
    }
  }
  const assigned=new Set([...documentContexts.values()].flatMap(d=>d.scripts));
  const unexpectedScripts=[...documentContexts.values()].some(d=>scripts.size&&!d.scripts.length||
    new Set(d.scripts).size!==d.scripts.length);
  if(!documents.length||assigned.size!==scripts.size||unexpectedScripts||tags.length>10000||all.size>10000)closed=false;
  if(closed)for(const [file,ctx] of documentContexts)ctx.classicEffects=orderedClassicEffects(file,ctx,scripts,all);
  // Declaration-only modules have their own lexical scope and cannot observe
  // the media URLs. The same proof does not cover classic global bindings.
  const isolatedModuleHelpers=new Set(helperScripts);
  for(const ctx of documentContexts.values())for(const script of ctx.scripts){
    if(!ctx.moduleMembers.has(script))isolatedModuleHelpers.delete(script);
  }
  const scopeMedia=closed&&documents.length>0&&[...documentContexts].every(([file,ctx])=>
    !ctx.tags.some(tag=>tag.name==='link'&&
      tag.attrs.some(attribute=>attribute.name==='rel'&&/\bstylesheet\b/i.test(attribute.value||''))&&
      !tag.attrs.some(attribute=>attribute.name==='href'&&files.has(localPath(file,attribute.value)))))&&
    !tags.some(tag=>tag.attrs.some(attribute=>attribute.name==='style'))&&
    !stylesObserveAssetValues(styles,new Set([...assetAttributes,...(options.assetUrlAttributes||[])]));
  const derivedPages=scopeMedia&&[...documentContexts].every(([file,ctx])=>
    (/\.html?$/i.test(file)||ext(file)==='.php'&&ctx.imageAncestors)&&ctx.scripts.filter(script=>!isolatedModuleHelpers.has(script)).length===1);
  const contextsByScript=new Map();
  for(const entry of documentContexts)for(const script of new Set(entry[1].scripts)){
    if(!contextsByScript.has(script))contextsByScript.set(script,[]);
    contextsByScript.get(script).push(entry);
  }
  for(const [p,ast] of scripts){
    const contexts=contextsByScript.get(p)||[],bases=new Set(contexts.map(([name])=>path.dirname(name)));
    const document=bases.size===1?contexts[0][0]:null,localTags=contexts.flatMap(([,d])=>d.tags).concat(svgTags),mediaPaths=new Set(contexts.flatMap(([,d])=>[...d.mediaPaths]));
    const siblings=[...new Set(contexts.flatMap(([,d])=>d.scripts))].filter(other=>other!==p);
    const classicState=commonClassicState(p,contexts);
    const compatible=classicState!==null||helperScripts.has(p)||siblings.every(other=>helperScripts.has(other)||
      requestModules.has(p)&&requestModules.has(other)&&contexts.every(([,ctx])=>
        ctx.moduleMembers.has(p)&&(!ctx.scripts.includes(other)||ctx.moduleMembers.has(other))));
    const classicStrings=classicState||(closed&&compatible?earlierClassicStrings(p,contexts,scripts,helperScripts):null);
    const derivedRelocation=derivedPages&&contexts.length===1;
    const ctx=contexts.length===1?contexts[0][1]:null;
    const imageAncestors=ctx?.imageAncestors&&siblings.every(other=>isolatedModuleHelpers.has(other))?
      new Map(ctx.tags.filter(tag=>tag.name==='img'&&ctx.imageAncestors.has(tag.start)).map(tag=>[tag,ctx.imageAncestors.get(tag.start)])):null;
    let f;
    try{
      f=analyzeScript(ast,p,{
        closed:closed&&compatible,document,tags:localTags,paths:all,mediaPaths,
        mediaComplete:contexts.every(([,d])=>d.mediaComplete),assetAttributes,scopeMedia,imageAncestors,
        domParents:imageAncestors?ctx.domParents:null,documentTags:ctx?.tags.slice(0,ctx.documentTagCount),
        otherText:siblings.filter(other=>!isolatedModuleHelpers.has(other)).map(other=>files.get(other)),
        safeImports:safeImports.get(p),importedStrings:importedStrings.get(p),classicStrings,
        derivedRelocation,verifyDestinations:options.verifyDestinations,mediaSources:derivedRelocation?ctx.mediaSources:null
      });
    }catch{issues.push({file:p,kind:'flow-analysis-fallback'});continue;}
    flows.set(p,f);edges.push(...f.edges);
    for(const target of f.protectedPaths)protectedPaths.add(target);
  }
  // Every script loaded by the pages must prove its references to media
  // paths before a pair can move, including consumers on another page.
  if(flows.size!==scripts.size||[...flows].some(([file,flow])=>!flow.derivedRelocationClosed&&!isolatedModuleHelpers.has(file))){
    for(const flow of flows.values())for(const proof of flow.proofs.values()){
      if(proof.derivedPairs?.length)proof.derivedPairs=[];
      if(proof.mediaFallbacks?.length)proof.mediaFallbacks=[];
    }
    for(const edge of edges)if(edge.kind==='derived-media-fallback'){
      edge.preserve=true;protectedPaths.add(edge.target);
    }
  }
  const rewriteableAssetAttributes=new Set();
  // For now require one closed consumer. A multi-script project may share
  // data attribute names with a different value contract on another page.
  const assetConsumers=[...flows].filter(([file])=>!isolatedModuleHelpers.has(file));
  if(closed&&flows.size===scripts.size&&assetConsumers.length===1){const [consumer,flow]=assetConsumers[0];
    for(const attr of flow.rewriteableDataset||[]){
      if(scripts.size!==1&&!flow.derivedDataset?.has(attr))continue;
      // Attribute-value selectors and unknown occurrences can observe the
      // original path spelling; presence-only selectors do not.
      const selectorPattern=new RegExp('\\[\\s*'+attr+'\\s*[~|^$*]?=','i');
      if([...files].some(([p,s])=>{
        // The paired-media proof checks all active member accesses and calls in
        // this script. Its pathname regexp is unrelated to CSS selectors.
        if(p===consumer&&flow.derivedDataset?.has(attr))return false;
        return selectorPattern.test(s)||['.css','.js','.mjs','.cjs'].includes(ext(p))&&/\\[\s\S]*\[/.test(s)&&s.includes('[');
      }))continue;
      if(tags.some(t=>t.attrs.some(a=>a.name===attr&&(!a.value||a.value.includes('<?')||!['img','source','video','audio'].includes(t.name)))))continue;
      rewriteableAssetAttributes.add(attr);
    }
    for(const e of edges)if(e.kind==='dataset-url'&&rewriteableAssetAttributes.has(e.attribute))e.preserve=false;
    // The inferredEdges list is the authoritative relocation guard; retain
    // protection in the summary whenever any other proof still needs it.
    for(const e of edges)if(e.kind==='dataset-url'&&e.preserve===false&&!edges.some(x=>x.target===e.target&&x.preserve!==false))protectedPaths.delete(e.target);
  }
  // Infer only internal data attributes with statically named consumers.
  // Escaping datasets, attribute enumeration, or markup introspection are
  // observable public interfaces and keep the original spelling.
  let identifierOptions=null;
  if(closed&&flows.size===scripts.size&&[...flows.values()].every(f=>f.closed&&!f.diagnostics.unknownAttrs)){
    const data=new Set(),used=new Set(),fonts=new Set();let dataSafe=true,fontSafe=true;
    for(const t of tags)for(const a of t.attrs)if(/^data-[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*$/.test(a.name)&&a.rawName===a.name)data.add(a.name);
    for(const ast of scripts.values())visit(ast,(n,parent)=>{
      const k=member(n);
      if(n.type==='MemberExpression'&&member(n.object)==='dataset'){
        if(typeof k!=='string')dataSafe=false;else used.add('data-'+k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()));
      }
      if(n.type==='MemberExpression'&&['attributes','outerHTML','innerHTML','getAttributeNames','getAttributeNode','getAttributeNodeNS','getAttributeNS','setAttributeNS','removeAttributeNS','NamedNodeMap'].includes(k))dataSafe=false;
      if(n.type==='CallExpression'&&['getAttribute','setAttribute','hasAttribute','removeAttribute','toggleAttribute'].includes(member(n.callee))){const a=n.arguments[0];if(a?.type!=='Literal'||typeof a.value!=='string')dataSafe=false;else if(a.value.toLowerCase().startsWith('data-')){if(a.value!==a.value.toLowerCase())dataSafe=false;used.add(a.value);}}
      if(n.type==='MemberExpression'&&['font','fontFamily','font-family','cssText'].includes(k))fontSafe=false;
      if(n.type==='NewExpression'&&n.callee?.name==='FontFace')fontSafe=false;
      if(n.type==='MemberExpression'&&k==='fonts'&&!(parent?.type==='MemberExpression'&&['load','ready','check'].includes(member(parent))))fontSafe=false;
      if(n.type==='CallExpression'&&member(n.callee)==='check'&&member(n.callee.object)==='fonts')fontSafe=false;
    });
    if(fontSafe)for(const [p,s] of files)if(ext(p)==='.css')try{
      const ast=require('postcss').parse(s,{map:false});ast.walkAtRules('font-face',rule=>{
        const names=rule.nodes.filter(n=>n.type==='decl'&&n.prop.toLowerCase()==='font-family'),src=rule.nodes.filter(n=>n.type==='decl'&&n.prop.toLowerCase()==='src');
        if(names.length!==1||src.length!==1||!/\burl\s*\(/i.test(src[0].value)||/\blocal\s*\(/i.test(src[0].value))return;
        const name=names[0].value.trim().replace(/^(['"])([\s\S]*)\1$/,'$2');if(/^[A-Za-z][A-Za-z0-9 _-]{0,148}$/.test(name)&&!['serif','sans-serif','monospace','cursive','fantasy','system-ui','inherit','initial','unset','revert'].includes(name.toLowerCase()))fonts.add(name);
      });
    }catch{fontSafe=false;}
    identifierOptions={privateDataAttributes:dataSafe?[...data].filter(a=>used.has(a)):[],privateFontFamilies:fontSafe?[...fonts]:[]};
  }

  // Path spelling can be observed through selectors or DOM attributes. Allow
  // exact SVG geometry serialization only for audited, closed consumers.
  let svgPathsSafe=closed&&flows.size===scripts.size&&[...flows.values()].every(f=>f.closed&&!f.diagnostics.unknownAttrs);
  let structuredTextSafe=svgPathsSafe;
  if(svgPathsSafe){
    for(const ast of scripts.values())visit(ast,(n,parent)=>{
      if(n.type==='MemberExpression'&&['attributes','outerHTML','innerHTML','getAttributeNames','getAttributeNode','getAttributeNS','setAttributeNS','getPathData','pathSegList','normalizedPathSegList'].includes(member(n)))svgPathsSafe=false;
      if(n.type==='MemberExpression'&&['outerHTML','innerHTML','textContent','innerText','text','nodeValue','wholeText','data'].includes(member(n))&&
        member(n.object)!=='dataset'&&
        !(parent?.type==='AssignmentExpression'&&parent.left===n&&parent.operator==='='))structuredTextSafe=false;
      if(n.type==='NewExpression'&&n.callee?.name==='XMLSerializer')structuredTextSafe=false;
      if(n.type==='CallExpression'&&['getAttribute','setAttribute','hasAttribute','removeAttribute','toggleAttribute'].includes(member(n.callee))){const a=n.arguments[0];if(a?.type!=='Literal'||typeof a.value!=='string'||a.value.toLowerCase()==='d')svgPathsSafe=false;}
      if(n.type==='Literal'&&typeof n.value==='string'&&/\[\s*(?:[^\]]*\|)?d(?:\s|[~|^$*=\]])/i.test(n.value))svgPathsSafe=false;
    });
    for(const [p,s] of files)if(ext(p)==='.css')try{require('postcss').parse(s).walkRules(r=>require('postcss-selector-parser')().astSync(r.selector).walkAttributes(a=>{if(a.attribute.toLowerCase()==='d')svgPathsSafe=false;}));}catch{svgPathsSafe=false;}
  }
  if(!structuredTextSafe){
    for(const edge of edges)if(edge.kind==='structured-media'){
      edge.kind='public-structured-data';
      edge.preserve=true;
      protectedPaths.add(edge.target);
    }
    for(const blocks of structuredData.values())for(const block of blocks.values()){
      for(const target of block.targets)delete target.field;
    }
  }
  // A social URL can be observed through the DOM independently of JSON-LD.
  // Never alter content attributes when their spelling or serialization may
  // be consumed by executable code or a content-dependent selector.
  let socialTextSafe=structuredTextSafe;
  if(socialData.size&&socialTextSafe){
    // A plain assignment to a statically identified, non-media meta element
    // does not read the previous content or consume a media URL. In particular,
    // localization can update page descriptions, titles and identities.
    const isolatedMetaWrite=(n,parent)=>{
      if(parent?.type!=='AssignmentExpression'||parent.operator!=='='||parent.left!==n)return false;
      const call=n.object,callee=call?.callee;
      if(call?.type!=='CallExpression'||call.optional||callee?.type!=='MemberExpression'||callee.optional||
        callee.object?.type!=='Identifier'||callee.object.name!=='document'||member(callee)!=='querySelector'||call.arguments.length!==1)return false;
      const selector=call.arguments[0];
      if(selector?.type!=='Literal'||typeof selector.value!=='string')return false;
      const match=/^meta\[(name|property)=(?:"([\w:-]+)"|'([\w:-]+)'|([\w:-]+))\]$/i.exec(selector.value);
      if(!match)return false;
      const key=match[1].toLowerCase(),value=(match[2]||match[3]||match[4]).toLowerCase();
      if(socialMediaTag({name:'meta',attrs:[{name:key,value}]}))return false;
      const matches=tags.filter(tag=>tag.name==='meta'&&tag.attrs.some(a=>a.name===key&&a.value?.toLowerCase()===value));
      return matches.length>0&&matches.every(tag=>!socialMediaTag(tag)&&
        tag.attrs.filter(a=>['name','property'].includes(a.name)).length===1);
    };
    for(const ast of scripts.values())visit(ast,(n,parent)=>{
      const k=member(n);
      if(n.type==='MemberExpression'&&k==='content'&&!isolatedMetaWrite(n,parent))socialTextSafe=false;
      if(n.type==='MemberExpression'&&['attributes','outerHTML','innerHTML','getAttributeNames','getAttributeNode',
        'getAttributeNS','setAttributeNS','getAttributeNodeNS','getNamedItem','getNamedItemNS'].includes(k))socialTextSafe=false;
      if(n.type==='CallExpression'&&['getAttribute','setAttribute','hasAttribute','removeAttribute','toggleAttribute'].includes(member(n.callee))){
        const a=n.arguments[0];if(a?.type!=='Literal'||typeof a.value!=='string'||a.value.toLowerCase()==='content')socialTextSafe=false;
      }
      if(n.type==='Literal'&&typeof n.value==='string'&&/\[\s*(?:[^\]]*\|)?content(?:\s|[~|^$*=\]])/i.test(n.value))socialTextSafe=false;
    });
    // CSS can also be embedded in the page.
    for(const s of styles)try{
      require('postcss').parse(s).walkRules(r=>require('postcss-selector-parser')().astSync(r.selector).walkAttributes(a=>{
        if(a.attribute.toLowerCase()==='content')socialTextSafe=false;
      }));
    }catch{socialTextSafe=false;}
  }
  if(!socialTextSafe){
    for(const edge of edges)if(edge.kind==='social-media'){
      edge.kind='public-social-metadata';
      edge.preserve=true;
      protectedPaths.add(edge.target);
    }
    for(const records of socialData.values())for(const record of records.values())record.rewritable=false;
  }
  const privateSvgIds=new Map();
  const imageSvgFormatting=new Set();
  if(svgPathsSafe){
    const inlineSvg=new Set(edges.filter(e=>e.kind==='php-inline-svg'&&documents.length===1&&php.get(e.from)?.pathSafe).map(e=>e.target));
    const publicGraphics=new Set(edges.filter(e=>e.kind==='public-structured-data'||
      e.kind==='structured-media'&&e.reference.includes('#')).map(e=>e.target));
    const standaloneTags=new Set(svgTags);
    const markupIds=new Set(tags.filter(tag=>!standaloneTags.has(tag)).flatMap(tag=>
      tag.attrs.filter(attr=>attr.name==='id').map(attr=>attr.value)));
    const candidates=new Map(),seen=new Map();
    const images=new Set();
    for(const [doc,context] of documentContexts)for(const tag of context.tags){
      if(tag.name!=='img')continue;
      const source=tag.attrs.find(attribute=>attribute.name==='src');
      const target=localPath(doc,source?.value);
      if(target&&ext(target)==='.svg')images.add(target);
    }
    const observedSvg=new Set(edges.filter(edge=>!['structured-media','dataset-url'].includes(edge.kind)).map(edge=>edge.target));
    for(const image of images)if(!observedSvg.has(image))imageSvgFormatting.add(image);
    for(const [p,s] of files)if(ext(p)==='.svg'&&!publicGraphics.has(p)&&!/<(?:[\w-]+:)?(?:script|animate\w*|set|foreignObject)\b|\b(?:on[a-z]+|attributeName|xml:base)\s*=/i.test(s)){
      if(!inlineSvg.has(p)&&!images.has(p)&&![...documentContexts].some(([doc,d])=>d.tags.some(t=>t.name==='source'&&t.attrs.some(a=>a.name==='src'&&localPath(doc,a.value)===p))))continue;
      const names=new Set();scanMarkup(s,t=>{for(const a of t.attrs)if(a.name==='id'&&/^[A-Za-z_][\w-]*$/.test(a.value||'')){names.add(a.value);seen.set(a.value,(seen.get(a.value)||0)+1);}});candidates.set(p,names);
    }
    for(const [p,names] of candidates){const eligible=new Set();for(const name of names){if(seen.get(name)!==1||markupIds.has(name))continue;
      const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),token=new RegExp('(^|[^\\w-])'+escaped+'(?=$|[^\\w-])');
      // All references outside this SVG must remain untouched. Existing
      // residual checks cover unsupported internal reference syntax too.
      if([...files].some(([other,s])=>other!==p&&(
        !inlineSvg.has(p)&&token.test(s)||s.includes(path.basename(p)+'#')||s.includes(path.basename(p)+'?')&&s.includes('#'))))continue;
      eligible.add(name);
    }if(eligible.size)privateSvgIds.set(p,eligible);}
  }
  let dictionaryOptions=null;
  const phpDicts=[...php.values()].flatMap(p=>p.dictionaryBindings),jsDicts=[...flows.values()].flatMap(f=>f.dictionaryCandidates);
  if(closed&&documents.length===1&&scripts.size===1&&phpDicts.length===1&&jsDicts.length===1){const a=phpDicts[0],b=jsDicts[0],keys=new Set(a.keys),sameFiles=a.files.length===b.files.length&&a.files.every(p=>b.files.includes(p));
    const phpKeys=new Set([...php.values()].flatMap(p=>p.keyUses.map(e=>e.key)));
    const used=new Set([...phpKeys,...b.keys]);
    let safe=sameFiles&&used.size>0&&[...used].every(k=>keys.has(k)&&/^[_A-Za-z][\w]*$/.test(k)&&!['__proto__','prototype','constructor'].includes(k));
    for(const attr of b.attributes){
      if(tags.some(t=>t.attrs.some(x=>x.name===attr&&(!x.value||!keys.has(x.value)))))safe=false;
      const pattern=new RegExp('\\[\\s*'+attr+'\\s*[^\\]\\s]','i');
      if([...files].some(([p,s])=>['.css','.js','.mjs','.cjs'].includes(ext(p))&&pattern.test(s)))safe=false;
    }
    if(safe)dictionaryOptions={privateJsonFiles:a.files,privateJsonKeys:[...used],privateJsonBindings:[b.binding],privatePhpJsonBindings:[a.binding],jsonKeyAttributes:b.attributes};
  }
  const jsonReaders=new Set(jsDicts.map(candidate=>candidate.script));
  const knownReaders=jsDicts.length>0&&jsonReaders.size===jsDicts.length&&[...scripts.keys()].every(p=>jsonReaders.has(p)||helperScripts.has(p));
  if(closed&&knownReaders&&![...files.keys()].some(p=>ext(p)==='.php')){
    dictionaryOptions=privateNestedDictionary(jsDicts,files,edges);
  }
  return {php,flows,sources:files,protectedPaths,assetAttributes,rewriteableAssetAttributes,dictionaryOptions,identifierOptions,svgPathsSafe,structuredTextSafe,structuredData,socialTextSafe,socialData,privateSvgIds,imageSvgFormatting,report:{version:1,files:all.size,directories:dirs.size,phpTemplates:[...php].map(([file,p])=>({file,pathSafe:p.pathSafe,uriContexts:p.uriContexts,variables:p.variables})),dictionaries,edges:[...new Map(edges.map(e=>[JSON.stringify(e),e])).values()],inferredDictionary:dictionaryOptions,inferredIdentifiers:identifierOptions,rewriteableAssetAttributes:[...rewriteableAssetAttributes],svgPathsSafe,privateSvgIds:[...privateSvgIds].map(([file,ids])=>({file,ids:[...ids]})),documents:[...documentContexts].map(([file,d])=>({file,scripts:d.scripts,tags:d.tags.length})),flows:[...flows].map(([file,f])=>({file,closed:f.closed,diagnostics:f.diagnostics,provedUrls:[...f.proofs.values()],idLookups:[...f.idDomains].map(([node,values])=>({node,values})),selectorLookups:[...f.selectorDomains].map(([node,values])=>({node,values}))})),keyUses:[...new Map([...php.values()].flatMap(p=>p.keyUses).map(e=>[JSON.stringify(e),e])).values()],unresolved:issues}};
}
module.exports={analyzeProject,phpProof,phpAssetEdits};
