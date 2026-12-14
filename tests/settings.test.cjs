'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {readSettings,preserveMatcher}=require('../settings.cjs');
const config=o=>({get:(k,d)=>Object.hasOwn(o,k)?o[k]:d});
test('native defaults are safe and independent of external settings',()=>{const s=readSettings(config({}));assert.equal(s.profile,'balanced');assert.equal(s.css.rebase,false);assert.deepEqual(s.css.inline,['none']);assert.equal(s.js.compress.unsafe,false);assert.equal(s.cross.enableIdentifiers,true);assert.deepEqual(s.cross.privateAssets,[]);});
test('advanced profile and overrides are resolved without changing project invariants',()=>{const s=readSettings(config({profile:'advanced','advanced.css':{rebase:true,inline:['all']},'advanced.javascript':{format:{quote_style:'best'}},'obfuscation.fileRenaming':true,'obfuscation.selectedFiles':['images/logo.svg']}));assert.equal(s.js.compress.passes,3);assert.equal(s.js.format.quote_style,0);assert.equal(s.css.rebase,false);assert.deepEqual(s.cross.privateAssets,['images/logo.svg']);});
test('root-relative glob patterns work across platforms',()=>{const m=preserveMatcher(['**/*.min.js','assets/**','index.html']);for(const p of ['app.min.js','a\\app.min.js','assets/x.png','index.html'])assert(m(p),p);assert(!m('index.css'));assert.throws(()=>preserveMatcher(['../secret']),/Invalid/);});

test('guided visual controls select engine options without changing the profile',()=>{const s=readSettings(config({'css.optimization':'advanced','javascript.compression':'thorough','javascript.renameLocalVariables':false,'javascript.removeConsole':true,'html.comments':'keep','html.attributeQuotes':'remove'}));assert.equal(s.profile,'balanced');assert.deepEqual(s.css.level[2].skipProperties,['border']);assert.equal(s.js.compress.passes,3);assert.equal(s.js.mangle,false);assert.equal(s.js.compress.drop_console,true);assert.equal(s.html.removeComments,false);assert.equal(s.html.removeAttributeQuotes,true);assert.equal(s.css.rebase,false);});
test('language choices can override an advanced profile and JSON remains the final engine override',()=>{const s=readSettings(config({profile:'advanced','css.optimization':'standard','javascript.compression':'standard','html.comments':'keep','html.attributeQuotes':'keep','advanced.javascript':{compress:{passes:2}}}));assert.equal(s.css.level[2],false);assert.equal(s.js.compress.passes,2);assert.equal(s.html.removeComments,false);assert.equal(s.html.removeAttributeQuotes,false);assert.throws(()=>readSettings(config({'css.optimization':'unknown'})),/Invalid setting/);});
test('all primary settings have native types and concise English descriptions',()=>{const p=require('../package.json');for(const group of p.contributes.configuration){for(const [key,value] of Object.entries(group.properties)){assert.equal(value.scope,'resource',key);assert(value.markdownDescription,key);assert(!/[\u2013\u2014]/.test(value.markdownDescription),key);}}});

test('JSON minification defaults on and can be disabled',()=>{assert.equal(readSettings(config({})).enabled.json,true);assert.equal(readSettings(config({'minification.json':false})).enabled.json,false);});

