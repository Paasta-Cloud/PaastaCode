//! Model picker sections and provider ordering.

use crate::order::{collapse_aliases, dedup_aliases, newest_first, same_name};
use crate::{FAVORITES, FREE, Item, Model, Pickers, RECENT, search, workspace};

use std::sync::atomic::{AtomicU8, Ordering};

/// Active model category tab: 0 = Agent/Chat, 1 = Image, 2 = Video, 3 = Paid (Wallet).
pub(crate) static MODEL_TAB: AtomicU8 = AtomicU8::new(0);
/// Active sort order: 0 = Default, 1 = Cheapest, 2 = Most expensive, 3 = Best value, 4 = Strongest.
pub(crate) static MODEL_SORT: AtomicU8 = AtomicU8::new(0);
/// Active brand filter index (0 = All, 1+ = index into `BRAND_FILTERS`).
pub(crate) static MODEL_BRAND: AtomicU8 = AtomicU8::new(0);

pub(crate) const BRAND_FILTERS: [(&str, &str); 18] = [
    ("", "همه"),
    ("google", "Google"),
    ("openai", "OpenAI"),
    ("anthropic", "Anthropic"),
    ("deepseek", "DeepSeek"),
    ("qwen", "Qwen"),
    ("meta", "Meta"),
    ("z-ai", "GLM"),
    ("minimax", "MiniMax"),
    ("moonshot", "Kimi"),
    ("x-ai", "Grok"),
    ("mistral", "Mistral"),
    ("black-forest", "FLUX"),
    ("bytedance", "ByteDance"),
    ("kling", "Kling"),
    ("wan", "Wan"),
    ("recraft", "Recraft"),
    ("ideogram", "Ideogram"),
];

pub(crate) fn matches_brand(m: &Model, idx: u8) -> bool {
    let Some((prefix, _)) = BRAND_FILTERS.get(idx as usize) else { return true };
    if prefix.is_empty() { return true; }
    let low_id = m.id().to_lowercase();
    let low_name = m.name.to_lowercase();
    low_id.contains(prefix)
        || low_name.contains(prefix)
        || (*prefix == "z-ai" && low_name.contains("glm"))
        || (*prefix == "moonshot" && low_name.contains("kimi"))
        || (*prefix == "x-ai" && low_name.contains("grok"))
        || (*prefix == "bytedance" && (low_name.contains("seedream") || low_name.contains("seedance")))
}

pub(crate) fn model_kind(m: &Model) -> u8 {
    let id = m.id();
    if id.ends_with(":image") || m.name.contains("هر تصویر") {
        1
    } else if id.ends_with(":video") || m.name.contains("هر ثانیه") {
        2
    } else {
        0
    }
}

pub(crate) fn is_credit_model(m: &Model) -> bool {
    (m.name.contains("اشتراکی") || model_credit_weight(m).is_some()) && !m.name.contains("رایگان") && model_kind(m) == 0
}

/// Wallet tab shows ALL non-free chat/coding models (never Image, Video, or OpenCode free models).
pub(crate) fn is_paid_wallet_model(m: &Model) -> bool {
    let low = m.name.to_ascii_lowercase();
    let is_free = m.name.contains("رایگان") || low.contains(" free") || low.ends_with("free") || m.free();
    let is_opencode = m.provider() == "opencode" || m.provider().starts_with("opencode-");
    model_kind(m) == 0 && !is_free && !is_opencode
}

pub(crate) fn model_matches_tab(m: &Model, tab: u8) -> bool {
    if crate::parse_stream::is_blocked_provider(m.provider()) {
        return false;
    }
    match tab {
        3 => is_paid_wallet_model(m),
        4 => is_credit_model(m),
        _ => model_kind(m) == tab,
    }
}

