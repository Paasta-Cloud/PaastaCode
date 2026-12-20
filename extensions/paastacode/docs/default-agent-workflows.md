# PaastaCode default agent workflows

PaastaCode ships 28 first-party workflows in five groups. Four existing PaastaCode skills remain available for compatibility. The runtime materializes one text-only SKILL.md per enabled skill. The workflows grant no tool permissions and do not install or launch external code. In the V2 chat path, only an explicit current-message selection attaches a bundled workflow; opt-outs and same-name local overrides remain per project and account.

## Provenance

The workflow wording is original to PaastaCode and distributed under the repository's MIT terms. The source URLs shown as references are not installed, executed or copied into the shipped workflow text.

- The [Agent Skills specification](https://agentskills.io/specification) defines directory naming and SKILL.md fields. The [agentskills reference repository](https://github.com/agentskills/agentskills) publishes Apache-2.0 code/spec and separate [documentation terms](https://github.com/agentskills/agentskills/blob/main/docs/LICENSE).
- [Anthropic's examples](https://github.com/anthropics/skills) illustrate per-skill packaging. Licenses are assessed at the individual skill level, not assumed for the collection. For example, [internal-comms](https://github.com/anthropics/skills/blob/main/skills/internal-comms/LICENSE.txt) has Apache-2.0 terms. No Anthropic skill content is embedded.
- [Superpowers](https://github.com/obra/superpowers) is an MIT-licensed example of workflow organization and verification. None of its plugins, commands, or instruction bodies are bundled here.
- [Composio's curated list](https://github.com/ComposioHQ/awesome-claude-skills) and [skills.sh](https://skills.sh/) were used for discovery only. A listing is not a license grant, an installation, or evidence that a workflow is safe to run.
- Operational source links refer to primary documentation, including [Docker Compose](https://docs.docker.com/compose/), [Kubernetes namespaces](https://kubernetes.io/docs/concepts/overview/working-with-objects/namespaces/), and [Prometheus metric types](https://prometheus.io/docs/concepts/metric_types/).

## Verification

The local fixtures cover exact IDs and groups, scenario-specific guidance, materialized file shape, explicit selection, project opt-outs, and the absence of implicit permissions. These are integration and content checks, not claims about model response quality or third-party service availability.