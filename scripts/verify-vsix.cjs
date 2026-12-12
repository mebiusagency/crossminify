'use strict';
const {createRequire}=require('node:module');
const {promisify}=require('node:util');
const assert=require('node:assert/strict');
// VSCE already uses this ZIP reader. The development lock pins its version.
const zipReader=createRequire(require.resolve('@vscode/vsce/package.json'))('yauzl');
const openZip=promisify(zipReader.open);
const {packages}=require('../package-lock.json');
const dependencies=new Map(Object.entries(packages)
  .filter(([name,pkg])=>name.startsWith('node_modules/')&&!pkg.dev)
  .map(([name,pkg])=>['extension/'+name,pkg]));
const projectFiles=[
  'extension.vsixmanifest','[content_types].xml','extension/analysis.cjs','extension/assets.cjs',
  'extension/build.cjs','extension/changelog.md','extension/css-fidelity.cjs','extension/css-math.cjs',
  'extension/engines.cjs','extension/extension.cjs','extension/flow.cjs','extension/icon.png',
  'extension/integrity.cjs','extension/json.cjs','extension/markup.cjs','extension/package.json',
  'extension/php.cjs','extension/readme.md','extension/rename.cjs','extension/report.cjs',
  'extension/script-mode.cjs','extension/settings.cjs','extension/static-paths.cjs','extension/svg.cjs'
];
const allowed=new Set([...projectFiles,'extension/license','extension/license.md','extension/third-party-notices.md']);
const required=new Set(projectFiles);

function packageRoot(file){
  if(!file.startsWith('extension/node_modules/'))return null;
  const packagePath=file.slice(0,file.lastIndexOf('/node_modules/')+'/node_modules/'.length);
  const segments=file.slice(packagePath.length).split('/');
  return packagePath+segments.slice(0,segments[0].startsWith('@')?2:1).join('/');
}
async function manifest(archive,entry){
  assert(entry.uncompressedSize<=1024*1024,'Oversized package manifest');
  const stream=await promisify(archive.openReadStream.bind(archive))(entry);
  const chunks=[];
  for await(const chunk of stream)chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
async function verify(file){
  const archive=await openZip(file,{lazyEntries:true,strictFileNames:true});
  const names=new Set(),manifests=new Set();
  await new Promise((resolve,reject)=>{
    archive.on('error',reject);
    archive.on('end',resolve);
    archive.on('entry',entry=>{
      async function inspect(){
        const name=entry.fileName.toLowerCase(),root=packageRoot(entry.fileName);
        assert(!names.has(name),'Duplicate package entry: '+entry.fileName);
        names.add(name);
        assert(allowed.has(name)||dependencies.has(root),'Unexpected package entry: '+entry.fileName);
        assert.notEqual((entry.externalFileAttributes>>>16)&0o170000,0o120000,'Symlink package entry: '+entry.fileName);
        if(name==='extension/package.json'){
          const actual=await manifest(archive,entry),expected=packages[''];
          assert.equal(actual.name,expected.name);
          assert.equal(actual.version,expected.version);
          assert.deepEqual(actual.dependencies,expected.dependencies);
          const revision=require('../package.json').crossminifyRevision;
          if(revision){
            assert.match(revision,/^[0-9a-f]{40}$/);
            assert.equal(actual.crossminifyRevision,revision);
          }
        }else if(root&&entry.fileName===root+'/package.json'){
          assert.equal((await manifest(archive,entry)).version,dependencies.get(root).version,'Locked version mismatch: '+root);
          manifests.add(root);
        }
      }
      inspect().then(()=>archive.readEntry(),error=>{archive.close();reject(error);});
    });
    archive.readEntry();
  });
  for(const name of required)assert(names.has(name),'Missing extension file: '+name);
  for(const [name,dependency] of dependencies)if(!dependency.optional){
    assert(manifests.has(name),'Missing production dependency: '+name);
  }
  console.log('Verified '+names.size+' VSIX entries and '+manifests.size+' locked production package versions.');
}

verify(process.argv[2]).catch(error=>{console.error(error.message);process.exitCode=1;});
