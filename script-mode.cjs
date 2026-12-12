'use strict';
const {AsyncLocalStorage}=require('node:async_hooks');
const acorn=require('acorn');
const analysisContext=new AsyncLocalStorage();

async function withJavaScriptAnalysis(run){
  const cache={module:new Map(),script:new Map(),indices:new WeakMap(),scopes:new WeakMap()};
  try{return await analysisContext.run(cache,run);}
  finally{cache.module.clear();cache.script.clear();}
}
function releaseJavaScriptAnalysis(){
  const cache=analysisContext.getStore();
  // The graph and identifier passes are finished. Terser builds its own
  // trees and does not need the intermediate versions retained here.
  cache?.module.clear();
  cache?.script.clear();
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
function syntaxIndex(ast){
  const cache=analysisContext.getStore()?.indices;
  const known=cache?.get(ast);
  if(known)return known;
  const nodes=[],ancestors=[];
  function collect(node,parent){
    if(typeof node?.type!=='string')return;
    nodes.push(node);ancestors.push(parent);
    for(const child of Object.values(node)){
      if(Array.isArray(child))for(const item of child)collect(item,node);
      else if(child&&typeof child==='object')collect(child,node);
    }
  }
  collect(ast,null);
  let parents;
  const index={nodes,ancestors,get parents(){
    if(!parents){
      parents=new Map();
      for(let i=0;i<nodes.length;i++)parents.set(nodes[i],ancestors[i]);
    }
    return parents;
  }};
  cache?.set(ast,index);
  return index;
}
function walk(ast,visit){
  const {nodes,ancestors}=syntaxIndex(ast);
  for(let i=0;i<nodes.length;i++)visit(nodes[i],ancestors[i]);
}
function scopeIndex(ast){
  const cache=analysisContext.getStore()?.scopes;
  if(cache?.has(ast))return cache.get(ast);
  for(const node of syntaxIndex(ast).nodes)if(!node.range)node.range=[node.start,node.end];
  const manager=require('eslint-scope').analyze(ast,{ecmaVersion:2022,sourceType:ast.sourceType,optimistic:false,ignoreEval:false});
  cache?.set(ast,manager);
  return manager;
}
// Use module semantics only when the file is explicitly an ES module or
// cannot be parsed as a classic script but is valid module syntax.
function requiresModule(source){
  try{parseAs(source,'script');return false;}
  catch{try{parseAs(source,'module');return true;}catch{return false;}}
}
module.exports={requiresModule,parseAs,parseJS,withJavaScriptAnalysis,releaseJavaScriptAnalysis,scopeIndex,syntaxIndex,walk};
