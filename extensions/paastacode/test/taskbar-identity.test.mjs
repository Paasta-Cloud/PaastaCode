import test from "node:test";
import assert from "node:assert/strict";
import identity from "../desktop/taskbar-identity.cjs";
import builder from "../desktop/builder.cjs";

test("Windows taskbar branding agrees with installer and uses absolute dev launcher paths",()=>{
  const appPath=String.raw`D:\Work Folder\PaastaCode`, execPath=String.raw`D:\Work Folder\tools\electron.exe`;
  const details=identity.taskbarDetails({isPackaged:false,appPath,execPath});
  assert.equal(details.appId,builder.appId);
  assert.equal(details.relaunchDisplayName,builder.productName);
  assert.equal(details.relaunchCommand,`"${execPath}" "${appPath}"`);
  assert.equal(details.appIconPath,appPath+String.raw`\desktop\icon.ico`);
});
test("installed app uses branded executable while portable relaunches stable outer executable",()=>{
  const execPath=String.raw`C:\Program Files\PaastaCode\PaastaCode.exe`;
  const portablePath=String.raw`D:\Downloads\PaastaCode Portable.exe`;
  for(const [extra,chosen] of [[{},execPath],[{portablePath},portablePath],[{portablePath:"relative.exe"},execPath]]){
    const details=identity.taskbarDetails({isPackaged:true,execPath,...extra});
    assert.equal(details.relaunchCommand,`"${chosen}"`);
    assert.equal(details.appIconPath,chosen);
  }
});
