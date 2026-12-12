'use strict';
const assert=require('node:assert/strict');
const {spawn,spawnSync}=require('node:child_process');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {downloadAndUnzipVSCode,resolveCliArgsFromVSCodeExecutablePath}=require('@vscode/test-electron');
const {chromium}=require('playwright');
const {preserveDefaults}=require('../settings.cjs');

async function main(vsix){
  assert(vsix,'An installed VSIX is required');
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'crossminify-settings-ui-'));
  let app,browser;
  try{
    const user=path.join(root,'user'),extensions=path.join(root,'extensions'),workspace=path.join(root,'workspace');
    await fs.mkdir(workspace);
    const executablePath=await downloadAndUnzipVSCode(process.env.CROSSMINIFY_VSCODE_VERSION||'stable');
    const [cli,...args]=resolveCliArgsFromVSCodeExecutablePath(executablePath);
    const install=spawnSync(cli,[...args,'--user-data-dir',user,'--extensions-dir',extensions,'--install-extension',path.resolve(vsix),'--force'],{stdio:'inherit'});
    assert.equal(install.status,0,'Native extension installation failed');
    app=spawn(executablePath,[workspace,'--user-data-dir',user,'--extensions-dir',extensions,'--remote-debugging-port=0',
      '--disable-workspace-trust','--disable-gpu','--no-sandbox','--skip-welcome','--skip-release-notes'],{stdio:['ignore','ignore','pipe']});
    const endpoint=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('VS Code did not start its local renderer probe')),30000);
      let output='';
      app.stderr.on('data',data=>{
        output=(output+data.toString()).slice(-4000);
        const address=output.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:[0-9]+\/[^\s]+)\s/);
        if(address){clearTimeout(timer);resolve(address[1]);}
      });
      app.once('exit',code=>{clearTimeout(timer);reject(Error('VS Code exited before the renderer probe: '+code+'\n'+output));});
      app.once('error',error=>{clearTimeout(timer);reject(error);});
    });
    browser=await chromium.connectOverCDP(endpoint,{timeout:15000});
    const context=browser.contexts()[0];
    let window=context.pages().find(page=>page.url().includes('workbench'));
    while(!window){
      const page=await context.waitForEvent('page',{timeout:15000});
      if(page.url().includes('workbench'))window=page;
      else if(page.url()==='about:blank'){
        await page.waitForURL(/workbench/,{timeout:15000});
        window=page;
      }
    }
    await window.locator('.monaco-workbench').waitFor({timeout:15000});
    await window.keyboard.press('Control+,');
    const search=window.locator('.settings-editor .settings-header .search-container').first();
    await search.click({timeout:15000});
    // Recent Monaco editors use EditContext with a read-only IME textarea.
    // Type through the focused native control instead of filling that node.
    await window.keyboard.press('Control+a');
    await window.keyboard.type('@id:crossminify.exclusions.preserve');
    const row=window.locator('.settings-editor [data-key="crossminify.exclusions.preserve"]').first();
    const control=row.locator('.setting-item-control');
    await control.waitFor({timeout:15000});
    const values=await control.evaluate(element=>[element.innerText,...Array.from(element.querySelectorAll('input'),input=>input.value)].join('\n'));
    for(const pattern of preserveDefaults)assert(values.includes(pattern),'Missing pattern in native list control: '+pattern);
    assert.match(await row.innerText(),/A custom list replaces the defaults/);
    console.log('The installed VS Code Settings editor displays all six Preserve Files defaults.');
  }finally{
    await browser?.close();
    app?.kill();
    await fs.rm(root,{recursive:true,force:true});
  }
}
main(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
