import React from "react";
const glyph=d=>props=><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" {...props}><path d={d}/></svg>;
export const Check=glyph("m4 12 5 5 11-11");
export const LoaderCircle=glyph("M20 12a8 8 0 1 1-8-8");
