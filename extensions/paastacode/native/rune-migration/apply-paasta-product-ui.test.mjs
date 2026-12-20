import assert from "node:assert/strict";
import test from "node:test";
import {transformPaastaProductUi} from "./apply-paasta-product-ui.mjs";

const fixture={
 brand:"pub(crate) fn disconnected_description(address: &str, local: bool) -> String {\n source_body()\n}",
 menu:'    menus.fold(Menu::new(opencode_i18n::t!("desktop.menu.app")).standard(W).remembers_focus().group(opencode_i18n::t!("desktop.menu.app")), |menu, (m, title, sub)| {',
 settings:'    [t!("sidebar.settings"), " \\u{00b7} OpenCode"].concat()',
 connect:'/// Renders the full-window `ConnectServerScreen`\n    let v = machine::view(state);\n    let k = &kit(p);\n        if state.method == Method::Link {\n            // `packages/app/src/servers/connect/screen.css:106`\n            text("opencode pair");',
};
test("branding modifies the actual popup root and window title but preserves stock branches",()=>{
 const out=transformPaastaProductUi(fixture);
 assert.match(out.menu,/Menu::new\(product\).*\.group\(product\)/);
 assert.match(out.menu,/if crate::paasta_brand::enabled\(\) \{ "PaastaCode" \} else \{ opencode_i18n/);
 assert.match(out.settings,/if crate::paasta_brand::enabled\(\) \{ "PaastaCode" \} else \{ "OpenCode" \}/);
});
test("the normal Paasta fallback has separate unset and denied states, without fake success, URL or CLI",()=>{
 const out=transformPaastaProductUi(fixture);
 const userSurface=out.connect.split("/// Renders")[0]+out.brand;
 assert.match(out.connect,/if crate::paasta_brand::enabled\(\) && !crate::paasta_brand::connection_engineering\(\)/);
 assert.match(out.connect,/return paasta_connection_view\(p, has_service, v.error.is_some\(\)\)/);
 assert.match(out.connect,/Method::Link && !crate::paasta_brand::enabled\(\)/);
 assert.match(userSurface,/does not have a service connection/);
 assert.match(userSurface,/service rejected this window/);
 assert.doesNotMatch(userSurface,/opencode pair|127\.0\.0\.1|https?:|Sign in with OpenCode/);
 assert.match(out.brand,/return connection_unreachable\(local\).to_owned\(\)/);
 assert.match(out.brand,/source_body\(\)/);
});
test("an unknown upstream anchor fails without mutating caller input",()=>{
 const broken={...fixture,menu:"unexpected upstream"};
 assert.throws(()=>transformPaastaProductUi(broken),/anchor mismatch/);
 assert.equal(broken.brand,fixture.brand);
});
