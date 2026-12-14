'use strict';

const member=node=>node?.type==='MemberExpression'?(node.computed?node.property.value:node.property.name):undefined;
function field(property){
  if(property?.type!=='Property'||property.computed||property.kind!=='init'||property.method)return undefined;
  return property.key.type==='Identifier'?property.key.name:property.key.value;
}

// Model the elements of a locally owned sequence. A shared use of the array
// or one of its records invalidates the slot proof instead of widening it to
// every similarly named object in the project.
function localStorage({parents,resolve},{privateBinding,propertyReadOnly}){
  const arrays=new Map(),approved=new Set();
  function sequence(binding){
    if(arrays.has(binding))return arrays.get(binding);
    if(binding?.kind!=='const'||!privateBinding(binding))return null;
    const init=binding.init;
    const mapped=init?.type==='CallExpression'&&!init.optional&&member(init.callee)==='map'&&
      init.arguments.length===1&&init.arguments[0].type==='ArrowFunctionExpression'&&
      init.arguments[0].body.type==='ObjectExpression'?init.arguments[0].body:null;
    if(!mapped&&(init?.type!=='ArrayExpression'||init.elements.some(element=>element?.type!=='ObjectExpression')))return null;
    const elements=mapped?[mapped]:[...init.elements],loops=[],effects=[];
    for(const ref of binding.refs){
      const owner=parents.get(ref),call=parents.get(owner);
      if(owner?.type==='ForOfStatement'&&owner.right===ref&&!owner.await&&owner.left.type==='VariableDeclaration'&&
        owner.left.kind==='const'&&owner.left.declarations.length===1){loops.push(owner.left.declarations[0].id);continue;}
      if(owner?.object===ref&&member(owner)==='length'&&propertyReadOnly(owner)){effects.push(owner);continue;}
      if(!mapped&&owner?.object===ref&&member(owner)==='push'&&!owner.optional&&call?.type==='CallExpression'&&
        !call.optional&&call.callee===owner&&call.arguments.every(argument=>argument.type==='ObjectExpression')){
        elements.push(...call.arguments);effects.push(owner,call);continue;
      }
      arrays.set(binding,null);
      return null;
    }
    const result={elements,loops,effects,mapper:mapped?init:null};
    arrays.set(binding,result);
    return result;
  }
  function immutableRecordSlot(pattern,key,budget,effects){
    if(pattern.type==='ObjectPattern')return pattern.properties.every(prop=>
      typeof field(prop)==='string'&&prop.value.type==='Identifier');
    const record=resolve(pattern);
    if(!budget||record?.kind!=='const'||!privateBinding(record))return false;
    return record.refs.every(ref=>{
      const use=parents.get(ref),name=member(use);
      if(use?.type==='VariableDeclarator'&&use.init===ref)return immutableRecordSlot(use.id,key,budget-1,effects);
      if(use?.object!==ref||typeof name!=='string')return false;
      if(name===key||!propertyReadOnly(use)){
        const operation=parents.get(use);
        if(name===key&&!propertyReadOnly(use)||name!==key&&
          (operation?.type!=='AssignmentExpression'||operation.left!==use||!['=','??=','||=','&&='].includes(operation.operator)))return false;
        if(operation?.type==='AssignmentExpression'&&operation.left===use)effects.push(operation);
      }
      effects.push(use);
      return true;
    });
  }
  function origins(storage,key){
    const {elements,loops,effects,mapper}=storage;
    if(!elements.length||!loops.length||typeof key!=='string'||key==='__proto__')return null;
    const uses=[...effects];
    if(!loops.every(pattern=>immutableRecordSlot(pattern,key,8,uses)))return null;
    const result=[];
    for(const element of elements){
      if(element.properties.some(prop=>typeof field(prop)!=='string'||field(prop)==='__proto__'))return null;
      const matching=element.properties.filter(prop=>field(prop)===key);
      if(matching.length!==1)return null;
      result.push(matching[0].value);
    }
    if(mapper)uses.push(mapper,mapper.callee);
    for(const operation of uses)approved.add(operation);
    return result;
  }
  function insertion(value){
    const parent=parents.get(value);
    if(parent?.type!=='CallExpression'||member(parent.callee)!=='push'||!parent.arguments.includes(value))return null;
    const store=sequence(resolve(parent.callee.object));
    if(!store?.elements.includes(value)||!store.loops.length)return null;
    return store;
  }
  return {sequence,origins,insertion,approved};
}

module.exports={field,localStorage};
