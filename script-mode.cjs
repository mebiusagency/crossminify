'use strict';
const acorn=require('acorn');
// Use module semantics only when the file is explicitly an ES module or
// cannot be parsed as a classic script but is valid module syntax.
function requiresModule(source){
  try{acorn.parse(source,{ecmaVersion:'latest',sourceType:'script',allowHashBang:true});return false;}
  catch{try{acorn.parse(source,{ecmaVersion:'latest',sourceType:'module',allowHashBang:true});return true;}catch{return false;}}
}
module.exports={requiresModule};
