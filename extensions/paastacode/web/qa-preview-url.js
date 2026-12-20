export function qaPreviewUrl(value){
 if(typeof value!=="string"||value.length>240)return null;
 const match=/^http(s?):\/\/(localhost|127\.0\.0\.1|\[::1\]):([1-9][0-9]{3,4})(\/[A-Za-z0-9._~/-]*)?$/.exec(value);
 const port=Number(match?.[3]);
 if(!match||port<1024||port>65535)return null;
 if((match[4]??"").split("/").some(part=>part==="."||part==="..")||match[4]?.includes("//"))return null;
 const address=new URL(value);
 return address.port?address.href:null;
}
export function parseQaCommand(text){
 if(typeof text!=="string")return null;
 const match=/^\/qa(?=$|[ \t\r\n])(?:[ \t]+([^\r\n]+))?$/i.exec(text.trim());
 if(match)return {target:match[1]?qaPreviewUrl(match[1].trim()):null,invalid:!!match[1]&&!qaPreviewUrl(match[1].trim())};
 if(/^\/qa(?=$|\s)/i.test(text.trim()))return {target:null,invalid:true};
 return null;
}

export function uniqueQaPreviewUrl(text){
 if(typeof text!=="string"||text.length>16000||
    /(?:\b(?:do not|don.t|never)\s+(?:open|visit|browse|load)\b|باز نکن|وارد نشو|نرو به)/iu.test(text))return null;
 const matches=[...text.matchAll(/https?:\/\/[^\s<>"'`(),،؛]+/giu)];
 if(matches.length!==1)return null;
 return qaPreviewUrl(matches[0][0]);
}
