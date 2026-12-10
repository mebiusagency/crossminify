'use strict';
const {edits}=require('./markup.cjs');
// A deliberately narrow lexer: only a configured PHP variable followed by a
// bracketed literal string may be rewritten. Other PHP tokens are untouched.
function phpKeys(source,map,bindings=[],onUnknown=()=>{}){
  const names=new Set(bindings.map(n=>n.startsWith('$')?n:'$'+n));if(!names.size)return source;
  const changes=[];let cursor=0;
  while((cursor=source.indexOf('<?',cursor))>=0){if(/^<\?xml\b/i.test(source.slice(cursor))){const end=source.indexOf('?>',cursor);cursor=end<0?source.length:end+2;continue;}
    let i=cursor+2;const tokens=[];let unsupported=false;
    while(i<source.length&&!source.startsWith('?>',i)){
      if(/\s/.test(source[i])){i++;continue;}
      if(source.startsWith('/*',i)){const end=source.indexOf('*/',i+2);i=end<0?source.length:end+2;continue;}
      if(source.startsWith('//',i)||source[i]==='#'&&source[i+1]!=='['){while(i<source.length&&!/[\r\n]/.test(source[i])&&!source.startsWith('?>',i))i++;continue;}
      if(source.startsWith('<<<',i)){unsupported=true;const end=source.indexOf('?>',i+3);i=end<0?source.length:end;break;}
      const a=i,c=source[i];if(c==='"'||c==="'"||c==='`'){i++;while(i<source.length&&source[i]!==c){if(source[i]==='\\')i++;i++;}if(i<source.length)i++;tokens.push({kind:'string',a,b:i,v:source.slice(a,i)});continue;}
      const id=/^\$[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i));if(id){i+=id[0].length;tokens.push({kind:'var',a,b:i,v:id[0]});continue;}
      i++;tokens.push({kind:'punct',a,b:i,v:c});
    }
    if(unsupported){onUnknown('Unsupported PHP heredoc/nowdoc');cursor=i+2;continue;}
    for(let k=0;k<tokens.length;k++)if(tokens[k].kind==='var'&&names.has(tokens[k].v)&&tokens[k+1]?.v==='['){const key=tokens[k+2],end=tokens[k+3];if(key?.kind==='string'&&end?.v===']'&&/^(['"])[A-Za-z_][A-Za-z0-9_]*\1$/.test(key.v)){const v=key.v.slice(1,-1);if(map.has(v))changes.push([key.a,key.b,key.v[0]+map.get(v)+key.v[0]]);}else onUnknown('Dynamic PHP key for '+tokens[k].v);}
    cursor=i+2;
  }
  return edits(source,changes);
}
module.exports={phpKeys};
