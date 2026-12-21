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
const currentConstantKey='crossminify.javascript.developmentCodeRemoval';
const legacyConstantKey='crossminify.javascript.compileConstants';
const selectedFilesKey='crossminify.obfuscation.selectedFiles';
const selectedFoldersKey='crossminify.obfuscation.selectedFolders';
const legacySelections={
  'crossminify.obfuscation.privateAssets':['assets/banner.png'],
  'crossminify.obfuscation.privateDirectoryFamilies':['media/tiles']
};
const titleSamples={
  'copyProbe.compileConstants':{title:'Development code removal',expected:'Compile Constants'},
  'copyProbe.developmentCodeRemoval':{expected:'Development Code Removal'},
  'copyProbe.svg':{title:'SVG',expected:'Svg'},
  'copyProbe.SVG':{expected:'SVG'},
  'copyProbe.crossminify':{title:'CrossMinify',expected:'Crossminify'},
  'copyProbe.crossMinify':{expected:'Cross Minify'}
};
const screenshotSettings=new Set([
  'minification.html','minification.javascript','minification.SVG','javascript.developmentCodeRemoval',
  'obfuscation.identifiers','obfuscation.fileRenaming','obfuscation.layout',
  'obfuscation.selectedFiles','obfuscation.selectedFolders','assets.renameAudio','assets.renameBinary',
  'exclusions.keepPaths','exclusions.preserve','exclusions.skipMinification','exclusions.omit'
]);

async function verifyDescription(description,markdown,id){
  const paragraphs=await description.locator('p').evaluateAll(nodes=>nodes.map(node=>({
    labels:Array.from(node.querySelectorAll('strong'),label=>label.textContent),
    values:Array.from(node.querySelectorAll('code'),value=>value.textContent),
    breaks:node.querySelectorAll('br').length,
    arrows:(node.textContent.match(/→/g)||[]).length
  })));
  const blocks=markdown.split('\n\n');
  assert.equal(paragraphs.length,blocks.length,id+' paragraph spacing');
  blocks.forEach((block,index)=>{
    if(!/→|\*\*(?:Input|Original):\*\*/.test(block))return;
    assert.deepEqual(paragraphs[index],{
      labels:Array.from(block.replace(/`[^`]+`/g,'').matchAll(/\*\*([^*]+)\*\*/g),match=>match[1]),
      values:Array.from(block.matchAll(/`([^`]+)`/g),match=>match[1]),
      breaks:block.split('\n').length-1,
      arrows:(block.match(/→/g)||[]).length
    },id+' example must render together, with its labels, code, arrows and line breaks');
  });
  const targets=Array.from(markdown.matchAll(/`#(crossminify\.[\w.]+)#`/g),match=>match[1]);
  const urls=Array.from(markdown.matchAll(/\]\((https:\/\/[^)]+)\)/g),match=>match[1]);
  if(targets.length||urls.length){
    const links=await description.locator('a').evaluateAll(nodes=>nodes.map(node=>({
      href:node.getAttribute('data-href')||node.getAttribute('href'),
      title:node.getAttribute('title')
    })));
    for(const target of targets){
      assert(links.some(link=>link.title===target||link.href?.endsWith('#'+target)),
        id+' must render a native settings link to '+target);
    }
    for(const url of urls)assert(links.some(link=>link.href===url),id+' must render the documentation link '+url);
  }
}

