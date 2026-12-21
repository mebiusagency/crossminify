'use strict';

const member=node=>node?.type==='MemberExpression'?(node.computed?node.property.value:node.property.name):undefined;
const literal=node=>node?.type==='Literal'?node.value:undefined;
const property=node=>node?.computed?undefined:node?.key?.name??literal(node?.key);
const reserved=new Set(Object.getOwnPropertyNames(Object.prototype).concat('prototype'));

// Follow observed paths through local storage. A projection identifies the
// field carrying the path when the value on the queue is a whole record.
// Check every reader and every possible input to a merged value before
// treating comparisons as invariant under an injective path relocation.
function pathObservations(seeds,sinks,{parents,resolve},{builtin,privateBinding,localCalls,propertyReadOnly,storage}){
  const queue=[],seen=new Map(),allowed=new Set(),markers=new Set(),tests=new Map(),comparisons=[],joins=[];
  const maps=new Map();
  function add(node,projection=[]){
    if(!node||projection.length>8||queue.length>=4096)return false;
    const key=JSON.stringify(projection);
    if(!seen.has(node))seen.set(node,new Set());
    if(seen.get(node).has(key))return true;
    seen.get(node).add(key);
    queue.push([node,projection]);
    return true;
  }
  function forward(binding,projection){
    return privateBinding(binding)&&binding.refs.every(node=>add(node,projection));
  }
  function bind(pattern,projection){
    if(pattern.type==='Identifier')return forward(resolve(pattern),projection);
    if(!projection.length||pattern.type!=='ObjectPattern'||pattern.properties.some(prop=>
      typeof property(prop)!=='string'||prop.value.type!=='Identifier'))return false;
    return pattern.properties.every(prop=>property(prop)!==projection[0]||
      forward(resolve(prop.value),projection.slice(1)));
  }
  function cacheOf(node){
    const binding=resolve(node);
    if(!privateBinding(binding)||binding.kind!=='const'||binding.init?.type!=='NewExpression'||
      !['Map','WeakMap'].some(name=>builtin(binding.init.callee,name))||binding.init.arguments.length)return null;
    if(maps.has(binding))return maps.get(binding);
    const reads=[],operations=[binding.init];
    let write;
    for(const ref of binding.refs){
      const access=parents.get(ref),call=parents.get(access),name=member(access);
      if(access?.object!==ref||access.optional||call?.type!=='CallExpression'||call.optional||call.callee!==access||
        call.arguments.some(arg=>arg.type==='SpreadElement')||!['get','has','delete','set'].includes(name)||
        call.arguments.length!==(name==='set'?2:1)){maps.set(binding,null);return null;}
      if(name==='set'){
        if(write||parents.get(call)?.type!=='ExpressionStatement'){maps.set(binding,null);return null;}
        write=call;
      }else if(name==='get')reads.push(call);
      operations.push(access,call);
    }
    const cache=write?{write,reads,operations}:null;
    maps.set(binding,cache);
    return cache;
  }
  function canIgnoreField(access){
    const parent=parents.get(access);
    return !(['CallExpression','NewExpression'].includes(parent?.type)&&parent.callee===access||
      parent?.type==='TaggedTemplateExpression'&&parent.tag===access||parent?.type==='UpdateExpression'||
      parent?.type==='AssignmentExpression'&&parent.left===access&&
        !['=','??=','||=','&&='].includes(parent.operator));
  }
  for(const seed of seeds)if(!add(seed))return null;
  for(let i=0;i<queue.length;i++){
    const [node,projection]=queue[i],parent=parents.get(node);
    if(!parent)return null;
    if(!projection.length&&sinks.has(node))continue;
    if(parent.type==='VariableDeclarator'&&parent.init===node){
      if(parents.get(parent)?.kind!=='const'||!bind(parent.id,projection))return null;
      continue;
    }
    if(parent.type==='Property'&&parent.value===node){
      const record=parents.get(parent),key=property(parent);
      if(record?.type!=='ObjectExpression'||typeof key!=='string'||reserved.has(key)||
        !record.properties.every(item=>item.type==='Property'&&item.kind==='init'&&!item.method&&
          typeof property(item)==='string'&&!reserved.has(property(item)))||
        record.properties.filter(item=>property(item)===key).length!==1||!add(record,[key,...projection]))return null;
      continue;
    }
    if(parent.type==='ChainExpression'){
      if(!add(parent,projection))return null;
      continue;
    }
    if(parent.type==='ConditionalExpression'&&parent.test!==node){
      joins.push([parent.consequent,projection],[parent.alternate,projection]);
      if(!add(parent,projection))return null;
      continue;
    }
    if(parent.type==='CallExpression'&&!parent.optional&&parent.arguments.includes(node)){
      const index=parent.arguments.indexOf(node);
      if(projection.length&&node.type==='ObjectExpression'){
        const store=storage.insertion(node);
        if(store){
          // All other records must supply the same slot through the same
          // verified paths. Distinct record writers are left opaque.
          if(store.elements.length!==1||!store.loops.every(pattern=>bind(pattern,projection)))return null;
          for(const effect of store.effects)allowed.add(effect);
          continue;
        }
      }
      if(index===1&&member(parent.callee)==='set'){
        const cache=cacheOf(parent.callee.object);
        if(cache?.write!==parent||!cache.reads.every(read=>add(read,projection)))return null;
        for(const op of cache.operations)allowed.add(op);
        continue;
      }
      if(projection.length&&index===0&&member(parent.callee)==='assign'&&builtin(parent.callee.object,'Object')&&
        parent.arguments.length>1&&parent.arguments.slice(1).every(arg=>arg.type==='ObjectExpression'&&
          arg.properties.every(item=>item.type==='Property'&&item.kind==='init'&&
            typeof property(item)==='string'&&!reserved.has(property(item))&&property(item)!==projection[0]))&&
        parents.get(parent)?.type==='ExpressionStatement'){
        allowed.add(parent);allowed.add(parent.callee);continue;
      }
      const calls=localCalls(parent.callee),parameter=calls?.params[index];
      if(parameter?.type!=='Identifier'||!calls.sites.every(call=>
        call.arguments[index]&&call.arguments.every(arg=>arg.type!=='SpreadElement'))||
        !forward(resolve(parameter),projection))return null;
      for(const call of calls.sites)joins.push([call.arguments[index],projection]);
      allowed.add(parent);
      continue;
    }
    if(parent.type==='MemberExpression'&&parent.object===node){
      const key=member(parent),call=parents.get(parent);
      if(projection.length){
        if(typeof key!=='string')return null;
        if(key===projection[0]){
          if(!propertyReadOnly(parent)||!add(parent,projection.slice(1)))return null;
        }else if(!canIgnoreField(parent))return null;
        if(call?.type==='AssignmentExpression'&&call.left===parent)allowed.add(call);
        allowed.add(parent);
        continue;
      }
      const marker=literal(call?.arguments?.[0]);
      if(key!=='includes'||call?.type!=='CallExpression'||call.optional||parent.optional||call.callee!==parent||
        call.arguments.length!==1||typeof marker!=='string'||!/^[A-Za-z0-9_-]{1,48}$/.test(marker))return null;
      allowed.add(parent);allowed.add(call);markers.add(marker);
      tests.set(call,{marker,call,input:node});
      continue;
    }
    if(parent.type==='UnaryExpression'&&parent.operator==='!'||
      ['IfStatement','ConditionalExpression','WhileStatement','DoWhileStatement','ForStatement'].includes(parent.type)&&parent.test===node)continue;
    if(parent.type==='BinaryExpression'&&['===','!=='].includes(parent.operator)){
      comparisons.push([parent.left===node?parent.right:parent.left,projection]);
      continue;
    }
    if(parent.type==='ExpressionStatement')continue;
    return null;
  }
  const known=(node,projection)=>seen.get(node)?.has(JSON.stringify(projection));
  const empty=node=>node?.type==='Literal'&&[null,'',false].includes(node.value)||
    node?.type==='UnaryExpression'&&node.operator==='void'||builtin(node,'undefined');
  if(joins.some(([node,projection])=>!known(node,projection))||
    comparisons.some(([node,projection])=>!known(node,projection)&&!empty(node)))return null;
  return {allowed,markers:[...markers],tests:[...tests.values()]};
}

module.exports={pathObservations};
