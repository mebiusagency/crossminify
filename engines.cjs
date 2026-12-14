'use strict';
const CleanCSS=require('clean-css'),terser=require('terser'),{minifyCss}=require('./css-fidelity.cjs'),{requiresModule}=require('./script-mode.cjs');
const {withCompileConstants}=require('./globals.cjs');
async function htmlMinify(source,options,onNote=()=>{},definitions){
  const {minify}=await import('html-minifier');
  // Keep the existing per-element boundaries. Script and stylesheet order,
  // separate scopes, and element identity are observable.
  const h={...options,minifyCSS:options?.minifyCSS??false,continueOnMinifyError:false,minifyURLs:false,minifySVG:false,mergeScripts:false,mergeStyles:false};
  if(h.minifyCSS===true)h.minifyCSS={};
  if(h.minifyCSS&&typeof h.minifyCSS!=='object'&&typeof h.minifyCSS!=='function'){
    throw Error('Invalid setting crossminify.advanced.html.minifyCSS: expected a boolean or Clean-CSS options.');
  }
  if(h.minifyCSS&&typeof h.minifyCSS==='object'){
    const css={...h.minifyCSS,rebase:false,inline:['none'],sourceMap:false};
    h.minifyCSS=(text,type)=>{
      if(type==='media')return text; // A media condition is not a stylesheet.
      const inline=type==='inline';const input=inline?'a{'+text+'}':text;
      const output=minifyCss(input,css,CleanCSS,(before,after)=>require('./build.cjs').verifyCssUrls(before,after,'Embedded CSS'),onNote);
      if(!inline)return output;
      if(!output)return '';
      if(!output.startsWith('a{')||!output.endsWith('}'))throw Error('Unexpected inline CSS output.');
      return output.slice(2,-1);
    };
  }
  if(h.minifyJS&&typeof h.minifyJS==='object'){
    const js={...h.minifyJS};if(js.output){js.format={...js.format,...js.output};delete js.output;}
    js.format={...js.format,inline_script:true};
    h.minifyJS=(text,inline,module)=>{
      if(/<\?(?:php\s+|=)CROSSMINIFY_PHP_+\d+__\?>/i.test(text))return text;
      const cfg={...js,toplevel:false,module:!inline&&(module||requiresModule(text)),parse:{...js.parse,bare_returns:!!inline}};
      if(cfg.mangle&&typeof cfg.mangle==='object')cfg.mangle={...cfg.mangle,toplevel:false,properties:false};
      if(cfg.compress&&typeof cfg.compress==='object')cfg.compress={...cfg.compress,toplevel:false};
      const q=terser.minify_sync(text,withCompileConstants(cfg,definitions,text));
      if(typeof q.code!=='string')throw Error('Embedded JavaScript minification failed.');return q.code;
    };
  }
  return minify(source,h);
}
module.exports={CleanCSS,terser,htmlMinify};
