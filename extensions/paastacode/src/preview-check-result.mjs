import auditShape from "./preview-audit-shape.cjs";
const {normalizePreviewAudit}=auditShape;
const failure=new Set(["preview-check-no-preview","preview-check-unavailable","preview-check-desktop-required","preview-check-denied","preview-check-cancelled","preview-check-timeout","preview-check-busy"]);
const count=(n,max,min=0)=>Number.isInteger(n)&&n>=min&&n<=max;
export function normalizePreviewCheckResult(value){
  const unknown={code:"preview-check-unavailable"};
  if(!value||typeof value!=="object"||Array.isArray(value))return unknown;
  const attempts=count(value.attempts,5,1)?{attempts:value.attempts}:{};
  if(failure.has(value.code))return {code:value.code,...attempts};
  const {viewport,horizontalOverflowPx,visibleElements,visibleControls,titled}=value;
  if(value.code!=="preview-check-ok"||!count(viewport?.width,16384,1)||!count(viewport?.height,16384,1)||
    !count(horizontalOverflowPx,65535)||!count(visibleElements,600)||!count(visibleControls,visibleElements)||typeof titled!=="boolean")return unknown;
  const audit=normalizePreviewAudit(value.audit);
  return {code:value.code,...attempts,viewport:{width:viewport.width,height:viewport.height},horizontalOverflowPx,visibleElements,visibleControls,titled,...(audit&&{audit})};
}
