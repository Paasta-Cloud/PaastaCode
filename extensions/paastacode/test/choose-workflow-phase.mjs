// Drive the visible GlideSelect, not the hidden backing select.
export async function chooseWorkflowPhase(page,phase){return chooseWorkbenchOption(page,"#workflow-phase",phase);}
export async function chooseWorkbenchOption(page,selector,phase){
  const workflow=page.locator(selector);
  const trigger=page.locator(selector+" + .pa-workbench-select [role=combobox]");
  const label=await workflow.evaluate((el,value)=>[...el.options].find(option=>option.value===value)?.label,phase);
  if(!label)throw new Error("Missing workflow option: "+phase);
  await trigger.press("Enter");
  await page.getByRole("listbox").filter({visible:true}).getByRole("option",{name:label,exact:true}).click();
  if(await workflow.inputValue()!==phase)throw new Error("Workflow selection did not change");
}
