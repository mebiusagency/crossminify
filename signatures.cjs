'use strict';

const {hash}=require('node:crypto');
const path=require('node:path').posix;
const alphabet='0123456789abcdefghijklmnopqrstuvwxyz';
const portable=/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;
const normalize=relative=>path.normalize(relative.replaceAll('\\','/'));

function signatureBytes(relative,block){
  const key=normalize(relative)+(block?'\0'+block:'');
  let result='';
  // 252 is the largest multiple of 36 below 256. Rejecting the remaining
  // bytes gives each character the same probability.
  for(const byte of hash('sha256',key,'buffer'))if(byte<252)result+=alphabet[byte%36];
  return result;
}

function signatureAllocator(occupied){
  const owners=new Map(),collisions=[];
  function allocate(source,kind,destinations,accept=()=>true,unavailable=()=>false){
    let digits='',block=0;
    const conflicts=[];
    let rejected=0;
    for(let length=4;length<=64;length++){
      while(digits.length<length)digits+=signatureBytes(source,block++);
      const signature=digits.slice(0,length),paths=destinations(signature);
      if(!accept(paths)){
        // A filename predicate may accidentally match the short digest.
        // Try its next character before abandoning that relocation.
        if(++rejected>2)return null;
        continue;
      }
      const prior=owners.get(signature);
      const conflict=paths.find(file=>portable.test(path.basename(file))||
        occupied.has(file.toLowerCase())||unavailable(file));
      if(prior||conflict){
        conflicts.push({signature,...(prior?{source:prior}:{path:conflict,
          reason:portable.test(path.basename(conflict))?'reserved-device-name':'occupied-path'})});
        continue;
      }
      owners.set(signature,source);
      for(const file of paths)occupied.add(file.toLowerCase());
      if(conflicts.length)collisions.push({source,kind,signature,destinations:paths,conflicts});
      return paths;
    }
    return null;
  }
  return {allocate,collisions};
}

module.exports={signatureAllocator};
