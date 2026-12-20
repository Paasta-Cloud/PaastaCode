import test from 'node:test';
import assert from 'node:assert/strict';
import {modelPickerGroup,modelPickerTraits,renderModelPicker} from '../web/model-policy.js';

test('capabilities require declared modalities and parameters, not model names',()=>{
 const t=modelPickerTraits({id:'m/vision-video-structured',name:'Vision video'});
 assert.equal(t.provider,null);
 for(const key of ['vision','video','structured','tools','textOutput'])assert.equal(t[key],false);
 const declared=modelPickerTraits({provider:{name:'Paasta'},hosting_country:'ir',supported_parameters:['tools','reasoning','json_schema'],input_modalities:['image','pdf','video'],output_modalities:['text','audio'],context_length:'32000',paastacodePreferred:true});
 for(const key of ['local','tools','vision','files','reasoning','structured','audio','video','textOutput','recommended'])assert.equal(declared[key],true);
 assert.equal(declared.provider,'Paasta');
 assert.equal(declared.contextLength,32000);
});
test('unknown, zero, free declarations and positive pricing stay distinct',()=>{
 const t=modelPickerTraits({id:'m/x:free',input_toman_per_million:null,output_toman_per_million:' ',cache_read_toman_per_million:false});
 assert.equal(t.costClass,'unknown');
 for(const key of ['input','output','cacheRead']) assert.equal(t[key],null);
 assert.equal(modelPickerGroup({id:'m/x:free'}),'free');
 assert.equal(modelPickerTraits({input_toman_per_million:0,output_toman_per_million:'0'}).costClass,'free');
 assert.equal(modelPickerTraits({input_toman_per_million:0,output_toman_per_million:'3.5'}).costClass,'paid');
 assert.equal(modelPickerTraits({is_free:true}).input,null);
 assert.equal(modelPickerGroup({id:'m/x:free',output_toman_per_million:9}),'other');
});
test('native traits coexist with disabled free notice, no fake price datasets',()=>{
 const make=()=>({dataset:{},children:[],append(x){this.children.push(x);}});
 const select={ownerDocument:{createElement:make},replaceChildren(...nodes){this.children=nodes;}};
 renderModelPicker(select,[{id:'m/live',supported_parameters:['tools'],input_toman_per_million:12,output_toman_per_million:0,cache_read_toman_per_million:''}]);
 const [admitted,notice]=select.children;
 assert.deepEqual(admitted.children[0].dataset,{modelGroup:'tools',costClass:'paid',input:'12',output:'0'});
 assert.equal(notice.children[0].disabled,true);
 assert.deepEqual(notice.children[0].dataset,{});
});
