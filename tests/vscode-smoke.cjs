'use strict';
const assert=require('node:assert/strict'),vscode=require('vscode'),path=require('node:path'),fs=require('node:fs/promises');
exports.run=async()=>{
  const extension=vscode.extensions.getExtension('mebiusagency.crossminify');assert(extension);assert.equal(extension.packageJSON.version,require('../package.json').version,'Unexpected extension version loaded');await extension.activate();
  const commands=await vscode.commands.getCommands(true);assert(commands.includes('crossminify.projectMinify'));assert(commands.includes('crossminify.openSettings'));assert(!vscode.extensions.getExtension('emapco.nu-minify'));
  console.log('CrossMinify host: VS Code '+vscode.version+', Node '+process.version+', '+process.platform+'-'+process.arch);
  // Installed candidate must not contain project fixtures, development code or reports.
  if(process.env.CROSSMINIFY_PACKAGED_SMOKE==='1'){
    const allowed=new Set(['.vsixmanifest','node_modules','package.json','README.md','CHANGELOG.md','readme.md','changelog.md','LICENSE','LICENSE.md','license','license.md','THIRD-PARTY-NOTICES.md','third-party-notices.md','icon.png','extension.cjs','build.cjs','rename.cjs','assets.cjs','settings.cjs','markup.cjs','php.cjs','engines.cjs','json.cjs','static-paths.cjs','css-math.cjs','css-fidelity.cjs','svg.cjs','report.cjs','integrity.cjs','script-mode.cjs','analysis.cjs','flow.cjs']);
    const entries=await fs.readdir(extension.extensionPath);
    const {createRequire}=require('node:module');
    const localRequire=createRequire(path.join(extension.extensionPath,'package.json'));
    const htmlRequire=createRequire(path.join(extension.extensionPath,'node_modules','html-minifier','package.json'));
    assert.equal(htmlRequire.resolve('terser'),localRequire.resolve('terser'),'Packaged Terser copies diverged');
    assert.equal(localRequire('terser/package.json').version,extension.packageJSON.dependencies.terser);
    assert.deepEqual(entries.filter(name=>!allowed.has(name)),[],'Unexpected top-level packaged files');
    for(const name of ['build.cjs','extension.cjs','report.cjs','settings.cjs','analysis.cjs','flow.cjs','css-fidelity.cjs','node_modules'])assert(entries.includes(name),'Missing package entry: '+name);
  }
  const root=vscode.workspace.workspaceFolders[0].uri.fsPath;
  const nativeSettings=vscode.workspace.getConfiguration('crossminify',vscode.Uri.file(root));
  assert.deepEqual(nativeSettings.inspect('exclusions.preserve').defaultValue,
    ['.htaccess','web.config','robots.txt','sitemap*.xml','manifest.json','*.webmanifest','.well-known/**']);
  const source='<!doctype html><html><body><div class="testPanel">Hello</div></body></html>';
  await fs.writeFile(path.join(root,'index.html'),source);await fs.writeFile(path.join(root,'style.css'),'.testPanel{color:red}');
  await fs.writeFile(path.join(root,'robots.txt'),'User-agent: *\n');
  await fs.writeFile(path.join(root,'.env'),'TEST_FIXTURE=1\n');
  const result=await vscode.commands.executeCommand('crossminify.projectMinify');assert(result,'Build command returned no result');
  const out=result.outputDirectory,report=result.reportPath;
  try{
    assert.equal(path.dirname(out),path.dirname(root));assert.equal(report,out+'.report.json');
    const r=JSON.parse(await fs.readFile(report,'utf8'));assert(r.map.testPanel);assert.equal(r.summary.files,3);assert.equal(r.schemaVersion,1);
    assert.deepEqual(r.preserved,['robots.txt']);assert(r.excluded.includes('.env'));
    assert.deepEqual(r.preservation,{source:'default',patterns:nativeSettings.inspect('exclusions.preserve').defaultValue});
    assert.equal(r.revision,require('../package.json').crossminifyRevision??null);
    assert((await fs.readFile(path.join(out,'index.html'),'utf8')).includes(r.map.testPanel));
    assert.equal(await fs.readFile(path.join(root,'index.html'),'utf8'),source);
    assert(!(await fs.readdir(out)).some(name=>name.endsWith('.report.json')));
  }finally{await fs.rm(out,{recursive:true,force:true});await fs.rm(report,{force:true});}
};