test('native compile constants accept JSON scalars and reject ambiguous or executable inputs',()=>{
  const key='javascript.developmentCodeRemoval';
  const schema=require('../package.json').contributes.configuration
    .find(group=>group.title==='JavaScript').properties['crossminify.'+key];
  assert.deepEqual(schema.default,['window.PRODUCTION = true']);
  assert(schema.markdownDescription.includes('`if (!window.PRODUCTION) { debug(); }` → Removed'));
  assert.match(schema.markdownDescription,/With `window\.PRODUCTION = true` \(default\)/);
  assert.doesNotMatch(schema.markdownDescription,/\*\*Input:\*\*/);
  const defaults=readSettings(config({}));
  assert.deepEqual({...defaults.compileConstants},{'window.PRODUCTION':true});
  assert.equal(defaults.compileConstantsInherited,true);
  const cleared=readSettings(config({[key]:[]}));
  assert.deepEqual({...cleared.compileConstants},{});
  assert.equal(cleared.compileConstantsInherited,false);
  assert.deepEqual({...readSettings(config({[key]:['__DEV__ = false','config.route = "/posts"','TIMEOUT = 80','EMPTY = null']})).compileConstants},
    {__DEV__:false,'config.route':'/posts',TIMEOUT:80,EMPTY:null});
  for(const list of [['DEBUG = working()'],['debug.flag.name = false'],['debug["flag"] = false'],['DEBUG = {}'],['DEBUG = 1e500'],['DEBUG = true','DEBUG = false'],
    ['__proto__ = false'],['in = false']])assert.throws(()=>readSettings(config({[key]:list})),/developmentCodeRemoval|compile constant/i);
});

test('development code removal keeps the legacy key hidden and respects configuration scope',()=>{
  const current='javascript.developmentCodeRemoval',legacy='javascript.compileConstants';
  const fields=Object.assign({},...require('../package.json').contributes.configuration.map(group=>group.properties));
  assert.equal(Object.values(fields).filter(field=>field.included!==false).length,36);
  assert.equal(fields['crossminify.'+legacy].included,false);
  assert.deepEqual(fields['crossminify.'+legacy].default,fields['crossminify.'+current].default);

  const inspect=(newValues,oldValues)=>({
    ...config({}),
    inspect:key=>key===current?{defaultValue:['window.PRODUCTION = true'],...newValues}:key===legacy?oldValues:undefined
  });
  const cases=[
    [{},{globalValue:['OLD = true']},{OLD:true}],
    [{globalValue:['CURRENT = true']},{workspaceValue:['OLD = true']},{OLD:true}],
    [{workspaceValue:['CURRENT = 1']},{workspaceValue:['OLD = 1']},{CURRENT:1}],
    [{workspaceValue:[]},{globalValue:['OLD = 1']},{}],
    [{workspaceValue:['CURRENT = false']},{workspaceFolderValue:[]},{}],
    [{workspaceFolderValue:['window.PRODUCTION = true']},{workspaceValue:['OLD = 1']},{'window.PRODUCTION':true}]
  ];
  for(const [newValues,oldValues,expected] of cases){
    const settings=readSettings(inspect(newValues,oldValues));
    assert.deepEqual({...settings.compileConstants},expected);
    assert.equal(settings.compileConstantsInherited,false);
  }
  assert.equal(readSettings(inspect({},{})).compileConstantsInherited,true);
  assert.deepEqual({...readSettings(config({[legacy]:['OLD = false']})).compileConstants},{OLD:false});
  assert.deepEqual({...readSettings(config({[current]:[],[legacy]:['OLD = false']})).compileConstants},{});
  assert.throws(()=>readSettings(inspect({},{workspaceValue:['FLAG = invalid()']})),/crossminify\.javascript\.compileConstants/);
});

test('layout defaults to original and does not implicitly opt in assets',()=>{assert.equal(readSettings(config({})).cross.layout,'original');const b=readSettings(config({'obfuscation.layout':'flat'}));assert.equal(b.cross.layout,'flat');assert.deepEqual(b.cross.privateAssets,[]);});

