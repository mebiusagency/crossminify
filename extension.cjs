'use strict';
const vscode=require('vscode'),path=require('node:path'),fs=require('node:fs/promises');
const {minifyFile}=require('./single-file.cjs');
const {build}=require('./build.cjs'),{readSettings}=require('./settings.cjs'),engines=require('./engines.cjs'),{summaryLines,successLines,notificationText,sizeChange}=require('./report.cjs');
function activate(context){const channel=vscode.window.createOutputChannel('CrossMinify');context.subscriptions.push(channel);let busy=false;
context.subscriptions.push(vscode.commands.registerCommand('crossminify.openSettings',()=>vscode.commands.executeCommand('workbench.action.openSettings','@ext:mebiusagency.crossminify')));
context.subscriptions.push(vscode.commands.registerCommand('crossminify.minifyFile',async(uri,selection)=>{
  if(busy){vscode.window.showWarningMessage('CrossMinify is already transforming files.');return;}
  busy=true;
  try{
    if(!vscode.workspace.isTrusted)throw Error('Trust this workspace in VS Code before running CrossMinify.');
    if(selection?.length>1)throw Error('Select one file to minify.');
    uri??=vscode.window.activeTextEditor?.document.uri;
    if(!uri||uri.scheme!=='file')throw Error('Select a saved local file.');
    const sameFile=(first,second)=>process.platform==='win32'?
      first.toLowerCase()===second.toLowerCase():first===second;
    if(vscode.workspace.textDocuments.some(doc=>doc.uri.scheme==='file'&&doc.isDirty&&sameFile(uri.fsPath,doc.uri.fsPath))){
      throw Error('Save changes before minifying this file.');
    }

    const folder=vscode.workspace.getWorkspaceFolder(uri);
    const settings=readSettings(vscode.workspace.getConfiguration('crossminify',uri));
    const result=await minifyFile(uri.fsPath,folder?.uri.fsPath,engines,settings);
    const summary=path.basename(result.output)+' · '+sizeChange({...result,files:1});
    channel.appendLine('\n'+summary+'\n'+result.sourceBytes+' to '+result.outputBytes+' bytes');
    for(const note of result.notes)channel.appendLine(note);
    const actions=result.notes.length?['Open file','Show details']:['Open file'];
    Promise.resolve(vscode.window.showInformationMessage(summary,...actions)).then(async action=>{
      if(action==='Open file')await vscode.window.showTextDocument(vscode.Uri.file(result.output));
      if(action==='Show details')channel.show(true);
    }).catch(error=>vscode.window.showErrorMessage('CrossMinify: '+error.message));
    return result;
  }catch(error){
    channel.appendLine(String(error.stack??error));
    vscode.window.showErrorMessage('CrossMinify: '+error.message);
  }finally{busy=false;}
}));
context.subscriptions.push(vscode.commands.registerCommand('crossminify.projectMinify',async()=>{if(busy){vscode.window.showWarningMessage('CrossMinify is already transforming files.');return;}busy=true;try{
  if(!vscode.workspace.isTrusted)throw Error('Trust this workspace in VS Code before running CrossMinify.');
  const ws=vscode.workspace.workspaceFolders??[];let folder=ws.length===1?ws[0]:undefined;
  if(ws.length>1){folder=await vscode.window.showWorkspaceFolderPick({placeHolder:'Choose a source folder to build'});if(!folder)return;}
  if(!folder){const selection=await vscode.window.showOpenDialog({canSelectFiles:false,canSelectFolders:true,canSelectMany:false,openLabel:'Choose folder'});if(!selection?.length)return;folder={uri:selection[0]};}
  if(folder.uri.scheme!=='file')throw Error('Only local folders are supported in this extension.');
  const configuration=vscode.workspace.getConfiguration('crossminify',folder.uri);
  const settings=readSettings(configuration);
  const preserveSetting=configuration.inspect('exclusions.preserve');
  const preservation={patterns:settings.cross.preserve,source:preserveSetting?.workspaceFolderValue!==undefined?'folder':
    preserveSetting?.workspaceValue!==undefined?'workspace':preserveSetting?.globalValue!==undefined?'user':'default'};
  const root=folder.uri.fsPath;
  const dirty=vscode.workspace.textDocuments.filter(d=>d.isDirty&&d.uri.scheme==='file'&&path.relative(root,d.uri.fsPath)!==''&&!path.relative(root,d.uri.fsPath).startsWith('..'+path.sep)&&!path.isAbsolute(path.relative(root,d.uri.fsPath)));if(dirty.length)throw Error('Save modified files before running the build.');
  const stamp=new Date().toISOString().replace(/[:.]/g,'-');const out=path.join(path.dirname(root),`${path.basename(root)}-crossminify-${stamp}`);
  const revision=context.extension.packageJSON.crossminifyRevision??null;
  channel.clear();channel.appendLine(`CrossMinify ${context.extension.packageJSON.version}\nSource: ${root}\nOutput: ${out}`);
  const r=await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:'CrossMinify',cancellable:false},p=>build(root,out,engines,settings,s=>channel.appendLine(s),message=>p.report({message})));
  channel.appendLine('\n'+summaryLines(r).join('\n'));
  channel.appendLine(`\nPreserve files (${preservation.source}): ${preservation.patterns.join(', ')||'empty list'}\nMatching source files preserved: ${r.preserved.length}`);
  if(r.skipped.length)channel.appendLine('\nPreserved identifiers:\n'+r.skipped.join(', '));
  if(Object.keys(r.skippedFiles).length)channel.appendLine('\nPreserved file candidates:\n'+Object.entries(r.skippedFiles).map(([name,reason])=>name+': '+reason).join('\n'));
  if(r.dependencyIssues.length){
    const labels={'missing-input':'Local file absent from the source','excluded-input':'Referenced file excluded from export',
      'case-mismatch':'Local path casing differs from the source','relocation-rejected':'Relocation rejected before export'};
    const lines=r.dependencyIssues.slice(0,20).map(issue=>
      labels[issue.kind]+': '+issue.from+' -> '+issue.target+(issue.actual?' (found '+issue.actual+')':''));
    if(r.dependencyIssues.length>lines.length)lines.push('See the private report for all dependency diagnostics.');
    channel.appendLine('\nDependency diagnostics:\n'+lines.join('\n'));
  }
  if(r.notes.length)channel.appendLine('\nNotes:\n'+r.notes.join('\n'));
  if(r.excluded.length)channel.appendLine('\nOther excluded inputs:\n'+r.excluded.join('\n'));
  if(r.omitted.length)channel.appendLine('\nExplicit omissions:\n'+r.omitted.join('\n'));

  // Keep the mapping private: outside the output directory, never in the deployable folder.
  const report=out+'.report.json';await fs.writeFile(report,JSON.stringify({version:context.extension.packageJSON.version,revision,optimizationProfile:settings.profile,...r,preservation},null,2),{flag:'wx',mode:0o600});
  channel.appendLine('\n'+successLines(r).join('\n'));
  channel.show(true);
  // A notification must not keep the build command pending until user input.
  Promise.resolve(vscode.window.showInformationMessage(notificationText(r), 'Open folder','Open report','Open settings')).then(async action=>{
    if(action==='Open folder')await vscode.commands.executeCommand('vscode.openFolder',vscode.Uri.file(out),true);
    if(action==='Open report')await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(report)));
    if(action==='Open settings')await vscode.commands.executeCommand('crossminify.openSettings');
  }).catch(error=>{channel.appendLine('Could not open the build result: '+error.message);vscode.window.showErrorMessage('CrossMinify: '+error.message);});
  return {outputDirectory:out,reportPath:report};

}catch(e){channel.appendLine(String(e.stack??e));channel.show(true);vscode.window.showErrorMessage(`CrossMinify: ${e.message}`);}finally{busy=false;}}));}
function deactivate(){}module.exports={activate,deactivate};
