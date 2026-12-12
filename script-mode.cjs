'use strict';
const {AsyncLocalStorage}=require('node:async_hooks');
const acorn=require('acorn');
const analysisContext=new AsyncLocalStorage();

async function withJavaScriptAnalysis(run){
  const cache={module:new Map(),script:new Map()};
  try{return await analysisContext.run(cache,run);}
  finally{cache.module.clear();cache.script.clear();}
}
function parseAs(source,sourceType){
  const cache=analysisContext.getStore()?.[sourceType];
  if(cache?.has(source)){
    const result=cache.get(source);
    if(result.error)throw result.error;
    return result.ast;
  }
  try{
    const comments=[];
    const ast=acorn.parse(source,{ecmaVersion:'latest',sourceType,allowHashBang:true,
      onComment:(_block,_text,start,end)=>comments.push([start,end])});
    Object.defineProperty(ast,'commentSpans',{value:comments});
    cache?.set(source,{ast});
    return ast;
  }catch(error){
    cache?.set(source,{error});
    throw error;
  }
}
function parseJS(source){
  try{return parseAs(source,'module');}catch{return parseAs(source,'script');}
}
// Use module semantics only when the file is explicitly an ES module or
// cannot be parsed as a classic script but is valid module syntax.
function requiresModule(source){
  try{parseAs(source,'script');return false;}
  catch{try{parseAs(source,'module');return true;}catch{return false;}}
}
module.exports={requiresModule,parseJS,withJavaScriptAnalysis};