test('selected files and folders inherit legacy values by scope and allow explicit clearing',()=>{
  const fields=Object.assign({},...require('../package.json').contributes.configuration.map(group=>group.properties));
  const pairs=[
    ['obfuscation.selectedFiles','obfuscation.privateAssets','privateAssets',['assets/new.png'],['assets/old.png']],
    ['obfuscation.selectedFolders','obfuscation.privateDirectoryFamilies','privateDirectoryFamilies',['media/new'],['media/old']]
  ];
  for(const [current,legacy,field,newList,oldList] of pairs){
    const currentSchema=fields['crossminify.'+current],legacySchema=fields['crossminify.'+legacy];
    assert.notEqual(currentSchema.included,false);
    assert.equal(legacySchema.included,false);
    assert.deepEqual(currentSchema.default,[]);
    assert.deepEqual(legacySchema.default,currentSchema.default);
    for(const key of [current,legacy]){
      const configured=readSettings(config({'obfuscation.fileRenaming':true,[key]:oldList}));
      assert.deepEqual(configured.cross[field],oldList,key);
      assert.throws(()=>readSettings(config({[key]:[' ']})),new RegExp(key.replaceAll('.','\\.')));
    }
    const resolved=(currentValues,legacyValues)=>readSettings({
      ...config({'obfuscation.fileRenaming':true}),
      inspect:key=>key===current?{defaultValue:[],...currentValues}:key===legacy?legacyValues:undefined
    }).cross[field];
    assert.deepEqual(resolved({},{}),[]);
    for(const scope of ['globalValue','workspaceValue','workspaceFolderValue']){
      const saved={[scope]:oldList};
      assert.deepEqual(resolved({},saved),oldList,scope+' legacy fallback');
      assert.deepEqual(resolved({[scope]:newList},saved),newList,scope+' current key');
      assert.deepEqual(resolved({[scope]:[]},saved),[],scope+' explicit empty list');
    }
    assert.deepEqual(resolved({globalValue:newList},{workspaceValue:oldList}),oldList);
    assert.deepEqual(resolved({workspaceValue:newList},{workspaceFolderValue:oldList}),oldList);
    assert.deepEqual(resolved({workspaceFolderValue:newList},{workspaceValue:oldList}),newList);
    assert.deepEqual(resolved({workspaceValue:[]},{globalValue:oldList}),[]);
  }
});

test('automatic asset selection requires explicit file renaming opt-in',()=>{assert.equal(readSettings(config({'obfuscation.fileRenamingScope':'referenced'})).cross.autoPrivateAssets,false);assert.equal(readSettings(config({'obfuscation.fileRenaming':true,'obfuscation.fileRenamingScope':'referenced'})).cross.autoPrivateAssets,true);assert.equal(readSettings(config({})).cross.autoPrivateAssets,false);});

test('standalone SVG minification is opt-in and accepts both casings',()=>{
  const svg='minification.SVG',legacy='minification.svg';
  assert.equal(readSettings(config({})).enabled.svg,false);
  assert.equal(readSettings(config({[legacy]:true})).enabled.svg,true);
  assert.equal(readSettings(config({[svg]:true})).enabled.svg,true);
  assert.equal(readSettings(config({[svg]:false,[legacy]:true})).enabled.svg,false);
  const scoped={...config({}),inspect:key=>key===svg?{globalValue:false}:key===legacy?{workspaceValue:true}:undefined};
  assert.equal(readSettings(scoped).enabled.svg,true);
  assert.throws(()=>readSettings(config({[legacy]:'yes'})),/crossminify\.minification\.svg/);
});

test('private directory families require explicit file renaming opt-in',()=>{assert.deepEqual(readSettings(config({options:{privateDirectoryFamilies:['media/luma']}})).cross.privateDirectoryFamilies,[]);assert.deepEqual(readSettings(config({'obfuscation.fileRenaming':true,options:{privateDirectoryFamilies:['media/luma']}})).cross.privateDirectoryFamilies,['media/luma']);});

test('exclusion controls resolve independently',()=>{const s=readSettings(config({'exclusions.preserve':['a.png'],'exclusions.skipMinification':['b.js'],'exclusions.keepPaths':['c.css'],'exclusions.omit':['d.jpg']})).cross;assert.deepEqual(s.preserve,['a.png']);assert.deepEqual(s.skipMinify,['b.js']);assert.deepEqual(s.keepPaths,['c.css']);assert.deepEqual(s.omit,['d.jpg']);});
test('public preservation defaults come from native settings and can be cleared',()=>{
  const expected=['.htaccess','web.config','robots.txt','sitemap*.xml','manifest.json','*.webmanifest','.well-known/**'];
  const schema=require('../package.json').contributes.configuration.find(group=>group.title==='Exclusions')
    .properties['crossminify.exclusions.preserve'];
  assert.deepEqual(schema.default,expected);
  assert.deepEqual(readSettings(config({})).cross.preserve,expected);
  assert.deepEqual(readSettings(config({'exclusions.preserve':[]})).cross.preserve,[]);
});

