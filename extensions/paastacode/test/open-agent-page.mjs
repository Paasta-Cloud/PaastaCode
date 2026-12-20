export async function openAgents(page){
  const legacy=page.locator("#agent-page-open"),modern=page.locator('.pc-rail-navigation [data-app-link="agent-page-open"]');
  if(!await legacy.isVisible()&&!await modern.isVisible()&&await page.locator("#menu").isVisible())await page.locator("#menu").click();
  await legacy.or(modern).filter({visible:true}).first().click();
  await page.locator("#agent-page").waitFor();
  const extra=page.locator("#agent-page .work-team-advanced:not([open]) > summary");
  if(await extra.isVisible())await extra.click();
}
export async function closeAgents(page){
  await page.locator("#agent-page-back").click();
  await page.locator("#agent-page").waitFor({state:"hidden"});
}
