'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {colorSafeOptions,colorSignature,minifyCss}=require('../css-fidelity.cjs');
const {readSettings}=require('../settings.cjs'),{verifyCssUrls,build}=require('../build.cjs');
const engines=require('../engines.cjs');
const {mkdtemp,writeFile,readFile,rm}=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const source=String.raw`
:root { --channels: 230 229 228; --tone: oklch(0.6156789 0.2234567 31.1234567 / .789123); }
.sample {
  color: hsl(0, 0%, 90%);
  background: linear-gradient(90deg, color(display-p3 .1234567 .2345678 .3456789), color-mix(in srgb, #abc 50%, #def));
  border: 1px solid rgb(var(--channels) / .7000001);
  outline: 1px solid #12345678;
  box-shadow: 0 0 2px var(--tone);
  text-shadow: 0 1px 2px rgba(21, 22, 23, .123456789);
  opacity: .987654321;
  width: 120px;
  height: 40px;
}
@supports (color: color(display-p3 .1 .2 .3)) {
  .sample { text-decoration-color: color(display-p3 .1234567 .2345678 .3456789); }
}
@media (min-width: 700px) { .sample { color: hsl(45, 33%, 83%); } }
`;
const config=(profile,extra={})=>readSettings({get:(k,d)=>k==='profile'?profile:extra[k]??d});
const min=(s,o,Engine=engines.CleanCSS,notes=[])=>minifyCss(s,o,Engine,(a,b)=>verifyCssUrls(a,b,'fixture.css'),n=>notes.push(n));
test('all CSS profiles and explicit engine overrides disable color conversion and rounding',()=>{
  for(const p of ['safe','balanced','advanced']){
    const o=colorSafeOptions(config(p).css);assert.match(o.compatibility,/-properties\.colors$/);assert.equal(o.level[1].roundingPrecision,false);
  }
  for(const compatibility of ['*,+properties.colors','ie9,+properties.colors',{properties:{colors:true}}]){
    const o=colorSafeOptions({compatibility,level:{1:{roundingPrecision:2},2:true}});
    if(typeof o.compatibility==='object')assert.equal(o.compatibility.properties.colors,false);else assert.match(o.compatibility,/-properties\.colors$/);
    assert.equal(o.level[1].roundingPrecision,false);
  }
  assert.equal(colorSafeOptions({level:2}).level[1].roundingPrecision,false);
});
test('real CSS optimization keeps exact color tokens, custom properties, opacity and conditional contexts',()=>{
  for(const p of ['safe','balanced','advanced']){
    const o=config(p,{'advanced.css':{compatibility:{properties:{colors:true}},level:{1:{roundingPrecision:2}}}}).css;
    const out=min(source,o);assert.equal(colorSignature(out),colorSignature(source),p);
    assert(out.includes('90%'));assert(out.includes('.123456789'));assert(out.includes('.987654321'));assert(out.length<source.length,p);
  }
});
test('real CSS optimization retains fractional time and typed zero in both CSS entry points',async()=>{
  const declarations='animation-duration: 17.125ms; transition-duration: 123456789.123456789ms; flex-basis: 0px; transform: translate(0px, 0px)';
  const check=output=>{
    assert.match(output,/animation-duration:17\.125ms/);
    assert.match(output,/transition-duration:123456789\.123456789ms/);
    assert.match(output,/flex-basis:0px/);
    assert.match(output,/translate\(0px,\s*0px\)/);
  };
  for(const level of [1,2,{1:'all:on',2:true},{1:{replaceTimeUnits:true,replaceZeroUnits:true}}]){
    const options={level,compatibility:{properties:{zeroUnits:true}}};
    check(min('a { '+declarations+' }',options));
    check(await engines.htmlMinify('<p style="'+declarations+'">Text</p>',{minifyCSS:options}));
  }
});
test('independent guard restores modified color tokens and rejects structural changes',()=>{
  const s='a { color: hsl(0,0%,90%); } b { color: rgb(1,2,3); }';
  class Round{minify(x){return {styles:x.replace('hsl(0,0%,90%)','#e5e5e5'),errors:[]};}}
  const notes=[];const restored=min(s,{level:1},Round,notes);
  assert.equal(colorSignature(restored),colorSignature(s));assert(notes.some(n=>n.includes('restored')));
  class Reorder{minify(){return {styles:'b{color:rgb(1,2,3)}a{color:#e5e5e5}',errors:[]};}}
  const fallback=[];const out=min(s,{level:2},Reorder,fallback);
  assert.equal(colorSignature(out),colorSignature(s));assert(fallback.some(n=>n.includes('skipped')));
  assert.notEqual(colorSignature('a{color:hsl(0,0%,90%)}'),colorSignature('a{color:#e5e5e5}'));
  assert.notEqual(colorSignature('a{--c:230 229 228}'),colorSignature('a{--c:230 229 227}'));
});
test('HTML style elements and style attributes use the same exact CSS policy',async()=>{
  const html='<html><head><style>'+source+'</style></head><body><div style="color: hsl(0,0%,90%); opacity: .987654321">Text</div><svg xmlns="http://www.w3.org/2000/svg"><rect fill="hsl(0,0%,90%)" width="1" height="1"/></svg></body></html>';
  const out=await engines.htmlMinify(html,{minifyCSS:true,collapseWhitespace:true});
  const css=out.match(/<style[^>]*>([\s\S]*?)<\/style>/i)?.[1];assert(css);assert.equal(colorSignature(css),colorSignature(source));
  assert.match(out,/style="color:hsl\(0,0%,90%\);opacity:\.987654321"/);
  assert.match(out,/fill="hsl\(0,0%,90%\)"/);
});
test('embedded CSS opts out explicitly and rejects an invalid engine option',async()=>{
  const html='<style>p { color: hsl(0,0%,90%) }</style><p>Text</p>';
  const out=await engines.htmlMinify(html,{preset:'comprehensive',minifyCSS:false});
  assert.match(out,/p \{ color: hsl\(0,0%,90%\) \}/);
  await assert.rejects(engines.htmlMinify(html,{minifyCSS:1}),/crossminify\.advanced\.html\.minifyCSS/);
});
test('full build preserves exact CSS in files and embedded styles with no extra configuration',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'crossminify-colors-')),out=root+'-out';t.after(async()=>{await rm(root,{recursive:true,force:true});await rm(out,{recursive:true,force:true});});
  const html='<!doctype html><html><head><style>.inline{color:hsl(0,0%,90%)}</style><link rel="stylesheet" href="style.css"></head><body><div class="sample" style="background-color:hsl(45,33%,83%)">Text</div></body></html>';
  await writeFile(path.join(root,'index.html'),html);await writeFile(path.join(root,'style.css'),source);
  const settings=config('advanced',{'obfuscation.identifiers':false});settings.cross.enableIdentifiers=false;
  await build(root,out,engines,settings);
  const output=await readFile(path.join(out,'style.css'),'utf8'),markup=await readFile(path.join(out,'index.html'),'utf8');
  assert.equal(colorSignature(output),colorSignature(source));assert(markup.includes('hsl(0,0%,90%)'));assert(markup.includes('hsl(45,33%,83%)'));
  assert.equal(await readFile(path.join(root,'style.css'),'utf8'),source);
});
test('HTML optimization preserves inherited CSS whitespace in external and embedded rules',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'crossminify-whitespace-')),out=root+'-out';
  t.after(async()=>{await rm(root,{recursive:true,force:true});await rm(out,{recursive:true,force:true});});
  const content='A  B\n<span>C  D\nE</span>';
  const html='<!doctype html><html><head><link rel="stylesheet" href="style.css">'+
    '<style>aside > #lines { white-space-collapse: preserve; }</style></head>'+
    '<body><main class="frame"><p class="preformatted">'+content+'</p></main>'+
    '<aside><p id="lines">'+content+'</p></aside><p style="white-space:break-spaces">'+content+'</p>'+
    '<p>Ordinary  spacing</p></body></html>';
  await writeFile(path.join(root,'index.html'),html);
  await writeFile(path.join(root,'style.css'),'.frame .preformatted { white-space: pre; }');
  await build(root,out,engines,config('advanced'));
  const result=await readFile(path.join(out,'index.html'),'utf8');
  assert.equal(result.split(content).length-1,3);
  assert(result.includes('<p>Ordinary spacing</p>'));
  if(process.env.REQUIRE_BROWSER==='1'){
    const {chromium}=require('playwright'),browser=await chromium.launch();
    try{
      const snapshots=[];
      for(const directory of [root,out]){
        const page=await browser.newPage({viewport:{width:480,height:240}});
        const css=await readFile(path.join(directory,'style.css'),'utf8');
        await page.route('https://example.test/style.css',route=>route.fulfill({contentType:'text/css',body:css}));
        await page.setContent((await readFile(path.join(directory,'index.html'),'utf8')).replace('href="style.css"','href="https://example.test/style.css"').replace('href=style.css','href=https://example.test/style.css'));
        snapshots.push({text:await page.locator('main, aside, body > p[style]').allTextContents(),pixels:await page.screenshot()});
        await page.close();
      }
      assert.deepEqual(snapshots[1],snapshots[0]);
    }finally{await browser.close();}
  }
});
test('HTML optimization preserves whitespace set with a computed CSSOM property',async t=>{
  const {changesWhitespace}=require('../css-fidelity.cjs');
  assert(changesWhitespace('element.style.setProperty("white"+"-space", "pre");'));
  assert(changesWhitespace('element.style.setProperty(propertyName, "pre");'));
  assert(changesWhitespace('sheet.insertRule(".sample{white"+"-space:pre}");'));
  assert(!changesWhitespace('element.style.setProperty("opacity", ".2");'));
  assert(!changesWhitespace('element.style["opacity"]=".2";'));
  const root=await mkdtemp(path.join(os.tmpdir(),'crossminify-cssom-')),out=root+'-out';
  t.after(async()=>{await rm(root,{recursive:true,force:true});await rm(out,{recursive:true,force:true});});
  const html='<!doctype html><p id="sample">A  B\nC</p>'+
    '<script>document.getElementById("sample").style["white"+"Space"]="pre";</script>';
  await writeFile(path.join(root,'index.html'),html);
  await build(root,out,engines,config('advanced'));
  const result=await readFile(path.join(out,'index.html'),'utf8');
  assert(result.includes('A  B\nC'));
  if(process.env.REQUIRE_BROWSER==='1'){
    const browser=await require('playwright').chromium.launch();
    try{
      const snapshots=[];
      for(const source of [html,result]){
        const page=await browser.newPage({viewport:{width:320,height:180}});
        try{
          await page.setContent(source);
          const sample=page.getByText('A B C');
          snapshots.push([await sample.evaluate(node=>getComputedStyle(node).whiteSpace),await page.screenshot()]);
        }finally{await page.close();}
      }
      assert.equal(snapshots[0][0],'pre');
      assert.deepEqual(snapshots[0],snapshots[1]);
    }finally{await browser.close();}
  }
});
test('Chromium exact computed colors and rendered pixels match across viewport sizes', {skip:process.env.REQUIRE_BROWSER!=='1'},async()=>{
  const {chromium}=require('playwright');const browser=await chromium.launch();
  try{
    const optimized=min(source,config('advanced').css);
    for(const width of [360,768,1440]){
      const states=[];
      for(const css of [source,optimized]){
        const page=await browser.newPage({viewport:{width,height:200},deviceScaleFactor:1});
        try{
          await page.setContent('<!doctype html><style>'+css+'</style><div class="sample">Exact colors</div>');
          const styles=await page.locator('.sample').evaluate(e=>{const s=getComputedStyle(e);return ['color','backgroundImage','borderTopColor','outlineColor','boxShadow','textShadow','opacity','textDecorationColor'].map(k=>s[k]);});
          states.push({styles,pixels:await page.screenshot({animations:'disabled'})});
        }finally{await page.close();}
      }
      assert.deepEqual(states[1].styles,states[0].styles,'Computed values at '+width);
      assert.deepEqual(states[1].pixels,states[0].pixels,'Rendered pixels at '+width);
    }
  }finally{await browser.close();}
});

