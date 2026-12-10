'use strict';
const fs=require('node:fs/promises'),{createReadStream}=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
async function snapshot(file,root){
  const st=await fs.lstat(file,{bigint:true});
  if(!st.isFile()||st.isSymbolicLink())throw Error('Source is no longer a regular file: '+path.relative(root,file));
  const real=await fs.realpath(file),rel=path.relative(root,real);
  if(!rel||rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel))throw Error('Source path escaped the source directory: '+file);
  return {size:st.size,mtime:st.mtimeNs,ctime:st.ctimeNs,dev:st.dev,ino:st.ino};
}
async function verifySnapshot(file,root,before){
  const now=await snapshot(file,root);
  if(Object.keys(before).some(k=>before[k]!==now[k]))throw Error(path.relative(root,file)+': Source changed during build; rerun the command.');
}
async function digest(file){const hash=crypto.createHash('sha256');for await(const chunk of createReadStream(file))hash.update(chunk);return hash.digest('hex');}
module.exports={snapshot,verifySnapshot,digest};
