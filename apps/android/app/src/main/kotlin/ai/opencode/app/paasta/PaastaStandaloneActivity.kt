package ai.opencode.app.paasta

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.Locale
import java.util.concurrent.TimeUnit

private const val PREFS = "paasta_standalone"
private const val KEY_API = "ai_key"
private const val KEY_TOKEN = "oauth_token"
private const val KEY_MODEL = "selected_model"
private const val ORIGIN = "https://console.paasta.cloud"
private const val AI_BASE = "$ORIGIN/api/ai/v1"
private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
private val jsonParser = Json { ignoreUnknownKeys = true }

private val standaloneHttp by lazy {
    OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(90, TimeUnit.SECONDS)
        .build()
}

private data class ChatMsg(val role: String, val text: String)
private data class PaastaModel(val id: String, val label: String)

/**
 * Standalone PaastaCloud chat & model client for Android users who don't have a computer to pair with.
 * Uses direct PaastaCloud browser device sign-in (or an optional API key) and live PaastaCloud models.
 */
class PaastaStandaloneActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val fa = remember { Locale.getDefault().language == "fa" }
            val dir = if (fa) LayoutDirection.Rtl else LayoutDirection.Ltr
            MaterialTheme {
                CompositionLocalProvider(LocalLayoutDirection provides dir) {
                    Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                        StandaloneScreen(fa = fa, onBack = { finish() })
                    }
                }
            }
        }
    }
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
                val name = o["name"]?.jsonPrimitive?.content?.takeIf { it.isNotBlank() } ?: id
                PaastaModel(id, name)
            }
        }
    }.getOrDefault(emptyList())
}

private suspend fun sendChat(aiKey: String, modelId: String, history: List<ChatMsg>): Result<String> = withContext(Dispatchers.IO) {
    runCatching {
        val payload = buildJsonObject {
            put("model", modelId)
            putJsonArray("messages") {
                addJsonObject {
                    put("role", "system")
                    put("content", "You are PaastaCode (پاستاکد). Reply clearly in the user's language (Persian when the user writes Persian).")
                }
                for (m in history.takeLast(20)) {
                    addJsonObject {
                        put("role", m.role)
                        put("content", m.text)
                    }
                }
            }
        }.toString().toRequestBody(JSON_MEDIA)
        val req = Request.Builder()
            .url("$AI_BASE/chat/completions")
            .header("Authorization", "Bearer $aiKey")
            .post(payload)
            .build()
        standaloneHttp.newCall(req).execute().use { resp ->
            val raw = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) error("HTTP ${resp.code}: ${raw.take(200)}")
            val obj = jsonParser.parseToJsonElement(raw).jsonObject
            val content = obj["choices"]?.jsonArray?.firstOrNull()?.jsonObject
                ?.get("message")?.jsonObject?.get("content")?.jsonPrimitive?.content
            content?.takeIf { it.isNotBlank() } ?: error("Empty response")
        }
    }
}

