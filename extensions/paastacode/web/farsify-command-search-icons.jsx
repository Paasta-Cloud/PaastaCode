import React from "react";
const glyph=d=>props=><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" {...props}><path d={d}/></svg>;
export const Search=glyph("M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14m5 12 6 6");
export const FolderOpen=glyph("M3 19V5h7l2 2h9v12z M3 19l3-8h16l-3 8");
export const LayoutGrid=glyph("M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z");
export const ArrowLeft=glyph("M19 12H5m7-7-7 7 7 7");
export const ChevronsUpDown=glyph("m8 9 4-4 4 4m-8 6 4 4 4-4");
export const Image=LayoutGrid;
export const Sparkles=LayoutGrid;
