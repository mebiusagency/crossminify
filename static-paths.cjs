'use strict';
// Deliberately bounded, side-effect-free expression evaluation. Unknown nodes
// are never executed. No assumptions about identifier bindings or coercion.
function staticString(node,depth=0){
  if(!node||depth>32)return undefined;
  if(node.type==='Literal'&&typeof node.value==='string')return node.value;
  if(node.type==='BinaryExpression'&&node.operator==='+'){
    const left=staticString(node.left,depth+1),right=staticString(node.right,depth+1);
    if(left!==undefined&&right!==undefined&&left.length+right.length<=16384)return left+right;
  }
  if(node.type==='TemplateLiteral'){
    let value='';
    for(let i=0;i<node.quasis.length;i++){
      const part=node.quasis[i].value.cooked;
      if(part==null)return undefined;
      value+=part;
      if(i<node.expressions.length){const v=staticString(node.expressions[i],depth+1);if(v===undefined)return undefined;value+=v;}
      if(value.length>16384)return undefined;
    }
    return value;
  }
  return undefined;
}
module.exports={staticString};
