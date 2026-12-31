package ai.opencode.app.paasta

import ai.opencode.core.R as CoreR
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDrawerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.Locale
import java.util.UUID
import java.util.concurrent.TimeUnit

private const val PREFS = "paasta_standalone"
private const val KEY_API = "ai_key"
private const val KEY_TOKEN = "oauth_token"
private const val KEY_MODEL = "selected_model"
private const val KEY_SESSIONS = "sessions_json_v2"
private const val KEY_DARK = "dark_mode_override" // "dark", "light", ""
private const val ORIGIN = "https://console.paasta.cloud"
private const val AI_BASE = "$ORIGIN/api/ai/v1"
private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
private val jsonParser = Json { ignoreUnknownKeys = true }

private val standaloneHttp by lazy {
    OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .build()
}

private val PaastaBlue = Color(0xFF145AF0)

private data class DesktopPal(
    val dark: Boolean,
    val bg: Color,
    val sidebar: Color,
    val surface: Color,
    val surfaceAlt: Color,
    val border: Color,
    val borderSoft: Color,
    val text: Color,
    val muted: Color,
    val faint: Color,
    val accent: Color,
    val accentSoft: Color,
    val userBubble: Color,
    val codeBg: Color,
    val success: Color,
    val warning: Color,
    val danger: Color,
)

private fun desktopPal(dark: Boolean): DesktopPal = if (dark) {
    DesktopPal(
        dark = true,
        bg = Color(0xFF0E0E10),
        sidebar = Color(0xFF131316),
        surface = Color(0xFF1A1A1F),
        surfaceAlt = Color(0xFF222228),
        border = Color(0xFF2C2C34),
        borderSoft = Color(0xFF202026),
        text = Color(0xFFF3F4F6),
        muted = Color(0xFFA1A1AA),
        faint = Color(0xFF71717A),
        accent = PaastaBlue,
        accentSoft = Color(0x28145AF0),
        userBubble = Color(0xFF1C2333),
        codeBg = Color(0xFF09090B),
        success = Color(0xFF10B981),
        warning = Color(0xFFF59E0B),
        danger = Color(0xFFEF4444),
    )
} else {
    DesktopPal(
        dark = false,
        bg = Color(0xFFFFFFFF),
        sidebar = Color(0xFFF6F6F7),
        surface = Color(0xFFFFFFFF),
        surfaceAlt = Color(0xFFF1F2F4),
        border = Color(0xFFE4E4E7),
        borderSoft = Color(0xFFECECEF),
        text = Color(0xFF111827),
        muted = Color(0xFF6B7280),
        faint = Color(0xFF9CA3AF),
        accent = PaastaBlue,
        accentSoft = Color(0x18145AF0),
        userBubble = Color(0xFFEEF4FF),
        codeBg = Color(0xFF111318),
        success = Color(0xFF059669),
        warning = Color(0xFFD97706),
        danger = Color(0xFFDC2626),
    )
}

private data class ChatMsg(val role: String, val text: String, val model: String = "")

private data class ChatSession(
    val id: String,
    val title: String,
    val updatedAt: Long,
    val messages: List<ChatMsg>,
)

private data class PaastaModel(
    val id: String,
    val label: String,
    val isWallet: Boolean,
    val inputPrice: Double?,
    val outputPrice: Double?,
    val hasImage: Boolean,
    val hasFile: Boolean,
    val hasThink: Boolean,
    val hasTools: Boolean,
    val category: String, // "chat", "image", "video"
)

private data class AccountSummary(
    val name: String = "",
    val email: String = "",
    val walletToman: Long? = null,
    val quota5hPct: Float? = null,
    val quota5hText: String = "",
    val quotaWeekPct: Float? = null,
    val quotaWeekText: String = "",
)

/**
 * Desktop-matching standalone PaastaCode experience for Android users without a PC.
 * Uses the official PaastaCloud brand assets, live models, multi-session history,
 * wallet/credit awareness, and a sleek dark/light Desktop-style composer & sidebar.
 */
class PaastaStandaloneActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val ctx = LocalContext.current
            val prefs = remember { ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE) }
            val sysDark = isSystemInDarkTheme()
            var darkPref by remember { mutableStateOf(prefs.getString(KEY_DARK, "").orEmpty()) }
            val isDark = when (darkPref) {
                "dark" -> true
                "light" -> false
                else -> sysDark
            }
            val pal = remember(isDark) { desktopPal(isDark) }
            val fa = remember { Locale.getDefault().language == "fa" }
            val dir = if (fa) LayoutDirection.Rtl else LayoutDirection.Ltr
            CompositionLocalProvider(LocalLayoutDirection provides dir) {
                Surface(modifier = Modifier.fillMaxSize(), color = pal.bg) {
                    StandaloneApp(
                        pal = pal,
                        fa = fa,
                        onToggleDark = {
                            darkPref = if (isDark) "light" else "dark"
                            prefs.edit().putString(KEY_DARK, darkPref).apply()
                        },
                        onSwitchToPairing = { finish() },
                    )
                }
            }
        }
    }
}

private fun saveSessions(prefs: android.content.SharedPreferences, list: List<ChatSession>) {
    val arr = buildJsonArray {
        list.take(40).forEach { s ->
            addJsonObject {
                put("id", s.id)
                put("title", s.title)
                put("updatedAt", s.updatedAt)
                putJsonArray("messages") {
                    s.messages.takeLast(80).forEach { m ->
                        addJsonObject {
                            put("role", m.role)
                            put("text", m.text)
                            put("model", m.model)
                        }
                    }
                }
            }
        }
    }
    prefs.edit().putString(KEY_SESSIONS, arr.toString()).apply()
}

private fun loadSessions(prefs: android.content.SharedPreferences): List<ChatSession> {
    val raw = prefs.getString(KEY_SESSIONS, null) ?: return emptyList()
    return runCatching {
        jsonParser.parseToJsonElement(raw).jsonArray.mapNotNull { item ->
            val o = item.jsonObject
            val id = o["id"]?.jsonPrimitive?.content ?: return@mapNotNull null
            val title = o["title"]?.jsonPrimitive?.content.orEmpty()
            val updated = o["updatedAt"]?.jsonPrimitive?.longOrNull ?: 0L
            val msgs = o["messages"]?.jsonArray?.mapNotNull { mi ->
                val mo = mi.jsonObject
                val r = mo["role"]?.jsonPrimitive?.content ?: return@mapNotNull null
                val t = mo["text"]?.jsonPrimitive?.content.orEmpty()
                val mod = mo["model"]?.jsonPrimitive?.content.orEmpty()
                ChatMsg(r, t, mod)
            }.orEmpty()
            ChatSession(id, title, updated, msgs)
        }
    }.getOrDefault(emptyList())
}

private suspend fun startDeviceLogin(): Pair<String, String>? = withContext(Dispatchers.IO) {
    runCatching {
        val body = buildJsonObject {
            put("clientId", "paastacode")
            put("clientName", "PaastaCode Android")
        }.toString().toRequestBody(JSON_MEDIA)
        val req = Request.Builder().url("$ORIGIN/api/cli/device").post(body).build()
        standaloneHttp.newCall(req).execute().use { resp ->
            if (resp.code !in 200..299) return@withContext null
            val obj = jsonParser.parseToJsonElement(resp.body?.string() ?: return@withContext null).jsonObject
            val code = obj["deviceCode"]?.jsonPrimitive?.content ?: return@withContext null
            val uri = obj["verificationUriComplete"]?.jsonPrimitive?.content ?: return@withContext null
            if (!uri.startsWith("$ORIGIN/cli/authorize")) return@withContext null
            code to uri
        }
    }.getOrNull()
}

private suspend fun pollDeviceToken(deviceCode: String): String? = withContext(Dispatchers.IO) {
    repeat(120) {
        val token = runCatching {
            val body = buildJsonObject { put("deviceCode", deviceCode) }.toString().toRequestBody(JSON_MEDIA)
            val req = Request.Builder().url("$ORIGIN/api/cli/device/token").post(body).build()
            standaloneHttp.newCall(req).execute().use { resp ->
                val raw = resp.body?.string().orEmpty()
                val obj = runCatching { jsonParser.parseToJsonElement(raw).jsonObject }.getOrNull()
                val err = obj?.get("error")?.jsonPrimitive?.content
                if (err == "authorization_pending" || err == "slow_down" || resp.code in listOf(408, 425, 429) || resp.code >= 500) {
                    return@use null
                }
                obj?.get("token")?.jsonPrimitive?.content?.takeIf { it.startsWith("paasta_") }
            }
        }.getOrNull()
        if (token != null) return@withContext token
        delay(2000L)
    }
    null
}

