'use strict';
const {SaxesParser}=require('saxes'),{scanMarkup,edits}=require('./markup.cjs');
// Compare XML events without executing content or loading external resources.
function signature(source){
  const events=[];let root=null;
  const parser=new SaxesParser({xmlns:true});
  parser.on('doctype',()=>{throw Error('DTD is outside the supported SVG scope');});
  parser.on('error',e=>{throw e;});
  parser.on('opentag',tag=>{if(!root)root=tag;events.push(['open',tag.name,tag.uri,Object.values(tag.attributes).map(a=>[a.name,a.uri,a.value])]);});
  parser.on('closetag',tag=>events.push(['close',tag.name]));
  for(const name of ['text','cdata','comment','processinginstruction','xmldecl'])parser.on(name,value=>events.push([name,value]));
  parser.write(source).close();
  if(root?.local!=='svg'||(root.uri&&root.uri!=='http://www.w3.org/2000/svg'))throw Error('Not a standalone SVG document');
  return JSON.stringify(events);
}
function minifySVG(source){
  const before=signature(source),changes=[];
  scanMarkup(source,tag=>{
    if(tag.dynamic||tag.attrs.some(a=>a.value===null||!a.quote))throw Error('Unsupported SVG attribute syntax');
    const original=source.slice(tag.start,tag.end);
    const name=original.match(/^<([^\s/>]+)/)?.[1];if(!name)throw Error('Unsupported SVG element');
    const compact='<'+name+tag.attrs.map(a=>' '+a.rawName+'='+a.quote+a.value+a.quote).join('')+(original.endsWith('/>')?'/>':'>');
    if(compact!==original)changes.push([tag.start,tag.end,compact]);
  },kind=>{if(kind==='malformed'||kind==='php')throw Error('Unsupported SVG structure');});
  const result=edits(source,changes);
  if(signature(result)!==before)throw Error('SVG XML events changed');
  return result;
}
module.exports={minifySVG};
