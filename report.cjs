'use strict';
// This fixed set describes supported web text formats, not just files
// that happened to shrink. Disabled, preserved and unchanged files remain
// in the denominator so the metric cannot overstate optimization.
const webTextTypes=new Set(['html','htm','php','css','js','mjs','cjs','json','svg']);
const empty=()=>({files:0,sourceBytes:0,outputBytes:0,contentChanged:0,pathChanged:0,copiedUnchanged:0});
function summarizeFiles(entries){
  const total=empty(),webText=empty(),otherFiles=empty(),byType=Object.create(null);
  for(const entry of entries){
    const type=entry.type||'other',group=byType[type]||=empty();
    for(const target of [total,webTextTypes.has(type)?webText:otherFiles,group]){
      target.files++;target.sourceBytes+=entry.sourceBytes;target.outputBytes+=entry.outputBytes;
      if(entry.contentChanged)target.contentChanged++;if(entry.pathChanged)target.pathChanged++;
      if(!entry.contentChanged&&!entry.pathChanged)target.copiedUnchanged++;
    }
  }
  for(const target of [total,webText,otherFiles,...Object.values(byType)]){
    target.savedBytes=target.sourceBytes-target.outputBytes;
    target.reductionPercent=target.sourceBytes?100*target.savedBytes/target.sourceBytes:0;
  }
  return {...total,webText,otherFiles,byType};
}
const n=v=>v.toLocaleString('en-US');
function sizeChange(s,digits=1){
  if(!s.files)return 'no files';
  if(!s.sourceBytes)return s.outputBytes?'size increased from 0 bytes':'unchanged (0 bytes)';
  if(!s.savedBytes)return 'unchanged';
  const rounded=Math.abs(s.reductionPercent).toFixed(digits);
  const percent=Number(rounded)===0?'<'+(10**-digits).toFixed(digits):rounded;
  return percent+'% '+(s.savedBytes>0?'smaller':'larger');
}
function notificationText(report){
  const s=report.summary;
  return 'CrossMinify: '+n(s.files)+' files exported. Web text: '+sizeChange(s.webText)+' | Entire project: '+sizeChange(s)+'. Review the build before deployment.';
}
function summaryLines(report){
  const s=report.summary;
  const size=(label,g)=>label+': '+n(g.sourceBytes)+' to '+n(g.outputBytes)+' bytes ('+sizeChange(g,2)+', '+n(g.files)+' files)';
  const lines=[
    'Build summary',
    'Files exported: '+n(s.files),
    'Content changed: '+n(s.contentChanged)+' | Paths changed: '+n(s.pathChanged)+' | Copied unchanged: '+n(s.copiedUnchanged),
    '',
    'Size breakdown (uncompressed exported files)',
    size('Web text (HTML, PHP, CSS, JS, JSON, SVG)',s.webText),
    size('Other files (media, fonts, binary, metadata, etc.)',s.otherFiles),
    size('Entire project',s),
    ...Object.entries(s.byType).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([type,g])=>size('  '+type.toUpperCase(),g)),
    '',
    'Web text includes all exported files in supported minification formats, even when minification is disabled or no change is possible.',
    'Other resources are not re-encoded. Renaming a file does not reduce its content size.',
    'Identifiers renamed: '+n(report.renamed)+' | Identifier candidates preserved: '+n(report.skipped.length),
    'File candidates preserved: '+n(Object.keys(report.skippedFiles).length),
    'Explicitly omitted: '+n(report.omitted.length)+' | Other excluded inputs: '+n(report.excluded.length),
    'Recognized static resource references: '+n(report.resourceDependencies.length),
    'Notes: '+n(report.notes.length),
    'Review preserved names, excluded inputs and notes before deploying. Static analysis does not prove complete behavioral equivalence.'
  ];return lines;
}
module.exports={summarizeFiles,summaryLines,notificationText,sizeChange};
