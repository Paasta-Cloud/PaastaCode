package ai.opencode.app.paasta

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.BufferedReader
import java.io.InputStreamReader
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.math.log10
import kotlin.math.sqrt

const val PAASTA_PREFS = "paasta_standalone"
const val KEY_API = "ai_key"
const val KEY_TOKEN = "oauth_token"
const val KEY_MODEL = "selected_model"
const val KEY_SESSIONS = "sessions_json_v2"
const val KEY_DARK = "dark_mode_override" // "dark", "light", ""
const val KEY_LANG = "lang_override" // "auto", "fa", "en"
const val KEY_MODE = "default_mode" // "build", "plan"
const val KEY_THINK = "default_think" // "default", "low", "medium", "high"
const val KEY_AUTO_COMPACT = "auto_compact"
const val KEY_ACTIVE_FOLDER = "active_folder_uri"
const val KEY_RECENT_FOLDERS = "recent_folders_json"
const val KEY_MCP_SERVERS = "mcp_servers_json"
const val KEY_BUILTIN_FILES = "builtin_tool_files"
const val KEY_BUILTIN_WEB = "builtin_tool_web"
const val KEY_BUILTIN_DEVICE = "builtin_tool_device"
const val KEY_SKILLS = "custom_skills_json"
const val KEY_DISABLED_SKILLS = "disabled_skills_csv"

const val PAASTA_ORIGIN = "https://console.paasta.cloud"
const val PAASTA_AI_BASE = "$PAASTA_ORIGIN/api/ai/v1"
val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
val paastaJson = Json { ignoreUnknownKeys = true }

val standaloneHttp: OkHttpClient by lazy {
    OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .build()
}

enum class AgentMode(val id: String) {
    BUILD("build"),
    PLAN("plan");

    companion object {
        fun fromId(raw: String?): AgentMode = if (raw == "plan") PLAN else BUILD
    }
}

enum class ReasoningEffort(val id: String) {
    DEFAULT("default"),
    LOW("low"),
    MEDIUM("medium"),
    HIGH("high");

    companion object {
        fun fromId(raw: String?): ReasoningEffort = when (raw) {
            "low" -> LOW
            "medium" -> MEDIUM
            "high" -> HIGH
            else -> DEFAULT
        }
    }
}

enum class ModelKind { CHAT, IMAGE, VIDEO }
enum class ModelTab { ALL_CHAT, CREDIT, WALLET, IMAGE, VIDEO }
enum class ModelSort { DEFAULT, CHEAPEST, PRICIEST, BEST_VALUE, STRONGEST }

data class PaastaModel(
    val id: String,
    val label: String,
    val kind: ModelKind,
    val isFree: Boolean,
    val isCreditPlan: Boolean,
    val creditWeight: Double,
    val isWallet: Boolean,
    val inputPrice: Double?,
    val outputPrice: Double?,
    val pricePerImage: Double?,
    val pricePerSecond: Double?,
    val contextLength: Int,
    val maxOutputTokens: Int,
    val hasImage: Boolean,
    val hasFile: Boolean,
    val hasAudio: Boolean,
    val hasVideo: Boolean,
    val hasThink: Boolean,
    val hasTools: Boolean,
    val source: String, // "connection", "api", "image", "video"
) {
    val blendedPrice: Double
        get() = when (kind) {
            ModelKind.CHAT -> {
                if (isFree) 0.0
                else if (inputPrice != null || outputPrice != null) {
                    (inputPrice ?: 0.0) * 0.9 + (outputPrice ?: 0.0) * 0.1
                } else 9_999_999.0
            }
            ModelKind.IMAGE -> pricePerImage ?: 9_999_999.0
            ModelKind.VIDEO -> pricePerSecond ?: 9_999_999.0
        }
}

data class AccountSummary(
    val name: String = "",
    val email: String = "",
    val walletToman: Long? = null,
    val quota5hPct: Float? = null,
    val quota5hText: String = "",
    val quotaWeekPct: Float? = null,
    val quotaWeekText: String = "",
    val planName: String = "",
)

data class ChatMsg(
    val role: String, // "user", "assistant", "tool"
    val text: String,
    val model: String = "",
    val toolName: String = "",
    val imageUrl: String = "",
)

data class ChatSession(
    val id: String,
    val title: String,
    val updatedAt: Long,
    val messages: List<ChatMsg>,
    val folderUri: String = "",
    val mode: String = "build",
    val effort: String = "default",
)

data class SavedFolder(
    val uri: String,
    val name: String,
    val lastOpened: Long,
)

data class McpServerConfig(
    val id: String,
    val name: String,
    val url: String,
    val token: String = "",
    val enabled: Boolean = true,
)

data class PaastaSkill(
    val id: String,
    val name: String,
    val trigger: String,
    val descFa: String,
    val descEn: String,
    val prompt: String,
    val builtIn: Boolean = false,
)

val BUILTIN_ANDROID_SKILLS = listOf(
    PaastaSkill(
        id = "builtin-review",
        name = "Code Review",
        trigger = "review",
        descFa = "بررسی دقیق باگ‌ها، امنیت و کیفیت کد",
        descEn = "Deep review for bugs, security, and maintainability",
        prompt = "Perform a strict, practical code review. Flag concrete bugs, edge cases, security risks, and performance issues with exact fixes.",
        builtIn = true,
    ),
    PaastaSkill(
        id = "builtin-debug",
        name = "Debug & Fix",
        trigger = "debug",
        descFa = "ریشه‌یابی خطا و ارائهٔ اصلاح حداقلی",
        descEn = "Trace root cause and provide minimal targeted fix",
        prompt = "Diagnose the root cause systematically before proposing changes. Give the smallest safe fix and explain how to verify it.",
        builtIn = true,
    ),
    PaastaSkill(
        id = "builtin-plan",
        name = "Mobile Plan",
        trigger = "plan",
        descFa = "طراحی نقشهٔ راه مرحله‌به‌مرحله بدون تغییر فایل",
        descEn = "Step-by-step architecture & implementation plan",
        prompt = "Design a clear, numbered implementation plan with file boundaries, risks, edge cases, and verification steps. Do not modify files.",
        builtIn = true,
    ),
    PaastaSkill(
        id = "builtin-android-ui",
        name = "Compose UI",
        trigger = "compose",
        descFa = "ساخت رابط کاربری مدرن Jetpack Compose و RTL",
        descEn = "Modern Jetpack Compose UI with RTL/LTR & motion polish",
        prompt = "Design idiomatic Jetpack Compose UI using Material 3, responsive layouts, proper RTL/LTR mirroring, accessibility, and smooth animations.",
        builtIn = true,
    ),
    PaastaSkill(
        id = "builtin-refactor",
        name = "Clean Refactor",
        trigger = "refactor",
        descFa = "ساده‌سازی و ماژولار کردن کد بدون تغییر رفتار",
        descEn = "Simplify and modularize code without changing behavior",
        prompt = "Refactor for clarity, minimal duplication, and single responsibility while preserving exact public behavior and APIs.",
        builtIn = true,
    ),
    PaastaSkill(
        id = "builtin-git",
        name = "Git / Termux",
        trigger = "git",
        descFa = "دستورهای امن Git و اسکریپت‌های Termux روی اندروید",
        descEn = "Safe Git commands and Termux shell workflows on Android",
        prompt = "Provide concise, safe Git and Termux commands tailored for running on Android. Avoid destructive commands without warnings.",
        builtIn = true,
    ),
    PaastaSkill(
        id = "builtin-tests",
        name = "Unit Tests",
        trigger = "test",
        descFa = "نوشتن تست‌های واحد واقعی و دقیق",
        descEn = "Write focused unit tests for real behavior",
        prompt = "Write clean, deterministic unit tests covering the happy path, boundary conditions, and failure cases.",
        builtIn = true,
    ),
    PaastaSkill(
        id = "builtin-docs-fa",
        name = "Persian Docs",
        trigger = "docs",
        descFa = "مستندسازی شفاف و روان به فارسی و انگلیسی",
        descEn = "Clear bilingual README and inline documentation",
        prompt = "Write crisp, accurate documentation preserving code identifiers, paths, and commands verbatim while explaining clearly in Persian or the user's language.",
        builtIn = true,
    ),
    PaastaSkill(
        id = "builtin-article",
        name = "Article Writer",
        trigger = "article",
        descFa = "نگارش مقالهٔ ساختارمند، تحلیلی و مستند",
        descEn = "Structured, research-grade article writing with clear headings",
        prompt = "Write a well-structured, insightful, publication-ready article with a strong headline, concise intro, logical H2/H3 sections, concrete examples, and a sharp conclusion. Never invent citations; flag unverified claims clearly.",
        builtIn = true,
    ),
    PaastaSkill(
        id = "builtin-content",
        name = "Content & Copy",
        trigger = "content",
        descFa = "تولید محتوای شبکه‌های اجتماعی، کپشن، سناریو و کپی‌رایتینگ",
        descEn = "Engaging social content, captions, scripts, and marketing copy",
        prompt = "Produce compelling, natural, audience-focused content (hook, core message, clear CTA). Avoid clichés and adapt tone cleanly for Persian or English readers.",
        builtIn = true,
    ),
    PaastaSkill(
        id = "builtin-edit",
        name = "Translate & Edit",
        trigger = "edit",
        descFa = "ترجمهٔ طبیعی و ویراستاری ادبی و فنی متن",
        descEn = "Natural translation and crisp proofreading/editing",
        prompt = "Translate or proofread preserving exact technical terms, names, and intent while making prose fluent, natural, and error-free. Briefly note meaningful edits when helpful.",
        builtIn = true,
    ),
)