private suspend fun fetchAiKey(oauthToken: String): String? = withContext(Dispatchers.IO) {
    runCatching {
        val req = Request.Builder()
            .url("$ORIGIN/api/paastacode/connection")
            .header("Authorization", "Bearer $oauthToken")
            .post("{}".toRequestBody(JSON_MEDIA))
            .build()
        standaloneHttp.newCall(req).execute().use { resp ->
            if (resp.code !in 200..299) return@withContext null
            val obj = jsonParser.parseToJsonElement(resp.body?.string() ?: return@withContext null).jsonObject
            obj["key"]?.jsonPrimitive?.content?.takeIf { it.isNotBlank() }
        }
    }.getOrNull()
}

private suspend fun fetchAccountSummary(oauthToken: String): AccountSummary? = withContext(Dispatchers.IO) {
    if (oauthToken.isBlank()) return@withContext null
    runCatching {
        val req = Request.Builder()
            .url("$ORIGIN/api/cli/me")
            .header("Authorization", "Bearer $oauthToken")
            .build()
        standaloneHttp.newCall(req).execute().use { resp ->
            if (resp.code !in 200..299) return@withContext null
            val obj = jsonParser.parseToJsonElement(resp.body?.string() ?: return@withContext null).jsonObject
            val user = obj["user"]?.jsonObject ?: obj
            val name = user["name"]?.jsonPrimitive?.content ?: user["fullName"]?.jsonPrimitive?.content.orEmpty()
            val email = user["email"]?.jsonPrimitive?.content.orEmpty()
            val wallet = obj["walletBalance"]?.jsonPrimitive?.longOrNull
                ?: user["walletBalance"]?.jsonPrimitive?.longOrNull
                ?: obj["balance"]?.jsonPrimitive?.longOrNull
            val sub = obj["subscription"]?.jsonObject ?: obj["usage"]?.jsonObject
            val q5 = sub?.get("fiveHour")?.jsonObject ?: sub?.get("shortWindow")?.jsonObject
            val qw = sub?.get("weekly")?.jsonObject
            val q5Pct = q5?.get("percent")?.jsonPrimitive?.doubleOrNull?.toFloat()?.div(100f)
                ?: q5?.get("usedPercent")?.jsonPrimitive?.doubleOrNull?.toFloat()?.div(100f)
            val qwPct = qw?.get("percent")?.jsonPrimitive?.doubleOrNull?.toFloat()?.div(100f)
                ?: qw?.get("usedPercent")?.jsonPrimitive?.doubleOrNull?.toFloat()?.div(100f)
            val q5Txt = q5?.let { o ->
                val rem = o["remaining"]?.jsonPrimitive?.content
                val lim = o["limit"]?.jsonPrimitive?.content
                if (rem != null && lim != null) "$rem / $lim" else ""
            }.orEmpty()
            val qwTxt = qw?.let { o ->
                val rem = o["remaining"]?.jsonPrimitive?.content
                val lim = o["limit"]?.jsonPrimitive?.content
                if (rem != null && lim != null) "$rem / $lim" else ""
            }.orEmpty()
            AccountSummary(name, email, wallet, q5Pct, q5Txt, qwPct, qwTxt)
        }
    }.getOrNull()
}

private suspend fun fetchPaastaModels(aiKey: String): List<PaastaModel> = withContext(Dispatchers.IO) {
    runCatching {
        val req = Request.Builder()
            .url("$AI_BASE/models")
            .header("Authorization", "Bearer $aiKey")
            .build()
        standaloneHttp.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) return@withContext emptyList()
            val obj = jsonParser.parseToJsonElement(resp.body?.string() ?: return@withContext emptyList()).jsonObject
            val rows = obj["data"]?.jsonArray ?: return@withContext emptyList()
            rows.mapNotNull { el ->
                val o = el.jsonObject
                val id = o["id"]?.jsonPrimitive?.content?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
                val rawName = o["name"]?.jsonPrimitive?.content?.takeIf { it.isNotBlank() } ?: id
                val cleanName = rawName.removePrefix("PaastaCloud:").removePrefix("PaastaCloud ").trim()
                val modalities = runCatching { o["input_modalities"]?.jsonArray?.map { it.jsonPrimitive.content.lowercase() }.orEmpty() }.getOrDefault(emptyList())
                val outMods = runCatching { o["output_modalities"]?.jsonArray?.map { it.jsonPrimitive.content.lowercase() }.orEmpty() }.getOrDefault(emptyList())
                val caps = runCatching { o["capabilities"]?.jsonObject }.getOrNull()
                val pricing = runCatching { o["pricing"]?.jsonObject }.getOrNull()
                val inPrice = pricing?.get("prompt")?.jsonPrimitive?.doubleOrNull
                    ?: pricing?.get("input")?.jsonPrimitive?.doubleOrNull
                    ?: o["input_price"]?.jsonPrimitive?.doubleOrNull
                val outPrice = pricing?.get("completion")?.jsonPrimitive?.doubleOrNull
                    ?: pricing?.get("output")?.jsonPrimitive?.doubleOrNull
                    ?: o["output_price"]?.jsonPrimitive?.doubleOrNull
                val cat = when {
                    "video" in outMods || id.contains("video", true) -> "video"
                    "image" in outMods && "text" !in outMods -> "image"
                    else -> "chat"
                }
                val isWallet = o["wallet"]?.jsonPrimitive?.booleanOrNull == true ||
                    o["billing"]?.jsonPrimitive?.content?.contains("wallet", true) == true ||
                    o["access_tier"]?.jsonPrimitive?.content?.contains("wallet", true) == true ||
                    o["subscription_included"]?.jsonPrimitive?.booleanOrNull == false
                val hasImage = "image" in modalities || caps?.get("vision")?.jsonPrimitive?.booleanOrNull == true
                val hasFile = "file" in modalities || "pdf" in modalities
                val hasThink = caps?.get("reasoning")?.jsonPrimitive?.booleanOrNull == true ||
                    id.contains("think", true) || id.contains("r1", true) || id.contains("o3", true) || id.contains("o4", true) || id.contains("reason", true)
                val hasTools = caps?.get("tools")?.jsonPrimitive?.booleanOrNull != false && cat == "chat"
                PaastaModel(
                    id = id,
                    label = cleanName,
                    isWallet = isWallet,
                    inputPrice = inPrice,
                    outputPrice = outPrice,
                    hasImage = hasImage,
                    hasFile = hasFile,
                    hasThink = hasThink,
                    hasTools = hasTools,
                    category = cat,
                )
            }
        }
    }.getOrDefault(emptyList())
}

private suspend fun sendChat(aiKey: String, modelId: String, history: List<ChatMsg>): Result<String> = withContext(Dispatchers.IO) {
    runCatching {
        val payload = buildJsonObject {
            put("model", modelId)
            put("stream", false)
            putJsonArray("messages") {
                addJsonObject {
                    put("role", "system")
                    put("content", "You are PaastaCode assistant powered by PaastaCloud. Respond clearly and match the user's language (Persian when the user writes Persian). Use markdown code blocks for code.")
                }
                history.takeLast(24).forEach { msg ->
                    addJsonObject {
                        put("role", if (msg.role == "user") "user" else "assistant")
                        put("content", msg.text)
                    }
                }
            }
        }.toString()
        val req = Request.Builder()
            .url("$AI_BASE/chat/completions")
            .header("Authorization", "Bearer $aiKey")
            .post(payload.toRequestBody(JSON_MEDIA))
            .build()
        standaloneHttp.newCall(req).execute().use { resp ->
            val raw = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) {
                val msg = runCatching {
                    jsonParser.parseToJsonElement(raw).jsonObject["error"]?.jsonObject?.get("message")?.jsonPrimitive?.content
                }.getOrNull() ?: "HTTP ${resp.code}"
                error(msg)
            }
            val root = jsonParser.parseToJsonElement(raw).jsonObject
            root["choices"]?.jsonArray?.firstOrNull()?.jsonObject?.get("message")?.jsonObject?.get("content")?.jsonPrimitive?.content
                ?: ""
        }
    }
}

