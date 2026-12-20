
import {createHash} from "node:crypto";
import {join} from "node:path";
import {readPrivate,writePrivate} from "./account.mjs";
import {ROUTING_WINDOW_MS} from "./aura-routing-history.mjs";

export class AuraSampleStore{
  #scopes=new Map();
  constructor(directory,project){this.directory=directory;this.project=project;}
  #entry(tenant){
    const key=createHash("sha256").update(JSON.stringify([this.project,tenant])).digest("hex");
    if(!this.#scopes.has(key)){if(this.#scopes.size>=8)this.#scopes.delete(this.#scopes.keys().next().value);
      this.#scopes.set(key,{path:join(this.directory,key+".json"),queue:Promise.resolve(),rows:null});}
    return this.#scopes.get(key);
  }
  async #load(e){
    if(e.rows)return e.rows;
    const saved=await readPrivate(e.path);
    if(saved&&(saved.version!==1||!Array.isArray(saved.samples)))throw Error("Invalid routing sample store");
    e.rows=(saved?.samples||[]).filter(row=>Number.isSafeInteger(row?.finishedAt)&&row.finishedAt>=Date.now()-ROUTING_WINDOW_MS).slice(-600);
    return e.rows;
  }
  async list(tenant){const e=this.#entry(tenant);await e.queue;return structuredClone(await this.#load(e));}
  async record(tenant,sample){
    if(!sample)return;
    const e=this.#entry(tenant),write=e.queue.catch(()=>{}).then(async()=>{
      const rows=await this.#load(e);
      if(rows.some(row=>row.id===sample.id))return;
      const next=[...rows.filter(row=>row.finishedAt>=Date.now()-ROUTING_WINDOW_MS),sample].slice(-600);
      await writePrivate(e.path,{version:1,samples:next});e.rows=next;
    });e.queue=write.catch(()=>{});return write;
  }
}

