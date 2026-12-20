// Format/architecture inventory only. No variable-sized walks, execution, or disassembly.
export const binaryHeaderLimit=256*1024;
export const binaryHashLimit=16*1024*1024;
export class BinaryMetadataError extends Error {
  constructor(code){super(code);this.code=code;}
}
const invalid=()=>{throw new BinaryMetadataError("malformed");};
const unsupported=()=>{throw new BinaryMetadataError("unsupported");};
const peArch=new Map([[0x014c,"x86"],[0x01c0,"ARM"],[0x01c4,"ARM"],[0x8664,"x86-64"],[0xaa64,"ARM64"],[0xa641,"ARM64EC"],[0x5032,"RISC-V 32"],[0x5064,"RISC-V 64"],[0x5128,"RISC-V 128"]]);
const elfArch=new Map([[2,"SPARC"],[3,"x86"],[8,"MIPS"],[20,"PowerPC"],[21,"PowerPC 64"],[22,"S390"],[40,"ARM"],[43,"SPARC v9"],[62,"x86-64"],[183,"ARM64"],[243,"RISC-V"],[258,"LoongArch"]]);
const machArch=new Map([[7,"x86"],[12,"ARM"],[18,"PowerPC"],[0x01000007,"x86-64"],[0x0100000c,"ARM64"],[0x0200000c,"ARM64_32"],[0x01000012,"PowerPC 64"]]);

export function parseBinaryMetadata(prefix,fileSize=prefix?.byteLength){
  if(!(prefix instanceof Uint8Array)||!Number.isSafeInteger(fileSize)||fileSize<prefix.byteLength||fileSize<0)invalid();
  const view=new DataView(prefix.buffer,prefix.byteOffset,prefix.byteLength);
  const bytes=(offset,length)=>{
    if(!Number.isSafeInteger(offset)||offset<0||length>fileSize-offset)invalid();
    if(length>view.byteLength-offset)throw new BinaryMetadataError("header-limit");
  };
  if(view.byteLength<4)unsupported();
  const tag=view.getUint32(0), endian=le=>le?"little":"big";
  const result=(format,architecture,bits,byteOrder,sections=null,variants=null)=>({format,architecture,bits,byteOrder,sections,variants});
  if((tag>>>16)===0x4d5a){
    bytes(0,64);
    const start=view.getUint32(0x3c,true);
    if(start<64)invalid();
    bytes(start,24);
    if(view.getUint32(start)!==0x50450000)unsupported();
    const machine=view.getUint16(start+4,true),count=view.getUint16(start+6,true);
    const optionalSize=view.getUint16(start+20,true),optional=start+24;
    if(optionalSize<2||optionalSize+count*40>fileSize-optional)invalid();
    bytes(optional,2);
    const kind=view.getUint16(optional,true);
    if((kind===0x10b&&optionalSize<96)||(kind===0x20b&&optionalSize<112))invalid();
    return result("PE",peArch.get(machine)??null,kind===0x20b?64:kind===0x10b?32:null,"little",count);
  }
  if(tag===0x7f454c46){
    bytes(0,16);
    const kind=view.getUint8(4),order=view.getUint8(5);
    if((kind!==1&&kind!==2)||(order!==1&&order!==2)||view.getUint8(6)!==1)invalid();
    const wide=kind===2,le=order===1, length=wide?64:52;
    bytes(0,length);
    if(view.getUint32(20,le)!==1||view.getUint16(wide?52:40,le)!==length)invalid();
    const table=wide?view.getBigUint64(40,le):BigInt(view.getUint32(32,le));
    const stride=view.getUint16(wide?58:46,le),count=view.getUint16(wide?60:48,le);
    if(table===0n&&count!==0)invalid();
    if(table!==0n&&(table<BigInt(length)||stride<(wide?64:40)||table+BigInt(Math.max(count,1)*stride)>BigInt(fileSize)))invalid();
    return result("ELF",elfArch.get(view.getUint16(18,le))??null,wide?64:32,endian(le),table!==0n&&count===0?null:count);
  }
  if([0xfeedface,0xcefaedfe,0xfeedfacf,0xcffaedfe].includes(tag)){
    const le=tag===0xcefaedfe||tag===0xcffaedfe,wide=tag===0xfeedfacf||tag===0xcffaedfe;
    const length=wide?32:28;
    bytes(0,length);
    const count=view.getUint32(16,le),total=view.getUint32(20,le);
    if(total<count*8||total>fileSize-length)invalid();
    return result("Mach-O",machArch.get(view.getUint32(4,le))??null,wide?64:32,endian(le));
  }
  if([0xcafebabe,0xbebafeca,0xcafebabf,0xbfbafeca].includes(tag)){
    bytes(0,8);
    const le=tag===0xbebafeca||tag===0xbfbafeca,wide=tag===0xcafebabf||tag===0xbfbafeca;
    const variants=view.getUint32(4,le),stride=wide?32:20;
    // Java class files share CAFEBABE. A fat binary needs a small and complete known CPU table.
    if(!variants||variants>32||8+variants*stride>=fileSize)unsupported();
    bytes(8,variants*stride);
    for(let i=0;i<variants;i++)if(!machArch.has(view.getUint32(8+i*stride,le)))unsupported();
    return result("Mach-O Universal",null,null,endian(le),null,variants);
  }
  if(tag===0x0061736d){
    bytes(0,8);
    if(view.getUint32(4,true)!==1)unsupported();
    return result("WebAssembly",null,null,"little");
  }
  unsupported();
}

export async function inspectLocalBinary(file){
  if(!file||!Number.isSafeInteger(file.size)||file.size<0)invalid();
  const prefix=new Uint8Array(await file.slice(0,binaryHeaderLimit).arrayBuffer());
  const metadata=parseBinaryMetadata(prefix,file.size);
  let sha256=null;
  if(file.size<=binaryHashLimit&&globalThis.crypto?.subtle){
    const body=file.size===prefix.byteLength?prefix:await file.arrayBuffer();
    const bytes=new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256",body));
    sha256=Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
  }
  return {...metadata,size:file.size,sha256};
}
