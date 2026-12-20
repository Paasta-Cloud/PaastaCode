import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import module from '../desktop/team-notifications.cjs';
const {createTeamNotifier}=module;
function fixture(){
  const notices=[],calls=[];
  class Notification extends EventEmitter{
    static supported=true;
    static isSupported(){return this.supported;}
    constructor(options){super();this.options=options;notices.push(this);}
    show(){calls.push('show');}
  }
  const owner={focused:false,destroyed:false,isDestroyed(){return this.destroyed;},isFocused(){return this.focused;},isMinimized:()=>true,isVisible:()=>false,restore:()=>calls.push('restore'),show:()=>calls.push('owner-show'),focus:()=>calls.push('focus')};
  return {Notification,owner,notices,calls,notify:createTeamNotifier(Notification)};
}
test('team notifications fail closed and never expose run IDs in native text',()=>{
 const {notify,owner,Notification,notices}=fixture();
 for(const [event,id] of [['__proto__','abc'],['review','a\n'],['review','a'.repeat(97)],['review',{}],['review','path/x'],[{},'run-1']])
   assert.deepEqual(notify(owner,event,id),{shown:false});
 owner.focused=true;assert.deepEqual(notify(owner,'review','private-run'),{shown:false});owner.focused=false;
 Notification.supported=false;assert.deepEqual(notify(owner,'review','private-run'),{shown:false});Notification.supported=true;
 assert.deepEqual(notify(owner,'review','private-run'),{shown:true});
 assert.equal(notices.length,1);assert(!JSON.stringify(notices[0].options).includes('private-run'));
});
test('dedupe is per owning window and event; click restores only that owner',()=>{
 const {notify,owner,notices,calls}=fixture();
 assert(notify(owner,'review','run_2').shown);
 assert(!notify(owner,'review','run_2').shown);
 assert(notify(owner,'failed','run_2').shown);
 const other={...owner,focus:()=>calls.push('wrong-focus')};
 assert(notify(other,'review','run_2').shown);
 notices[0].emit('click');assert.deepEqual(calls.slice(-3),['restore','owner-show','focus']);
 owner.destroyed=true;notices[1].emit('click');assert.deepEqual(calls.slice(-3),['restore','owner-show','focus']);
});
