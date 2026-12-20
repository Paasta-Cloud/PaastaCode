import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {allowedExternal,subscriptionLink}=createRequire(import.meta.url)('../desktop/external-links.cjs');
test('desktop opens owned subscription links in the browser without allowing console APIs or unsafe schemes',()=>{
  const origin='https://console.paasta.cloud';
  assert(allowedExternal(origin+'/paastacode?owner=synthetic',origin));
  assert(allowedExternal(origin+'/cli/authorize?code=synthetic',origin));
  assert(allowedExternal(origin+'/ai/keys',origin));
  assert.equal(allowedExternal(origin+'/ai/keys?next=/api/tokens',origin),false);
  assert.equal(allowedExternal(origin+'/ai/keys/extra',origin),false);
  assert(allowedExternal('https://github.com/Paasta-Cloud/PaastaCode',origin));
  assert(allowedExternal('http://127.0.0.1:3000/api/paastacode/web/billing.html#owner=synthetic','http://127.0.0.1:3000'));
  for(const value of ['javascript:alert(1)','file:///etc/passwd','http://example.test',origin+'/api/tokens',origin+'/api/admin',origin+'/paastacode/../api/tokens','https://user:secret@console.paasta.cloud/paastacode'])assert.equal(allowedExternal(value,origin),false,value);
});

test("billing handoff allows only the official page and a canonical account selector, not credentials",()=>{
  const base="https://console.paasta.cloud/paastacode";
  const owner="12345678-1234-4234-8234-123456789abc:12345678-1234-4234-8234-123456789abc";
  assert.equal(subscriptionLink(base),base);
  assert.equal(subscriptionLink(base+"?owner="+owner),base+"?owner="+encodeURIComponent(owner));
  for(const candidate of [base+"?token=secret",base+"?owner="+owner+"&owner="+owner,base+"?owner=invalid",base+"#private",base+"/nested",base.replace("console.","example."),base.replace("https://","https://user:pass@"),"javascript:alert(1)",null])assert.equal(subscriptionLink(candidate),null,candidate);
});

test("in-app billing matches app owner, pins official requests, and denies external or local document navigation",()=>{
  const {targetForAccount,officialURL,permitsRequest,pinOwner}=createRequire(import.meta.url)("../desktop/billing-window.cjs");
  const owner="12345678-1234-4234-8234-123456789abc";
  const tenant="12345678-1234-4234-8234-123456789abd";
  const base="https://console.paasta.cloud/paastacode", account={id:owner,tenantId:tenant};
  const owned=base+"?owner="+encodeURIComponent(owner+":"+tenant);
  assert.deepEqual(targetForAccount(owned,account),{href:owned,owner:owner+":"+tenant});
  for(const href of [base,owned+"&token=secret",owned.replace("console.","example."),owned.replace(tenant,owner)])assert.equal(targetForAccount(href,account),null);
  for(const url of ["https://console.paasta.cloud.evil/login","http://127.0.0.1:1234/api/state","file:///c:/test","https://u:p@console.paasta.cloud/login"]){
    assert.equal(officialURL(url),null);
    assert.equal(permitsRequest(url,"mainFrame","GET"),false);
  }
  assert(permitsRequest("https://console.paasta.cloud/login","mainFrame","GET"));
  assert(permitsRequest("https://console.paasta.cloud/api/paastacode/subscription","xhr","POST"));
  assert.equal(permitsRequest("https://paasta.cloud/login","mainFrame","GET"),false);
  assert.deepEqual(pinOwner({"x-paastacode-owner":"untrusted",Accept:"application/json"},owner+":"+tenant),{Accept:"application/json","X-PaastaCode-Owner":owner+":"+tenant});
});
