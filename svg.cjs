'use strict';
const {SaxesParser}=require('saxes'),{scanMarkup,edits}=require('./markup.cjs');
// Only exact decimal spelling and redundant path grammar are compacted. No
// floating-point arithmetic, color conversion, transforms, or arc rounding.
const arity={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7,Z:0};
function exactNumber(value){
  const m=/^([+-]?)(\d*)(?:\.(\d*))?([eE][+-]?\d+)?$/.exec(value);if(!m)return value;
  let whole=m[2].replace(/^0+(?=\d)/,''),fraction=(m[3]||'').replace(/0+$/,'');
  if(fraction&&/^0*$/.test(whole))whole='';
  return m[1]+(fraction?whole+'.'+fraction:whole||'0')+(m[4]||'');
}
function pathTokens(source){
  if(typeof source!=='string'||source.length>2_000_000)return null;
  const out=[];let i=0,command=null,first=true;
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
      const m=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(i));if(!m)return null;
      if(type==='A'&&k<2&&/^[+-]/.test(m[0]))return null;
      args.push(exactNumber(m[0]));i+=m[0].length;
    }
    out.push([command,args]);if(command==='M')command='L';else if(command==='m')command='l';
  }
  return out.length?out:null;
}
function compactPath(source){
  const tokens=pathTokens(source);if(!tokens)return source;let out='',previous=null;
  for(const [command,args] of tokens){
    const implicit=previous===command&&!['M','m','Z','z'].includes(command)||previous==='M'&&command==='L'||previous==='m'&&command==='l';
    if(!implicit)out+=command;
    for(let i=0;i<args.length;i++){const value=args[i];if((i>0||implicit)&&!/^[-+]/.test(value))out+=' ';out+=value;}
    previous=command;
  }
  return out.length<source.length&&JSON.stringify(pathTokens(out))===JSON.stringify(tokens)?out:source;
}
// Compare XML events without executing content or loading external resources.
function signature(source,paths=false,proposals){
  const events=[];let root=null;
  const parser=new SaxesParser({xmlns:true});
  parser.on('doctype',()=>{throw Error('DTD is outside the supported SVG scope');});
  parser.on('error',e=>{throw e;});
  parser.on('opentag',tag=>{
    if(!root)root=tag;
    const d=Object.hasOwn(tag.attributes,'d')?tag.attributes.d:null;
    if(proposals&&tag.name==='path'&&d){
      const old=d.value,next=tag.uri===root.uri?compactPath(old):old;
      proposals.push({old,next});
    }
    events.push(['open',tag.name,tag.uri,Object.values(tag.attributes).map(a=>[
      a.name,a.uri,paths&&tag.local==='path'&&a.name==='d'?(pathTokens(a.value)??a.value):a.value
    ])]);
  });
  parser.on('closetag',tag=>events.push(['close',tag.name]));
  for(const name of ['text','cdata','comment','processinginstruction','xmldecl'])parser.on(name,value=>events.push([name,value]));
  parser.write(source).close();
  if(root?.local!=='svg'||(root.uri&&root.uri!=='http://www.w3.org/2000/svg'))throw Error('Not a standalone SVG document');
  return JSON.stringify(events);
}
function minifySVG(source,{paths=false}={}){
  // The XML validation pass also discovers supported paths. Use the original
  // source spans for edits so unrelated serialization cannot change.
  const proposals=paths&&!/<(?:[\w-]+:)?(?:script|style|animate\w*|set|foreignObject)\b|\b(?:on[a-z]+|attributeName)\s*=/i.test(source)?[]:null;
  const before=signature(source,false,proposals),changes=[];
  let index=0,changedPath=false;
  scanMarkup(source,tag=>{
    if(tag.dynamic||tag.attrs.some(a=>a.value===null||!a.quote))throw Error('Unsupported SVG attribute syntax');
    const original=source.slice(tag.start,tag.end),name=original.match(/^<([^\s/>]+)/)?.[1];if(!name)throw Error('Unsupported SVG element');
    const d=name==='path'&&tag.attrs.find(a=>a.rawName==='d'),proposal=d?proposals?.[index++]:null;
    const compact='<'+name+tag.attrs.map(a=>{let v=a.value;if(a===d&&proposal?.old===v&&proposal.next!==v){v=proposal.next;changedPath=true;}return ' '+a.rawName+'='+a.quote+v+a.quote;}).join('')+(original.endsWith('/>')?'/>':'>');
    if(compact!==original)changes.push([tag.start,tag.end,compact]);
  },kind=>{if(kind==='malformed'||kind==='php')throw Error('Unsupported SVG structure');});
  const result=edits(source,changes);
  if(changedPath){if(signature(result,true)!==signature(source,true))throw Error('Exact SVG path tokens changed');}
  else if(signature(result)!==before)throw Error('SVG XML events changed');
  return result;
}
module.exports={minifySVG,compactPath,pathTokens};
