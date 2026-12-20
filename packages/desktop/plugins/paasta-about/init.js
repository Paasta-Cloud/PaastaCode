const plugin = require("@opencode/plugin");
module.exports = plugin.defineWindow((ctx) => {
  const i18n = ctx.GetService("I18n");
  const toast = ctx.GetService("Toast");
  ctx.AddCommand({
    id: "about",
    title: i18n.T("paasta.about.title"),
    description: i18n.T("paasta.about.description"),
    slash: { name: "paasta-about" },
    run: () => toast.Info(i18n.T("paasta.about.title"), i18n.T("paasta.about.status")),
  });
});