private fun formatToman(amount: Long, fa: Boolean): String {
    val s = "%,d".format(Locale.US, amount)
    return if (fa) "$s تومان" else "$s IRR"
}

private fun copyText(ctx: Context, text: String) {
    val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    cm.setPrimaryClip(ClipData.newPlainText("PaastaCode", text))
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun StandaloneApp(
    pal: DesktopPal,
    fa: Boolean,
    onToggleDark: () -> Unit,
    onSwitchToPairing: () -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val prefs = remember { ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE) }

    var oauthToken by remember { mutableStateOf(prefs.getString(KEY_TOKEN, "").orEmpty()) }
    var aiKey by remember { mutableStateOf(prefs.getString(KEY_API, "").orEmpty()) }
    var selectedModel by remember { mutableStateOf(prefs.getString(KEY_MODEL, "").orEmpty()) }
    var models by remember { mutableStateOf<List<PaastaModel>>(emptyList()) }
    var account by remember { mutableStateOf<AccountSummary?>(null) }
    var loadingModels by remember { mutableStateOf(false) }

    val sessions = remember { mutableStateListOf<ChatSession>().apply { addAll(loadSessions(prefs)) } }
    var activeSessionId by remember { mutableStateOf<String?>(sessions.firstOrNull()?.id) }
    val activeMessages = remember(activeSessionId, sessions.size) {
        sessions.firstOrNull { it.id == activeSessionId }?.messages ?: emptyList()
    }

    var input by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var chatError by remember { mutableStateOf<String?>(null) }
    var activeRequestJob by remember { mutableStateOf<Job?>(null) }

    var showModelSheet by remember { mutableStateOf(false) }
    var showUsageSheet by remember { mutableStateOf(false) }
    var copiedHint by remember { mutableStateOf("") }

    // Auth state
    var authBusy by remember { mutableStateOf(false) }
    var authUrl by remember { mutableStateOf("") }
    var authError by remember { mutableStateOf("") }
    var manualKey by remember { mutableStateOf("") }
    var showManualKey by remember { mutableStateOf(false) }
    var loginJob by remember { mutableStateOf<Job?>(null) }

    val drawerState = rememberDrawerState(DrawerValue.Closed)
    var sessionSearch by remember { mutableStateOf("") }
    val listState = rememberLazyListState()

    fun persistSessionUpdate(sessionId: String, title: String, newMsgs: List<ChatMsg>) {
        val idx = sessions.indexOfFirst { it.id == sessionId }
        val updated = ChatSession(sessionId, title, System.currentTimeMillis(), newMsgs)
        if (idx >= 0) sessions.removeAt(idx)
        sessions.add(0, updated)
        activeSessionId = sessionId
        saveSessions(prefs, sessions)
    }

    fun startNewSession() {
        activeRequestJob?.cancel()
        sending = false
        chatError = null
        activeSessionId = null
        scope.launch { drawerState.close() }
    }

    fun refreshData() {
        if (aiKey.isBlank()) return
        loadingModels = true
        scope.launch {
            val loaded = fetchPaastaModels(aiKey)
            models = loaded
            val chatModels = loaded.filter { it.category == "chat" }
            if (selectedModel.isBlank() || chatModels.none { it.id == selectedModel }) {
                selectedModel = chatModels.firstOrNull()?.id ?: loaded.firstOrNull()?.id.orEmpty()
                prefs.edit().putString(KEY_MODEL, selectedModel).apply()
            }
            if (oauthToken.isNotBlank()) {
                account = fetchAccountSummary(oauthToken)
            }
            loadingModels = false
        }
    }

    LaunchedEffect(aiKey) {
        if (aiKey.isNotBlank()) refreshData()
    }

    LaunchedEffect(copiedHint) {
        if (copiedHint.isNotEmpty()) {
            delay(1800)
            copiedHint = ""
        }
    }

    fun submitPrompt(promptOverride: String? = null) {
        val text = (promptOverride ?: input).trim()
        if (text.isEmpty() || sending) return
        val model = selectedModel
        if (model.isBlank()) {
            showModelSheet = true
            return
        }
        val sid = activeSessionId ?: UUID.randomUUID().toString()
        val prevSession = sessions.firstOrNull { it.id == sid }
        val title = prevSession?.title?.takeIf { it.isNotBlank() } ?: text.take(42)
        val updatedHistory = (prevSession?.messages ?: emptyList()) + ChatMsg("user", text)
        persistSessionUpdate(sid, title, updatedHistory)
        if (promptOverride == null) input = ""
        chatError = null
        sending = true
        activeRequestJob = scope.launch {
            try {
                val res = sendChat(aiKey, model, updatedHistory)
                res.onSuccess { reply ->
                    val after = updatedHistory + ChatMsg("assistant", reply, model)
                    persistSessionUpdate(sid, title, after)
                    if (oauthToken.isNotBlank()) {
                        account = fetchAccountSummary(oauthToken)
                    }
                }.onFailure { err ->
                    chatError = err.message ?: if (fa) "خطا در دریافت پاسخ" else "Failed to get response"
                }
            } catch (_: CancellationException) {
                // User stopped generation.
            } finally {
                sending = false
            }
        }
    }

    if (aiKey.isBlank()) {
        StandaloneSignInView(
            pal = pal,
            fa = fa,
            authBusy = authBusy,
            authUrl = authUrl,
            authError = authError,
            showManualKey = showManualKey,
            manualKey = manualKey,
            onToggleDark = onToggleDark,
            onToggleManual = { showManualKey = !showManualKey },
            onManualChange = { manualKey = it },
            onSaveManual = {
                val k = manualKey.trim()
                if (k.isNotEmpty()) {
                    aiKey = k
                    prefs.edit().putString(KEY_API, k).apply()
                    authError = ""
                }
            },
            onStartLogin = {
                authError = ""
                authBusy = true
                loginJob?.cancel()
                loginJob = scope.launch {
                    val dev = startDeviceLogin()
                    if (dev == null) {
                        authError = if (fa) "شروع ورود با مرورگر ناموفق بود. اتصال اینترنت را بررسی کنید." else "Could not start browser login."
                        authBusy = false
                        return@launch
                    }
                    authUrl = dev.second
                    runCatching {
                        ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(dev.second)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    }
                    val token = pollDeviceToken(dev.first)
                    if (token == null) {
                        authError = if (fa) "ورود تکمیل نشد یا منقضی شد." else "Login timed out."
                        authBusy = false
                        return@launch
                    }
                    val key = fetchAiKey(token)
                    if (key == null) {
                        authError = if (fa) "دریافت کلید هوش مصنوعی پاستاکلود ناموفق بود." else "Failed to provision AI key."
                        authBusy = false
                        return@launch
                    }
                    oauthToken = token
                    aiKey = key
                    prefs.edit().putString(KEY_TOKEN, token).putString(KEY_API, key).apply()
                    authBusy = false
                }
            },
            onReopenBrowser = {
                if (authUrl.isNotBlank()) {
                    runCatching {
                        ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(authUrl)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    }
                }
            },
            onCopyAuthUrl = {
                if (authUrl.isNotBlank()) {
                    copyText(ctx, authUrl)
                    copiedHint = if (fa) "لینک ورود کپی شد" else "Login link copied"
                }
            },
            onCancelLogin = {
                loginJob?.cancel()
                authBusy = false
                authUrl = ""
            },
            onSwitchToPairing = onSwitchToPairing,
            copiedHint = copiedHint,
        )
        return
    }

    val currentModelObj = models.firstOrNull { it.id == selectedModel }
    val filteredSessions = remember(sessions.toList(), sessionSearch) {
        if (sessionSearch.isBlank()) sessions.toList()
        else sessions.filter { it.title.contains(sessionSearch, ignoreCase = true) }
    }

    ModalNavigationDrawer(
        drawerState = drawerState,
        drawerContent = {
            ModalDrawerSheet(
                drawerContainerColor = pal.sidebar,
                drawerContentColor = pal.text,
                modifier = Modifier.width(300.dp),
            ) {
                SidebarContent(
                    pal = pal,
                    fa = fa,
                    sessions = filteredSessions,
                    activeSessionId = activeSessionId,
                    searchQuery = sessionSearch,
                    account = account,
                    onSearchChange = { sessionSearch = it },
                    onNewSession = { startNewSession() },
                    onSelectSession = { sid ->
                        activeSessionId = sid
                        chatError = null
                        scope.launch { drawerState.close() }
                    },
                    onDeleteSession = { sid ->
                        sessions.removeAll { it.id == sid }
                        if (activeSessionId == sid) activeSessionId = sessions.firstOrNull()?.id
                        saveSessions(prefs, sessions)
                    },
                    onOpenUsage = {
                        scope.launch {
                            drawerState.close()
                            showUsageSheet = true
                            if (oauthToken.isNotBlank()) account = fetchAccountSummary(oauthToken)
                        }
                    },
                    onToggleDark = onToggleDark,
                    onSwitchToPairing = onSwitchToPairing,
                    onSignOut = {
                        loginJob?.cancel()
                        activeRequestJob?.cancel()
                        oauthToken = ""
                        aiKey = ""
                        models = emptyList()
                        account = null
                        prefs.edit().remove(KEY_API).remove(KEY_TOKEN).apply()
                        scope.launch { drawerState.close() }
                    },
                )
            }
        },
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(pal.bg)
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding(),
        ) {
            // Minimal Desktop-style top bar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(54.dp)
                    .padding(horizontal = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                IconBoxButton(pal = pal, onClick = { scope.launch { drawerState.open() } }) {
                    MiniIcon(IconKind.Menu, pal.text, 19.dp)
                }
                Column(modifier = Modifier.weight(1f)) {
                    val activeTitle = sessions.firstOrNull { it.id == activeSessionId }?.title
                    Text(
                        text = activeTitle?.takeIf { it.isNotBlank() } ?: if (fa) "گفتگوی جدید" else "New session",
                        color = pal.text,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (currentModelObj != null) {
                        Text(
                            text = currentModelObj.label,
                            color = pal.faint,
                            fontSize = 11.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                if (account?.walletToman != null) {
                    Surface(
                        onClick = { showUsageSheet = true },
                        color = pal.surface,
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, pal.borderSoft),
                    ) {
                        Text(
                            text = formatToman(account!!.walletToman!!, fa),
                            color = pal.accent,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp),
                        )
                    }
                }
                IconBoxButton(pal = pal, onClick = { startNewSession() }) {
                    MiniIcon(IconKind.Plus, pal.text, 19.dp)
                }
            }
            HorizontalDivider(thickness = 1.dp, color = pal.borderSoft)

            // Main timeline or Desktop empty hero
            if (activeMessages.isEmpty()) {
                DesktopEmptyHero(
                    pal = pal,
                    fa = fa,
                    modelCount = models.size,
                    loadingModels = loadingModels,
                    modifier = Modifier.weight(1f),
                    onQuickPrompt = { submitPrompt(it) },
                )
            } else {
                LaunchedEffect(activeMessages.size, sending) {
                    if (activeMessages.isNotEmpty()) {
                        listState.animateScrollToItem(activeMessages.lastIndex)
                    }
                }
                LazyColumn(
                    state = listState,
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth(),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 14.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    itemsIndexed(activeMessages) { idx, msg ->
                        DesktopMessageRow(
                            pal = pal,
                            fa = fa,
                            msg = msg,
                            onCopy = { copied ->
                                copyText(ctx, copied)
                                copiedHint = if (fa) "کپی شد" else "Copied"
                            },
                            onRetry = if (idx == activeMessages.lastIndex && msg.role == "user" && !sending) {
                                { submitPrompt(msg.text) }
                            } else null,
                        )
                    }
                    if (sending) {
                        item {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Image(
                                    painter = painterResource(CoreR.drawable.paasta_app_icon),
                                    contentDescription = "PaastaCode",
                                    modifier = Modifier
                                        .size(22.dp)
                                        .clip(RoundedCornerShape(6.dp)),
                                )
                                CircularProgressIndicator(
                                    modifier = Modifier.size(14.dp),
                                    strokeWidth = 2.dp,
                                    color = pal.accent,
                                )
                                Text(
                                    text = if (fa) "در حال تفکر و نوشتن پاسخ..." else "Thinking...",
                                    color = pal.muted,
                                    fontSize = 13.sp,
                                )
                            }
                        }
                    }
                }
            }

            // Copy confirmation or error banner
            AnimatedVisibility(visible = copiedHint.isNotEmpty()) {
                Surface(
                    color = pal.accentSoft,
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier
                        .padding(horizontal = 14.dp, vertical = 4.dp)
                        .align(Alignment.CenterHorizontally),
                ) {
                    Text(
                        text = copiedHint,
                        color = pal.accent,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 5.dp),
                    )
                }
            }

            if (chatError != null) {
                Surface(
                    color = pal.danger.copy(alpha = 0.10f),
                    border = BorderStroke(1.dp, pal.danger.copy(alpha = 0.35f)),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 6.dp),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(
                            text = chatError.orEmpty(),
                            color = pal.danger,
                            fontSize = 12.sp,
                            modifier = Modifier.weight(1f),
                        )
                        Text(
                            text = if (fa) "مدل دیگر" else "Model",
                            color = pal.text,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .clickable { showModelSheet = true }
                                .padding(horizontal = 6.dp, vertical = 3.dp),
                        )
                        Text(
                            text = if (fa) "تلاش مجدد" else "Retry",
                            color = pal.accent,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .clickable {
                                    val lastUser = activeMessages.lastOrNull { it.role == "user" }?.text
                                    if (lastUser != null) submitPrompt(lastUser)
                                }
                                .padding(horizontal = 6.dp, vertical = 3.dp),
                        )
                    }
                }
            }

            // Desktop-style rounded composer card
            DesktopComposerCard(
                pal = pal,
                fa = fa,
                value = input,
                selectedModel = currentModelObj,
                loadingModels = loadingModels,
                sending = sending,
                onValueChange = { input = it },
                onPickModel = {
                    if (models.isEmpty()) refreshData()
                    showModelSheet = true
                },
                onSend = { submitPrompt() },
                onStop = {
                    activeRequestJob?.cancel()
                    sending = false
                },
            )
        }
    }

    if (showModelSheet) {
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { showModelSheet = false },
            sheetState = sheetState,
            containerColor = pal.surface,
            contentColor = pal.text,
        ) {
            ModelPickerSheet(
                pal = pal,
                fa = fa,
                models = models,
                selectedId = selectedModel,
                loading = loadingModels,
                onRefresh = { refreshData() },
                onSelect = { id ->
                    selectedModel = id
                    prefs.edit().putString(KEY_MODEL, id).apply()
                    showModelSheet = false
                },
            )
        }
    }

    if (showUsageSheet) {
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { showUsageSheet = false },
            sheetState = sheetState,
            containerColor = pal.surface,
            contentColor = pal.text,
        ) {
            UsageSheet(
                pal = pal,
                fa = fa,
                account = account,
                hasOAuth = oauthToken.isNotBlank(),
                modelCount = models.size,
                onRefresh = { refreshData() },
            )
        }
    }
}