// Exact 18 Desktop brand filters matching crates/opencode-pickers/src/host/models.rs
val PAASTA_BRANDS: List<Pair<String, String>> = listOf(
    "" to "All",
    "google" to "Google",
    "openai" to "OpenAI",
    "anthropic" to "Anthropic",
    "deepseek" to "DeepSeek",
    "qwen" to "Qwen",
    "meta" to "Meta",
    "z-ai" to "Z-AI / GLM",
    "minimax" to "MiniMax",
    "moonshot" to "Moonshot / Kimi",
    "x-ai" to "xAI / Grok",
    "mistral" to "Mistral",
    "black-forest" to "Black Forest",
    "bytedance" to "ByteDance",
    "kling" to "Kling",
    "wan" to "Wan",
    "recraft" to "Recraft",
    "ideogram" to "Ideogram",
)

fun matchesBrand(model: PaastaModel, brandKey: String): Boolean {
    if (brandKey.isEmpty()) return true
    val hay = "${model.id} ${model.label}".lowercase(Locale.ROOT)
    return when (brandKey) {
        "z-ai" -> hay.contains("z-ai") || hay.contains("glm") || hay.contains("zhipu")
        "moonshot" -> hay.contains("moonshot") || hay.contains("kimi")
        "x-ai" -> hay.contains("x-ai") || hay.contains("grok")
        "bytedance" -> hay.contains("bytedance") || hay.contains("seedream") || hay.contains("seedance")
        "black-forest" -> hay.contains("black-forest") || hay.contains("flux")
        else -> hay.contains(brandKey)
    }
}

private fun strengthScore(m: PaastaModel): Double {
    val id = m.id.lowercase(Locale.ROOT)
    var tier = 40.0
    if (listOf("opus", "o3", "gpt-5", "gpt-4.5", "gemini-2.5-pro", "gemini-3", "deepseek-r1", "claude-4", "claude-sonnet-4", "qwen3-max").any { id.contains(it) }) {
        tier = 92.0
    } else if (listOf("sonnet", "gpt-4o", "o4", "deepseek-v3", "deepseek-v4", "qwen3", "qwen4", "grok-3", "grok-4", "kimi-k2", "glm-5", "minimax-m3", "gemini-2.5-flash").any { id.contains(it) }) {
        tier = 76.0
    } else if (listOf("mini", "flash", "haiku", "nano", "lite", "small").any { id.contains(it) }) {
        tier = 58.0
    }
    if (m.hasThink) tier += 6.0
    if (m.hasTools) tier += 4.0
    if (m.hasImage) tier += 3.0
    val normPrice = (m.blendedPrice / 100_000.0).coerceIn(0.01, 1000.0)
    return tier + log10(normPrice + 1.0) * 18.0
}

fun sortPaastaModels(models: List<PaastaModel>, sort: ModelSort, onCreditTab: Boolean): List<PaastaModel> {
    fun effectiveCost(m: PaastaModel): Double =
        if (onCreditTab && m.isCreditPlan) m.creditWeight * 200_000.0 else m.blendedPrice

    return when (sort) {
        ModelSort.DEFAULT -> models.sortedWith(
            compareBy<PaastaModel>(
                { if (it.isCreditPlan) 0 else if (it.isFree) 1 else 2 },
                { effectiveCost(it) },
                { it.label.lowercase(Locale.ROOT) },
            ),
        )
        ModelSort.CHEAPEST -> models.sortedWith(compareBy({ effectiveCost(it) }, { it.label.lowercase(Locale.ROOT) }))
        ModelSort.PRICIEST -> models.sortedWith(compareByDescending<PaastaModel> { effectiveCost(it) }.thenBy { it.label.lowercase(Locale.ROOT) })
        ModelSort.BEST_VALUE -> models.sortedByDescending { m ->
            val norm = (effectiveCost(m) / 200_000.0).coerceAtLeast(0.0)
            strengthScore(m) / sqrt(norm + 0.5)
        }
        ModelSort.STRONGEST -> models.sortedByDescending { strengthScore(it) }
    }
}

fun pickDefaultModelId(models: List<PaastaModel>): String {
    val chat = models.filter { it.kind == ModelKind.CHAT }
    if (chat.isEmpty()) return models.firstOrNull()?.id.orEmpty()
    val preferred = listOf("qwen/qwen4-35b-a3b", "minimax/minimax-m3.1-flash", "deepseek/deepseek-v4.1-flash-1214")
    for (p in preferred) {
        chat.firstOrNull { it.id == p || it.id.endsWith("/$p") }?.let { return it.id }
    }
    return chat.minByOrNull { it.blendedPrice }?.id ?: chat.first().id
}

fun formatTomanShort(value: Double): String {
    val v = value.coerceAtLeast(0.0)
    return when {
        v >= 1_000_000.0 -> {
            val s = String.format(Locale.US, "%.2f", v / 1_000_000.0).trimEnd('0').trimEnd('.')
            "${s}M"
        }
        v >= 100_000.0 -> "${String.format(Locale.US, "%.0f", v / 1_000.0)}K"
        v >= 1_000.0 -> {
            val s = String.format(Locale.US, "%.1f", v / 1_000.0).trimEnd('0').trimEnd('.')
            "${s}K"
        }
        else -> String.format(Locale.US, "%,d", kotlin.math.round(v).toLong())
    }
}

fun formatCreditWeight(weight: Double): String {
    val rounded = kotlin.math.round(weight * 100.0) / 100.0
    val s = if (rounded % 1.0 == 0.0) {
        rounded.toInt().toString()
    } else {
        String.format(Locale.US, "%.2f", rounded).trimEnd('0').trimEnd('.')
    }
    return "${s}×"
}

fun formatTomanFull(value: Long): String = String.format(Locale.US, "%,d", value)

// ---------- Persistence ----------

