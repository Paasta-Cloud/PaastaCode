import {spawn} from "node:child_process";
import {realpath,lstat} from "node:fs/promises";
import {win32} from "node:path";

const fail=code=>Object.assign(new Error(code),{code});
const maxSide=1600,deadlineMs=9_000,maxOutput=64*1024;
let busy=false;
// This source and argv are static; the renderer supplies only raw pixels via stdin.
const script=`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $ocrType=[Windows.Media.Ocr.OcrEngine,Windows.Media.Ocr,ContentType=WindowsRuntime]
  $resultType=[Windows.Media.Ocr.OcrResult,Windows.Media.Ocr,ContentType=WindowsRuntime]
  $bitmapType=[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
  $formatType=[Windows.Graphics.Imaging.BitmapPixelFormat,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
  $languageType=[Windows.Globalization.Language,Windows.Globalization,ContentType=WindowsRuntime]
  $detected=@($ocrType::AvailableRecognizerLanguages | ForEach-Object {$_.LanguageTag})
  if($detected -notcontains 'en-US'){exit 3}
  $language=$languageType::new('en-US')
  $ocr=$ocrType::TryCreateFromLanguage($language)
  if($null -eq $ocr){exit 3}
  $read=[IO.BinaryReader]::new([Console]::OpenStandardInput())
  $w=$read.ReadUInt32(); $h=$read.ReadUInt32()
  $max=[Math]::Min(1600,$ocrType::MaxImageDimension)
  if($w -lt 16 -or $h -lt 16 -or $w -gt $max -or $h -gt $max){exit 4}
  $pixels=$read.ReadBytes([int]($w*$h))
  if($pixels.Length -ne $w*$h){exit 4}
  $bitmap=$bitmapType::new($formatType::Gray8,[int]$w,[int]$h)
  try {
    $buffer=[System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::AsBuffer($pixels)
    $bitmap.CopyFromBuffer($buffer)
    $asTask=([System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object {
      $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and
      $_.GetParameters().Length -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
    }|Select-Object -First 1)
    if($null -eq $asTask){exit 3}
    $op=$ocr.RecognizeAsync($bitmap)
    $task=$asTask.MakeGenericMethod($resultType).Invoke($null,@($op))
    $task.GetAwaiter().GetResult() | Out-Null
    $value=$task.Result
    if($null -eq $value){exit 3}
    $text=(@($value.Lines|ForEach-Object {$_.Text}) -join [Environment]::NewLine)
    if([Text.Encoding]::UTF8.GetByteCount($text) -gt 16384){exit 4}
    [Console]::Out.Write((ConvertTo-Json -Compress -InputObject @{text=$text;language='en-US'}))
  } finally {$bitmap.Dispose()}
} catch {exit 3}
`;
const encoded=Buffer.from(script,"utf16le").toString("base64");
export async function recognizePdfRasterWindows({width,height,gray}={}){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<16||height<16||width>maxSide||height>maxSide||
    !(gray instanceof Uint8Array)||gray.length!==width*height)throw fail("pdf-ocr-invalid");
 if(process.platform!=="win32")throw fail("pdf-ocr-unavailable");
 if(busy)throw fail("pdf-ocr-busy");
 busy=true;
 try{
   const windows=process.env.SystemRoot;
   if(!/^[a-z]:\\windows$/i.test(windows||""))throw fail("pdf-ocr-unavailable");
   const exe=win32.join(windows,"System32","WindowsPowerShell","v1.0","powershell.exe");
   if((await realpath(exe).catch(()=>null))?.toLowerCase()!==exe.toLowerCase()||
      !(await lstat(exe).catch(()=>null))?.isFile())throw fail("pdf-ocr-unavailable");
   const pixels=Buffer.from(gray);
   const header=Buffer.alloc(8);header.writeUInt32LE(width,0);header.writeUInt32LE(height,4);
   const env={SystemRoot:windows,WINDIR:windows,SystemDrive:windows.slice(0,2),PATH:win32.join(windows,"System32")};
   return await new Promise((resolve,reject)=>{
     const child=spawn(exe,["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",encoded],
       {cwd:win32.join(windows,"System32"),env,windowsHide:true,stdio:["pipe","pipe","ignore"]});
     let ended=false,bytes=0,chunks=[];
     const timer=setTimeout(()=>finish(fail("pdf-ocr-timeout")),deadlineMs);
     function finish(error,value){
       if(ended)return;
       ended=true;clearTimeout(timer);
       if(error){child.kill();reject(error);}else resolve(value);
       chunks=[];
     }
     child.once("error",()=>finish(fail("pdf-ocr-unavailable")));
     child.stdin.on("error",()=>finish(fail("pdf-ocr-unavailable")));
     child.stdout.on("data",chunk=>{
       if(ended)return;
       bytes+=chunk.length;
       if(bytes>maxOutput)finish(fail("pdf-ocr-invalid"));
       else chunks.push(chunk);
     });
     child.once("close",code=>{
       if(ended)return;
       if(code!==0)return finish(fail(code===4?"pdf-ocr-invalid":"pdf-ocr-unavailable"));
       let parsed;
       try{parsed=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));}
       catch{return finish(fail("pdf-ocr-invalid"));}
       if(parsed?.language!=="en-US"||typeof parsed.text!=="string"||Buffer.byteLength(parsed.text)>16384)
         return finish(fail("pdf-ocr-invalid"));
       finish(null,{text:parsed.text,language:parsed.language});
     });
     child.stdin.end(Buffer.concat([header,pixels]));
   });
 }finally{busy=false;}
}
