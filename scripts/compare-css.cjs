'use strict';
const fs=require('node:fs/promises'),zlib=require('node:zlib'),path=require('node:path');
const CleanCSS=require('clean-css'),{transform}=require('lightningcss'),postcss=require('postcss');
const {chromium}=require('playwright'),source=require('../tests/css-corpus.cjs');
const {readSettings}=require('../settings.cjs'),{minifyCss}=require('../css-fidelity.cjs'),{verifyCssUrls}=require('../build.cjs');
const metrics=css=>({bytes:Buffer.byteLength(css),gzip:zlib.gzipSync(css).length,brotli:zlib.brotliCompressSync(css).length,newlines:(css.match(/\n/g)||[]).length,customMathMultiline:postcss.parse(css,{map:false}).nodes.some(n=>n.nodes?.some(d=>d.prop==='--responsive-gap'&&/[\r\n]/.test(d.value)))});
(async()=>{
  const results={};
  const variants={original:source};
  for(const profile of ['balanced','advanced']){const settings=readSettings({get:(k,d)=>k==='profile'?profile:d});const out=new CleanCSS(settings.css).minify(source);if(out.errors.length)throw Error(out.errors.join('; '));variants['clean-css-'+profile]=out.styles;variants['crossminify-'+profile]=minifyCss(source,settings.css,CleanCSS,(a,b)=>verifyCssUrls(a,b,'research CSS'));}
  try{variants.lightningcss=transform({filename:'fixture.css',code:Buffer.from(source),minify:true}).code.toString();}catch(e){results.lightningcss={error:String(e)};}
  const browser=await chromium.launch();
  try{
    let baseline;
    for(const [name,css] of Object.entries(variants)){
      const style=[];
      for(const width of [360,768,1280]){
        const page=await browser.newPage({viewport:{width,height:800}});
        try{await page.setContent('<!doctype html><html><head><style>'+css+'</style></head><body><div class="test-panel">Test</div></body></html>');style.push(await page.locator('.test-panel').evaluate(e=>{const s=getComputedStyle(e);return {width:s.width,padding:s.paddingTop,border:s.borderTopWidth,borderColor:s.borderTopColor,color:s.color,content:getComputedStyle(e,':after').content};}));}finally{await page.close();}
      }
      if(name==='original')baseline=style;
      results[name]={...metrics(css),computedStyles:style,matchesBaseline:JSON.stringify(style)===JSON.stringify(baseline),output:css};
    }
  }finally{await browser.close();}
  const report={fixture:'modern-css',results};await fs.mkdir('research-output',{recursive:true});await fs.writeFile(path.join('research-output','css-comparison.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
  // Existing production engine must preserve computed styles. Alternative results
  // are research evidence, not a decision to change production engines.
  for(const name of ['crossminify-balanced','crossminify-advanced'])if(!results[name].matchesBaseline)throw Error(name+' changed computed styles');
  for(const name of ['crossminify-balanced','crossminify-advanced'])if(results[name].customMathMultiline)throw Error(name+' left supported multiline math values');
})().catch(e=>{console.error(e);process.exit(1);});
