'use strict';
// Bounded lexical and value flow. This is intentionally not an interpreter.
// Unknown bindings, calls, writes, or escaping values never become finite.
const {staticString,staticConditionalString,singleUseLocalStrings}=require('./static-paths.cjs');
const {pathObservations}=require('./path-observations.cjs');
const {field,localStorage}=require('./storage-flow.cjs');
const {mediaEffects}=require('./media-effects.cjs');
const {syntaxIndex,walk}=require('./script-mode.cjs');
const path=require('node:path').posix;
const norm=p=>p.replaceAll('\\','/'),id=n=>n?.type==='Identifier'?n.name:undefined,member=n=>n?.type==='MemberExpression'?(n.computed?n.property.value:n.property.name):undefined;
const literal=n=>n?.type==='Literal'&&typeof n.value==='string'?n.value:undefined;
const nodeKey=n=>n&&n.type+':'+n.start+':'+n.end;
const functions=new Set(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression']);
const domLookups=new Set(['getElementById','querySelector','querySelectorAll']);
function domLookupBinding(binding,parents){
  const call=binding.init;
  return binding.kind==='const'&&!binding.written&&!binding.ambiguous&&call?.type==='CallExpression'&&!call.optional&&
    domLookups.has(member(call.callee))&&call.arguments.length===1&&literal(call.arguments[0])!==undefined&&
    !binding.refs.some(ref=>parents.get(ref)?.shorthand);
}
const limit=128,finite=values=>values.length<=limit&&values.every(v=>typeof v==='string'&&v.length<=16384)?{kind:'strings',values:[...new Set(values)]}:null;
const dom=tags=>({kind:'dom',tags}),collection=tags=>({kind:'collection',tags});
function merge(a,b){if(!a||!b)return null;if(a.kind==='strings'&&b.kind==='strings')return finite([...a.values,...b.values]);if(a.kind===b.kind&&['dom','collection','media-url'].includes(a.kind))return {kind:a.kind,tags:[...new Set([...a.tags,...b.tags])]};if(a.kind===b.kind&&a.kind==='path')return a;if([a,b].every(v=>v.kind==='path'||v.kind==='strings'&&v.values.every(s=>!/[?#\\\s]/.test(s))))return {kind:'path'};return null;}
function lexical(ast){
  const {parents,nodes}=syntaxIndex(ast),bindings=[],declared=new Set(),byNode=new Map(),knownNames=new Set();
  const nearest=(n,test)=>{for(let p=n;p;p=parents.get(p))if(test(p))return p;return ast;};
  // ESLint Scope uses source ranges for reference ordering. Acorn's offsets
  // are authoritative; attach ranges without changing AST node identity.
  for(const n of nodes)if(Number.isInteger(n.start)&&Number.isInteger(n.end)&&!n.range)n.range=[n.start,n.end];
  const manager=require('eslint-scope').analyze(ast,{ecmaVersion:2022,sourceType:ast.sourceType||'script',optimistic:false,ignoreEval:false});
  for(const scope of manager.scopes)for(const v of scope.variables){
    knownNames.add(v.name);for(const token of v.identifiers)declared.add(token);
    const token=v.identifiers[0];if(!token)continue;
    const d=v.defs[0],node=d?.node,b={token,scope:scope.block,kind:'unknown',node,refs:[],ambiguous:v.defs.length!==1||v.identifiers.length!==1};
    if(d?.type==='Variable'&&node?.type==='VariableDeclarator'){
      b.init=node.init;if(d.parent?.kind==='const'&&node.id===token)b.kind='const';
      if(d.parent?.kind==='const'&&node.id.type==='ObjectPattern'){
        const property=node.id.properties.find(a=>a.value===token);
        if(typeof field(property)==='string'){b.kind='const-field';b.field=field(property);}
      }
    }else if(d?.type==='FunctionName'&&functions.has(node?.type))b.kind='function';
    else if(d?.type==='Parameter'&&functions.has(node?.type)){
      const index=node.params.findIndex(p=>p===token||p.type==='ArrayPattern'&&p.elements[0]===token);
      if(index>=0){b.index=index;b.kind=node.params[index]===token?'parameter':'entry-key';}
    }
    bindings.push(b);for(const t of v.identifiers)byNode.set(t,b);
    for(const r of v.references){const n=r.identifier;byNode.set(n,b);if(v.identifiers.includes(n))continue;b.refs.push(n);
      if(r.isWrite()&&!r.init){b.written=true;let target=n,p=parents.get(target);while(p&&['ArrayPattern','ObjectPattern','Property','RestElement','AssignmentPattern'].includes(p.type)){target=p;p=parents.get(p);}(b.writes||=[]).push({ref:n,target,parent:p});}
    }
  }
  // A dynamically unresolved reference to a declared name must never be
  // mistaken for a built-in global or evidence of an unused function.
  const unresolved=new Set();for(const scope of manager.scopes)for(const r of scope.through)if(!r.resolved&&knownNames.has(r.identifier.name))unresolved.add(r.identifier.name);
  for(const b of bindings)if(unresolved.has(b.token.name))b.ambiguous=true;
  const unknown={kind:'unknown',ambiguous:true,written:true,refs:[]};
  const resolve=(node,name=id(node))=>node?.type==='Identifier'&&node.name===name?(byNode.get(node)||(knownNames.has(name)?unknown:null)):null;
  return {parents,nodes,bindings,resolve,nearest,declared};
}
function propertyReadOnly(access,parents){
  let target=access,parent=parents.get(target);
  while(['ArrayPattern','ObjectPattern','Property','RestElement','AssignmentPattern'].includes(parent?.type)){
    if(parent.type==='Property'&&parents.get(parent)?.type!=='ObjectPattern'||
      parent.type==='AssignmentPattern'&&parent.right===target)break;
    target=parent;parent=parents.get(target);
  }
  return !(parent?.type==='UpdateExpression'||parent?.type==='UnaryExpression'&&parent.operator==='delete'||
    ['AssignmentExpression','ForInStatement','ForOfStatement'].includes(parent?.type)&&parent.left===target||
    ['CallExpression','NewExpression'].includes(parent?.type)&&parent.callee===access||
    parent?.type==='TaggedTemplateExpression'&&parent.tag===access);
}
function privateObjectKeys(ast,keepNames,keepBindings,{privateProgram=false}={}){
  const {parents,nodes,bindings,resolve}=lexical(ast);
  const edits=[],mappings=[];
  if(nodes.some(n=>n.type==='WithStatement'||['eval','Function'].includes(id(n)??literal(n))))return {edits,mappings};
  function knownTimerCallback(callback){
    if(functions.has(callback?.type))return true;
    const binding=resolve(callback);
    if(!binding||binding.ambiguous||binding.written)return false;
    if(binding.kind==='function'||binding.kind==='const'&&functions.has(binding.init?.type))return true;
    const parent=parents.get(binding.node);
    return binding.kind==='parameter'&&binding.index===0&&parent?.type==='NewExpression'&&
      id(parent.callee)==='Promise'&&!resolve(parent.callee)&&parent.arguments[0]===binding.node;
  }
  const timers=new Set(['setTimeout','setInterval']);
  const programSafe=privateProgram&&!nodes.some(node=>{
    const name=member(node)??id(node)??literal(node);
    if(name==='constructor'&&node.type==='MemberExpression')return true;
    if(!timers.has(name))return false;
    const parent=parents.get(node);
    if(parent?.type==='MemberExpression'&&parent.property===node)return false;
    return parent?.type!=='CallExpression'||parent.callee!==node||!knownTimerCallback(parent.arguments[0]);
  });
  const safeName=/^[A-Za-z_$][\w$-]*$/;
  const reserved=new Set(Object.getOwnPropertyNames(Object.prototype).concat('prototype'));
  let nextName=0;
  for(const binding of bindings){
    if(binding.kind!=='const'||binding.scope.type==='Program'&&!programSafe||binding.ambiguous||binding.written||
      !binding.refs.length||binding.init?.type!=='ObjectExpression'||keepBindings.has(binding.token.name))continue;
    if(parents.get(parents.get(binding.node))?.type==='ExportNamedDeclaration')continue;
    const properties=new Map(),reads=new Map();
    let safe=true;
    for(const prop of binding.init.properties){
      const name=id(prop.key)??literal(prop.key);
      if(prop.type!=='Property'||prop.computed||prop.method||prop.kind!=='init'||
        !safeName.test(name||'')||properties.has(name)||name==='__proto__'){
        safe=false;break;
      }
      properties.set(name,prop);
    }
    if(!safe)continue;
    for(const reference of binding.refs){
      const access=parents.get(reference);
      if(access?.type!=='MemberExpression'||access.object!==reference){safe=false;break;}
      const name=access.computed?staticString(access.property):id(access.property);
      if(!properties.has(name)||!propertyReadOnly(access,parents)){safe=false;break;}
      const references=reads.get(name)||[];
      references.push(access);
      reads.set(name,references);
    }
    if(!safe)continue;
    for(const [name,references] of reads){
      const prop=properties.get(name);
      if(reserved.has(name)||keepNames.has(name)||['FunctionExpression','ArrowFunctionExpression','ClassExpression'].includes(prop.value.type))continue;
      let replacement;
      do{replacement='m'+(nextName++).toString(36);}while(properties.has(replacement)||reserved.has(replacement)||keepNames.has(replacement));
      const initial=prop.shorthand?replacement+':'+name:replacement;
      const rewrite=references.map(ref=>[ref.property.start,ref.property.end,ref.computed?JSON.stringify(replacement):replacement]);
      rewrite.push([prop.key.start,prop.key.end,initial]);
      if(rewrite.reduce((saved,[start,end,text])=>saved+end-start-text.length,0)<=0)continue;
      edits.push(...rewrite);
      mappings.push({binding:binding.token.name,bindingOffset:binding.token.start,original:name,replacement});
    }
  }
  if(programSafe){
    const occupied=new Set(nodes.filter(node=>node.type==='Identifier').map(node=>node.name));
    let nextBinding=0;
    for(const binding of bindings){
      const {token,refs,init}=binding;
      if(binding.scope.type!=='Program'||binding.kind!=='const'||binding.ambiguous||binding.written||
        !refs.length||!['Literal','ArrayExpression','ObjectExpression','NewExpression','CallExpression',
          'TemplateLiteral','BinaryExpression'].includes(init?.type)||
        keepNames.has(token.name)||keepBindings.has(token.name)||
        parents.get(parents.get(binding.node))?.type==='ExportNamedDeclaration'||
        refs.some(ref=>parents.get(ref)?.shorthand||parents.get(ref)?.type==='ExportSpecifier'))continue;
      let replacement;
      do{replacement='v'+(nextBinding++).toString(36);}while(occupied.has(replacement)||keepNames.has(replacement));
      if(replacement.length>=token.name.length)continue;
      occupied.add(replacement);
      for(const node of new Set([token,...refs]))edits.push([node.start,node.end,replacement]);
      mappings.push({kind:'js-binding',binding:token.name,bindingOffset:token.start,original:token.name,replacement});
    }
  }
  return {edits,mappings};
}
function analyzeScript(ast,file,context){
  const proofs=new Map(),idDomains=new Map(),selectorDomains=new Map(),edges=[],protectedPaths=new Set();
  const open={proofs,idDomains,selectorDomains,edges,protectedPaths,dictionaryCandidates:[],closed:false,diagnostics:{boundedScope:false}};
  if(!context.closed)return open;
  const L=lexical(ast),{parents,nodes,bindings,resolve}=L;
  if(nodes.length>100000)return open;
  let budget=100000;
  const builtin=(n,name)=>id(n)===name&&!resolve(n,name),globalMember=(n,base,k)=>member(n)===k&&builtin(n.object,base);
  const functionBindings=new Map(),bindingCounts=new Map(),namedAccesses=new Set(),externalUses=new Map();
  for(const binding of bindings){
    const name=binding.token.name;
    bindingCounts.set(name,(bindingCounts.get(name)||0)+1);
    if(binding.kind==='function'&&!binding.ambiguous&&!binding.written&&!functionBindings.has(binding.node)){
      functionBindings.set(binding.node,binding);
    }
  }
  for(const node of nodes){
    const name=literal(node);
    if(name!==undefined)namedAccesses.add(name);
    if(node.type==='MemberExpression'&&['window','globalThis','self'].includes(id(node.object))){
      namedAccesses.add(member(node));
    }
  }
  const functionBinding=n=>functionBindings.get(n);
  function externalString(node,binding){
    if(!binding)return context.classicStrings?.get(id(node));
    if(!binding.ambiguous&&!binding.written)return context.importedStrings?.get(binding.token);
    return undefined;
  }
  const directCall=(ref,b)=>{const p=parents.get(ref);return p?.type==='CallExpression'&&p.callee===ref&&!p.optional?p:null;};
  const rootScope=b=>b?.scope?.type==='Program';
  function externalUse(binding){
    if(!rootScope(binding)||!context.otherText.length)return false;
    const name=binding.token.name;
    if(!externalUses.has(name)){
      const reference=new RegExp('(^|[^\\w$])'+name.replace(/[$]/g,'\\$&')+'(?=$|[^\\w$])');
      externalUses.set(name,context.otherText.some(source=>reference.test(source)));
    }
    return externalUses.get(name);
  }
  // Only an isolated script with no unknown executable markup gets project
  // reachability proofs. Public callers outside the scanned project are not
  // part of this model; exported or escaped functions remain opaque.
  const dynamicGlobal=nodes.some(n=>n.type==='WithStatement'||n.type==='Identifier'&&['eval','Function','Reflect'].includes(n.name)||n.type==='MemberExpression'&&n.computed&&['window','globalThis','self','document'].includes(id(n.object))&&typeof member(n)!=='string');
  const unsafeBuiltinMutation=nodes.some(n=>n.type==='AssignmentExpression'&&n.left.type==='MemberExpression'&&(['prototype','__proto__'].includes(member(n.left.object))||['prototype','__proto__'].includes(member(n.left))||['Object','Array','String','URL','Document','Element','fetch','document','location'].includes(member(n.left))&&['window','globalThis','self'].includes(id(n.left.object)))||n.type==='CallExpression'&&['defineProperty','defineProperties','setPrototypeOf'].includes(member(n.callee)));
  const builtinAlias=nodes.some(n=>n.type==='Identifier'&&['fetch','URL','document','Object','Array','String'].includes(n.name)&&!resolve(n)&&!((parents.get(n)?.type==='MemberExpression'&&parents.get(n).object===n)||(['CallExpression','NewExpression'].includes(parents.get(n)?.type)&&parents.get(n).callee===n)||parents.get(n)?.type==='MemberExpression'&&parents.get(n).property===n&&!parents.get(n).computed));
  const escapedApi=nodes.some(n=>n.type==='MemberExpression'&&['fetch','URL','querySelector','querySelectorAll','getElementById','getAttribute','setAttribute','createElement','insertAdjacentHTML'].includes(member(n))&&!(parents.get(n)?.type==='CallExpression'&&parents.get(n).callee===n||parents.get(n)?.type==='NewExpression'&&parents.get(n).callee===n));
  const globalAlias=nodes.some(n=>n.type==='Identifier'&&['window','globalThis','self'].includes(n.name)&&!(parents.get(n)?.type==='MemberExpression'&&parents.get(n).object===n));
  const namedAccess=b=>namedAccesses.has(b.token.name);
  const exported=n=>['ExportNamedDeclaration','ExportDefaultDeclaration'].includes(parents.get(n)?.type);
  const privateBinding=b=>b?.token&&!b.written&&!b.ambiguous&&!externalUse(b)&&!exported(b.node)&&
    !exported(parents.get(b.node));
  function localCalls(callee){
    const binding=resolve(callee);
    if(binding?.kind!=='function'||!privateBinding(binding)||namedAccess(binding)||!binding.refs.length)return null;
    const sites=binding.refs.map(ref=>directCall(ref,binding));
    return sites.every(Boolean)?{sites,params:binding.node.params}:null;
  }
  const dormant=new Set();
  if(context.closed&&!dynamicGlobal&&!unsafeBuiltinMutation&&!globalAlias&&!builtinAlias&&!escapedApi)for(const b of bindings)if(b.kind==='function'&&b.node.type==='FunctionDeclaration'&&!b.ambiguous&&!b.written&&!b.refs.length&&!externalUse(b)&&!namedAccess(b)&&!exported(b.node))dormant.add(b.node);
  const inactive=n=>{for(let p=n;p;p=parents.get(p))if(dormant.has(p))return true;return false;};
  const active=nodes.filter(n=>!inactive(n));
  const dynamicMarkup=active.some(n=>n.type==='AssignmentExpression'&&['innerHTML','outerHTML'].includes(member(n.left))||n.type==='CallExpression'&&['write','writeln','insertAdjacentHTML','createContextualFragment','parseFromString'].includes(member(n.callee))||n.type==='CallExpression'&&globalMember(n.callee,'document','createElement')&&(!literal(n.arguments[0])||literal(n.arguments[0]).toLowerCase()==='script')||n.type==='CallExpression'&&globalMember(n.callee,'document','createElementNS')||n.type==='ImportExpression'||n.type==='ImportDeclaration'&&!context.safeImports?.has(n)||n.type==='NewExpression'&&['Worker','SharedWorker','Image','Audio','XMLHttpRequest','WebSocket','EventSource'].includes(id(n.callee))||n.type==='CallExpression'&&['require','importScripts'].includes(id(n.callee)));
  let closed=context.closed&&!dynamicGlobal&&!dynamicMarkup&&!unsafeBuiltinMutation&&!globalAlias&&!builtinAlias&&!escapedApi;
  function numeric(n,seen=new Set()){if(!n||seen.has(n)||seen.size>24)return false;const next=new Set(seen);next.add(n);if(n.type==='Literal'&&typeof n.value==='number')return true;if(n.type==='UnaryExpression'&&['+','-','~'].includes(n.operator))return true;if(n.type==='BinaryExpression'){if(['-','*','/','%','**','<<','>>','>>>','&','|','^'].includes(n.operator))return true;if(n.operator==='+')return numeric(n.left,next)&&numeric(n.right,next);}if(n.type==='Identifier'){const b=resolve(n);if(!b?.init||!numeric(b.init,next))return false;return (b.writes||[]).every(({ref,target,parent:p})=>{if(target!==ref||!p)return false;if(p.type==='UpdateExpression')return ['++','--'].includes(p.operator);if(p.type==='AssignmentExpression')return p.operator==='='?numeric(p.right,next):['-=','*=','/=','%=','**=','<<=','>>=','>>>=','&=','|=','^='].includes(p.operator)||p.operator==='+='&&numeric(p.right,next);return false;});}return false;}
  const unsafeComputedWrite=active.some(n=>n.type==='AssignmentExpression'&&n.left.type==='MemberExpression'&&n.left.computed&&member(n.left)===undefined&&!numeric(n.left.property)||n.type==='CallExpression'&&n.callee.type==='MemberExpression'&&n.callee.computed&&member(n.callee)===undefined);
  const unsafeObjectWrite=active.some(n=>n.type==='CallExpression'&&globalMember(n.callee,'Object','assign')&&n.arguments.slice(1).some(a=>a.type!=='ObjectExpression'||a.properties.some(p=>p.type!=='Property'||p.computed||['src','srcset','href','poster','id','className','classList','dataset','innerHTML','outerHTML'].includes(id(p.key)??literal(p.key)))));
  const unsafeMutation=active.some(n=>n.type==='AssignmentExpression'&&n.left.type==='Identifier'&&!resolve(n.left)&&['fetch','URL','document','location','Object','Array','String'].includes(n.left.name)||['UpdateExpression','UnaryExpression'].includes(n.type)&&(n.type==='UpdateExpression'||n.operator==='delete')&&n.argument?.type==='MemberExpression'&&['src','srcset','href','poster','id','className','classList','dataset','innerHTML','outerHTML'].includes(member(n.argument)));
  if(unsafeComputedWrite||unsafeObjectWrite||unsafeMutation)closed=false;
  const attrWrites=new Map(),allWrites=[],classChanges=[];let unknownAttrs=false;
  function recordWrite(n,k,receiver,value){if(typeof k!=='string'){unknownAttrs=true;return;}k=k.toLowerCase();const a=attrWrites.get(k)||[];a.push({n,receiver,value});attrWrites.set(k,a);allWrites.push({n,k,receiver,value});}
  for(const n of active){
    if(n.type==='AssignmentExpression'&&n.left.type==='MemberExpression'){
      const k=member(n.left),o=n.left.object;
      if(member(o)==='dataset'){if(typeof k!=='string')unknownAttrs=true;else recordWrite(n,'data-'+k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()),o.object,n.right);}
      else if(['src','srcset','href','poster','id','className','classList'].includes(k))recordWrite(n,k,o,n.right);
    }
    if(n.type==='CallExpression'&&['add','remove','toggle','replace'].includes(member(n.callee))&&member(n.callee.object)==='classList')for(const a of n.arguments.slice(0,member(n.callee)==='toggle'?1:undefined))classChanges.push(literal(a));
    if(n.type==='CallExpression'&&['setAttribute','removeAttribute','toggleAttribute','setAttributeNS','removeAttributeNS'].includes(member(n.callee))){const k=literal(n.arguments[0]);recordWrite(n,k,n.callee.object,n.arguments[1]);}
    if(n.type==='MemberExpression'&&member(n)==='dataset'&&!(parents.get(n)?.type==='MemberExpression'&&parents.get(n).object===n))unknownAttrs=true;
    if(n.type==='UnaryExpression'&&n.operator==='delete'&&member(n.argument?.object)==='dataset')unknownAttrs=true;
  }
  const tagAttr=(t,k)=>t.attrs.find(a=>a.name===k)?.value;
  const opaqueAttr=v=>typeof v==='string'&&/[&<]/.test(v);
  const eq=(a,b)=>typeof a==='string'&&(opaqueAttr(a)||a.toLowerCase()===b.toLowerCase());
  const treeWrites=new Set(['append','appendChild','prepend','before','after','replaceWith','replaceChild',
    'replaceChildren','insertBefore','insertAdjacentElement','moveBefore','adoptNode','importNode','cloneNode','surroundContents',
    'setHTML','setHTMLUnsafe','attachShadow','insertNode','extractContents']);
  function freshContainer(argument){
    const binding=resolve(argument);
    const init=binding?.kind==='const'&&!binding.written&&!binding.ambiguous?binding.init:argument;
    return init?.type==='CallExpression'&&globalMember(init.callee,'document','createElement')&&
      init.arguments.length===1&&['div','span'].includes(literal(init.arguments[0])?.toLowerCase());
  }
  const stableAncestry=context.imageAncestors&&!active.some(node=>{
    const operation=member(node);
    if(!treeWrites.has(operation))return false;
    const call=parents.get(node);
    return !(['append','appendChild'].includes(operation)&&call?.type==='CallExpression'&&call.callee===node&&
      call.arguments.length&&call.arguments.every(freshContainer));
  });
  const escapedClasses=stableAncestry&&active.some(node=>{
    if(['setAttributeNode','setAttributeNodeNS','getAttributeNode','getAttributeNodeNS'].includes(member(node)))return true;
    if(member(node)!=='classList')return false;
    const operation=parents.get(node),call=parents.get(operation);
    return operation?.object!==node||call?.type!=='CallExpression'||call.callee!==operation||
      !['add','remove','toggle','replace','contains','item'].includes(member(operation));
  });
  const classWrites=[...(attrWrites.get('classname')||[]),...(attrWrites.get('class')||[])];
  function select(selector){
    // Support simple final compounds; ignore ancestor restrictions to obtain
    // a conservative superset of possible DOM nodes.
    if(typeof selector!=='string'||selector.length>512||/[\\:]/.test(selector))return null;
    let result=[];
    for(const part of selector.split(',')){
      const last=part.trim().split(/\s+|>/).at(-1);if(!last||!/^(?:[A-Za-z][\w-]*|\*)?(?:[.#][A-Za-z_][\w-]*|\[[A-Za-z][\w-]*(?:=(?:"[^"<>]*"|'[^'<>]*'))?\])*$/.test(last))return null;
      const type=/^[A-Za-z][\w-]*/.exec(last)?.[0].toLowerCase();
      const prefix=part.trim().slice(0,-last.length);
      const pictureOnly=stableAncestry&&type==='img'&&/(?:^|[\s>])picture(?:\s+|\s*>\s*)$/i.test(prefix);
      const ancestorClass=stableAncestry&&!escapedClasses&&!unknownAttrs&&type==='img'?
        /^\.([A-Za-z_][\w-]*)(?:\s+|\s*>\s*)$/.exec(prefix)?.[1].toLowerCase():undefined;
      const stableClass=ancestorClass&&!classChanges.some(c=>c===undefined||c.toLowerCase()===ancestorClass)&&
        !classWrites.some(w=>w.n.operator&&w.n.operator!=='='||literal(w.value)===undefined||literal(w.value).toLowerCase().split(/\s+/).includes(ancestorClass));
      const attrs=[...last.matchAll(/\[([A-Za-z][\w-]*)(?:=(["'])(.*?)\2)?\]/g)];
      const plain=last.replace(/\[[^\]]*\]/g,'');
      let cs=[...plain.matchAll(/\.([A-Za-z_][\w-]*)/g)].map(m=>m[1]),is=[...plain.matchAll(/#([A-Za-z_][\w-]*)/g)].map(m=>m[1]);
      if(classChanges.some(v=>v===undefined||cs.includes(v))||classWrites.some(w=>literal(w.value)===undefined||literal(w.value).split(/\s+/).some(c=>cs.includes(c))))cs=[];
      if((attrWrites.get('id')||[]).length)is=[];
      const safeAttrs=attrs.filter(a=>!unknownAttrs&&!(attrWrites.get(a[1].toLowerCase())||[]).length);
      result.push(...context.tags.filter(t=>{
        const ancestors=stableAncestry?context.imageAncestors.get(t):null;
        if(ancestors&&(pictureOnly&&!ancestors.picture||stableClass&&!ancestors.unmodeledClass&&!ancestors.classes.has(ancestorClass)))return false;
        return (!type||t.name===type)&&cs.every(c=>opaqueAttr(tagAttr(t,'class'))||tagAttr(t,'class')?.split(/\s+/).some(v=>eq(v,c)))&&
          is.every(i=>eq(tagAttr(t,'id'),i))&&safeAttrs.every(a=>t.attrs.some(x=>x.name===a[1].toLowerCase()&&(a[3]===undefined||eq(x.value,a[3]))));
      }));
    }
    return [...new Set(result)];
  }
  const allDom=()=>dom(context.tags);
  const tree=stableAncestry?context.domParents:null;
  const tagsByStart=tree?new Map(context.documentTags.filter(tag=>tree.has(tag.start)).map(tag=>[tag.start,tag])):null;
  const treeTags=tags=>tree&&tags.every(tag=>tagsByStart.get(tag.start)===tag);
  function descendants(tags,roots){
    if(!treeTags(tags)||!treeTags(roots))return tags;
    const starts=new Set(roots.map(tag=>tag.start));
    return tags.filter(tag=>{
      for(let start=tree.get(tag.start);start!==undefined;start=tree.get(start))if(starts.has(start))return true;
      return false;
    });
  }
  function knownReceiverType(n){if(n?.type==='CallExpression'&&globalMember(n.callee,'document','querySelector')){const s=literal(n.arguments[0]);return s&&/^[A-Za-z][\w-]*(?=\[|$)/.exec(s)?.[0].toLowerCase();}return undefined;}
  function attributeValues(receiver,k,depth){
    if(!closed||unknownAttrs||typeof k!=='string'||receiver?.kind!=='dom'||!receiver.tags.length)return null;
    const writes=attrWrites.get(k)||[];
    if(writes.some(w=>{const type=knownReceiverType(w.receiver);return !type||receiver.tags.some(t=>t.name===type);}))return null;
    const values=[];for(const t of receiver.tags){const v=tagAttr(t,k);if(v==null)return null;if(v.includes('<?')||v.includes('&')||v.length>16384)return null;values.push(v);}return finite(values);
  }
  function entryKeys(fn){
    const call=parents.get(fn);if(call?.type!=='CallExpression'||member(call.callee)!=='forEach'||call.arguments[0]!==fn)return null;
    const entries=call.callee.object;if(entries?.type!=='CallExpression'||!globalMember(entries.callee,'Object','entries')||entries.arguments.length!==1)return null;
    const o=entries.arguments[0],b=resolve(o),init=b?.init;
    if(b?.kind!=='const'||b.written||externalUse(b)||namedAccess(b)||b.refs.length!==1||b.refs[0]!==o||init?.type!=='ObjectExpression')return null;
    const keys=[];for(const p of init.properties){if(p.type!=='Property'||p.computed||p.kind!=='init'||p.method||p.shorthand)return null;const k=id(p.key)??literal(p.key);if(k===undefined||k==='__proto__')return null;keys.push(k);}return finite(keys);
  }
  function parameter(b,depth,seen){
    const fn=b.node;
    if(b.kind==='entry-key')return entryKeys(fn);
    if(b.index!==0&&fn.type!=='FunctionDeclaration')return null;
    const p=parents.get(fn);
    if(p?.type==='CallExpression'&&p.arguments[0]===fn&&member(p.callee)==='forEach'&&
      p.callee.object.type==='ArrayExpression'&&p.callee.object.elements.every(element=>literal(element)!==undefined)){
      return finite(p.callee.object.elements.map(literal));
    }
    if(p?.type==='CallExpression'&&p.arguments[0]===fn&&['forEach','map','filter','some','every','find'].includes(member(p.callee))){const c=value(p.callee.object,depth+1,seen);return c?.kind==='collection'?dom(c.tags):null;}
    if(p?.type==='CallExpression'&&p.arguments[1]===fn&&member(p.callee)==='addEventListener'){const c=value(p.callee.object,depth+1,seen);return c?.kind==='dom'?{kind:'event',target:c}:null;}
    const f=functionBinding(fn);if(!f||f.written||externalUse(f)||namedAccess(f)||exported(fn)||!f.refs.length||!closed)return null;
    let d=null;
    for(const ref of f.refs){const call=directCall(ref,f),parent=parents.get(ref);let next;
      if(call)next=value(call.arguments[b.index],depth+1,seen);
      else if(b.index===0&&parent?.type==='CallExpression'&&parent.arguments[1]===ref&&member(parent.callee)==='addEventListener'){const c=value(parent.callee.object,depth+1,seen);next=c?.kind==='dom'?{kind:'event',target:c}:null;}
      else return null;
      if(!next)return null;if(!d)d=next;else if(d.kind==='event'&&next.kind==='event'){const target=merge(d.target,next.target);if(!target)return null;d={kind:'event',target};}else {d=merge(d,next);if(!d)return null;}
    }return d;
  }
  const storage=localStorage(L,{privateBinding,propertyReadOnly:node=>propertyReadOnly(node,parents)});
  function readSlot(stored,key,depth,seen){
    const expressions=storage.origins(stored,key);
    if(!expressions)return null;
    let result=null;
    for(const expression of expressions){
      const next=value(expression,depth+1,seen);
      if(!next)return null;
      result=result?merge(result,next):next;
      if(!result)return null;
    }
    return result;
  }
  function storedRecord(binding,depth,seen){
    if(!binding||depth>24)return null;
    const decl=parents.get(binding.node),loop=parents.get(decl);
    if(loop?.type==='ForOfStatement'&&loop.left===decl){
      const stored=storage.sequence(resolve(loop.right));
      if(!stored)return null;
      // Only a copy of the modeled NodeList can invoke native Array.map.
      if(stored.mapper){
        const input=stored.mapper.callee.object;
        if(input.type!=='ArrayExpression'||value(input,depth+1,seen)?.kind!=='collection')return null;
      }
      return stored;
    }
    return binding.init?.type==='Identifier'?value(binding.init,depth+1,seen)?.storage:null;
  }
  const values=new WeakMap();
  function value(n,depth=0,seen=new Set()){
    if(!n||depth>24||seen.has(n))return null;
    if(values.has(n))return values.get(n);
    const result=readValue(n,depth,seen);
    if(result||depth===0)values.set(n,result);
    return result;
  }
  function readValue(n,depth,seen){
    if(--budget<0||!n||depth>24||seen.has(n))return null;const next=new Set(seen);next.add(n);
    const s=staticString(n);if(s!==undefined)return finite([s]);
    if(n.type==='Identifier'){
      const b=resolve(n),external=externalString(n,b);
      if(external!==undefined)return finite([external]);
      if(!b||b.written||b.ambiguous)return null;
      if(externalUse(b))return null;
      if(['const','const-field'].includes(b.kind)){
        const stored=storedRecord(b,depth,next);
        if(stored)return b.kind==='const-field'?readSlot(stored,b.field,depth,next):{kind:'record',storage:stored};
      }
      if(b.kind==='const'&&b.init&&b.node.end<=n.start)return value(b.init,depth+1,next);
      if(['parameter','entry-key'].includes(b.kind))return parameter(b,depth,next);
      return null;
    }
    if(n.type==='ConditionalExpression'||n.type==='LogicalExpression')return merge(value(n.consequent||n.left,depth+1,next),value(n.alternate||n.right,depth+1,next));
    if(n.type==='BinaryExpression'&&n.operator==='+'||n.type==='TemplateLiteral'){
      const parts=n.type==='BinaryExpression'?[n.left,n.right]:n.quasis.flatMap((q,i)=>i<n.expressions.length?[q.value.cooked,n.expressions[i]]:[q.value.cooked]);
      let d=finite(['']);for(const part of parts){const v=typeof part==='string'?finite([part]):value(part,depth+1,next);if(!v)return null;if(d.kind==='strings'&&v.kind==='strings'){if(d.values.length*v.values.length>limit)return null;d=finite(d.values.flatMap(a=>v.values.map(b=>a+b)));if(!d)return null;}else if([d,v].every(x=>x.kind==='path'||x.kind==='strings'&&x.values.every(t=>!/[?#\\\s]/.test(t))))d={kind:'path'};else return null;}return d;
    }
    if(n.type==='ArrayExpression'&&n.elements.length===1&&n.elements[0]?.type==='SpreadElement'){const d=value(n.elements[0].argument,depth+1,next);return d?.kind==='collection'?d:null;}
    if(n.type==='MemberExpression'){
      const k=member(n);
      if(k==='pathname'&&(builtin(n.object,'location')||globalMember(n.object,'window','location')))return {kind:'path'};
      if(k==='pathname'&&n.object?.type==='NewExpression'&&builtin(n.object.callee,'URL')&&literal(n.object.arguments[0])!==undefined&&member(n.object.arguments[1])==='src'&&globalMember(n.object.arguments[1].object,'document','currentScript'))return {kind:'path'};
      if(k==='currentTarget'){const d=value(n.object,depth+1,next);return d?.kind==='event'?d.target:null;}
      if(['parentElement','parentNode'].includes(k)){
        const d=value(n.object,depth+1,next);
        if(d?.kind!=='dom')return null;
        if(!treeTags(d.tags))return allDom();
        const tags=d.tags.map(tag=>tagsByStart.get(tree.get(tag.start)));
        return tags.every(Boolean)?dom([...new Set(tags)]):allDom();
      }
      if(member(n.object)==='dataset'&&typeof k==='string')return attributeValues(value(n.object.object,depth+1,next),'data-'+k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()),depth);
      if(k==='currentSrc'){const d=value(n.object,depth+1,next);if(d?.kind==='dom'&&d.tags.length&&d.tags.every(t=>['img','video','audio'].includes(t.name)))return {kind:'media-url',tags:d.tags};}
      if(typeof k==='string'&&n.object?.type==='Identifier'){
        const binding=resolve(n.object);
        const stored=binding?.kind==='const'&&privateBinding(binding)&&storedRecord(binding,depth,next);
        if(stored)return readSlot(stored,k,depth,next);
      }
      return null;
    }
    if(n.type==='CallExpression'){
      const k=member(n.callee),obj=n.callee?.object;
      const lookup=['querySelector','querySelectorAll','getElementById'].includes(k);
      const root=lookup&&builtin(obj,'document'),scope=lookup&&!root?value(obj,depth+1,next):null;
      if(lookup&&(root||scope?.kind==='dom')){
        const d=value(n.arguments[0],depth+1,next);let tags=[];
        if(d?.kind==='strings'){for(const v of d.values){const found=k==='getElementById'?context.tags.filter(t=>(attrWrites.get('id')||[]).length||eq(tagAttr(t,'id'),v)):select(v);if(found===null)return null;tags.push(...found);}}
        else if(k==='getElementById')tags=context.tags.filter(t=>tagAttr(t,'id'));else return null;
        tags=[...new Set(tags)];
        if(scope&&k!=='getElementById')tags=descendants(tags,scope.tags);
        if(!tags.length)return null;
        return k==='querySelectorAll'?collection(tags):dom(tags);
      }
      if(k==='getAttribute'&&literal(n.arguments[0])!==undefined)return attributeValues(value(obj,depth+1,next),literal(n.arguments[0]).toLowerCase(),depth);
      if(k==='slice'&&value(obj,depth+1,next)?.kind==='path')return {kind:'path'};
      if(k==='replace'&&value(obj,depth+1,next)?.kind==='path'&&n.arguments[0]?.regex?.pattern==='\\/$'&&literal(n.arguments[1])==='')return {kind:'path'};
    }
    return null;
  }
  // Finite DOM attribute and object-key consumers can preserve only their
  // actual identifier values. The actual source expression stays unchanged.
  if(closed)for(const n of active)if(n.type==='CallExpression'&&['getElementById','querySelector','querySelectorAll','matches','closest'].includes(member(n.callee))){
    const arg=n.arguments[0];if(!arg||literal(arg)!==undefined)continue;const d=value(arg);
    if(d?.kind!=='strings')continue;
    if(member(n.callee)==='getElementById'&&d.values.every(v=>/^[A-Za-z_][\w-]*$/.test(v)))idDomains.set(nodeKey(arg),d.values);
    else if(d.values.every(v=>/^#[A-Za-z_][\w-]*$/.test(v)))selectorDomains.set(nodeKey(arg),d.values.map(v=>v.slice(1)));
  }
  function protect(n,targets,kind,extra={}){
    const keep=extra.preserve!==false;
    proofs.set(nodeKey(n),{offset:n.start,kind,targets:[...new Set(targets)],...extra});
    for(const target of targets){
      const fallback=extra.mediaFallbacks?.some(item=>item.target===target),preserve=keep&&!fallback;
      if(preserve)protectedPaths.add(target);
      edges.push({from:file,target,kind:fallback?'derived-media-fallback':kind,preserve,
        ...(extra.familyDirectory&&{familyDirectory:extra.familyDirectory})});
    }
  }
  function targetsFor(values){const targets=[];for(const v of values){if(!v||v.startsWith('#'))continue;if(/^(?:https?:\/\/|\/\/)/i.test(v)){try{const u=new URL(v,'https://example.invalid');if(/[%\\]/.test(u.pathname))return null;for(const p of context.paths)if(u.pathname.endsWith('/'+p))targets.push(p);continue;}catch{return null;}}if(/^(?:data|blob|mailto|tel):/i.test(v))continue;if(/^[a-z][\w+.-]*:/i.test(v))return null;if(!context.document&&!v.startsWith('/')||/[\\%&{}<>\s'\"]/.test(v))return null;const bare=v.split(/[?#]/,1)[0],p=path.normalize(bare.startsWith('/')?bare.slice(1):path.join(path.dirname(context.document),bare));if(p==='..'||p.startsWith('../'))return null;if(context.paths.has(p))targets.push(p);}return [...new Set(targets)];}
  const prefix=n=>n?.type==='BinaryExpression'&&n.operator==='+'?prefix(n.left):n?.type==='TemplateLiteral'?n.quasis[0].value.cooked:literal(n);
  const suffix=n=>n?.type==='BinaryExpression'&&n.operator==='+'?suffix(n.right):n?.type==='TemplateLiteral'?n.quasis.at(-1).value.cooked:literal(n);
  const existingBindings=singleUseLocalStrings(ast,walk,L);
  const localOnly=values=>values.every(v=>!!v&&!/^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(v)&&!/[\\%&{}<>\s'"]/.test(v));
  function existingLocal(n,absolute,depth=0){
    if(!n||depth>12)return false;
    if(n.type==='ConditionalExpression')return existingLocal(n.consequent,absolute,depth+1)&&existingLocal(n.alternate,absolute,depth+1);
    const v=existingBindings.get(n)?.value??staticString(n);
    const values=typeof v==='string'?[v]:staticConditionalString(existingBindings.get(n)?.node??n)?.values;
    return Boolean(values&&localOnly(values)&&(!absolute||values.every(value=>value.startsWith('/'))));
  }
  const existingAbsolute=n=>existingLocal(n,true);
  function finiteDirectoryFamily(arg,values,targets){
    if(targets.length!==values.length||targets.length<2)return null;
    const expression=existingBindings.get(arg)?.node??arg;
    let head,tail;
    if(expression.type==='TemplateLiteral'&&expression.expressions.length===1){
      head=expression.quasis[0].value.cooked;
      tail=expression.quasis[1].value.cooked;
    }else if(expression.type==='BinaryExpression'&&expression.operator==='+'&&expression.left.type==='BinaryExpression'&&expression.left.operator==='+'){
      head=literal(expression.left.left);
      tail=literal(expression.right);
    }
    if(!/^\/(?:[A-Za-z0-9_-]+\/)+$/.test(head||'')||!/^\.[a-z0-9]+$/i.test(tail||''))return null;
    const directory=head.slice(1,-1);
    if(!values.every(value=>value.startsWith(head)&&value.endsWith(tail)&&
      /^[-\w]+$/.test(value.slice(head.length,-tail.length))))return null;
    return directory;
  }
  // Relative fetch URLs use the document base, even after the script moves.
  // History mutations can change the base. Response URL reads can expose
  // the spelling of a rewritten request URL to application code.
  const stableFetchBase=/\.html?$/i.test(context.document||'')&&
    !nodes.some(n=>['history','navigation','pushState','replaceState'].includes(id(n)??member(n)??literal(n))||
      member(n)==='url'||n.type==='Property'&&(id(n.key)??literal(n.key))==='url');
  function scriptBase(n){const b=resolve(n);if(b?.kind!=='const'||b.written||!b.init)return false;const c=b.init,o=c.callee?.object;return c.type==='CallExpression'&&member(c.callee)==='replace'&&c.arguments[0]?.regex?.pattern==='\\/$'&&literal(c.arguments[1])===''&&member(o)==='pathname'&&o.object?.type==='NewExpression'&&builtin(o.object.callee,'URL')&&/^(?:\.\.?\/)+$/.test(literal(o.object.arguments[0])||'')&&member(o.object.arguments[1])==='src'&&globalMember(o.object.arguments[1].object,'document','currentScript');}
  function dictionaryRoute(call,arg){
    if(call.optional||call.arguments.length!==1||arg?.type!=='TemplateLiteral'||arg.expressions.length!==2||
      !scriptBase(arg.expressions[0])||arg.quasis[0].value.cooked!==''||arg.quasis[2].value.cooked!=='.json')return null;
    const directory=arg.quasis[1].value.cooked?.match(/^\/([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)\/$/)?.[1];
    if(!directory)return null;
    const prefix=path.normalize(path.join(path.dirname(file),
      literal(resolve(arg.expressions[0]).init.callee.object.object.arguments[0])));
    // The URL base still points to the project root after script relocation.
    // A subfolder base needs a separate deployment contract.
    if(prefix!=='.'&&prefix!=='./')return null;
    const memberAccess=parents.get(call),then=parents.get(memberAccess),fn=then?.arguments?.[0];
    if(member(memberAccess)!=='then'||memberAccess.object!==call||then?.type!=='CallExpression'||then.optional||
      then.callee!==memberAccess||then.arguments.length!==1||fn?.type!=='ArrowFunctionExpression'||fn.async||
      fn.params.length!==1||fn.params[0].type!=='Identifier'||fn.body?.type!=='CallExpression'||fn.body.optional||
      member(fn.body.callee)!=='json'||id(fn.body.callee.object)!==id(fn.params[0])||fn.body.arguments.length)return null;
    // A generated URL construction must be subject to the same lexical
    // constraints as the source URL constructor and document lookup.
    if(resolve({type:'Identifier',name:'URL'})||resolve({type:'Identifier',name:'document'}))return null;
    const targets=[...context.paths].filter(p=>path.dirname(p)===directory&&/^[A-Za-z0-9_-]+\.json$/.test(path.basename(p)));
    if(!targets.length||targets.length>limit)return null;
    const selector=arg.expressions[1],domain=value(selector);
    const finite=domain?.kind==='strings'&&domain.values.every(key=>targets.includes(directory+'/'+key+'.json'))?domain.values:null;
    const fallbackTargets=finite?[]:[...context.paths].filter(p=>path.extname(p).toLowerCase()==='.json'&&!targets.includes(p));
    const decode=!nodes.some(node=>id(node)==='decodeURI'||member(node)==='decodeURI'||literal(node)==='decodeURI');
    const selected=finite?finite.map(key=>directory+'/'+key+'.json'):targets;
    return {directory,targets,selected,fallbackTargets,decode,selector:{start:selector.start,end:selector.end,finite},
      base:{start:arg.expressions[0].start,end:arg.expressions[0].end}};
  }
  const localPathPattern=n=>/^\/(?!\/)[A-Za-z0-9_.-]+\//.test(prefix(n)||'')||n?.type==='TemplateLiteral'&&n.quasis[0].value.cooked===''&&scriptBase(n.expressions[0])&&/^\/(?!\/)[A-Za-z0-9_.-]+\//.test(n.quasis[1]?.value.cooked||'');
  const datasetName=n=>n?.type==='MemberExpression'&&member(n.object)==='dataset'&&typeof member(n)==='string'?'data-'+member(n).replace(/[A-Z]/g,c=>'-'+c.toLowerCase()):null;
  const urlSinks=active.filter(n=>n.type==='AssignmentExpression'&&['src','srcset','poster','href','data','xlink:href'].includes(member(n.left)));
  function sourceList(input,key){
    if(key!=='srcset')return [input];
    const candidates=input.split(',').map(part=>part.trim().match(/^(\S+)(?:\s+(?:[1-9]\d*w|(?:\d+(?:\.\d+)?|\.\d+)x))?$/));
    return candidates.every(Boolean)?candidates.map(match=>match[1]):null;
  }
  // A DOM-source family is finite only when every active write to its URL
  // attributes is a known literal or a bounded dataset value.
  const mediaTargets=new Set(context.mediaPaths),mediaWrites=[];let mediaClosed=closed&&!!context.document&&context.mediaComplete&&!active.some(n=>n.type==='CallExpression'&&globalMember(n.callee,'document','createElement')&&(!literal(n.arguments[0])||['img','video','audio','source'].includes(literal(n.arguments[0]).toLowerCase())));
  for(const n of urlSinks){const k=member(n.left);if(k==='href'||k==='data'||k==='xlink:href')continue;const receiver=value(n.left.object),v=value(n.right);if(receiver?.kind!=='dom'||v?.kind!=='strings'){mediaClosed=false;continue;}const t=targetsFor(v.values.flatMap(x=>k==='srcset'?x.split(',').map(p=>p.trim().split(/\s+/,1)[0]):[x]));if(!t){mediaClosed=false;continue;}mediaWrites.push({tags:receiver.tags,targets:t});for(const p of t)mediaTargets.add(p);}
  if(allWrites.some(w=>['src','srcset','poster'].includes(w.k)&&!urlSinks.includes(w.n)))mediaClosed=false;
  function possibleMediaSources(media){
    if(!context.scopeMedia||unknownAttrs)return mediaTargets;
    const selected=new Set(media.tags),targets=new Set();
    // Include all source elements when parentage is unknown. A DOM move can
    // change which picture or media element consults a source element.
    for(const tag of context.tags)if(tag.name==='source')selected.add(tag);
    for(const tag of selected)for(const attribute of tag.attrs){
      const {name,value:input}=attribute;
      if(!input||!(['src','srcset','poster'].includes(name)||context.assetAttributes.has(name)))continue;
      const urls=sourceList(input,name.endsWith('srcset')?'srcset':'src');
      const paths=urls&&targetsFor(urls);
      if(!paths)return mediaTargets;
      for(const path of paths)targets.add(path);
    }
    for(const write of mediaWrites)if(write.tags.some(tag=>selected.has(tag)))for(const path of write.targets)targets.add(path);
    return targets;
  }
  const mediaLoadEvent=node=>['load','loadeddata','loadedmetadata','canplay'].includes(literal(node));
  function unobservedFetch(call,receiver){
    const statement=parents.get(call);
    if(statement?.type==='ExpressionStatement')return true;
    if(statement?.type!=='ReturnStatement')return false;
    // The browser ignores a load listener's return value. A function that
    // escapes or has another caller can expose Response.url and must keep it.
    const handler=L.nearest(statement,node=>functions.has(node.type));
    let callback=handler;
    if(handler?.type==='FunctionDeclaration'){
      const binding=functionBinding(handler);
      if(binding?.refs.length!==1||externalUse(binding)||namedAccess(binding)||exported(handler))return false;
      callback=binding.refs[0];
    }else if(!functions.has(handler?.type))return false;
    const registration=parents.get(callback),callee=registration?.callee;
    return registration?.type==='CallExpression'&&!registration.optional&&registration.arguments[1]===callback&&
      member(callee)==='addEventListener'&&!callee.optional&&resolve(callee.object)===receiver&&mediaLoadEvent(registration.arguments[0]);
  }
  function isolatedFetchUses(call,receiver){
    if(unobservedFetch(call,receiver))return [call];
    const awaited=parents.get(call),declarator=parents.get(awaited);
    if(awaited?.type!=='AwaitExpression'||declarator?.type!=='VariableDeclarator'||declarator.init!==awaited)return null;
    const response=resolve(declarator.id);
    if(response?.kind!=='const'||response.written||response.ambiguous||externalUse(response)||!response.refs.length)return null;
    const allowed=[call];
    for(const ref of response.refs){
      const property=parents.get(ref),read=parents.get(property);
      if(property?.object!==ref||property.optional||!['arrayBuffer','blob','json','text'].includes(member(property))||
        read?.type!=='CallExpression'||read.optional||read.callee!==property||read.arguments.length)return null;
      allowed.push(property,read);
    }
    return allowed;
  }
  function derivedURL(n){
    const b=resolve(n);if(b?.kind!=='const'||b.written||externalUse(b)||!mediaClosed)return null;
    const init=b.init;if(init?.type!=='NewExpression'||!builtin(init.callee,'URL')||!globalMember(init.arguments[1],'document','baseURI'))return null;
    const mediaDomain=value(init.arguments[0]);
    if(mediaDomain?.kind!=='media-url')return null;
    let rule=null;
    for(const ref of b.refs){const p=parents.get(ref),q=parents.get(p);
      if(p?.type==='CallExpression'&&builtin(p.callee,'fetch')&&p.arguments[0]===ref)continue;
      if(member(p)!=='pathname'||p.object!==ref)return null;
      if(q?.type==='AssignmentExpression'&&q.left===p&&q.operator==='='){
        if(rule)return null;const r=q.right;if(r?.type!=='CallExpression'||member(r.callee)!=='replace'||member(r.callee.object)!=='pathname'||resolve(r.callee.object.object)!==b)return null;
        const re=r.arguments[0]?.regex,replace=literal(r.arguments[1]);
        // Accept only a bounded extension-family substitution, not arbitrary
        // user-supplied regular expressions. Capture and suffix are explicit.
        const m=re&&/^\\\/\(\[\^\/\]\+\)\\\.\(([A-Za-z0-9]+(?:\|[A-Za-z0-9]+)*)\)\$$/.exec(re.pattern);
        const dest=replace&&/^\/([A-Za-z0-9_/-]*)\$1((?:-[A-Za-z0-9]+)?(?:\.[A-Za-z0-9]+)+)$/.exec(replace);
        if(!m||!dest||!['','i'].includes(re.flags)||dest[1].split('/').some(x=>x==='..'||x==='.')||q.start>=n.start)return null;rule={extensions:m[1].split('|'),dir:dest[1],suffix:dest[2],insensitive:re.flags==='i',node:q};
      }else if(q?.type==='MemberExpression'&&member(q)==='replace'&&q.object===p)continue;
      else return null;
    }
    if(!rule)return null;
    const matchesExtension=extension=>rule.extensions.some(value=>
      rule.insensitive?value.toLowerCase()===extension.slice(1).toLowerCase():value===extension.slice(1));
    // The single pathname mutation and fetch must be sibling statements in
    // the same block, with no possible conditional/loop execution between.
    const stmt=x=>L.nearest(x,p=>p.type.endsWith('Statement')||p.type==='VariableDeclaration');
    const a=stmt(rule.node),f=stmt(n);if(parents.get(a)!==parents.get(f)||parents.get(a)?.type!=='BlockStatement')return null;
    const possibleSources=possibleMediaSources(mediaDomain),targets=[...possibleSources],pairs=[];
    for(const source of possibleSources){
      const extension=path.extname(source);
      if(!matchesExtension(extension))continue;
      const target=path.join(path.dirname(source),rule.dir,path.basename(source,extension)+rule.suffix);
      if(context.paths.has(target)){
        targets.push(target);
        pairs.push({source,target});
      }
    }
    const result={targets,init};
    if(!context.derivedRelocation||!pairs.length)return result;
    const originalRead=init.arguments[0],binding=resolve(originalRead);
    const alias=binding?.kind==='const'&&!binding.written&&!binding.ambiguous&&!externalUse(binding)&&binding.refs.includes(originalRead)?binding:null;
    const read=alias?.init??originalRead;
    const fetchCall=parents.get(n);
    const receiver=resolve(read?.object);
    const media=value(read?.object);
    if(read?.type!=='MemberExpression'||read.computed||member(read)!=='currentSrc'||!receiver||
      media?.kind!=='dom'||!media.tags.length||b.refs.length!==3||fetchCall.arguments.length!==1)return result;
    const fetchUses=isolatedFetchUses(fetchCall,receiver);
    if(!fetchUses)return result;
    const transfers=[],urls=[];
    const sourceTags=new Map();
    for(const tag of media.tags){
      if(tag.name!=='img'&&tagAttr(tag,'srcset'))return result;
      const mediaSources=context.mediaSources?.get(tag);
      if(mediaSources===null)return result;
      const sourceAttribute=tag.name==='img'?'srcset':'src';
      for(const source of mediaSources||[])sourceTags.set(source,sourceAttribute);
      for(const element of [tag,...(mediaSources||[])])for(const key of element===tag?['src','srcset']:[sourceAttribute]){
        const input=tagAttr(element,key);
        if(input){
          const values=sourceList(input,key);
          if(!values)return result;
          urls.push(...values);
        }
      }
    }
    for(const sink of urlSinks){
      const binding=resolve(sink.left.object),domain=value(sink.left.object);
      const sources=domain?.kind==='dom'?domain.tags.filter(element=>sourceTags.has(element)):[];
      const direct=domain?.kind==='dom'&&domain.tags.some(element=>media.tags.includes(element));
      if(binding!==receiver&&!sources.length&&!direct)continue;
      const key=member(sink.left),attribute=datasetName(sink.right);
      if(!binding||sources.length>0&&(domain.tags.length!==sources.length||sources.some(tag=>sourceTags.get(tag)!==key))||
        sink.operator!=='='||!['src','srcset'].includes(key)||!attribute||(key==='srcset')!==attribute.endsWith('srcset')||
        resolve(sink.right.object.object)!==binding||attrWrites.has(attribute))return result;
      const input=value(sink.right);
      if(input?.kind!=='strings')return result;
      for(const entry of input.values){
        const values=sourceList(entry,key);
        if(!values)return result;
        urls.push(...values);
      }
      transfers.push({sink,attribute});
    }
    const selected=new Set(),unchanged=new Set();
    for(const url of urls){
      if(!localOnly([url]))return result;
      const source=targetsFor([url]);
      if(source?.length!==1)return result;
      if(!matchesExtension(path.extname(source[0]))){unchanged.add(source[0]);continue;}
      const pair=pairs.find(candidate=>candidate.source===source[0]);
      if(!pair)return result;
      selected.add(pair);
    }
    if(!selected.size)return result;
    const replacement=rule.node.right.arguments[1];
    const eventTarget=receiver.init;
    const matchedEvent=member(eventTarget)==='currentTarget'&&value(eventTarget.object)?.kind==='event';
    result.relocation={input:originalRead,transfers,unchanged:[...unchanged],allowed:new Set([
      ...fetchUses,rule.node,rule.node.right,rule.node.right.callee,init,init.arguments[1],read,
      ...(matchedEvent?[eventTarget]:[]),
      ...b.refs.map(ref=>parents.get(ref)),
      ...transfers.flatMap(({sink})=>[sink,sink.left,sink.right,sink.right.object])
    ]),pairs:[...selected].map(pair=>({...pair,replacement:{start:replacement.start,end:replacement.end,value:literal(replacement)}}))};
    return result;
  }
  function proveDerivedRelocations(consumers){
    if(!consumers.length||consumers.some(([,proof])=>!proof.relocation))return false;
    const allowed=new Set();
    const reads=active.filter(node=>member(node)==='currentSrc');
    if(reads.some(node=>value(node)?.kind!=='media-url'||!propertyReadOnly(node,parents)))return false;
    const observers=pathObservations(reads,new Set(consumers.map(([,proof])=>proof.relocation.input)),L,{
      builtin,privateBinding,localCalls,propertyReadOnly:node=>propertyReadOnly(node,parents),storage
    });
    if(!observers)return false;
    for(const node of [...reads,...observers.allowed,...storage.approved])allowed.add(node);
    for(const [, {relocation}] of consumers){
      for(const node of relocation.allowed)allowed.add(node);
      for(const pair of relocation.pairs)pair.markers=observers.markers;
      relocation.markers=observers.markers;
    }
    if(!mediaEffects(active,allowed,L,{builtin,value,numeric,assetAttributes:context.assetAttributes,
      freshContainer,datasetName,localCalls,tags:context.tags,knownFetch:node=>proofs.has(nodeKey(node))}))return false;
    for(const {marker,call,input} of observers.tests)mediaMarkerTests.push({marker,start:call.start,end:call.end,
      inputStart:input.start,inputEnd:input.end,string:value(input)?.kind==='media-url'});
    return true;
  }
  // A dataset URL can move when every read of its named attribute is an
  // identity transfer to the same DOM receiver and no path spelling escapes.
  const rewriteableDataset=new Set(),datasetReads=new Map();let pathObserved=false;
  for(const n of nodes){const k=member(n),p=parents.get(n);
    if(n.type==='MemberExpression'&&['currentSrc','attributes','outerHTML','innerHTML','getAttributeNames','getAttributeNode','getAttributeNS','setAttributeNS'].includes(k))pathObserved=true;
    if(n.type==='MemberExpression'&&['src','srcset','poster','href'].includes(k)&&!(p?.type==='AssignmentExpression'&&p.left===n&&p.operator==='='))pathObserved=true;
    if(n.type==='CallExpression'&&['getAttribute','hasAttribute','setAttribute','removeAttribute','toggleAttribute'].includes(member(n.callee))){const a=literal(n.arguments[0]);if(a===undefined||['src','srcset','poster','href'].includes(a.toLowerCase())||a.toLowerCase().startsWith('data-'))pathObserved=true;}
    const attr=datasetName(n);if(!attr)continue;const reads=datasetReads.get(attr)||[];reads.push(n);datasetReads.set(attr,reads);
  }
  if(closed&&!unknownAttrs&&!pathObserved)for(const [attr,reads] of datasetReads){
    if(!/^data-[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*$/.test(attr)||attrWrites.has(attr))continue;
    if(!reads.every(n=>{const p=parents.get(n),a=n.object.object,b=p?.left?.object;return p?.type==='AssignmentExpression'&&p.operator==='='&&p.right===n&&['src','srcset','poster'].includes(member(p.left))&&a?.type==='Identifier'&&b?.type==='Identifier'&&resolve(a)&&resolve(a)===resolve(b)&&!resolve(a).ambiguous&&value(n)?.kind==='strings'&&value(b)?.kind==='dom';}))continue;
    rewriteableDataset.add(attr);
  }
  const derivedDataset=new Set();
  const mediaRelations=[],mediaMarkerTests=[];
  const domProofEdges=new Map();
  let derivedRelocationClosed=false;
  if(closed){
    const derivedConsumers=[];
    for(const n of nodes)if(inactive(n)&&((n.type==='AssignmentExpression'&&['src','srcset','poster','href','data','xlink:href'].includes(member(n.left)))||n.type==='CallExpression'&&builtin(n.callee,'fetch')||n.type==='NewExpression'&&builtin(n.callee,'URL')))protect(n,[],'unreferenced-function');
    for(const n of active){
      if(n.type==='AssignmentExpression'&&['src','srcset','poster','href','data','xlink:href'].includes(member(n.left))&&n.operator==='='){
        const k=member(n.left),v=value(n.right),receiver=value(n.left.object);if(receiver?.kind!=='dom')continue;
        if(v?.kind==='strings'){
          const targets=targetsFor(v.values.flatMap(x=>k==='srcset'?x.split(',').map(p=>p.trim().split(/\s+/,1)[0]):[x]));
          if(targets){
            const direct=n.left.object?.type==='CallExpression'&&['querySelector','getElementById'].includes(member(n.left.object.callee))&&
              builtin(n.left.object.callee.object,'document')&&literal(n.left.object.arguments[0])!==undefined;
            const start=edges.length;
            protect(n,targets,'finite-dom-url',{preserve:!(direct&&k!=='srcset'&&existingAbsolute(n.right)||rewriteableDataset.has(datasetName(n.right)))});
            domProofEdges.set(n,edges.slice(start));
          }
        }
        else if(k==='href'&&receiver.tags.every(t=>t.name==='link'&&tagAttr(t,'rel')==='canonical')&&/^https?:\/\/[A-Za-z0-9.-]+/i.test(prefix(n.right)||''))protect(n,[],'canonical-url');
      }
      if(n.type==='CallExpression'&&builtin(n.callee,'fetch')&&n.arguments.length){const arg=n.arguments[0],d=value(arg);
        if(d?.kind==='strings'){
          const targets=targetsFor(d.values);
          if(targets){
            let readsExternal=false;
            const external=(context.importedStrings?.size||context.classicStrings?.size)&&staticString(arg,0,identifier=>{
              const value=externalString(identifier,resolve(identifier));
              if(value!==undefined)readsExternal=true;
              return value;
            });
            const externalArgument=readsExternal&&typeof external==='string'&&d.values.length===1&&d.values[0]===external&&localOnly([external]);
            const absolute=existingAbsolute(arg)||externalArgument&&external.startsWith('/');
            const document=!absolute&&stableFetchBase&&(existingLocal(arg,false)||externalArgument)?context.document:null;
            const familyDirectory=!absolute&&!document?finiteDirectoryFamily(arg,d.values,targets):null;
            protect(n,targets,'finite-fetch',{localOnly:localOnly(d.values),preserve:!absolute&&!document,
              ...(document&&{document}),...(familyDirectory&&{familyDirectory}),
              ...(externalArgument&&(absolute||document)&&{staticArgument:external})});
          }
        }
        else if(d?.kind==='path'){
          const route=dictionaryRoute(n,arg);
          const end=suffix(arg),m=end&&/\.([A-Za-z0-9]+)$/.exec(end);
          if(route){
            protect(n,route.selected,'path-suffix-fetch',{localOnly:true,familyDirectory:route.directory,dictionaryRoute:route});
            // Unknown inputs keep their original URL. They may address JSON
            // outside the family by using path components such as `..`.
            for(const target of route.fallbackTargets){
              edges.push({from:file,target,kind:'path-suffix-fetch',preserve:true});protectedPaths.add(target);
            }
          }else if(m)protect(n,[...context.paths].filter(p=>path.extname(p).toLowerCase()==='.'+m[1].toLowerCase()),'path-suffix-fetch',{localOnly:localPathPattern(arg)});
        }
        else {const derived=derivedURL(arg);if(derived)derivedConsumers.push([n,derived]);}
      }
    }
    for(const [,proof] of derivedConsumers)if(proof.relocation){
      mediaRelations.push(...proof.relocation.pairs,...proof.relocation.unchanged.map(target=>({source:target,target})));
    }
    const canRelocate=!context.verifyDestinations&&proveDerivedRelocations(derivedConsumers);
    derivedRelocationClosed=canRelocate;
    if(canRelocate&&urlSinks.length){
      for(const [,proof] of derivedConsumers)for(const {attribute,sink} of proof.relocation.transfers){
        rewriteableDataset.add(attribute);
        derivedDataset.add(attribute);
        const urlProof=proofs.get(nodeKey(sink));
        if(urlProof)urlProof.preserve=false;
        for(const edge of domProofEdges.get(sink)||[])edge.preserve=false;
      }
    }
    for(const [node,proof] of derivedConsumers){
      const pairs=canRelocate?proof.relocation.pairs:[],targets=canRelocate?
        [...proof.relocation.unchanged,...pairs.flatMap(pair=>[pair.source,pair.target])]:proof.targets;
      const mediaFallbacks=canRelocate?proof.relocation.unchanged.map(target=>({target,markers:proof.relocation.markers})):[];
      protect(node,targets,'derived-media-url',{derivedPairs:pairs,mediaFallbacks});
      protect(proof.init,targets,'derived-media-url',{mediaFallbacks});
    }
  }
  const dictionaryCandidates=[];
  if(closed)for(const b of bindings){
    if(b.kind!=='const'||b.written||b.ambiguous||externalUse(b)||namedAccess(b)||!b.refs.length||bindingCounts.get(b.token.name)!==1)continue;
    const awaited=b.init?.type==='AwaitExpression'?b.init.argument:null;
    if(awaited?.type!=='CallExpression'||member(awaited.callee)!=='then'||awaited.arguments.length!==1)continue;
    const fetchCall=awaited.callee.object,fn=awaited.arguments[0];
    if(fetchCall?.type!=='CallExpression'||!builtin(fetchCall.callee,'fetch')||fn?.type!=='ArrowFunctionExpression'||fn.params.length!==1||fn.params[0].type!=='Identifier'||fn.body?.type!=='CallExpression'||member(fn.body.callee)!=='json'||id(fn.body.callee.object)!==fn.params[0].name||fn.body.arguments.length)continue;
    const proof=proofs.get(nodeKey(fetchCall));if(!proof?.localOnly||!proof.targets.length||!proof.targets.every(p=>p.toLowerCase().endsWith('.json')))continue;
    const keys=new Set(),attrs=new Set(),attrReads=new Set();let valid=true;
    for(const ref of b.refs){const m=parents.get(ref),p=parents.get(m);if(m?.type!=='MemberExpression'||m.object!==ref||p?.type==='AssignmentExpression'&&p.left===m||p?.type==='UpdateExpression'||p?.type==='UnaryExpression'&&p.operator==='delete'||p?.type==='CallExpression'&&p.callee===m){valid=false;break;}
      const k=member(m);if(typeof k==='string'){keys.add(k);continue;}
      const a=m.property;if(a?.type!=='MemberExpression'||member(a.object)!=='dataset'||typeof member(a)!=='string'){valid=false;break;}
      const attr='data-'+member(a).replace(/[A-Z]/g,c=>'-'+c.toLowerCase()),v=value(a);
      if(v?.kind!=='strings'){valid=false;break;}attrs.add(attr);attrReads.add(a);for(const k of v.values)keys.add(k);
    }
    if(!valid||!keys.size||[...keys].some(k=>!/^[_A-Za-z][\w]*$/.test(k)||['__proto__','prototype','constructor'].includes(k)))continue;
    // Every read of an inferred key attribute must be the tracked dictionary
    // lookup. Presence selectors are harmless; value-dependent selectors are
    // checked at project level before permitting a rewrite.
    for(const n of active){if(n.type==='MemberExpression'&&member(n.object)==='dataset'&&typeof member(n)==='string'&&attrs.has('data-'+member(n).replace(/[A-Z]/g,c=>'-'+c.toLowerCase()))&&!attrReads.has(n))valid=false;
      if(n.type==='CallExpression'&&['getAttribute','getAttributeNS','setAttribute','removeAttribute','toggleAttribute','setAttributeNS','removeAttributeNS'].includes(member(n.callee))&&(!literal(n.arguments[0])||attrs.has(literal(n.arguments[0]).toLowerCase())))valid=false;
    }
    if(valid){
      const readPaths=[];
      let exclusive=active.every(n=>n===fetchCall||n.type!=='CallExpression'||
        !builtin(n.callee,'fetch')&&member(n.callee)!=='fetch');
      if(exclusive&&!attrs.size)for(const ref of b.refs){
        const path=[];
        let current=ref,access=parents.get(current);
        while(access?.type==='MemberExpression'&&access.object===current){
          const part=member(access);
          if(typeof part!=='string'&&!(Number.isSafeInteger(part)&&part>=0)){exclusive=false;break;}
          path.push(part);
          current=access;
          access=parents.get(current);
        }
        if(!path.length||!propertyReadOnly(current,parents)){exclusive=false;break;}
        readPaths.push(path);
      }
      dictionaryCandidates.push({script:file,binding:b.token.name,files:proof.targets,keys:[...keys],attributes:[...attrs],
        readPaths:exclusive&&readPaths.length===b.refs.length?readPaths:[]});
    }
  }
  const domBindings=new Map();
  if(closed)for(const binding of bindings)if(domLookupBinding(binding,parents)&&bindingCounts.get(binding.token.name)===1&&
    !externalUse(binding)&&value(binding.init)?.kind==='dom'){
    domBindings.set(binding.token.name,[...new Set([binding.token,...binding.refs])].map(node=>[node.start,node.end]));
  }
  if(budget<0)return {proofs:new Map(),idDomains:new Map(),selectorDomains:new Map(),edges:[],protectedPaths:new Set(),dictionaryCandidates:[],closed:false,diagnostics:{budgetExceeded:true}};
  return {proofs,idDomains,selectorDomains,edges,protectedPaths,dictionaryCandidates,rewriteableDataset,derivedDataset,derivedRelocationClosed,mediaRelations,mediaMarkerTests,domBindings,closed,diagnostics:{dormant:dormant.size,mediaClosed,unknownAttrs,dynamicGlobal,dynamicMarkup,globalAlias,builtinAlias,unsafeBuiltinMutation,unsafeComputedWrite,unsafeObjectWrite,unsafeMutation,escapedApi}};
}
module.exports={analyzeScript,domLookupBinding,lexical,nodeKey,privateObjectKeys};
