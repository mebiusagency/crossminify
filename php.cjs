'use strict';
const {AsyncLocalStorage}=require('node:async_hooks');
const {edits}=require('./markup.cjs');
const analysisContext=new AsyncLocalStorage();
async function withPhpAnalysis(run){
  const cache={trees:new Map(),spans:new Map()};
  try{return await analysisContext.run(cache,run);}
  finally{cache.trees.clear();cache.spans.clear();}
}
// Parser-backed source spans. No user PHP is executed, emitted, or regenerated.
function parsePHP(source){
  const trees=analysisContext.getStore()?.trees;
  if(trees?.has(source))return trees.get(source);
  const Engine=require('php-parser');
  const tree=new Engine({parser:{suppressErrors:false,extractDoc:true},ast:{withPositions:true,withSource:true}}).parseCode(source,'template.php');
  trees?.set(source,tree);
  return tree;
}
function walkPHP(root,fn){
  const stack=[[root,null]],seen=new Set();
  while(stack.length){
    const [node,parent]=stack.pop();
    if(!node||typeof node!=='object'||seen.has(node))continue;
    seen.add(node);
    if(Array.isArray(node)){
      for(const child of node)stack.push([child,parent]);
      continue;
    }
    if(typeof node.kind==='string')fn(node,parent);
    for(const [key,value] of Object.entries(node))if(key!=='loc'&&value&&typeof value==='object')stack.push([value,node]);
  }
}
function phpKeys(source,map,bindings=[],onUnknown=()=>{}){
  const names=new Set(bindings.map(n=>n.replace(/^\$/,'')));if(!names.size)return source;
  let ast;try{ast=parsePHP(source);}catch(e){onUnknown('PHP syntax outside parser support');return source;}
  const changes=[];
  walkPHP(ast,n=>{
    if(n.kind!=='offsetlookup'||n.what?.kind!=='variable'||!names.has(n.what.name))return;
    const k=n.offset,start=k?.loc?.start?.offset,end=k?.loc?.end?.offset,raw=Number.isInteger(start)&&Number.isInteger(end)?source.slice(start,end):'';
    if(k?.kind!=='string'||!/^(['"])[A-Za-z_][A-Za-z0-9_]*\1$/.test(raw)||raw.slice(1,-1)!==k.value){onUnknown('Dynamic PHP key for $'+n.what.name);return;}
    if(map.has(k.value))changes.push([start,end,raw[0]+map.get(k.value)+raw[0]]);
  });
  return edits(source,changes);
}
function phpTokens(source){
  const Engine=require('php-parser'),raw=new Engine().tokenGetAll(source);
  let offset=0;const tokens=raw.map(t=>{const type=Array.isArray(t)?t[0]:null,value=Array.isArray(t)?t[1]:t;if(typeof value!=='string')throw Error('Unknown PHP lexer token');const result={type,value,start:offset,end:offset+value.length};offset+=value.length;return result;});
  if(tokens.map(t=>t.value).join('')!==source)throw Error('PHP lexer did not preserve source spans');
  return tokens;
}
function phpInstructionSpans(source){
  const cache=analysisContext.getStore()?.spans;
  if(cache?.has(source))return cache.get(source);
  const spans=[];
  let start=null;
  for(const token of phpTokens(source)){
    if(token.type==='T_OPEN_TAG'||token.type==='T_OPEN_TAG_WITH_ECHO')start=token.start;
    if(start!==null&&token.type==='T_CLOSE_TAG'){
      // PHP consumes an immediate newline as part of the closing tag.
      spans.push({start,end:token.start+2,consumedEnd:token.end});
      start=null;
    }
  }
  if(start!==null)spans.push({start,end:source.length,consumedEnd:source.length});
  cache?.set(source,spans);
  return spans;
}
function maskPhpInstructions(source){
  const spans=phpInstructionSpans(source);
  if(!spans.length)return null;
  let marker='CROSSMINIFY_PHP_';
  while(source.includes(marker))marker+='_';
  const pattern=new RegExp('<\\?(?:=|php )'+marker+'(\\d+)__\\?>','g');
  const blocks=spans.map(span=>source.slice(span.start,span.consumedEnd));
  const masked=edits(source,spans.map((span,index)=>[
    span.start,span.consumedEnd,(blocks[index].startsWith('<?=')?'<?=':'<?php ')+marker+index+'__?>'
  ]));
  function restore(output){
    let restored=0;
    const result=output.replace(pattern,(_,index)=>{
      if(Number(index)!==restored||restored>=blocks.length)throw Error('PHP placeholder order changed');
      return blocks[restored++];
    });
    if(restored!==blocks.length||result.includes(marker))throw Error('PHP placeholder lost or changed');
    return result;
  }
  return {masked,pattern,blocks,restore};
}
const significant=tokens=>JSON.stringify(tokens.filter(t=>t.type!=='T_WHITESPACE').map(t=>[t.type,t.value]));
function locationSensitivePHP(source){return /\b(?:__LINE__|__COMPILER_HALT_OFFSET__|__halt_compiler)\b/i.test(source);}
function privatePhpArrayKeys(source,assignment,references,keepNames){
  if(assignment.right?.kind!=='array')return [];
  function keyToken(key){
    if(key?.kind!=='string'||!/^[A-Za-z_][\w-]*$/.test(key.value))return null;
    const start=key.loc?.start?.offset,end=key.loc?.end?.offset,raw=source.slice(start,end);
    if(raw.slice(1,-1)!==key.value||!/^(['"])[A-Za-z_][\w-]*\1$/.test(raw))return null;
    return {start,end,quote:raw[0],value:key.value};
  }
  const props=new Map(),reads=new Map();
  for(const entry of assignment.right.items){
    const key=keyToken(entry?.key);
    if(!key||entry.unpack||entry.byRef||props.has(key.value))return [];
    props.set(key.value,key);
  }
  for(const reference of references){
    if(reference.start===assignment.left.loc.start.offset)continue;
    const access=reference.parent;
    if(access?.kind!=='offsetlookup'||access.what.loc.start.offset!==reference.start)return [];
    const key=keyToken(access.offset);
    if(!key||!props.has(key.value))return [];
    const tokens=reads.get(key.value)||[];
    tokens.push(key);reads.set(key.value,tokens);
  }
  const plans=[];
  let counter=0;
  for(const [name,tokens] of reads){
    if(keepNames.has(name))continue;
    let replacement;
    do{replacement='m'+(counter++).toString(36);}while(props.has(replacement)||keepNames.has(replacement));
    if(replacement.length>=name.length)continue;
    const changes=[props.get(name),...tokens].map(({start,end,quote})=>[start,end,quote+replacement+quote]);
    plans.push({original:name,replacement,changes});
  }
  return plans;
}
function obfuscatePhpLocals(source,keepNames,templateBindings=new Set()){
  if((!templateBindings.size&&!/\bfunction\b/i.test(source))||locationSensitivePHP(source))return {source,mappings:[]};
  let ast;
  try{ast=parsePHP(source);}catch{return {source,mappings:[]};}
  const changes=[],mappings=[];
  const scopeKinds=new Set(['function','method','closure','arrowfunc','class','trait','interface','enum']);
  const opaqueKinds=new Set(['eval','include','global','static','unset','goto']);
  const implicit=new Set(['this','GLOBALS','_SERVER','_GET','_POST','_FILES','_COOKIE','_SESSION','_REQUEST','_ENV',
    'argc','argv','http_response_header','php_errormsg','HTTP_RAW_POST_DATA']);
  const reflective=new Set(['compact','extract','get_defined_vars','mb_parse_str','call_user_func',
    'call_user_func_array','forward_static_call','forward_static_call_array']);
  const simpleName=n=>n?.kind==='variable'&&typeof n.name==='string'&&!n.curly?n.name:null;
  walkPHP(ast,scope=>{
    const template=scope.kind==='program'&&templateBindings.size>0;
    const body=template?scope:scope.body;
    if((!template&&!['function','method'].includes(scope.kind))||!body?.children)return;
    const parameters=new Set((scope.arguments||[]).map(argument=>argument.name.name));
    const occurrences=new Map(),assignments=new Map(),ineligible=new Set();
    let opaque=false;
    for(const statement of body.children){
      const expression=statement.kind==='expressionstatement'?statement.expression:statement;
      if(expression.kind==='assign'&&expression.operator==='='){
        const name=simpleName(expression.left);
        if(name&&(!template||templateBindings.has(name))&&!assignments.has(name))assignments.set(name,{expression,end:statement.loc.end.offset});
      }
    }
    if(!assignments.size)return;
    walkPHP(body,(node,parent)=>{
      if(scopeKinds.has(node.kind)||opaqueKinds.has(node.kind))opaque=true;
      if(node.kind==='string'&&reflective.has(node.value.split('\\').at(-1).toLowerCase()))opaque=true;
      if(node.kind==='call'){
        // Dynamic calls can dispatch to PHP constructs that inspect or
        // populate local variables. Ordinary named calls are independent.
        const callee=node.what;
        if(callee?.kind==='name'){
          const name=callee.name.split('\\').at(-1).toLowerCase();
          if(reflective.has(name))opaque=true;
        }else if(!['propertylookup','staticlookup','nullsafepropertylookup'].includes(callee?.kind))opaque=true;
      }
      if(node.kind!=='variable')return;
      const name=simpleName(node);
      if(!name){opaque=true;return;}
      const start=node.loc?.start?.offset,end=node.loc?.end?.offset;
      if(source.slice(start,end)!=='$'+name){ineligible.add(name);return;}
      const refs=occurrences.get(name)||[];
      refs.push({start,end,parent});occurrences.set(name,refs);
    });
    if(opaque)return;
    const occupied=new Set([...parameters,...occurrences.keys(),...ineligible,...implicit]);
    let counter=0;
    for(const [name,assignment] of assignments){
      const refs=occurrences.get(name);
      if(!refs||refs.length<2||parameters.has(name)||implicit.has(name)||ineligible.has(name)||
        refs.filter(({start})=>start<assignment.end).length!==1)continue;
      const location={binding:template?name:scope.name.name,bindingOffset:assignment.expression.left.loc.start.offset};
      for(const plan of template?[]:privatePhpArrayKeys(source,assignment.expression,refs,keepNames)){
        changes.push(...plan.changes);
        mappings.push({kind:'php-array-key',...location,original:plan.original,replacement:plan.replacement});
      }
      if(keepNames.has(name)||keepNames.has('$'+name))continue;
      let next;
      do{next='m'+(counter++).toString(36);}while(occupied.has(next)||keepNames.has(next)||keepNames.has('$'+next));
      if(next.length>=name.length)continue;
      for(const {start,end} of refs)changes.push([start,end,'$'+next]);
      mappings.push({kind:template?'php-template-local':'php-local',...location,original:'$'+name,replacement:'$'+next});
    }
  });
  if(!changes.length)return {source,mappings:[]};
  const output=edits(source,changes);
  try{parsePHP(output);}catch{return {source,mappings:[]};}
  return {source:output,mappings};
}
function obfuscatePhpPrivateMethods(source,keepNames){
  if(!/\bfinal\s+class\b/i.test(source)||
    /\b(?:Reflection\w*|method_exists|get_class_methods|is_callable|call_user_func(?:_array)?|class_alias|debug_(?:print_)?backtrace|getTrace(?:AsString)?|eval|include(?:_once)?|require(?:_once)?|__METHOD__|__FUNCTION__)\b|\bnew\s+\$|(?:->|::)\s*(?:bind|bindTo|call)\b/i.test(source))return {source,mappings:[]};
  let ast;
  try{ast=parsePHP(source);}catch{return {source,mappings:[]};}
  const changes=[],mappings=[],observed=new Set([...keepNames].map(name=>name.toLowerCase()));
  walkPHP(ast,node=>{if(node.kind==='string')observed.add(node.value.toLowerCase());});
  const classKinds=new Set(['class','trait','interface','enum']);
  walkPHP(ast,scope=>{
    if(scope.kind!=='class'||!scope.isFinal||!scope.name||scope.extends||scope.implements?.length||
      scope.body.some(child=>child.kind==='traituse'))return;
    const methods=scope.body.filter(node=>node.kind==='method');
    const occupied=new Set(methods.map(method=>method.name.name.toLowerCase()));
    if([...occupied].some(name=>name.startsWith('__')))return;
    const candidates=new Map(methods.filter(method=>method.visibility==='private'&&!method.isStatic&&
      /^[A-Za-z_][\w]*$/.test(method.name.name)).map(method=>[method.name.name.toLowerCase(),{method,calls:[]}]));
    if(!candidates.size)return;
    const blocked=new Set(observed);
    let opaque=false;
    walkPHP(scope,(node,parent)=>{
      if(node!==scope&&classKinds.has(node.kind))opaque=true;
      if(!['propertylookup','staticlookup','nullsafepropertylookup'].includes(node.kind))return;
      if(parent?.kind==='call'&&parent.what===node){
        if(node.offset?.kind!=='identifier'){opaque=true;return;}
      }else if(node.offset?.kind!=='identifier')return;
      const name=node.offset.name.toLowerCase(),candidate=candidates.get(name);
      if(!candidate)return;
      if(node.kind==='propertylookup'&&node.what?.kind==='variable'&&node.what.name==='this'&&
        parent?.kind==='call'&&parent.what===node&&!parent.arguments.some(argument=>argument.kind==='variadicplaceholder')){
        candidate.calls.push(node.offset);
      }else blocked.add(name);
    });
    if(opaque)return;
    let counter=0;
    for(const [name,{method,calls}] of candidates){
      if(blocked.has(name)||!calls.length)continue;
      let replacement;
      do{replacement='m'+(counter++).toString(36);}while(occupied.has(replacement)||blocked.has(replacement));
      if(replacement.length>=name.length)continue;
      const tokens=[method.name,...calls];
      if(tokens.some(token=>source.slice(token.loc.start.offset,token.loc.end.offset)!==token.name))continue;
      for(const token of tokens)changes.push([token.loc.start.offset,token.loc.end.offset,replacement]);
      mappings.push({kind:'php-method',binding:scope.name.name,bindingOffset:method.name.loc.start.offset,
        original:method.name.name,replacement});
    }
  });
  if(!changes.length)return {source,mappings:[]};
  const output=edits(source,changes);
  try{parsePHP(output);}catch{return {source,mappings:[]};}
  return {source:output,mappings};
}
function minifyPHP(source,onNote=()=>{}){
  // Magic line/byte offsets are observable, including in otherwise static HTML.
  if(locationSensitivePHP(source))return source;
  try{
    parsePHP(source);const tokens=phpTokens(source);
    // Preserve all comments, literal content, PHP delimiters, and emitted HTML.
    // In particular, do not remove line terminators after // or # comments.
    if(tokens.some(t=>['T_START_HEREDOC','T_END_HEREDOC'].includes(t.type)))return source;
    const operator=/[=+*%|^!~?:.<>&/-]/;
    const compact=more=>tokens.map((t,i)=>{
      if(t.type!=='T_WHITESPACE')return t.value;
      const prev=tokens[i-1],next=tokens[i+1];
      if(!prev||!next)return t.value;
      if(prev.type==='T_COMMENT'&&/^(?:\/\/|#)/.test(prev.value))return t.value;
      const a=prev.value.slice(-1),b=next.value[0];
      if(/[;,()\[\]{}]/.test(a)||/[;,()\[\]{}]/.test(b))return '';
      if(more&&(prev.type==='T_CONSTANT_ENCAPSED_STRING'||next.type==='T_CONSTANT_ENCAPSED_STRING'))return '';
      if(more&&(operator.test(a)!==operator.test(b)||a!=='$'&&b==='$'))return '';
      return ' ';
    }).join('');
    const expected=significant(tokens);
    for(const more of [true,false]){
      const output=compact(more);
      if(output.length>=source.length)continue;
      if(significant(phpTokens(output))!==expected)continue;
      parsePHP(output);return output;
    }
    return source;
  }catch(e){onNote('PHP instructions preserved: '+e.message);return source;}
}
module.exports={phpKeys,parsePHP,walkPHP,phpTokens,phpInstructionSpans,maskPhpInstructions,minifyPHP,locationSensitivePHP,
  obfuscatePhpLocals,obfuscatePhpPrivateMethods,withPhpAnalysis};
