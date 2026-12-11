'use strict';
// Validate the grammar without reserializing numbers, duplicate keys or escapes.
function minifyJSON(source){
  JSON.parse(source);
  return source.replace(/"(?:[^"\\]|\\[\s\S])*"|[ \t\r\n]+/g,token=>token[0]==='"'?token:'');
}
// Use a grammar-aware tree for key edits, not a string/brace heuristic.
 // Keep original lexical spans: numbers, duplicate properties, escapes and
 // formatting must never be round-tripped through the parsed JS value.
function jsonStructure(source){
  JSON.parse(source);
  const errors=[],root=require('jsonc-parser').parseTree(source,errors,{allowTrailingComma:false,disallowComments:true});
  if(!root||errors.length)throw Error('JSON structure could not be resolved');
  const keys=[],stack=[{node:root,path:[],depth:0}];
  while(stack.length){
    const {node,path,depth}=stack.pop();
    if(node.type==='object'){
      const properties=node.children||[];
      for(let i=properties.length-1;i>=0;i--){
        const [key,value]=properties[i].children||[];
        if(!key||!value||key.type!=='string')throw Error('Invalid JSON property node');
        const next=[...path,key.value];
        keys.push({name:key.value,path:next,depth:depth+1,offset:key.offset,length:key.length});
        stack.push({node:value,path:next,depth:depth+1});
      }
    }else if(node.type==='array'){
      const children=node.children||[];
      for(let i=children.length-1;i>=0;i--)stack.push({node:children[i],path:[...path,i],depth:depth+1});
    }
  }
  keys.sort((a,b)=>a.offset-b.offset);
  return {type:root.type,keys};
}
module.exports={minifyJSON,jsonStructure};
