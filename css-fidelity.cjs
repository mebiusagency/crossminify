'use strict';
const postcss=require('postcss'),valueParser=require('postcss-value-parser'),selector=require('postcss-selector-parser');
const {compactMathCustomProperties}=require('./css-math.cjs');
// Clean-CSS truncates fractional milliseconds before converting them to
// seconds. Removing zero units can also change the CSS value's type.
const exactLevelOne={roundingPrecision:false,replaceTimeUnits:false,replaceZeroUnits:false};
function colorSafeOptions(options={}){
  const cfg={...options,rebase:false,inline:['none'],sourceMap:false};
  const c=cfg.compatibility;
  cfg.compatibility=c&&typeof c==='object'?{...c,properties:{...c.properties,colors:false,zeroUnits:false}}:
    ((typeof c==='string'&&c?c:'*').split(',').filter(x=>!/^[-+]properties\.(?:colors|zeroUnits)$/.test(x)).join(',')||'*')+',-properties.zeroUnits,-properties.colors';
  const level=cfg.level;
  if(level===0||level==='0')return cfg;
  if(level===undefined||level===1||level==='1'||level===2||level==='2')cfg.level={1:{...exactLevelOne},2:level===2||level==='2'};
  else if(level&&typeof level==='object'){
    const one=level[1];
    cfg.level={...level};
    if(one!==false&&(one!==undefined||level[2]))cfg.level[1]=typeof one==='string'?
      [one,...Object.keys(exactLevelOne).map(key=>key+':false')].join(';'):
      {...(one&&typeof one==='object'?one:{}),...exactLevelOne};
    else if(level[2])cfg.level[1]={...exactLevelOne};
  }
  return cfg;
}
const sensitiveProperty=/color|background|border|outline|shadow|fill|stroke|filter|opacity|mask|blend|text-decoration|text-emphasis|column-rule|initial-value|paint|lighting|^--/i;
const sensitiveValue=/#|\\|\b(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|device-cmyk|contrast-color|color-contrast|var|attr|env)\s*\(|\b(?:currentcolor|transparent)\b/i;
// Compare exact value tokens, not rounded RGB conversions. Ignore formatting
// whitespace around delimiters and between tokens, not the tokens themselves.
function valueTokens(value,preserveFallbackEdges=false){
  function read(nodes){const out=[];for(const n of nodes){
    if(n.type==='comment')continue;
    if(n.type==='space'){if(out.length&&!['space','div'].includes(out.at(-1)[0]))out.push(['space']);continue;}
    if(n.type==='div'&&out.at(-1)?.[0]==='space')out.pop();
    if(n.type==='function'){
      const token=['function',n.value,!!n.unclosed,read(n.nodes)];
      if(preserveFallbackEdges&&n.value.toLowerCase()==='var'){
        const comma=n.nodes.find(child=>child.type==='div'&&child.value===',');
        if(comma)token.push([Boolean(comma.after),Boolean(n.after)]);
      }
      out.push(token);
    }else out.push([n.type,n.value,n.quote||'',!!n.unclosed]);
  }if(out.at(-1)?.[0]==='space')out.pop();return out;}
  return read(valueParser(value).nodes);
}
function selectors(s){try{const ast=selector().astSync(s,{lossless:false});ast.walkAttributes(n=>{if(n.operator&&typeof n.value==='string')n.setValue(n.value,{quoteMark:'\"'});});return ast.nodes.map(n=>n.toString()).sort();}catch{return [s];}}
function contextOf(n,contexts){
  if(contexts.has(n.parent))return contexts.get(n.parent);
  const result=[];for(let p=n.parent;p&&p.type!=='root';p=p.parent){
  if(p.type==='rule')result.unshift(['rule',selectors(p.selector)]);
  else if(p.type==='atrule')result.unshift(['at',p.name,valueTokens(p.params)]);
  else result.unshift([p.type]);
  }
  contexts.set(n.parent,result);
  return result;
}
function colorRecords(source){
  const ast=postcss.parse(source,{map:false}),records=[],contexts=new WeakMap();
  ast.walk(n=>{
    if(n.type==='atrule'&&/^(?:supports|property)$/i.test(n.name))records.push({key:[contextOf(n,contexts),'at',n.name],value:valueTokens(n.params),node:n});
    if(n.type!=='decl'||(!sensitiveProperty.test(n.prop)&&!sensitiveValue.test(n.value)))return;
    const raw=n.raws.value?.raw??n.value;
    records.push({key:[contextOf(n,contexts),n.prop,!!n.important],value:valueTokens(raw,n.prop.startsWith('--')),node:n,raw});
  });
  return {ast,records};
}
const signature=records=>JSON.stringify(records.map(r=>[r.key,r.value]));
function colorSignature(source){return signature(colorRecords(source).records);}
// With only single-property optimizations enabled, restore an exact source
// value if its declaration still has the same ordered structural identity.
// Never restore across shorthand merges, removed declarations or changed rules.
function restoreValues(before,after){
  const a=before.records,b=after.records;
  if(a.length!==b.length||a.some((r,i)=>JSON.stringify(r.key)!==JSON.stringify(b[i].key)))return null;
  let count=0;
  for(let i=0;i<a.length;i++)if(JSON.stringify(a[i].value)!==JSON.stringify(b[i].value)){
    if(a[i].node.type!=='decl'||b[i].node.type!=='decl')return null;
    b[i].node.value=a[i].raw;delete b[i].node.raws.value;count++;
  }
  return {css:after.ast.toString(),count};
}
// Last-resort formatting compaction only: do not reserialize declaration
// values, remove comments, change selectors or reorder anything.
function compactFormatting(source,options){
  if(options.format||options.level===0||options.level==='0'||options.level?.[1]===false||options.level?.[1]?.removeWhitespace===false)return source;
  const ast=postcss.parse(source,{map:false});
  ast.walk(n=>{
    if(typeof n.raws.before==='string'&&/^\s*$/.test(n.raws.before))n.raws.before='';
    if(typeof n.raws.after==='string'&&/^\s*$/.test(n.raws.after))n.raws.after='';
    if(n.type==='rule'||n.type==='atrule'){if(typeof n.raws.between==='string'&&/^\s*$/.test(n.raws.between))n.raws.between='';}
    if(n.type==='decl'&&!n.prop.startsWith('--')&&typeof n.raws.between==='string'&&/^\s*:\s*$/.test(n.raws.between))n.raws.between=':';
  });
  if(/^\s*$/.test(ast.raws.after||''))ast.raws.after='';
  return ast.toString();
}
function minifyCss(source,options,Engine,verify,onNote=()=>{}){
  const cfg=colorSafeOptions(options),before=colorRecords(source),baseline=signature(before.records);
  function candidate(config,repair=false){
    const q=new Engine(config).minify(source);
    if(q.errors?.length)throw Error(q.errors.join('; '));
    if(q.warnings?.length)onNote(q.warnings.join('; '));
    const output=compactMathCustomProperties(q.styles,config);
    const after=colorRecords(output);
    verify(before.ast,after.ast);
    if(signature(after.records)===baseline)return output;
    if(repair){const fixed=restoreValues(before,after);if(fixed){
      const restored=compactMathCustomProperties(fixed.css,config);
      const restoredRecords=colorRecords(restored);
      verify(before.ast,restoredRecords.ast);
      if(signature(restoredRecords.records)===baseline){onNote('CSS exact source values restored ('+fixed.count+' declarations).');return restored;}
    }}
    return null;
  }
  const structural=cfg.level&&typeof cfg.level==='object'&&!!cfg.level[2];
  let output=candidate(cfg,!structural);
  if(output!==null)return output;
  // Structural rewrites can change color declarations even with the value
  // optimizer disabled. Retry without those transformations, then fall back
  // to formatting only if the independent token audit still disagrees.
  if(structural){
    output=candidate({...cfg,level:{...cfg.level,2:false}},true);
    if(output!==null){onNote('CSS structural optimization reduced to preserve exact color declarations.');return output;}
  }
  output=compactMathCustomProperties(compactFormatting(source,cfg),cfg);
  const formatted=colorRecords(output);
  verify(before.ast,formatted.ast);
  onNote('CSS value optimization skipped to preserve exact color declarations.');
  return signature(formatted.records)===baseline?output:source;
}
// A selector's rightmost compound is enough to rule out elements that cannot
// match. Discarding other selector conditions keeps the estimate conservative.
function whitespaceSelectors(source){
  if(!/white-space|\\/i.test(source))return [];
  const rules=new Map();
  try{
    postcss.parse(source,{map:false}).walkDecls(declaration=>{
      const property=declaration.prop.toLowerCase(),value=declaration.value.trim().toLowerCase();
      if(property==='white-space'){
        if(/^(?:normal|nowrap|collapse(?:\s+(?:wrap|nowrap))?)$/.test(value))return;
      }else if(property==='white-space-collapse'){
        if(value==='collapse')return;
      }else if(!property.includes('\\'))return;
      if(declaration.parent.type!=='rule'){
        rules.set('',[]);
        return;
      }
      const ast=selector().astSync(declaration.parent.selector);
      for(const rule of ast.nodes){
        let compound=[];
        for(const node of rule.nodes){
          if(node.type==='combinator')compound=[];
          else if(['tag','class','id'].includes(node.type))compound.push([node.type,node.value]);
        }
        rules.set(JSON.stringify(compound),compound);
      }
    });
    return [...rules.values()];
  }catch{return [[]];}
}
function changesWhitespace(source){
  if(/\bwhiteSpace(?:Collapse)?\b|\bwhite-space(?:-collapse)?\b/.test(source))return true;
  if(!/[.\[]/.test(source))return false;
  const {parseJS}=require('./script-mode.cjs'),{staticString}=require('./static-paths.cjs');
  const property=node=>node?.type==='MemberExpression'?(node.computed?staticString(node.property):node.property.name):undefined;
  const changesCssText=node=>{
    const value=staticString(node);
    return value===undefined||whitespaceSelectors('x{'+value+'}').length>0;
  };
  const significantProperty=name=>name===undefined||/^(?:whiteSpace(?:Collapse)?|white-space(?:-collapse)?|all)$/i.test(name);
  let ast;
  try{ast=parseJS(source);}catch{return /\b(?:style|cssText|setProperty)\b|\\/.test(source);}
  const pending=[[ast,null]];
  while(pending.length){
    const [node,parent]=pending.pop();
    if(node.type==='MemberExpression'&&property(node)==='style'&&
      !(parent?.type==='MemberExpression'&&parent.object===node))return true;
    if(node.type==='AssignmentExpression'&&property(node.left?.object)==='style'){
      const name=property(node.left);
      if(name==='cssText'?changesCssText(node.right):significantProperty(name))return true;
    }
    if(node.type==='CallExpression'){
      const name=property(node.callee);
      if(name==='setProperty'&&property(node.callee.object)==='style'&&significantProperty(staticString(node.arguments[0])))return true;
      if(name==='setAttribute'&&staticString(node.arguments[0])?.toLowerCase()==='style'&&changesCssText(node.arguments[1]))return true;
      if(name==='insertRule'||name==='replaceSync'){
        const rule=staticString(node.arguments[0]);
        if(rule===undefined||whitespaceSelectors(rule).length)return true;
      }
    }
    for(const child of Object.values(node)){
      if(Array.isArray(child)){
        for(const entry of child)if(entry?.type)pending.push([entry,node]);
      }else if(child?.type)pending.push([child,node]);
    }
  }
  return false;
}
module.exports={colorSafeOptions,colorSignature,minifyCss,whitespaceSelectors,changesWhitespace};
