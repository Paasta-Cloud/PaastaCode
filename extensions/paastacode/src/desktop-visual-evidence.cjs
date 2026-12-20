"use strict";

const roleNames=new Set(["h1","h2","h3","button","a","header","main","nav","footer","aside","section","div"]);
const sampleLimit=9216;
const int=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
const dim=v=>int(v,1,16000);
const percent=v=>int(v,0,100);

// Electron NativeImage bitmaps on our little-endian desktop targets are BGRA.
// Report only aggregate measurements; retain no pixels or encoded image bytes.
function analyzeBitmap(bitmap,{width,height}){
  if(!Buffer.isBuffer(bitmap)||!dim(width)||!dim(height)||width*height>sampleLimit||bitmap.length!==width*height*4)
    throw Error("Invalid viewport sample.");
  const histogram=new Map(),brightness=Array(9).fill(0),deltas=Array(9).fill(0),counts=Array(9).fill(0);
  const buckets=new Uint16Array(width*height);
  const luma=new Uint8Array(width*height);
  let dark=0,light=0,transparent=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x,o=i*4;
    const b=bitmap[o],g=bitmap[o+1],r=bitmap[o+2],a=bitmap[o+3];
    if(a<200)transparent++;
    const key=(r>>4)<<8|(g>>4)<<4|(b>>4);
    buckets[i]=key;histogram.set(key,(histogram.get(key)||0)+1);
    const l=luma[i]=Math.round(.2126*r+.7152*g+.0722*b);
    const zone=Math.floor(y*3/height)*3+Math.floor(x*3/width);
    brightness[zone]+=l;counts[zone]++;
    if((x&&Math.abs(l-luma[i-1])>=24)||(y&&Math.abs(l-luma[i-width])>=24))deltas[zone]++;
    if(l<24)dark++;if(l>=232)light++;
  }
  let dominant=-1,biggest=0;
  for(const [color,count] of histogram)if(count>biggest){dominant=color;biggest=count;}
  const total=width*height,p=x=>Math.round(x/total*100),r=dominant>>8,g=(dominant>>4)&15,b=dominant&15;
  return {sample:{width,height},dominantColorApprox:[(r<<4)+8,(g<<4)+8,(b<<4)+8],
    dominantColorPct:p(biggest),darkPct:p(dark),lightPct:p(light),transparentPct:p(transparent),
    likelyUniform:p(biggest)>=98,mostlyDark:p(dark)>=95,
    regions:counts.map((count,i)=>({meanLuminancePct:count?Math.round(brightness[i]/count/255*100):0,
      edgeDensityPct:count?Math.round(deltas[i]/count*100):0}))};
}
function nativePixelReport(shot){
  const {width,height}=shot.getSize();
  if(!dim(width)||!dim(height))throw Error("Invalid viewport size.");
  const scale=Math.min(1,96/width,96/height);
  const resized=shot.resize({width:Math.max(1,Math.floor(width*scale)),height:Math.max(1,Math.floor(height*scale)),quality:"good"});
  const sample=resized.getSize();
  const bitmap=resized.toBitmap({scaleFactor:1});
  return analyzeBitmap(bitmap,sample);
}
function label(value){
  if(typeof value!=="string")return "";
  const safe=value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g," ").replace(/\s+/g," ").trim().slice(0,100);
  return /@|[0-9\u06f0-\u06f9\u0660-\u0669]{5,}|:\/\/|data:|base64/i.test(safe)?"":safe;
}
function geometry(o){
  if(!o||!roleNames.has(o.role)||!int(o.x,-32000,32000)||!int(o.y,-32000,32000)||!dim(o.width)||!dim(o.height))return null;
  return {role:o.role,x:o.x,y:o.y,width:o.width,height:o.height};
}
function validateVisualEvidence(input){
  const pixels=input?.pixels,layout=input?.layout,viewport=layout?.viewport,sample=pixels?.sample,regions=pixels?.regions,c=pixels?.dominantColorApprox;
  if(!dim(viewport?.width)||!dim(viewport?.height)||!int(layout.horizontalOverflowPx,0,100000000)||
    !int(sample?.width,1,96)||!int(sample?.height,1,96)||!Array.isArray(c)||c.length!==3||!c.every(v=>int(v,0,255))||
    ![pixels.dominantColorPct,pixels.darkPct,pixels.lightPct,pixels.transparentPct].every(percent)||!Array.isArray(regions)||regions.length!==9||
    !regions.every(r=>percent(r?.meanLuminancePct)&&percent(r?.edgeDensityPct)))return null;
  const slice=(rows,n)=>Array.isArray(rows)?rows.slice(0,n):[];
  return {pixels:{sample:{width:sample.width,height:sample.height},dominantColorApprox:c.slice(),dominantColorPct:pixels.dominantColorPct,
    darkPct:pixels.darkPct,lightPct:pixels.lightPct,transparentPct:pixels.transparentPct,likelyUniform:pixels.dominantColorPct>=98,
    mostlyDark:pixels.darkPct>=95,regions:regions.map(r=>({meanLuminancePct:r.meanLuminancePct,edgeDensityPct:r.edgeDensityPct}))},
    layout:{viewport:{width:viewport.width,height:viewport.height},horizontalOverflowPx:layout.horizontalOverflowPx,
      controls:slice(layout.controls,16).flatMap(o=>{const g=geometry(o),l=label(o?.label);return g&&l?[{...g,label:l}]:[];}),
      offscreenElements:slice(layout.offscreenElements,12).flatMap(o=>geometry(o)||[]),
      lowContrastSamples:slice(layout.lowContrastSamples,10).flatMap(o=>{const g=geometry(o);return g&&int(o.ratioTimes100,100,2099)?[{...g,ratioTimes100:o.ratioTimes100}]:[];})}};
}
module.exports={analyzeBitmap,nativePixelReport,validateVisualEvidence,label};