@Composable
private fun StandaloneSignInView(
    pal: DesktopPal,
    fa: Boolean,
    authBusy: Boolean,
    authUrl: String,
    authError: String,
    showManualKey: Boolean,
    manualKey: String,
    onToggleDark: () -> Unit,
    onToggleManual: () -> Unit,
    onManualChange: (String) -> Unit,
    onSaveManual: () -> Unit,
    onStartLogin: () -> Unit,
    onReopenBrowser: () -> Unit,
    onCopyAuthUrl: () -> Unit,
    onCancelLogin: () -> Unit,
    onSwitchToPairing: () -> Unit,
    copiedHint: String,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(pal.bg)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Surface(
                onClick = onSwitchToPairing,
                color = pal.surface,
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, pal.borderSoft),
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    MiniIcon(IconKind.Desktop, pal.muted, 15.dp)
                    Text(if (fa) "اتصال به رایانه" else "Pair PC", color = pal.muted, fontSize = 12.sp)
                }
            }
            IconBoxButton(pal = pal, onClick = onToggleDark) {
                MiniIcon(if (pal.dark) IconKind.Sun else IconKind.Moon, pal.muted, 18.dp)
            }
        }

        Spacer(Modifier.height(52.dp))

        Image(
            painter = painterResource(CoreR.drawable.paasta_app_icon),
            contentDescription = "PaastaCode",
            modifier = Modifier
                .size(72.dp)
                .clip(RoundedCornerShape(18.dp)),
        )
        Spacer(Modifier.height(16.dp))
        Image(
            painter = painterResource(if (pal.dark) CoreR.drawable.paasta_logo_white else CoreR.drawable.paasta_logo_color),
            contentDescription = "PaastaCloud",
            modifier = Modifier.height(34.dp),
            contentScale = ContentScale.Fit,
        )
        Spacer(Modifier.height(10.dp))
        Text(
            text = if (fa) "محیط کدنویسی هوش مصنوعی بدون نیاز به رایانه" else "AI coding directly on your phone — no PC required",
            color = pal.muted,
            fontSize = 13.sp,
            textAlign = TextAlign.Center,
        )

        Spacer(Modifier.height(32.dp))

        Surface(
            color = pal.surface,
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, pal.border),
            modifier = Modifier.fillMaxWidth().widthIn(max = 440.dp),
        ) {
            Column(
                modifier = Modifier.padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (!authBusy) {
                    Surface(
                        onClick = onStartLogin,
                        color = pal.accent,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Box(
                            modifier = Modifier.padding(vertical = 13.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = if (fa) "ورود با مرورگر (حساب پاستاکلود)" else "Sign in with PaastaCloud",
                                color = Color.White,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .clickable(onClick = onToggleManual)
                            .padding(vertical = 6.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = if (fa) "ورود مستقیم با کلید API پاستاکلود" else "Or enter a PaastaCloud API key",
                            color = pal.muted,
                            fontSize = 12.sp,
                        )
                    }

                    AnimatedVisibility(visible = showManualKey) {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            CleanInputBox(
                                pal = pal,
                                value = manualKey,
                                placeholder = "paasta_...",
                                secret = true,
                                ltr = true,
                                onValueChange = onManualChange,
                            )
                            Surface(
                                onClick = onSaveManual,
                                color = pal.surfaceAlt,
                                border = BorderStroke(1.dp, pal.border),
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Box(modifier = Modifier.padding(vertical = 11.dp), contentAlignment = Alignment.Center) {
                                    Text(
                                        text = if (fa) "ذخیره و شروع گفتگو" else "Save & continue",
                                        color = pal.text,
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Medium,
                                    )
                                }
                            }
                        }
                    }
                } else {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.2.dp, color = pal.accent)
                        Text(
                            text = if (fa) "در انتظار تأیید ورود در مرورگر..." else "Waiting for browser confirmation...",
                            color = pal.text,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                    if (authUrl.isNotBlank()) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            Surface(
                                onClick = onReopenBrowser,
                                color = pal.accentSoft,
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.weight(1f),
                            ) {
                                Box(modifier = Modifier.padding(vertical = 10.dp), contentAlignment = Alignment.Center) {
                                    Text(if (fa) "بازکردن مرورگر" else "Open browser", color = pal.accent, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                }
                            }
                            Surface(
                                onClick = onCopyAuthUrl,
                                color = pal.surfaceAlt,
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(1.dp, pal.borderSoft),
                                modifier = Modifier.weight(1f),
                            ) {
                                Box(modifier = Modifier.padding(vertical = 10.dp), contentAlignment = Alignment.Center) {
                                    Text(if (fa) "کپی لینک" else "Copy link", color = pal.text, fontSize = 12.sp)
                                }
                            }
                        }
                    }
                    if (copiedHint.isNotEmpty()) {
                        Text(copiedHint, color = pal.success, fontSize = 12.sp)
                    }
                    Surface(
                        onClick = onCancelLogin,
                        color = Color.Transparent,
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, pal.border),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Box(modifier = Modifier.padding(vertical = 10.dp), contentAlignment = Alignment.Center) {
                            Text(if (fa) "انصراف" else "Cancel", color = pal.muted, fontSize = 12.sp)
                        }
                    }
                }

                if (authError.isNotEmpty()) {
                    Text(authError, color = pal.danger, fontSize = 12.sp)
                }
            }
        }
    }
}