test('native and advanced contract lists combine without duplication',()=>{
  const values={
    'obfuscation.fileRenaming':true,
    'obfuscation.keepIdentifiers':['sharedName','nativeName'],
    'obfuscation.selectedFiles':['images/shared.png','images/native.png'],
    'obfuscation.selectedFolders':['media/shared','media/native'],
    options:{
      keepIdentifiers:['sharedName','jsonName'],
      privateAssets:['images/shared.png','images/json.png'],
      privateDirectoryFamilies:['media/shared','media/json']
    }
  };
  const enabled=readSettings(config(values)).cross;
  assert.deepEqual(enabled.keepIdentifiers,['sharedName','jsonName','nativeName']);
  assert.deepEqual(enabled.privateAssets,['images/shared.png','images/json.png','images/native.png']);
  assert.deepEqual(enabled.privateDirectoryFamilies,['media/shared','media/json','media/native']);
  const cleared=readSettings(config({
    ...values,
    'obfuscation.privateAssets':['images/old.png'],
    'obfuscation.privateDirectoryFamilies':['media/old'],
    'obfuscation.selectedFiles':[],
    'obfuscation.selectedFolders':[]
  })).cross;
  assert.deepEqual(cleared.privateAssets,values.options.privateAssets);
  assert.deepEqual(cleared.privateDirectoryFamilies,values.options.privateDirectoryFamilies);
  const disabled=readSettings(config({...values,'obfuscation.fileRenaming':false})).cross;
  assert.deepEqual(disabled.keepIdentifiers,enabled.keepIdentifiers);
  assert.deepEqual(disabled.privateAssets,[]);
  assert.deepEqual(disabled.privateDirectoryFamilies,[]);
});
test('malformed native and advanced settings fail with actionable setting names',()=>{
  for(const [o,key] of [[{'advanced.css':null},'advanced.css'],[{'obfuscation.privateAssets':'asset.png'},'obfuscation.privateAssets'],[{'minification.json':'true'},'minification.json'],[{options:{privateJsonKeys:'name'}},'privateJsonKeys'],[{options:{typo:true}},'typo']])assert.throws(()=>readSettings(config(o)),new RegExp(key.replaceAll('.','\\.')),key);
});
test('every advanced compatibility contract has a concise explanation',()=>{
  const p=require('../package.json');const contracts=p.contributes.configuration.find(g=>g.title==='Advanced').properties['crossminify.options'].properties;
  for(const [name,value] of Object.entries(contracts)){assert(value.markdownDescription,name);assert(!/[\u2013\u2014]/.test(value.markdownDescription),name);}
});

test('asset category controls preserve selected types independently of minification',()=>{
 const s=readSettings(config({'assets.renameImages':false,'assets.renameVideo':false,'minification.svg':true}));
 assert.equal(s.cross.assetTypes.images,false);assert.equal(s.cross.assetTypes.video,false);assert.equal(s.cross.assetTypes.fonts,true);assert.equal(s.enabled.svg,true);
});

test('native enum menus use one label and explain profile inheritance',()=>{
  const props=Object.assign({},...require('../package.json').contributes.configuration.map(g=>g.properties));
  for(const [name,field] of Object.entries(props)){
    if(!field.enum)continue;
    assert.equal(field.enumItemLabels,undefined,name);
    assert.equal(field.enumDescriptions.length,field.enum.length,name);
    assert(field.enumDescriptions.every(description=>description.trim()),name);
    if(field.default==='profile'){
      assert.match(field.enumDescriptions[field.enum.indexOf('profile')],/global optimization profile/,name);
      assert(field.markdownDescription.includes('`#crossminify.profile#`'),name);
    }
  }
  const inherited=readSettings(config({profile:'advanced'}));
  assert.equal(inherited.js.compress.passes,3);assert.equal(inherited.html.removeAttributeQuotes,true);
  const explicit=readSettings(config({profile:'advanced','javascript.compression':'standard','css.optimization':'standard'}));
  assert.equal(explicit.js.compress.passes,1);assert.equal(explicit.css.level[2],false);
});

