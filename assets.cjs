'use strict';
const path=require('node:path').posix,postcss=require('postcss'),valueParser=require('postcss-value-parser');
const {scanMarkup,edits}=require('./markup.cjs'),{parseJS,walk}=require('./rename.cjs');
const {staticString,singleUseLocalStrings}=require('./static-paths.cjs');
const norm=p=>p.replaceAll('\\','/');
const allowed=new Set('.css .js .mjs .cjs .svg .png .jpg .jpeg .webp .avif .gif .ico .woff .woff2 .ttf .otf .mp4 .webm .ogv .mp3 .ogg .wav .bin .kgl .kgl1 .json .xml .txt .pdf'.split(' '));
const urlAttrs=new Set(['src','href','poster','data','xlink:href','srcset','imagesrcset']);
const member=n=>n?.type==='MemberExpression'?(n.computed?n.property.value:n.property.name):undefined;
const literal=n=>n?.type==='Literal'&&typeof n.value==='string';
const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function renameAssets(text,paths,options={}){
  const selected=new Set((options.privateAssets||[]).map(norm));const all=new Map(paths.map(p=>[norm(p).toLowerCase(),norm(p)]));
  const proposed=new Map(),skip=Object.create(null),notes=new Set(),hits=new Map(),edges=new Map();let count=0;
  const layout=options.layout||'original';if(!['original','compact','flat'].includes(layout))throw Error('Invalid project layout.');
  // Relocate only selected leaf media in this first increment. Text assets can
  // themselves contain relative references and require a separate graph pass.
  const movable=new Set('.css .png .jpg .jpeg .webp .avif .gif .ico .woff .woff2 .ttf .otf .mp4 .webm .ogv .mp3 .ogg .wav .bin .kgl .kgl1'.split(' '));
  const occupied=new Set(paths.flatMap(p=>{const parts=norm(p).toLowerCase().split('/');return parts.map((_,i)=>parts.slice(0,i+1).join('/'));}));
  const dirMap=new Map();let dirCount=0;const relocateDir=dir=>{if(dir==='.')return '.';if(dirMap.has(dir))return dirMap.get(dir);const parent=relocateDir(path.dirname(dir));let dest;do{dest=path.join(parent,'d'+(dirCount++).toString(36));}while(occupied.has(dest.toLowerCase()));occupied.add(dest.toLowerCase());dirMap.set(dir,dest);return dest;};
  const serverConfig=paths.some(p=>/(?:^|\/)(?:\.htaccess|web\.config)$/i.test(norm(p)));
  const attrs=new Set([...urlAttrs,...(options.assetUrlAttributes||[])]);
  for(const p of selected){const e=path.extname(p).toLowerCase();if(!all.has(p.toLowerCase())||all.get(p.toLowerCase())!==p||!allowed.has(e)||!p.split('/').every(x=>/^[\w.-]+$/.test(x)&&x!=='.'&&x!=='..')||p.split('/').some(x=>x.startsWith('.'))||/^(?:robots\.txt|sitemap\.xml|manifest\.json)$/i.test(path.basename(p))||/\.min\./i.test(p)||all.has(p.toLowerCase()+'.gz')||all.has(p.toLowerCase()+'.br')||all.has(p.replace(/(\.[^.]+)$/i,'.min$1').toLowerCase())){skip[p]='Unsupported, missing, public or paired file';continue;}
    if(layout!=='original'&&(!movable.has(e)||serverConfig)){skip[p]='Relocation is limited to supported assets without local server configuration';continue;}
    const dir=layout==='flat'?'.':layout==='compact'?relocateDir(path.dirname(p)):path.dirname(p);
    let next;do{next=path.join(dir,'f'+(count++).toString(36)+e);}while(occupied.has(next.toLowerCase()));occupied.add(next.toLowerCase());all.set(next.toLowerCase(),next);proposed.set(p,next);
  }
  if(options.opaqueInputs?.length&&!options.assumeClosedWorld){for(const p of proposed.keys())skip[p]='Excluded executable or template inputs';return {files:new Map(text),map:new Map(),skipped:skip,notes:['Asset renaming disabled because executable/template files were excluded.']};}
  if(!proposed.size)return {files:new Map(text),map:new Map(),skipped:skip,notes:[],dependencies:[]};
  const pathsByName=new Set(paths.map(norm));
  const block=msg=>notes.add(msg);
  function url(v,p,map,audit,relativeOnly=false){if(typeof v!=='string'||!v||/^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(v))return v;if(/[\s%&\\{}<>'"]/.test(v)){if(audit&&map.has(norm(p)))block(p+': unsupported outgoing URL syntax');return v;}if(relativeOnly&&!/^(?:\.\.?\/|\/)/.test(v))return v;
    const m=/^([^?#]*)([?#].*)?$/.exec(v);if(!m||!m[1])return v;const from=norm(p),root=m[1].startsWith('/');const full=root?path.normalize(m[1].slice(1)):path.normalize(path.join(path.dirname(from),m[1]));if(full.startsWith('../')){if(audit&&map.has(from)&&!root)block(p+': relative path outside project');return v;}
    if(audit&&pathsByName.has(full)){const key=JSON.stringify([from,full,v]);edges.set(key,{from,target:full,reference:v});}
    if(audit&&map.has(from)&&!root&&!pathsByName.has(full))block(p+': unresolved outgoing relative path');
    const newFrom=map.get(from)||from;if(!map.has(full)&&path.dirname(newFrom)===path.dirname(from))return v;
    if(audit&&map.has(full))hits.set(full,(hits.get(full)||0)+1);const target=map.get(full)||full,r=root?'/'+target:path.relative(path.dirname(newFrom),target);return (!root&&v.startsWith('./')&&!r.startsWith('.')?'./':'')+r+(m[2]||'');}
  function srcset(v,p,map,audit){if(/data:|[<>%{}]/i.test(v))return v;return v.split(',').map(part=>part.replace(/^(\s*)(\S+)/,(_,s,u)=>s+url(u,p,map,audit))).join(',');}
  function css(s,p,map,audit){const a=postcss.parse(s,{from:p,map:false});function rewrite(v,imp=false){const parsed=valueParser(v);parsed.walk(n=>{if(n.type==='function'&&n.value.toLowerCase()==='url'){const x=n.nodes.filter(t=>t.type!=='space'&&t.type!=='comment');if(x.length===1&&['word','string'].includes(x[0].type))x[0].value=url(x[0].value,p,map,audit);else if(audit&&map.has(norm(p)))block(p+': unresolved CSS URL');return false;}});if(imp){const n=parsed.nodes.find(t=>t.type!=='space'&&t.type!=='comment');if(n?.type==='string')n.value=url(n.value,p,map,audit);else if(!(n?.type==='function'&&n.value.toLowerCase()==='url')&&audit&&map.has(norm(p)))block(p+': unsupported CSS import');}return parsed.toString();}
    if(audit&&map.has(norm(p))&&layout!=='original')a.walkDecls(n=>{if(/(?:image-set|src|image)\s*\(/i.test(n.value))block(p+': unsupported CSS resource function');});
    a.walkDecls(n=>n.value=rewrite(n.value));a.walkAtRules('import',n=>n.params=rewrite(n.params,true));return a.toString();}
  function js(s,p,map,audit){const ast=parseJS(s),changes=[];const bindings=singleUseLocalStrings(ast,walk);const valueOf=n=>bindings.get(n)?.value??staticString(n);let fetchAmbiguous=false;walk(ast,(n,parent)=>{if(n.type==='Identifier'&&n.name==='fetch'&&!(parent?.type==='CallExpression'&&parent.callee===n))fetchAmbiguous=true;});const replace=(n,relative=true)=>{const original=valueOf(n);if(original===undefined){if(audit)block(p+': dynamic module/URL expression');return;}const v=url(original,p,map,audit,relative);if(v!==original){const target=bindings.get(n)?.node||n;changes.push([target.start,target.end,JSON.stringify(v)]);}};
    walk(ast,n=>{if(['ImportDeclaration','ExportNamedDeclaration','ExportAllDeclaration'].includes(n.type)&&n.source)replace(n.source);if(n.type==='ImportExpression')replace(n.source);if(n.type==='NewExpression'&&n.callee.type==='Identifier'&&n.callee.name==='URL'){const base=n.arguments[1];if(base?.type==='MemberExpression'&&base.object?.type==='MetaProperty'&&base.object.meta.name==='import'&&member(base)==='url')replace(n.arguments[0],false);else if(!literal(n.arguments[0])&&audit)block(p+': dynamic URL constructor');}
      if(n.type==='CallExpression'&&((n.callee.type==='Identifier'&&['fetch','require'].includes(n.callee.name))||['fetch','open','setAttribute'].includes(member(n.callee)))){const m=member(n.callee)||n.callee.name;if(m==='require'){replace(n.arguments[0]);}else if(m==='setAttribute'){if(!literal(n.arguments[0])||attrs.has(n.arguments[0].value)&&!literal(n.arguments[1])){if(audit)block(p+': dynamic URL attribute');}}else if(m==='fetch'){const v=valueOf(n.arguments[0]);if(v===undefined){if(audit)block(p+': dynamic fetch');}else if(n.callee.type==='Identifier'&&!fetchAmbiguous&&v.startsWith('/')&&!v.startsWith('//')){replace(n.arguments[0],false);}else if(!literal(n.arguments[0])&&audit)block(p+': unresolved document-relative fetch');}}
      if(n.type==='AssignmentExpression'&&n.left.type==='MemberExpression'&&attrs.has(member(n.left))&&!literal(n.right)&&audit)block(p+': dynamic URL assignment');});return edits(s,changes);}
  function html(s,p,map,audit){const changes=[];scanMarkup(s,t=>{if(t.name==='base'&&audit)block(p+': HTML base URL');if(audit&&layout!=='original'&&t.attrs.some(a=>a.name==='style'||/^on/.test(a.name)))block(p+': unresolved inline attribute paths');if(t.dynamic&&audit&&!options.assumeClosedWorld)block(p+': dynamic markup');for(const a of t.attrs){if(!attrs.has(a.name)||a.value==null)continue;if(/[<>{}%]/.test(a.value)){if(audit&&!options.assumeClosedWorld)block(p+': dynamic URL markup');continue;}const v=a.name.endsWith('srcset')?srcset(a.value,p,map,audit):url(a.value,p,map,audit);if(v!==a.value)changes.push([a.valueStart,a.valueEnd,v]);}},(kind,body,t,offset)=>{if(kind==='php'&&audit&&!options.assumeClosedWorld)block(p+': opaque PHP paths');if(kind==='style'){const v=css(body,p,map,audit);if(v!==body)changes.push([offset,offset+body.length,v]);}if(kind==='script'&&body.trim()&&!t.attrs.some(a=>a.name==='src')&&(!t.attrs.some(a=>a.name==='type')||t.attrs.some(a=>a.name==='type'&&/^(?:module|text\/javascript|application\/javascript)$/i.test(a.value||'')))){try{const v=js(body,p,map,audit);if(v!==body)changes.push([offset,offset+body.length,v]);}catch{if(audit)block(p+': unsupported inline script');}}});return edits(s,changes);}
  function transform(map,audit){return new Map([...text].map(([p,s])=>{const e=path.extname(p).toLowerCase();return [p,e==='.css'?css(s,p,map,audit):['.html','.htm','.php','.svg'].includes(e)?html(s,p,map,audit):['.js','.mjs','.cjs'].includes(e)?js(s,p,map,audit):s];}));}
  const trial=transform(proposed,true),map=new Map();
  // Audit cooked JavaScript strings as well as raw text: escaped characters can
  // hide a reference from a lexical search (including template literals).
  const residualText=[...trial.values()];
  function collectJS(s){walk(parseJS(s),n=>{if(literal(n))residualText.push(n.value);if(n.type==='TemplateElement')residualText.push(n.value.cooked??n.value.raw);});}
  for(const [p,s] of trial){const e=path.extname(p).toLowerCase();if(['.js','.mjs','.cjs'].includes(e))collectJS(s);else if(['.html','.htm','.php','.svg'].includes(e))scanMarkup(s,()=>{},(kind,body,t)=>{if(kind==='script'&&body.trim()&&!t.attrs.some(a=>a.name==='src')&&(!t.attrs.some(a=>a.name==='type')||t.attrs.some(a=>a.name==='type'&&/^(?:module|text\/javascript|application\/javascript)$/i.test(a.value||'')))){try{collectJS(body);}catch{block(p+': unsupported inline script');}}});}

  for(const [p,v] of proposed){const base=path.basename(p),stem=path.basename(p,path.extname(p));const re=new RegExp('(^|[^\\w-])(?:'+esc(base)+'|'+esc(stem)+')(?=$|[^\\w-])','i');if(!hits.get(p))skip[p]='No recognized internal reference';else if(notes.size)skip[p]='Unresolved dynamic path or unsupported base URL';else if(residualText.some(s=>re.test(s)))skip[p]='Unresolved filename or stem occurrence';else map.set(p,v);}
  if(layout!=='original'&&[...map.keys()].some(p=>path.extname(p).toLowerCase()==='.css')&&map.size!==proposed.size){for(const p of map.keys())skip[p]='Coupled relocation plan was not fully resolved';map.clear();}
  return {files:transform(map,false),map,skipped:skip,notes:[...notes],dependencies:[...edges.values()]};
}
module.exports={renameAssets};
