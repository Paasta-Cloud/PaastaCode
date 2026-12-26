const plugin = require("@opencode/plugin");
module.exports = plugin.defineWindow((ctx) => {
  const i18n = ctx.GetService("I18n");
  const toast = ctx.GetService("Toast");
  ctx.AddCommand({
    id: "mcp-status",
    title: i18n.T("paasta.cloud.mcp.title"),
    description: i18n.T("paasta.cloud.mcp.description"),
    slash: { name: "paasta-mcp" },
    run: () => toast.Info(i18n.T("paasta.cloud.mcp.title"), i18n.T("paasta.cloud.mcp.body")),
  });
  ctx.AddCommand({
    id: "deploy-guide",
    title: i18n.T("paasta.cloud.deploy.title"),
    description: i18n.T("paasta.cloud.deploy.description"),
    slash: { name: "paasta-deploy" },
    run: () => toast.Info(i18n.T("paasta.cloud.deploy.title"), i18n.T("paasta.cloud.deploy.body")),
  });
  ctx.AddCommand({
    id: "billing-info",
    title: i18n.T("paasta.cloud.billing.title"),
    description: i18n.T("paasta.cloud.billing.description"),
    slash: { name: "paasta-billing" },
    run: () => toast.Info(i18n.T("paasta.cloud.billing.title"), i18n.T("paasta.cloud.billing.body")),
  });
});