@Composable
private fun StandaloneScreen(fa: Boolean, onBack: () -> Unit) {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences(PREFS, Context.MODE_PRIVATE) }
    val scope = rememberCoroutineScope()
    var aiKey by remember { mutableStateOf(prefs.getString(KEY_API, null)?.takeIf { it.isNotBlank() }) }
    var statusMsg by remember { mutableStateOf<String?>(null) }
    var busyLogin by remember { mutableStateOf(false) }
    var showKeyDialog by remember { mutableStateOf(false) }
    var keyDraft by remember { mutableStateOf("") }

    var models by remember { mutableStateOf<List<PaastaModel>>(emptyList()) }
    var selectedModel by remember { mutableStateOf(prefs.getString(KEY_MODEL, null).orEmpty()) }
    var modelMenuOpen by remember { mutableStateOf(false) }
    var inputText by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    val messages = remember { mutableStateListOf<ChatMsg>() }
    val listState = rememberLazyListState()

    LaunchedEffect(aiKey) {
        val k = aiKey ?: return@LaunchedEffect
        val loaded = fetchPaastaModels(k)
        models = loaded
        if (selectedModel.isBlank() || loaded.none { it.id == selectedModel }) {
            selectedModel = loaded.firstOrNull()?.id.orEmpty()
            if (selectedModel.isNotBlank()) prefs.edit().putString(KEY_MODEL, selectedModel).apply()
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
            .padding(16.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                if (fa) "پاستاکد مستقل (پاستاکلود)" else "PaastaCode Standalone",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
            Row {
                if (aiKey != null) {
                    TextButton(onClick = {
                        prefs.edit().remove(KEY_API).remove(KEY_TOKEN).apply()
                        aiKey = null
                        models = emptyList()
                        messages.clear()
                    }) {
                        Text(if (fa) "خروج" else "Sign out")
                    }
                }
                TextButton(onClick = onBack) {
                    Text(if (fa) "بازگشت" else "Back")
                }
            }
        }

        if (aiKey == null) {
            Spacer(Modifier.height(32.dp))
            Text(
                if (fa) "بدون نیاز به رایانه، مستقیم به حساب پاستاکلود متصل شوید و با تمام مدل‌ها گفتگو کنید."
                else "Connect directly to your PaastaCloud account and chat with live models — no computer required.",
                style = MaterialTheme.typography.bodyMedium,
            )
            Spacer(Modifier.height(20.dp))
            Button(
                modifier = Modifier.fillMaxWidth(),
                enabled = !busyLogin,
                onClick = {
                    busyLogin = true
                    statusMsg = if (fa) "در حال دریافت لینک ورود..." else "Starting browser sign-in..."
                    scope.launch {
                        val flow = startDeviceLogin()
                        if (flow == null) {
                            busyLogin = false
                            statusMsg = if (fa) "خطا در شروع ورود؛ دوباره تلاش کنید." else "Could not start sign-in. Try again."
                            return@launch
                        }
                        runCatching {
                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(flow.second)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        }
                        statusMsg = if (fa) "ورود را در مرورگر تأیید کنید..." else "Complete sign-in in your browser..."
                        val token = pollDeviceToken(flow.first)
                        if (token == null) {
                            busyLogin = false
                            statusMsg = if (fa) "ورود کامل نشد یا منقضی شد." else "Sign-in expired or failed."
                            return@launch
                        }
                        val key = fetchAiKey(token)
                        busyLogin = false
                        if (key != null) {
                            prefs.edit().putString(KEY_TOKEN, token).putString(KEY_API, key).apply()
                            aiKey = key
                            statusMsg = null
                        } else {
                            prefs.edit().putString(KEY_TOKEN, token).apply()
                            statusMsg = if (fa) "وارد شدید، اما کلید AI هنوز فعال نیست. کلید API خود را دستی وارد کنید." else "Signed in, but no AI key is provisioned yet. Enter an API key manually."
                        }
                    }
                },
            ) {
                if (busyLogin) CircularProgressIndicator(modifier = Modifier.height(18.dp), strokeWidth = 2.dp)
                else Text(if (fa) "ورود با مرورگر پاستاکلود" else "Sign in with PaastaCloud")
            }
            Spacer(Modifier.height(10.dp))
            OutlinedButton(
                modifier = Modifier.fillMaxWidth(),
                onClick = { showKeyDialog = true },
            ) {
                Text(if (fa) "ورود با کلید API پاستاکلود" else "Use PaastaCloud API key")
            }
            statusMsg?.let {
                Spacer(Modifier.height(12.dp))
                Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.secondary)
            }
        } else {
            Spacer(Modifier.height(8.dp))
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { modelMenuOpen = true }, modifier = Modifier.weight(1f)) {
                    val currentLabel = models.firstOrNull { it.id == selectedModel }?.label ?: selectedModel.ifBlank { if (fa) "انتخاب مدل..." else "Select model..." }
                    Text(currentLabel, maxLines = 1)
                }
                DropdownMenu(expanded = modelMenuOpen, onDismissRequest = { modelMenuOpen = false }) {
                    models.take(60).forEach { m ->
                        DropdownMenuItem(
                            text = { Text(m.label) },
                            onClick = {
                                selectedModel = m.id
                                prefs.edit().putString(KEY_MODEL, m.id).apply()
                                modelMenuOpen = false
                            },
                        )
                    }
                }
                TextButton(onClick = { messages.clear() }) {
                    Text(if (fa) "جدید" else "New")
                }
            }
            Spacer(Modifier.height(8.dp))
            LazyColumn(
                state = listState,
                modifier = Modifier.weight(1f).fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(messages) { msg ->
                    val isUser = msg.role == "user"
                    Surface(
                        color = if (isUser) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(
                                if (isUser) (if (fa) "شما" else "You") else (if (fa) "پاستاکد" else "PaastaCode"),
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.SemiBold,
                            )
                            Spacer(Modifier.height(4.dp))
                            Text(msg.text, style = MaterialTheme.typography.bodyMedium)
                            if (!isUser) {
                                TextButton(onClick = {
                                    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                    cm.setPrimaryClip(ClipData.newPlainText("PaastaCode", msg.text))
                                }) {
                                    Text(if (fa) "کپی" else "Copy")
                                }
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = inputText,
                    onValueChange = { inputText = it },
                    modifier = Modifier.weight(1f),
                    placeholder = { Text(if (fa) "پیام خود را بنویسید..." else "Ask anything...") },
                    maxLines = 4,
                )
                Button(
                    enabled = !sending && inputText.isNotBlank() && selectedModel.isNotBlank(),
                    onClick = {
                        val userMsg = inputText.trim()
                        inputText = ""
                        messages.add(ChatMsg("user", userMsg))
                        sending = true
                        scope.launch {
                            val res = sendChat(aiKey!!, selectedModel, messages.toList())
                            sending = false
                            res.onSuccess { reply -> messages.add(ChatMsg("assistant", reply)) }
                                .onFailure { err -> messages.add(ChatMsg("assistant", if (fa) "خطا: ${err.message}" else "Error: ${err.message}")) }
                            if (messages.isNotEmpty()) listState.animateScrollToItem(messages.lastIndex)
                        }
                    },
                ) {
                    Text(if (sending) "…" else if (fa) "ارسال" else "Send")
                }
            }
        }
    }

    if (showKeyDialog) {
        AlertDialog(
            onDismissRequest = { showKeyDialog = false },
            title = { Text(if (fa) "کلید API پاستاکلود" else "PaastaCloud API key") },
            text = {
                OutlinedTextField(
                    value = keyDraft,
                    onValueChange = { keyDraft = it },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    placeholder = { Text("paasta_... / sk-...") },
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    val trimmed = keyDraft.trim()
                    if (trimmed.isNotEmpty()) {
                        prefs.edit().putString(KEY_API, trimmed).apply()
                        aiKey = trimmed
                        statusMsg = null
                    }
                    showKeyDialog = false
                }) { Text(if (fa) "ذخیره" else "Save") }
            },
            dismissButton = {
                TextButton(onClick = { showKeyDialog = false }) { Text(if (fa) "انصراف" else "Cancel") }
            },
        )
    }
}
