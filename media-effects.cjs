'use strict';

const name=node=>node?.type==='Identifier'?node.name:undefined;
const literal=node=>node?.type==='Literal'?node.value:undefined;
const member=node=>node?.type==='MemberExpression'?(node.computed?literal(node.property):node.property.name):undefined;
const functions=new Set(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression']);
const exposed=new Set(['currentSrc','attributes','outerHTML','innerHTML','getAttributeNames','getAttributeNode',
  'getAttributeNS','setAttributeNS','constructor','prototype','__proto__','toJSON','ownerDocument','adoptedStyleSheets']);
const urlMembers=new Set(['src','srcset','poster','href','data','xlink:href','codeBase','background']);
const attributeMethods=new Set(['getAttribute','hasAttribute','setAttribute','removeAttribute','toggleAttribute']);
const selectorMethods=new Set(['querySelector','querySelectorAll','getElementById','matches','closest']);
const layoutMethods=new Set(['getBoundingClientRect','getClientRects','contains','blur','focus','showModal','close',
  'scrollTo','scrollIntoView','preventDefault','stopPropagation','setPointerCapture','releasePointerCapture','play','pause','load']);
const scalarMethods=new Set(['slice','replace','toUpperCase','toLowerCase','trim','toFixed','getFullYear','getUint32','getInt32',
  'getUint8','getInt8','getUint16','getInt16','getFloat32','getFloat64','arrayBuffer','stream','pipeThrough']);
const collectionMethods=new Set(['forEach','map','filter','some','every','find','push']);
const constructors=new Set(['Date','IntersectionObserver','ResizeObserver','Uint8Array','Uint16Array','Uint32Array',
  'Int8Array','Int16Array','Int32Array','Float32Array','Float64Array','ArrayBuffer','Response','Blob',
  'DecompressionStream','DataView','Promise']);
const timers=new Set(['setTimeout','setInterval','requestAnimationFrame','queueMicrotask']);
const globals=new Set(['Number','Boolean','String','parseFloat','parseInt','getComputedStyle',
  'clearTimeout','clearInterval','cancelAnimationFrame','matchMedia','scrollTo']);
const nativeObjects=new Set(['Object','Array','String','Map','WeakMap','Math','Promise','URL','performance','console',
  'History','Document','Element','HTMLElement','HTMLImageElement','HTMLMediaElement','NodeList','HTMLCollection','Response']);

// Inspect the whole closed script for other ways to read or replace a URL.
// The path graph owns argument and state propagation. This check covers
// capabilities that can observe the DOM without receiving a tracked string.
function mediaEffects(active,allowed,{parents,resolve},{builtin,value,numeric,assetAttributes,freshContainer,knownFetch,datasetName,localCalls,tags}){
  const attributes=new Set([...urlMembers,...assetAttributes]);
  function localFunction(node){
    if(functions.has(node?.type))return true;
    const binding=resolve(node);
    return binding?.token&&!binding.written&&!binding.ambiguous&&
      (binding.kind==='function'||binding.kind==='const'&&functions.has(binding.init?.type));
  }
  function nativeFunction(node){
    const key=name(node)??member(node),object=node?.object;
    return (globals.has(key)||timers.has(key))&&(builtin(node,key)||builtin(object,'window'));
  }
  function resolver(node){
    const b=resolve(node),owner=parents.get(b?.node);
    return b?.kind==='parameter'&&b.index===0&&owner?.type==='NewExpression'&&builtin(owner.callee,'Promise')&&
      owner.arguments[0]===b.node;
  }
  function safeAttribute(node){
    const key=literal(node);
    return typeof key==='string'&&!attributes.has(key.toLowerCase());
  }
  function hashAttribute(call){
    if(member(call.callee)!=='getAttribute'||literal(call.arguments[0])!=='href')return false;
    const domain=value(call.callee.object);
    return domain?.kind==='dom'&&domain.tags.every(tag=>tag.name==='a'&&
      tag.attrs.filter(attr=>attr.name==='href').every(attr=>attr.value?.startsWith('#')));
  }
  const selectorCache=new Map();
  function safeSelector(node){
    const key=literal(node);
    const candidates=typeof key==='string'?{values:[key]}:value(node);
    return candidates?.values?.every(selector=>{
      if(!selector.includes('[')&&!selector.includes('\\'))return true;
      if(selectorCache.has(selector))return selectorCache.get(selector);
      let safe=!selector.includes('\\');
      if(safe)try{
        require('postcss-selector-parser')().astSync(selector).walkAttributes(attribute=>{
          if(attribute.operator&&attributes.has(attribute.attribute.toLowerCase()))safe=false;
        });
      }catch{safe=false;}
      selectorCache.set(selector,safe);
      return safe;
    });
  }
  function plainRecord(node){
    const binding=resolve(node);
    const init=binding?.kind==='const'&&!binding.written&&!binding.ambiguous?binding.init:node;
    if(init?.type==='ObjectExpression')return init.properties.every(prop=>
      prop.type==='Property'&&!prop.computed&&prop.kind==='init'&&!prop.method&&(name(prop.key)??literal(prop.key))!=='__proto__');
    const then=init?.type==='AwaitExpression'&&init.argument,callback=then?.arguments?.[0],fetch=then?.callee?.object;
    return then?.type==='CallExpression'&&member(then.callee)==='then'&&then.arguments.length===1&&
      fetch?.type==='CallExpression'&&builtin(fetch.callee,'fetch')&&knownFetch(fetch)&&
      functions.has(callback?.type)&&callback.params.length===1&&callback.body.type==='CallExpression'&&
      member(callback.body.callee)==='json'&&name(callback.body.callee.object)===name(callback.params[0])&&
      callback.params[0].type==='Identifier'&&!callback.body.arguments.length;
  }
  function numericIndex(node,depth=0){
    if(numeric(node))return true;
    if(!node||depth>12)return false;
    if(node.type==='CallExpression')return builtin(node.callee,'Number')||
      builtin(node.callee.object,'Math')&&['floor','ceil','round','trunc','min','max'].includes(member(node.callee));
    if(node.type==='BinaryExpression'&&node.operator==='+')return numericIndex(node.left,depth+1)&&numericIndex(node.right,depth+1);
    const binding=resolve(node);
    if(binding?.kind==='parameter'&&!binding.written&&binding.node.id){
      const calls=localCalls(binding.node.id);
      return calls?.sites.length<=128&&calls.sites.every(call=>
        call.arguments.every(argument=>argument.type!=='SpreadElement')&&numericIndex(call.arguments[binding.index],depth+1));
    }
    return binding?.kind==='const'&&!binding.written&&numericIndex(binding.init,depth+1);
  }
  function memberWrite(target,node){
    const key=member(target);
    if(exposed.has(key)||attributeMethods.has(key)||selectorMethods.has(key)||layoutMethods.has(key)||
      scalarMethods.has(key)||collectionMethods.has(key)||key==='dataset')return false;
    if(key===undefined)return target.computed&&numeric(target.property);
    if(nativeObjects.has(name(target.object))&&builtin(target.object,name(target.object)))return false;
    if(builtin(target.object,'window')&&(nativeObjects.has(key)||constructors.has(key)||timers.has(key)||globals.has(key)))return false;
    if(urlMembers.has(key)){
      const domain=value(target.object);
      return key==='href'&&node.operator==='='&&domain?.kind==='dom'&&
        domain.tags.every(tag=>tag.name==='link'&&tag.attrs.some(a=>a.name==='rel'&&a.value==='canonical'));
    }
    if(key==='textContent'){
      const domain=value(target.object);
      return domain?.kind==='dom'&&domain.tags.every(tag=>!['script','style'].includes(tag.name));
    }
    if(builtin(target.object,'window')&&key.startsWith('on'))return node.operator==='='&&localFunction(node.right);
    return true;
  }
  function guardedHook(call){
    const key=name(call.callee);
    if(!key||resolve(call.callee)||nativeObjects.has(key)||constructors.has(key)||timers.has(key)||globals.has(key)||
      ['fetch','open','eval','Function','postMessage','addEventListener','removeEventListener'].includes(key))return false;
    const statement=parents.get(call),guard=parents.get(statement),test=guard?.test;
    if(statement?.type!=='ExpressionStatement'||guard?.type!=='IfStatement'||guard.consequent!==statement||
      test?.type!=='BinaryExpression'||test.operator!=='==='||literal(test.right)!=='function'||
      test.left.type!=='UnaryExpression'||test.left.operator!=='typeof'||test.left.argument.computed||
      member(test.left.argument)!==key||!builtin(test.left.argument.object,'window'))return false;
    // Absent from the audited page and script. An injected host counterpart
    // can still run, with the original scalar arguments and effect ordering.
    if(tags.some(tag=>tag.attrs.some(attr=>['name','id'].includes(attr.name)&&attr.value===key))||
      active.some(node=>node.type==='AssignmentExpression'&&(member(node.left)===key||name(node.left)===key)||
        node.type==='Property'&&(name(node.key)??literal(node.key))===key))return false;
    function scalar(input,depth=0){
      if(!input||depth>4)return false;
      if(input.type==='Literal')return typeof input.value!=='object'||input.value===null;
      if(input.type==='ObjectExpression')return input.properties.every(prop=>prop.type==='Property'&&
        !prop.computed&&prop.kind==='init'&&!prop.method&&(name(prop.key)??literal(prop.key))!=='__proto__'&&scalar(prop.value,depth+1));
      const domain=value(input);
      return domain?.kind==='strings'||domain?.kind==='path'||numericIndex(input);
    }
    return call.arguments.every(argument=>scalar(argument));
  }
  function callOK(node){
    const callee=node.callee,key=member(callee),object=callee?.object;
    if(localFunction(callee)||resolver(callee))return true;
    if(nativeFunction(callee))return !timers.has(name(callee)??key)||localFunction(node.arguments[0])||resolver(node.arguments[0]);
    if(builtin(callee,'fetch'))return knownFetch(node);
    if(selectorMethods.has(key))return key==='getElementById'||safeSelector(node.arguments[0]);
    if(attributeMethods.has(key))return safeAttribute(node.arguments[0])||hashAttribute(node);
    if(layoutMethods.has(key)||scalarMethods.has(key))return true;
    if(['addEventListener','removeEventListener'].includes(key))return (
      typeof literal(node.arguments[0])==='string'||value(node.arguments[0])?.kind==='strings')&&
      (localFunction(node.arguments[1])||resolver(node.arguments[1]));
    if(collectionMethods.has(key))return key==='push'||localFunction(node.arguments[0]);
    if(['add','remove','toggle','replace','contains'].includes(key)&&member(object)==='classList')return true;
    if(key==='createElement'&&builtin(object,'document'))return freshContainer(node);
    if(['append','appendChild'].includes(key))return node.arguments.length&&node.arguments.every(freshContainer);
    if(key==='then')return node.arguments.length===1&&localFunction(node.arguments[0]);
    if(key==='all'&&builtin(object,'Promise')||key==='entries'&&builtin(object,'Object'))return true;
    if(key==='assign'&&builtin(object,'Object'))return member(node.arguments[0])==='style'&&
      node.arguments.slice(1).every(argument=>argument.type==='ObjectExpression');
    if(key==='observe'){
      const observer=resolve(object);
      const init=observer?.kind==='const'&&!observer.written?observer.init:object;
      return init?.type==='NewExpression'&&['IntersectionObserver','ResizeObserver'].some(type=>builtin(init.callee,type));
    }
    return builtin(object,'Math')&&key!==undefined||builtin(object,'console')&&['log','warn','error'].includes(key)||
      builtin(object,'performance')&&key==='now'||builtin(object,'history')&&['pushState','replaceState'].includes(key)||
      key==='json'&&node.arguments.length===0||guardedHook(node);
  }
  return active.every(node=>{
    if(allowed.has(node))return true;
    if(node.type==='CallExpression')return callOK(node);
    if(node.type==='NewExpression'){
      if(builtin(node.callee,'URL'))return typeof literal(node.arguments[0])==='string';
      return constructors.has(name(node.callee))&&builtin(node.callee,name(node.callee));
    }
    if(node.type==='AssignmentExpression'){
      return node.left.type==='Identifier'?Boolean(resolve(node.left)?.token):
        node.left.type==='MemberExpression'&&memberWrite(node.left,node);
    }
    if(node.type==='UpdateExpression')return node.argument.type==='Identifier'&&Boolean(resolve(node.argument)?.token);
    if(node.type==='UnaryExpression'&&node.operator==='delete'){
      const key=member(node.argument);
      return builtin(node.argument.object,'window')&&typeof key==='string'&&!nativeObjects.has(key)&&
        !constructors.has(key)&&!timers.has(key)&&!globals.has(key)&&!['document','location','window','self','fetch','history'].includes(key);
    }
    if(node.type==='MemberExpression'){
      const key=member(node),parent=parents.get(node);
      if(exposed.has(key))return false;
      if(member(node.object)==='dataset'&&(assetAttributes.has(datasetName(node))||key===undefined))return false;
      if(urlMembers.has(key))return parent?.type==='AssignmentExpression'&&parent.left===node||
        key==='src'&&member(node.object)==='currentScript'&&builtin(node.object.object,'document')&&
          parent?.type==='NewExpression'&&builtin(parent.callee,'URL')&&parent.arguments[1]===node;
      return key!==undefined||numericIndex(node.property)||plainRecord(node.object)||
        value(node.property)?.values?.every(key=>!exposed.has(key)&&!attributes.has(key));
    }
    if(node.type==='ObjectPattern')return node.properties.every(prop=>
      prop.type==='Property'&&!prop.computed&&!exposed.has(name(prop.key)??literal(prop.key))&&
      !attributes.has(name(prop.key)??literal(prop.key)));
    return true;
  });
}

module.exports={mediaEffects};
