"use strict";
const countKeys=Object.freeze([
 "verticalOverflowPx","leftClippedElements","rightClippedElements","topClippedElements","bottomClippedElements",
 "fixedOrStickyElements","horizontalScrollContainers","verticalScrollContainers","horizontalClipContainers","verticalClipContainers",
 "visibleLinks","visibleButtons","visibleInputs","visibleSelects","visibleTextareas",
 "smallTargets","untitledLinks","untitledButtons","unlabelledFields","untitledImages",
 "visibleHeadings","visibleMainLandmarks","visibleNavigationLandmarks","visibleForms","emptyHeadings",
 "headingLevelSkips","brokenImages","pendingImages","missingDocumentLanguage","sampleLimitReached",
]);
function normalizePreviewAudit(value){
 if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==countKeys.length)return null;
 const clean={};
 for(const key of countKeys){
  if(!Object.hasOwn(value,key))return null;
  const n=value[key],max=key==="verticalOverflowPx"?65535:key==="missingDocumentLanguage"||key==="sampleLimitReached"?1:600;
  if(!Number.isInteger(n)||n<0||n>max)return null;
  clean[key]=n;
 }
 return clean;
}
module.exports={countKeys,normalizePreviewAudit};