@Composable
private fun SidebarContent(
    pal: DesktopPal,
    fa: Boolean,
    sessions: List<ChatSession>,
    activeSessionId: String?,
    searchQuery: String,
    account: AccountSummary?,
    onSearchChange: (String) -> Unit,
    onNewSession: () -> Unit,
    onSelectSession: (String) -> Unit,
    onDeleteSession: (String) -> Unit,
    onOpenUsage: () -> Unit,
    onToggleDark: () -> Unit,
    onSwitchToPairing: () -> Unit,
    onSignOut: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxHeight()
            .padding(horizontal = 12.dp, vertical = 14.dp)
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        // Brand row
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Image(
                painter = painterResource(CoreR.drawable.paasta_app_icon),
                contentDescription = "PaastaCode",
                modifier = Modifier.size(30.dp).clip(RoundedCornerShape(8.dp)),
            )
            Column(modifier = Modifier.weight(1f)) {
                Text(if (fa) "پاستاکد" else "PaastaCode", color = pal.text, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                Text(if (fa) "حالت مستقل اندروید" else "Standalone Mobile", color = pal.faint, fontSize = 11.sp)
            }
            IconBoxButton(pal = pal, onClick = onToggleDark) {
                MiniIcon(if (pal.dark) IconKind.Sun else IconKind.Moon, pal.muted, 17.dp)
            }
        }

        Spacer(Modifier.height(14.dp))

        SidebarActionRow(pal, IconKind.Plus, if (fa) "گفتگوی جدید" else "New session", highlighted = true, onClick = onNewSession)
        Spacer(Modifier.height(4.dp))
        SidebarActionRow(pal, IconKind.Wallet, if (fa) "اشتراک و مصرف" else "Subscription & usage", highlighted = false, onClick = onOpenUsage)
        Spacer(Modifier.height(4.dp))
        SidebarActionRow(pal, IconKind.Desktop, if (fa) "جفت‌سازی با رایانه" else "Pair with PC", highlighted = false, onClick = onSwitchToPairing)

        Spacer(Modifier.height(12.dp))
        CleanInputBox(
            pal = pal,
            value = searchQuery,
            placeholder = if (fa) "جستجوی گفتگوها..." else "Search sessions...",
            secret = false,
            ltr = false,
            onValueChange = onSearchChange,
        )

        Spacer(Modifier.height(12.dp))
        Text(
            text = if (fa) "گفتگوهای اخیر" else "Recent",
            color = pal.faint,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
        )

        LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            items(sessions, key = { it.id }) { s ->
                val active = s.id == activeSessionId
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(9.dp))
                        .background(if (active) pal.surfaceAlt else Color.Transparent)
                        .clickable { onSelectSession(s.id) }
                        .padding(horizontal = 10.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = s.title.ifBlank { if (fa) "گفتگو" else "Session" },
                        color = if (active) pal.text else pal.muted,
                        fontSize = 13.sp,
                        fontWeight = if (active) FontWeight.Medium else FontWeight.Normal,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Box(
                        modifier = Modifier
                            .size(26.dp)
                            .clip(RoundedCornerShape(6.dp))
                            .clickable { onDeleteSession(s.id) },
                        contentAlignment = Alignment.Center,
                    ) {
                        MiniIcon(IconKind.Trash, pal.faint, 14.dp)
                    }
                }
            }
            if (sessions.isEmpty()) {
                item {
                    Text(
                        text = if (fa) "هنوز گفتگویی ثبت نشده است." else "No sessions yet.",
                        color = pal.faint,
                        fontSize = 12.sp,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                    )
                }
            }
        }

        HorizontalDivider(thickness = 1.dp, color = pal.borderSoft)
        Spacer(Modifier.height(10.dp))

        // Account footer (matches Desktop bottom sidebar!)
        if (account != null) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .clickable(onClick = onOpenUsage)
                    .padding(horizontal = 6.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(pal.accentSoft),
                    contentAlignment = Alignment.Center,
                ) {
                    val initials = (account.name.ifBlank { account.email }.take(2)).uppercase()
                    Text(initials.ifBlank { "PC" }, color = pal.accent, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = account.name.ifBlank { account.email.ifBlank { if (fa) "حساب پاستاکلود" else "PaastaCloud account" } },
                        color = pal.text,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (account.walletToman != null) {
                        Text(formatToman(account.walletToman, fa), color = pal.muted, fontSize = 11.sp)
                    }
                }
            }
            Spacer(Modifier.height(6.dp))
        }

        Surface(
            onClick = onSignOut,
            color = pal.surface,
            border = BorderStroke(1.dp, pal.borderSoft),
            shape = RoundedCornerShape(10.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                modifier = Modifier.padding(vertical = 9.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                MiniIcon(IconKind.Logout, pal.muted, 15.dp)
                Spacer(Modifier.width(7.dp))
                Text(if (fa) "خروج از حساب" else "Sign out", color = pal.muted, fontSize = 12.sp, fontWeight = FontWeight.Medium)
            }
        }
    }
}

