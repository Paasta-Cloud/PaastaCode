import {defaultAgentWorkflows} from "./default-agent-workflows.mjs";
// First-party, text-only skills. Source links document inspiration only.
const definitions=[
  {
    name:"paasta-rtl-ui",label:"رابط فارسی و RTL",keywords:"رابط کاربری طراحی راست چین UI a11y accessibility",
    description:"طراحی و بازبینی رابط فارسی، راست‌چین، واکنش‌گرا و دسترس‌پذیر.",
    source:"https://github.com/nextlevelbuilder/ui-ux-pro-max-skill",
    instructions:`## RTL interface review
Use this skill when building or reviewing a user interface with Persian or mixed-direction content.
- Locate the project's existing component, typography and theme rules before proposing changes. Reuse its tokens and components instead of bringing in a new UI package.
- Keep layout and visual order distinct. Use logical CSS properties for directional spacing; set direction at the correct container and isolate URLs, codes, model names and other LTR fragments without changing their text.
- Give icons accessible names when they are interactive. Tabs and popovers must expose focus, support keyboard navigation and return focus when dismissed.
- Check keyboard-only use, reduced motion, narrow and wide layouts, and long Persian text beside English labels. Measure overflow rather than hiding it.
- Report what was exercised and what remains unverified. These rules do not grant any installation or network permission.`
  },
  {
    name:"paasta-test-planning",label:"برنامه‌ریزی آزمون",keywords:"تست آزمایش خطا رگرسیون regression QA",
    description:"تعریف سناریوی پذیرش، آزمون رگرسیون و ثبت شواهد قبل از تحویل.",
    source:"https://github.com/DeadInternetStudios/100x-engineer-skill",
    instructions:`## Test planning and regression
Use for normal software changes; respect the project's existing permissions and tooling.
1. Restate the observable behavior, boundaries and non-goals in a short checklist.
2. Pick the smallest stable reproduction and an independent acceptance check. Add fixtures for edge cases, invalid input and the original regression where appropriate.
3. For each change, run the focused local suite. Run the broader suite when module boundaries, shared contracts or launch behavior changed.
4. Distinguish an inspected path, a passing test, a real environment check and a claim that remains unverified. Preserve actionable failure output without retaining secrets or private fixtures.
Do not start a deployment, modify scoring criteria or substitute an unrun plan for validation.`
  },
  {
    name:"paasta-frontend-performance",label:"عملکرد فرانت‌اند",keywords:"سرعت پرفورمنس فرانت performance latency",
    description:"سنجش و بهبود سرعت رابط، بارگذاری و واکنش در موبایل و دسکتاپ.",
    source:"https://github.com/vercel-labs/agent-skills",
    instructions:`## Frontend performance
Start with a user-visible symptom and a reproducible scenario. Measure existing behavior rather than choosing an optimization on instinct.
- Separate network, parsing, rendering, layout and event-handler costs. Inspect the smallest relevant trace; keep measurements scoped to the current project.
- Load bulky optional panels on demand, use stable layout dimensions for media and keep duplicate work off hot input paths. Preserve keyboard focus, scroll anchoring, and the project's existing design.
- Compare before and after under equivalent conditions. Report device, viewport and measurement limits. A synthetic benchmark does not establish a production improvement.
- Recheck correctness and slow-device accessibility. Do not fetch benchmarks, install libraries, or send production data without the applicable permissions.`
  },
  {
    name:"paasta-project-docs",label:"مستندسازی پروژه",keywords:"داکیومنت داکیومنت README documentation changelog",
    description:"نوشتن راهنمای نصب، استفاده، محدودیت‌ها و یادداشت تغییرات قابل‌راستی‌آزمایی.",
    source:"https://github.com/anthropics/skills",
    instructions:`## Project documentation
Write for the reader who has to complete a task, not for the author who already knows the code.
- Confirm commands, version requirements, paths and flags against source and package metadata. Show the quickest verified path, then concise alternatives and failure recovery.
- Use minimal placeholder values. Never include a real credential, user record or hidden internal path in examples.
- Clearly separate shipped behavior, guarded or experimental options, and future work. Include limitations and how the behavior was checked.
- Keep prose and code examples separate, respecting local language and text direction. Verify internal links and exact command spells before completion.`
  }
];
const defaults=Object.freeze(Object.fromEntries([...definitions,...defaultAgentWorkflows].map(item=>[
  item.name,Object.freeze({...item,enabled:true,builtIn:true,files:Object.freeze([])})
])));
export const isDefaultSkill=name=>Object.hasOwn(defaults,name);
export function effectiveSkills(state,{cloud=false}={}){
  const entries={...(state?.skills||{})};
  if(cloud)return entries;
  for(const [name,skill] of Object.entries(defaults))if(!Object.hasOwn(entries,name)){
    entries[name]={...skill,enabled:!Object.hasOwn(state?.defaultSkillOptOut||{},name)||state.defaultSkillOptOut[name]!==true};
  }
  return entries;
}
