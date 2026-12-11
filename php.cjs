'use strict';
const {edits}=require('./markup.cjs');
// Parser-backed source spans. No user PHP is executed, emitted, or regenerated.
function parsePHP(source){
  const Engine=require('php-parser');
  return new Engine({parser:{suppressErrors:false,extractDoc:true},ast:{withPositions:true,withSource:true}}).parseCode(source,'template.php');
}
function walkPHP(root,fn){
  const stack=[root],seen=new Set();while(stack.length){const n=stack.pop();if(!n||typeof n!=='object'||seen.has(n))continue;seen.add(n);if(Array.isArray(n)){stack.push(...n);continue;}if(typeof n.kind==='string')fn(n);for(const [k,v] of Object.entries(n))if(k!=='loc'&&v&&typeof v==='object')stack.push(v);}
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
function minifyPHP(source,onNote=()=>{}){
  // Magic line/byte offsets are observable, including in otherwise static HTML.
  if(locationSensitivePHP(source))return source;
  try{
    parsePHP(source);const tokens=phpTokens(source);
    // Preserve all comments, literal content, PHP delimiters, and emitted HTML.
    // In particular, do not remove line terminators after // or # comments.
    if(tokens.some(t=>['T_START_HEREDOC','T_END_HEREDOC'].includes(t.type)))return source;
    const output=tokens.map((t,i)=>{
      if(t.type!=='T_WHITESPACE')return t.value;
      const prev=tokens[i-1],next=tokens[i+1];
      if(!prev||!next)return t.value;
      if(prev.type==='T_COMMENT'&&/^(?:\/\/|#)/.test(prev.value))return t.value;
      const a=prev.value.slice(-1),b=next.value[0];
      return /[;,()\[\]{}]/.test(a)||/[;,()\[\]{}]/.test(b)?'':' ';
    }).join('');
    if(output.length>=source.length)return source;
    if(significant(phpTokens(output))!==significant(tokens))throw Error('PHP token equivalence check failed');
    parsePHP(output);return output;
  }catch(e){onNote('PHP instructions preserved: '+e.message);return source;}
}
module.exports={phpKeys,parsePHP,walkPHP,phpTokens,phpInstructionSpans,maskPhpInstructions,minifyPHP,locationSensitivePHP};