@Composable
private fun SidebarActionRow(
    pal: DesktopPal,
    icon: IconKind,
    label: String,
    highlighted: Boolean,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(9.dp))
            .background(if (highlighted) pal.surfaceAlt else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        MiniIcon(icon, if (highlighted) pal.accent else pal.muted, 17.dp)
        Text(
            text = label,
            color = if (highlighted) pal.text else pal.muted,
            fontSize = 13.sp,
            fontWeight = if (highlighted) FontWeight.SemiBold else FontWeight.Normal,
        )
    }
}

@Composable
private fun DesktopEmptyHero(
    pal: DesktopPal,
    fa: Boolean,
    modelCount: Int,
    loadingModels: Boolean,
    modifier: Modifier = Modifier,
    onQuickPrompt: (String) -> Unit,
) {
    val starters = if (fa) {
        listOf(
            "یک اسکریپت پایتون تمیز بنویس",
            "علت این باگ رو تحلیل کن",
            "معماری این پروژه رو پیشنهاد بده",
            "تفاوت REST و GraphQL چیه؟",
        )
    } else {
        listOf(
            "Write a clean Python helper",
            "Help me debug an issue",
            "Design a simple API architecture",
            "Compare REST vs GraphQL",
        )
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Image(
                painter = painterResource(CoreR.drawable.paasta_app_icon),
                contentDescription = "PaastaCode",
                modifier = Modifier.size(46.dp).clip(RoundedCornerShape(12.dp)),
            )
            Text(
                text = "PaastaCode",
                color = pal.faint,
                fontSize = 32.sp,
                fontWeight = FontWeight.Light,
                letterSpacing = (-0.5).sp,
            )
        }
        Spacer(Modifier.height(10.dp))
        Surface(
            color = pal.surfaceAlt,
            shape = RoundedCornerShape(999.dp),
        ) {
            Text(
                text = when {
                    loadingModels -> if (fa) "در حال دریافت مدل‌های پاستاکلود..." else "Loading PaastaCloud models..."
                    modelCount > 0 -> if (fa) "$modelCount مدل فعال از پاستاکلود" else "$modelCount live PaastaCloud models"
                    else -> if (fa) "متصل به پاستاکلود" else "Connected to PaastaCloud"
                },
                color = pal.muted,
                fontSize = 11.sp,
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 5.dp),
            )
        }
        Spacer(Modifier.height(26.dp))
        Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth().widthIn(max = 420.dp)) {
            starters.chunked(2).forEach { pair ->
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    pair.forEach { prompt ->
                        Surface(
                            onClick = { onQuickPrompt(prompt) },
                            color = pal.surface,
                            border = BorderStroke(1.dp, pal.borderSoft),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.weight(1f),
                        ) {
                            Text(
                                text = prompt,
                                color = pal.muted,
                                fontSize = 12.sp,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DesktopMessageRow(
    pal: DesktopPal,
    fa: Boolean,
    msg: ChatMsg,
    onCopy: (String) -> Unit,
    onRetry: (() -> Unit)?,
) {
    if (msg.role == "user") {
        Column(modifier = Modifier.fillMaxWidth(), horizontalAlignment = Alignment.Start) {
            Surface(
                color = pal.userBubble,
                border = BorderStroke(1.dp, pal.accent.copy(alpha = 0.22f)),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.widthIn(max = 320.dp),
            ) {
                Text(
                    text = msg.text,
                    color = pal.text,
                    fontSize = 14.sp,
                    lineHeight = 22.sp,
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                )
            }
            if (onRetry != null) {
                Text(
                    text = if (fa) "ارسال مجدد" else "Retry",
                    color = pal.faint,
                    fontSize = 11.sp,
                    modifier = Modifier
                        .padding(top = 4.dp, start = 6.dp)
                        .clickable(onClick = onRetry),
                )
            }
        }
        return
    }

    val blocks = remember(msg.text) { splitMarkdownBlocks(msg.text) }
    Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            Image(
                painter = painterResource(CoreR.drawable.paasta_app_icon),
                contentDescription = "PaastaCode",
                modifier = Modifier.size(18.dp).clip(RoundedCornerShape(5.dp)),
            )
            Text(
                text = msg.model.ifBlank { "PaastaCode" },
                color = pal.faint,
                fontSize = 11.sp,
                fontWeight = FontWeight.Medium,
            )
        }
        blocks.forEach { block ->
            if (block.isCode) {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                    Surface(
                        color = pal.codeBg,
                        shape = RoundedCornerShape(11.dp),
                        border = BorderStroke(1.dp, if (pal.dark) pal.border else Color(0xFF1F2430)),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(Color(0xFF181B22))
                                    .padding(horizontal = 12.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(block.lang.ifBlank { "code" }, color = Color(0xFF9CA3AF), fontSize = 11.sp, fontFamily = FontFamily.Monospace)
                                Text(
                                    text = if (fa) "کپی" else "Copy",
                                    color = Color(0xFFE5E7EB),
                                    fontSize = 11.sp,
                                    modifier = Modifier.clickable { onCopy(block.content) },
                                )
                            }
                            Text(
                                text = block.content,
                                color = Color(0xFFE5E7EB),
                                fontSize = 12.sp,
                                lineHeight = 19.sp,
                                fontFamily = FontFamily.Monospace,
                                modifier = Modifier
                                    .horizontalScroll(rememberScrollState())
                                    .padding(12.dp),
                            )
                        }
                    }
                }
            } else {
                Text(
                    text = block.content,
                    color = pal.text,
                    fontSize = 14.sp,
                    lineHeight = 23.sp,
                )
            }
        }
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .clickable { onCopy(msg.text) }
                    .padding(horizontal = 4.dp, vertical = 3.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                MiniIcon(IconKind.Copy, pal.faint, 13.dp)
                Text(if (fa) "کپی پاسخ" else "Copy", color = pal.faint, fontSize = 11.sp)
            }
        }
    }
}

private data class MdBlock(val isCode: Boolean, val lang: String, val content: String)

private fun splitMarkdownBlocks(raw: String): List<MdBlock> {
    val out = mutableListOf<MdBlock>()
    val regex = Regex("```([a-zA-Z0-9_+-]*)\\n([\\s\\S]*?)```")
    var cursor = 0
    for (m in regex.findAll(raw)) {
        if (m.range.first > cursor) {
            val txt = raw.substring(cursor, m.range.first).trim()
            if (txt.isNotEmpty()) out.add(MdBlock(false, "", txt))
        }
        out.add(MdBlock(true, m.groupValues[1], m.groupValues[2].trimEnd()))
        cursor = m.range.last + 1
    }
    if (cursor < raw.length) {
        val rest = raw.substring(cursor).trim()
        if (rest.isNotEmpty()) out.add(MdBlock(false, "", rest))
    }
    return if (out.isEmpty()) listOf(MdBlock(false, "", raw)) else out
}