test('formats nested math, groups and safe var fallbacks without changing math tokens',()=>{
  const {compactMathCustomProperties}=require('../css-math.cjs');
  const {declarations,stylesheet}=require('./fixtures/css-math.cjs');
  const check=output=>{
    const values=new Map();
    require('postcss').parse(output).walkDecls(node=>{values.set(node.prop,node.value);});
    for(const [name,,compact] of declarations)assert.equal(values.get(name),compact,name);
  };
  check(compactMathCustomProperties(stylesheet));
  check(compactMathCustomProperties(stylesheet.replaceAll('\n','\r\n')));
  for(const profile of ['safe','balanced','advanced']){
    const output=min(stylesheet,config(profile).css);
    check(output);
    assert.equal(colorSignature(output),colorSignature(stylesheet),profile);
    assert(output.includes('oklch(0.5123456 0.09123456 230.12345 / .987654321)'));
  }
  for(const options of [{format:'beautify'},{level:0},{level:'0'},{level:{1:false}},{level:{1:{removeWhitespace:false}}}]){
    assert.equal(compactMathCustomProperties(stylesheet,options),stylesheet);
  }
});

test('preserves fallback edge spaces and syntax outside the supported math grammar',()=>{
  const {compactMathCustomProperties}=require('../css-math.cjs');
  const unsupported=[
    'calc(\n var(--length, rgb(1 2 3))\n)',
    'calc(\n var(--length, "12px")\n)',
    'calc(\n var(--length, /* keep */ 12px)\n)',
    'calc(\n var(--f\\6f o, 12px)\n)',
    'calc(\n env(safe-area-inset-left) + 12px\n)',
    'calc(1px +var(--missing,\n 2px\n))',
    'calc(\n 10px\n) 12px'
  ];
  for(const value of unsupported){
    const css='a{--length:'+value+';}';
    assert.equal(compactMathCustomProperties(css),css);
  }
  const css='a{--length:calc(1px + var(--missing,\n 2px\n));--empty:calc(var(--other,\n ) + 1px);}';
  const compact='a{--length:calc(1px + var(--missing, 2px ));--empty:calc(var(--other, ) + 1px);}';
  assert.equal(compactMathCustomProperties(css),compact);
  assert.equal(colorSignature(css),colorSignature(compact));
  const unsafe=compact.replace('missing, 2px )','missing,2px)');
  assert.notEqual(colorSignature(css),colorSignature(unsafe));
  class LostFallbackEdgeSpace{minify(){return {styles:unsafe,errors:[]};}}
  assert.equal(min(css,{level:1},LostFallbackEdgeSpace),compact);
});

