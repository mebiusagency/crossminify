'use strict';
const {normalizeBinaryExtensions}=require('./assets.cjs');
const {preserveMatcher}=require('./static-paths.cjs');
const configuration=require('./package.json').contributes.configuration;
const preserveDefaults=configuration.find(group=>group.title==='Exclusions')
  .properties['crossminify.exclusions.preserve'].default;
const compileConstantsKey='javascript.developmentCodeRemoval';
const legacyCompileConstantsKey='javascript.compileConstants';
const svgKey='minification.SVG';
const legacySvgKey='minification.svg';
const selectedFilesKey='obfuscation.selectedFiles';
const legacySelectedFilesKey='obfuscation.privateAssets';
const selectedFoldersKey='obfuscation.selectedFolders';
const legacySelectedFoldersKey='obfuscation.privateDirectoryFamilies';
const compatibilityKeys=new Set([
  compileConstantsKey,legacyCompileConstantsKey,svgKey,legacySvgKey,
  selectedFilesKey,legacySelectedFilesKey,selectedFoldersKey,legacySelectedFoldersKey
]);
const compileConstantsDefault=configuration.find(group=>group.title==='JavaScript')
  .properties['crossminify.'+compileConstantsKey].default;
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function merge(a,b){if(!plain(b))return b;const out={...a};for(const [k,v] of Object.entries(b)){if(['__proto__','constructor','prototype'].includes(k))throw Error('Invalid settings key: '+k);out[k]=plain(v)?merge(plain(out[k])?out[k]:{},v):v;}return out;}
function compatibleSetting(config,key,legacyKey,fallback){
  const current=config.inspect?.(key),legacy=config.inspect?.(legacyKey);
  for(const scope of ['workspaceFolderValue','workspaceValue','globalValue']){
    // Respect VS Code's scope precedence across the two keys. Prefer the
    // current key only when both settings are defined in the same scope.
    if(current?.[scope]!==undefined)return {key,value:current[scope],inherited:false};
    if(legacy?.[scope]!==undefined)return {key:legacyKey,value:legacy[scope],inherited:false};
  }
  if(!current&&!legacy){
    const value=config.get(key);
    if(value!==undefined)return {key,value,inherited:false};
    const old=config.get(legacyKey);
    if(old!==undefined)return {key:legacyKey,value:old,inherited:false};
  }
  return {key,value:current?.defaultValue??fallback,inherited:true};
}
function compileConstants(items,key){
  const label='crossminify.'+key;
  if(!Array.isArray(items)||!items.every(item=>typeof item==='string'&&item.trim().length>0)){
    throw Error('Invalid setting '+label+'. Use a list of non-empty strings.');
  }
  const definitions=Object.create(null);
  for(const item of items){
    const match=/^\s*([$A-Z_a-z][$\w]*(?:\.[$A-Z_a-z][$\w]*)?)\s*=\s*(.+)$/s.exec(item);
    let value;
    if(match)try{value=JSON.parse(match[2]);}catch{}
    if(!match||value===undefined||value!==null&&typeof value==='object'||typeof value==='number'&&!Number.isFinite(value)||
      match[1].split('.').some(name=>['__proto__','prototype','constructor','undefined','NaN','Infinity','eval','arguments'].includes(name))){
      throw Error('Invalid setting '+label+'. Use NAME = value or OBJECT.NAME = value with a JSON scalar.');
    }
    let token;
    try{token=require('acorn').parse(match[1],{ecmaVersion:'latest',sourceType:'module'}).body[0]?.expression;}catch{}
    const root=token?.type==='MemberExpression'?token.object:token;
    if(root?.type!=='Identifier')throw Error('Invalid JavaScript compile constant name: '+match[1]+'.');
    if(Object.hasOwn(definitions,match[1]))throw Error('Duplicate JavaScript compile constant: '+match[1]+'.');
    definitions[match[1]]=value;
  }
  return definitions;
}
function readSettings(config){
  const validate=(k,value,d)=>{
    const valid=Array.isArray(d)?Array.isArray(value)&&value.every(x=>typeof x==='string'&&x.trim().length>0):plain(d)?plain(value):typeof value===typeof d;
    if(!valid)throw Error('Invalid setting crossminify.'+k+': expected '+(Array.isArray(d)?'a list of non-empty strings':plain(d)?'an object':typeof d)+'.');
    return value;
  };
  const get=(k,d)=>validate(k,config.get(k,d),d);
  const selection=(key,legacyKey)=>{
    const resolved=compatibleSetting(config,key,legacyKey,[]);
    return validate(resolved.key,resolved.value,[]);
  };
  // Validate all visible settings, including those belonging to disabled features.
  // This avoids silently carrying invalid configuration into a later build.
  for(const group of configuration)for(const [key,schema] of Object.entries(group.properties)){
    const setting=key.slice('crossminify.'.length);
    if(compatibilityKeys.has(setting))continue;
    const value=get(setting,schema.default);
    if(schema.enum&&!schema.enum.includes(value))throw Error('Invalid setting '+key+': expected one of '+schema.enum.join(', ')+'.');
  }
  const profile=get('profile','balanced');
  if(!['safe','balanced','advanced'].includes(profile))throw Error('Invalid optimization profile.');
  const advanced=profile==='advanced',safe=profile==='safe';
  const choice=(k,values)=>{const v=get(k,'profile');if(!values.includes(v))throw Error('Invalid setting: '+k);return v;};
  const cssLevel=choice('css.optimization',['profile','standard','advanced']);
  const jsLevel=choice('javascript.compression',['profile','standard','thorough']);
  const htmlComments=choice('html.comments',['profile','keep','remove']);
  const htmlQuotes=choice('html.attributeQuotes',['profile','keep','remove']);
  const deepCss=cssLevel==='profile'?advanced:cssLevel==='advanced';
  const deepJs=jsLevel==='profile'?advanced:jsLevel==='thorough';
  const baseCss={compatibility:'*,-properties.zeroUnits',rebase:false,inline:['none'],level:{1:{replaceZeroUnits:false,roundingPrecision:false,specialComments:'all'},2:deepCss?{skipProperties:['border'],removeUnusedAtRules:false,mergeSemantically:false}:false}};
  const baseJs={mangle:get('javascript.renameLocalVariables',true),compress:{passes:deepJs?3:1,unsafe:false,pure_getters:false,drop_console:get('javascript.removeConsole',false),collapse_vars:deepJs,reduce_vars:deepJs},format:{comments:'some',inline_script:true}};
  const baseHtml={collapseWhitespace:!safe,conservativeCollapse:true,collapseBooleanAttributes:!safe,removeComments:htmlComments==='profile'?!safe:htmlComments==='remove',removeAttributeQuotes:htmlQuotes==='profile'?advanced:htmlQuotes==='remove',removeEmptyElements:false,removeOptionalTags:false,includeAutoGeneratedTags:false,minifyCSS:true,minifyJS:true,minifyURLs:false};
  const css=merge(baseCss,get('advanced.css',{})),js=merge(baseJs,get('advanced.javascript',{})),html=merge(baseHtml,get('advanced.html',{}));
  // JSON engine options cannot override project integrity boundaries.
  css.rebase=false;css.inline=['none'];html.minifyURLs=false;
  if(js.output){js.format=merge(js.format||{},js.output);delete js.output;}
  if(typeof js.format?.quote_style==='string'){const n=['best','single','double','original'].indexOf(js.format.quote_style);if(n<0)throw Error('Invalid JavaScript quote style.');js.format.quote_style=n;}
  const cross={...get('options',{})};
  const contracts=configuration.find(g=>g.title==='Advanced').properties['crossminify.options'].properties;
  for(const [key,value] of Object.entries(cross)){
    const schema=contracts[key];if(!Object.hasOwn(contracts,key))throw Error('Unknown advanced contract: '+key);
    if(schema.type==='array'&&(!Array.isArray(value)||!value.every(v=>typeof v==='string'&&v.trim().length>0))||schema.type==='boolean'&&typeof value!=='boolean')throw Error('Invalid advanced contract: '+key);
  }
  for(const key of ['trustedPhpTemplates','dynamicAssetPaths'])if(cross[key]?.length)preserveMatcher(cross[key]);
  cross.keepIdentifiers=[...new Set([...(cross.keepIdentifiers||[]),...get('obfuscation.keepIdentifiers',[])])];
  const fileRenaming=get('obfuscation.fileRenaming',false),fileScope=get('obfuscation.fileRenamingScope','selected');if(!['selected','referenced'].includes(fileScope))throw Error('Invalid file renaming scope.');
  cross.fileRenamingEnabled=fileRenaming;
  cross.autoPrivateAssets=fileRenaming&&fileScope==='referenced';
  const selectedFiles=selection(selectedFilesKey,legacySelectedFilesKey);
  const selectedFolders=selection(selectedFoldersKey,legacySelectedFoldersKey);
  cross.privateDirectoryFamilies=fileRenaming?[...new Set([...(cross.privateDirectoryFamilies||[]),...selectedFolders])]:[];
  cross.privateAssets=fileRenaming?[...new Set([...(cross.privateAssets||[]),...selectedFiles])]:[];
  cross.additionalBinaryExtensions=normalizeBinaryExtensions(get('assets.additionalBinaryExtensions',[]));
  cross.assetTypes=Object.fromEntries(['images','fonts','video','audio','binary','code','data'].map(type=>[type,get('assets.rename'+type[0].toUpperCase()+type.slice(1),true)]));
  cross.enableIdentifiers=get('obfuscation.identifiers',true);
  cross.layout=get('obfuscation.layout','original');if(!['original','compact','flat'].includes(cross.layout))throw Error('Invalid project layout.');
  cross.preserve=get('exclusions.preserve',preserveDefaults);
  cross.skipMinify=get('exclusions.skipMinification',[]);
  cross.keepPaths=get('exclusions.keepPaths',[]);
  cross.omit=get('exclusions.omit',[]);
  const constants=compatibleSetting(config,compileConstantsKey,legacyCompileConstantsKey,compileConstantsDefault);
  const svg=compatibleSetting(config,svgKey,legacySvgKey,false);
  if(typeof svg.value!=='boolean')throw Error('Invalid setting crossminify.'+svg.key+'. Use true or false.');
  return {profile,css,js,html,cross,compileConstantsInherited:constants.inherited,
    compileConstants:compileConstants(constants.value,constants.key),enabled:{html:get('minification.html',true),php:get('minification.php',true),css:get('minification.css',true),javascript:get('minification.javascript',true),json:get('minification.json',true),svg:svg.value}};
}
module.exports={readSettings,preserveMatcher,preserveDefaults};