pub(crate) fn model_credit_weight(m: &Model) -> Option<f64> {
    let badge = m.name.split_once(" || ").map(|(_, b)| b).unwrap_or("");
    for part in badge.split(" · ") {
        let p = part.trim();
        if let Some(num) = p.strip_suffix('x') {
            if let Ok(v) = num.parse::<f64>() {
                if v.is_finite() && v >= 0.0 {
                    return Some(v);
                }
            }
        }
    }
    None
}

fn parse_toman_token(raw: &str) -> Option<f64> {
    let trimmed = raw.trim().trim_start_matches('≈').trim();
    let token = trimmed.split_whitespace().next().unwrap_or(trimmed);
    let (num_str, mult) = if let Some(s) = token.strip_suffix('M').or_else(|| token.strip_suffix('m')) {
        (s, 1_000_000.0)
    } else if let Some(s) = token.strip_suffix('K').or_else(|| token.strip_suffix('k')) {
        (s, 1_000.0)
    } else {
        (token, 1.0)
    };
    let cleaned: String = num_str.chars().filter(|c| c.is_ascii_digit() || *c == '.').collect();
    if cleaned.is_empty() {
        return None;
    }
    let v = cleaned.parse::<f64>().ok()?;
    let scaled = v * mult;
    (scaled.is_finite() && scaled >= 0.0).then_some(scaled)
}

pub(crate) fn model_price_toman(m: &Model) -> Option<f64> {
    let badge = m.name.split_once(" || ").map(|(_, b)| b).unwrap_or("");
    for part in badge.split(" · ") {
        let p = part.trim();
        if p == "رایگان" {
            return Some(0.0);
        }
        if let Some((_, rest)) = p.split_once(": ") {
            // Blended 90/10 pricing for chat badges like `1M: 61.4K/410K` (matches PaastaCloud creditWeights).
            if let Some((in_s, out_s)) = rest.split_once('/') {
                if let Some(in_p) = parse_toman_token(in_s) {
                    let out_p = parse_toman_token(out_s).unwrap_or(0.0);
                    let blended = 0.9 * in_p + 0.1 * out_p;
                    if blended.is_finite() && blended > 0.0 {
                        return Some(blended);
                    }
                }
            } else if let Some(single) = parse_toman_token(rest).filter(|v| *v > 0.0) {
                return Some(single);
            }
        }
    }
    None
}

/// Consistent unit key for sorting: uses exact `creditWeights` for credit models when comparing
/// within the credit tab, and 90/10 blended Toman price otherwise so `0.23x` never mixes with `46,592`.
pub(crate) fn model_weight(m: &Model) -> Option<f64> {
    model_price_toman(m).or_else(|| model_credit_weight(m).map(|w| w * 200_000.0))
}

fn sort_key_for_tab(m: &Model, tab: u8) -> Option<f64> {
    if tab == 4 {
        if let Some(cw) = model_credit_weight(m) {
            return Some(cw * 200_000.0);
        }
    }
    model_weight(m)
}

fn strength_score(m: &Model) -> f64 {
    let low = m.name.to_lowercase();
    let mut bonus = 0.0;
    for (kw, s) in [
        // Chat / Agent
        ("opus", 100.0), ("carbon", 96.0), ("gemini 4", 94.0), ("kimi k3.1", 92.0), ("kimi k3", 90.0),
        ("glm 5.4", 88.0), ("deepseek v4 pro", 86.0), ("ultra", 85.0), ("glm 5.3", 82.0), ("pro", 80.0),
        ("gemini 3.8", 80.0), ("max", 78.0), ("minimax m4", 76.0), ("coder", 72.0), ("flash", 55.0),
        ("lite", 40.0), ("35b", 35.0),
        // Image
        ("flux 3", 90.0), ("nano banana 3", 88.0), ("gpt-image", 88.0), ("imagen", 86.0),
        ("muse image 2", 84.0), ("recraft v4", 82.0), ("ideogram", 80.0), ("seedream", 78.0),
        ("mai-image", 74.0), ("krea", 70.0), ("klein", 52.0), ("turbo", 50.0),
        // Video
        ("veo", 95.0), ("sora", 94.0), ("kling", 88.0), ("wan 3.0 prime", 88.0), ("wan 3", 82.0),
        ("gemini omni", 84.0), ("seedance", 80.0), ("grok imagine", 78.0), ("runway", 86.0),
        ("hailuo", 76.0), ("happyhorse", 72.0), ("happywan", 68.0), ("mini", 46.0),
    ] {
        if low.contains(kw) {
            bonus += s;
        }
    }
    let w = model_weight(m).unwrap_or(1.0);
    let norm = if w >= 100.0 { w / 10_000.0 } else { w };
    bonus + norm.log10().max(0.0) * 18.0
}

