'use strict';
function summarizeFiles(entries){
  const total={files:0,sourceBytes:0,outputBytes:0,contentChanged:0,pathChanged:0,copiedUnchanged:0};
  const byType=Object.create(null);
  for(const entry of entries){
    const type=entry.type||'other',group=byType[type]||={files:0,sourceBytes:0,outputBytes:0,contentChanged:0,pathChanged:0,copiedUnchanged:0};
    for(const target of [total,group]){
      target.files++;target.sourceBytes+=entry.sourceBytes;target.outputBytes+=entry.outputBytes;
      if(entry.contentChanged)target.contentChanged++;if(entry.pathChanged)target.pathChanged++;
      if(!entry.contentChanged&&!entry.pathChanged)target.copiedUnchanged++;
    }
  }
  for(const target of [total,...Object.values(byType)]){target.savedBytes=target.sourceBytes-target.outputBytes;target.reductionPercent=target.sourceBytes?100*target.savedBytes/target.sourceBytes:0;}
  return {...total,byType};
}
function summaryLines(report){
  const s=report.summary;const n=v=>v.toLocaleString('en-US');
  const lines=[
    'Build summary',
    'Files exported: '+n(s.files),
    'Content changed: '+n(s.contentChanged)+' | Paths changed: '+n(s.pathChanged)+' | Copied unchanged: '+n(s.copiedUnchanged),
    'Size: '+n(s.sourceBytes)+' bytes to '+n(s.outputBytes)+' bytes ('+s.reductionPercent.toFixed(2)+'% reduction)',
    'Identifiers renamed: '+n(report.renamed)+' | Identifier candidates preserved: '+n(report.skipped.length),
    'File candidates preserved: '+n(Object.keys(report.skippedFiles).length),
    'Explicitly omitted: '+n(report.omitted.length)+' | Other excluded inputs: '+n(report.excluded.length),
    'Recognized static resource references: '+n(report.resourceDependencies.length),
    'Notes: '+n(report.notes.length),
    'Sizes are uncompressed and compare exported files only.',
    'Review preserved names, excluded inputs and notes before deploying. Static analysis does not prove complete behavioral equivalence.'
  ];
  return lines;
}
module.exports={summarizeFiles,summaryLines};