test('continues math formatting when the CSS engine falls back to safe formatting',()=>{
  const {stylesheet,declarations}=require('./fixtures/css-math.cjs');
  class LostDeclaration{minify(){return {styles:'.external{padding-left:1px}',errors:[]};}}
  const out=min(stylesheet,{level:2},LostDeclaration);
  for(const [name,,compact] of declarations)assert(out.includes(name+':'+compact),name);
  assert.equal(colorSignature(out),colorSignature(stylesheet));
});

test('nested CSS math is equivalent in file, project, style element and style attribute output',async t=>{
  const {declarations,stylesheet,markup}=require('./fixtures/css-math.cjs');
  const {minifyFile}=require('../single-file.cjs');
  const root=await mkdtemp(path.join(os.tmpdir(),'crossminify-math-')),out=root+'-out';
  t.after(async()=>{await rm(root,{recursive:true,force:true});await rm(out,{recursive:true,force:true});});
  await writeFile(path.join(root,'layout.css'),stylesheet);
  await writeFile(path.join(root,'index.html'),markup);
  const settings=config('advanced',{'obfuscation.identifiers':false});
  await build(root,out,engines,settings);
  const individualCss=await minifyFile(path.join(root,'layout.css'),root,engines,settings);
  const individualHtml=await minifyFile(path.join(root,'index.html'),root,engines,settings);

  const variants=[
    [stylesheet,markup],
    [await readFile(individualCss.output,'utf8'),await readFile(individualHtml.output,'utf8')],
    [await readFile(path.join(out,'layout.css'),'utf8'),await readFile(path.join(out,'index.html'),'utf8')]
  ];
  for(const [css,html] of variants.slice(1)){
    for(const [name,,compact] of declarations){
      const value=name+':'+compact;
      assert(css.includes(value),name+' in stylesheet');
      assert.equal(html.split(value).length-1,2,name+' in inline style and style element');
    }
    assert.equal(colorSignature(css),colorSignature(stylesheet));
  }
  assert.equal(await readFile(path.join(root,'layout.css'),'utf8'),stylesheet);
  assert.equal(await readFile(path.join(root,'index.html'),'utf8'),markup);

  if(process.env.REQUIRE_BROWSER==='1'){
    const browser=await require('playwright').chromium.launch();
    try{
      for(const viewport of [{width:360,height:240},{width:768,height:520},{width:1440,height:1000}]){
        const states=[];
        for(const [css,html] of variants){
          const page=await browser.newPage({viewport,deviceScaleFactor:1});
          try{
            await page.route('https://css-math.test/**',route=>{
              const cssRequest=route.request().url().endsWith('/layout.css');
              return route.fulfill({contentType:cssRequest?'text/css':'text/html',body:cssRequest?css:html});
            });
            await page.goto('https://css-math.test/index.html');
            const styles=await page.locator('body > div').evaluateAll(nodes=>nodes.map(node=>{
              const style=getComputedStyle(node);
              return [style.width,style.paddingLeft,style.marginLeft,style.backgroundColor];
            }));
            assert.equal(styles.length,3);
            assert(parseFloat(styles[0][0])>100,'Responsive width uses the nested expression');
            assert(parseFloat(styles[0][1])>1,'Inset uses fallbacks and arithmetic');
            assert.equal(styles[0][2],'6.25px');
            assert.deepEqual(styles[0],styles[1]);
            assert.deepEqual(styles[0],styles[2]);
            states.push({styles,pixels:await page.screenshot()});
          }finally{await page.close();}
        }
        assert.deepEqual(states[1],states[0],'File CSS fidelity at '+viewport.width);
        assert.deepEqual(states[2],states[0],'Project CSS fidelity at '+viewport.width);
      }
    }finally{await browser.close();}
  }
});