test('the hidden legacy binary classification accepts normalized suffixes',()=>{
  const fields=Object.assign({},...require('../package.json').contributes.configuration.map(group=>group.properties));
  assert.equal(fields['crossminify.assets.additionalBinaryExtensions'].included,false);
  assert.deepEqual(readSettings(config({})).cross.additionalBinaryExtensions,[]);
  assert.deepEqual(readSettings(config({'assets.additionalBinaryExtensions':['.DAT','.dat','.mesh','.bin']})).cross.additionalBinaryExtensions,['.dat','.mesh']);
  for(const ext of ['dat','.php','.json','.env','.ts','../dat','.map'])assert.throws(()=>readSettings(config({'assets.additionalBinaryExtensions':[ext]})),/additionalBinaryExtensions/);
});

test('optimization profiles describe compression intensity without changing existing settings',()=>{
  const groups=require('../package.json').contributes.configuration;
  const field=groups.find(g=>g.title==='Optimization').properties['crossminify.profile'];
  assert.deepEqual(field.enum,['safe','balanced','advanced']);
  assert.doesNotMatch(field.markdownDescription,/Start with|Test your export/);
  assert.equal(field.default,'balanced');
  assert.equal(field.scope,'resource');
  for(const [profile,passes] of [['safe',1],['balanced',1],['advanced',3]]){
    const s=readSettings(config({profile}));assert.equal(s.profile,profile);assert.equal(s.js.compress.passes,passes);assert.equal(s.cross.enableIdentifiers,true);assert.equal(s.cross.fileRenamingEnabled,false);
  }
  assert(groups.some(g=>g.title==='Advanced'));
});

test('dynamic resource and PHP template contracts are explicit and use validated project-relative patterns',()=>{
  const empty=readSettings(config({})).cross;
  assert.equal(empty.trustedPhpTemplates,undefined);assert.equal(empty.dynamicAssetPaths,undefined);
  const options={trustedPhpTemplates:['views/**/*.php'],dynamicAssetPaths:['media/**']};
  const s=readSettings(config({options})).cross;
  assert.deepEqual(s.trustedPhpTemplates,options.trustedPhpTemplates);assert.deepEqual(s.dynamicAssetPaths,options.dynamicAssetPaths);
  for(const key of Object.keys(options))assert.throws(()=>readSettings(config({options:{[key]:['../outside']}})),/Invalid/);
});

test('HTML and JavaScript engines resolve the same locked Terser installation',()=>{
  const path=require('node:path'),{createRequire}=require('node:module');
  const direct=require.resolve('terser');
  const embedded=createRequire(path.join(__dirname,'..','node_modules','html-minifier','package.json'));
  assert.equal(embedded.resolve('terser'),direct);
  assert.equal(require('terser/package.json').version,require('../package.json').dependencies.terser);
});

test('the locked transitive SVG selector stack supports stylesheet matching',()=>{
  const {createRequire}=require('node:module');
  const embedded=createRequire(require.resolve('html-minifier/package.json'));
  const svgRequire=createRequire(embedded.resolve('svgo'));
  assert.equal(svgRequire('css-what/package.json').version,'8.1.0');
  const source='<svg xmlns="http://www.w3.org/2000/svg"><style>.active > .mark{fill:#123456}</style>'+
    '<g class="active"><path class="mark" d="M0 0L10 10"/></g></svg>';
  assert.match(embedded('svgo').optimize(source,{plugins:['inlineStyles']}).data,/style="fill:#123456"/);
});
