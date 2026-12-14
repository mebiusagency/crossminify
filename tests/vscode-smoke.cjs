'use strict';
const assert=require('node:assert/strict'),vscode=require('vscode'),path=require('node:path'),fs=require('node:fs/promises');
const vm=require('node:vm');
exports.run=async()=>{
  const extension=vscode.extensions.getExtension('mebiusagency.crossminify');assert(extension);assert.equal(extension.packageJSON.version,require('../package.json').version,'Unexpected extension version loaded');await extension.activate();
  const commands=await vscode.commands.getCommands(true);assert(commands.includes('crossminify.projectMinify'));assert(commands.includes('crossminify.openSettings'));assert(commands.includes('crossminify.minifyFile'));assert(!vscode.extensions.getExtension('emapco.nu-minify'));
  console.log('CrossMinify host: VS Code '+vscode.version+', Node '+process.version+', '+process.platform+'-'+process.arch);
  // Installed candidate must not contain project fixtures, development code or reports.
  if(process.env.CROSSMINIFY_PACKAGED_SMOKE==='1'){
    const {extensionFiles,licenseFiles}=require('../scripts/vsix-files.cjs');
    const required=['node_modules',...extensionFiles];
    const allowed=new Set(['.vsixmanifest',...required,...licenseFiles]);
    const entries=(await fs.readdir(extension.extensionPath)).map(name=>name.toLowerCase());
    const {createRequire}=require('node:module');
    const localRequire=createRequire(path.join(extension.extensionPath,'package.json'));
    const htmlRequire=createRequire(path.join(extension.extensionPath,'node_modules','html-minifier','package.json'));
    assert.equal(htmlRequire.resolve('terser'),localRequire.resolve('terser'),'Packaged Terser copies diverged');
    assert.equal(localRequire('terser/package.json').version,extension.packageJSON.dependencies.terser);
    assert.deepEqual(entries.filter(name=>!allowed.has(name)),[],'Unexpected top-level packaged files');
    for(const name of required)assert(entries.includes(name),'Missing package entry: '+name);
  }
  const root=vscode.workspace.workspaceFolders[0].uri.fsPath;
  const nativeSettings=vscode.workspace.getConfiguration('crossminify',vscode.Uri.file(root));
  assert.deepEqual(nativeSettings.inspect('exclusions.preserve').defaultValue,
    ['.htaccess','web.config','robots.txt','sitemap*.xml','manifest.json','*.webmanifest','.well-known/**']);
  const compileKey='javascript.developmentCodeRemoval';
  const compileSetting=nativeSettings.inspect(compileKey);
  assert.deepEqual(compileSetting.defaultValue,['window.PRODUCTION = true']);
  assert.equal(compileSetting.globalValue,undefined);
  assert.equal(compileSetting.workspaceValue,undefined);
  assert.equal(compileSetting.workspaceFolderValue,undefined);
  assert.equal(nativeSettings.get('minification.javascript'),true);
  const script="if(!window.PRODUCTION) globalThis.developmentOnly=true; globalThis.localResult=(function(window){return !window.PRODUCTION})({PRODUCTION:false});"+
    "if(typeof EXTRA_FLAG!=='undefined')globalThis.extraResult=EXTRA_FLAG;";
  const source='<!doctype html><html><body><div class="testPanel">Hello</div><script src="app.js"></script></body></html>';
  await fs.writeFile(path.join(root,'index.html'),source);await fs.writeFile(path.join(root,'style.css'),'.testPanel{color:red}');
  await fs.writeFile(path.join(root,'app.js'),script);
  await fs.writeFile(path.join(root,'robots.txt'),'User-agent: *\n');
  await fs.writeFile(path.join(root,'.env'),'TEST_FIXTURE=1\n');
  async function checkCompileResult(directory,devExpected,runtimeFlag,extraExpected){
    const js=await fs.readFile(path.join(directory,'app.js'),'utf8');
    const context={window:runtimeFlag===undefined?{}:{PRODUCTION:runtimeFlag}};
    vm.runInNewContext(js,context);
    assert.equal(context.developmentOnly,devExpected?true:undefined);
    assert.equal(context.localResult,true,'A lexical shadow must keep its own value');
    assert.equal(context.extraResult,extraExpected);
  }
  const result=await vscode.commands.executeCommand('crossminify.projectMinify');assert(result,'Build command returned no result');
  const out=result.outputDirectory,report=result.reportPath;
  try{
    assert.equal(path.dirname(out),path.dirname(root));assert.equal(report,out+'.report.json');
    const r=JSON.parse(await fs.readFile(report,'utf8'));assert(r.map.testPanel);assert.equal(r.summary.files,4);assert.equal(r.schemaVersion,1);
    assert.equal(r.optimizationProfile,'balanced');
    await checkCompileResult(out,false);
    assert.deepEqual(r.preserved,['robots.txt']);assert(r.excluded.includes('.env'));
    assert.deepEqual(r.preservation,{source:'default',patterns:nativeSettings.inspect('exclusions.preserve').defaultValue});
    assert.equal(r.revision,require('../package.json').crossminifyRevision??null);
    assert((await fs.readFile(path.join(out,'index.html'),'utf8')).includes(r.map.testPanel));
    assert.equal(await fs.readFile(path.join(root,'index.html'),'utf8'),source);
    assert.equal(await fs.readFile(path.join(root,'app.js'),'utf8'),script);
    assert(!(await fs.readdir(out)).some(name=>name.endsWith('.report.json')));
  }finally{await fs.rm(out,{recursive:true,force:true});await fs.rm(report,{force:true});}
  async function exportProfile(profile,devExpected,runtimeFlag,extraExpected){
    const build=await vscode.commands.executeCommand('crossminify.projectMinify');
    assert(build,'Build command returned no result');
    try{
      const report=JSON.parse(await fs.readFile(build.reportPath,'utf8'));
      assert.equal(report.optimizationProfile,profile);
      await checkCompileResult(build.outputDirectory,devExpected,runtimeFlag,extraExpected);
    }finally{
      await fs.rm(build.outputDirectory,{recursive:true,force:true});
      await fs.rm(build.reportPath,{force:true});
    }
  }
  const target=vscode.ConfigurationTarget.Workspace;
  try{
    for(const profile of ['safe','advanced']){
      await nativeSettings.update('profile',profile,target);
      await exportProfile(profile,false);
    }
    await nativeSettings.update(compileKey,['window.PRODUCTION = false','EXTRA_FLAG = 7'],target);
    await exportProfile('advanced',true,undefined,7);
    await nativeSettings.update(compileKey,[],target);
    await exportProfile('advanced',true,false);
    await nativeSettings.update(compileKey,undefined,target);
    await exportProfile('advanced',false);
    const legacyKey='javascript.compileConstants';
    const workspaceSettings=path.join(root,'.vscode','settings.json');
    const beforeLegacy=await fs.readFile(workspaceSettings).catch(error=>{
      if(error.code==='ENOENT')return null;
      throw error;
    });
    try{
      await nativeSettings.update(compileKey,['window.PRODUCTION = true','EXTRA_FLAG = 99'],vscode.ConfigurationTarget.Global);
      const old=['window.PRODUCTION = false','EXTRA_FLAG = 7'];
      await fs.mkdir(path.dirname(workspaceSettings),{recursive:true});
      const written={...JSON.parse(beforeLegacy?.toString('utf8')??'{}'),['crossminify.'+legacyKey]:old,
        'crossminify.minification.svg':true};
      await fs.writeFile(workspaceSettings,JSON.stringify(written));
      let inspected;
      for(let attempts=0;attempts<80;attempts++){
        const scope=vscode.workspace.getConfiguration('crossminify',vscode.Uri.file(root)).inspect(legacyKey);
        inspected=scope?.workspaceValue??scope?.workspaceFolderValue;
        if(inspected!==undefined)break;
        await new Promise(resolve=>setTimeout(resolve,125));
      }
      assert.deepEqual(inspected,old,'An existing workspace file must expose the hidden legacy key');
      await exportProfile('advanced',true,undefined,7);
      const legacyOutput=await vscode.commands.executeCommand('crossminify.minifyFile',vscode.Uri.file(path.join(root,'app.js')));
      assert(legacyOutput,'Minify file must accept the legacy configuration');
      try{
        const code=await fs.readFile(legacyOutput.output,'utf8');
        const context={window:{}};
        vm.runInNewContext(code,context);
        assert.equal(context.developmentOnly,true);
        assert.equal(context.extraResult,7);
      }finally{await fs.rm(legacyOutput.output,{force:true});}
      await nativeSettings.update(compileKey,[],target);
      await exportProfile('advanced',true,false);
      const legacySvg=vscode.Uri.file(path.join(root,'legacy.svg'));
      await fs.writeFile(legacySvg.fsPath,'<svg xmlns="http://www.w3.org/2000/svg"><path d = "M 0 0 L 12 0 L 12 8 Z"/></svg>');
      try{
        const svgOutput=await vscode.commands.executeCommand('crossminify.minifyFile',legacySvg);
        assert(svgOutput,'Minify file must accept the legacy SVG toggle');
        assert.equal(path.basename(svgOutput.output),'legacy.min.svg');
        assert.match(await fs.readFile(svgOutput.output,'utf8'),/d="M 0 0 L 12 0 L 12 8 Z"/);
        await fs.rm(svgOutput.output);
        await nativeSettings.update('minification.SVG',false,target);
        assert.equal(await vscode.commands.executeCommand('crossminify.minifyFile',legacySvg),undefined,
          'The new SVG toggle must override the legacy value at the same scope');
      }finally{await fs.rm(legacySvg.fsPath,{force:true});}
      console.log('Verified legacy constants and SVG settings, scope precedence and explicit clearing in the installed VS Code host.');
    }finally{
      if(beforeLegacy)await fs.writeFile(workspaceSettings,beforeLegacy);
      else await fs.rm(workspaceSettings,{force:true});
      await nativeSettings.update(compileKey,undefined,vscode.ConfigurationTarget.Global);
    }

  }finally{
    await nativeSettings.update(compileKey,undefined,target);
    await nativeSettings.update('profile',undefined,target);
  }
  console.log('The default compile constant passed on a fresh extension profile for all three optimization profiles.');
  const sourceUri=vscode.Uri.file(path.join(root,'app.js'));
  await vscode.window.showTextDocument(sourceUri);
  const individual=await vscode.commands.executeCommand('crossminify.minifyFile');
  assert(individual,'The command must handle the active editor');
  assert.equal(individual.output,path.join(root,'app.min.js'));
  assert.equal(await fs.readFile(sourceUri.fsPath,'utf8'),script);
  assert.match(await fs.readFile(individual.output,'utf8'),/localResult/);
  assert.equal(await vscode.commands.executeCommand('crossminify.minifyFile',sourceUri,[sourceUri]),undefined,
    'An existing sibling must keep its contents');
  const cssUri=vscode.Uri.file(path.join(root,'style.css'));
  const fromExplorer=await vscode.commands.executeCommand('crossminify.minifyFile',cssUri,[cssUri]);
  assert.equal(fromExplorer.output,path.join(root,'style.min.css'),'The explicit menu URI must win over the active editor');
  assert.equal(await fs.readFile(fromExplorer.output,'utf8'),'.testPanel{color:red}');
  const dirtyUri=vscode.Uri.file(path.join(root,'dirty.js'));
  await fs.writeFile(dirtyUri.fsPath,'window.source = true;');
  const document=await vscode.workspace.openTextDocument(dirtyUri);
  const edit=new vscode.WorkspaceEdit();
  edit.insert(dirtyUri,new vscode.Position(0,0),'// unsaved\n');
  assert(await vscode.workspace.applyEdit(edit));
  assert(document.isDirty);
  assert.equal(await vscode.commands.executeCommand('crossminify.minifyFile',dirtyUri),undefined);
  await assert.rejects(fs.access(path.join(root,'dirty.min.js')),{code:'ENOENT'});
  assert.equal(await fs.readFile(dirtyUri.fsPath,'utf8'),'window.source = true;');
  console.log('Verified Minify file on a fresh extension profile with active-editor and Explorer arguments.');

};
