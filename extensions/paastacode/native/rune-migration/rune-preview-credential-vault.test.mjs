import test from 'node:test';
import assert from 'node:assert/strict';
import {makePreviewVault,openWindowsPreviewVault} from './rune-preview-credential-vault.mjs';
const a={id:'fixture_one',tenantId:'tenant_one'};
const value={origin:'https://console.paasta.cloud',token:'paasta_'+'S'.repeat(43),aiKey:'sk-fixture-fake-only-key',password:'not accepted',chat:['not accepted']};
const fixture=()=>{
 let stored=null, locked=false, owner=a, time=1000, authCalls=0, expireDuringRead=false;
 const args={optIn:true,confirmForget:true,
 lock:async()=>{if(locked)throw Error('locked');locked=true;return {path:'synthetic',current:()=>locked,release:()=>{locked=false}};},
 write:async (_,v)=>{stored=structuredClone(v)},read:async()=>stored,erase:async()=>{stored=null},
 lookup:async()=>{authCalls++;if(expireDuringRead)time+=7*86400000;return owner;},clock:()=>time};
 return {args,setOwner:v=>{owner=v},advance:v=>{time+=v},read:()=>stored,called:()=>authCalls,expireOnRead:()=>{expireDuringRead=true}};
}
test('default is no access and never acquires the store',async()=>{
 const f=fixture();
 await assert.rejects(makePreviewVault({...f.args,optIn:false,lock:()=>assert.fail()}));
 await assert.rejects(openWindowsPreviewVault({lookup:()=>assert.fail()}));
});
test('restores exactly the same owner after close/reopen, persisting only approved fields',async()=>{
 const f=fixture();let app=await makePreviewVault(f.args);
 await assert.rejects(app.save({expectedOwner:a,value}));
 await app.save({expectedOwner:a,value,confirmed:true});
 assert.equal(f.read().credential.password,undefined);assert.equal(f.read().credential.chat,undefined);
 await assert.rejects(makePreviewVault(f.args));
 app.close();app=await makePreviewVault(f.args);
 assert.deepEqual((await app.restore()).owner,a);assert.equal(f.called(),2);
 app.close();
});
test('identity change, unavailable identity and wrong scope cannot restore',async()=>{
 const f=fixture(), app=await makePreviewVault(f.args);
 await app.save({expectedOwner:a,value,confirmed:true});
 f.setOwner({...a,tenantId:'wrong_tenant'});
 assert.equal(await app.restore(),null);
 await assert.rejects(app.save({expectedOwner:a,value,confirmed:true}));
 f.setOwner(null);assert.equal(await app.restore(),null);
 assert.equal(f.read().owner.tenantId,a.tenantId);app.close();
});
test('expiry and clock rollback fail closed without renewing or requesting expired token',async()=>{
 const f=fixture(), app=await makePreviewVault(f.args);
 await app.save({expectedOwner:a,value,confirmed:true});
 f.advance(-1);assert.equal(await app.restore(),null);assert.equal(f.called(),1);
 f.advance(1);f.expireOnRead();assert.equal(await app.restore(),null);
 assert.equal(f.called(),2);assert.equal(await app.restore(),null);assert.equal(f.called(),2);
 app.close();
});
test('explicit local forget leaves no record and cannot become remote revocation',async()=>{
 const f=fixture(); let app=await makePreviewVault({...f.args,confirmForget:false});
 await app.save({expectedOwner:a,value,confirmed:true});await assert.rejects(app.forget({confirmed:true}));app.close();
 app=await makePreviewVault(f.args);await assert.rejects(app.forget());
 await app.forget({confirmed:true});assert.equal(await app.restore(),null);assert.equal(f.called(),1);app.close();
});
