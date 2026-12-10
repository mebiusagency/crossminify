'use strict';
const vscode=require('vscode'),path=require('node:path'),fs=require('node:fs/promises'),{createRequire}=require('node:module');
const {build}=require('./build.cjs');
function activate(context){const channel=vscode.window.createOutputChannel('CrossMinify');context.subscriptions.push(channel);let busy=false;
context.subscriptions.push(vscode.commands.registerCommand('crossminify.projectMinify',async()=>{if(busy)return;busy=true;try{
  if(!vscode.workspace.isTrusted)throw Error('The workspace must be trusted in VS Code.');
  const ws=vscode.workspace.workspaceFolders??[];let folder=ws.length===1?ws[0]:undefined;
  if(ws.length>1){folder=await vscode.window.showWorkspaceFolderPick({placeHolder:'Source folder to build'});if(!folder)return;}
  if(!folder){const selection=await vscode.window.showOpenDialog({canSelectFiles:false,canSelectFolders:true,canSelectMany:false,openLabel:'Source folder'});if(!selection?.length)return;folder={uri:selection[0]};}
  if(folder.uri.scheme!=='file')throw Error('Only local folders are supported in this extension.');
  const nu=vscode.extensions.getExtension('emapco.nu-minify');if(!nu)throw Error('Install Nu-Minify (emapco.nu-minify) before running this command.');
  const req=createRequire(path.join(nu.extensionPath,'package.json'));let engines;try{engines={CleanCSS:req('clean-css'),terser:req('terser'),htmlMinify:req('html-minifier').minify};}catch(e){throw Error(`Impossible de charger les moteurs installés dans Nu-Minify ${nu.packageJSON.version}: ${e.message}`);}
  const config=vscode.workspace.getConfiguration('minify',folder.uri);const settings={css:config.get('css'),js:config.get('js'),html:config.get('html'),cross:vscode.workspace.getConfiguration('crossminify',folder.uri).get('options',{})};if(Object.values(settings).some(x=>!x||typeof x!=='object'))throw Error('Nu-Minify settings were not found in VS Code.');
  const root=folder.uri.fsPath;
  const dirty=vscode.workspace.textDocuments.filter(d=>d.isDirty&&d.uri.scheme==='file'&&path.relative(root,d.uri.fsPath)!==''&&!path.relative(root,d.uri.fsPath).startsWith('..'+path.sep)&&!path.isAbsolute(path.relative(root,d.uri.fsPath)));if(dirty.length)throw Error('Save modified files before running the build.');
  const stamp=new Date().toISOString().replace(/[:.]/g,'-');const out=path.join(path.dirname(root),`${path.basename(root)}-crossminify-${stamp}`);
  channel.clear();channel.appendLine(`Nu-Minify ${nu.packageJSON.version}\nSource: ${root}\nSortie: ${out}`);
  const r=await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:'CrossMinify: preparing project',cancellable:false},()=>build(root,out,engines,settings,s=>channel.appendLine(s)));
  channel.appendLine(`\n${r.renamed} identifiers renamed; ${r.renamedFiles} files renamed; ${r.skipped.length} conservés; ${r.files} fichiers.`);channel.appendLine(`Conservés: ${r.skipped.join(', ')}\n${r.notes.join('\n')}\nExclus: ${r.excluded.join(', ')}`);channel.appendLine(`Alias régénérés: ${JSON.stringify(r.aliases)}`);
  // Keep the mapping private: outside the output directory, never in the deployable folder.
  const report=out+'.report.json';await fs.writeFile(report,JSON.stringify({nuVersion:nu.packageJSON.version,...r},null,2),{flag:'wx'});
  channel.show(true);const action=await vscode.window.showInformationMessage(`Build created: ${r.renamed} identifiers renamed. Validate the generated site before publishing.`, 'Open folder');if(action==='Open folder')await vscode.commands.executeCommand('vscode.openFolder',vscode.Uri.file(out),true);
}catch(e){channel.appendLine(String(e.stack??e));channel.show(true);vscode.window.showErrorMessage(`CrossMinify: ${e.message}`);}finally{busy=false;}}));}
function deactivate(){}module.exports={activate,deactivate};
