'use strict';
const postcss=require('postcss'),valueParser=require('postcss-value-parser');
const math=new Set(['calc','min','max','clamp']);
function compactMathCustomProperties(css,options={}){
  if(options.format||options.level===0||options.level?.[1]===false||options.level?.[1]?.removeWhitespace===false||!css.includes('\n'))return css;
  const ast=postcss.parse(css,{map:false});
  ast.walkDecls(d=>{
    if(!d.prop.startsWith('--')||!d.value.includes('\n')||d.raws.value&&d.raws.value.raw!==d.value)return;
    const parsed=valueParser(d.value);const nodes=parsed.nodes;
    if(nodes.length!==1||nodes[0].type!=='function'||!math.has(nodes[0].value.toLowerCase()))return;
    // Keep token boundaries and mandatory whitespace around + and -.
    // Unknown functions, quoted strings, comments and escapes are untouched.
    let supported=true;
    parsed.walk(n=>{
      if(n.unclosed||!['function','word','space','div'].includes(n.type))supported=false;
      if(n.type==='function'&&!math.has(n.value.toLowerCase()))supported=false;
      if(n.type==='word'&&!/^(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:[a-z]+|%)?|[+*/-])$/i.test(n.value))supported=false;
      if(n.type==='div'&&n.value!==','&&n.value!=='/')supported=false;
    });
    if(!supported)return;
    parsed.walk(n=>{
      if(n.type==='function'){n.before='';n.after='';}
      else if(n.type==='space')n.value=' ';
      else if(n.type==='div'&&n.value===','){n.before='';n.after='';}
      else if(n.type==='div'&&n.value==='/'){n.before=n.before?' ':'';n.after=n.after?' ':'';}
    });
    const output=parsed.toString();if(output!==d.value){d.value=output;delete d.raws.value;}
  });
  return ast.toString();
}
module.exports={compactMathCustomProperties};
