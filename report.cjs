'use strict';
// This fixed set describes supported web text formats, not just files
// that happened to shrink. Disabled, preserved and unchanged files remain
// in the denominator so the metric cannot overstate optimization.
const webTextTypes=new Set(['html','htm','php','css','js','mjs','cjs','json','svg']);
const path=require('node:path').posix;
function describeFile(source,target,contentChanged,preserved=false){
  const renamed=path.basename(source)!==path.basename(target);
  const moved=path.dirname(source)!==path.dirname(target);
  const pathChanged=renamed||moved;
  const pathChange=renamed?(moved?'renamedAndMoved':'renamedOnly'):(moved?'movedOnly':'unchanged');
  return {contentChanged,pathChanged,pathChange,renamed,moved,preserved,
    outcome:preserved?'preserved':pathChanged||contentChanged?'transformed':'unchanged'};
}
const empty=()=>({files:0,sourceBytes:0,outputBytes:0,contentChanged:0,pathChanged:0,copiedUnchanged:0,
  renamedOnly:0,movedOnly:0,renamedAndMoved:0,transformed:0,preserved:0,unchanged:0});
function summarizeFiles(entries){
  const total=empty(),webText=empty(),otherFiles=empty(),byType=Object.create(null);
  for(const entry of entries){
    const type=entry.type||'other',group=byType[type]||=empty();
    for(const target of [total,webTextTypes.has(type)?webText:otherFiles,group]){
      target.files++;target.sourceBytes+=entry.sourceBytes;target.outputBytes+=entry.outputBytes;
      if(entry.contentChanged)target.contentChanged++;if(entry.pathChanged)target.pathChanged++;
      if(!entry.contentChanged&&!entry.pathChanged)target.copiedUnchanged++;
      if(entry.pathChange&&entry.pathChange!=='unchanged')target[entry.pathChange]++;
      if(entry.outcome)target[entry.outcome]++;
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
// Compact feedback, independent from the detailed diagnostic report.
const formatGroups=[['HTML',['html','htm']],['PHP',['php']],['CSS',['css']],['JS',['js','mjs','cjs']],['JSON',['json']],['SVG',['svg']]];
function percent(group,digits){
  if(!group.sourceBytes)return group.outputBytes?'n/a':(0).toFixed(digits)+'%';
  const reduction=100*(group.sourceBytes-group.outputBytes)/group.sourceBytes;
  const rounded=Math.abs(reduction).toFixed(digits);
  return (reduction<0?'-':'')+rounded+'%';
}
const successMessage='Successfully CrossMinified';
function successLines(report){
  const s=report.summary;
  const breakdown=formatGroups.flatMap(([label,types])=>{
    const groups=types.map(type=>s.byType[type]).filter(Boolean);
    if(!groups.length)return [];
    const group=groups.reduce((sum,g)=>({sourceBytes:sum.sourceBytes+g.sourceBytes,outputBytes:sum.outputBytes+g.outputBytes}),{sourceBytes:0,outputBytes:0});
    return [label+' '+percent(group,0)];
  });
  const minification=s.webText.files?percent(s.webText,1)+' minification':'No minifiable files';
  const disabled=(key)=>report.features?.[key]===false?' (disabled)':'';
  return [
    '✅ '+successMessage,
    '📉 '+minification+(breakdown.length?' ('+breakdown.join(', ')+')':''),
    '🔒 '+n(report.renamed??0)+(report.renamed===1?' identifier obfuscated':' identifiers obfuscated')+disabled('identifiers'),
    '🏷️ '+n(s.pathChanged)+(s.pathChanged===1?' file path changed':' file paths changed')+disabled('fileRenaming'),
    n(s.files)+(s.files===1?' file exported':' files exported')
  ];
}
function notificationText(){return successMessage+' ✓';}
function summaryLines(report){
  const s=report.summary;
  const issues=report.dependencyIssues||[];
  const size=(label,g)=>label+': '+n(g.sourceBytes)+' to '+n(g.outputBytes)+' bytes ('+sizeChange(g,2)+', '+n(g.files)+' files)';
  const lines=[
    'Build summary',
    'Files exported: '+n(s.files),
    'Transformed: '+n(s.transformed)+' | Preserved: '+n(s.preserved)+' | Other unchanged: '+n(s.unchanged),
    'Content changed: '+n(s.contentChanged)+' | Paths changed: '+n(s.pathChanged),
    'Path changes: '+n(s.renamedOnly)+' renamed only, '+n(s.movedOnly)+' moved only, '+n(s.renamedAndMoved)+' renamed and moved',
    '',
    'Size breakdown (uncompressed exported files)',
    size('Web text (HTML, PHP, CSS, JS, JSON, SVG)',s.webText),
    size('Other files (media, fonts, binary, metadata, etc.)',s.otherFiles),
    size('Entire project',s),
    ...Object.entries(s.byType).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([type,g])=>size('  '+type.toUpperCase(),g)),
    '',
    'Web text includes all exported files in supported minification formats, even when minification is disabled or no change is possible.',
    'Other resources are not re-encoded. Renaming a file does not reduce its content size.',
    'Identifiers obfuscated: '+n(report.renamed)+' | Identifier candidates preserved: '+n(report.skipped.length),
    'Global identifier candidates preserved: '+n(report.globalIdentifiersPreserved?.length||0),
    'File candidates preserved: '+n(Object.keys(report.skippedFiles).length),
    'Explicitly omitted: '+n(report.omitted.length)+' | Other excluded inputs: '+n(report.excluded.length),
    'Recognized resource dependencies: '+n(report.resourceDependencies.length),
    'Dependency diagnostics: '+n(issues.filter(issue=>issue.origin==='source').length)+' in source | '+n(issues.filter(issue=>issue.origin==='build').length)+' prevented during export',
    'Signature collisions resolved: '+n(report.signatureCollisions?.length||0),
    'Notes: '+n(report.notes.length),
    'Review preserved names, excluded inputs and notes before deploying. Static analysis does not prove complete behavioral equivalence.'
  ];return lines;
}
module.exports={describeFile,summarizeFiles,summaryLines,successLines,notificationText,sizeChange};
