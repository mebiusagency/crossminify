'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),http=require('node:http'),{execFileSync}=require('node:child_process');
const {build}=require('../build.cjs'),{readSettings}=require('../settings.cjs');
const engines=require('../engines.cjs');
const rootFixtures=path.join(__dirname,'fixtures');
const config=o=>readSettings({get:(k,d)=>Object.hasOwn(o,k)?o[k]:d});
async function contents(root,dir=root,result={}){
  for(const item of await fs.readdir(dir,{withFileTypes:true})){
    const file=path.join(dir,item.name);if(item.isDirectory())await contents(root,file,result);
    else if(item.isFile())result[path.relative(root,file).replaceAll('\\','/')]=(await fs.readFile(file)).toString('base64');
  }return result;
}
async function fixture(t,name){
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'crossminify-reference-')),root=path.join(tmp,'source'),out=path.join(tmp,'output');
  t.after(()=>fs.rm(tmp,{recursive:true,force:true}));await fs.cp(path.join(rootFixtures,name),root,{recursive:true});return {root,out};
}
const studioSettings=config({'obfuscation.fileRenaming':true,'obfuscation.privateAssets':['styles/site-theme.css','styles/reset-base.css','media/landing-art.svg','media/portrait-art.svg','media/atlas-art.svg','media/orbit-art.svg','scripts/interface.js'],'minification.svg':true});
const studioFlat=config({'obfuscation.fileRenaming':true,'obfuscation.layout':'flat','obfuscation.privateAssets':['styles/site-theme.css','styles/reset-base.css','scripts/interface.js'],'minification.svg':true});
const catalogSettings=layout=>config({'obfuscation.fileRenaming':true,'obfuscation.layout':layout,'obfuscation.privateAssets':['styles/catalog-theme.css','styles/catalog-reset.css','modules/catalog-entry.mjs','modules/format-values.mjs'],'options':{privateNestedJsonKeys:true,privateJsonKeys:['items','displayName','unitPrice'],privateJsonFiles:['data/product-table.json'],privateJsonBindings:['dictionary']},'minification.svg':true});
const phpSettings=config({'options':{assumeClosedWorld:true,privateJsonKeys:['headingCopy','bodyCopy'],privateJsonFiles:['data/copy.json'],privatePhpJsonBindings:['messages']}});
test('versioned reference sites produce deterministic separate builds with unchanged original files',async t=>{
  for(const [name,settings] of [['studio',studioSettings],['studio',studioFlat],['catalog',catalogSettings('compact')],['catalog',catalogSettings('flat')],['php-site',phpSettings]]){
    const {root,out}=await fixture(t,name),original=await contents(root);
    const r=await build(root,out,engines,settings),r2=await build(root,out+'-repeat',engines,settings);
    assert.deepEqual(await contents(root),original,name);
    assert.deepEqual(await contents(out),await contents(out+'-repeat'),name);
    assert.deepEqual(r.fileMap,r2.fileMap);assert.deepEqual(r.map,r2.map);
    assert.equal(r.files,Object.keys(original).length);assert.equal(r.summary.files,r.files);
    assert(r.summary.outputBytes>0);
    if(name==='catalog'){for(const k of ['items','displayName','unitPrice'])assert(r.map[k],JSON.stringify(r.skippedDetails));assert.equal(r.renamedFiles,4,JSON.stringify(r.skippedFiles));}
    if(name==='studio'){assert(r.map.detailPanel);assert(r.renamedFiles>=(settings.cross.layout==='flat'?3:5),JSON.stringify(r.skippedFiles));if(settings.cross.layout==='flat')assert(!r.fileMap['scripts/interface.js'].includes('/'));assert.equal(r.fileMap['robots.txt'],undefined);}
    if(name==='php-site'){assert(r.map.headingCopy);assert(r.map.bodyCopy);}
  }
});
const types={'.html':'text/html','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript','.svg':'image/svg+xml','.json':'application/json','.txt':'text/plain'};
async function serve(root){
  const missing=[];const server=http.createServer(async(req,res)=>{try{
    let pathname=new URL(req.url,'http://localhost').pathname;if(pathname.endsWith('/'))pathname+='index.html';
    const file=path.resolve(root,'.'+decodeURIComponent(pathname));if(!file.startsWith(root+path.sep))throw Error('outside');
    res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});res.end(await fs.readFile(file));
  }catch{missing.push(req.url);if(!res.headersSent)res.writeHead(404);res.end();}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {url:'http://127.0.0.1:'+server.address().port,missing,close:()=>new Promise(resolve=>server.close(resolve))};
}
async function inspect(browser,site,name,width){
  const page=await browser.newPage({viewport:{width,height:800}}),errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  try{
    const result=[];
    const routes=name==='studio'?['/index.html','/about/index.html','/work/index.html']:['/index.html'];
    for(const route of routes){
      await page.goto(site.url+route,{waitUntil:'networkidle'});
      if(name==='studio'){
        await page.getByRole('button',{name:'Details'}).click();await page.getByText('Independent design and engineering.').waitFor();
        assert.equal(await page.getByRole('button',{name:'Details'}).getAttribute('aria-expanded'),'true');
      }else{
        await page.getByRole('heading',{name:'Notebook'}).waitFor();
        await page.getByRole('button',{name:'Next product'}).click();await page.getByRole('status').filter({hasText:'Selection updated'}).waitFor();
        assert.equal(await page.locator('article').first().locator('h2').textContent(),'Pencil');assert.equal(await page.locator('article').first().locator('p').textContent(),'4.00 USD');
      }
      result.push(await page.evaluate(()=>({title:document.title,body:document.body.innerText,images:[...document.images].map(x=>({loaded:x.complete&&x.naturalWidth>0,width:x.naturalWidth})),elements:[...document.querySelectorAll('main,main h1,main article,main button,main img')].map(e=>{const style=getComputedStyle(e),rect=e.getBoundingClientRect();return {tag:e.tagName,color:style.color,background:style.backgroundColor,padding:style.padding,display:style.display,width:rect.width,height:rect.height};})})));
    }
    assert.deepEqual(errors,[]);assert.deepEqual(site.missing.filter(p=>p!=='/favicon.ico'),[]);
    for(const r of result)assert(r.images.every(i=>i.loaded));
    return result;
  }finally{await page.close();}
}
test('versioned sites preserve browser behavior and responsive geometry in all supported tested layouts',{skip:process.env.REQUIRE_BROWSER!=='1'},async t=>{
  const {chromium}=require('playwright');const browser=await chromium.launch();t.after(()=>browser.close());
  for(const [name,settings] of [['studio',studioSettings],['studio',studioFlat],['catalog',catalogSettings('compact')],['catalog',catalogSettings('flat')]]){
    const {root,out}=await fixture(t,name);await build(root,out,engines,settings);
    const a=await serve(root),b=await serve(out);
    try{for(const width of [390,1280])assert.deepEqual(await inspect(browser,b,name,width),await inspect(browser,a,name,width),name+' at '+width);}
    finally{await Promise.all([a.close(),b.close()]);}
  }
});
test('versioned PHP site preserves included fragments and visible text',{skip:process.env.REQUIRE_PHP!=='1'},async t=>{
  const {root,out}=await fixture(t,'php-site');await build(root,out,engines,phpSettings);
  for(const p of ['index.php','contact.php','partials/header.php','partials/footer.php'])execFileSync('php',['-l',path.join(out,p)]);
  for(const p of ['index.php','contact.php']){
    const before=execFileSync('php',[path.join(root,p)],{encoding:'utf8'}),after=execFileSync('php',[path.join(out,p)],{encoding:'utf8'});
    const visible=s=>s.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
    assert.equal(visible(after),visible(before));
  }
});
