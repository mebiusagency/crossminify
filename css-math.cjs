'use strict';
const postcss=require('postcss'),valueParser=require('postcss-value-parser');
const math=new Set(['calc','min','max','clamp']);
const numeric=/^(?:[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(?:[a-z]+|%)?|e|pi|-?infinity|nan)$/i;
const customName=/^--[-\w\u0080-\uFFFF]+$/u;
const cssSpace=/^[\t\n\f\r ]*$/;
const multiline=/[\n\r\f]/;

function varArguments(node){
  const [name,comma]=node.nodes;
  if(name?.type!=='word'||!customName.test(name.value))return false;
  return !comma||comma.type==='div'&&comma.value===',';
}

function supported(node){
  if(node.unclosed||!cssSpace.test(node.before??'')||!cssSpace.test(node.after??''))return false;
  switch(node.type){
    case 'space': return cssSpace.test(node.value);
    case 'word':
      // Outside calc(), the value parser can leave multiplication attached
      // to adjacent terms. The spelling and each existing space stay intact.
      return /^[+*/-]$/.test(node.value)||numeric.test(node.value)||
        node.value.includes('*')&&!node.value.includes('**')&&node.value.split('*').every(part=>!part||numeric.test(part));
    case 'div': return node.value===','||node.value==='/';
    case 'function': {
      const name=node.value.toLowerCase();
      if(name==='var')return varArguments(node)&&node.nodes.slice(1).every(supported);
      return (!name||math.has(name))&&node.nodes.every(supported);
    }
    default: return false;
  }
}

const oneSpace=value=>value?' ':'';
function compact(node,inVar=false){
  if(node.type==='space')node.value=' ';
  else if(node.type==='div'){
    // Keep spacing between slash and a following token, including *.
    // Inside a fallback, even punctuation can be part of substituted data.
    const trim=node.value===','&&!inVar;
    node.before=trim?'':oneSpace(node.before);
    node.after=trim?'':oneSpace(node.after);
  }else if(node.type==='function'){
    const isVar=node.value.toLowerCase()==='var';
    node.before='';
    // A fallback is a token sequence. Preserve the presence of whitespace
    // both after its opening comma and before its closing parenthesis.
    node.after=isVar&&node.nodes.length>1?oneSpace(node.after):'';
    for(const child of node.nodes)compact(child,isVar);
  }
}

function compactMathCustomProperties(css,options={}){
  if(options.format||options.level===0||options.level==='0'||options.level?.[1]===false||
    options.level?.[1]?.removeWhitespace===false||!multiline.test(css))return css;

  const ast=postcss.parse(css,{map:false});
  ast.walkDecls(declaration=>{
    if(!declaration.prop.startsWith('--')||!multiline.test(declaration.value)||
      declaration.raws.value&&declaration.raws.value.raw!==declaration.value)return;

    const parsed=valueParser(declaration.value);
    const [root]=parsed.nodes;
    if(parsed.nodes.length!==1||root.type!=='function'||!math.has(root.value.toLowerCase())||!supported(root))return;

    compact(root);
    const output=parsed.toString();
    if(output!==declaration.value){
      declaration.value=output;
      delete declaration.raws.value;
    }
  });
  return ast.toString();
}
module.exports={compactMathCustomProperties};
