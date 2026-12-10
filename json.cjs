'use strict';
// Validate the grammar without reserializing numbers, duplicate keys or escapes.
function minifyJSON(source){
  JSON.parse(source);
  return source.replace(/"(?:[^"\\]|\\[\s\S])*"|[ \t\r\n]+/g,token=>token[0]==='"'?token:'');
}
module.exports={minifyJSON};
