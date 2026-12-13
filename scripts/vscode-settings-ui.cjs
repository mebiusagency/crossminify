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

async function verifyDescription(description,markdown,id){
  const examples=markdown.split('\n\n').filter(block=>/\*\*(?:Before|After|Input):\*\*/.test(block));
  for(const example of examples){
    const labels=Array.from(example.matchAll(/\*\*([^*]+)\*\*/g),match=>match[1]);
    const values=Array.from(example.matchAll(/`([^`]+)`/g),match=>match[1]);
    const paragraphs=await description.locator('p').evaluateAll(nodes=>nodes.map(node=>({
      labels:Array.from(node.querySelectorAll('strong'),label=>label.textContent),
      values:Array.from(node.querySelectorAll('code'),value=>value.textContent),
      breaks:node.querySelectorAll('br').length
    })));
    assert(paragraphs.some(block=>JSON.stringify(block.labels)===JSON.stringify(labels)&&
      JSON.stringify(block.values)===JSON.stringify(values)&&block.breaks===example.split('\n').length-1),
      id+' must render its example in one paragraph with the declared line breaks. Rendered: '+JSON.stringify(paragraphs));
  }
  const targets=Array.from(markdown.matchAll(/`#(crossminify\.[\w.]+)#`/g),match=>match[1]);
  if(targets.length){
    const links=await description.locator('a').evaluateAll(nodes=>nodes.map(node=>({
      href:node.getAttribute('data-href')||node.getAttribute('href'),
      title:node.getAttribute('title')
    })));
    for(const target of targets){
      assert(links.some(link=>link.title===target||link.href?.endsWith('#'+target)),
        id+' must render a native settings link to '+target);
    }
  }
}

async function main(vsix){
  assert(vsix,'An installed VSIX is required');
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'crossminify-settings-ui-'));
  let app,browser;
  try{
    const user=path.join(root,'user'),extensions=path.join(root,'extensions'),workspace=path.join(root,'workspace');
    const harness=path.join(root,'harness'),request=path.join(root,'setting-request');
    await Promise.all([fs.mkdir(workspace),fs.mkdir(harness)]);
    await fs.writeFile(path.join(harness,'package.json'),JSON.stringify({name:'crossminify-settings-test',publisher:'local-test',version:'0.0.1',engines:{vscode:'^1.101.0'}}));
    const executablePath=await downloadAndUnzipVSCode(process.env.CROSSMINIFY_VSCODE_VERSION||'stable');
    const [cli,...args]=resolveCliArgsFromVSCodeExecutablePath(executablePath);
    const install=spawnSync(cli,[...args,'--user-data-dir',user,'--extensions-dir',extensions,'--install-extension',path.resolve(vsix),'--force'],{stdio:'inherit',shell:process.platform==='win32'});
    assert.equal(install.status,0,'Native extension installation failed');
    app=spawn(executablePath,[workspace,'--user-data-dir',user,'--extensions-dir',extensions,'--remote-debugging-port=0',
      '--extensionDevelopmentPath='+harness,'--extensionTestsPath='+__filename,
      '--disable-workspace-trust','--disable-gpu','--no-sandbox','--skip-welcome','--skip-release-notes'],{
      stdio:['ignore','ignore','pipe'],env:{...process.env,CROSSMINIFY_SETTINGS_TEST_REQUEST:request}
    });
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
    async function findSetting(id){
      await fs.writeFile(request+'.tmp',id);
      await fs.rename(request+'.tmp',request);
      const setting=window.locator('.settings-editor [data-key="'+id+'"]').first();
      await setting.waitFor({timeout:20000});
      return setting;
    }
    for(const group of configuration)for(const [id,schema] of Object.entries(group.properties)){
      const setting=await findSetting(id),options={timeout:15000};
      if(schema.type==='boolean'){
        const checkbox=setting.locator('.setting-item-bool-control .setting-value-checkbox');
        await checkbox.waitFor(options);
        assert.equal(await checkbox.getAttribute('aria-checked'),String(schema.default),id+' default');
      }else if(schema.enum){
        await setting.locator('.setting-item-control :is(select, .monaco-select-box)').first().waitFor({...options,state:'attached'});
      }else if(schema.type==='array'){
        await setting.getByRole('button',{name:'Add Item',exact:true}).waitFor(options);
      }else if(schema.type==='object'){
        await setting.getByText('Edit in settings.json',{exact:true}).first().waitFor(options);
      }
      const description=setting.locator('.setting-item-description').first();
      assert((await description.innerText()).trim(),id+' needs a visible description');
      await verifyDescription(description,schema.markdownDescription,id);
    }
    console.log(`Verified ${configuration.flatMap(group=>Object.keys(group.properties)).length} setting controls in the installed Settings editor.`);
    console.log('Verified grouped Markdown examples, line breaks and native settings links.');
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

// Navigate via VS Code commands in the extension test host. The renderer probe
// still reads and edits the real controls of the separately installed VSIX.
async function run(){
  const vscode=require('vscode'),request=process.env.CROSSMINIFY_SETTINGS_TEST_REQUEST;
  assert(request,'Missing native settings test request path');
  for(;;){
    const id=await fs.readFile(request,'utf8').catch(error=>{
      if(error.code==='ENOENT')return null;
      throw error;
    });
    if(id===null){await delay(40);continue;}
    await fs.rm(request);
    await vscode.commands.executeCommand('workbench.action.openSettings','@id:'+id);
  }
}
module.exports={run};
if(require.main===module)main(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
