'use strict';
const assert=require('node:assert/strict'),vscode=require('vscode'),path=require('node:path'),fs=require('node:fs/promises');
exports.run=async()=>{
  const extension=vscode.extensions.getExtension('mebiusagency.crossminify');assert(extension);await extension.activate();
  const commands=await vscode.commands.getCommands(true);assert(commands.includes('crossminify.projectMinify'));assert(commands.includes('crossminify.openSettings'));assert(!vscode.extensions.getExtension('emapco.nu-minify'));
  const root=vscode.workspace.workspaceFolders[0].uri.fsPath;
  const source='<!doctype html><html><body><div class="testPanel">Hello</div></body></html>';
  await fs.writeFile(path.join(root,'index.html'),source);await fs.writeFile(path.join(root,'style.css'),'.testPanel{color:red}');
  const result=await vscode.commands.executeCommand('crossminify.projectMinify');assert(result,'Build command returned no result');
  const out=result.outputDirectory,report=result.reportPath;
  try{
    assert.equal(path.dirname(out),path.dirname(root));assert.equal(report,out+'.report.json');
    const r=JSON.parse(await fs.readFile(report,'utf8'));assert(r.map.testPanel);assert.equal(r.summary.files,2);assert.equal(r.schemaVersion,1);
    assert((await fs.readFile(path.join(out,'index.html'),'utf8')).includes(r.map.testPanel));
    assert.equal(await fs.readFile(path.join(root,'index.html'),'utf8'),source);
    assert(!(await fs.readdir(out)).some(name=>name.endsWith('.report.json')));
  }finally{await fs.rm(out,{recursive:true,force:true});await fs.rm(report,{force:true});}
};
