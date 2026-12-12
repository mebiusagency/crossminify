'use strict';
const assert=require('node:assert/strict');
const {spawn,spawnSync}=require('node:child_process');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {downloadAndUnzipVSCode,resolveCliArgsFromVSCodeExecutablePath}=require('@vscode/test-electron');
const {chromium}=require('playwright');
const {preserveDefaults}=require('../settings.cjs');
const configuration=require('../package.json').contributes.configuration;

async function main(vsix){
  assert(vsix,'An installed VSIX is required');
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'crossminify-settings-ui-'));
  let app,browser;
  try{
    const user=path.join(root,'user'),extensions=path.join(root,'extensions'),workspace=path.join(root,'workspace');
    await fs.mkdir(workspace);
    const executablePath=await downloadAndUnzipVSCode(process.env.CROSSMINIFY_VSCODE_VERSION||'stable');
    const [cli,...args]=resolveCliArgsFromVSCodeExecutablePath(executablePath);
    const install=spawnSync(cli,[...args,'--user-data-dir',user,'--extensions-dir',extensions,'--install-extension',path.resolve(vsix),'--force'],{stdio:'inherit',shell:process.platform==='win32'});
    assert.equal(install.status,0,'Native extension installation failed');
    app=spawn(executablePath,[workspace,'--user-data-dir',user,'--extensions-dir',extensions,'--remote-debugging-port=0',
      '--disable-workspace-trust','--disable-gpu','--no-sandbox','--skip-welcome','--skip-release-notes'],{stdio:['ignore','ignore','pipe']});
    const endpoint=await new Promise((resolve,reject)=>{
      const finish=(error,address)=>{
        clearTimeout(timer);clearInterval(poll);
        if(error)reject(error);else resolve(address);
      };
      const timer=setTimeout(()=>finish(Error('VS Code did not start its local renderer probe')),30000);
      // Code.exe may not print the Chromium endpoint to stderr on Windows.
      const poll=setInterval(async()=>{
        const info=await fs.readFile(path.join(user,'DevToolsActivePort'),'utf8').catch(()=>null);
        const [port,route]=info?.trim().split(/\r?\n/)||[];
        if(/^\d+$/.test(port)&&/^\/devtools\/browser\/[0-9a-f-]+$/i.test(route))finish(null,`ws://127.0.0.1:${port}${route}`);
      },250);
      let output='';
      app.stderr.on('data',data=>{
        output=(output+data.toString()).slice(-4000);
        const address=output.match(/DevTools listening on (ws:\/\/(?:127\.0\.0\.1|\[::1\]):[0-9]+\/[^\s]+)\s/);
        if(address)finish(null,address[1]);
      });
      app.once('exit',code=>finish(Error('VS Code exited before the renderer probe: '+code+'\n'+output)));
      app.once('error',finish);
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
    const searchEditor=search.locator('.monaco-editor').first();
    async function findSetting(id){
      await searchEditor.click({position:{x:8,y:8},timeout:15000});
      // Recent Monaco editors use EditContext with a read-only IME textarea.
      await window.keyboard.press('Escape');
      await window.keyboard.press('Control+a');
      await window.keyboard.press('Backspace');
      await window.keyboard.insertText('@id:'+id);
      const setting=window.locator('.settings-editor [data-key="'+id+'"]').first();
      try{await setting.waitFor({timeout:15000});}
      catch(error){
        const query=await searchEditor.locator('.view-lines').innerText();
        throw new Error(`Setting ${id} did not render for query ${JSON.stringify(query.trim())}`,{cause:error});
      }
      return setting;
    }
    for(const group of configuration)for(const [id,schema] of Object.entries(group.properties)){
      const setting=await findSetting(id),control=setting.locator('.setting-item-control');
      await control.waitFor({timeout:15000});
      const options={state:'attached',timeout:15000};
      if(schema.type==='boolean'){
        await control.locator('input[type="checkbox"], [role="checkbox"], .monaco-checkbox').first().waitFor(options);
      }else if(schema.enum){
        await control.locator('select, .monaco-select-box').first().waitFor(options);
      }else if(schema.type==='array'){
        await setting.getByRole('button',{name:'Add Item',exact:true}).waitFor();
      }else if(schema.type==='object'){
        await setting.getByText('Edit in settings.json',{exact:true}).first().waitFor();
      }
      const description=setting.locator('.setting-item-description').first();
      assert((await description.innerText()).trim(),id+' needs a visible description');
    }
    console.log(`Verified ${configuration.flatMap(group=>Object.keys(group.properties)).length} setting controls in the installed Settings editor.`);
    const row=await findSetting('crossminify.exclusions.preserve');
    const control=row.locator('.setting-item-control');
    await control.waitFor({timeout:15000});
    const values=await control.evaluate(element=>[element.innerText,...Array.from(element.querySelectorAll('input'),input=>input.value)].join('\n'));
    for(const pattern of preserveDefaults)assert(values.includes(pattern),'Missing pattern in native list control: '+pattern);
    assert.match(await row.innerText(),/A custom list replaces the defaults/);
    console.log(`The installed VS Code Settings editor on ${process.platform} displays all ${preserveDefaults.length} Preserve Files defaults.`);
    const compileKey='crossminify.javascript.compileConstants';
    const constants=await findSetting(compileKey);
    await constants.getByText('window.PRODUCTION = true',{exact:true}).first().waitFor({timeout:15000});
    await constants.locator('.setting-item-description a').first().waitFor({timeout:15000});
    await constants.getByRole('button',{name:'Add Item',exact:true}).click({timeout:15000});
    const input=constants.locator('.setting-item-control input').first();
    await input.fill('EXTRA_FLAG = 7');
    await input.press('Enter');
    await constants.getByText('EXTRA_FLAG = 7',{exact:true}).first().waitFor({timeout:15000});
    // VS Code renders the edited row before its asynchronous settings write.
    const settingsFile=path.join(user,'User','settings.json');
    let saved;
    for(let i=0;i<80;i++){
      try{saved=JSON.parse(await fs.readFile(settingsFile,'utf8'))[compileKey];}
      catch(error){if(error.code!=='ENOENT')throw error;}
      if(saved)break;
      await delay(125);
    }
    assert.deepEqual(saved,['window.PRODUCTION = true','EXTRA_FLAG = 7']);
    console.log(`The installed VS Code Settings editor on ${process.platform} displays and extends the default compile constants.`);
  }finally{
    await browser?.close();
    app?.kill();
    await fs.rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
}
main(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
