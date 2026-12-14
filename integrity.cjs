'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
async function inspect(file,root){
  const st=await fs.lstat(file,{bigint:true});
  if(!st.isFile()||st.isSymbolicLink())throw Error('Source is no longer a regular file: '+path.relative(root,file));
  const real=await fs.realpath(file),rel=path.relative(root,real);
  if(!rel||rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel))throw Error('Source path escaped the source directory: '+file);
  return {size:st.size,mtime:st.mtimeNs,ctime:st.ctimeNs,dev:st.dev,ino:st.ino};
}
const sameIdentity=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size;
const sameTimes=(a,b)=>a.mtime===b.mtime&&a.ctime===b.ctime;
const changed=(file,root,reason)=>Error(path.relative(root,file)+': Source changed during build ('+reason+'); rerun the command.');
function createDigest(){
  const buffer=Buffer.allocUnsafe(128*1024);
  return async function(file){
    const hash=crypto.createHash('sha256'),input=await fs.open(file,'r');
    try{
      for(;;){
        const {bytesRead}=await input.read(buffer,0,buffer.length,null);
        if(!bytesRead)return hash.digest('hex');
        hash.update(buffer.subarray(0,bytesRead));
      }
    }finally{await input.close();}
  };
}
const digest=file=>createDigest()(file);
async function stableSnapshot(file,root,before,checksum){
  const sha256=await checksum(file),after=await inspect(file,root);
  if(!sameIdentity(before,after))throw changed(file,root,'file identity or size');
  if(sameTimes(before,after))return {...after,sha256};
  // Metadata can change independently of content. Accept one stable repeat
  // with the same digest, rather than dating the first read with newer metadata.
  const confirmed=await checksum(file),settled=await inspect(file,root);
  if(!sameIdentity(after,settled)||!sameTimes(after,settled)||confirmed!==sha256){
    throw changed(file,root,'unstable source read');
  }
  return {...settled,sha256};
}
async function snapshot(file,root,checksum=digest){
  return stableSnapshot(file,root,await inspect(file,root),checksum);
}
async function verifySnapshot(file,root,before,{full=true,checksum=digest}={}){
  const now=await inspect(file,root);
  if(!sameIdentity(before,now))throw changed(file,root,'file identity or size');
  // Timestamps can change without content changes (filesystem, sync, metadata
  // updates). They are a fast-path hint, not proof of a modified source.
  if(!full&&sameTimes(before,now))return;
  const after=await stableSnapshot(file,root,now,checksum);
  if(before.sha256!==after.sha256)throw changed(file,root,'SHA-256 content mismatch');
  // Refresh only the timestamp hint. The original content hash and identity
  // remain immutable for the entire build.
  before.mtime=after.mtime;before.ctime=after.ctime;
}
module.exports={snapshot,verifySnapshot,digest,createDigest};
