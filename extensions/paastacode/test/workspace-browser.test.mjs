import {test} from 'node:test';
import assert from 'node:assert/strict';
import browser from '../desktop/workspace-browser.cjs';
const {normalizedBounds,requestDecision,webAddress}=browser;
test('browser address supports ordinary http(s) including URL encoded spaces, not other schemes or credentials',()=>{
  for(const u of ['https://ordinary.example/a%20b','http://localhost:3000/home','https://[::1]:8765/',' HTTPS://ordinary.example '])assert.ok(webAddress(u),u);
  for(const u of ['ftp://ordinary.example','file:///C:/Windows/win.ini','javascript:alert(1)','data:text/html,test','chrome://version','https://user:pass@ordinary.example','https://a\n.example','https://ordinary.example/'+'x'.repeat(5000)])assert.equal(webAddress(u),null,u);
});
test('only explicitly typed loopback origin is admitted; own daemon aliases are never permitted',()=>{
  const protectedOrigins=['http://127.0.0.1:51111'];
  for(const alias of ['localhost','127.0.0.1','127.0.0.2','[::1]','[::ffff:7f00:1]','0.0.0.0']){
    const origin='http://'+alias+':51111';
    assert.equal(requestDecision(origin+'/api/state',protectedOrigins,{mainFrame:true,localOrigin:origin}).allow,false,alias);
  }
  assert.equal(requestDecision('https://ordinary.example',protectedOrigins,{mainFrame:true}).allow,true);
  assert.equal(requestDecision('http://localhost:3000',protectedOrigins,{mainFrame:true}).allow,false);
  assert.equal(requestDecision('http://localhost:3000/page',protectedOrigins,{mainFrame:true,localOrigin:'http://localhost:3000'}).allow,true);
  assert.equal(requestDecision('http://localhost:3000/page',protectedOrigins,{mainFrame:true,localOrigin:'http://localhost:3000',referrer:'https://ordinary.example'}).allow,false);
});
test('native bounds clamp to the window and validate renderer coordinates',()=>{
 const size={width:800,height:640};
 assert.deepEqual(normalizedBounds({x:100,y:50,width:300,height:250},size,1.25),{x:125,y:63,width:375,height:312});
 assert.deepEqual(normalizedBounds({x:700,y:600,width:160,height:170},size),{x:700,y:600,width:100,height:40});
 assert.equal(normalizedBounds({x:900,y:10,width:700,height:170},size),null);
 assert.equal(normalizedBounds({x:'10',y:10,width:700,height:170},size),null);
});