async function verifyMenu(window,setting,schema,id,capture){
  const select=setting.locator('.setting-item-control select');
  const options={timeout:15000};
  await select.waitFor(options);
  const selectedLabel=()=>select.evaluate(node=>node.selectedOptions[0]?.textContent);
  assert.equal(await selectedLabel(),schema.default,id+' selected default');
  await select.click(options);
  const dropdown=window.locator('.monaco-select-box-dropdown-container:visible');
  await dropdown.waitFor(options);
  const labels=dropdown.locator('.option-text');
  assert.deepEqual(await labels.allTextContents(),schema.enum,id+' visible labels');
  assert((await dropdown.locator('.option-detail').allTextContents()).every(value=>!value.trim()),
    id+' must show one label per option');
  const detail=dropdown.locator('.select-box-details-pane');
  for(const [index,description] of schema.enumDescriptions.entries()){
    await labels.nth(index).hover(options);
    await detail.filter({hasText:description}).waitFor(options);
  }
  await capture(id.replace('crossminify.','')+'-menu');
  await window.keyboard.press('Escape');
  await dropdown.waitFor({state:'hidden',...options});
  assert.equal(await selectedLabel(),schema.default,id+' default after the menu is dismissed');
}

async function verifyReadmeImages(readmeFrame,capture=async()=>{}){
  const figureNames=[
    'overview','minification','cross-file-obfuscation','shared-json-keys','cross-script-mangling',
    'file-renaming','directory-restructuring','local-binding-mangling','development-code-removal',
    'high-fidelity','exclusions','build-report'
  ];
  const expectedButtons=[
    {name:'marketplace',href:'https://marketplace.visualstudio.com/items?itemName=mebiusagency.crossminify',width:408,alt:'VS Code extension'},
    {name:'support',href:'https://buy.stripe.com/4gMdR80IO0CtbX5eQtfrW02',width:436,alt:'Support CrossMinify'},
    {name:'agency',href:'https://mebius.cc',width:368,alt:'MEBIUS Agency, creator of CrossMinify'}
  ];
  const images=readmeFrame.locator('img[src*="/media/readme/v1/"]');
  const figures=readmeFrame.locator('img[src*="/media/readme/v1/"]:not([src*="/media/readme/v1/button-"])');
  const buttons=readmeFrame.locator('img[src*="/media/readme/v1/button-"]');
  await figures.nth(figureNames.length-1).waitFor({state:'attached',timeout:15000});
  await buttons.nth(expectedButtons.length-1).waitFor({state:'attached',timeout:15000});
  assert.equal(await figures.count(),figureNames.length,'The installed README must contain all approved figures');
  assert.equal(await buttons.count(),expectedButtons.length,'The installed README must contain all approved action buttons');
  assert.equal(await images.count(),figureNames.length+expectedButtons.length,'Unexpected README image');
  const orderedNames=await images.evaluateAll(nodes=>nodes.map(img=>img.getAttribute('src').split('/').pop()));
  assert.deepEqual(orderedNames,['overview.png',...expectedButtons.map(button=>'button-'+button.name+'.png'),...figureNames.slice(1).map(name=>name+'.png')],
    'The action buttons must appear after the banner and before the feature figures');
  const hiddenImages=readmeFrame.locator('details img[src*="/media/readme/v1/"]');
  assert.equal(await hiddenImages.count(),0,'The README must show the figures and buttons inline');
  for(const [index,expected] of expectedButtons.entries()){
    const button=buttons.nth(index);
    assert((await button.getAttribute('src')).endsWith('/button-'+expected.name+'.png'),'Unexpected README button at position '+index);
    assert(await button.isVisible(),'Each button must be visible without expanding a section');
    await button.scrollIntoViewIfNeeded({timeout:15000});
    const rendered=await button.evaluate(async img=>{
      await img.decode();
      const link=img.closest('a');
      const href=link?.getAttribute('data-href')||link?.getAttribute('href');
      return {width:img.naturalWidth,height:img.naturalHeight,alt:img.getAttribute('alt'),
        href:href?new URL(href,document.baseURI).href:null};
    });
    assert.deepEqual(rendered,{width:expected.width,height:96,alt:expected.alt,href:new URL(expected.href).href},
      'A packaged README button or its accessible link is incorrect: '+expected.name);
  }
  await capture('readme-buttons');
  for(const [index,name] of figureNames.entries()){
    const figure=figures.nth(index);
    assert((await figure.getAttribute('src')).endsWith('/'+name+'.png'),'Unexpected README figure at position '+index);
    assert(await figure.isVisible(),'Each figure must be visible without expanding a section');
    await figure.scrollIntoViewIfNeeded({timeout:15000});
    const loaded=await figure.evaluate(async img=>{
      await img.decode();
      return img.naturalWidth===1300&&img.naturalHeight>0;
    });
    assert(loaded,'A packaged README figure failed to load: '+await figure.getAttribute('src'));
    await capture('readme-'+name);
  }
  const mainTitles=['Table of contents','Getting started','Features','How-to guides','Settings reference',
    'Transformation reference','Build report and troubleshooting','Support','License'];
  assert.equal(await readmeFrame.locator('h1').filter({hasText:'CrossMinify'}).count(),1,'Expected one README title');
  const toc=await readmeFrame.locator('h2').filter({hasText:'Table of contents'}).evaluate(node=>{
    const siblings=[];
    for(let element=node.nextElementSibling;element&&element.tagName!=='H2';element=element.nextElementSibling){
      siblings.push(element);
    }
    const details=siblings.filter(element=>element.tagName==='DETAILS');
    const links=siblings.flatMap(element=>[
      ...(element.matches('a')?[element]:[]),...element.querySelectorAll('a')
    ]).filter(link=>link.textContent.trim());
    const sections=siblings.flatMap(element=>{
      if(element.tagName==='DETAILS'){
        const link=element.querySelector('summary a');
        return link?[link.textContent.trim()]:[];
      }
      return [element.matches('a')?element:null,...element.querySelectorAll('a')]
        .filter(link=>link?.textContent.trim()).map(link=>link.textContent.trim());
    });
    const nestedEntries=details.reduce((count,element)=>count+element.querySelectorAll('li').length,0);
    const hasThirdLevel=details.some(element=>element.querySelector('li ul li'));
    const allClosed=details.every(element=>!element.open);
    const first=details[0],summary=first?.querySelector('summary');
    let opens=false,closes=false;
    if(summary){
      summary.click();
      opens=first.open;
      summary.click();
      closes=!first.open;
    }
    return {sections:sections.length,links:links.length,nestedEntries,hasThirdLevel,allClosed,opens,closes,details:details.length};
  });
  assert(toc.sections===8&&toc.details===7&&toc.links===72&&toc.nestedEntries===64&&
    toc.hasThirdLevel&&toc.allClosed&&toc.opens&&toc.closes,
    'The detailed, collapsible README table of contents must be preserved: '+JSON.stringify(toc));
  const renderedTitles=await readmeFrame.locator('h2').allTextContents();
  assert.equal(renderedTitles.length,mainTitles.length,'Unexpected README section count');
  for(const [index,title] of mainTitles.entries()){
    assert(renderedTitles[index].includes(title),'Unexpected README section order: '+renderedTitles[index]);
  }
  for(const [selector,title] of [...mainTitles.map(title=>['h2',title]),['h3','Third-party components']]){
    const heading=readmeFrame.locator(selector).filter({hasText:title});
    assert.equal(await heading.count(),1,'Expected one README heading: '+title);
    await heading.scrollIntoViewIfNeeded({timeout:15000});
    const spacing=await heading.evaluate(node=>{
      let hasBreak=false,previous=node.previousElementSibling;
      const visibleBreak=br=>br?.matches('br')&&br.getClientRects().length&&getComputedStyle(br).display!=='none';
      const buttons=previous?[...previous.querySelectorAll('img[src*="/media/readme/v1/button-"]')]:[];
      if(buttons.length===3){
        const rects=buttons.map(button=>button.getBoundingClientRect());
        const intro=previous.previousElementSibling;
        const minimumGap=parseFloat(getComputedStyle(previous).lineHeight)||16;
        return {
          hasBreak:Boolean(visibleBreak(previous.firstElementChild)&&
            visibleBreak(previous.lastElementChild)&&visibleBreak(previous.lastElementChild.previousElementSibling)),
          gap:node.getBoundingClientRect().top-Math.max(...rects.map(rect=>rect.bottom)),
          beforeGap:intro?Math.min(...rects.map(rect=>rect.top))-intro.getBoundingClientRect().bottom:0,
          minimumGap,buttonBlock:true
        };
      }
      while(previous&&!previous.textContent.trim()&&!previous.querySelector('img,table,hr')){
        const br=previous.matches('br')?previous:previous.querySelector('br');
        if(br&&br.getClientRects().length&&getComputedStyle(br).display!=='none')hasBreak=true;
        previous=previous.previousElementSibling;
      }
      return {hasBreak,gap:previous?node.getBoundingClientRect().top-previous.getBoundingClientRect().bottom:0};
    });
    assert(spacing.hasBreak&&spacing.gap>0&&(!spacing.buttonBlock||
      (spacing.beforeGap>=spacing.minimumGap&&spacing.gap>=spacing.minimumGap)),
      'Missing rendered spacing before README heading '+title+': '+JSON.stringify(spacing));
    await capture('readme-spacing-'+title.toLowerCase().replace(/[^a-z]+/g,'-'));
  }
  console.log('Verified README main heading order and rendered spacing before all major sections and Third-party components.');
  console.log(`Verified all ${figureNames.length} README figures and ${expectedButtons.length} action buttons in the native extension Details tab.`);
}

