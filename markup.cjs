'use strict';
// Offset-preserving scanner for static HTML/SVG/PHP templates. It is not a DOM parser.
// Unsupported constructs are reported instead of guessing at their meaning.
const rawTags=new Set(['script','style','textarea','title','xmp','iframe','noembed','noframes','plaintext']);
const tagName=/^[A-Za-z][A-Za-z0-9:_-]*/;
// Recognize only side-effect-free, finite PHP output consisting of plain
// literals, or a strict comparison of a variable with a literal.
// Arbitrary variables, dictionary access and function calls remain opaque.
function finitePhpOutput(body){
  const m=/^<\?(?:=\s*|php\s+echo\s+)([\s\S]*?)\s*;?\s*\?>$/i.exec(body);
  if(!m)return null;
  const atom="(?:'[A-Za-z0-9 _.,!:-]*'|\"[A-Za-z0-9 _.,!:-]*\")";
  const expr=m[1].trim();
  if(new RegExp('^'+atom+'$').test(expr))return [expr.slice(1,-1)];
  const conditional=new RegExp('^\\$[A-Za-z_][A-Za-z0-9_]*\\s*(?:===|!==)\\s*'+atom+'\\s*\\?\\s*('+atom+')\\s*:\\s*('+atom+')$').exec(expr);
  return conditional?[conditional[1].slice(1,-1),conditional[2].slice(1,-1)]:null;
}
// Expand only finite, quote-safe PHP output in a quoted markup value.
// Keep the original template intact; callers may protect the resulting names.
function finiteMarkupValue(value){
  if(typeof value!=='string'||!value.includes('<?'))return null;
  let values=[''],offset=0;
  while(offset<value.length){
    const start=value.indexOf('<?',offset);
    if(start<0){values=values.map(v=>v+value.slice(offset));break;}
    const end=value.indexOf('?>',start+2);if(end<0)return null;
    const prefix=value.slice(offset,start),parts=finitePhpOutput(value.slice(start,end+2));
    if(!parts||values.length*parts.length>32)return null;
    values=values.flatMap(v=>parts.map(part=>v+prefix+part));offset=end+2;
    if(values.some(v=>v.length>16384))return null;
  }
  return values.some(v=>v.length>16384)?null:[...new Set(values)];
}
const inertAttribute=/^\s+(?:hidden|disabled|checked|selected|readonly|multiple|required|autofocus|open|inert|controls|muted|loop|autoplay|novalidate|formnovalidate|playsinline)(?:\s+)?$/i;
function finitePhpAttributes(body,next){
  const values=finitePhpOutput(body);
  return values!==null&&/^[\s/>]$/.test(next||'')&&values.every(v=>v===''||inertAttribute.test(v));
}
function scanMarkup(source, fn, opaque=()=>{}) {
  let i=0;
  let phpSpans,phpEnds;
  const instructionSpans=()=>{
    if(!phpSpans){
      try{phpSpans=/<\?(?:php\s|=)/i.test(source)?require('./php.cjs').phpInstructionSpans(source):[];}
      catch{phpSpans=[];}
      phpEnds=new Map(phpSpans.map(span=>[span.start,span.end]));
    }
    return phpSpans;
  };
  const instructionEnd=start=>{
    instructionSpans();
    if(phpEnds.has(start))return phpEnds.get(start);
    const end=source.indexOf('?>',start+2);
    return end<0?source.length:end+2;
  };
  while((i=source.indexOf('<',i))!==-1){
    const start=i;
    if(source.startsWith('<!--',i)){let end=source.indexOf('-->',i+4);i=end<0?source.length:end+3;continue;}
    if(source.startsWith('<?',i)){i=instructionEnd(i);opaque(/^<\?xml\b/i.test(source.slice(start,i))?'xml':'php',source.slice(start,i),undefined,start);continue;}
    if(source.startsWith('<![CDATA[',i)){let end=source.indexOf(']]>',i+9);i=end<0?source.length:end+3;opaque('cdata',source.slice(start,i));continue;}
    if(source[i+1]==='!'||source[i+1]==='/'){const end=source.indexOf('>',i+2);i=end<0?source.length:end+1;continue;}
    const m=tagName.exec(source.slice(i+1));if(!m){i++;continue;}
    const name=m[0].toLowerCase();i+=1+m[0].length;const attrs=[];let dynamic=false,dynamicPhp=false,dynamicOther=false,closed=false;
    while(i<source.length){
      while(i<source.length&&/\s/.test(source[i]))i++;
      if(source[i]==='>'){i++;closed=true;break;}
      if(source.startsWith('/>',i)){i+=2;closed=true;break;}
      if(source.startsWith('<?',i)){const begin=i;i=instructionEnd(i);if(!finitePhpAttributes(source.slice(begin,i),source[i]))dynamic=dynamicPhp=true;continue;}
      const a=/^[^\s=<>/"'`]+/.exec(source.slice(i));if(!a){dynamic=dynamicOther=true;i++;continue;}
      const attrStart=i, attrName=a[0];i+=attrName.length;
      while(i<source.length&&/\s/.test(source[i]))i++;
      let value=null,valueStart=null,valueEnd=null,quote='';
      if(source[i]==='='){
        i++;while(i<source.length&&/\s/.test(source[i]))i++;
        if(source[i]==='"'||source[i]==="'"){
          quote=source[i++];valueStart=i;
          while(i<source.length&&source[i]!==quote){if(source.startsWith('<?',i)){const begin=i;i=instructionEnd(i);if(finitePhpOutput(source.slice(begin,i))===null)dynamic=dynamicPhp=true;continue;}i++;}
          valueEnd=i;value=source.slice(valueStart,i);if(source[i]===quote)i++;else dynamic=dynamicOther=true;
        }else{
          valueStart=i;while(i<source.length&&!/[\s>]/.test(source[i]))i++;valueEnd=i;value=source.slice(valueStart,i);
        }
      }
      attrs.push({name:attrName.toLowerCase(),rawName:attrName,start:attrStart,end:attrStart+attrName.length,value,valueStart,valueEnd,quote});
    }
    if(!closed){opaque('malformed',source.slice(start));break;}
    const tag={name,start,end:i,attrs,dynamic,dynamicPhp,dynamicOther};fn(tag);
    if(rawTags.has(name)){
      const re=new RegExp('</'+name+'(?=[\\s>/])','gi');re.lastIndex=i;
      let end=re.exec(source);
      while(end&&instructionSpans().some(span=>span.start>=i&&span.start<=end.index&&span.end>end.index))end=re.exec(source);
      const finish=end?end.index:source.length;
      opaque(name,source.slice(i,finish),tag,i);i=finish;
    }
  }
}
function edits(source,changes){
  const sorted=[...changes];
  if(!sorted.length)return source;
  sorted.sort((a,b)=>b[0]-a[0]);
  const parts=[];
  let end=source.length;
  for(const [start,stop,replacement] of sorted){
    if(start<0||stop<start||stop>end)throw Error('Overlapping source edits');
    parts.push(source.slice(stop,end),''+replacement);
    end=start;
  }
  parts.push(source.slice(0,end));
  return parts.reverse().join('');
}
module.exports={scanMarkup,edits,finitePhpOutput,finiteMarkupValue};
