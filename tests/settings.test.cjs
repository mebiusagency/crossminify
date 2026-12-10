'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {readSettings,preserveMatcher}=require('../settings.cjs');
const config=o=>({get:(k,d)=>Object.hasOwn(o,k)?o[k]:d});
test('native defaults are safe and independent of external settings',()=>{const s=readSettings(config({}));assert.equal(s.profile,'balanced');assert.equal(s.css.rebase,false);assert.deepEqual(s.css.inline,['none']);assert.equal(s.js.compress.unsafe,false);assert.equal(s.cross.enableIdentifiers,true);assert.deepEqual(s.cross.privateAssets,[]);});
test('advanced profile and overrides are resolved without changing project invariants',()=>{const s=readSettings(config({profile:'advanced','advanced.css':{rebase:true,inline:['all']},'advanced.javascript':{format:{quote_style:'best'}},'obfuscation.fileRenaming':true,'obfuscation.privateAssets':['images/logo.svg']}));assert.equal(s.js.compress.passes,3);assert.equal(s.js.format.quote_style,0);assert.equal(s.css.rebase,false);assert.deepEqual(s.cross.privateAssets,['images/logo.svg']);});
test('root-relative glob patterns work across platforms',()=>{const m=preserveMatcher(['**/*.min.js','assets/**','index.html']);for(const p of ['app.min.js','a\\app.min.js','assets/x.png','index.html'])assert(m(p),p);assert(!m('index.css'));assert.throws(()=>preserveMatcher(['../secret']),/Invalid/);});
