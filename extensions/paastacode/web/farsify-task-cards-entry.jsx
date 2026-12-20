import React from "react";
import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import {TaskItem} from "./vendor/farsify/task-list.tsx";

const labels={pending:"در صف",in_progress:"در حال انجام",completed:"انجام شد",cancelled:"لغو شد"};

function AgentTaskItems({tasks}){
  const count=new Map();
  return <>{tasks.map(item=>{
    const occurrence=(count.get(item.content)||0)+1;
    count.set(item.content,occurrence);
    const status=Object.hasOwn(labels,item.status)?item.status:"pending";
    return <li key={JSON.stringify([item.content,occurrence])} className="pc-farsify-agent-task" data-status={status}>
      <span className="sr-only">{item.content}، {labels[status]}</span>
      <TaskItem disabled aria-hidden="true" tabIndex={-1} className="pc-farsify-task-title" label={item.content}
        checked={status==="completed"} size="sm" accent="var(--success)" checkColor="var(--bg)"/>
      <small aria-hidden="true" className="pc-farsify-task-state">{labels[status]}</small>
    </li>;
  })}</>;
}

export function mountFarsifyTasks(host,tasks){
  const root=createRoot(host);
  let live=true;
  const update=value=>{if(live)flushSync(()=>root.render(<AgentTaskItems tasks={value}/>));};
  update(tasks);
  return {update,unmount(){if(live){live=false;root.unmount();}}};
}
