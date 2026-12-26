const plugin = require("@opencode/plugin");
module.exports = plugin.defineWindow((ctx) => {
  const i18n = ctx.GetService("I18n");
  const toast = ctx.GetService("Toast");
  ctx.AddCommand({
    id: "rtl-check",
    title: i18n.T("paasta.tools.rtl.title"),
    description: i18n.T("paasta.tools.rtl.description"),
    slash: { name: "rtl-check" },
    run: () => toast.Info(i18n.T("paasta.tools.rtl.title"), i18n.T("paasta.tools.rtl.body")),
  });
  ctx.AddCommand({
    id: "test-plan",
    title: i18n.T("paasta.tools.test.title"),
    description: i18n.T("paasta.tools.test.description"),
    slash: { name: "test-plan" },
    run: () => toast.Info(i18n.T("paasta.tools.test.title"), i18n.T("paasta.tools.test.body")),
  });
  ctx.AddCommand({
    id: "perf-check",
    title: i18n.T("paasta.tools.perf.title"),
    description: i18n.T("paasta.tools.perf.description"),
    slash: { name: "perf-check" },
    run: () => toast.Info(i18n.T("paasta.tools.perf.title"), i18n.T("paasta.tools.perf.body")),
  });
  ctx.AddCommand({
    id: "persian-docs",
    title: i18n.T("paasta.tools.docs.title"),
    description: i18n.T("paasta.tools.docs.description"),
    slash: { name: "persian-docs" },
    run: () => toast.Info(i18n.T("paasta.tools.docs.title"), i18n.T("paasta.tools.docs.body")),
  });
});
