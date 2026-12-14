'use strict';

const declarations=[
  ['--responsive-span',[
    'min(',
    '    calc(100vw - 28px),',
    '    calc((100lvh - var(--frame-offset)) * var(--density)),',
    '    960px',
    ')'
  ].join('\n'),'min(calc(100vw - 28px),calc((100lvh - var(--frame-offset)) * var(--density)),960px)'],
  ['--inset',[
    'clamp(',
    '    0px,',
    '    calc((var(--step, max(3.125px, 2px)) + var(--offset, var(--backup,',
    '      0.000123456789px',
    '    ))) / 2),',
    '    14px',
    ')'
  ].join('\n'),'clamp(0px,calc((var(--step, max(3.125px,2px)) + var(--offset, var(--backup, 0.000123456789px ))) / 2),14px)'],
  ['--gutter',[
    'max(',
    '    (3.125px*2),',
    '    calc(0px + 1.12500001px)',
    ')'
  ].join('\n'),'max((3.125px*2),calc(0px + 1.12500001px))']
];
const multiline=declarations.map(([name,value])=>name+':'+value+';').join('\n');
const usage='width:var(--responsive-span);padding-left:var(--inset);margin-left:var(--gutter);'+
  'height:24px;background:oklch(0.5123456 0.09123456 230.12345 / .987654321);';
const defaults=':root{--frame-offset:14.125px;--density:.81250001}';
const stylesheet=':root {\n  --frame-offset: 14.125px;\n  --density: .81250001;\n}\n'+
  '.external {\n'+multiline+'\n'+usage+'\n}\n';
const markup='<!doctype html><html><head><link rel="stylesheet" href="/layout.css"><style>'+
  defaults+'.embedded{\n'+multiline+'\n'+usage+'}</style></head><body>'+
  '<div class="external"></div><div class="embedded"></div>'+
  '<div style="'+multiline+'\n'+usage+'"></div></body></html>';

module.exports={declarations,stylesheet,markup};
