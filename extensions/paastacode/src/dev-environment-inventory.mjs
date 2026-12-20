import {lstat,opendir} from "node:fs/promises";
import {join,isAbsolute,delimiter,dirname} from "node:path";

export const developmentInventoryTool={
  name:"development_inventory",
  description:"Check local Python, Node.js, PyInstaller and Inno Setup availability in one read-only call. Does not launch programs or install anything. Candidate executable presence is not a successful runtime test.",
  inputSchema:{type:"object",properties:{},additionalProperties:false},
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}
};
const usableDir=path=>typeof path==="string"&&path.length<=512&&isAbsolute(path)&&!/^[/\\]{2}/u.test(path)&&!/[\0\r\n]/u.test(path);
const regular=async path=>{try{return (await lstat(path)).isFile();}catch{return false;}};
const result=(status,evidence,version=null)=>({status,evidence,version});

export async function inspectDevelopmentEnvironment(workspace,args={},env=process.env){
  if(args===null||typeof args!=="object"||Array.isArray(args)||Object.keys(args).length)throw Error("Development inventory takes no arguments.");
  const win=process.platform==="win32";
  const roots=[...new Set((env.PATH||env.Path||"").slice(0,24576).split(delimiter).filter(usableDir))].slice(0,48);
  const local=usableDir(workspace)?[join(workspace,".venv",win?"Scripts":"bin"),join(workspace,"venv",win?"Scripts":"bin")]:[];
  const inno=win?[env.ProgramFiles,env["ProgramFiles(x86)"],env.LOCALAPPDATA&&join(env.LOCALAPPDATA,"Programs")].filter(usableDir).map(root=>join(root,"Inno Setup 6")):[];
  async function locate(dirs,names){
    // Batch stat only a handful of paths at once; no command is ever started.
    for(let i=0;i<dirs.length;i+=6){
      const found=await Promise.all(dirs.slice(i,i+6).map(async dir=>{
        if(/(?:^|[/\\])WindowsApps(?:$|[/\\])/i.test(dir))return null;
        for(const name of names)if(await regular(join(dir,name)))return {dir,name};
        return null;
      }));
      if(found.some(Boolean))return found.find(Boolean);
    }
    return null;
  }
  const [python,node,pyinstaller,iscc]=await Promise.all([
    locate([...local,...roots],win?["python.exe","python3.exe","py.exe"]:["python3","python"]),
    locate(roots,win?["node.exe"]:["node"]),
    locate([...local,...roots],win?["pyinstaller.exe"]:["pyinstaller"]),
    win?locate([...roots,...inno],["ISCC.exe"]):null
  ]);
  let packageHint=null;
  if(win&&python){
    const base=local.includes(python.dir)?dirname(python.dir):python.dir;
    try{
      const folder=await opendir(join(base,"Lib","site-packages"));
      let examined=0;
      for await(const item of folder){
        if(++examined>1500)break;
        if(!item.isDirectory()||!/^pyinstaller-[0-9][0-9a-z.]*\.dist-info$/i.test(item.name))continue;
        packageHint=item.name.slice("pyinstaller-".length,-".dist-info".length);
        break;
      }
    }catch{}
  }
  const candidate=item=>item?result("candidate",item.name):result("unknown","No regular candidate found in checked locations");
  return JSON.stringify({
    platform:process.platform,architecture:process.arch,
    python:candidate(python),node:{...candidate(node),appRuntimeVersion:process.versions.node},
    pyinstaller:pyinstaller?{...candidate(pyinstaller),packageMetadataVersion:packageHint}:packageHint?result("package-metadata","Python installation metadata",packageHint):candidate(null),
    innoSetup:win?candidate(iscc):result("not-applicable","Inno Setup compiler is Windows software"),
    checks:{pathsChecked:roots.length,workspaceVirtualEnvsChecked:local.length,programsLaunched:0},
    note:"Presence does not verify launch, version, PATH precedence or installation integrity. Version is null when not confirmed."
  });
}
