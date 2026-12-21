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
async function entryBytes(archive,entry){
  assert(entry.uncompressedSize<=1024*1024,'Oversized package file: '+entry.fileName);
  const stream=await promisify(archive.openReadStream.bind(archive))(entry);
  const chunks=[];
  for await(const chunk of stream)chunks.push(chunk);
  return Buffer.concat(chunks);
}
async function entryText(archive,entry){
  return (await entryBytes(archive,entry)).toString('utf8');
}
async function verify(file,target,mode){
  assert(mode===undefined||mode==='--release','Unrecognized VSIX check mode');
  assert.equal(extension.license,'SEE LICENSE IN LICENSE');
  assert.equal(packages[''].license,extension.license);
  assert.equal(extension.pricing,'Free');
  assert.match(extension.description,/Free for personal and commercial use\./);
  if(mode==='--release'){
    assert.match(extension.crossminifyRevision,/^[0-9a-f]{40}$/);
  }
  const releaseLicense=licenseText(await readFile(join(__dirname,'..','LICENSE'),'utf8'));
  const icon=await readFile(join(__dirname,'..',extension.icon));
  assert(releaseLicense.trim(),'Distribution license is empty');
  assert.match(releaseLicense,/Personal, educational, non-profit and professional use are all free,/);
  assert.match(releaseLicense,/Les usages personnels, éducatifs, à but non lucratif et professionnels\nsont gratuits/);
  assert.match(releaseLicense,/Separate written authorization is required to embed or integrate/);
  assert.match(releaseLicense,/Une autorisation écrite distincte est nécessaire/);
  assert.doesNotMatch(releaseLicense,/€50,000|EUR 50,000|50 000 euros/);
  const iconPath='extension/'+extension.icon;
  const licensePath='extension/LICENSE.txt';
  const archive=await openZip(file,{lazyEntries:true,strictFileNames:true});
  const names=new Set(),manifests=new Set(),licenses=new Set();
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
          const identities=[],assets=[],properties=new Map(),fields=new Map();
          let field;
          const parser=new SaxesParser();
          parser.on('doctype',()=>{throw Error('Unexpected DTD in VSIX manifest');});
          parser.on('opentag',tag=>{
            if(tag.name==='Identity')identities.push(tag.attributes);
            if(tag.name==='Asset')assets.push(tag.attributes);
            if(tag.name==='Property'){
              const {Id,Value}=tag.attributes;
              assert(!properties.has(Id),'Duplicate VSIX property: '+Id);
              properties.set(Id,Value);
            }
            if(['Description','License','Icon'].includes(tag.name)){
              field=tag.name;
              assert(!fields.has(field),'Duplicate VSIX field: '+field);
              fields.set(field,'');
            }
          });
          parser.on('text',value=>{
            if(field)fields.set(field,fields.get(field)+value);
          });
          parser.on('closetag',tag=>{
            if(tag.name===field)field=undefined;
          });
          parser.write(await entryText(archive,entry)).close();
          assert.equal(identities.length,1,'VSIX must declare one extension identity');
          const identity=identities[0];
          assert.equal(identity.Id,extension.name);
          assert.equal(identity.Publisher,extension.publisher);
          assert.equal(identity.Version,extension.version);
          if(target)assert.equal(identity.TargetPlatform,target);
          assert.equal(fields.get('Description'),extension.description);
          assert.equal(fields.get('License'),licensePath);
          assert.equal(fields.get('Icon'),iconPath);
          assert.equal(properties.get('Microsoft.VisualStudio.Services.Content.Pricing'),extension.pricing);
          assert.equal(properties.get('Microsoft.VisualStudio.Code.SponsorLink'),extension.sponsor.url);
          assert.equal(properties.get('Microsoft.VisualStudio.Services.Links.Support'),extension.bugs.url);
          assert.equal(properties.get('Microsoft.VisualStudio.Services.Links.Learn'),extension.homepage);
          for(const [type,assetPath] of [
            ['Microsoft.VisualStudio.Code.Manifest','extension/package.json'],
            ['Microsoft.VisualStudio.Services.Content.Details','extension/readme.md'],
            ['Microsoft.VisualStudio.Services.Content.Changelog','extension/changelog.md'],
            ['Microsoft.VisualStudio.Services.Content.License',licensePath],
            ['Microsoft.VisualStudio.Services.Icons.Default',iconPath]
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
          for(const field of ['description','pricing','sponsor','icon','categories','keywords','repository','homepage','bugs']){
            assert.deepEqual(actual[field],extension[field],'Wrong packaged field: '+field);
          }
          assert.deepEqual(actual.dependencies,expected.dependencies);
          const revision=extension.crossminifyRevision;
          if(revision){
            assert.match(revision,/^[0-9a-f]{40}$/);
            assert.equal(actual.crossminifyRevision,revision);
          }
        }else if(name==='extension/readme.md'){
          const readme=await entryText(archive,entry),notice=readme.split('## 📖 Table of contents')[0];
          const licenseLink=/\[Read the complete license\]\((?:LICENSE|https:\/\/github\.com\/mebiusagency\/crossminify\/blob\/[^\s)]+\/LICENSE)\)\./;
          const licenseSection=readme.split('## 📄 License')[1]||'';
          assert.doesNotMatch(notice,/Free for personal and commercial use\./);
          assert.doesNotMatch(notice,licenseLink);
          assert.match(licenseSection,/Personal and commercial use is free for everyone/);
          assert(licenseSection.includes('| Use, sale and distribution of your generated websites and files | Free |'));
          assert.match(licenseSection,/Redistribution or reuse of the CrossMinify engine/);
          assert.match(licenseSection,/^\| Redistribution or reuse of the CrossMinify engine,.*\| Written authorization required \|$/m);
          assert.match(licenseSection,licenseLink);
          assert.doesNotMatch(readme,/€50,000|EUR 50,000/);
        }else if(distributionLicenses.includes(name)){
          assert.equal(entry.fileName,licensePath);
          assert.equal(licenseText(await entryText(archive,entry)),releaseLicense);
        }else if(name===iconPath){
          assert.deepEqual(await entryBytes(archive,entry),icon,'Wrong packaged icon');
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
  assert(names.has(licensePath.toLowerCase()),'VSIX must include the distribution license');
  for(const name of required)assert(names.has(name),'Missing extension file: '+name);
  for(const [name,dependency] of dependencies)if(!dependency.optional){
    assert(manifests.has(name),'Missing production dependency: '+name);
  }
  for(const name of manifests)assert(licenses.has(name),'Missing production dependency notice: '+name);
  console.log('Verified license, icon, listing metadata, '+names.size+' VSIX entries and '+manifests.size+' locked production package versions and notices.');
}

verify(...process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=1;});
