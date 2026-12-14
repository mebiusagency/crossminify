'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {build}=require('../build.cjs');
const engines=require('../engines.cjs');
const {readSettings}=require('../settings.cjs');

async function fileContents(root){
  const paths=await fs.readdir(root,{recursive:true,withFileTypes:true});
  const files=paths.filter(entry=>entry.isFile()).map(entry=>
    path.relative(root,path.join(entry.parentPath,entry.name))).sort();
  return Promise.all(files.map(async file=>[file,await fs.readFile(path.join(root,file))]));
}

function compareCssMath(baseline,previousEngines,previousSettings){
  const {stylesheet}=require('./fixtures/css-math.cjs');
  const previousMinify=require(path.join(baseline,'css-fidelity.cjs')).minifyCss;
  const {minifyCss}=require('../css-fidelity.cjs');
  const {verifyCssUrls}=require('../build.cjs');
  const verify=(before,after)=>verifyCssUrls(before,after,'layout.css');
  for(const profile of ['safe','balanced','advanced']){
    const config={get:(key,fallback)=>key==='profile'?profile:fallback};
    const before=previousMinify(stylesheet,previousSettings.readSettings(config).css,previousEngines.CleanCSS,verify);
    const after=minifyCss(stylesheet,readSettings(config).css,engines.CleanCSS,verify);
    assert.equal(after,before,profile+' CSS math output');
    console.log('CSS math '+profile+': identical output ('+Buffer.byteLength(after)+' bytes)');
  }
}

async function compareSingleFiles(root,baseline,previousEngines,previousSettings){
  const previous=require(path.join(baseline,'single-file.cjs')).minifyFile;
  const {minifyFile}=require('../single-file.cjs');
  const {stylesheet,markup}=require('./fixtures/css-math.cjs');
  const config={get:(key,fallback)=>({
    'minification.svg':true,'javascript.compileConstants':['window.PRODUCTION = false']
  })[key]??fallback};
  const files={
    'index.html':markup,
    'read.php':'<?php echo "A  B" ; ?>',
    'styles.css':stylesheet,
    'shop.js':'if (!window.PRODUCTION) { showDevTools(); } window.answer = 42;',
    'item.json':'{ "count": 2 }',
    'arrow.svg':'<svg xmlns="http://www.w3.org/2000/svg"><path d = "M 0 0 L 12 0 L 12 8 Z"/></svg>'
  };
  const directories=[path.join(root,'old-file'),path.join(root,'new-file')];
  for(const directory of directories){
    await fs.mkdir(directory);
    for(const [name,content] of Object.entries(files))await fs.writeFile(path.join(directory,name),content);
  }
  for(const name of Object.keys(files)){
    const [oldRoot,newRoot]=directories;
    const before=await previous(path.join(oldRoot,name),oldRoot,previousEngines,previousSettings.readSettings(config));
    const after=await minifyFile(path.join(newRoot,name),newRoot,engines,readSettings(config));
    assert.deepEqual({...after,output:path.basename(after.output)},{...before,output:path.basename(before.output)},name+' result');
    assert.deepEqual(await fs.readFile(after.output),await fs.readFile(before.output),name+' bytes');
    console.log('Minify file '+name+': identical bytes and result');
  }
  assert.deepEqual(await fileContents(directories[0]),await fileContents(directories[1]));
}

async function main(baseline){
  assert(baseline,'Pass a checkout of the qualified revision.');
  const previous=require(path.join(baseline,'build.cjs'));
  const previousEngines=require(path.join(baseline,'engines.cjs'));
  const previousSettings=require(path.join(baseline,'settings.cjs'));
  compareCssMath(baseline,previousEngines,previousSettings);
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'crossminify-parity-'));
  try{
    await compareSingleFiles(root,baseline,previousEngines,previousSettings);
    const source=path.join(root,'site');
    const files={
      'index.html':'<!doctype html><link rel="stylesheet" href="styles/theme.min.css"><p class="card">A  B</p><img src="graphics/photo.png" alt="Cover"><img src="graphics/arrow.svg" alt="Arrow"><script src="logic/shop.js"></script>',
      'styles/theme.css':'.card { white-space: pre; color: oklch(0.5123456 0.09123456 230.12345); }',
      'styles/theme.min.css':'.card{white-space:pre;color:oklch(0.5123456 0.09123456 230.12345)}',
      'graphics/photo.png':Buffer.from('89504e470d0a1a0a','hex'),
      'graphics/arrow.svg':'<svg xmlns="http://www.w3.org/2000/svg"><path d="M 0 0 L 12 0 L 12 8 Z"/></svg>',
      'logic/shop.js':'if (!window.PRODUCTION) { showDevTools(); } document.querySelector(".card").title = "Ready";',
      'data/info.json':'{"identifier" : 9007199254740993, "value": "A  B"}',
      'read.php':'<?php echo "A  B" ; ?>',
      'robots.txt':'User-agent: *\n'
    };
    for(const [name,content] of Object.entries(files)){
      const target=path.join(source,name);
      await fs.mkdir(path.dirname(target),{recursive:true});
      await fs.writeFile(target,content);
    }
    const original=await fileContents(source);
    for(const profile of ['safe','balanced','advanced'])for(const layout of ['original','compact','flat']){
      const settings={
        profile,'minification.svg':true,'obfuscation.fileRenaming':true,'obfuscation.layout':layout,
        options:profile==='advanced'?{regenerateMinAliases:true}:{}
      };
      const selectedFiles=['graphics/photo.png','graphics/arrow.svg','logic/shop.js'];
      const config=selectionKey=>{
        const values={...settings,[selectionKey]:selectedFiles};
        return {get:(key,fallback)=>values[key]??fallback};
      };
      const previousOut=path.join(root,'old-'+profile+'-'+layout),currentOut=path.join(root,'new-'+profile+'-'+layout);
      const before=await previous.build(source,previousOut,previousEngines,
        previousSettings.readSettings(config('obfuscation.privateAssets')));
      const after=await build(source,currentOut,engines,readSettings(config('obfuscation.selectedFiles')));
      delete before.durationMs;
      delete after.durationMs;
      assert.deepEqual(after,before,profile+'/'+layout+' report');
      assert.deepEqual(await fileContents(currentOut),await fileContents(previousOut),profile+'/'+layout+' bytes and paths');
      assert.deepEqual(await fileContents(source),original,'source files and bytes');
      console.log(profile+'/'+layout+': identical output bytes, paths and report ('+after.files+' files)');
    }
  }finally{await fs.rm(root,{recursive:true,force:true});}
}

main(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