async function main(vsix){
  assert(vsix,'An installed VSIX is required');
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'crossminify-settings-ui-'));
  let app,browser;
  try{
    const user=path.join(root,'user'),extensions=path.join(root,'extensions'),workspace=path.join(root,'workspace');
    const harness=path.join(root,'harness'),request=path.join(root,'setting-request');
    const screenshotDir=process.env.CROSSMINIFY_SETTINGS_SCREENSHOTS;
    await Promise.all([fs.mkdir(workspace),fs.mkdir(harness)]);
    const individual=path.join(workspace,'individual.js');
    await fs.writeFile(individual,'window.notice ( "Ready" ) ;');
    const workspaceSettings=path.join(workspace,'.vscode');
    await fs.mkdir(workspaceSettings);
    await fs.writeFile(path.join(workspaceSettings,'settings.json'),JSON.stringify({
      [legacyConstantKey]:['window.PRODUCTION = false'],
      'crossminify.minification.svg':true,
      ...legacySelections
    }));
    const samples=Object.fromEntries(Object.entries(titleSamples).map(([key,{title}])=>
      [key,{type:'boolean',default:false,title,description:'Native setting title used in this test.'}]));
    await fs.writeFile(path.join(harness,'package.json'),JSON.stringify({
      name:'crossminify-settings-test',publisher:'local-test',version:'0.0.1',engines:{vscode:'^1.101.0'},
      contributes:{configuration:{title:'Title probe',properties:samples}}
    }));
    if(screenshotDir){
      await Promise.all([fs.mkdir(screenshotDir,{recursive:true}),fs.mkdir(path.join(user,'User'),{recursive:true})]);
      await fs.writeFile(path.join(user,'User','settings.json'),JSON.stringify({
        'workbench.colorTheme':process.platform==='win32'?'Default Light Modern':'Default Dark Modern'
      }));
    }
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
    async function sendRequest(value){
      await fs.writeFile(request+'.tmp',value);
      await fs.rename(request+'.tmp',request);
    }
    async function findSetting(id){
      await sendRequest(id);
      const setting=window.locator('.settings-editor [data-key="'+id+'"]').first();
      await setting.waitFor({timeout:20000});
      return setting;
    }
    async function capture(name){
      if(screenshotDir)await window.screenshot({path:path.join(screenshotDir,name+'.png'),animations:'disabled'});
    }
    async function readTitle(setting){
      return (await setting.locator('.setting-item-label').first().innerText()).trim();
    }
    const probed={};
    for(const [id,sample] of Object.entries(titleSamples)){
      const rendered=await readTitle(await findSetting(id));
      assert.equal(rendered,sample.expected,id+' native title');
      probed[id]=rendered;
    }
    assert.equal(await readTitle(await findSetting('crossminify.minification.SVG')),'SVG');
    for(const [current,legacy,title] of [
      [currentConstantKey,legacyConstantKey,'Development Code Removal'],
      [selectedFilesKey,'crossminify.obfuscation.privateAssets','Selected Files'],
      [selectedFoldersKey,'crossminify.obfuscation.privateDirectoryFamilies','Selected Folders']
    ]){
      assert.equal(await readTitle(await findSetting(current)),title);
      await sendRequest(legacy);
      await window.locator('.settings-editor').getByText(/no settings found/i).first().waitFor({timeout:15000});
      assert.equal(await window.locator('.settings-editor [data-key="'+legacy+'"]').count(),0,
        legacy+' must stay hidden even when configured');
    }
    console.log('Verified native titles and hidden, explicitly configured legacy keys.',JSON.stringify(probed));
    if(process.env.CROSSMINIFY_SETTINGS_TITLES_ONLY==='1')return;

    let menus=0;
    const review=[];
    for(const group of configuration)for(const [id,schema] of Object.entries(group.properties)){
      if(schema.included===false)continue;
      const setting=await findSetting(id),options={timeout:15000};
      if(schema.type==='boolean'){
        const checkbox=setting.locator('.setting-item-bool-control .setting-value-checkbox');
        await checkbox.waitFor(options);
        assert.equal(await checkbox.getAttribute('aria-checked'),String(schema.default),id+' default');
      }else if(schema.type==='array'){
        await setting.getByRole('button',{name:'Add Item',exact:true}).waitFor(options);
      }else if(schema.type==='object'){
        await setting.getByText('Edit in settings.json',{exact:true}).first().waitFor(options);
      }
      const description=setting.locator('.setting-item-description').first();
      assert((await description.innerText()).trim(),id+' needs a visible description');
      await verifyDescription(description,schema.markdownDescription,id);
      const category=setting.locator('.setting-item-category').first();
      review.push({id,title:await readTitle(setting),category:(await category.textContent())?.trim(),
        description:(await description.innerText()).trim()});
      const shortName=id.replace('crossminify.','');
      if(screenshotSettings.has(shortName))await capture(shortName);
      if(schema.enum){
        await verifyMenu(window,setting,schema,id,capture);
        menus++;
      }
    }
    assert.equal(review.length,36);
    for(const item of review)console.log('Native copy:',JSON.stringify(item));
    console.log(`Verified ${review.length} setting controls and titles in the installed Settings editor.`);
    console.log(`Opened ${menus} menus and verified single labels, option descriptions and defaults.`);
    console.log('Verified Markdown paragraphs, grouped examples, line breaks and links.');
    const layout=await findSetting('crossminify.obfuscation.layout');
    await layout.locator('.setting-item-description a').click({timeout:15000});
    await window.locator('.settings-editor [data-key="crossminify.obfuscation.fileRenaming"]')
      .first().waitFor({timeout:15000});
    const scope=await findSetting('crossminify.obfuscation.fileRenamingScope');
    await scope.locator('.setting-item-description').getByRole('link',{name:/Selected Files/}).click({timeout:15000});
    await window.locator('.settings-editor [data-key="'+selectedFilesKey+'"]').first().waitFor({timeout:15000});
    const row=await findSetting('crossminify.exclusions.preserve');
    const control=row.locator('.setting-item-control');
    await control.waitFor({timeout:15000});
    const values=await control.evaluate(element=>[element.innerText,...Array.from(element.querySelectorAll('input'),input=>input.value)].join('\n'));
    for(const pattern of preserveDefaults)assert(values.includes(pattern),'Missing pattern in native list control: '+pattern);
    assert.match(await row.innerText(),/Custom lists replace the defaults, even when empty/);
    console.log(`The installed VS Code Settings editor on ${process.platform} displays all ${preserveDefaults.length} Preserve Files defaults.`);
    const compileKey=currentConstantKey;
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
    await sendRequest('readme');
    await window.locator('.extension-editor').filter({hasText:'CrossMinify'}).waitFor({timeout:15000});
    let readmeFrame;
    for(let i=0;i<80&&!readmeFrame;i++){
      const frames=window.frames();
      const matches=await Promise.all(frames.map(frame=>frame.locator('img[src*="/media/readme/v1/overview.png"]')
        .first().isVisible().catch(()=>false)));
      readmeFrame=frames[matches.indexOf(true)];
      if(!readmeFrame)await delay(250);
    }
    assert(readmeFrame,'The installed VSIX must show its README in the native extension Details tab');
    await verifyReadmeImages(readmeFrame,capture);
    await sendRequest('minify-file');
    await window.locator('.tab').filter({hasText:'individual.js'}).first().waitFor({timeout:15000});
    const palette=window.locator('.quick-input-widget');
    await window.keyboard.press('F1');
    await palette.locator('input').fill('>CrossMinify');
    try{
      await palette.getByText('CrossMinify: Minify file',{exact:true}).waitFor({timeout:15000});
      await palette.getByText('CrossMinify: Obfuscate & minify project',{exact:true}).waitFor({timeout:15000});
    }catch(error){
      console.error('Command palette results:',await palette.innerText());
      await capture('minify-file-palette-failure');
      throw error;
    }
    await capture('minify-file-command-palette');
    await window.keyboard.press('Escape');

    const action=window.getByRole('menuitem',{name:/CrossMinify: Minify file/});
    await window.locator('.editor-instance .view-lines:visible').first().click({button:'right',timeout:15000});
    await action.waitFor({timeout:15000});
    await capture('minify-file-editor-menu');
    await window.keyboard.press('Escape');

    const explorer=window.locator('.explorer-folders-view');
    await explorer.getByText('individual.js',{exact:true}).first().click({button:'right',timeout:15000});
    await action.waitFor({timeout:15000});
    await capture('minify-file-explorer-menu');
    await action.click({timeout:15000});
    await window.getByText(/individual\.min\.js ·/).first().waitFor({timeout:15000});
    const output=await fs.readFile(path.join(workspace,'individual.min.js'),'utf8');
    assert.equal(output,'window.notice("Ready");');
    await capture('minify-file-result');
    console.log('Verified Minify file in the command palette and both native menus, and ran it from Explorer.');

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
  const workspace=vscode.workspace.workspaceFolders[0].uri;
  const settings=vscode.workspace.getConfiguration('crossminify',workspace);
  for(const [key,value] of Object.entries(legacySelections)){
    const inspected=settings.inspect(key.slice('crossminify.'.length));
    assert.deepEqual(inspected?.workspaceFolderValue??inspected?.workspaceValue,value,key+' must stay readable');
  }
  for(;;){
    const id=await fs.readFile(request,'utf8').catch(error=>{
      if(error.code==='ENOENT')return null;
      throw error;
    });
    if(id===null){await delay(40);continue;}
    await fs.rm(request);
    if(id==='minify-file'){
      await vscode.window.showTextDocument(vscode.Uri.joinPath(workspace,'individual.js'));
    }else if(id==='readme')await vscode.commands.executeCommand('extension.open','mebiusagency.crossminify','readme');
    else await vscode.commands.executeCommand('workbench.action.openSettings','@id:'+id);
  }
}
module.exports={run,verifyReadmeImages};
if(require.main===module)main(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
