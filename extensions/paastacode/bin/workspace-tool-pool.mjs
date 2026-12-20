export class PoolBusyError extends Error {}

// Queue only admitted work. Concurrency 1 gives FIFO execution, not just FIFO dispatch.
export function createPool(concurrency,maxPending){
  let active=0;
  const queued=[];
  function drain(){
    while(active<concurrency&&queued.length){
      const {task,resolve,reject}=queued.shift();
      active++;
      Promise.resolve().then(task).then(
        value=>{active--;drain();resolve(value);},
        error=>{active--;drain();reject(error);}
      );
    }
  }
  function run(task){
    if(active>=concurrency&&queued.length>=maxPending)return Promise.reject(new PoolBusyError());
    return new Promise((resolve,reject)=>{queued.push({task,resolve,reject});drain();});
  }
  return {run};
}