@Composable
private fun DesktopComposerCard(
    pal: DesktopPal,
    fa: Boolean,
    value: String,
    selectedModel: PaastaModel?,
    loadingModels: Boolean,
    sending: Boolean,
    onValueChange: (String) -> Unit,
    onPickModel: () -> Unit,
    onSend: () -> Unit,
    onStop: () -> Unit,
) {
    Surface(
        color = pal.surface,
        border = BorderStroke(1.dp, pal.border),
        shape = RoundedCornerShape(16.dp),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 10.dp),
    ) {
        Column(modifier = Modifier.padding(start = 14.dp, end = 10.dp, top = 12.dp, bottom = 9.dp)) {
            Box(modifier = Modifier.fillMaxWidth().heightIn(min = 38.dp, max = 140.dp)) {
                if (value.isEmpty()) {
                    Text(
                        text = if (fa) "هر چیزی بپرسید..." else "Ask anything...",
                        color = pal.faint,
                        fontSize = 14.sp,
                    )
                }
                BasicTextField(
                    value = value,
                    onValueChange = onValueChange,
                    textStyle = TextStyle(color = pal.text, fontSize = 14.sp, lineHeight = 22.sp),
                    cursorBrush = SolidColor(pal.accent),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            Spacer(Modifier.height(8.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Surface(
                    onClick = onPickModel,
                    color = pal.surfaceAlt,
                    shape = RoundedCornerShape(9.dp),
                    modifier = Modifier.weight(1f, fill = false),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(7.dp)
                                .clip(CircleShape)
                                .background(if (selectedModel?.isWallet == true) pal.warning else pal.success),
                        )
                        Text(
                            text = when {
                                selectedModel != null -> selectedModel.label
                                loadingModels -> if (fa) "در حال بارگذاری..." else "Loading..."
                                else -> if (fa) "انتخاب مدل" else "Select model"
                            },
                            color = pal.text,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        MiniIcon(IconKind.ChevronDown, pal.muted, 13.dp)
                    }
                }
                Spacer(Modifier.weight(1f))
                val canSend = value.isNotBlank() && !sending
                Box(
                    modifier = Modifier
                        .size(34.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(
                            when {
                                sending -> pal.danger
                                canSend -> pal.accent
                                else -> pal.surfaceAlt
                            },
                        )
                        .clickable {
                            if (sending) onStop() else if (canSend) onSend()
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    MiniIcon(
                        if (sending) IconKind.Stop else IconKind.Send,
                        if (sending || canSend) Color.White else pal.faint,
                        16.dp,
                    )
                }
            }
        }
    }
}

@Composable
private fun ModelPickerSheet(
    pal: DesktopPal,
    fa: Boolean,
    models: List<PaastaModel>,
    selectedId: String,
    loading: Boolean,
    onRefresh: () -> Unit,
    onSelect: (String) -> Unit,
) {
    var query by remember { mutableStateOf("") }
    var tab by remember { mutableStateOf("chat") } // "chat", "wallet"
    var sort by remember { mutableStateOf("default") } // "default", "cheap", "pricey"

    val hasCreditModels = models.any { it.category == "chat" && !it.isWallet }
    val filtered = remember(models, query, tab, sort) {
        val base = models.filter { m ->
            m.category == "chat" &&
                (if (tab == "wallet") m.isWallet else true) &&
                (query.isBlank() || m.label.contains(query, true) || m.id.contains(query, true))
        }
        when (sort) {
            "cheap" -> base.sortedBy { it.inputPrice ?: Double.MAX_VALUE }
            "pricey" -> base.sortedByDescending { it.inputPrice ?: -1.0 }
            else -> base
        }
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(max = 580.dp)
            .padding(horizontal = 16.dp)
            .padding(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(if (fa) "انتخاب مدل" else "Select model", color = pal.text, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                Surface(color = pal.surfaceAlt, shape = RoundedCornerShape(999.dp)) {
                    Text(
                        "${filtered.size}",
                        color = pal.muted,
                        fontSize = 11.sp,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                    )
                }
            }
            Text(
                text = if (fa) "تازه‌سازی" else "Refresh",
                color = pal.accent,
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium,
                modifier = Modifier.clickable(onClick = onRefresh),
            )
        }

        CleanInputBox(
            pal = pal,
            value = query,
            placeholder = if (fa) "جستجوی مدل..." else "Search models...",
            secret = false,
            ltr = false,
            onValueChange = { query = it },
        )

        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            FilterChipPill(pal, if (fa) "همه مدل‌های گفتگو" else "All Chat", tab == "chat") { tab = "chat" }
            if (hasCreditModels || models.any { it.isWallet }) {
                FilterChipPill(pal, if (fa) "کیف پول" else "Wallet", tab == "wallet") { tab = "wallet" }
            }
            Spacer(Modifier.weight(1f))
            FilterChipPill(pal, if (fa) "پیش‌فرض" else "Default", sort == "default") { sort = "default" }
            FilterChipPill(pal, if (fa) "ارزان‌ترین" else "Cheapest", sort == "cheap") { sort = "cheap" }
            FilterChipPill(pal, if (fa) "گران‌ترین" else "Priciest", sort == "pricey") { sort = "pricey" }
        }

        if (loading) {
            Box(modifier = Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(modifier = Modifier.size(24.dp), color = pal.accent, strokeWidth = 2.5.dp)
            }
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.weight(1f, fill = false)) {
                items(filtered, key = { it.id }) { m ->
                    val chosen = m.id == selectedId
                    Surface(
                        onClick = { onSelect(m.id) },
                        color = if (chosen) pal.accentSoft else pal.surfaceAlt.copy(alpha = 0.55f),
                        border = BorderStroke(1.dp, if (chosen) pal.accent.copy(alpha = 0.45f) else pal.borderSoft),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(m.label, color = pal.text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
                                    TagPill(
                                        if (m.isWallet) (if (fa) "کیف پول" else "Wallet") else (if (fa) "اعتباری" else "Plan"),
                                        if (m.isWallet) pal.warning else pal.success,
                                    )
                                    if (m.hasImage) TagPill(if (fa) "تصویر" else "Image", pal.muted)
                                    if (m.hasFile) TagPill(if (fa) "فایل" else "File", pal.muted)
                                    if (m.hasThink) TagPill(if (fa) "تفکر" else "Think", pal.accent)
                                    if (m.hasTools) TagPill(if (fa) "ابزار" else "Tools", pal.muted)
                                }
                            }
                            if (chosen) MiniIcon(IconKind.Check, pal.accent, 18.dp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun UsageSheet(
    pal: DesktopPal,
    fa: Boolean,
    account: AccountSummary?,
    hasOAuth: Boolean,
    modelCount: Int,
    onRefresh: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp)
            .padding(bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text(if (fa) "اشتراک و مصرف" else "Subscription & usage", color = pal.text, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Text(
                if (fa) "بروزرسانی" else "Refresh",
                color = pal.accent,
                fontSize = 12.sp,
                modifier = Modifier.clickable(onClick = onRefresh),
            )
        }
        Surface(color = pal.surfaceAlt, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
            Row(modifier = Modifier.padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text(if (fa) "موجودی کیف پول" else "Wallet balance", color = pal.muted, fontSize = 13.sp)
                Text(
                    text = account?.walletToman?.let { formatToman(it, fa) } ?: if (hasOAuth) (if (fa) "نامشخص" else "Unavailable") else (if (fa) "اتصال با کلید API" else "API key mode"),
                    color = pal.accent,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                )
            }
        }
        if (account?.quota5hPct != null) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(if (fa) "سهمیه ۵ ساعته" else "5-hour quota", color = pal.text, fontSize = 13.sp)
                    Text(account.quota5hText, color = pal.muted, fontSize = 12.sp)
                }
                LinearProgressIndicator(
                    progress = { account.quota5hPct.coerceIn(0f, 1f) },
                    modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)),
                    color = pal.accent,
                    trackColor = pal.surfaceAlt,
                )
            }
        }
        if (account?.quotaWeekPct != null) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(if (fa) "سهمیه هفتگی" else "Weekly quota", color = pal.text, fontSize = 13.sp)
                    Text(account.quotaWeekText, color = pal.muted, fontSize = 12.sp)
                }
                LinearProgressIndicator(
                    progress = { account.quotaWeekPct.coerceIn(0f, 1f) },
                    modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)),
                    color = pal.accent,
                    trackColor = pal.surfaceAlt,
                )
            }
        }
        Text(
            text = if (fa) "$modelCount مدل فعال از پاستاکلود متصل است." else "$modelCount live PaastaCloud models available.",
            color = pal.faint,
            fontSize = 12.sp,
        )
    }
}

