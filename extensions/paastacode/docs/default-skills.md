# Built-in PaastaCode skills

Ordinary local workspaces include four enabled, text-only PaastaCode skills.
The existing **Skills** page can switch each one off, and the composer can
select an enabled skill with `@skill:<name>`. Opt-outs are preserved per
account and workspace; removing a built-in also disables it and leaves a row
so it can be re-enabled later. Existing workspace skills with the same name
take precedence. Hosted cloud workspaces retain their existing opt-in setup.

| Identifier | Reference project (inspiration only) |
| --- | --- |
| `paasta-rtl-ui` | [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) |
| `paasta-test-planning` | [100x Engineer](https://github.com/DeadInternetStudios/100x-engineer-skill) |
| `paasta-frontend-performance` | [Vercel Agent Skills](https://github.com/vercel-labs/agent-skills) |
| `paasta-project-docs` | [Anthropic Skills](https://github.com/anthropics/skills) |

Instructions are original PaastaCode text. No external skill packages,
scripts, hooks, installers, dependencies, or remote rules are bundled or
downloaded. Enabled instructions are materialized by the existing engine
integration in its managed private skill directory. These instructions do not
grant tools or override workspace approvals.
