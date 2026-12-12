'use strict';
// Validate the grammar without reserializing numbers, duplicate keys or escapes.
function minifyJSON(source){
  JSON.parse(source);
  return source.replace(/"(?:[^"\\]|\\[\s\S])*"|[ \t\r\n]+/g,token=>token[0]==='"'?token:'');
}
function jsonScript(tag){
  return tag?.name==='script'&&!tag.attrs.some(attribute=>attribute.name==='src')&&
    tag.attrs.some(attribute=>attribute.name==='type'&&attribute.value?.trim().toLowerCase()==='application/ld+json');
}
// Represent short template outputs as JSON string tokens or string content,
// keeping the original instruction bytes and the newline PHP consumes.
function jsonTemplate(source){
  if(!source.includes('<?'))return {text:source,restore:text=>text};
  const spans=require('./php.cjs').phpInstructionSpans(source);
  if(!spans.length||spans.some(({start,end})=>!source.startsWith('<?=',start)||source.slice(end-2,end)!=='?>'))return null;
  const marker='CROSSMINIFY_JSON_SLOT_';
  if(source.includes(marker))return null;
  const {edits}=require('./markup.cjs'),changes=[];
  let at=0,inString=false,escaped=false;
  for(const [index,{start,consumedEnd}] of spans.entries()){
    while(at<start){
      const character=source[at++];
      if(escaped){escaped=false;continue;}
      if(inString&&character==='\\')escaped=true;
      else if(character==='"')inString=!inString;
    }
    if(escaped)return null;
    const token=marker+index+'__';
    changes.push([start,consumedEnd,inString?token:'"'+token+'"']);
    at=consumedEnd;
  }
  const text=edits(source,changes);
  const pattern=new RegExp(marker+'(\\d+)__','g');
  function restore(output){
    let restored=0;
    // The full token is quoted only for a PHP expression in value position.
    const tokens=new RegExp('"'+marker+'(\\d+)__"|'+pattern.source,'g');
    const result=output.replace(tokens,(token,quoted,plain)=>{
      const index=Number(quoted??plain),span=spans[index];
      if(index!==restored++||!span)throw Error('JSON template instruction order changed');
      const originallyQuoted=changes[index][2].startsWith('"');
      if(quoted!==undefined&&!originallyQuoted)
        return '"'+source.slice(span.start,span.consumedEnd)+'"';
      if(quoted===undefined&&originallyQuoted)throw Error('JSON template value position changed');
      return source.slice(span.start,span.consumedEnd);
    });
    if(restored!==spans.length)throw Error('JSON template instruction missing');
    return result;
  }
  return {text,restore};
}
function rewriteStructuredData(source,transform){
  if(!/application\/ld\+json/i.test(source))return source;
  const {scanMarkup,edits}=require('./markup.cjs'),changes=[];
  scanMarkup(source,()=>{},(kind,body,tag,offset)=>{
    if(kind!=='script'||!jsonScript(tag))return;
    try{
      const template=jsonTemplate(body);
      if(!template)return;
      const output=template.restore(transform(template.text));
      if(output!==body)changes.push([offset,offset+body.length,output]);
    }catch{}
  });
  return edits(source,changes);
}
function structuredResourceURLs(source,paths){
  let strings;
  try{const template=jsonTemplate(source);if(!template)return [];strings=jsonStructure(template.text,{values:true}).strings;}catch{return [];}
  const targets=[];
  for(const reference of strings){
    if(!/^(?:https?:\/\/|\/(?!\/))/i.test(reference)||reference.includes('CROSSMINIFY_JSON_SLOT_'))continue;
    let target;
    try{target=decodeURI(new URL(reference,'https://example.invalid').pathname).slice(1);}catch{continue;}
    if(paths.has(target))targets.push({target,reference});
  }
  return targets;
}
// Use a grammar-aware tree for key edits, not a string/brace heuristic.
 // Keep original lexical spans: numbers, duplicate properties, escapes and
 // formatting must never be round-tripped through the parsed JS value.
function jsonStructure(source,{values=false}={}){
  JSON.parse(source);
  const errors=[],root=require('jsonc-parser').parseTree(source,errors,{allowTrailingComma:false,disallowComments:true});
  if(!root||errors.length)throw Error('JSON structure could not be resolved');
  const keys=[],strings=[],stack=[{node:root,path:[],depth:0}];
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
    }else if(values&&node.type==='string')strings.push(node.value);
  }
  keys.sort((a,b)=>a.offset-b.offset);
  return {type:root.type,keys,...(values&&{strings})};
}
module.exports={minifyJSON,jsonStructure,jsonScript,structuredResourceURLs,rewriteStructuredData};