@Composable
private fun FilterChipPill(pal: DesktopPal, label: String, active: Boolean, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        color = if (active) pal.accentSoft else pal.surfaceAlt,
        border = BorderStroke(1.dp, if (active) pal.accent.copy(alpha = 0.45f) else Color.Transparent),
        shape = RoundedCornerShape(8.dp),
    ) {
        Text(
            text = label,
            color = if (active) pal.accent else pal.muted,
            fontSize = 11.sp,
            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
        )
    }
}

@Composable
private fun TagPill(label: String, tint: Color) {
    Surface(color = tint.copy(alpha = 0.14f), shape = RoundedCornerShape(5.dp)) {
        Text(
            text = label,
            color = tint,
            fontSize = 10.sp,
            fontWeight = FontWeight.Medium,
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
        )
    }
}

@Composable
private fun CleanInputBox(
    pal: DesktopPal,
    value: String,
    placeholder: String,
    secret: Boolean,
    ltr: Boolean,
    onValueChange: (String) -> Unit,
) {
    CompositionLocalProvider(LocalLayoutDirection provides if (ltr) LayoutDirection.Ltr else LocalLayoutDirection.current) {
        Surface(
            color = pal.surfaceAlt,
            border = BorderStroke(1.dp, pal.borderSoft),
            shape = RoundedCornerShape(10.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Box(modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)) {
                if (value.isEmpty()) {
                    Text(placeholder, color = pal.faint, fontSize = 13.sp)
                }
                BasicTextField(
                    value = value,
                    onValueChange = onValueChange,
                    singleLine = true,
                    textStyle = TextStyle(color = pal.text, fontSize = 13.sp, fontFamily = if (ltr) FontFamily.Monospace else FontFamily.Default),
                    cursorBrush = SolidColor(pal.accent),
                    visualTransformation = if (secret) PasswordVisualTransformation() else VisualTransformation.None,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}

@Composable
private fun IconBoxButton(pal: DesktopPal, onClick: () -> Unit, content: @Composable () -> Unit) {
    Box(
        modifier = Modifier
            .size(36.dp)
            .clip(RoundedCornerShape(9.dp))
            .clickable(onClick = onClick)
            .background(Color.Transparent),
        contentAlignment = Alignment.Center,
    ) {
        content()
    }
}

private enum class IconKind {
    Menu, Plus, Send, Stop, Copy, Trash, Check, ChevronDown, Sun, Moon, Desktop, Wallet, Logout
}

@Composable
private fun MiniIcon(kind: IconKind, tint: Color, size: Dp) {
    Canvas(modifier = Modifier.size(size)) {
        val w = this.size.width
        val h = this.size.height
        val sw = (w * 0.09f).coerceAtLeast(1.6f)
        val stroke = Stroke(width = sw, cap = StrokeCap.Round, join = StrokeJoin.Round)
        when (kind) {
            IconKind.Menu -> {
                drawLine(tint, Offset(w * 0.16f, h * 0.28f), Offset(w * 0.84f, h * 0.28f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.16f, h * 0.50f), Offset(w * 0.84f, h * 0.50f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.16f, h * 0.72f), Offset(w * 0.84f, h * 0.72f), sw, StrokeCap.Round)
            }
            IconKind.Plus -> {
                drawLine(tint, Offset(w * 0.50f, h * 0.20f), Offset(w * 0.50f, h * 0.80f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.20f, h * 0.50f), Offset(w * 0.80f, h * 0.50f), sw, StrokeCap.Round)
            }
            IconKind.Send -> {
                val p = Path().apply {
                    moveTo(w * 0.50f, h * 0.18f)
                    lineTo(w * 0.22f, h * 0.48f)
                    moveTo(w * 0.50f, h * 0.18f)
                    lineTo(w * 0.78f, h * 0.48f)
                    moveTo(w * 0.50f, h * 0.20f)
                    lineTo(w * 0.50f, h * 0.82f)
                }
                drawPath(p, tint, style = stroke)
            }
            IconKind.Stop -> {
                drawRoundRect(
                    color = tint,
                    topLeft = Offset(w * 0.26f, h * 0.26f),
                    size = androidx.compose.ui.geometry.Size(w * 0.48f, h * 0.48f),
                    cornerRadius = androidx.compose.ui.geometry.CornerRadius(w * 0.10f, w * 0.10f),
                )
            }
            IconKind.Copy -> {
                drawRoundRect(tint, Offset(w * 0.32f, h * 0.32f), androidx.compose.ui.geometry.Size(w * 0.50f, h * 0.50f), androidx.compose.ui.geometry.CornerRadius(w * 0.08f, w * 0.08f), style = stroke)
                drawLine(tint, Offset(w * 0.22f, h * 0.66f), Offset(w * 0.22f, h * 0.22f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.22f, h * 0.22f), Offset(w * 0.66f, h * 0.22f), sw, StrokeCap.Round)
            }
            IconKind.Trash -> {
                drawLine(tint, Offset(w * 0.20f, h * 0.28f), Offset(w * 0.80f, h * 0.28f), sw, StrokeCap.Round)
                drawRoundRect(tint, Offset(w * 0.28f, h * 0.28f), androidx.compose.ui.geometry.Size(w * 0.44f, h * 0.54f), androidx.compose.ui.geometry.CornerRadius(w * 0.06f, w * 0.06f), style = stroke)
                drawLine(tint, Offset(w * 0.38f, h * 0.18f), Offset(w * 0.62f, h * 0.18f), sw, StrokeCap.Round)
            }
            IconKind.Check -> {
                val p = Path().apply {
                    moveTo(w * 0.20f, h * 0.52f)
                    lineTo(w * 0.42f, h * 0.74f)
                    lineTo(w * 0.82f, h * 0.28f)
                }
                drawPath(p, tint, style = stroke)
            }
            IconKind.ChevronDown -> {
                val p = Path().apply {
                    moveTo(w * 0.22f, h * 0.38f)
                    lineTo(w * 0.50f, h * 0.66f)
                    lineTo(w * 0.78f, h * 0.38f)
                }
                drawPath(p, tint, style = stroke)
            }
            IconKind.Sun -> {
                drawCircle(tint, radius = w * 0.20f, style = stroke)
                drawLine(tint, Offset(w * 0.50f, h * 0.12f), Offset(w * 0.50f, h * 0.22f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.50f, h * 0.78f), Offset(w * 0.50f, h * 0.88f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.12f, h * 0.50f), Offset(w * 0.22f, h * 0.50f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.78f, h * 0.50f), Offset(w * 0.88f, h * 0.50f), sw, StrokeCap.Round)
            }
            IconKind.Moon -> {
                drawArc(tint, startAngle = 40f, sweepAngle = 260f, useCenter = false, topLeft = Offset(w * 0.20f, h * 0.20f), size = androidx.compose.ui.geometry.Size(w * 0.60f, h * 0.60f), style = stroke)
            }
            IconKind.Desktop -> {
                drawRoundRect(tint, Offset(w * 0.14f, h * 0.20f), androidx.compose.ui.geometry.Size(w * 0.72f, h * 0.48f), androidx.compose.ui.geometry.CornerRadius(w * 0.08f, w * 0.08f), style = stroke)
                drawLine(tint, Offset(w * 0.34f, h * 0.80f), Offset(w * 0.66f, h * 0.80f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.50f, h * 0.68f), Offset(w * 0.50f, h * 0.80f), sw, StrokeCap.Round)
            }
            IconKind.Wallet -> {
                drawRoundRect(tint, Offset(w * 0.14f, h * 0.24f), androidx.compose.ui.geometry.Size(w * 0.72f, h * 0.52f), androidx.compose.ui.geometry.CornerRadius(w * 0.10f, w * 0.10f), style = stroke)
                drawCircle(tint, radius = w * 0.06f, center = Offset(w * 0.68f, h * 0.50f))
            }
            IconKind.Logout -> {
                drawLine(tint, Offset(w * 0.36f, h * 0.50f), Offset(w * 0.84f, h * 0.50f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.66f, h * 0.32f), Offset(w * 0.84f, h * 0.50f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.66f, h * 0.68f), Offset(w * 0.84f, h * 0.50f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.20f, h * 0.22f), Offset(w * 0.20f, h * 0.78f), sw, StrokeCap.Round)
            }
        }
    }
}