fn value_score(m: &Model) -> f64 {
    let w = model_weight(m).unwrap_or(1.0).max(0.05);
    let norm = if w >= 100.0 { w / 10_000.0 } else { w };
    strength_score(m) / (norm + 0.5).sqrt()
}

fn cmp_models_by_sort(a: &Model, b: &Model, sort: u8, tab: u8) -> std::cmp::Ordering {
    // In the mixed Paid tab, keep unit types grouped (chat 1M tokens / image / video per sec)
    // so prices with incomparable units are not interleaved.
    if tab == 3 && matches!(sort, 1 | 2) {
        let ord = model_kind(a).cmp(&model_kind(b));
        if ord != std::cmp::Ordering::Equal {
            return ord;
        }
    }
    match sort {
        1 => {
            let wa = sort_key_for_tab(a, tab).unwrap_or(f64::INFINITY);
            let wb = sort_key_for_tab(b, tab).unwrap_or(f64::INFINITY);
            wa.partial_cmp(&wb).unwrap_or(std::cmp::Ordering::Equal)
        }
        2 => {
            let wa = sort_key_for_tab(a, tab).unwrap_or(f64::NEG_INFINITY);
            let wb = sort_key_for_tab(b, tab).unwrap_or(f64::NEG_INFINITY);
            wb.partial_cmp(&wa).unwrap_or(std::cmp::Ordering::Equal)
        }
        3 => value_score(b).partial_cmp(&value_score(a)).unwrap_or(std::cmp::Ordering::Equal),
        4 => strength_score(b).partial_cmp(&strength_score(a)).unwrap_or(std::cmp::Ordering::Equal),
        _ => std::cmp::Ordering::Equal,
    }
}



