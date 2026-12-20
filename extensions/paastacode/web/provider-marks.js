// Locally bundled referential brand marks; see THIRD_PARTY_NOTICES.md.
const names={openai:"openai",gpt:"openai",chatgpt:"openai",anthropic:"claude",claude:"claude",deepseek:"deepseek",google:"google",gemini:"gemini",gemma:"google",veo:"google",imagen:"google",alibaba:"alibaba",wan:"alibaba",qwen:"qwen",meta:"meta",llama:"meta",mistral:"mistral",codestral:"mistral",bytedance:"bytedance",bytedanceseed:"bytedance",seedance:"bytedance",seedream:"bytedance",blackforestlabs:"flux",flux:"flux",minimax:"minimax",hailuo:"minimax",krea:"krea",recraft:"recraft",xai:"xai",grok:"xai",tencent:"tencent",hunyuan:"tencent",runway:"runway",microsoft:"microsoft",zhipu:"zhipu",zai:"zhipu",glm:"zhipu",moonshot:"kimi",kimi:"kimi",kling:"kling"};
const files={"alibaba": "alibaba-color.svg", "claude": "claude-color.svg", "deepseek": "deepseek-color.svg", "google": "google-color.svg", "gemini": "gemini-color.svg", "kimi": "kimi-color.svg", "krea": "krea.svg", "meta": "meta-color.svg", "microsoft": "microsoft-color.svg", "minimax": "minimax-color.svg", "mistral": "mistral-color.svg", "openai": "openai.svg", "qwen": "qwen-color.svg", "recraft": "recraft.svg", "runway": "runway.svg", "tencent": "tencent-color.svg", "xai": "xai.svg", "zhipu": "zhipu-color.svg", "bytedance": "bytedance-color.svg", "flux": "flux.svg", "kling": "kling-color.svg"};
const norm=v=>String(v||"").normalize("NFKC").toLowerCase().replace(/[^a-z0-9]/g,"");
export function providerBadge(provider,id,cssClass=""){
 const parts=String(id||"").toLowerCase().split("/");
 const hints=[parts.at(-1)?.match(/^[a-z]+/i)?.[0],parts.length>1?parts[0]:null,provider];
 const mark=hints.map(norm).filter(v=>Object.hasOwn(names,v)).map(v=>names[v]).find(v=>Object.hasOwn(files,v));
 const badge=document.createElement("span");badge.className=["provider-badge",cssClass].filter(Boolean).join(" ");
 badge.setAttribute("aria-hidden","true");const fallback=Array.from(String(provider||id||"").trim()).at(0)?.toUpperCase()||"•";
 if(!mark){badge.textContent=fallback;return badge;}
 badge.dataset.provider=mark;const asset=files[mark];
 const image=document.createElement("img");image.className=asset.includes("-color.")?"provider-mark":"provider-mark provider-mark-mono";
 image.src="/provider-marks/"+asset;image.alt="";image.width=18;image.height=18;image.decoding="async";
 image.onerror=()=>{badge.replaceChildren(document.createTextNode(fallback));};
 badge.append(image);return badge;
}
