"use client";import{c as J,d as Be,e as ye}from"./chunk-YYJDKSLU.js";var M=J(Be(),1);var E=J(ye(),1),Fe=()=>{let[o,u]=(0,M.useState)(!1);return(0,M.useEffect)(()=>{let c=window.matchMedia("(prefers-reduced-motion: reduce)"),r=()=>u(c.matches);return r(),c.addEventListener("change",r),()=>c.removeEventListener("change",r)},[]),o},B=24,_e=Math.PI*2,He=`#version 300 es
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`,ze=`#version 300 es
precision highp float;
uniform vec2 uCenter;
uniform vec2 uHalf;
uniform float uRadius;
uniform float uPx;
uniform float uSpot;
uniform vec2 uEntry;
uniform vec3 uLineColor;
uniform vec3 uBaseColor;
uniform float uIntensity;
uniform vec2 uWindow;
uniform float uThickness;
uniform float uGlow;
out vec4 outColor;

float roundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float loopPosition(vec2 p, vec2 b, float r) {
  vec2 inner = b - r;
  float arc = 1.5707963 * r;
  float quarter = inner.x + inner.y + arc;
  vec2 a = abs(p);
  vec2 q = a - inner;
  float s = q.x > 0.0 && q.y > 0.0
    ? inner.y + atan(q.y, q.x) * r
    : (q.x > q.y ? min(a.y, inner.y) : inner.y + arc + inner.x - min(a.x, inner.x));
  if (p.x < 0.0) s = p.y >= 0.0 ? 2.0 * quarter - s : 2.0 * quarter + s;
  else if (p.y < 0.0) s = 4.0 * quarter - s;
  return s / max(4.0 * quarter, 0.0001);
}

float lobe(float position, float center) {
  float gap = abs(fract(position - center + 0.5) - 0.5);
  return 1.0 - smoothstep(uWindow.x, uWindow.x + uWindow.y, gap);
}

void main() {
  vec2 p = gl_FragCoord.xy - uCenter;
  float d = roundedBox(p, uHalf, uRadius);
  float position = loopPosition(p, uHalf, uRadius);
  float key = lobe(position, uSpot);
  float back = lobe(position, uSpot + 0.5);
  float streak = key + back * 0.45;
  float width = max(uThickness * uPx * mix(1.0, max(key, back), 0.6), 0.35);
  float band = smoothstep(-width - 0.6, -width + 0.6, d) * (1.0 - smoothstep(-0.6, 0.6, d));
  float hair = smoothstep(-uPx - 0.6, -uPx + 0.6, d) * (1.0 - smoothstep(-0.6, 0.6, d));
  float inside = 1.0 - smoothstep(-0.6, 0.6, d);
  vec2 pool = (p - uEntry) / (uHalf.y * vec2(1.6, 1.1));
  float glow = streak * 0.2 * exp(-abs(d + width * 0.5) / (5.0 * uPx)) + inside * 0.08 * exp(-dot(pool, pool));
  float light = clamp((band * streak + glow * uGlow) * uIntensity, 0.0, 1.0);
  vec4 base = vec4(uBaseColor, 1.0) * hair * 0.6;
  outColor = vec4(uLineColor, 1.0) * light + base * (1.0 - light);
}`,Ne=["uCenter","uHalf","uRadius","uPx","uSpot","uEntry","uLineColor","uBaseColor","uIntensity","uWindow","uThickness","uGlow"],Z=(o,u,c)=>Math.min(c,Math.max(u,o)),N=o=>o-Math.floor(o),ge=(o,u,c,r,S)=>{let d=c-S,g=r-S,x=Math.PI/2*S,s=d+g+x,C=Math.abs(o),A=Math.abs(u),R=C-d,P=A-g,m;return R>0&&P>0?m=g+Math.atan2(P,R)*S:R>P?m=Math.min(A,g):m=g+x+d-Math.min(C,d),o<0?m=u>=0?2*s-m:2*s+m:u<0&&(m=4*s-m),N(m/Math.max(4*s,1e-4))},We=(o,u,c,r)=>{let S=u-r,d=c-r,g=Math.PI/2*r,x=S+d+g,s=N(o)*4*x,C=1,A=1;s>3*x?(s=4*x-s,A=-1):s>2*x?(s-=2*x,C=-1,A=-1):s>x&&(s=2*x-s,C=-1);let R=S-(s-d-g),P=c;if(s<=d)R=u,P=s;else if(s<=d+g){let m=(s-d)/Math.max(r,1e-4);R=S+Math.cos(m)*r,P=d+Math.sin(m)*r}return[R*C,P*A]};function we(o,u,c){let r=o.createShader(u);return r?(o.shaderSource(r,c),o.compileShader(r),o.getShaderParameter(r,o.COMPILE_STATUS)?r:(o.deleteShader(r),null)):null}function Ge(o){let u=we(o,o.VERTEX_SHADER,He),c=we(o,o.FRAGMENT_SHADER,ze),r=o.createProgram();return!u||!c||!r?null:(o.attachShader(r,u),o.attachShader(r,c),o.bindAttribLocation(r,0,"aPosition"),o.linkProgram(r),o.deleteShader(u),o.deleteShader(c),o.getProgramParameter(r,o.LINK_STATUS)?r:(o.deleteProgram(r),null))}function Oe({children:o="\u0634\u0631\u0648\u0639 \u06A9\u0646",href:u,target:c,rel:r,size:S="md",radius:d=12,tint:g="var(--primary)",tintOpacity:x=1,blur:s=0,textColor:C="#ffffff",lineColor:A="#ffffff",baseColor:R="rgba(255,255,255,0.35)",intensity:P=1,idleIntensity:m=.35,shineSize:Me=10,shineFade:Se=34,thickness:Re=1.2,glow:Pe=1,speed:Ee=.35,followMouse:Ce=!0,proximity:Ae=250,autoAnimate:Le=!1,disabled:W=!1,onClick:j,className:ee="",style:ke}){let X=(0,M.useRef)(null),te=(0,M.useRef)(null),Y=(0,M.useRef)(null),D={radius:Math.max(0,d),lineColor:String(A),baseColor:String(R),intensity:Math.max(0,P),idleIntensity:Z(m,0,1),shineSize:Math.max(0,Me),shineFade:Math.max(0,Se),thickness:Math.max(0,Re),glow:Math.max(0,Pe),speed:Ee,followMouse:Ce,proximity:Math.max(1,Ae),autoAnimate:Le,disabled:W},F=(0,M.useRef)(D);F.current=D;let ne=Fe();(0,M.useEffect)(()=>{let h=X.current,L=te.current,t=L?.getContext("webgl2",{alpha:!0,premultipliedAlpha:!0,antialias:!1,depth:!1,stencil:!1});if(!h||!L||!t)return;let G=Ge(t);if(!G)return;let b={};for(let e of Ne)b[e]=t.getUniformLocation(G,e);let ae=t.createBuffer(),$=t.createVertexArray();t.bindVertexArray($),t.bindBuffer(t.ARRAY_BUFFER,ae),t.bufferData(t.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),t.STATIC_DRAW),t.enableVertexAttribArray(0),t.vertexAttribPointer(0,2,t.FLOAT,!1,0,0),t.bindVertexArray(null);let I=document.createElement("canvas").getContext("2d",{willReadFrequently:!0}),qe=ne,se=new Map,l={width:1,height:1,ratio:1},w={x:0,y:0,known:!1},a={spot:0,level:0,press:0,ready:!1},_=0,H=0,O=!0,ue=e=>{let n=se.get(e);if(n)return n;let i=[1,1,1];if(I){I.clearRect(0,0,1,1),I.fillStyle="#000000",I.fillStyle=e,I.fillRect(0,0,1,1);let[f,p,y]=I.getImageData(0,0,1,1).data;i=[f/255,p/255,y/255]}return se.set(e,i),i},ce=e=>Math.min(e.radius,l.width/2,l.height/2),K=e=>{let n=ce(e),i=n*(1-Math.SQRT1_2);return ge(i-l.width/2,l.height/2-i,l.width/2,l.height/2,n)},Te=e=>{if(!e.followMouse||e.disabled||!w.known)return null;let n=h.getBoundingClientRect(),i=n.width/l.width||1,f=l.width/2,p=l.height/2,y=(w.x-n.left-n.width/2)/i,v=(n.top+n.height/2-w.y)/i,k=Math.hypot(Math.max(Math.abs(y)-f,0),Math.max(Math.abs(v)-p,0)),T=Z(1-k/e.proximity,0,1),z=T*T*(3-2*T),V=ge(y,v,f,p,ce(e));if(k>0)return{spot:V,near:z};let Q=Z(Math.min(f-Math.abs(y),p-Math.abs(v))/(p*.8),0,1),xe=K(e)-y/f*.06-v/p*.02,Ie=xe-V-Math.round(xe-V);return{spot:N(V+Ie*Q*Q*(3-2*Q)),near:z}},le=e=>{let{width:n,height:i}=l,f=L.width/(n+B*2),p=L.height/(i+B*2);t.viewport(0,0,L.width,L.height),t.clearColor(0,0,0,0),t.clear(t.COLOR_BUFFER_BIT),t.useProgram(G),t.uniform2f(b.uCenter,(B+n/2)*f,(B+i/2)*p),t.uniform2f(b.uHalf,n/2*f,i/2*p),t.uniform1f(b.uRadius,Math.min(e.radius,n/2,i/2)*f),t.uniform1f(b.uPx,l.ratio);let y=Math.min(e.radius,n/2,i/2),[v,k]=We(a.spot,n/2,i/2,y),T=Math.max(Math.hypot(v,k),1e-4),z=1-Math.min(.35*(i/2),T)/T;t.uniform1f(b.uSpot,a.spot),t.uniform2f(b.uEntry,v*z*f,k*z*p),t.uniform3fv(b.uLineColor,ue(e.lineColor)),t.uniform3fv(b.uBaseColor,ue(e.baseColor)),t.uniform1f(b.uIntensity,e.intensity*(a.level+a.press*.8)),t.uniform2f(b.uWindow,e.shineSize/360+a.press*.06,e.shineFade/360+1e-4),t.uniform1f(b.uThickness,e.thickness),t.uniform1f(b.uGlow,e.glow),t.bindVertexArray($),t.drawArrays(t.TRIANGLES,0,3),t.bindVertexArray(null)},fe=e=>{if(_=0,!O||document.hidden)return;let n=F.current,i=H?Math.min(.05,(e-H)/1e3):1/60;H=e;let f=Te(n),p=n.autoAnimate&&!qe,y=!!f&&f.near>0;a.ready||(a.spot=K(n),a.level=n.autoAnimate?1:n.idleIntensity,a.ready=!0);let v=0;p&&!y?a.spot=N(a.spot+n.speed/_e*i):(v=(y?f.spot:K(n))-a.spot,v-=Math.round(v),a.spot=N(a.spot+v*(1-Math.exp(-i*8))));let k=n.autoAnimate?1:n.idleIntensity+(1-n.idleIntensity)*(f?f.near:0);a.level+=(k-a.level)*(1-Math.exp(-i*7)),a.press*=Math.exp(-i*5),le(n),Math.abs(v)>2e-4||Math.abs(k-a.level)>.001||a.press>.002||p&&!y?_=requestAnimationFrame(fe):H=0},q=()=>{!_&&O&&!document.hidden&&(_=requestAnimationFrame(fe))},de=e=>{let n=e?.borderBoxSize?.[0];l.width=Math.max(1,n?n.inlineSize:h.offsetWidth),l.height=Math.max(1,n?n.blockSize:h.offsetHeight),l.ratio=Math.min(window.devicePixelRatio||1,3),L.width=Math.max(1,Math.round((l.width+B*2)*l.ratio)),L.height=Math.max(1,Math.round((l.height+B*2)*l.ratio)),a.ready&&le(F.current),q()},me=e=>{w.x=e.clientX,w.y=e.clientY,w.known=!0,q()},he=e=>{w.x=e.clientX,w.y=e.clientY,w.known=!0,F.current.disabled||(a.press=1),q()},U=e=>{e.pointerType!=="mouse"&&(w.known=!1,q())},pe=()=>{w.known=!1,q()},be=new ResizeObserver(e=>de(e[e.length-1]));be.observe(h);let ve=new IntersectionObserver(e=>{O=e.some(n=>n.isIntersecting),O&&(H=0,q())});return ve.observe(h),window.addEventListener("pointermove",me,{passive:!0}),window.addEventListener("pointerup",U,{passive:!0}),window.addEventListener("pointercancel",U,{passive:!0}),document.documentElement.addEventListener("pointerleave",pe),h.addEventListener("pointerdown",he),de(),Y.current=q,()=>{cancelAnimationFrame(_),Y.current=null,be.disconnect(),ve.disconnect(),window.removeEventListener("pointermove",me),window.removeEventListener("pointerup",U),window.removeEventListener("pointercancel",U),document.documentElement.removeEventListener("pointerleave",pe),h.removeEventListener("pointerdown",he),t.deleteBuffer(ae),t.deleteVertexArray($),t.deleteProgram(G)}},[ne]),(0,M.useEffect)(()=>{F.current=D,Y.current?.()});let oe=`specular-button specular-button--${S}${ee?` ${ee}`:""}`.trim(),re={"--sb-radius":`${d}px`,"--sb-tint":g,"--sb-tint-opacity":x,"--sb-blur":`${s}px`,"--sb-text-color":C,...ke},ie=(0,E.jsxs)(E.Fragment,{children:[(0,E.jsx)("canvas",{ref:te,className:"specular-button__light","aria-hidden":"true"}),(0,E.jsx)("span",{className:"specular-button__label",children:o})]});return u?(0,E.jsx)("a",{ref:h=>{X.current=h},href:u,target:c,rel:r,"aria-disabled":W||void 0,onClick:W?h=>h.preventDefault():j,className:oe,style:re,children:ie}):(0,E.jsx)("button",{ref:h=>{X.current=h},type:"button",disabled:W,onClick:j,className:oe,style:re,children:ie})}var Ue=Oe;export{Oe as SpecularButton,Ue as default};
