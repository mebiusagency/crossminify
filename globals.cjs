'use strict';

const path=require('node:path').posix;
const {scanMarkup,edits}=require('./markup.cjs');
const {parseAs,requiresModule,scopeIndex,syntaxIndex}=require('./script-mode.cjs');

const classicType=/^(?:text|application)\/(?:java|ecma)script(?:1\.[0-5])?$/i;
const scriptFile=/\.[mc]?js$/i,markupFile=/\.(?:html?|php)$/i;
const globalObjects=new Set(['window','globalThis','self','parent','top','frames']);
const dynamicCode=new Set(['eval','Function','execScript']);
const nameOf=node=>node?.type==='Identifier'?node.name:undefined;
const property=node=>node?.type==='MemberExpression'?(node.computed?(typeof node.property.value==='string'?node.property.value:undefined):node.property.name):undefined;
const relative=file=>file.replaceAll('\\','/');
const bareNames=/[$A-Za-z_][$\w]*/g;
const alpha='abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ$_',alphanumeric=alpha+'0123456789';
const reserved=new Set('as async await break case catch class const continue debugger default delete do else enum export extends false finally for from function get if implements import in instanceof interface let new null of package private protected public return set static super switch this throw true try typeof var void while with yield'.split(' '));
const platformNames=new Set((
  'addEventListener alert arguments atob blur btoa cancelAnimationFrame cancelIdleCallback captureEvents clearInterval clearTimeout '+
  'clientInformation close closed confirm console constructor createImageBitmap credentialless crossOriginIsolated crypto customElements '+
  'decodeURI decodeURIComponent devicePixelRatio dispatchEvent document encodeURI encodeURIComponent escape eval event external fence '+
  'fetch find focus frameElement frames getComputedStyle getSelection globalThis hasOwnProperty history indexedDB innerHeight innerWidth '+
  'isFinite isNaN isPrototypeOf isSecureContext launchQueue length localStorage location locationbar matchMedia menubar moveBy moveTo '+
  'name navigation navigator offscreenBuffering open opener origin originAgentCluster outerHeight outerWidth pageXOffset pageYOffset '+
  'parent parseFloat parseInt performance personalbar postMessage print prompt propertyIsEnumerable queueMicrotask releaseEvents '+
  'removeEventListener reportError requestAnimationFrame requestIdleCallback resizeBy resizeTo scheduler screen screenLeft screenTop '+
  'screenX screenY scroll scrollBy scrollTo scrollX scrollY scrollbars self sessionStorage setInterval setTimeout speechSynthesis '+
  'status statusbar stop structuredClone styleMedia toLocaleString toString toolbar top trustedTypes undefined unescape valueOf '+
  'viewport visualViewport when window caches cookieStore InstallTrigger safari browser chrome module exports require define '+
  'Array ArrayBuffer Audio Blob Boolean Date Document Element Error Event EventTarget File FormData Function Headers HTMLElement '+
  'Image Infinity Intl IntersectionObserver JSON Map Math MutationObserver NaN Node Number Object Performance Promise Proxy Reflect '+
  'RegExp Request ResizeObserver Response Set String Symbol TextDecoder TextEncoder URL URLSearchParams WeakMap WeakSet Window Worker XMLHttpRequest'
).split(' '));
function shortName(index){
  let name=alpha[index%alpha.length];
  for(index=Math.floor(index/alpha.length);index;index=Math.floor((index-1)/alphanumeric.length))name+=alphanumeric[(index-1)%alphanumeric.length];
  return name;
}
function scriptType(tag){
  const type=tag.attrs.find(a=>a.name==='type')?.value?.trim().toLowerCase();
  if(type==='module')return 'module';
  if(type)return classicType.test(type.split(';',1)[0].trim())?'script':type.includes('<?')?'unknown':null;
  const language=tag.attrs.find(a=>a.name==='language')?.value?.trim().toLowerCase();
  return !language||classicType.test('text/'+language)?'script':null;
}
function targetOf(file,specifier,module){
  if(typeof specifier!=='string'||!specifier||/^(?:[\w+.-]+:|\/\/|#)/.test(specifier)||
    /[\s%\\&<>]/.test(specifier)||module&&!/^(?:\/|\.{1,2}\/)/.test(specifier))return null;
  const bare=specifier.split(/[?#]/,1)[0];
  const target=path.normalize(bare.startsWith('/')?bare.slice(1):path.join(path.dirname(file),bare));
  return target.startsWith('../')||target==='..'?null:target;
}
function written(node,parents){
  for(let parent=parents.get(node);parent;node=parent,parent=parents.get(parent)){
    switch(parent.type){
      case 'AssignmentExpression':
      case 'ForInStatement':
      case 'ForOfStatement': return parent.left===node;
      case 'UpdateExpression': return true;
      case 'UnaryExpression': return parent.operator==='delete';
      case 'AssignmentPattern': if(parent.left!==node)return false; break;
      case 'Property': if(parent.value!==node||parents.get(parent)?.type!=='ObjectPattern')return false; break;
      case 'ArrayPattern':
      case 'ObjectPattern':
      case 'RestElement':
      case 'ChainExpression': break;
      default: return false;
    }
  }
  return false;
}

function memberReference(token,parents){
  const member=parents.get(token);
  return member?.type==='MemberExpression'&&member.object===token?member:undefined;
}

function inspect(text,mode,handler=false){
  const prefix=handler?'function handler(event){':'';
  const ast=parseAs(prefix+text+(handler?'\n}':''),mode);
  const manager=scopeIndex(ast),scope=manager.globalScope;
  const {nodes,parents}=syntaxIndex(ast);
  const free=new Map(),declarations=new Map(),freeNodes=new Map(),properties=new Map(),links=[],uncertain=[];
  const occupants=new Set(),protectedNames=new Set(),legacyBlockFunctions=new Set(),thisWrites=new Set();
  for(const reference of scope.through){
    const token=reference.identifier;
    if(!free.has(token.name))free.set(token.name,[]);
    free.get(token.name).push(reference);
    freeNodes.set(token,reference);
  }
  if(mode==='script'&&!handler){
    for(const binding of scope.variables){
      const types=binding.defs.map(def=>def.type==='FunctionName'&&parents.get(def.node)===ast?'function':
        def.type==='Variable'?def.parent.kind:undefined);
      declarations.set(binding.name,{binding,types});
    }
    // Annex B can expose a sloppy block function through the global var
    // environment even when the scope analyzer sees only a block binding.
    for(const lexical of manager.scopes){
      if(lexical.isStrict||lexical.variableScope!==scope)continue;
      for(const binding of lexical.variables)if(binding.defs.some(def=>
        def.type==='FunctionName'&&parents.get(def.node)!==ast))legacyBlockFunctions.add(binding.name);
    }
  }
  let boundReferences;
  function callableTimer(argument){
    if(['FunctionExpression','ArrowFunctionExpression'].includes(argument?.type))return true;
    if(argument?.type!=='Identifier')return false;
    if(!boundReferences){
      boundReferences=new Map();
      for(const lexical of manager.scopes)for(const binding of lexical.variables){
        for(const ref of binding.references)boundReferences.set(ref.identifier,binding);
      }
    }
    const binding=boundReferences.get(argument);
    if(binding?.defs.length!==1||binding.references.some(ref=>ref.isWrite()&&!ref.init))return false;
    const def=binding.defs[0];
    if(def.type==='FunctionName')return true;
    if(def.type==='Variable')return ['FunctionExpression','ArrowFunctionExpression'].includes(def.node.init?.type);
    const owner=parents.get(def.node);
    const constructor=owner?.callee;
    return def.type==='Parameter'&&def.node.params[0]===def.name&&owner?.type==='NewExpression'&&
      nameOf(constructor)==='Promise'&&freeNodes.has(constructor)&&owner.arguments[0]===def.node;
  }

  for(const node of nodes){
    const parent=parents.get(node),name=nameOf(node),key=property(node);
    if(name)occupants.add(name);
    if(node.type==='Literal'&&typeof node.value==='string'){
      // Names used as string keys might become named DOM properties or be
      // passed to unrelated APIs. Never allocate one as a fresh global.
      if(node.value.length<80)for(const token of node.value.match(bareNames)||[])occupants.add(token);
    }
    if(node.type==='ImportDeclaration'||/^Export/.test(node.type)&&node.source||node.type==='ImportExpression'){
      links.push({node,value:node.source?.value});
    }
    if(node.type==='WithStatement'||name&&freeNodes.has(node)&&dynamicCode.has(name))uncertain.push(node);
    if(name&&freeNodes.has(node)&&globalObjects.has(name)&&!(parent?.type==='MemberExpression'&&parent.object===node))uncertain.push(node);
    if(node.type==='MemberExpression'){
      const receiver=node.object;
      if(globalObjects.has(nameOf(receiver))&&freeNodes.has(receiver)){
        if(key===undefined||dynamicCode.has(key)||globalObjects.has(key))uncertain.push(node);
        else{
          if(!properties.has(key))properties.set(key,[]);
          properties.get(key).push({node,write:written(node,parents),own:!['parent','top','frames'].includes(receiver.name)});
        }
      }
      if(receiver.type==='ThisExpression'){
        if(key===undefined)uncertain.push(node);
        else{
          protectedNames.add(key);
          if(written(node,parents))thisWrites.add(key);
        }
      }
      // An indirect reference through a second window or a realm alias can
      // observe global properties without a statically identifiable owner.
      if(['defaultView','parentWindow','contentWindow','constructor'].includes(key))uncertain.push(node);
      if(['name','toString'].includes(key)&&receiver.type==='Identifier')protectedNames.add(receiver.name);
    }
    if(node.type==='CallExpression'||node.type==='NewExpression'){
      const callee=node.callee,method=property(callee)??nameOf(callee);
      if(['setTimeout','setInterval'].includes(method)&&node.arguments[0]&&!callableTimer(node.arguments[0]))uncertain.push(node);
      if((method==='createElement'||method==='createElementNS')&&
        (typeof node.arguments[method==='createElement'?0:1]?.value!=='string'||
          /(?:^|:)script$/i.test(node.arguments[method==='createElement'?0:1].value)))uncertain.push(node);
      if(['write','writeln','insertAdjacentHTML','createContextualFragment','parseFromString'].includes(method))uncertain.push(node);
      if(method==='setAttribute'&&(typeof node.arguments[0]?.value!=='string'||/^on/i.test(node.arguments[0].value)))uncertain.push(node);
      if(['Worker','SharedWorker','importScripts'].includes(method))uncertain.push(node);
    }
    if(node.type==='AssignmentExpression'&&['innerHTML','outerHTML','srcdoc'].includes(property(node.left)))uncertain.push(node);
    if(node.type==='ThisExpression'&&mode==='script'&&!(parent?.type==='MemberExpression'&&parent.object===node)){
      let owner=parent;
      while(owner&&owner!==ast&&!['FunctionDeclaration','FunctionExpression'].includes(owner.type))owner=parents.get(owner);
      if(owner===ast)uncertain.push(node);
    }
  }
  const reflection=nodes.some(node=>['name','toString'].includes(property(node))||
    node.type==='Property'&&['name','toString'].includes(node.key.name)||
    node.type==='Literal'&&['name','toString'].includes(node.value));
  return {ast,parents,free,declarations,properties,links,uncertain,occupants,protectedNames,legacyBlockFunctions,thisWrites,reflection,prefix:prefix.length};
}

function definesGlobal(script,name){
  return script.declarations.has(name)||script.legacyBlockFunctions.has(name)||
    script.free.get(name)?.some(ref=>ref.isWrite())||script.properties.get(name)?.some(access=>access.write);
}

function changesProperty(script,root,key){
  if(definesGlobal(script,root))return true;
  if(globalObjects.has(root)){
    const declaration=script.declarations.get(key);
    if(declaration?.types.some(type=>type==='var'||type==='function')||script.legacyBlockFunctions.has(key)||
      !declaration&&script.free.get(key)?.some(ref=>ref.isWrite())||
      script.properties.get(key)?.some(access=>access.write)||script.thisWrites.has(key))return true;
  }
  return script.free.get(root)?.some(ref=>{
    const member=memberReference(ref.identifier,script.parents);
    if(!member)return true;
    const name=property(member);
    return (name===key||name===undefined)&&written(member,script.parents);
  });
}

function projectGlobals(files,fileMap,cross,{enabled,definitions,immutable,reservedNames=[],keepFunctions=false,incomplete=false}){
  const names=new Set(Object.keys(definitions||{}));
  const propertyDefinitions=[...names].filter(name=>name.includes('.'));
  if(!enabled&&!names.size)return {renamed:[],preserved:[],moduleFiles:new Set()};
  const assets=new Map([...files].map(([file,text])=>[fileMap?.get(relative(file))||relative(file),{file,text}]));
  const protectedNames=new Set([...platformNames,...(cross.keepIdentifiers||[]),...reservedNames,...[...names].flatMap(name=>name.split('.'))]);
  const units=new Map(),realms=[],pending=[],occupied=new Set([...reserved,...protectedNames]);
  const owned=new Set(),domNames=new Set(),definitionConflicts=new Set();
  const byPage=new Map();
  function unit(file,text,mode,offset=0,handler=false){
    const key=JSON.stringify([file,offset,mode,handler]);
    if(units.has(key))return units.get(key);
    let result=null;
    try{
      result={...inspect(text,mode,handler),file,text,mode,offset,handler,realms:new Set()};
      for(const token of result.occupants)occupied.add(token);
      for(const name of names)if(definesGlobal(result,name))definitionConflicts.add(name);
    }catch{}
    units.set(key,result);
    return result;
  }

  for(const [pathname,{file,text}] of assets)if(markupFile.test(file)){
    const proof=cross.analysis?.php.get(relative(file));
    const realm={units:new Set(),open:immutable.has(file)||/\.php$/i.test(file)&&/<\?/.test(text)&&!proof?.pathSafe,loaded:new Map()};
    byPage.set(pathname,realm);
    realms.push(realm);
  }
  function include(realm,current,request,mode,imported=false){
    const resolved=targetOf(current,request,imported),source=assets.get(resolved);
    if(!source||!scriptFile.test(source.file)){realm.open=true;return;}
    const modes=realm.loaded.get(resolved)||new Set();
    if(modes.has(mode))return;
    if(modes.size)realm.open=true;
    modes.add(mode);realm.loaded.set(resolved,modes);
    pending.push({realm,script:unit(source.file,source.text,mode),pathname:resolved});
  }
  function attach(realm,script,pathname){
    if(!script){realm.open=true;return;}
    if(realm.units.has(script))return;
    script.realms.add(realm);realm.units.add(script);
    if(immutable.has(script.file))realm.open=true;
    for(const link of script.links){
      if(link.node.type==='ImportExpression'){
        if(typeof link.value==='string')include(realm,pathname,link.value,'module',true);
        else realm.open=true;
      }else include(realm,pathname,link.value,'module',true);
    }
  }
  for(const [pathname,{file,text}] of assets)if(byPage.has(pathname)){
    const realm=byPage.get(pathname);
    scanMarkup(text,tag=>{
      if(tag.dynamicOther||['base','object','embed','iframe','frame','template','noscript'].includes(tag.name))realm.open=true;
      if(tag.name==='script'){
        const mode=scriptType(tag),src=tag.attrs.find(a=>a.name==='src');
        if(mode==='unknown'||tag.dynamic||tag.attrs.some(a=>['nomodule','href','xlink:href'].includes(a.name))||
          new Set(tag.attrs.map(a=>a.name)).size!==tag.attrs.length)realm.open=true;
        if(src&&(mode==='script'||mode==='module'))include(realm,pathname,src.value,mode);
        if(tag.attrs.some(a=>a.name==='type'&&a.value?.trim().toLowerCase()==='importmap'))realm.open=true;
      }
      for(const attr of tag.attrs){
        if(['id','name'].includes(attr.name)&&attr.value)for(const token of attr.value.match(bareNames)||[])domNames.add(token);
        if(attr.value&&/^(?:javascript|vbscript):/i.test(attr.value.trim()))realm.open=true;
        if(!attr.value||!/^on/i.test(attr.name))continue;
        if(/[<&]/.test(attr.value)){realm.open=true;continue;}
        attach(realm,unit(file,attr.value,'script',attr.valueStart,true),pathname);
      }
    },(kind,body,tag,offset)=>{
      if(kind==='malformed'){realm.open=true;return;}
      if(kind!=='script'||!body.trim()||tag.attrs.some(a=>a.name==='src'))return;
      const mode=scriptType(tag);
      if(mode==='script'||mode==='module')attach(realm,unit(file,body,mode,offset),pathname);
    });
  }
  while(pending.length){
    const {realm,script,pathname}=pending.pop();
    attach(realm,script,pathname);
  }
  const scriptModes=new Map();
  for(const script of units.values())if(script?.realms.size&&script.offset===0&&scriptFile.test(script.file)){
    if(!scriptModes.has(script.file))scriptModes.set(script.file,new Set());
    scriptModes.get(script.file).add(script.mode);
  }
  const moduleFiles=new Set([...scriptModes].filter(([,modes])=>modes.size===1&&modes.has('module')).map(([file])=>file));
  if(names.size)for(const [file,text] of files)if(scriptFile.test(file)){
    if(!scriptModes.has(file))unit(file,text,/\.mjs$/i.test(file)||requiresModule(text)?'module':'script');
  }
  if(!enabled&&!propertyDefinitions.length)return {renamed:[],preserved:[],moduleFiles,definitionConflicts};

  for(const name of domNames){protectedNames.add(name);occupied.add(name);}
  for(const script of units.values())if(script?.realms.size&&scriptModes.get(script.file)?.size>1){
    for(const realm of script.realms)realm.open=true;
  }
  const declarations=new Map(),realmsByName=new Map(),occurrences=new Map(),reasons=new Map();
  const protect=(name,reason)=>{if(!reasons.has(name))reasons.set(name,new Set());reasons.get(name).add(reason);};
  for(const realm of realms){
    const locals=new Map();
    for(const script of realm.units)for(const [name,decl] of script.declarations){
      owned.add(name);
      if(!locals.has(name))locals.set(name,[]);
      locals.get(name).push(decl);
      if(!declarations.has(name))declarations.set(name,new Set());
      declarations.get(name).add(script);
      if(!realmsByName.has(name))realmsByName.set(name,new Set());
      realmsByName.get(name).add(realm);
    }
    realm.declarations=locals;
    if(realm.open)continue;
    const called=new Set();
    for(const script of realm.units){
      for(const name of script.free.keys())called.add(name);
      for(const name of script.properties.keys())called.add(name);
      for(const [name,{binding}] of script.declarations)if(binding.references.length)called.add(name);
    }
    function unreachable(script,node){
      for(let owner=node;owner;owner=script.parents.get(owner)){
        if(owner.type==='FunctionDeclaration'&&script.parents.get(owner)===script.ast){
          const name=owner.id?.name;
          return !!name&&!called.has(name)&&!protectedNames.has(name)&&locals.get(name)?.length===1&&
            script.declarations.get(name)?.types.length===1;
        }
      }
      return false;
    }
    for(const script of realm.units)if(script.uncertain.some(node=>!unreachable(script,node))){
      realm.open=true;
      break;
    }
  }
  if(propertyDefinitions.length){
    const scripts=[...units.values()].filter(Boolean);
    const unresolved=incomplete||realms.some(realm=>realm.open)||scripts.length!==units.size||
      scripts.some(script=>!script.realms.size&&(script.uncertain.length||immutable.has(script.file)));
    for(const name of propertyDefinitions){
      const [root,key]=name.split('.');
      if(!scripts.some(script=>script.free.get(root)?.some(ref=>
        property(memberReference(ref.identifier,script.parents))===key)))continue;
      if(unresolved||domNames.has(root)||globalObjects.has(root)&&domNames.has(key)||
        scripts.some(script=>changesProperty(script,root,key)))definitionConflicts.add(name);
    }
  }
  if(!enabled)return {renamed:[],preserved:[],moduleFiles,definitionConflicts};
  function record(script,name,node,kind='identifier'){
    if(node.start<script.prefix)return;
    const key=JSON.stringify([script.file,script.offset+node.start-script.prefix,script.offset+node.end-script.prefix]);
    if(!occurrences.has(name))occurrences.set(name,new Map());
    occurrences.get(name).set(key,{script,node,kind});
  }
  for(const script of units.values())if(script?.realms.size){
    const active=[...script.realms];
    for(const name of script.protectedNames)if(owned.has(name))protect(name,'observed property or function name');
    for(const name of script.legacyBlockFunctions)if(owned.has(name))protect(name,'legacy block function binding');
    for(const [name,{binding,types}] of script.declarations){
      if(!owned.has(name))continue;
      if(types.some(type=>!type))protect(name,'unsupported global declaration');
      if(active.some(realm=>realm.open))protect(name,'unresolved script or global access');
      for(const token of binding.identifiers)record(script,name,token);
      for(const ref of binding.references)record(script,name,ref.identifier);
    }
    for(const [name,refs] of script.free)if(owned.has(name)){
      if(script.handler||active.some(realm=>!realm.declarations?.has(name)||realm.open)){
        protect(name,script.handler?'event handler name resolution':'reference has multiple or unproven global owners');
      }else for(const ref of refs)record(script,name,ref.identifier);
    }
    for(const [name,accesses] of script.properties)if(owned.has(name)){
      const isObjectBinding=realm=>realm.declarations?.get(name)?.every(decl=>decl.types.every(type=>type==='var'||type==='function'));
      if(accesses.some(a=>a.write||!a.own)){protect(name,'explicit global object contract');continue;}
      if(active.every(isObjectBinding)){
        for(const access of accesses)record(script,name,access.node.property,access.node.computed?'string':'property');
      }else if(active.some(isObjectBinding))protect(name,'global object property has different owners');
    }
  }
  for(const name of owned){
    if(protectedNames.has(name)||/^(?:on[a-z]|webkit|moz[A-Z]|ms[A-Z])/.test(name))protect(name,'reserved or public identifier');
    const active=realmsByName.get(name);
    if([...active].some(realm=>realm.open))protect(name,'unresolved script or global access');
    const functionName=[...active].some(realm=>realm.declarations.get(name).some(({binding,types})=>
      types.includes('function')||binding.defs.some(def=>['FunctionExpression','ArrowFunctionExpression','ClassExpression'].includes(def.node?.init?.type))));
    if(functionName&&(keepFunctions||[...active].some(realm=>[...realm.units].some(script=>script.reflection))&&
      [...(occurrences.get(name)?.values()||[])].some(({script,node,kind})=>{
        if(kind!=='identifier')return true;
        const parent=script.parents.get(node);
        return !script.declarations.get(name)?.binding.identifiers.includes(node)&&
          !(['CallExpression','NewExpression','TaggedTemplateExpression'].includes(parent?.type)&&(parent.callee??parent.tag)===node);
      })))protect(name,'observable function or class name');
    for(const script of declarations.get(name))if([...script.realms].some(realm=>!active.has(realm)))protect(name,'unproven declaration owner');
  }

  const changes=new Map(),renamed=[],preserved=[];
  let index=0;
  const ordered=[...owned].sort((a,b)=>(occurrences.get(b)?.size||0)*(b.length-1)-(occurrences.get(a)?.size||0)*(a.length-1)||
    (a<b?-1:a>b?1:0));
  for(const name of ordered){
    if(reasons.has(name)){preserved.push({name,reasons:[...reasons.get(name)]});continue;}
    const tokens=[...(occurrences.get(name)?.values()||[])];
    let next;
    do{next=shortName(index++);}while(occupied.has(next));
    if(!tokens.length||next.length>=name.length){
      // A short original name does not consume an otherwise free candidate.
      index--;
      continue;
    }
    occupied.add(next);
    for(const {script,node,kind} of tokens){
      const offset=script.offset-script.prefix;
      let replacement=kind==='string'?JSON.stringify(next):next;
      if(kind==='identifier'){
        let parent=script.parents.get(node);
        if(parent?.type==='AssignmentPattern'&&parent.left===node)parent=script.parents.get(parent);
        if(parent?.type==='Property'&&parent.shorthand)replacement=name+':'+next;
        else if(parent?.type==='ExportSpecifier'&&parent.local===node&&parent.exported.name===name)replacement=next+' as '+name;
      }
      if(!changes.has(script.file))changes.set(script.file,[]);
      changes.get(script.file).push([offset+node.start,offset+node.end,replacement]);
    }
    const declarationTypes=new Set([...realmsByName.get(name)].flatMap(realm=>realm.declarations.get(name).flatMap(d=>d.types)));
    renamed.push({original:name,replacement:next,kind:declarationTypes.has('function')?'global-function':'global-variable',files:[...new Set(tokens.map(t=>t.script.file))]});
  }
  for(const [file,change] of changes)files.set(file,edits(files.get(file),change));
  return {renamed,preserved,moduleFiles,definitionConflicts};
}

function withCompileConstants(options,definitions,source){
  let entries=Object.entries(definitions||{});
  if(!entries.length)return options;
  if(source!==undefined){
    const escaped=/\\u(?:[\da-f]{4}|\{[\da-f]+\})/i.test(source);
    if(!escaped)entries=entries.filter(([name])=>source.includes(name.split('.').at(-1)));
    if(!entries.length)return options;
    try{
      // Terser can consider a module's own top-level names global. Pass only
      // definitions for bindings that are free in the entire lexical scope.
      const text=options.parse?.bare_returns?'function handler(event){'+source+'\n}':source;
      const ast=parseAs(text,options.module?'module':'script');
      const scope=scopeIndex(ast).globalScope;
      const {parents}=syntaxIndex(ast),freeNames=new Set();
      for(const {identifier} of scope.through){
        freeNames.add(identifier.name);
        const key=property(memberReference(identifier,parents));
        if(key!==undefined)freeNames.add(identifier.name+'.'+key);
      }
      entries=entries.filter(([name])=>freeNames.has(name));
    }catch{return options;}
  }
  if(!entries.length)return options;
  const compress=options.compress===false?{defaults:false,side_effects:true}:options.compress===true?{}:options.compress||{};
  return {...options,compress:{...compress,dead_code:true,conditionals:true,evaluate:true,
    global_defs:{...Object.fromEntries(entries),...compress.global_defs}}};
}

async function compileEmbeddedConstants(source,definitions,terser){
  if(!Object.keys(definitions||{}).length)return source;
  const blocks=[];
  scanMarkup(source,()=>{},(kind,body,tag,offset)=>{
    if(kind==='script'&&body.trim()&&!tag.attrs.some(a=>a.name==='src')&&scriptType(tag))blocks.push({body,tag,offset});
  });
  const changes=[];
  for(const {body,tag,offset} of blocks){
    if(!/^(?:script|module)$/.test(scriptType(tag))||/<\?/.test(body))continue;
    const defaults={module:scriptType(tag)==='module',mangle:false,compress:false,format:{comments:'some',inline_script:true}};
    const options=withCompileConstants(defaults,definitions,body);
    if(options===defaults)continue;
    const result=await terser.minify(body,options);
    if(typeof result.code!=='string')throw Error('Embedded JavaScript conditional compilation failed.');
    changes.push([offset,offset+body.length,result.code]);
  }
  return edits(source,changes);
}

module.exports={compileEmbeddedConstants,projectGlobals,withCompileConstants};