fun saveSessions(prefs: SharedPreferences, list: List<ChatSession>) {
    val arr = buildJsonArray {
        list.take(40).forEach { s ->
            addJsonObject {
                put("id", s.id)
                put("title", s.title)
                put("updatedAt", s.updatedAt)
                put("folderUri", s.folderUri)
                put("mode", s.mode)
                put("effort", s.effort)
                putJsonArray("messages") {
                    s.messages.takeLast(100).forEach { m ->
                        addJsonObject {
                            put("role", m.role)
                            put("text", m.text)
                            put("model", m.model)
                            put("toolName", m.toolName)
                            put("imageUrl", m.imageUrl)
                        }
                    }
                }
            }
        }
    }
    prefs.edit().putString(KEY_SESSIONS, arr.toString()).apply()
}

fun loadSessions(prefs: SharedPreferences): List<ChatSession> {
    val raw = prefs.getString(KEY_SESSIONS, null) ?: return emptyList()
    return runCatching {
        paastaJson.parseToJsonElement(raw).jsonArray.mapNotNull { item ->
            val o = item.jsonObject
            val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val title = o["title"]?.jsonPrimitive?.contentOrNull.orEmpty()
            val updated = o["updatedAt"]?.jsonPrimitive?.longOrNull ?: 0L
            val folderUri = o["folderUri"]?.jsonPrimitive?.contentOrNull.orEmpty()
            val mode = o["mode"]?.jsonPrimitive?.contentOrNull ?: "build"
            val effort = o["effort"]?.jsonPrimitive?.contentOrNull ?: "default"
            val msgs = o["messages"]?.jsonArray?.mapNotNull { mi ->
                val mo = mi.jsonObject
                val r = mo["role"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                ChatMsg(
                    role = r,
                    text = mo["text"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                    model = mo["model"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                    toolName = mo["toolName"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                    imageUrl = mo["imageUrl"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                )
            }.orEmpty()
            ChatSession(id, title, updated, msgs, folderUri, mode, effort)
        }
    }.getOrDefault(emptyList())
}

fun loadRecentFolders(prefs: SharedPreferences): List<SavedFolder> {
    val raw = prefs.getString(KEY_RECENT_FOLDERS, null) ?: return emptyList()
    return runCatching {
        paastaJson.parseToJsonElement(raw).jsonArray.mapNotNull { el ->
            val o = el.jsonObject
            val uri = o["uri"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val name = o["name"]?.jsonPrimitive?.contentOrNull ?: uri.substringAfterLast('/')
            SavedFolder(uri, name, o["lastOpened"]?.jsonPrimitive?.longOrNull ?: 0L)
        }
    }.getOrDefault(emptyList())
}

fun saveRecentFolders(prefs: SharedPreferences, list: List<SavedFolder>) {
    val arr = buildJsonArray {
        list.take(12).forEach { f ->
            addJsonObject {
                put("uri", f.uri)
                put("name", f.name)
                put("lastOpened", f.lastOpened)
            }
        }
    }
    prefs.edit().putString(KEY_RECENT_FOLDERS, arr.toString()).apply()
}

fun loadMcpServers(prefs: SharedPreferences): List<McpServerConfig> {
    val raw = prefs.getString(KEY_MCP_SERVERS, null) ?: return emptyList()
    return runCatching {
        paastaJson.parseToJsonElement(raw).jsonArray.mapNotNull { el ->
            val o = el.jsonObject
            val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val name = o["name"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val url = o["url"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            McpServerConfig(
                id = id,
                name = name,
                url = url,
                token = o["token"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                enabled = o["enabled"]?.jsonPrimitive?.booleanOrNull ?: true,
            )
        }
    }.getOrDefault(emptyList())
}

fun saveMcpServers(prefs: SharedPreferences, list: List<McpServerConfig>) {
    val arr = buildJsonArray {
        list.forEach { s ->
            addJsonObject {
                put("id", s.id)
                put("name", s.name)
                put("url", s.url)
                put("token", s.token)
                put("enabled", s.enabled)
            }
        }
    }
    prefs.edit().putString(KEY_MCP_SERVERS, arr.toString()).apply()
}

fun loadCustomSkills(prefs: SharedPreferences): List<PaastaSkill> {
    val raw = prefs.getString(KEY_SKILLS, null) ?: return emptyList()
    return runCatching {
        paastaJson.parseToJsonElement(raw).jsonArray.mapNotNull { el ->
            val o = el.jsonObject
            val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val name = o["name"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val trigger = o["trigger"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            PaastaSkill(
                id = id,
                name = name,
                trigger = trigger,
                descFa = o["descFa"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                descEn = o["descEn"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                prompt = o["prompt"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                builtIn = false,
            )
        }
    }.getOrDefault(emptyList())
}

fun saveCustomSkills(prefs: SharedPreferences, list: List<PaastaSkill>) {
    val arr = buildJsonArray {
        list.filter { !it.builtIn }.forEach { sk ->
            addJsonObject {
                put("id", sk.id)
                put("name", sk.name)
                put("trigger", sk.trigger)
                put("descFa", sk.descFa)
                put("descEn", sk.descEn)
                put("prompt", sk.prompt)
            }
        }
    }
    prefs.edit().putString(KEY_SKILLS, arr.toString()).apply()
}

// ---------- PaastaCloud Auth & Desktop-Parity Model APIs ----------

suspend fun startDeviceLogin(): Pair<String, String>? = withContext(Dispatchers.IO) {
    runCatching {
        val body = buildJsonObject {
            put("clientId", "paastacode")
            put("clientName", "PaastaCode Android")
        }.toString().toRequestBody(JSON_MEDIA)
        val req = Request.Builder().url("$PAASTA_ORIGIN/api/cli/device").post(body).build()
        standaloneHttp.newCall(req).execute().use { resp ->
            if (resp.code !in 200..299) return@withContext null
            val obj = paastaJson.parseToJsonElement(resp.body?.string() ?: return@withContext null).jsonObject
            val code = obj["deviceCode"]?.jsonPrimitive?.contentOrNull ?: return@withContext null
            val uri = obj["verificationUriComplete"]?.jsonPrimitive?.contentOrNull ?: return@withContext null
            if (!uri.startsWith("$PAASTA_ORIGIN/cli/authorize")) return@withContext null
            code to uri
        }
    }.getOrNull()
}

suspend fun pollDeviceToken(deviceCode: String): String? = withContext(Dispatchers.IO) {
    repeat(120) {
        val token = runCatching {
            val body = buildJsonObject { put("deviceCode", deviceCode) }.toString().toRequestBody(JSON_MEDIA)
            val req = Request.Builder().url("$PAASTA_ORIGIN/api/cli/device/token").post(body).build()
            standaloneHttp.newCall(req).execute().use { resp ->
                val raw = resp.body?.string().orEmpty()
                val obj = runCatching { paastaJson.parseToJsonElement(raw).jsonObject }.getOrNull()
                val err = obj?.get("error")?.jsonPrimitive?.contentOrNull
                if (err == "authorization_pending" || err == "slow_down" || resp.code in listOf(408, 425, 429) || resp.code >= 500) {
                    return@use null
                }
                obj?.get("token")?.jsonPrimitive?.contentOrNull?.takeIf { it.startsWith("paasta_") }
            }
        }.getOrNull()
        if (token != null) return@withContext token
        delay(2000L)
    }
    null
}

suspend fun fetchAiKey(oauthToken: String): String? = withContext(Dispatchers.IO) {
    if (oauthToken.isBlank()) return@withContext null
    // Match Desktop: try POST first to ensure key provisioning, then fallback GET
    for (isPost in listOf(true, false)) {
        val key = runCatching {
            val builder = Request.Builder()
                .url("$PAASTA_ORIGIN/api/paastacode/connection")
                .header("Authorization", "Bearer $oauthToken")
            val req = if (isPost) builder.post("{}".toRequestBody(JSON_MEDIA)).build() else builder.get().build()
            standaloneHttp.newCall(req).execute().use { resp ->
                if (resp.code !in 200..299) return@use null
                val obj = paastaJson.parseToJsonElement(resp.body?.string() ?: return@use null).jsonObject
                obj["key"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
                    ?: obj["apiKey"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
            }
        }.getOrNull()
        if (!key.isNullOrBlank()) return@withContext key
    }
    null
}

private fun JsonObject.str(vararg keys: String): String? {
    for (k in keys) {
        val v = this[k]?.jsonPrimitive?.contentOrNull
        if (!v.isNullOrBlank()) return v
    }
    return null
}

private fun JsonObject.dbl(vararg keys: String): Double? {
    for (k in keys) {
        val p = this[k]?.jsonPrimitive ?: continue
        p.doubleOrNull?.let { return it }
        p.contentOrNull?.toDoubleOrNull()?.let { return it }
    }
    return null
}

private fun JsonObject.bool(vararg keys: String): Boolean? {
    for (k in keys) {
        val p = this[k]?.jsonPrimitive ?: continue
        p.booleanOrNull?.let { return it }
    }
    return null
}

private fun parseChatModelRow(
    o: JsonObject,
    source: String,
    creditWeights: Map<String, Double>,
): PaastaModel? {
    val id = o.str("id", "model", "slug") ?: return null
    if (id.startsWith("opencode/") || id.startsWith("opencode-go/") || id == "big-pickle") return null
    if (o.bool("available") == false) return null
    val avail = o.str("availability")?.lowercase(Locale.ROOT)
    if (avail in listOf("unavailable", "disabled", "deprecated", "retired")) return null
    val ep = o.str("endpoint", "type")?.lowercase(Locale.ROOT)
    if (ep in listOf("decisions", "image", "video", "audio", "rerank", "embedding")) return null

    val rawLabel = o.str("name", "display_name", "displayName") ?: id
    val label = rawLabel
        .removePrefix("PaastaCloud:")
        .removePrefix("PaastaCloud ")
        .removePrefix("paasta/")
        .trim()
        .ifEmpty { id }

    val isFree = o.bool("customer_free", "free") == true || id.endsWith(":free")
    val fromSub = o.bool("from_coding_sub", "codingSubscription", "in_subscription", "subscription") == true ||
        creditWeights.containsKey(id) ||
        source == "connection"
    val isCreditPlan = !isFree && fromSub && (source == "connection" || o.bool("from_coding_sub", "codingSubscription") == true)
    val weight = creditWeights[id] ?: o.dbl("credit_weight", "creditWeight") ?: 1.0
    val isWallet = !isFree && !isCreditPlan

    val inputPrice = o.dbl("input_toman_per_million", "inputPrice", "input_price")
        ?: o["pricing"]?.let { runCatching { it.jsonObject.dbl("input_toman_per_million", "prompt") }.getOrNull() }
    val outputPrice = o.dbl("output_toman_per_million", "outputPrice", "output_price")
        ?: o["pricing"]?.let { runCatching { it.jsonObject.dbl("output_toman_per_million", "completion") }.getOrNull() }

    val mods = o["input_modalities"]?.let { el ->
        runCatching { el.jsonArray.mapNotNull { it.jsonPrimitive.contentOrNull?.lowercase(Locale.ROOT) } }.getOrNull()
    }.orEmpty()
    val hasImage = mods.any { it.contains("image") }
    val hasFile = mods.any { it == "file" || it == "pdf" }
    val hasAudio = mods.any { it.contains("audio") }
    val hasVideo = mods.any { it.contains("video") }

    val params = o["supported_parameters"]?.let { el ->
        runCatching { el.jsonArray.mapNotNull { it.jsonPrimitive.contentOrNull?.lowercase(Locale.ROOT) } }.getOrNull()
    }.orEmpty()
    val hasTools = if (params.isEmpty()) true else params.contains("tools")
    val hasThink = params.contains("reasoning_effort") || params.contains("reasoning") ||
        o.bool("reasoning", "supports_reasoning") == true ||
        id.contains("r1") || id.contains("o3") || id.contains("o4") || id.contains("thinking")

    val ctxRaw = o["context_length"]?.jsonPrimitive?.intOrNull
        ?: o["contextLength"]?.jsonPrimitive?.intOrNull ?: 131_072
    val ctx = when {
        isCreditPlan && id.contains("qwen4-35b-a3b") -> minOf(ctxRaw, 112_000)
        isCreditPlan -> minOf(ctxRaw, 192_000)
        else -> ctxRaw
    }
    val maxOutRaw = o["max_output_tokens"]?.jsonPrimitive?.intOrNull
        ?: o["maxOutputTokens"]?.jsonPrimitive?.intOrNull ?: 16_384
    val maxOut = minOf(ctx, if (maxOutRaw >= 1024) maxOutRaw else 16_384)

    return PaastaModel(
        id = id,
        label = label,
        kind = ModelKind.CHAT,
        isFree = isFree,
        isCreditPlan = isCreditPlan,
        creditWeight = weight,
        isWallet = isWallet,
        inputPrice = inputPrice,
        outputPrice = outputPrice,
        pricePerImage = null,
        pricePerSecond = null,
        contextLength = ctx,
        maxOutputTokens = maxOut,
        hasImage = hasImage,
        hasFile = hasFile,
        hasAudio = hasAudio,
        hasVideo = hasVideo,
        hasThink = hasThink,
        hasTools = hasTools,
        source = source,
    )
}

private fun parseImageModelRow(o: JsonObject): PaastaModel? {
    val id = o.str("id", "model", "slug") ?: return null
    if (o.bool("available") == false) return null
    val label = (o.str("name", "display_name") ?: id).removePrefix("PaastaCloud:").trim().ifEmpty { id }
    val low = id.lowercase(Locale.ROOT)
    val fallbackPrice = when {
        low.contains("pro") || low.contains("ultra") -> 14_500.0
        low.contains("schnell") || low.contains("turbo") || low.contains("flash") -> 3_200.0
        low.contains("dev") || low.contains("flux") -> 5_500.0
        else -> 7_500.0
    }
    val price = o.dbl("price_toman_per_image", "pricePerImage", "toman_per_image") ?: fallbackPrice
    val mods = o["input_modalities"]?.let { el ->
        runCatching { el.jsonArray.mapNotNull { it.jsonPrimitive.contentOrNull?.lowercase(Locale.ROOT) } }.getOrNull()
    }.orEmpty()
    return PaastaModel(
        id = id, label = label, kind = ModelKind.IMAGE,
        isFree = false, isCreditPlan = false, creditWeight = 0.0, isWallet = true,
        inputPrice = null, outputPrice = null, pricePerImage = price, pricePerSecond = null,
        contextLength = 0, maxOutputTokens = 0,
        hasImage = mods.contains("image"), hasFile = false, hasAudio = false, hasVideo = false,
        hasThink = false, hasTools = false, source = "image",
    )
}

private fun parseVideoModelRow(o: JsonObject): PaastaModel? {
    val id = o.str("id", "model", "slug") ?: return null
    if (o.bool("available") == false) return null
    val label = (o.str("name", "display_name") ?: id).removePrefix("PaastaCloud:").trim().ifEmpty { id }
    val low = id.lowercase(Locale.ROOT)
    val tariffSingle = o["video_tariff"]?.let { runCatching { it.jsonObject.dbl("tomanPerSecond", "toman_per_second") }.getOrNull() }
    val tariffMin = o["video_tariffs"]?.let { el ->
        runCatching { el.jsonArray.mapNotNull { it.jsonObject.dbl("tomanPerSecond", "toman_per_second") }.minOrNull() }.getOrNull()
    }
    val fallback = when {
        low.contains("pro") || low.contains("veo") -> 26_000.0
        low.contains("fast") || low.contains("lite") -> 9_500.0
        else -> 16_500.0
    }
    val price = o.dbl("toman_per_second", "price_toman_per_second", "pricePerSecond")
        ?: tariffSingle ?: tariffMin ?: fallback
    val mods = o["input_modalities"]?.let { el ->
        runCatching { el.jsonArray.mapNotNull { it.jsonPrimitive.contentOrNull?.lowercase(Locale.ROOT) } }.getOrNull()
    }.orEmpty()
    return PaastaModel(
        id = id, label = label, kind = ModelKind.VIDEO,
        isFree = false, isCreditPlan = false, creditWeight = 0.0, isWallet = true,
        inputPrice = null, outputPrice = null, pricePerImage = null, pricePerSecond = price,
        contextLength = 0, maxOutputTokens = 0,
        hasImage = mods.contains("image"), hasFile = false, hasAudio = false, hasVideo = true,
        hasThink = false, hasTools = false, source = "video",
    )
}

/**
 * Exact Desktop-parity catalog loader:
 * 1) GET /api/paastacode/connection (OAuth token) -> credit/subscription chat models + creditWeights
 * 2) GET /api/ai/v1/models (aiKey) -> full live wallet/free/chat models
 * 3) GET /api/ai/v1/images (aiKey) -> image generation models
 * 4) GET /api/ai/v1/videos/models (aiKey) -> video generation models
 */
suspend fun fetchPaastaCatalog(oauthToken: String, aiKey: String): List<PaastaModel> = withContext(Dispatchers.IO) {
    val byKey = LinkedHashMap<String, PaastaModel>()
    val creditWeights = LinkedHashMap<String, Double>()

    // 1) Connection endpoint (OAuth subscription models & weights)
    if (oauthToken.isNotBlank()) {
        runCatching {
            val req = Request.Builder()
                .url("$PAASTA_ORIGIN/api/paastacode/connection")
                .header("Authorization", "Bearer $oauthToken")
                .get()
                .build()
            standaloneHttp.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use
                val obj = paastaJson.parseToJsonElement(resp.body?.string() ?: return@use).jsonObject
                obj["creditWeights"]?.let { el ->
                    runCatching {
                        val root = el.jsonObject
                        val mapObj = root["weights"]?.let { runCatching { it.jsonObject }.getOrNull() } ?: root
                        mapObj.forEach { (k, v) ->
                            v.jsonPrimitive.doubleOrNull?.let { creditWeights[k] = it }
                        }
                    }
                }
                val rows = obj["models"]?.let { runCatching { it.jsonArray }.getOrNull() }.orEmpty()
                rows.forEach { el ->
                    runCatching { parseChatModelRow(el.jsonObject, "connection", creditWeights) }.getOrNull()?.let { m ->
                        byKey["chat:${m.id}"] = m
                    }
                }
            }
        }
    }

    // 2) Full /api/ai/v1/models (Wallet + Free + fallback Chat)
    val apiBearer = aiKey.ifBlank { oauthToken }
    if (apiBearer.isNotBlank()) {
        runCatching {
            val req = Request.Builder()
                .url("$PAASTA_AI_BASE/models")
                .header("Authorization", "Bearer $apiBearer")
                .get()
                .build()
            standaloneHttp.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use
                val obj = paastaJson.parseToJsonElement(resp.body?.string() ?: return@use).jsonObject
                val rows = obj["data"]?.let { runCatching { it.jsonArray }.getOrNull() }
                    ?: obj["models"]?.let { runCatching { it.jsonArray }.getOrNull() }
                    ?: return@use
                rows.forEach { el ->
                    runCatching { parseChatModelRow(el.jsonObject, "api", creditWeights) }.getOrNull()?.let { m ->
                        val existing = byKey["chat:${m.id}"]
                        if (existing == null) {
                            byKey["chat:${m.id}"] = m
                        } else if (existing.isCreditPlan && (m.inputPrice != null || m.outputPrice != null)) {
                            // Keep subscription credit plan metadata while enriching pricing
                            byKey["chat:${m.id}"] = existing.copy(
                                inputPrice = existing.inputPrice ?: m.inputPrice,
                                outputPrice = existing.outputPrice ?: m.outputPrice,
                                hasImage = existing.hasImage || m.hasImage,
                                hasFile = existing.hasFile || m.hasFile,
                                hasThink = existing.hasThink || m.hasThink,
                                hasTools = existing.hasTools || m.hasTools,
                            )
                        }
                    }
                }
            }
        }

        // 3) Image models
        runCatching {
            val req = Request.Builder()
                .url("$PAASTA_AI_BASE/images")
                .header("Authorization", "Bearer $apiBearer")
                .get()
                .build()
            standaloneHttp.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use
                val obj = paastaJson.parseToJsonElement(resp.body?.string() ?: return@use).jsonObject
                val rows = obj["data"]?.let { runCatching { it.jsonArray }.getOrNull() }
                    ?: obj["models"]?.let { runCatching { it.jsonArray }.getOrNull() }
                    ?: return@use
                rows.forEach { el ->
                    runCatching { parseImageModelRow(el.jsonObject) }.getOrNull()?.let { m ->
                        byKey["img:${m.id}"] = m
                    }
                }
            }
        }

        // 4) Video models
        runCatching {
            val req = Request.Builder()
                .url("$PAASTA_AI_BASE/videos/models")
                .header("Authorization", "Bearer $apiBearer")
                .get()
                .build()
            standaloneHttp.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use
                val obj = paastaJson.parseToJsonElement(resp.body?.string() ?: return@use).jsonObject
                val rows = obj["data"]?.let { runCatching { it.jsonArray }.getOrNull() }
                    ?: obj["models"]?.let { runCatching { it.jsonArray }.getOrNull() }
                    ?: return@use
                rows.forEach { el ->
                    runCatching { parseVideoModelRow(el.jsonObject) }.getOrNull()?.let { m ->
                        byKey["vid:${m.id}"] = m
                    }
                }
            }
        }
    }

    byKey.values.toList()
}

/**
 * Exact Desktop-parity account/subscription loader:
 * 1) GET /api/paastacode/subscription
 * 2) fallback GET /api/paastacode/identity
 * 3) final fallback GET /api/cli/me
 */
suspend fun fetchAccountSummary(oauthToken: String): AccountSummary? = withContext(Dispatchers.IO) {
    if (oauthToken.isBlank()) return@withContext null
    val endpoints = listOf(
        "$PAASTA_ORIGIN/api/paastacode/subscription",
        "$PAASTA_ORIGIN/api/paastacode/identity",
        "$PAASTA_ORIGIN/api/cli/me",
    )
    var merged = AccountSummary()
    var anyOk = false

    fun readLongLoose(o: JsonObject?, vararg keys: String): Long? {
        if (o == null) return null
        for (k in keys) {
            val prim = runCatching { o[k]?.jsonPrimitive }.getOrNull() ?: continue
            prim.longOrNull?.let { return it }
            prim.doubleOrNull?.let { return it.toLong() }
            prim.contentOrNull?.filter { it.isDigit() }?.toLongOrNull()?.let { return it }
        }
        return null
    }

    fun readQuota(o: JsonObject?): Pair<Float?, String> {
        if (o == null) return null to ""
        val rem = o.dbl("remaining")
        val tot = o.dbl("total", "limit")
        if (rem != null && tot != null && tot > 0.0) {
            val remL = kotlin.math.round(rem).toLong()
            val totL = kotlin.math.round(tot).toLong()
            val pct = (rem / tot).toFloat().coerceIn(0f, 1f)
            return pct to "${formatTomanFull(remL)} / ${formatTomanFull(totL)} (${(pct * 100f).toInt()}%)"
        }
        val pctRaw = o.dbl("percent", "usedPercent", "used_percent")?.toFloat()?.div(100f)?.coerceIn(0f, 1f)
        return pctRaw to ""
    }

    for (url in endpoints) {
        runCatching {
            val req = Request.Builder()
                .url(url)
                .header("Authorization", "Bearer $oauthToken")
                .get()
                .build()
            standaloneHttp.newCall(req).execute().use { resp ->
                if (resp.code !in 200..299) return@use
                val obj = paastaJson.parseToJsonElement(resp.body?.string() ?: return@use).jsonObject
                anyOk = true
                // Desktop `paasta_direct_auth.rs`: `/subscription` uses `account.{name, balanceToman}`,
                // `current.credits.{burst, week}.{remaining, total}`, `current.plan.{name, title, burstSeconds}`;
                // `/identity` returns top-level `{name, email, balanceToman}`.
                val account = obj["account"]?.let { runCatching { it.jsonObject }.getOrNull() }
                    ?: obj["user"]?.let { runCatching { it.jsonObject }.getOrNull() }
                    ?: obj
                val name = account.str("name", "fullName", "displayName")
                    ?: obj.str("name", "fullName", "displayName")
                    ?: merged.name.ifBlank { account.str("email") ?: obj.str("email").orEmpty() }
                val email = account.str("email") ?: obj.str("email") ?: merged.email
                val wallet = readLongLoose(account, "balanceToman", "balance_toman", "walletBalance", "balance")
                    ?: readLongLoose(obj, "balanceToman", "balance_toman", "walletBalance", "balance", "wallet_toman")
                    ?: merged.walletToman

                val current = obj["current"]?.let { runCatching { it.jsonObject }.getOrNull() }
                val credits = current?.get("credits")?.let { runCatching { it.jsonObject }.getOrNull() }
                val planObj = current?.get("plan")?.let { runCatching { it.jsonObject }.getOrNull() }
                    ?: obj["subscription"]?.let { runCatching { it.jsonObject }.getOrNull() }
                val planName = planObj?.str("name", "title", "label", "planName", "plan", "tier", "id")
                    ?: merged.planName

                val burst = credits?.get("burst")?.let { runCatching { it.jsonObject }.getOrNull() }
                    ?: planObj?.get("fiveHour")?.let { runCatching { it.jsonObject }.getOrNull() }
                    ?: obj["fiveHour"]?.let { runCatching { it.jsonObject }.getOrNull() }
                val week = credits?.get("week")?.let { runCatching { it.jsonObject }.getOrNull() }
                    ?: planObj?.get("weekly")?.let { runCatching { it.jsonObject }.getOrNull() }
                    ?: obj["weekly"]?.let { runCatching { it.jsonObject }.getOrNull() }

                val (q5Pct, q5Txt) = readQuota(burst)
                val (qwPct, qwTxt) = readQuota(week)

                merged = AccountSummary(
                    name = name.ifBlank { merged.name },
                    email = email.ifBlank { merged.email },
                    walletToman = wallet,
                    quota5hPct = q5Pct ?: merged.quota5hPct,
                    quota5hText = q5Txt.ifEmpty { merged.quota5hText },
                    quotaWeekPct = qwPct ?: merged.quotaWeekPct,
                    quotaWeekText = qwTxt.ifEmpty { merged.quotaWeekText },
                    planName = planName,
                )
            }
        }
    }
    if (anyOk) merged else null
}

// ---------- Android SAF Folder Workspace (Zero Extra Gradle Deps) ----------

fun folderDisplayName(ctx: Context, treeUri: Uri): String {
    runCatching {
        val docId = DocumentsContract.getTreeDocumentId(treeUri)
        val docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)
        ctx.contentResolver.query(docUri, arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) return c.getString(0) ?: docId.substringAfterLast('/')
        }
        return docId.substringAfterLast(':').substringAfterLast('/').ifBlank { "Project" }
    }
    return treeUri.lastPathSegment?.substringAfterLast(':')?.substringAfterLast('/') ?: "Project"
}

private data class SafEntry(val docId: String, val name: String, val mime: String, val size: Long) {
    val isDir: Boolean get() = mime == DocumentsContract.Document.MIME_TYPE_DIR
}

private fun listSafChildren(ctx: Context, treeUri: Uri, parentDocId: String): List<SafEntry> {
    val out = ArrayList<SafEntry>()
    val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId)
    val proj = arrayOf(
        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
        DocumentsContract.Document.COLUMN_MIME_TYPE,
        DocumentsContract.Document.COLUMN_SIZE,
    )
    runCatching {
        ctx.contentResolver.query(childrenUri, proj, null, null, null)?.use { c ->
            while (c.moveToNext()) {
                out.add(SafEntry(c.getString(0), c.getString(1) ?: "", c.getString(2) ?: "", c.getLong(3)))
            }
        }
    }
    return out
}

private fun resolveSafDocId(ctx: Context, treeUri: Uri, relPath: String): String? {
    val clean = relPath.trim().trimStart('/').trimEnd('/')
    var cur = DocumentsContract.getTreeDocumentId(treeUri)
    if (clean.isEmpty() || clean == ".") return cur
    for (seg in clean.split('/').filter { it.isNotEmpty() && it != "." }) {
        if (seg == "..") return null
        val match = listSafChildren(ctx, treeUri, cur).firstOrNull { it.name == seg } ?: return null
        cur = match.docId
    }
    return cur
}

fun safListFiles(ctx: Context, treeUri: Uri, subPath: String = ""): String {
    val docId = resolveSafDocId(ctx, treeUri, subPath) ?: return "Folder not found: $subPath"
    val items = listSafChildren(ctx, treeUri, docId)
        .filter { it.name !in listOf(".git", "node_modules", "build", ".gradle") }
        .sortedWith(compareBy({ !it.isDir }, { it.name.lowercase(Locale.ROOT) }))
        .take(120)
    if (items.isEmpty()) return "(empty folder)"
    return items.joinToString("\n") { e -> if (e.isDir) "[DIR]  ${e.name}/" else "[FILE] ${e.name} (${e.size}B)" }
}

fun safReadFile(ctx: Context, treeUri: Uri, relPath: String): String {
    val docId = resolveSafDocId(ctx, treeUri, relPath) ?: return "File not found: $relPath"
    val docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)
    return runCatching {
        ctx.contentResolver.openInputStream(docUri)?.use { ins ->
            BufferedReader(InputStreamReader(ins, Charsets.UTF_8)).use { br ->
                val text = br.readText()
                if (text.length > 24_000) text.take(24_000) + "\n...[truncated]" else text
            }
        } ?: "Could not open stream"
    }.getOrElse { "Read error: ${it.message}" }
}

fun safWriteFile(ctx: Context, treeUri: Uri, relPath: String, content: String): String {
    val parts = relPath.trim().trimStart('/').split('/').filter { it.isNotEmpty() }
    if (parts.isEmpty() || parts.any { it == ".." }) return "Invalid path: $relPath"
    var parentDocId = DocumentsContract.getTreeDocumentId(treeUri)
    for (dirName in parts.dropLast(1)) {
        val existing = listSafChildren(ctx, treeUri, parentDocId).firstOrNull { it.name == dirName && it.isDir }
        parentDocId = existing?.docId ?: run {
            val parentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, parentDocId)
            val created = DocumentsContract.createDocument(ctx.contentResolver, parentUri, DocumentsContract.Document.MIME_TYPE_DIR, dirName)
                ?: return "Failed to create folder: $dirName"
            DocumentsContract.getDocumentId(created)
        }
    }
    val fileName = parts.last()
    val existingFile = listSafChildren(ctx, treeUri, parentDocId).firstOrNull { it.name == fileName && !it.isDir }
    val targetUri = if (existingFile != null) {
        DocumentsContract.buildDocumentUriUsingTree(treeUri, existingFile.docId)
    } else {
        val parentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, parentDocId)
        DocumentsContract.createDocument(ctx.contentResolver, parentUri, "text/plain", fileName)
            ?: return "Failed to create file: $fileName"
    }
    return runCatching {
        ctx.contentResolver.openOutputStream(targetUri, "wt")?.use { out ->
            out.write(content.toByteArray(Charsets.UTF_8))
        } ?: return "Failed to open output stream"
        "Saved $relPath (${content.length} chars)"
    }.getOrElse { "Write error: ${it.message}" }
}

fun safSearchText(ctx: Context, treeUri: Uri, query: String): String {
    if (query.isBlank()) return "Empty query"
    val hits = ArrayList<String>()
    fun walk(docId: String, prefix: String, depth: Int) {
        if (depth > 3 || hits.size >= 30) return
        for (e in listSafChildren(ctx, treeUri, docId)) {
            if (hits.size >= 30) return
            if (e.name in listOf(".git", "node_modules", "build", ".gradle", ".idea")) continue
            val rel = if (prefix.isEmpty()) e.name else "$prefix/${e.name}"
            if (e.isDir) {
                walk(e.docId, rel, depth + 1)
            } else if (e.size in 1..150_000) {
                val docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, e.docId)
                runCatching {
                    ctx.contentResolver.openInputStream(docUri)?.use { ins ->
                        BufferedReader(InputStreamReader(ins, Charsets.UTF_8)).useLines { lines ->
                            lines.forEachIndexed { idx, line ->
                                if (hits.size < 30 && line.contains(query, ignoreCase = true)) {
                                    hits.add("$rel:${idx + 1} | ${line.trim().take(120)}")
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    walk(DocumentsContract.getTreeDocumentId(treeUri), "", 0)
    return if (hits.isEmpty()) "No matches for '$query'" else hits.joinToString("\n")
}

// ---------- Remote HTTP JSON-RPC MCP Client ----------

data class RemoteMcpTool(
    val server: McpServerConfig,
    val name: String,
    val description: String,
    val schema: JsonObject,
)

suspend fun mcpListTools(server: McpServerConfig): Result<List<RemoteMcpTool>> = withContext(Dispatchers.IO) {
    runCatching {
        val body = buildJsonObject {
            put("jsonrpc", "2.0")
            put("id", 1)
            put("method", "tools/list")
            putJsonObject("params") {}
        }.toString().toRequestBody(JSON_MEDIA)
        val reqB = Request.Builder()
            .url(server.url.trim())
            .header("Accept", "application/json")
            .post(body)
        if (server.token.isNotBlank()) reqB.header("Authorization", "Bearer ${server.token.trim()}")
        standaloneHttp.newCall(reqB.build()).execute().use { resp ->
            if (!resp.isSuccessful) error("HTTP ${resp.code}")
            val raw = resp.body?.string().orEmpty()
            val obj = paastaJson.parseToJsonElement(raw).jsonObject
            val arr = obj["result"]?.jsonObject?.get("tools")?.jsonArray ?: JsonArray(emptyList())
            arr.mapNotNull { el ->
                val to = el.jsonObject
                val name = to.str("name") ?: return@mapNotNull null
                val desc = to.str("description").orEmpty()
                val schema = to["inputSchema"]?.let { runCatching { it.jsonObject }.getOrNull() }
                    ?: buildJsonObject { put("type", "object"); putJsonObject("properties") {} }
                RemoteMcpTool(server, name, desc, schema)
            }
        }
    }
}

suspend fun mcpCallTool(server: McpServerConfig, name: String, argsJson: JsonObject): String = withContext(Dispatchers.IO) {
    runCatching {
        val body = buildJsonObject {
            put("jsonrpc", "2.0")
            put("id", 2)
            put("method", "tools/call")
            putJsonObject("params") {
                put("name", name)
                put("arguments", argsJson)
            }
        }.toString().toRequestBody(JSON_MEDIA)
        val reqB = Request.Builder()
            .url(server.url.trim())
            .header("Accept", "application/json")
            .post(body)
        if (server.token.isNotBlank()) reqB.header("Authorization", "Bearer ${server.token.trim()}")
        standaloneHttp.newCall(reqB.build()).execute().use { resp ->
            if (!resp.isSuccessful) return@use "MCP error HTTP ${resp.code}"
            val raw = resp.body?.string().orEmpty()
            val obj = paastaJson.parseToJsonElement(raw).jsonObject
            val content = obj["result"]?.jsonObject?.get("content")?.let { runCatching { it.jsonArray }.getOrNull() }
            if (content != null && content.isNotEmpty()) {
                content.mapNotNull { it.jsonObject.str("text") }.joinToString("\n").take(12_000)
            } else {
                raw.take(4_000)
            }
        }
    }.getOrElse { "MCP call failed: ${it.message}" }
}

private suspend fun safeWebFetch(url: String): String = withContext(Dispatchers.IO) {
    if (!url.startsWith("https://") && !url.startsWith("http://")) return@withContext "Only http/https URLs are supported"
    runCatching {
        val req = Request.Builder().url(url).header("User-Agent", "PaastaCode-Android/1.0").get().build()
        standaloneHttp.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) return@use "HTTP ${resp.code}"
            val raw = resp.body?.string().orEmpty()
            raw.replace(Regex("<script[\\s\\S]*?</script>", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("<style[\\s\\S]*?</style>", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("<[^>]+>"), " ")
                .replace(Regex("\\s+"), " ")
                .trim()
                .take(10_000)
        }
    }.getOrElse { "Fetch error: ${it.message}" }
}

// ---------- Chat Completions (with Build/Plan, Reasoning, SAF Tools, Remote MCP) & Image Generation ----------

data class ChatRunResult(
    val reply: String,
    val toolLogs: List<ChatMsg> = emptyList(),
    val imageUrl: String = "",
    val error: String = "",
)

suspend fun runPaastaChatOrImage(
    ctx: Context,
    bearer: String,
    model: PaastaModel,
    history: List<ChatMsg>,
    mode: AgentMode,
    effort: ReasoningEffort,
    folderUri: Uri?,
    enableFiles: Boolean,
    enableWeb: Boolean,
    enableDevice: Boolean,
    mcpServers: List<McpServerConfig>,
    activeSkillPrompt: String,
    autoCompact: Boolean,
    onToolProgress: (String) -> Unit,
): ChatRunResult = withContext(Dispatchers.IO) {
    if (model.kind == ModelKind.IMAGE) {
        val prompt = history.lastOrNull { it.role == "user" }?.text.orEmpty()
        return@withContext runCatching {
            val body = buildJsonObject {
                put("model", model.id)
                put("prompt", prompt)
                put("size", "1024x1024")
            }.toString().toRequestBody(JSON_MEDIA)
            val req = Request.Builder()
                .url("$PAASTA_AI_BASE/images/generations")
                .header("Authorization", "Bearer $bearer")
                .post(body)
                .build()
            standaloneHttp.newCall(req).execute().use { resp ->
                val raw = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    return@use ChatRunResult("", error = "HTTP ${resp.code}: ${raw.take(220)}")
                }
                val obj = paastaJson.parseToJsonElement(raw).jsonObject
                val first = obj["data"]?.jsonArray?.firstOrNull()?.jsonObject
                val url = first?.str("url").orEmpty()
                val revised = first?.str("revised_prompt").orEmpty()
                ChatRunResult(
                    reply = if (revised.isNotBlank()) revised else "Image ready: $url",
                    imageUrl = url,
                )
            }
        }.getOrElse { ChatRunResult("", error = it.message ?: "Image error") }
    }

    val toolLogs = ArrayList<ChatMsg>()
    val remoteTools = ArrayList<RemoteMcpTool>()
    if (model.hasTools) {
        for (srv in mcpServers.filter { it.enabled && it.url.startsWith("http") }) {
            mcpListTools(srv).getOrNull()?.let { remoteTools.addAll(it.take(12)) }
        }
    }

    val sysParts = ArrayList<String>()
    sysParts.add(
        "You are PaastaCode running standalone on Android. Always answer in the user's language (keep Persian when the user writes Persian). Keep code, paths, identifiers, and commands in their original LTR form.",
    )
    sysParts.add(
        if (mode == AgentMode.PLAN) {
            "MODE: PLAN (read-only). Analyze carefully and produce a crisp step-by-step plan. Never modify files."
        } else {
            "MODE: BUILD. When a project folder is attached, inspect and edit files accurately using tools to complete the user's request."
        },
    )
    if (folderUri != null) {
        sysParts.add("Active Android SAF project folder: ${folderDisplayName(ctx, folderUri)}")
    }
    if (enableDevice) {
        val now = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(Date())
        sysParts.add("Device context: Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT}), locale=${Locale.getDefault().toLanguageTag()}, time=$now.")
    }
    if (activeSkillPrompt.isNotBlank()) {
        sysParts.add("Active Skill instructions:\n$activeSkillPrompt")
    }

    val trimmedHistory = if (autoCompact && history.size > 16) {
        val oldSummary = history.dropLast(12).filter { it.role != "tool" }.takeLast(12)
            .joinToString("\n") { "${it.role}: ${it.text.take(220)}" }
        sysParts.add("Earlier conversation summary (auto-compacted):\n$oldSummary")
        history.takeLast(12)
    } else {
        history.takeLast(24)
    }

    val messages = ArrayList<JsonObject>()
    messages.add(buildJsonObject { put("role", "system"); put("content", sysParts.joinToString("\n\n")) })
    for (m in trimmedHistory) {
        if (m.role == "user" || m.role == "assistant") {
            messages.add(buildJsonObject { put("role", m.role); put("content", m.text) })
        }
    }

    val toolsArray = buildJsonArray {
        if (model.hasTools && enableFiles && folderUri != null) {
            addJsonObject {
                put("type", "function")
                putJsonObject("function") {
                    put("name", "project_list")
                    put("description", "List files and folders inside the active Android project folder")
                    putJsonObject("parameters") {
                        put("type", "object")
                        putJsonObject("properties") {
                            putJsonObject("path") { put("type", "string"); put("description", "Relative subfolder path or empty for root") }
                        }
                    }
                }
            }
            addJsonObject {
                put("type", "function")
                putJsonObject("function") {
                    put("name", "project_read")
                    put("description", "Read a UTF-8 text file from the active project folder")
                    putJsonObject("parameters") {
                        put("type", "object")
                        putJsonObject("properties") {
                            putJsonObject("path") { put("type", "string"); put("description", "Relative file path") }
                        }
                        putJsonArray("required") { add("path") }
                    }
                }
            }
            addJsonObject {
                put("type", "function")
                putJsonObject("function") {
                    put("name", "project_search")
                    put("description", "Search text inside files of the active project folder")
                    putJsonObject("parameters") {
                        put("type", "object")
                        putJsonObject("properties") {
                            putJsonObject("query") { put("type", "string") }
                        }
                        putJsonArray("required") { add("query") }
                    }
                }
            }
            if (mode == AgentMode.BUILD) {
                addJsonObject {
                    put("type", "function")
                    putJsonObject("function") {
                        put("name", "project_write")
                        put("description", "Create or overwrite a UTF-8 file in the active project folder")
                        putJsonObject("parameters") {
                            put("type", "object")
                            putJsonObject("properties") {
                                putJsonObject("path") { put("type", "string") }
                                putJsonObject("content") { put("type", "string") }
                            }
                            putJsonArray("required") { add("path"); add("content") }
                        }
                    }
                }
            }
        }
        if (model.hasTools && enableWeb) {
            addJsonObject {
                put("type", "function")
                putJsonObject("function") {
                    put("name", "web_fetch")
                    put("description", "Fetch readable text content from a public http/https URL")
                    putJsonObject("parameters") {
                        put("type", "object")
                        putJsonObject("properties") {
                            putJsonObject("url") { put("type", "string") }
                        }
                        putJsonArray("required") { add("url") }
                    }
                }
            }
        }
        for (rt in remoteTools) {
            addJsonObject {
                put("type", "function")
                putJsonObject("function") {
                    put("name", "mcp_${rt.name}")
                    put("description", "[MCP:${rt.server.name}] ${rt.description}")
                    put("parameters", rt.schema)
                }
            }
        }
    }

    // Up to 5 agentic tool steps per user turn
    repeat(5) {
        val reqObj = buildJsonObject {
            put("model", model.id)
            put("messages", JsonArray(messages))
            put("max_tokens", minOf(model.maxOutputTokens.coerceAtLeast(1024), 8192))
            if (model.hasThink && effort != ReasoningEffort.DEFAULT) {
                put("reasoning_effort", effort.id)
            }
            if (toolsArray.isNotEmpty()) {
                put("tools", toolsArray)
            }
        }
        val req = Request.Builder()
            .url("$PAASTA_AI_BASE/chat/completions")
            .header("Authorization", "Bearer $bearer")
            .post(reqObj.toString().toRequestBody(JSON_MEDIA))
            .build()

        val respPair = runCatching {
            standaloneHttp.newCall(req).execute().use { resp -> resp.code to resp.body?.string().orEmpty() }
        }.getOrElse { return@withContext ChatRunResult("", toolLogs, error = it.message ?: "Network error") }

        val code = respPair.first
        val raw = respPair.second
        if (code !in 200..299) {
            val errMsg = runCatching {
                val eo = paastaJson.parseToJsonElement(raw).jsonObject["error"]
                eo?.jsonObject?.str("message") ?: eo?.jsonPrimitive?.contentOrNull
            }.getOrNull() ?: raw.take(260)
            return@withContext ChatRunResult("", toolLogs, error = "HTTP $code: $errMsg")
        }

        val root = runCatching { paastaJson.parseToJsonElement(raw).jsonObject }.getOrNull()
            ?: return@withContext ChatRunResult("", toolLogs, error = "Invalid JSON response")
        val msg = root["choices"]?.jsonArray?.firstOrNull()?.jsonObject?.get("message")?.jsonObject
            ?: return@withContext ChatRunResult("", toolLogs, error = "Empty choices")
        val content = msg["content"]?.let { el ->
            if (el is JsonPrimitive) el.contentOrNull.orEmpty() else el.toString()
        }.orEmpty()
        val toolCalls = msg["tool_calls"]?.let { runCatching { it.jsonArray }.getOrNull() }.orEmpty()

        if (toolCalls.isEmpty()) {
            return@withContext ChatRunResult(reply = content.ifBlank { "(empty response)" }, toolLogs = toolLogs)
        }

        messages.add(msg)
        for (tcEl in toolCalls) {
            val tc = tcEl.jsonObject
            val tcId = tc.str("id") ?: UUID.randomUUID().toString()
            val fn = tc["function"]?.jsonObject ?: continue
            val fnName = fn.str("name") ?: continue
            val argsStr = fn.str("arguments") ?: "{}"
            val argsObj = runCatching { paastaJson.parseToJsonElement(argsStr).jsonObject }.getOrDefault(JsonObject(emptyMap()))
            onToolProgress(fnName)
            val resultText = when {
                fnName == "project_list" && folderUri != null -> safListFiles(ctx, folderUri, argsObj.str("path").orEmpty())
                fnName == "project_read" && folderUri != null -> safReadFile(ctx, folderUri, argsObj.str("path").orEmpty())
                fnName == "project_search" && folderUri != null -> safSearchText(ctx, folderUri, argsObj.str("query").orEmpty())
                fnName == "project_write" && folderUri != null && mode == AgentMode.BUILD ->
                    safWriteFile(ctx, folderUri, argsObj.str("path").orEmpty(), argsObj.str("content").orEmpty())
                fnName == "web_fetch" && enableWeb -> safeWebFetch(argsObj.str("url").orEmpty())
                fnName.startsWith("mcp_") -> {
                    val target = remoteTools.firstOrNull { "mcp_${it.name}" == fnName }
                    if (target != null) mcpCallTool(target.server, target.name, argsObj) else "MCP tool not found"
                }
                else -> "Tool unavailable in current mode ($mode)"
            }
            toolLogs.add(ChatMsg(role = "tool", text = resultText.take(260), toolName = fnName))
            messages.add(
                buildJsonObject {
                    put("role", "tool")
                    put("tool_call_id", tcId)
                    put("content", resultText)
                },
            )
        }
    }

    ChatRunResult(reply = "Reached maximum tool steps.", toolLogs = toolLogs)
}
