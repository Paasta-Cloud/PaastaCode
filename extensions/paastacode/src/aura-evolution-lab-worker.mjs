import {parentPort,workerData} from "node:worker_threads";
import {performance} from "node:perf_hooks";

const {requiredKeys,documents,arm} = workerData;
const start=performance.now();
let ids;
if (arm==="baseline") {
  ids=documents.map(record=>record.id);
} else if (arm==="candidate") {
  const relevant=new Set(requiredKeys);
  ids=documents.filter(record=>relevant.has(record.key)).map(record=>record.id);
} else throw new Error("Unrecognized fixture policy");
parentPort.postMessage({ids,policyMs:performance.now()-start});
