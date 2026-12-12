'use strict';
// Deliberately bounded, side-effect-free expression evaluation. Unknown nodes
// are never executed. No assumptions about identifier bindings or coercion.
function staticString(node,depth=0,resolve=()=>undefined){
  if(!node||depth>32)return undefined;
  if(node.type==='Literal'&&typeof node.value==='string')return node.value;
  if(node.type==='Identifier')return resolve(node,depth+1);
  if(node.type==='BinaryExpression'&&node.operator==='+'){
    const left=staticString(node.left,depth+1,resolve),right=staticString(node.right,depth+1,resolve);
    if(left!==undefined&&right!==undefined&&left.length+right.length<=16384)return left+right;
  }
  if(node.type==='TemplateLiteral'){
    let value='';
    for(let i=0;i<node.quasis.length;i++){
      const part=node.quasis[i].value.cooked;
      if(part==null)return undefined;
      value+=part;
      if(i<node.expressions.length){const v=staticString(node.expressions[i],depth+1,resolve);if(v===undefined)return undefined;value+=v;}
      if(value.length>16384)return undefined;
    }
    return value;
  }
  return undefined;
}
// Factor a single conditional out of an otherwise literal string expression.
// The original condition must still run once, at the same evaluation site.
function staticConditionalString(node){
  function append(left,right){
    if(!left||!right||left.test&&right.test)return null;
    const values=left.values.map((value,i)=>value+right.values[i]);
    return values.every(value=>value.length<=16384)?{test:left.test||right.test,values}:null;
  }
  const literal=value=>typeof value==='string'?{values:[value,value]}:null;
  function read(expression,depth=0){
    if(!expression||depth>32)return null;
    if(expression.type==='ConditionalExpression'){
      const values=[staticString(expression.consequent),staticString(expression.alternate)];
      return values.every(value=>typeof value==='string'&&value.length<=16384)?{test:expression.test,values}:null;
    }
    if(expression.type==='BinaryExpression'&&expression.operator==='+'){
      return append(read(expression.left,depth+1),read(expression.right,depth+1));
    }
    if(expression.type==='TemplateLiteral'){
      let output=literal(expression.quasis[0].value.cooked);
      for(const [index,part] of expression.expressions.entries()){
        output=append(append(output,read(part,depth+1)),literal(expression.quasis[index+1].value.cooked));
        if(!output)return null;
      }
      return output;
    }
    return literal(staticString(expression,depth));
  }
  const result=read(node);
  return result?.test?result:null;
}
function finiteStringPlan(node,bindings,maxDepth,maxValues){
  const valueOf=expression=>bindings.get(expression)?.value??staticString(expression);
  const targetOf=expression=>bindings.get(expression)?.node??expression;
  function collect(expression,depth=0){
    if(!expression||depth>maxDepth)return null;
    if(expression.type==='ConditionalExpression'){
      const a=collect(expression.consequent,depth+1),b=collect(expression.alternate,depth+1);
      return a&&b&&a.length+b.length<=maxValues?[...a,...b]:null;
    }
    const value=valueOf(expression);
    return value===undefined?null:[{target:targetOf(expression),value}];
  }
  const leaves=collect(node);
  if(leaves)return {leaves,values:leaves.map(leaf=>leaf.value)};
  const target=targetOf(node),combined=staticConditionalString(target);
  return combined?{target,...combined}:null;
}
function finiteStringEdits(plan,transform){
  const values=plan.values.map(transform);
  if(plan.test){
    if(values.every((value,i)=>value===plan.values[i]))return [];
    // Leave the predicate's source span open for independent edits inside it.
    return [[plan.target.start,plan.test.start,'(('],
      [plan.test.end,plan.target.end,')?'+JSON.stringify(values[0])+':'+JSON.stringify(values[1])+')']];
  }
  return plan.leaves.flatMap(({target,value},i)=>values[i]===value?[]:[[target.start,target.end,JSON.stringify(values[i])]]);
}
// Analyze only direct const declarations inside a function body. Restrict
// rewriting to a uniquely named local binding with one use in the same body.
// Other aliases, globals, mutable values and arbitrary code remain unknown.
const localStringCache=new WeakMap();
function singleUseLocalStrings(ast,walk,lexical){
  if(localStringCache.has(ast))return localStringCache.get(ast);
  const parents=lexical?.parents??new Map(),ids=new Map(),bodies=[];let opaque=false;
  function collect(n){
    if(n.type==='WithStatement'||n.type==='Identifier'&&n.name==='eval')opaque=true;
    if(n.type==='Identifier'){const list=ids.get(n.name)||[];list.push(n);ids.set(n.name,list);}
    if(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(n.type)&&n.body?.type==='BlockStatement')bodies.push(n.body);
  }
  if(lexical)for(const node of lexical.nodes)collect(node);
  else walk(ast,(node,parent)=>{parents.set(node,parent);collect(node);});
  const result=new Map();
  localStringCache.set(ast,result);
  if(opaque)return result;
  const nearestFunctionBody=n=>{for(let p=parents.get(n);p;p=parents.get(p)){if(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(p.type))return p.body;}return null;};
  for(const body of bodies){
    const declarations=new Map();
    for(const stmt of body.body)if(stmt.type==='VariableDeclaration'&&stmt.kind==='const')for(const d of stmt.declarations)if(d.id.type==='Identifier'&&d.init)declarations.set(d.id.name,d);
    const resolve=(node,depth)=>{const d=declarations.get(node.name);if(!d||d.end>=node.start||nearestFunctionBody(node)!==body)return undefined;return staticString(d.init,depth,resolve);};
    for(const [name,d] of declarations){
      const occurrences=ids.get(name)||[];if(occurrences.length!==2)continue;
      const use=occurrences.find(n=>n!==d.id);
      if(!use||use.start<=d.end||nearestFunctionBody(use)!==body)continue;
      // Only an argument/source or a value branch of that expression is
      // eligible. A reference in a conditional test can observe the value.
      let candidate=use,parent=parents.get(candidate);
      while(parent?.type==='ConditionalExpression'&&parent.test!==candidate){
        candidate=parent;
        parent=parents.get(candidate);
      }
      if(!(parent?.type==='ImportExpression'&&parent.source===candidate)&&!(['CallExpression','NewExpression'].includes(parent?.type)&&parent.arguments[0]===candidate))continue;
      // Avoid references in nested blocks/scopes (catch, loop, class, etc.).
      let q=parent,blocked=false;while(q&&q!==body){if(['BlockStatement','CatchClause','ForStatement','ForInStatement','ForOfStatement','ClassBody','SwitchStatement'].includes(q.type)){blocked=true;break;}q=parents.get(q);}
      if(blocked||q!==body)continue;
      const value=staticString(d.init,0,resolve);result.set(use,{value,node:d.init});
    }
  }
  return result;
}
function glob(pattern){
  if(typeof pattern!=='string'||!pattern.trim()||pattern.startsWith('/')||pattern.includes('\\')||pattern.split('/').includes('..')||/[\[\]{}!]/.test(pattern))throw Error('Invalid exclusion pattern: '+pattern);
  let re='^';for(let i=0;i<pattern.length;i++){const c=pattern[i];if(c==='*'&&pattern[i+1]==='*'){i++;if(pattern[i+1]==='/'){i++;re+='(?:.*/)?';}else re+='.*';}else if(c==='*')re+='[^/]*';else if(c==='?')re+='[^/]';else re+=c.replace(/[.*+?^$()|\\]/g,'\\$&');}return new RegExp(re+'$');
}
function preserveMatcher(patterns=[]){if(!Array.isArray(patterns))throw Error('Exclusions must be an array.');const rules=patterns.map(glob);return p=>rules.some(r=>r.test(p.replaceAll('\\','/')));}
module.exports={staticString,staticConditionalString,finiteStringPlan,finiteStringEdits,singleUseLocalStrings,preserveMatcher};
