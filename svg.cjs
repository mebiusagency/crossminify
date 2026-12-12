'use strict';
const {SaxesParser}=require('saxes'),{scanMarkup,edits}=require('./markup.cjs');
const {createHash}=require('node:crypto');
// Only exact decimal spelling and redundant path grammar are compacted. No
// floating-point arithmetic, color conversion, transforms, or arc rounding.
const arity={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7,Z:0};
function exactNumber(value){
  const m=/^([+-]?)(\d*)(?:\.(\d*))?([eE][+-]?\d+)?$/.exec(value);if(!m)return value;
  let whole=m[2].replace(/^0+(?=\d)/,''),fraction=(m[3]||'').replace(/0+$/,'');
  if(fraction&&/^0*$/.test(whole))whole='';
  // Both spellings denote the same small integer exactly, including in a
  // single-precision path parser. Keep negative zero and fractional input.
  if(!fraction&&m[4]===undefined&&/^[1-9]\d{3,6}$/.test(whole)){
    const zeros=whole.match(/0{3,}$/)?.[0].length;
    if(zeros)return m[1]+whole.slice(0,-zeros)+'e'+zeros;
  }
  const plain=m[1]+(fraction?whole+'.'+fraction:whole||'0');
  if(m[4]){
    const exponent=m[4].replace(/^e\+?(-?)0*(?=\d)/i,'e$1');
    return plain+exponent;
  }
  if(!whole&&fraction&&fraction.length<=24){
    const scientific=m[1]+fraction.replace(/^0+/,'')+'e-'+fraction.length;
    if(scientific.length<plain.length)return scientific;
  }
  return plain;
}
function pathTokens(source){
  if(typeof source!=='string'||source.length>2_000_000)return null;
  const out=[],number=/[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;let i=0,command=null,first=true;
  const space=()=>{while(i<source.length&&/[ \t\r\n]/.test(source[i]))i++;};
  while(i<source.length){space();if(i===source.length)break;
    const c=source[i];let explicit=false;
    if(Object.hasOwn(arity,c.toUpperCase())){command=c;i++;explicit=true;}
    else if(!command||command.toUpperCase()==='Z')return null;
    if(first&&command.toUpperCase()!=='M')return null;first=false;
    const type=command.toUpperCase(),n=arity[type],args=[];
    if(n===0){out.push([command,args]);command=null;continue;}
    for(let k=0;k<n;k++){
      space();if(source[i]===','){if(explicit&&k===0)return null;i++;space();}
      if(type==='A'&&(k===3||k===4)){
        if(source[i]!=='0'&&source[i]!=='1')return null;
        args.push(source[i++]);
        continue;
      }
      number.lastIndex=i;
      const m=number.exec(source);if(!m)return null;
      if(type==='A'&&k<2&&/^[+-]/.test(m[0]))return null;
      args.push(exactNumber(m[0]));i+=m[0].length;
    }
    out.push([command,args]);if(command==='M')command='L';else if(command==='m')command='l';
  }
  return out.length?out:null;
}
function geometryTokens(tokens,shorten=false){
  if(!tokens)return null;
  let x,y,startX,startY,previous;
  return tokens.map(([command,args])=>{
    const type=command.toUpperCase(),absolute=command===type;
    let result=[command,args];
    const cubic=type==='C'||type==='S',quadratic=type==='Q'||type==='T';
    const beginsCurve=cubic&&!['C','S'].includes(previous)||quadratic&&!['Q','T'].includes(previous);
    // At the start of a curve family the implicit control point is the
    // current point itself. Matching coordinates require no reflection or
    // floating-point arithmetic.
    const current=absolute?[x,y]:['0','0'];
    if(beginsCurve&&shorten&&['C','Q'].includes(type)&&args[0]===current[0]&&args[1]===current[1]){
      result=[cubic?(absolute?'S':'s'):(absolute?'T':'t'),args.slice(2)];
    }else if(beginsCurve&&!shorten&&['S','T'].includes(type)&&current.every(value=>value!==undefined)){
      result=[cubic?(absolute?'C':'c'):(absolute?'Q':'q'),[...current,...args]];
    }else if(command==='L'){
      if(shorten&&y!==undefined&&args[1]===y)result=['H',[args[0]]];
      else if(shorten&&x!==undefined&&args[0]===x)result=['V',[args[1]]];
    }else if(shorten&&command==='l'&&args[1]==='0')result=['h',[args[0]]];
    else if(shorten&&command==='l'&&args[0]==='0')result=['v',[args[1]]];
    else if(!shorten&&command==='h')result=['l',[args[0],'0']];
    else if(!shorten&&command==='v')result=['l',['0',args[0]]];
    else if(!shorten&&command==='H'&&y!==undefined)result=['L',[args[0],y]];
    else if(!shorten&&command==='V'&&x!==undefined)result=['L',[x,args[0]]];
    if(type==='Z'){x=startX;y=startY;}
    else if(type==='H')x=absolute?args[0]:undefined;
    else if(type==='V')y=absolute?args[0]:undefined;
    else if(command==='l'&&args[1]==='0')x=undefined;
    else if(command==='l'&&args[0]==='0')y=undefined;
    else {
      x=absolute?args.at(-2):undefined;
      y=absolute?args.at(-1):undefined;
      if(type==='M'){startX=x;startY=y;}
    }
    previous=type;
    return result;
  });
}
function serializePath(tokens){
  let out='',previous=null,last='';
  for(const [command,args] of tokens){
    const implicit=previous===command&&!['M','m','Z','z'].includes(command)||previous==='M'&&command==='L'||previous==='m'&&command==='l';
    if(!implicit)out+=command;
    for(let i=0;i<args.length;i++){
      const value=args[i],afterFlag=command.toUpperCase()==='A'&&(i===4||i===5);
      if((i>0||implicit)&&!afterFlag&&!/^[-+]/.test(value)&&!(value[0]==='.'&&/[.eE]/.test(last)))out+=' ';
      out+=value;
      last=value;
    }
    previous=command;
  }
  return out;
}
function compactPath(source,tokens=pathTokens(source),canonical=geometryTokens(tokens)){
  if(!tokens)return source;
  const geometry=JSON.stringify(canonical);
  let best=source;
  for(const candidate of [serializePath(tokens),serializePath(geometryTokens(tokens,true))]){
    if(candidate.length<best.length&&JSON.stringify(geometryTokens(pathTokens(candidate)))===geometry)best=candidate;
  }
  return best;
}
// Compare XML events without executing content or loading external resources.
function signature(source,paths=false,proposals,graphicsWhitespace=false){
  const hash=createHash('sha256');let root=null;
  const containers=new Set(['svg','g','defs','clipPath','mask']),elements=[];
  const event=value=>hash.update(JSON.stringify(value)).update('\n');
  const parser=new SaxesParser({xmlns:true});
  parser.on('doctype',()=>{throw Error('DTD is outside the supported SVG scope');});
  parser.on('error',e=>{throw e;});
  parser.on('opentag',tag=>{
    if(!root)root=tag;
    if(graphicsWhitespace)elements.push(tag);
    const d=Object.hasOwn(tag.attributes,'d')?tag.attributes.d:null;
    const tokens=d&&paths&&tag.local==='path'?pathTokens(d.value):null;
    const geometry=geometryTokens(tokens);
    if(proposals&&tag.name==='path'&&d){
      const old=d.value,next=tag.uri===root.uri?compactPath(old,tokens,geometry):old;
      proposals.push({old,next});
    }
    event(['open',tag.name,tag.uri,Object.values(tag.attributes).map(a=>[
      a.name,a.uri,a===d?(geometry??a.value):a.value
    ])]);
  });
  parser.on('closetag',tag=>{
    if(graphicsWhitespace)elements.pop();
    event(['close',tag.name]);
  });
  parser.on('text',value=>{
    const owner=elements.at(-1);
    if(!graphicsWhitespace||!owner||owner.uri!==root.uri||!containers.has(owner.local)||!/^[\t\r\n ]*$/.test(value))event(['text',value]);
  });
  for(const name of ['cdata','comment','processinginstruction','xmldecl'])parser.on(name,value=>event([name,value]));
  parser.write(source).close();
  if(root?.local!=='svg'||(root.uri&&root.uri!=='http://www.w3.org/2000/svg'))throw Error('Not a standalone SVG document');
  return hash.digest('hex');
}
function minifySVG(source,{paths=false,imageFormatting=false}={}){
  // The XML validation pass also discovers supported paths. Use the original
  // source spans for edits so unrelated serialization cannot change.
  const proposals=paths&&!/<(?:[\w-]+:)?(?:script|style|animate\w*|set|foreignObject)\b|\b(?:on[a-z]+|attributeName)\s*=/i.test(source)?[]:null;
  const graphicsWhitespace=Boolean(imageFormatting&&proposals&&!/<!--|<!\[CDATA\[|<\?xml-stylesheet|\bxml:space\s*=/i.test(source));
  const before=signature(source,Boolean(proposals),proposals,graphicsWhitespace),changes=[];
  let index=0;
  scanMarkup(source,tag=>{
    if(tag.dynamic||tag.attrs.some(a=>a.value===null||!a.quote))throw Error('Unsupported SVG attribute syntax');
    const original=source.slice(tag.start,tag.end),name=original.match(/^<([^\s/>]+)/)?.[1];if(!name)throw Error('Unsupported SVG element');
    const d=name==='path'&&tag.attrs.find(a=>a.rawName==='d'),proposal=d?proposals?.[index++]:null;
    const compact='<'+name+tag.attrs.map(a=>{
      // XML normalizes literal line breaks and tabs in attributes before
      // tokenizing path data. Character references retain their own values.
      const pathValue=a===d&&proposal?a.value.replace(/\r\n|[\r\n\t]/g,' '):null;
      const value=pathValue!==null&&proposal.old===pathValue?proposal.next:a.value;
      const alternative=a.quote==='"'?"'":'"';
      const escaped=a.quote==='"'?/&quot;|&#0*34;|&#x0*22;/g:/&apos;|&#0*39;|&#x0*27;/g;
      if(!value.includes(alternative)){
        const shorter=value.replace(escaped,a.quote);
        if(shorter.length<value.length)return ' '+a.rawName+'='+alternative+shorter+alternative;
      }
      return ' '+a.rawName+'='+a.quote+value+a.quote;
    }).join('')+(original.endsWith('/>')?'/>':'>');
    if(compact!==original)changes.push([tag.start,tag.end,compact]);
  },kind=>{if(kind==='malformed'||kind==='php')throw Error('Unsupported SVG structure');});
  const result=edits(source,changes);
  if(graphicsWhitespace){
    const compact=result.replace(/>[\t\r\n ]+</g,'><');
    if(compact!==result&&signature(compact,Boolean(proposals),undefined,true)===before)return compact;
  }
  if(result!==source&&signature(result,Boolean(proposals),undefined,graphicsWhitespace)!==before)throw Error('SVG XML events changed');
  return result;
}
module.exports={minifySVG,compactPath,pathTokens,geometryTokens};
