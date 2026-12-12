'use strict';
const {createRequire}=require('node:module');
const {promisify}=require('node:util');
const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {SaxesParser}=require('saxes');
// VSCE already uses this ZIP reader. The development lock pins its version.
const zipReader=createRequire(require.resolve('@vscode/vsce/package.json'))('yauzl');
const openZip=promisify(zipReader.open);
const {packages}=require('../package-lock.json');
const extension=require('../package.json');
const dependencies=new Map(Object.entries(packages)
  .filter(([name,pkg])=>name.startsWith('node_modules/')&&!pkg.dev)
  .map(([name,pkg])=>['extension/'+name,pkg]));
const {extensionFiles,licenseFiles}=require('./vsix-files.cjs');
const projectFiles=['extension.vsixmanifest','[content_types].xml',...extensionFiles.map(name=>'extension/'+name)];
const distributionLicenses=licenseFiles.map(name=>'extension/'+name);
const allowed=new Set([...projectFiles,...distributionLicenses]);
const required=new Set(projectFiles);
const licenseText=text=>text.replace(/\r\n/g,'\n');

function packageRoot(file){
  if(!file.startsWith('extension/node_modules/'))return null;
  const packagePath=file.slice(0,file.lastIndexOf('/node_modules/')+'/node_modules/'.length);
  const segments=file.slice(packagePath.length).split('/');
  return packagePath+segments.slice(0,segments[0].startsWith('@')?2:1).join('/');
}
async function entryText(archive,entry){
  assert(entry.uncompressedSize<=1024*1024,'Oversized package metadata: '+entry.fileName);
  const stream=await promisify(archive.openReadStream.bind(archive))(entry);
  const chunks=[];
  for await(const chunk of stream)chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}
async function verify(file,target,mode){
  let releaseLicense;
  if(mode==='--release'){
    assert(extension.license&&extension.license!=='UNLICENSED','Distribution license has not been set');
    assert.match(extension.crossminifyRevision,/^[0-9a-f]{40}$/);
    releaseLicense=licenseText(await readFile(join(__dirname,'..','LICENSE'),'utf8'));
    assert(releaseLicense.trim(),'Distribution license is empty');
  }else assert.equal(mode,undefined,'Unrecognized VSIX check mode');
  const archive=await openZip(file,{lazyEntries:true,strictFileNames:true});
  const names=new Set(),manifests=new Set(),licenses=new Set();let matchedReleaseLicense=false;
  await new Promise((resolve,reject)=>{
    archive.on('error',reject);
    archive.on('end',resolve);
    archive.on('entry',entry=>{
      async function inspect(){
        const name=entry.fileName.toLowerCase(),root=packageRoot(entry.fileName);
        assert(!names.has(name),'Duplicate package entry: '+entry.fileName);
        names.add(name);
        assert(allowed.has(name)||dependencies.has(root),'Unexpected package entry: '+entry.fileName);
        assert(!root?.startsWith('extension/node_modules/lightningcss-'),'Unused native CSS package: '+entry.fileName);
        assert.notEqual((entry.externalFileAttributes>>>16)&0o170000,0o120000,'Symlink package entry: '+entry.fileName);
        if(name==='extension.vsixmanifest'){
          const identities=[],assets=[];
          const parser=new SaxesParser();
          parser.on('doctype',()=>{throw Error('Unexpected DTD in VSIX manifest');});
          parser.on('opentag',tag=>{
            if(tag.name==='Identity')identities.push(tag.attributes);
            if(tag.name==='Asset')assets.push(tag.attributes);
          });
          parser.write(await entryText(archive,entry)).close();
          assert.equal(identities.length,1,'VSIX must declare one extension identity');
          const identity=identities[0];
          assert.equal(identity.Id,extension.name);
          assert.equal(identity.Publisher,extension.publisher);
          assert.equal(identity.Version,extension.version);
          if(target)assert.equal(identity.TargetPlatform,target);
          for(const [type,assetPath] of [
            ['Microsoft.VisualStudio.Code.Manifest','extension/package.json'],
            ['Microsoft.VisualStudio.Services.Content.Details','extension/readme.md'],
            ['Microsoft.VisualStudio.Services.Content.Changelog','extension/changelog.md']
          ]){
            const matching=assets.filter(asset=>asset.Type===type);
            assert.equal(matching.length,1,'Missing or ambiguous VSIX asset: '+type);
            assert.equal(matching[0].Path,assetPath);
            assert.equal(matching[0].Addressable,'true');
          }
        }else if(name==='extension/package.json'){
          const actual=JSON.parse(await entryText(archive,entry)),expected=packages[''];
          assert.equal(actual.name,expected.name);
          assert.equal(actual.version,expected.version);
          assert.equal(actual.publisher,extension.publisher);
          assert.deepEqual(actual.author,extension.author);
          assert.equal(actual.license,extension.license);
          assert.deepEqual(actual.dependencies,expected.dependencies);
          const revision=extension.crossminifyRevision;
          if(revision){
            assert.match(revision,/^[0-9a-f]{40}$/);
            assert.equal(actual.crossminifyRevision,revision);
          }
        }else if(releaseLicense&&distributionLicenses.includes(name)){
          matchedReleaseLicense||=licenseText(await entryText(archive,entry))===releaseLicense;
        }else if(name==='extension/third-party-notices.md'){
          const notices=await entryText(archive,entry);
          assert.match(notices,/The ISC License\s+Copyright \(c\) Contributors/);
          assert.match(notices,/The ISC License\s+Copyright \(c\) Isaac Z\. Schlueter and Contributors/);
          licenses.add('extension/node_modules/saxes');
        }else if(root){
          const relative=entry.fileName.slice(root.length+1);
          if(relative==='package.json'){
            assert.equal(JSON.parse(await entryText(archive,entry)).version,dependencies.get(root).version,'Locked version mismatch: '+root);
            manifests.add(root);
          }else if(/^(?:licen[cs]e|copying|notice)(?:[._-][^/]+)?$/i.test(relative)&&entry.uncompressedSize){
            licenses.add(root);
          }else if(root==='extension/node_modules/esrecurse'&&/^readme\.md$/i.test(relative)){
            assert((await entryText(archive,entry)).includes('Redistribution and use in source and binary forms'),
              'Missing BSD-2-Clause notice in '+entry.fileName);
            licenses.add(root);
          }
        }
      }
      inspect().then(()=>archive.readEntry(),error=>{archive.close();reject(error);});
    });
    archive.readEntry();
  });
  if(releaseLicense)assert(matchedReleaseLicense,'VSIX must include the approved distribution license');
  for(const name of required)assert(names.has(name),'Missing extension file: '+name);
  for(const [name,dependency] of dependencies)if(!dependency.optional){
    assert(manifests.has(name),'Missing production dependency: '+name);
  }
  for(const name of manifests)assert(licenses.has(name),'Missing production dependency notice: '+name);
  console.log('Verified '+names.size+' VSIX entries and '+manifests.size+' locked production package versions and notices.');
}

verify(...process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=1;});
