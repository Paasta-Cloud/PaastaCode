import {crc32,deflateRawSync,deflateSync} from "node:zlib";
import {randomBytes} from "node:crypto";

export function diagnosticZip(items){
  const local=[],central=[];let offset=0;
  for(const [name,value] of items){
    const path=Buffer.from(name),raw=Buffer.from(value),data=deflateRawSync(raw),sum=crc32(raw);
    const header=Buffer.alloc(30),directory=Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50);header.writeUInt16LE(20,4);header.writeUInt16LE(0x800,6);header.writeUInt16LE(8,8);
    header.writeUInt32LE(sum,14);header.writeUInt32LE(data.length,18);header.writeUInt32LE(raw.length,22);header.writeUInt16LE(path.length,26);
    directory.writeUInt32LE(0x02014b50);directory.writeUInt16LE(20,4);directory.writeUInt16LE(20,6);directory.writeUInt16LE(0x800,8);directory.writeUInt16LE(8,10);
    directory.writeUInt32LE(sum,16);directory.writeUInt32LE(data.length,20);directory.writeUInt32LE(raw.length,24);directory.writeUInt16LE(path.length,28);directory.writeUInt32LE(offset,42);
    local.push(header,path,data);central.push(directory,path);offset+=header.length+path.length+data.length;
  }
  const end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(items.length,8);end.writeUInt16LE(items.length,10);
  end.writeUInt32LE(central.reduce((a,b)=>a+b.length,0),12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,...central,end]);
}

export function noisyPng(w=1460,h=1100){
  const chunk=(type,data)=>{const label=Buffer.from(type),len=Buffer.alloc(4),crc=Buffer.alloc(4);len.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(data,crc32(label)));return Buffer.concat([len,label,data,crc]);};
  const header=Buffer.alloc(13);header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;
  const stride=1+w*3,pixels=randomBytes(stride*h);
  for(let i=0;i<pixels.length;i+=stride)pixels[i]=0;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",header),chunk("IDAT",deflateSync(pixels,{level:0})),chunk("IEND",Buffer.alloc(0))]);
}
