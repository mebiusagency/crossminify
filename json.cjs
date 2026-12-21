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
const schemaContext=/^https?:\/\/schema\.org\/?$/i;
const mediaProperties=new Set(['logo','image','thumbnail','thumbnailUrl','contentUrl','embedUrl','icon','screenshot']);
const schemaType=(value,name)=>value===name||value==='https://schema.org/'+name||value==='http://schema.org/'+name;
function structuredDocument(source){
  try{
    const template=jsonTemplate(source);
    if(!template)return null;
    const {keys,strings}=jsonStructure(template.text,{values:true});
    const fields=new Map(strings.map(field=>[JSON.stringify(field.path),field.value]));
    const contexts=keys.filter(key=>key.name==='@context');
    const schema=contexts.length>0&&keys.length===new Set(keys.map(key=>JSON.stringify(key.path))).size&&
      contexts.every(key=>schemaContext.test(fields.get(JSON.stringify(key.path))||''));
    const fieldValue=(base,key)=>fields.get(JSON.stringify([...base,key]));
    const sites=schema?strings.filter(({value,path})=>path.at(-1)==='url'&&
      schemaType(fieldValue(path.slice(0,-1),'@type'),'WebSite')).map(field=>field.value):[];
    const mediaKeys=schema?keys.filter(key=>mediaProperties.has(key.name)):[];
    return {template,strings,sites,mediaKeys,media(field){
      if(!schema)return false;
      const propertyPath=field.path.slice();
      while(typeof propertyPath.at(-1)==='number')propertyPath.pop();
      const property=propertyPath.pop();
      return mediaProperties.has(property)||property==='url'&&['ImageObject','VideoObject','AudioObject'].some(type=>
        schemaType(fieldValue(propertyPath,'@type'),type));
    }};
  }catch{return null;}
}
function structuredResourceURLs(document,paths,site){
  const targets=[],external=[];
  for(const field of document?.strings||[]){
    const reference=field.value;
    if(!/^(?:https?:\/\/|\/)/i.test(reference)||reference.includes('CROSSMINIFY_JSON_SLOT_'))continue;
    let address,pathname;
    try{
      address=new URL(reference,site?.origin||'https://example.invalid');
      pathname=decodeURI(address.pathname);
    }catch{continue;}
    if(site&&address.origin!==site.origin){external.push(field);continue;}
    const root=site?.prefix||'';
    const within=pathname.startsWith(root+'/'),target=within?pathname.slice(root.length+1):null;
    if(site&&!within){external.push(field);continue;}
    if(target&&paths.has(target)){
      const rewritable=Boolean(site&&document.media(field)&&!address.username&&!address.password&&
        !/[\\?#]/.test(target)&&!target.split('/').includes('..')&&!/%(?:2f|5c)/i.test(address.pathname));
      targets.push({target,reference,...(rewritable&&{field,path:address.pathname})});
    }
  }
  return {targets,external};
}
// Public social metadata uses the same proven origin and mount as JSON-LD.
// Only URL-valued media properties are recognized; page identities, titles,
// alt text, dimensions, player pages and unknown metadata are never rewritten.
const socialMediaProperties=new Set([
  'og:image','og:image:url','og:image:secure_url','og:video','og:video:url','og:video:secure_url',
  'og:audio','og:audio:url','og:audio:secure_url','twitter:image','twitter:image:src','twitter:player:stream'
]);
function socialMediaTag(tag){
  return tag.name==='meta'&&tag.attrs.some(a=>['name','property'].includes(a.name)&&socialMediaProperties.has(a.value?.toLowerCase()));
}
function socialResourceURL(tag,paths,site){
  if(tag.name!=='meta'||tag.dynamic||tag.attrs.some(a=>['itemprop','http-equiv','charset'].includes(a.name)))return null;
  const keys=tag.attrs.filter(a=>['name','property'].includes(a.name)),contents=tag.attrs.filter(a=>a.name==='content');
  if(keys.length!==1||contents.length!==1||!socialMediaProperties.has(keys[0].value?.toLowerCase()))return null;
  const [key]=keys,[content]=contents,reference=content.value;
  if(typeof reference!=='string'||!reference||/[\\<>\s'"]/.test(reference))return null;
  const location=/^((?:(?:https?:)?\/\/[^/?#]+)?)(\/(?!\/)[^?#]*)([?#][\s\S]*)?$/i.exec(reference);
  if(!location)return null;
  const {targets,external}=structuredResourceURLs({strings:[{value:reference}],media:()=>true},paths,site);
  const target=targets[0];
  return {key,content,reference,site,location,external:external.length>0,target:target?.target,
    rewritable:Boolean(target?.field)};
}
function relocatedSocialURL(record,destination){
  return record.location[1]+record.site.prefix+'/'+destination+(record.location[3]||'');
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
    }else if(values&&node.type==='string')strings.push({value:node.value,path,offset:node.offset,length:node.length});
  }
  keys.sort((a,b)=>a.offset-b.offset);
  return {type:root.type,keys,...(values&&{strings})};
}
module.exports={minifyJSON,jsonStructure,jsonScript,structuredDocument,structuredResourceURLs,socialMediaTag,socialResourceURL,relocatedSocialURL,rewriteStructuredData};
