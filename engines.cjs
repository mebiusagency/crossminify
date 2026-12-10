'use strict';
const CleanCSS=require('clean-css'),terser=require('terser'),{compactMathCustomProperties}=require('./css-math.cjs'),{requiresModule}=require('./script-mode.cjs');
async function htmlMinify(source,options){
  const {minify}=await import('html-minifier-next');
  const h={...options,continueOnMinifyError:false,minifyURLs:false,minifySVG:false};
  if(h.minifyCSS&&typeof h.minifyCSS==='object'){
    const css={...h.minifyCSS,rebase:false,inline:['none'],sourceMap:false};
    h.minifyCSS=(text,type)=>{
      if(type==='media')return text; // A media condition is not a stylesheet.
      const inline=type==='inline';const input=inline?'a{'+text+'}':text;
      const result=new CleanCSS(css).minify(input);
      if(result.errors?.length)throw Error(result.errors.join('; '));
      const output=compactMathCustomProperties(result.styles||'',css);
      require('./build.cjs').verifyCssUrls(input,output,'Embedded CSS');
      if(!inline)return output;
      if(!output)return '';
      if(!output.startsWith('a{')||!output.endsWith('}'))throw Error('Unexpected inline CSS output.');
      return output.slice(2,-1);
    };
  }
  if(h.minifyJS&&typeof h.minifyJS==='object'){
    const js={...h.minifyJS};if(js.output){js.format={...js.format,...js.output};delete js.output;}
    js.format={...js.format,inline_script:true};
    h.minifyJS=(text,inline)=>{const cfg={...js,toplevel:false,module:!inline&&requiresModule(text),parse:{...js.parse,bare_returns:!!inline}};if(cfg.mangle&&typeof cfg.mangle==='object')cfg.mangle={...cfg.mangle,toplevel:false,properties:false};if(cfg.compress&&typeof cfg.compress==='object')cfg.compress={...cfg.compress,toplevel:false};const q=terser.minify_sync(text,cfg);if(typeof q.code!=='string')throw Error('Embedded JavaScript minification failed.');return q.code;};
  }
  return minify(source,h);
}
module.exports={CleanCSS,terser,htmlMinify};