/// Groups `models` by provider id in the order each provider first appears.
fn group_by_provider<'a>(models: impl IntoIterator<Item = &'a Model>) -> Vec<(String, Vec<&'a Model>)> {
    let mut out: Vec<(String, Vec<&'a Model>)> = Vec::new();
    for m in models {
        match out.iter_mut().find(|(p, _)| p.as_str() == m.provider()) {
            Some((_, list)) => list.push(m),
            None => out.push((m.provider().to_owned(), vec![m])),
        }
    }
    out
}

/// The model list, as Desktop's (`packages/app/src/providers/models/picker-sections.ts`
/// `pickerSections`, `select-dialog.tsx`): with no search, Favorites then Recent lead it, each
/// only when it has a model (with their provider after the name), and their models leave their
/// provider's group, so none is listed twice. Console workspace providers list together at the
/// first managed provider's position (even when a search hides the workspace root). Free models
/// leave their provider for a group of their own, always last (both when browsing and searching).
///
/// A search lists what it finds best first (an exact field match, then prefix, substring, reordered terms or
/// letters in order, with the newest model breaking ties), each provider's models together:
/// [`search::Query::score`] finds a typo as well as a word (t1389), and one model under two ids is
/// listed once.
///
/// With no search, each provider's shown models go newest first and the providers in Desktop's
/// order (`select-dialog.tsx:85-98`, `:496`): its popular ones first, then the rest by name.
pub(crate) fn model_items(pk: &Pickers, current: &str) -> Vec<Item> {
    // Rows are grouped by the provider's id; the header says its name as sent.
    let item = |m: &Model, group: &str, heading: &str, note: bool| Item {
        key: m.key.to_string(), label: m.name.to_string(), group: group.to_owned(), heading: heading.to_owned(),
        note: if note { m.group.to_string() } else { String::new() }, free: m.free(), latest: m.latest(),
        workspace: None,
    };
    let current = &pk.standard_key(current);
    let provider_filter = pk.provider_filter.as_deref();
    let tab = MODEL_TAB.load(Ordering::Relaxed);
    let sort = MODEL_SORT.load(Ordering::Relaxed);
    let brand = MODEL_BRAND.load(Ordering::Relaxed);
    let matches_provider = |m: &Model| !crate::parse_stream::is_blocked_provider(m.provider()) && provider_filter.is_none_or(|p| m.provider() == p) && model_matches_tab(m, tab) && matches_brand(m, brand);
    let searching = !pk.search.text.trim().is_empty();
    let (favorites, recent, raw_groups) = if searching {
        let query = search::Query::new(&pk.search.text);
        let score_model = |m: &Model| query.score(&[m.name.as_ref(), m.group.as_ref(), m.provider(), m.id()]);
        let visible_hits: Vec<(i64, &Model)> = pk.catalog.models.iter()
            .filter(|m| !m.is_speed() && pk.visible(m) && matches_provider(m))
            .filter_map(|m| score_model(m).map(|score| (score, m)))
            .collect();
        let has_named_visible = visible_hits.iter().any(|(score, _)| search::named(*score));
        let hidden_hits: Vec<(i64, &Model)> = pk.catalog.models.iter()
            .filter(|m| pk.discoverable_in_search(m) && matches_provider(m))
            .filter(|m| {
                query.matches_named(&[m.name.as_ref(), m.id()])
                    || (!has_named_visible && query.matches_named(&[m.group.as_ref(), m.provider()]))
            })
            .filter_map(|m| score_model(m).map(|score| (score, m)))
            .collect();
        let hits: Vec<(i64, &Model)> = if has_named_visible {
            visible_hits.into_iter().chain(hidden_hits).collect()
        } else if !hidden_hits.is_empty() {
            hidden_hits
        } else {
            visible_hits
        };
        let mut kept: Vec<(usize, u8, i64, &Model)> = collapse_aliases(hits, current, &pk.prefs)
            .into_iter()
            .enumerate()
            .map(|(seq, (score, m))| {
                let tier = if pk.visible(m) {
                    if search::named(score) { 2 } else { 0 }
                } else if query.exact(&m.name) || query.exact(m.id()) {
                    2
                } else {
                    1
                };
                (seq, tier, score, m)
            })
            .collect();
        kept.sort_unstable_by(|a, b| {
            if sort != 0 {
                cmp_models_by_sort(a.3, b.3, sort, tab).then_with(|| b.1.cmp(&a.1)).then_with(|| b.2.cmp(&a.2)).then_with(|| a.0.cmp(&b.0))
            } else {
                b.1.cmp(&a.1).then_with(|| b.2.cmp(&a.2)).then_with(|| newest_first(a.3, b.3)).then_with(|| a.0.cmp(&b.0))
            }
        });
        if sort != 0 {
            return kept
                .into_iter()
                .map(|(_, _, _, m)| item(m, m.provider(), &m.group, false))
                .collect();
        }
        (Vec::new(), Vec::new(), group_by_provider(kept.into_iter().map(|(_, _, _, m)| m)))
    } else {
        let prefs = &pk.prefs;
        let find = |k: &str| {
            let std_key = pk.standard_key(k);
            pk.catalog.models.find_key(&std_key).filter(|m| !m.is_speed() && pk.visible(m) && matches_provider(m))
        };
        let cur = find(current);
        let favorites = if sort == 0 {
            dedup_aliases(prefs.favorites.iter().filter_map(|k| find(k)), current, prefs)
        } else {
            Vec::new()
        };
        let recent = if sort == 0 {
            dedup_aliases(
                prefs.recent.iter()
                    .filter_map(|k| find(k))
                    .filter(|m| !favorites.iter().any(|f| same_name(m, f)))
                    .map(|m| cur.filter(|c| same_name(m, c)).unwrap_or(m)),
                current,
                prefs,
            )
        } else {
            Vec::new()
        };
        let mut rest: Vec<(usize, &Model)> = dedup_aliases(
            pk.catalog.models.iter()
                .filter(|m| {
                    !m.is_speed()
                        && pk.visible(m)
                        && matches_provider(m)
                        && (sort != 0 || !favorites.iter().chain(&recent).any(|x| same_name(m, x)))
                }),
            current,
            prefs,
        )
        .into_iter()
        .enumerate()
        .collect();
        rest.sort_unstable_by(|&(ia, a), &(ib, b)| {
            if sort != 0 {
                cmp_models_by_sort(a, b, sort, tab).then_with(|| ia.cmp(&ib))
            } else {
                cmp_provider_rank(a, b).then_with(|| newest_first(a, b)).then_with(|| ia.cmp(&ib))
            }
        });
        if sort != 0 {
            return rest
                .into_iter()
                .map(|(_, m)| item(m, m.provider(), &m.group, false))
                .collect();
        }
        (favorites, recent, group_by_provider(rest.into_iter().map(|(_, m)| m)))
    };

    let split = opencode_kit::model::split_free_models(raw_groups);
    let managed = pk.console_provider_ids();
    let first_managed = split.groups.iter().position(|g| managed.contains(&g.category));

    let mut out: Vec<Item> = favorites.iter().map(|m| item(m, FAVORITES, opencode_i18n::t!("dialog.model.favorites"), true))
        .chain(recent.iter().map(|m| item(m, RECENT, opencode_i18n::t!("dialog.model.recent"), true)))
        .collect();
    let mut push_group = |g: &opencode_kit::model::ModelGroup<'_>| {
        out.extend(g.items.iter().map(|m| item(m, m.provider(), &m.group, false)));
    };
    for (idx, group) in split.groups.iter().enumerate() {
        if !managed.contains(&group.category) { push_group(group); }
        else if Some(idx) == first_managed { split.groups.iter().filter(|g| managed.contains(&g.category)).for_each(&mut push_group); }
    }
    if let Some(free) = split.free {
        let heading = opencode_i18n::t!("dialog.model.group.free");
        out.extend(free.items.into_iter().map(|m| item(m, FREE, heading, false)));
    }
    workspace::apply_workspace_grouping(pk, out)
}

