'use strict';
const postcss=require('postcss'),selector=require('postcss-selector-parser'),valueParser=require('postcss-value-parser');
const {parseJS,walk}=require('./script-mode.cjs');
const {scanMarkup,edits,finitePhpOutput,finiteMarkupValue}=require('./markup.cjs');
const {finiteStringPlan,finiteStringEdits,singleUseLocalStrings,preserveMatcher}=require('./static-paths.cjs');
const {phpKeys}=require('./php.cjs');
const {jsonStructure,rewriteStructuredData}=require('./json.cjs');
const ext=p=>p.split('.').pop().toLowerCase();
const markup=new Set(['html','htm','php','svg']);const scripts=new Set(['js','mjs','cjs']);
const safe=/^(?:--)?[A-Za-z_][\w-]*$/;
const tokens=s=>[...s.matchAll(/(?<![\w-])(?:--)?[A-Za-z_][\w-]*(?![\w-])/g)].map(x=>x[0]);
const idrefs=new Set(['aria-controls','aria-labelledby','aria-describedby','aria-owns','aria-activedescendant','aria-details','aria-errormessage','for','headers','list','form']);
const anchors=new Set(['a','section','article','main','header','footer','h1','h2','h3','h4','h5','h6']);
const keywords=new Set('none initial inherit unset revert revert-layer linear ease ease-in ease-out ease-in-out infinite normal reverse alternate alternate-reverse forwards backwards both running paused step-start step-end auto'.split(' '));
const classMethods=new Set(['add','remove','toggle','contains','replace']);
const selectorMethods=new Set(['querySelector','querySelectorAll','matches','closest','webkitMatchesSelector']);
const propMethods=new Set(['setProperty','getPropertyValue','removeProperty','getPropertyPriority']);
const attrMethods=new Set(['setAttribute','getAttribute','hasAttribute','removeAttribute','toggleAttribute']);
const literal=n=>n?.type==='Literal'&&typeof n.value==='string';
const member=n=>n?.type==='MemberExpression'?(n.computed?n.property.value:n.property.name):undefined;
const visibilityKeyword=value=>typeof value==='string'&&/^(?:visible|hidden|collapse)$/i.test(value.trim());
const staticValue=s=>s!=null&&!/[<&%{}\\]/.test(s);
function rename(files,options={}){
  const symbols=new Map(), blocked=new Map(), notes=new Set(), protectedNames=new Set(options.keepIdentifiers||[]);
  const trustedPhp=preserveMatcher(options.trustedPhpTemplates||[]);
  const autoPhp=p=>options.analysis?.php.has(p.replaceAll('\\','/'));
  const isTrustedPhp=p=>ext(p)==='php'&&(trustedPhp(p)||autoPhp(p));
  const add=(n,k)=>{if(!safe.test(n))return;if(!symbols.has(n))symbols.set(n,new Set());symbols.get(n).add(k);};
  const block=(k,msg)=>{if(!blocked.has(k))blocked.set(k,new Set());blocked.get(k).add(msg);notes.add(msg);};
  const blockAll=msg=>['class','id','var','keyframe','data','font','json'].forEach(k=>block(k,msg));
  const attrKeys=new Set((options.privateDataAttributes||[]).filter(n=>/^data-[a-z][a-z0-9-]*$/.test(n)));
  const fontNames=new Set((options.privateFontFamilies||[]).filter(n=>typeof n==='string'&&n.trim()===n&&n.length&&n.length<150&&!/["'\\,]/.test(n)));
  const jsonKeys=new Set((options.privateJsonKeys||[]).filter(n=>/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)&&!['__proto__','prototype','constructor'].includes(n)));
  const jsonFiles=new Set((options.privateJsonFiles||[]).map(p=>p.replaceAll('\\','/')));
  const jsonBindings=new Set(options.privateJsonBindings||[]);
  const inferredJsonBindings=options.inferredJsonBindingsByFile&&
    new Map(Object.entries(options.inferredJsonBindingsByFile).map(([file,names])=>[file,new Set(names)]));
  const nestedJson=options.privateNestedJsonKeys===true;
  // The explicitly declared dictionaries form the contract. Determine which
  // known paths end at scalar values, and reject escaping containers.
  const jsonTrees=[];
  if(nestedJson){
    for(const [p,source] of files)if(ext(p)==='json'&&jsonFiles.has(p.replaceAll('\\','/')))jsonTrees.push(JSON.parse(source));
    if(!jsonTrees.length||!jsonBindings.size||options.privatePhpJsonBindings?.length||options.jsonKeyAttributes?.length)block('json','Nested JSON mode requires declared JSON files and JS bindings without PHP or dynamic attribute bindings');
  }
  const jsonPath=(n,bindings)=>{
    const parts=[];while(n?.type==='MemberExpression'){
      const k=member(n);if(typeof k!=='string'&&!(Number.isInteger(k)&&k>=0))return null;
      parts.unshift(String(k));n=n.object;
    }
    return n?.type==='Identifier'&&bindings.has(n.name)?parts:null;
  };
  const rootedInJson=(n,bindings)=>{while(n?.type==='MemberExpression')n=n.object;return n?.type==='Identifier'&&bindings.has(n.name);};
  const knownScalar=parts=>jsonTrees.length>0&&jsonTrees.every(root=>{
    let value=root;for(const k of parts){if(!value||typeof value!=='object'||!Object.hasOwn(value,k))return false;value=value[k];}return value===null||typeof value!=='object';
  });
  const jsonKeyAttrs=new Set(options.jsonKeyAttributes||[]);
  const idValueAttrs=new Set(options.idValueAttributes||[]);
  const idBindings=new Set(options.privateIdBindings||[]);
  const idKeyObjects=new Set(options.privateIdKeyObjects||[]);
  const selectorBindings=new Set(options.trustedSelectorBindings||[]);
  const phpBindings=options.privatePhpJsonBindings||[];
  for(const n of attrKeys)add(n,'data');for(const n of fontNames){if(!symbols.has(n))symbols.set(n,new Set());symbols.get(n).add('font');}for(const n of jsonKeys)add(n,'json');
  const privateSvgId=(p,n)=>options.analysis?.privateSvgIds?.get(p.replaceAll('\\','/'))?.has(n);
  const keepId=(n,tag,p)=>{if(!options.renamePublicIds&&(anchors.has(tag)||tag==='svg'&&!privateSvgId(p,n)))protectedNames.add(n);};
  function cssWalk(s,p,map,discover=false){const ast=postcss.parse(s,{from:p,map:false});const get=(n,k)=>symbols.get(n)?.has(k)&&map.has(n)?map.get(n):n;
    function selectors(str){return selector(root=>{root.walkClasses(t=>{if(discover)add(t.value,'class');else t.value=get(t.value,'class');});root.walkIds(t=>{if(discover)add(t.value,'id');else t.value=get(t.value,'id');});root.walkAttributes(t=>{const a=t.attribute;if(discover){if((a==='class'||a==='id')&&t.operator&&((a==='class'&&t.operator!=='~=')||(a==='id'&&t.operator!=='=')||t.insensitive))block(a,p+': partial or case-insensitive attribute selector');return;}if(a==='class'&&t.operator==='~='&&t.value)t.setValue(get(t.value,'class'),{quoteMark:t.quoteMark});if(a==='id'&&t.operator==='='&&t.value)t.setValue(get(t.value,'id'),{quoteMark:t.quoteMark});if(idValueAttrs.has(a)&&t.value&&t.operator==='=')t.setValue(get(t.value,'id'),{quoteMark:t.quoteMark});if(jsonKeyAttrs.has(a)&&t.value&&t.operator==='=')t.setValue(get(t.value,'json'),{quoteMark:t.quoteMark});if(attrKeys.has(a))t.attribute=get(a,'data');});}).processSync(str);}
    ast.walkRules(n=>{if(n.parent?.type==='atrule'&&/keyframes$/i.test(n.parent.name))return;const v=selectors(n.selector);if(!discover)n.selector=v;});
    ast.walkAtRules(n=>{if(/keyframes$/i.test(n.name)){if(discover)add(n.params,'keyframe');else n.params=get(n.params,'keyframe');}if(n.name==='property'){if(discover)add(n.params,'var');else n.params=get(n.params,'var');}if(discover&&['scope','custom-selector'].includes(n.name.toLowerCase())){block('class',p+': selector-bearing at-rule');block('id',p+': selector-bearing at-rule');}if(discover&&n.name.toLowerCase()==='import'&&/https?:|\/\//i.test(n.params))blockAll(p+': external stylesheet');});
    ast.walkDecls(n=>{if(discover){if(n.prop.startsWith('--'))add(n.prop,'var');if(n.prop.toLowerCase()==='font'&&!/^(?:inherit|initial|unset|revert|revert-layer)$/i.test(n.value.trim()))block('font',p+': font shorthand');return;}if(n.prop.startsWith('--'))n.prop=get(n.prop,'var');const val=valueParser(n.value);val.walk(t=>{if(t.type==='function'&&t.value.toLowerCase()==='var'){const a=t.nodes.find(x=>x.type==='word');if(a)a.value=get(a.value,'var');}if(t.type==='function'&&t.value.toLowerCase()==='url'){const a=t.nodes.find(x=>x.type==='word'||x.type==='string');if(a?.value.startsWith('#'))a.value='#'+get(a.value.slice(1),'id');}});
      if(/^(?:-webkit-)?transition(?:-property)?$/i.test(n.prop))for(const t of val.nodes)if(t.type==='word')t.value=get(t.value,'var');
      if(/^(?:-webkit-)?animation(?:-name)?$/i.test(n.prop))for(const t of val.nodes)if(t.type==='word'||t.type==='string')t.value=get(t.value,'keyframe');
      if(n.prop.toLowerCase()==='font-family'){const groups=[];let group=[];for(const t of val.nodes){if(t.type==='div'&&t.value===','){groups.push(group);groups.push([t]);group=[];}else group.push(t);}groups.push(group);val.nodes=groups.flatMap(g=>{const significant=g.filter(t=>t.type!=='space'&&t.type!=='comment');if(!significant.length||significant.some(t=>!['word','string'].includes(t.type)))return g;const name=significant.map(t=>t.value).join(' '),v=get(name,'font');return v===name?g:[{type:'word',value:v}];});}n.value=val.toString();});return ast.toString();}
  function jsWalk(s,p,map,audit=false){let ast;try{ast=parseJS(s);}catch(e){throw Error(p+': JavaScript parse failed: '+e.message);}const changes=[];const get=(n,k)=>symbols.get(n)?.has(k)&&map.has(n)?map.get(n):n;
    const dictionaryBindings=inferredJsonBindings?(inferredJsonBindings.get(p.replaceAll('\\','/'))||new Set()):jsonBindings;
    const flow=options.analysis?.sources.get(p.replaceAll('\\','/'))===s?options.analysis.flows.get(p.replaceAll('\\','/')):null;
    const bindings=singleUseLocalStrings(ast,walk);
    const change=(n,v)=>{if(v!==s.slice(n.start,n.end))changes.push([n.start,n.end,v]);};
    const stringPlan=n=>finiteStringPlan(n,bindings,8,32);
    const rewriteStrings=(plan,fn)=>changes.push(...finiteStringEdits(plan,fn));
    const arg=(n,k,fn,plan=stringPlan(n))=>{
      if(plan)rewriteStrings(plan,fn);
      else if(audit)block(k,p+': unresolved '+k+' expression');
    };
    const list=(n,k,plan)=>arg(n,k,v=>v.split(/(\s+)/).map(w=>get(w,k)).join(''),plan);
    const dataName=k=>'data-'+k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase());
    const isDOMRef=n=>n?.type==='CallExpression'&&member(n.callee)==='getAttribute'&&(idrefs.has(n.arguments[0]?.value)||idValueAttrs.has(n.arguments[0]?.value));
    const isIdBinding=n=>n?.type==='Identifier'&&idBindings.has(n.name);
    const isJsonAttr=n=>n?.type==='MemberExpression'&&member(n.object)==='dataset'&&typeof member(n)==='string'&&jsonKeyAttrs.has(dataName(member(n)));
    const selectorBinding=n=>n?.type==='Identifier'&&selectorBindings.has(n.name);
    walk(ast,(n,parent)=>{
      if(nestedJson&&audit&&n.type==='Identifier'&&dictionaryBindings.has(n.name)&&!(parent?.type==='MemberExpression'&&parent.object===n)&&!(parent?.type==='VariableDeclarator'&&parent.id===n))block('json',p+': JSON root binding escapes');
      if(n.type==='MemberExpression'){
        const k=member(n);
        if(n.object?.type==='Identifier'&&idKeyObjects.has(n.object.name)&&typeof k==='string'&&get(k,'id')!==k)change(n.property,n.computed?JSON.stringify(get(k,'id')):get(k,'id'));
        if(nestedJson&&rootedInJson(n,dictionaryBindings)){
          const chain=jsonPath(n,dictionaryBindings);if(!chain){if(audit)block('json',p+': unresolved nested JSON key');}
          else{
            if(typeof k==='string'&&get(k,'json')!==k)change(n.property,n.computed?JSON.stringify(get(k,'json')):get(k,'json'));
            if(audit&&!(parent?.type==='MemberExpression'&&parent.object===n)&&(!knownScalar(chain)||parent?.type==='AssignmentExpression'&&parent.left===n||parent?.type==='UpdateExpression'||parent?.type==='UnaryExpression'&&parent.operator==='delete'))block('json',p+': nested JSON container escapes or is mutated');
          }
        }else if(!nestedJson&&n.object?.type==='Identifier'&&dictionaryBindings.has(n.object.name)){if(typeof k!=='string'){if(audit&&!isJsonAttr(n.property))block('json',p+': unresolved JSON key');}else if(get(k,'json')!==k)change(n.property,n.computed?JSON.stringify(get(k,'json')):get(k,'json'));}
        if(member(n.object)==='dataset'){
          if(typeof k!=='string'){if(audit)block('data',p+': dynamic dataset access');}
          else{const name=dataName(k),next=get(name,'data');if(parent?.type==='AssignmentExpression'&&parent.left===n){if(jsonKeyAttrs.has(name))list(parent.right,'json');if(idValueAttrs.has(name))list(parent.right,'id');}if(next!==name){const camel=next.slice(5).replace(/-([a-z])/g,(_,x)=>x.toUpperCase());change(n.property,n.computed?JSON.stringify(camel):camel);}}
        }
        if(k==='dataset'&&parent?.type!=='MemberExpression'&&audit)block('data',p+': dataset object escapes');
        if(k==='classList'&&parent?.type!=='MemberExpression'&&audit)block('class',p+': classList object escapes');
        if(audit&&!(parent?.type==='CallExpression'&&parent.callee===n)&&['VariableDeclarator','AssignmentExpression','CallExpression','MemberExpression','ArrayExpression','Property','ReturnStatement'].includes(parent?.type)){if(selectorMethods.has(k)){for(const x of ['class','id','data'])block(x,p+': selector method escapes');}if(k==='getElementById')block('id',p+': ID lookup method escapes');if(k==='getElementsByClassName')block('class',p+': class lookup method escapes');if(propMethods.has(k))block('var',p+': CSS method escapes');}
        if(audit&&n.computed&&typeof k!=='string'&&n.object?.type==='Identifier'&&['document','window'].includes(n.object.name))blockAll(p+': computed DOM API');
        if(k==='id'&&parent?.type==='AssignmentExpression'&&parent.left===n&&parent.operator==='=')list(parent.right,'id');
        if(k==='className'&&parent?.type==='AssignmentExpression'&&parent.left===n&&parent.operator==='=')list(parent.right,'class');
        if(['innerHTML','outerHTML','className','id'].includes(k)&&parent?.type==='AssignmentExpression'&&parent.left===n&&(!['id','className'].includes(k)||parent.operator!=='=')){if(audit){block('class',p+': dynamic markup assignment');block('id',p+': dynamic markup assignment');}}
      }
      if(n.type==='BinaryExpression'&&['===','!==','==','!='].includes(n.operator)){if(isIdBinding(n.left)&&literal(n.right))list(n.right,'id');if(isIdBinding(n.right)&&literal(n.left))list(n.left,'id');}
      if(n.type==='VariableDeclarator'&&n.id.type==='Identifier'&&idKeyObjects.has(n.id.name)&&n.init?.type==='ObjectExpression')for(const prop of n.init.properties){if(prop.type!=='Property'||prop.computed||prop.shorthand){if(audit)block('id',p+': unsupported ID-key object');continue;}const key=prop.key.type==='Identifier'?prop.key.name:prop.key.value,v=get(key,'id');if(v!==key)change(prop.key,prop.key.type==='Identifier'?v:JSON.stringify(v));}
      if(n.type==='CallExpression'&&n.callee.type==='Identifier'&&['eval','Function'].includes(n.callee.name)&&audit)blockAll(p+': dynamic code execution');
      if(n.type==='NewExpression'&&n.callee.type==='Identifier'&&n.callee.name==='Function'&&audit)blockAll(p+': dynamic code execution');
      if(n.type==='NewExpression'&&n.callee.type==='Identifier'&&n.callee.name==='FontFace'&&audit)block('font',p+': dynamic FontFace construction');
      if(audit&&['ImportDeclaration','ExportNamedDeclaration','ExportAllDeclaration','ImportExpression'].includes(n.type)&&n.source&&(!literal(n.source)||!/^\.{1,2}\//.test(n.source.value)))blockAll(p+': unresolved or external module');
      if(n.type!=='CallExpression'||n.callee.type!=='MemberExpression')return;
      const m=member(n.callee),a=n.arguments;
      if(selectorMethods.has(m)){
        const plan=stringPlan(a[0]);if(!plan){const known=flow?.selectorDomains.get(require('./flow.cjs').nodeKey(a[0]));if(known){if(audit)for(const name of known)protectedNames.add(name);return;}if(audit&&!selectorBinding(a[0])){block('class',p+': dynamic selector');block('id',p+': dynamic selector');block('data',p+': dynamic selector');}return;}
        try{rewriteStrings(plan,value=>selector(root=>{root.walkClasses(t=>t.value=get(t.value,'class'));root.walkIds(t=>t.value=get(t.value,'id'));root.walkAttributes(t=>{const k=t.attribute;if(audit&&(k==='class'||k==='id')&&t.operator&&((k==='class'&&t.operator!=='~=')||(k==='id'&&t.operator!=='=')||t.insensitive))block(k,p+': partial or case-insensitive selector');if(k==='class'&&t.operator==='~='&&t.value)t.setValue(get(t.value,'class'),{quoteMark:t.quoteMark});if(k==='id'&&t.operator==='='&&t.value)t.setValue(get(t.value,'id'),{quoteMark:t.quoteMark});if(idValueAttrs.has(k)&&t.value&&t.operator==='=')t.setValue(get(t.value,'id'),{quoteMark:t.quoteMark});if(jsonKeyAttrs.has(k)&&t.value&&t.operator==='=')t.setValue(get(t.value,'json'),{quoteMark:t.quoteMark});t.attribute=get(k,'data');});}).processSync(value));}catch{if(audit){block('class',p+': unsupported selector');block('id',p+': unsupported selector');block('data',p+': unsupported selector');}}
      }
      if(m==='getElementById'&&!isDOMRef(a[0])&&!isIdBinding(a[0])){
        const plan=stringPlan(a[0]),known=plan?null:flow?.idDomains.get(require('./flow.cjs').nodeKey(a[0]));
        if(known){if(audit)for(const name of known)protectedNames.add(name);}
        else list(a[0],'id',plan);
      }
      if(m==='getElementsByClassName')list(a[0],'class');
      if(classMethods.has(m)&&member(n.callee.object)==='classList')for(const x of (m==='toggle'||m==='contains'?a.slice(0,1):a))list(x,'class');
      if(propMethods.has(m))list(a[0],'var');if(m==='registerProperty'&&audit)block('var',p+': CSS.registerProperty is not analyzed');
      if(attrMethods.has(m)){
        if(!literal(a[0])){if(audit)for(const k of ['class','id','data'])block(k,p+': dynamic attribute');return;}
        const k=a[0].value;arg(a[0],'data',v=>get(v,'data'));
        if(m==='setAttribute'&&(k==='id'||k==='class'))list(a[1],k);else if(m==='setAttribute'&&(idrefs.has(k)||idValueAttrs.has(k)))list(a[1],'id');else if(m==='setAttribute'&&jsonKeyAttrs.has(k))list(a[1],'json');
        if(m==='getAttribute'&&['id','class'].includes(k)&&audit)block(k,p+': attribute value read');
      }
      if(['insertAdjacentHTML','write','writeln','createContextualFragment','parseFromString'].includes(m)&&audit)blockAll(p+': generated markup');
      if(m==='load'&&member(n.callee.object)==='fonts')arg(a[0],'font',v=>v.replace(/(["'])([^"']+)\1/g,(all,q,f)=>q+get(f,'font')+q));
    });return edits(s,changes);}
  function htmlWalk(s,p,map,discover=false,audit=false){const changes=[];const get=(n,k)=>symbols.get(n)?.has(k)&&map.has(n)?map.get(n):n;
    const list=(v,k)=>v.split(/(\s+)/).map(w=>get(w,k)).join('');
    scanMarkup(s,tag=>{
      const svg=ext(p)==='svg';const attr=tag.attrs;
      if(discover&&tag.dynamic&&!options.assumeClosedWorld){if(isTrustedPhp(p)&&tag.dynamicPhp&&!tag.dynamicOther)notes.add(p+(autoPhp(p)?': PHP attribute output bounded by project analysis':': opaque PHP attribute output accepted by explicit template contract'));else blockAll(p+': dynamic tag attributes');}
      if(discover&&tag.name==='script'&&attr.some(a=>a.name==='src'&&(/^(?:[a-z][\w+.-]*:|\/\/)/i.test(a.value||'')||!staticValue(a.value))))blockAll(p+': external/dynamic script');
      if(discover&&tag.name==='link'&&attr.some(a=>a.name==='rel'&&a.value==='stylesheet')&&attr.some(a=>a.name==='href'&&/^(?:[a-z][\w+.-]*:|\/\/)/i.test(a.value||'')))blockAll(p+': external stylesheet');
      for(const a of attr){const k=a.name,v=a.value;
        if(discover){
          const finite=a.quote&&finiteMarkupValue(v);
          const protectFinite=(kind,declare=false)=>{
            if(!finite||!finite.every(staticValue))return false;
            for(const value of finite)for(const n of value.split(/\s+/).filter(Boolean)){if(declare)add(n,kind);protectedNames.add(n);}
            return true;
          };
          if((idrefs.has(k)||idValueAttrs.has(k))&&!staticValue(v)&&!protectFinite('id')&&!options.assumeClosedWorld)block('id',p+': dynamic ID reference');
          if(jsonKeyAttrs.has(k)&&!staticValue(v)&&!protectFinite('json')&&!options.assumeClosedWorld)block('json',p+': dynamic dictionary key attribute');
          if(k==='class'||k==='id'){if(!staticValue(v)){if(!protectFinite(k,true)&&!options.assumeClosedWorld)block(k,p+': dynamic '+k+' markup');continue;}for(const n of v.split(/\s+/)){add(n,k);if(k==='id')keepId(n,svg?'svg':tag.name,p);}}if(!options.renamePublicIds&&['href','xlink:href'].includes(k)&&v?.includes('#')&&!(svg&&v.startsWith('#')&&privateSvgId(p,v.slice(1))))protectedNames.add(v.slice(v.lastIndexOf('#')+1));if(!options.assumeClosedWorld&&(/^on/i.test(k)||k==='style'))blockAll(p+': inline event/style attribute');continue;}
        if(attrKeys.has(k)&&get(k,'data')!==k)changes.push([a.start,a.end,get(k,'data')]);
        if(!staticValue(v))continue;let out=v;
        if(k==='class'||k==='id')out=list(v,k);else if(idrefs.has(k)||idValueAttrs.has(k))out=list(v,'id');else if(jsonKeyAttrs.has(k))out=list(v,'json');else if(['href','xlink:href'].includes(k)&&v.startsWith('#'))out='#'+get(v.slice(1),'id');else if(svg)out=v.replace(/url\(#([^\)]+)\)/g,(_,id)=>'url(#'+get(id,'id')+')');
        if(out!==v)changes.push([a.valueStart,a.valueEnd,out]);
      }
    },(kind,body,tag,offset)=>{
      if(kind==='php'){if(discover&&!options.assumeClosedWorld&&finitePhpOutput(body)===null){if(isTrustedPhp(p))notes.add(p+(autoPhp(p)?': PHP output bounded by project analysis':': opaque PHP output accepted by explicit template contract'));else blockAll(p+': opaque PHP');}return;}
      if(kind==='script'&&tag){const type=tag.attrs.find(a=>a.name==='type')?.value||'';if(tag.attrs.some(a=>a.name==='src')||/^(?:application\/ld\+json|application\/json)$/i.test(type))return;if(type&&!/^(?:module|text\/javascript|application\/javascript)$/i.test(type)){if(discover&&!options.assumeClosedWorld)blockAll(p+': unsupported script/template type');return;}if(!body.trim())return;
        if(discover){try{parseJS(body);}catch{blockAll(p+': inline JavaScript not parseable');}return;}try{const out=jsWalk(body,p+' (inline script)',map,audit);if(out!==body)changes.push([offset,offset+body.length,out]);}catch{if(audit)blockAll(p+': inline JavaScript not parseable');}return;}
      if(kind==='style'&&tag){try{const out=cssWalk(body,p+' (inline style)',map,discover);if(!discover&&out!==body)changes.push([offset,offset+body.length,out]);}catch{if(discover||audit)blockAll(p+': inline CSS not parseable');}return;}
      if(discover&&['malformed','cdata','xmp','plaintext'].includes(kind)&&!options.assumeClosedWorld)blockAll(p+': opaque markup');
    });return edits(s,changes);}
  for(const [p,s] of files){if(ext(p)==='css')cssWalk(s,p,new Map(),true);else if(markup.has(ext(p))&&!options.preservedFiles?.has(p))htmlWalk(s,p,new Map(),true);else if(scripts.has(ext(p)))parseJS(s);}
  if(options.opaqueInputs?.length&&!options.assumeClosedWorld)blockAll((options.opaqueResources?.length?'Opaque or excluded inputs: ':'Excluded executable/template files: ')+options.opaqueInputs.join(', '));
  const occupied=new Set([...files.values()].flatMap(tokens));for(const [p,source] of files)if(ext(p)==='json'){try{JSON.parse(source);for(const m of source.matchAll(/"(?:[^"\\]|\\[\s\S])*"/g))for(const t of tokens(JSON.parse(m[0])))occupied.add(t);}catch{}}for(const n of symbols.keys())occupied.add(n);for(const [p,s] of files)if(scripts.has(ext(p)))walk(parseJS(s),n=>{if(literal(n))for(const t of tokens(n.value))occupied.add(t);if(n.type==='MemberExpression'&&member(n.object)==='dataset'&&typeof member(n)==='string')occupied.add('data-'+member(n).replace(/[A-Z]/g,c=>'-'+c.toLowerCase()));});const occupiedLower=new Set([...occupied].map(n=>n.toLowerCase()));const provisional=new Map();let i=0;
  for(const [n,k] of symbols){let v;do{v=(k.has('var')?'--':k.has('data')?'data-':'')+'m'+(i++).toString(36);}while(occupied.has(v)||((k.has('font')||k.has('data'))&&occupiedLower.has(v.toLowerCase())));occupied.add(v);occupiedLower.add(v.toLowerCase());provisional.set(n,v);if(k.has('keyframe')&&keywords.has(n))protectedNames.add(n);}
  // JSON keys come from inferred or explicitly declared dictionary contracts.
  // Only eligible keys and recognized consumers are rewritten.
  // Residual occurrences veto the candidate, including references in opaque languages.
  function json(s,map){
    // Retain the previous eligibility policy; only the syntactic discovery
    // of editable property tokens changes in this increment.
    const obj=JSON.parse(s);if(!obj||typeof obj!=='object'||(!nestedJson&&Array.isArray(obj)))return s;
    let structure;try{structure=require('./json.cjs').jsonStructure(s);}catch{
      block('json','JSON structural analysis could not resolve all property tokens');return s;
    }
    const changes=[];for(const {name,depth,offset,length} of structure.keys){
      if((nestedJson||depth===1)&&symbols.get(name)?.has('json')&&map.has(name))changes.push([offset,offset+length,JSON.stringify(map.get(name))]);
    }
    return edits(s,changes);
  }
  function transform(map,audit){const out=new Map();for(const [p,s] of files){const e=ext(p);out.set(p,options.preservedFiles?.has(p)?s:e==='css'?cssWalk(s,p,map):scripts.has(e)?jsWalk(s,p,map,audit):markup.has(e)?htmlWalk(e==='php'?phpKeys(s,new Map([...map].filter(([k])=>symbols.get(k)?.has('json'))),phpBindings,msg=>{if(audit)block('json',p+': '+msg);}):s,p,map,false,audit):e==='json'&&jsonFiles.has(p.replaceAll('\\','/'))?json(s,map):s);}return out;}
  const trial=transform(provisional,true),residual=new Map();
  for(const [p,s] of trial){let parts=[s];if(scripts.has(ext(p))){
    parts=[];
    const ast=parseJS(s),localDomNames=new Set(),analysis=options.analysis,flow=analysis?.flows.get(p.replaceAll('\\','/'));
    let scopes;
    if(analysis?.flows.size===1&&flow?.closed&&
      ([...symbols].some(([name,kinds])=>kinds.has('id')&&s.includes(name))||s.includes('visibility'))){
      try{
        const {domLookupBinding,lexical}=require('./flow.cjs');
        scopes=lexical(ast);
        for(const binding of scopes.bindings){
          const call=binding.init,method=call?.callee;
          if(symbols.get(binding.token.name)?.has('id')&&domLookupBinding(binding,scopes.parents)&&
            (flow.domBindings?.has(binding.token.name)||method?.object?.name==='document'&&!scopes.resolve(method.object))){
            localDomNames.add(binding.token);
            for(const ref of binding.refs)localDomNames.add(ref);
          }
        }
      }catch{localDomNames.clear();scopes=undefined;}
    }
    function styleKeyword(node,parent){
      if(!scopes||!visibilityKeyword(node.value))return false;
      const style=parent?.type==='AssignmentExpression'&&parent.operator==='='&&parent.right===node&&
        member(parent.left)==='visibility'?parent.left.object:null;
      const object=parent?.type==='Property'&&!parent.computed&&parent.value===node&&
        (parent.key.name??parent.key.value)==='visibility'?scopes.parents.get(parent):null;
      const call=object?.type==='ObjectExpression'?scopes.parents.get(object):null;
      const assigned=call?.type==='CallExpression'&&call.arguments.slice(1).includes(object)&&member(call.callee)==='assign'&&
        call.callee.object?.name==='Object'&&!scopes.resolve(call.callee.object)?call.arguments[0]:null;
      const target=style||assigned,binding=member(target)==='style'&&scopes.resolve(target.object);
      return binding?.token&&flow.domBindings?.has(binding.token.name);
    }
    walk(ast,(n,parent)=>{if(literal(n)&&!styleKeyword(n,parent))parts.push(n.value);if(n.type==='TemplateElement')parts.push(n.value.cooked??n.value.raw);if(n.type==='Identifier'&&!options.assumeClosedWorld&&!localDomNames.has(n))parts.push(n.name);if(n.type==='Property'&&!n.computed&&n.key.type==='Identifier')parts.push(n.key.name);if(n.type==='MemberExpression'&&!n.computed&&n.property.type==='Identifier')parts.push(n.property.name);if(n.type==='Literal'&&n.regex)parts.push(n.regex.pattern);});
  }else if(ext(p)==='css'){
    const a=postcss.parse(s,{map:false}),selectors=selector();
    a.walkComments(n=>n.remove());
    a.walkRules(rule=>{
      if(![...rule.selector.matchAll(/:([\w-]+)/g)].some(match=>symbols.has(match[1])))return;
      try{
        const parsed=selectors.astSync(rule.selector);
        parsed.walkPseudos(pseudo=>{if(!pseudo.value.startsWith(':--'))pseudo.value=':';});
        rule.selector=parsed.toString();
      }catch{}
    });
    a.walkDecls(declaration=>{if(declaration.prop.toLowerCase()==='visibility'&&visibilityKeyword(declaration.value))declaration.value='';});
    parts=[a.toString()];
  }
  else if(markup.has(ext(p))){
    const observable=rewriteStructuredData(s,body=>edits(body,jsonStructure(body).keys.map(({offset,length})=>[offset,offset+length,'""'])));
    parts=[observable.replace(/<!--[\s\S]*?-->/g,'')];
  }else if(ext(p)==='json'){
    try{
      if(jsonFiles.has(p.replaceAll('\\','/'))&&options.analysis?.dictionaryOptions?.privateJsonFiles?.includes(p.replaceAll('\\','/'))){
        parts=jsonStructure(s,{values:true}).keys.map(key=>key.name);
        JSON.parse(s,(_key,value)=>{if(typeof value==='string'&&(!/\s/.test(value)||/[.#/<\\]/.test(value)))parts.push(value);return value;});
      }else{
        JSON.parse(s);
        parts=[...s.matchAll(/"(?:[^"\\]|\\[\s\S])*"/g)].map(match=>JSON.parse(match[0]));
      }
    }catch{}
  }
    const found=new Set(parts.flatMap(tokens));for(const n of fontNames)if(parts.some(x=>x.replace(/\s+/g,' ').toLowerCase().includes(n.replace(/\s+/g,' ').toLowerCase())))found.add(n);for(const n of attrKeys)if([...found].some(x=>x.toLowerCase()===n.toLowerCase()))found.add(n);for(const n of found)if(symbols.has(n)){if(!residual.has(n))residual.set(n,new Set());residual.get(n).add(p);}}
  const rewritten=new Set([...trial.values()].flatMap(tokens));const map=new Map(),skipped=[],skippedDetails=Object.create(null);
  for(const [n,k] of symbols){const why=[...(!rewritten.has(provisional.get(n))?['no recognized occurrence']:[]),...(protectedNames.has(n)?['public/reserved/ambiguous identifier']:[]),...(residual.has(n)?['unresolved occurrence']:[]),...[...k].flatMap(x=>[...(blocked.get(x)||[])])];if(why.length){skipped.push(n);skippedDetails[n]={kinds:[...k],reason:[...new Set(why)],files:[...(residual.get(n)||[])]};}else map.set(n,provisional.get(n));}
  return {files:transform(map,false),map,skipped,skippedDetails,profile:'generic-conservative',notes:[...notes]};
}
module.exports={rename,parseJS,walk};