/// Desktop's `popularProviders` (`providers/catalog/order.ts`), which lead the list in this order.
// `packages/app/src/providers/catalog/order.ts` (`opencode#66736`).
const POPULAR: [&str; 12] = ["paasta", "paasta-api", "opencode-go", "opencode", "google-ai-plan", "openai", "anthropic", "claude-agent", "github-copilot", "google", "openrouter", "vercel"];

fn cmp_fold(a: &str, b: &str) -> std::cmp::Ordering {
    if a.is_ascii() && b.is_ascii() {
        return a.as_bytes().iter().map(u8::to_ascii_lowercase).cmp(b.as_bytes().iter().map(u8::to_ascii_lowercase));
    }
    if a.contains('Σ') || b.contains('Σ') {
        return a.to_lowercase().cmp(&b.to_lowercase());
    }
    a.chars().flat_map(char::to_lowercase).cmp(b.chars().flat_map(char::to_lowercase))
}

pub(crate) fn cmp_provider_rank(a: &Model, b: &Model) -> std::cmp::Ordering {
    let pa = POPULAR.iter().position(|p| *p == a.provider()).unwrap_or(POPULAR.len());
    let pb = POPULAR.iter().position(|p| *p == b.provider()).unwrap_or(POPULAR.len());
    pa.cmp(&pb).then_with(|| if pa == POPULAR.len() { cmp_fold(&a.group, &b.group) } else { std::cmp::Ordering::Equal })
}
