package ai.opencode.app.paasta

import ai.opencode.app.MainActivity
import ai.opencode.core.motion.MotionPhase
import ai.opencode.core.motion.MotionRole
import ai.opencode.core.ui.OpenCodeFonts
import ai.opencode.core.ui.OpenCodeTypography
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.util.UUID

/**
 * Full Desktop-parity standalone PaastaCode experience for Android:
 * - Official PaastaCloud OAuth/API-key sign-in & live multi-endpoint catalog (Chat/Plan/Wallet/Image/Video)
 * - Build / Plan agent modes & Low / Medium / High Reasoning Effort selector
 * - Real Android SAF Folder workspace (OpenDocumentTree) with read/list/search/write tools
 * - Remote HTTP JSON-RPC MCP client + built-in Android tools + Android Skills (/command & @mention)
 * - Bilingual Persian (RTL, right sidebar) & English (LTR, left sidebar) + full Desktop-style Settings
 * - Core MotionRole animations + auto/manual GitHub Releases updater
 */
class PaastaStandaloneActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val ctx = LocalContext.current
            val prefs = remember { ctx.getSharedPreferences(PAASTA_PREFS, Context.MODE_PRIVATE) }
            val sysDark = isSystemInDarkTheme()
            var darkOverride by remember { mutableStateOf(prefs.getString(KEY_DARK, "").orEmpty()) }
            var langPref by remember { mutableStateOf(LangPref.fromCode(prefs.getString(KEY_LANG, "auto"))) }
            val isDark = when (darkOverride) {
                "dark" -> true
                "light" -> false
                else -> sysDark
            }
            val isFa = resolveIsPersian(langPref)
            val s = remember(isFa) { paastaStrings(isFa) }
            val pal = remember(isDark) { desktopPal(isDark) }
            val scheme = if (isDark) {
                darkColorScheme(primary = pal.accent, background = pal.bg, surface = pal.surface, onBackground = pal.text, onSurface = pal.text)
            } else {
                lightColorScheme(primary = pal.accent, background = pal.bg, surface = pal.surface, onBackground = pal.text, onSurface = pal.text)
            }
            CompositionLocalProvider(LocalLayoutDirection provides if (isFa) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                MaterialTheme(colorScheme = scheme, typography = OpenCodeTypography) {
                    Surface(modifier = Modifier.fillMaxSize(), color = pal.bg) {
                        StandaloneRoot(
                            s = s,
                            pal = pal,
                            prefs = prefs,
                            darkOverride = darkOverride,
                            onDarkOverride = {
                                darkOverride = it
                                prefs.edit().putString(KEY_DARK, it).apply()
                            },
                            langPref = langPref,
                            onLangPref = {
                                langPref = it
                                prefs.edit().putString(KEY_LANG, it.code).apply()
                            },
                            onPairPc = {
                                startActivity(Intent(this, MainActivity::class.java).apply {
                                    addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                                })
                                finish()
                            },
                        )
                        PaastaUpdateDialogHost()
                    }
                }
            }
        }
    }
}

@Composable
private fun StandaloneRoot(
    s: PaastaUiStrings,
    pal: DesktopPal,
    prefs: android.content.SharedPreferences,
    darkOverride: String,
    onDarkOverride: (String) -> Unit,
    langPref: LangPref,
    onLangPref: (LangPref) -> Unit,
    onPairPc: () -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()

    var oauthToken by remember { mutableStateOf(prefs.getString(KEY_TOKEN, "").orEmpty()) }
    var apiKey by remember { mutableStateOf(prefs.getString(KEY_API, "").orEmpty()) }
    val bearer = apiKey.ifBlank { oauthToken }
    val isSignedIn = oauthToken.isNotBlank() || apiKey.isNotBlank()

    var models by remember { mutableStateOf<List<PaastaModel>>(emptyList()) }
    var modelsLoading by remember { mutableStateOf(false) }
    var selectedModelId by remember { mutableStateOf(prefs.getString(KEY_MODEL, "").orEmpty()) }
    var account by remember { mutableStateOf<AccountSummary?>(null) }

    var sessions by remember { mutableStateOf(loadSessions(prefs)) }
    var activeSessionId by remember { mutableStateOf(sessions.firstOrNull()?.id ?: UUID.randomUUID().toString()) }
    val activeSession = sessions.firstOrNull { it.id == activeSessionId }

    var agentMode by remember { mutableStateOf(AgentMode.fromId(prefs.getString(KEY_MODE, "build"))) }
    var effort by remember { mutableStateOf(ReasoningEffort.fromId(prefs.getString(KEY_THINK, "default"))) }
    var autoCompact by remember { mutableStateOf(prefs.getBoolean(KEY_AUTO_COMPACT, true)) }

    var enableFiles by remember { mutableStateOf(prefs.getBoolean(KEY_BUILTIN_FILES, true)) }
    var enableWeb by remember { mutableStateOf(prefs.getBoolean(KEY_BUILTIN_WEB, true)) }
    var enableDevice by remember { mutableStateOf(prefs.getBoolean(KEY_BUILTIN_DEVICE, true)) }
    var mcpServers by remember { mutableStateOf(loadMcpServers(prefs)) }
    var customSkills by remember { mutableStateOf(loadCustomSkills(prefs)) }
    var disabledSkillIds by remember {
        mutableStateOf(
            prefs.getString(KEY_DISABLED_SKILLS, "").orEmpty().split(",").filter { it.isNotBlank() }.toSet(),
        )
    }
    val allSkills = remember(customSkills) { BUILTIN_ANDROID_SKILLS + customSkills }
    val enabledSkills = remember(allSkills, disabledSkillIds) { allSkills.filter { it.id !in disabledSkillIds } }

    var recentFolders by remember { mutableStateOf(loadRecentFolders(prefs)) }
    var activeFolderUri by remember { mutableStateOf(prefs.getString(KEY_ACTIVE_FOLDER, "").orEmpty()) }
    val activeFolder = remember(activeFolderUri, recentFolders) {
        if (activeFolderUri.isBlank()) null
        else recentFolders.firstOrNull { it.uri == activeFolderUri }
            ?: runCatching { SavedFolder(activeFolderUri, folderDisplayName(ctx, Uri.parse(activeFolderUri)), System.currentTimeMillis()) }.getOrNull()
    }

    val folderPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        if (uri != null) {
            runCatching {
                ctx.contentResolver.takePersistableUriPermission(
                    uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
                )
            }
            val name = folderDisplayName(ctx, uri)
            val saved = SavedFolder(uri.toString(), name, System.currentTimeMillis())
            val next = (listOf(saved) + recentFolders.filterNot { it.uri == saved.uri }).take(12)
            recentFolders = next
            saveRecentFolders(prefs, next)
            activeFolderUri = saved.uri
            prefs.edit().putString(KEY_ACTIVE_FOLDER, saved.uri).apply()
        }
    }

    fun refreshCatalog() {
        if (!isSignedIn) return
        scope.launch {
            modelsLoading = true
            if (oauthToken.isNotBlank() && apiKey.isBlank()) {
                fetchAiKey(oauthToken)?.let { k ->
                    apiKey = k
                    prefs.edit().putString(KEY_API, k).apply()
                }
            }
            val live = fetchPaastaCatalog(oauthToken, apiKey)
            if (live.isNotEmpty()) {
                models = live
                if (selectedModelId.isBlank() || live.none { it.id == selectedModelId }) {
                    val def = pickDefaultModelId(live)
                    selectedModelId = def
                    prefs.edit().putString(KEY_MODEL, def).apply()
                }
            }
            if (oauthToken.isNotBlank()) {
                fetchAccountSummary(oauthToken)?.let { account = it }
            }
            modelsLoading = false
        }
    }

    LaunchedEffect(oauthToken, apiKey) {
        if (isSignedIn) refreshCatalog()
    }

    AnimatedContent(
        targetState = isSignedIn,
        transitionSpec = {
            fadeIn(MotionRole.PanelOpen.animation(MotionPhase.Enter)) togetherWith
                fadeOut(MotionRole.PanelClose.animation(MotionPhase.Exit))
        },
        label = "auth-root",
    ) { signedIn ->
        if (!signedIn) {
            StandaloneSignInView(
                s = s,
                pal = pal,
                langPref = langPref,
                onLangPref = onLangPref,
                onPairPc = onPairPc,
                onAuthenticated = { tok, key ->
                    oauthToken = tok
                    apiKey = key
                    prefs.edit().putString(KEY_TOKEN, tok).putString(KEY_API, key).apply()
                },
            )
            return@AnimatedContent
        }

        val drawerState = rememberDrawerState(DrawerValue.Closed)
        var sidebarSearch by remember { mutableStateOf("") }
        var showModelPicker by remember { mutableStateOf(false) }
        var showUsageSheet by remember { mutableStateOf(false) }
    var showBrowserSheet by remember { mutableStateOf(false) }
    var expandQuota by remember { mutableStateOf(false) }
        var settingsTab by remember { mutableStateOf<String?>(null) }

        var draft by remember { mutableStateOf("") }
        var sending by remember { mutableStateOf(false) }
        var activeToolLabel by remember { mutableStateOf("") }
        var lastError by remember { mutableStateOf("") }
        var activeSkill by remember { mutableStateOf<PaastaSkill?>(null) }
        var sendJob by remember { mutableStateOf<Job?>(null) }
        val listState = rememberLazyListState()

        val selectedModel = models.firstOrNull { it.id == selectedModelId } ?: models.firstOrNull { it.kind == ModelKind.CHAT } ?: models.firstOrNull()
        val messages = activeSession?.messages.orEmpty()

        LaunchedEffect(messages.size) {
            if (messages.isNotEmpty()) listState.animateScrollToItem(messages.lastIndex)
        }

        fun updateSessionMessages(sessionId: String, firstUserText: String, newMsgs: List<ChatMsg>) {
            val now = System.currentTimeMillis()
            val idx = sessions.indexOfFirst { it.id == sessionId }
            val updated = if (idx >= 0) {
                sessions.toMutableList().apply {
                    val cur = this[idx]
                    this[idx] = cur.copy(
                        title = cur.title.ifBlank { firstUserText.take(40) },
                        updatedAt = now,
                        messages = newMsgs,
                        folderUri = activeFolderUri,
                        mode = agentMode.id,
                        effort = effort.id,
                    )
                }.sortedByDescending { it.updatedAt }
            } else {
                listOf(ChatSession(sessionId, firstUserText.take(40), now, newMsgs, activeFolderUri, agentMode.id, effort.id)) + sessions
            }
            sessions = updated
            saveSessions(prefs, updated)
        }

        fun sendMessage(overrideText: String? = null) {
            val text = (overrideText ?: draft).trim()
            if (text.isEmpty() || sending) return
            val model = selectedModel ?: run {
                showModelPicker = true
                return
            }
            if (model.kind == ModelKind.VIDEO) {
                lastError = s.videoNotInlineNotice
                return
            }
            // Check inline /skill trigger
            var matchedSkill = activeSkill
            var cleanText = text
            if (text.startsWith("/")) {
                val trig = text.removePrefix("/").substringBefore(" ").lowercase()
                val found = enabledSkills.firstOrNull { it.trigger == trig }
                if (found != null) {
                    matchedSkill = found
                    cleanText = text.removePrefix("/$trig").trim().ifBlank { found.descEn.ifBlank { found.name } }
                }
            }
            draft = ""
            lastError = ""
            activeSkill = null

            val sid = activeSessionId
            val userMsg = ChatMsg("user", cleanText)
            val withUser = messages + userMsg
            updateSessionMessages(sid, cleanText, withUser)

            sending = true
            activeToolLabel = ""
            sendJob = scope.launch {
                val folderParsed = activeFolderUri.takeIf { it.isNotBlank() }?.let { runCatching { Uri.parse(it) }.getOrNull() }
                val res = runPaastaChatOrImage(
                    ctx = ctx,
                    bearer = bearer,
                    model = model,
                    history = withUser,
                    mode = agentMode,
                    effort = effort,
                    folderUri = folderParsed,
                    enableFiles = enableFiles,
                    enableWeb = enableWeb,
                    enableDevice = enableDevice,
                    mcpServers = mcpServers,
                    activeSkillPrompt = matchedSkill?.prompt.orEmpty(),
                    autoCompact = autoCompact,
                    onToolProgress = { activeToolLabel = it },
                )
                sending = false
                activeToolLabel = ""
                if (res.error.isNotBlank()) {
                    lastError = res.error
                } else {
                    val assistant = ChatMsg("assistant", res.reply, model = model.label, imageUrl = res.imageUrl)
                    updateSessionMessages(sid, cleanText, withUser + res.toolLogs + assistant)
                    if (oauthToken.isNotBlank()) fetchAccountSummary(oauthToken)?.let { account = it }
                }
            }
        }

        ModalNavigationDrawer(
            drawerState = drawerState,
            drawerContent = {
                ModalDrawerSheet(
                    drawerContainerColor = pal.sidebar,
                    drawerContentColor = pal.text,
                    modifier = Modifier.width(292.dp),
                ) {
                    Column(
                        modifier = Modifier.fillMaxHeight().statusBarsPadding().navigationBarsPadding().padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        // Brand header
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().padding(bottom = 4.dp)) {
                            Image(
                                painter = painterResource(ai.opencode.core.R.drawable.paasta_app_icon),
                                contentDescription = "PaastaCode",
                                modifier = Modifier.size(30.dp).clip(RoundedCornerShape(8.dp)),
                            )
                            Spacer(Modifier.width(10.dp))
                            Text("PaastaCode", color = pal.text, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                            Spacer(Modifier.weight(1f))
                            // Quick FA/EN toggle
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(7.dp))
                                    .background(pal.surfaceAlt)
                                    .clickable {
                                        val next = if (s.fa) LangPref.EN else LangPref.FA
                                        onLangPref(next)
                                    }
                                    .padding(horizontal = 8.dp, vertical = 4.dp),
                            ) {
                                Text(if (s.fa) "EN" else "FA", color = pal.accent, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            }
                        }

                        // Primary actions
                        SidebarItem(s.newSession, "plus", pal, active = false) {
                            activeSessionId = UUID.randomUUID().toString()
                            lastError = ""
                            scope.launch { drawerState.close() }
                        }
                        SidebarItem(
                            activeFolder?.name ?: s.pickFolder,
                            "folder",
                            pal,
                            active = activeFolder != null,
                        ) {
                            scope.launch { drawerState.close() }
                            folderPicker.launch(null)
                        }
                        SidebarItem(s.usageAndSub, "wallet", pal, active = false) {
                            scope.launch { drawerState.close() }
                            showUsageSheet = true
                        }
                        SidebarItem(s.browser, "browser", pal, active = false) {
                            scope.launch { drawerState.close() }
                            showBrowserSheet = true
                        }
                        SidebarItem(s.mcpAndSkills, "plug", pal, active = false) {
                            scope.launch { drawerState.close() }
                            settingsTab = "mcp"
                        }
                        SidebarItem(s.settings, "settings", pal, active = false) {
                            scope.launch { drawerState.close() }
                            settingsTab = "appearance"
                        }
                        SidebarItem(s.pairWithPc, "link", pal, active = false) {
                            scope.launch { drawerState.close() }
                            onPairPc()
                        }

                        HorizontalDivider(color = pal.borderSoft)

                        // Search sessions
                        Row(
                            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(9.dp)).background(pal.surfaceAlt).padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            MiniIcon("search", pal.muted, 14.dp)
                            Spacer(Modifier.width(7.dp))
                            Box(Modifier.weight(1f)) {
                                if (sidebarSearch.isEmpty()) Text(s.searchSessions, color = pal.faint, fontSize = 12.sp)
                                    BasicTextField(
                                    value = sidebarSearch,
                                    onValueChange = { sidebarSearch = it },
                                    singleLine = true,
                                    textStyle = TextStyle(color = pal.text, fontSize = 12.sp, fontFamily = OpenCodeFonts.vazirmatn),
                                    cursorBrush = SolidColor(pal.accent),
                                    modifier = Modifier.fillMaxWidth(),
                                )
                            }
                        }

                        Text(s.sessions, color = pal.faint, fontSize = 11.sp, fontWeight = FontWeight.Medium)

                        val shownSessions = sessions.filter {
                            sidebarSearch.isBlank() || it.title.contains(sidebarSearch, ignoreCase = true)
                        }
                        Column(modifier = Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            if (shownSessions.isEmpty()) {
                                Text(
                                    if (sessions.isEmpty()) s.noSessionsYet else s.noMatchingSessions,
                                    color = pal.faint,
                                    fontSize = 12.sp,
                                    modifier = Modifier.padding(8.dp),
                                )
                            } else {
                                shownSessions.forEach { ses ->
                                    val isAct = ses.id == activeSessionId
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(9.dp))
                                            .background(if (isAct) pal.accentSoft else Color.Transparent)
                                            .clickable {
                                                activeSessionId = ses.id
                                                if (ses.folderUri.isNotBlank()) activeFolderUri = ses.folderUri
                                                agentMode = AgentMode.fromId(ses.mode)
                                                effort = ReasoningEffort.fromId(ses.effort)
                                                scope.launch { drawerState.close() }
                                            }
                                            .padding(horizontal = 9.dp, vertical = 8.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        MiniIcon("chat", if (isAct) pal.accent else pal.muted, 14.dp)
                                        Spacer(Modifier.width(8.dp))
                                        Text(
                                            ses.title.ifBlank { s.newSession },
                                            color = if (isAct) pal.text else pal.muted,
                                            fontSize = 12.5.sp,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f),
                                        )
                                        Box(
                                            modifier = Modifier.size(24.dp).clickable {
                                                val next = sessions.filterNot { it.id == ses.id }
                                                sessions = next
                                                saveSessions(prefs, next)
                                                if (activeSessionId == ses.id) activeSessionId = next.firstOrNull()?.id ?: UUID.randomUUID().toString()
                                            },
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            MiniIcon("trash", pal.faint, 13.dp)
                                        }
                                    }
                                }
                            }
                        }

                        HorizontalDivider(color = pal.borderSoft)

                        // Desktop-parity Account & Quota footer
                        val curAccount = account
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(11.dp))
                                .background(pal.surfaceAlt)
                                .border(1.dp, pal.borderSoft, RoundedCornerShape(11.dp))
                                .padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(7.dp),
                        ) {
                            curAccount?.quota5hPct?.let { pct ->
                                Column(
                                    modifier = Modifier.fillMaxWidth().clickable { expandQuota = !expandQuota },
                                    verticalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                        Text(
                                            s.quota5h,
                                            color = pal.muted,
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.Medium,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f),
                                        )
                                        Text(curAccount.quota5hText, color = pal.text, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
                                    }
                                    LinearProgressIndicator(
                                        progress = { pct.coerceIn(0f, 1f) },
                                        modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(3.dp)),
                                        color = pal.accent,
                                        trackColor = pal.bg,
                                    )
                                }
                                val wkPct = curAccount.quotaWeekPct
                                if (expandQuota && wkPct != null) {
                                    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                            Text(s.weeklyQuotaShort, color = pal.muted, fontSize = 10.sp, modifier = Modifier.weight(1f))
                                            Text(curAccount.quotaWeekText, color = pal.muted, fontSize = 9.5.sp)
                                        }
                                        LinearProgressIndicator(
                                            progress = { wkPct.coerceIn(0f, 1f) },
                                            modifier = Modifier.fillMaxWidth().height(3.5.dp).clip(RoundedCornerShape(3.dp)),
                                            color = pal.success,
                                            trackColor = pal.bg,
                                        )
                                    }
                                }
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Box(
                                    modifier = Modifier.size(32.dp).clip(CircleShape).background(pal.accent),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    val initials = (curAccount?.name?.ifBlank { curAccount.email }?.take(1) ?: "P").uppercase()
                                    Text(initials, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                }
                                Spacer(Modifier.width(9.dp))
                                Column(Modifier.weight(1f).clickable { showUsageSheet = true }) {
                                    Text(
                                        curAccount?.name?.ifBlank { curAccount.email.ifBlank { s.connected } } ?: s.connected,
                                        color = pal.text,
                                        fontSize = 12.5.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(
                                        curAccount?.walletToman?.let { "${s.walletLabel}: ${formatTomanFull(it)} ${s.toman}" } ?: s.modelsReady(models.size),
                                        color = pal.muted,
                                        fontSize = 10.5.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                                Box(
                                    modifier = Modifier.size(30.dp).clip(RoundedCornerShape(7.dp)).clickable {
                                        oauthToken = ""; apiKey = ""; models = emptyList(); account = null
                                        prefs.edit().remove(KEY_TOKEN).remove(KEY_API).apply()
                                    },
                                    contentAlignment = Alignment.Center,
                                ) {
                                    MiniIcon("logout", pal.danger, 15.dp)
                                }
                            }
                        }
                    }
                }
            },
        ) {
            Column(modifier = Modifier.fillMaxSize().background(pal.bg).statusBarsPadding().navigationBarsPadding().imePadding()) {
                // Top Bar
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        modifier = Modifier.size(36.dp).clip(RoundedCornerShape(9.dp)).background(pal.surfaceAlt).clickable { scope.launch { drawerState.open() } },
                        contentAlignment = Alignment.Center,
                    ) { MiniIcon("menu", pal.text, 18.dp) }
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            activeSession?.title?.ifBlank { s.appName } ?: s.appName,
                            color = pal.text,
                            fontSize = 14.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            selectedModel?.label ?: if (modelsLoading) s.loadingModels else s.selectModel,
                            color = pal.muted,
                            fontSize = 11.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.clickable { showModelPicker = true },
                        )
                    }
                    // Wallet pill
                    account?.walletToman?.let { bal ->
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(14.dp))
                                .background(pal.accentSoft)
                                .clickable { showUsageSheet = true }
                                .padding(horizontal = 8.dp, vertical = 5.dp),
                        ) {
                            Text("${formatTomanShort(bal.toDouble())} ${s.toman}", color = pal.accent, fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold)
                        }
                        Spacer(Modifier.width(6.dp))
                    }
                    Box(
                        modifier = Modifier.size(34.dp).clip(RoundedCornerShape(9.dp)).background(pal.surfaceAlt).clickable { showBrowserSheet = true },
                        contentAlignment = Alignment.Center,
                    ) { MiniIcon("browser", pal.text, 16.dp) }
                    Spacer(Modifier.width(6.dp))
                    Box(
                        modifier = Modifier.size(34.dp).clip(RoundedCornerShape(9.dp)).background(pal.surfaceAlt).clickable { settingsTab = "appearance" },
                        contentAlignment = Alignment.Center,
                    ) { MiniIcon("settings", pal.text, 16.dp) }
                    Spacer(Modifier.width(6.dp))
                    Box(
                        modifier = Modifier.size(34.dp).clip(RoundedCornerShape(9.dp)).background(pal.surfaceAlt).clickable {
                            activeSessionId = UUID.randomUUID().toString(); lastError = ""
                        },
                        contentAlignment = Alignment.Center,
                    ) { MiniIcon("plus", pal.text, 16.dp) }
                }
                HorizontalDivider(color = pal.borderSoft)

                // Body: Hero or Chat Timeline
                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    AnimatedContent(
                        targetState = messages.isEmpty(),
                        transitionSpec = {
                            fadeIn(MotionRole.Swap.animation(MotionPhase.Enter)) togetherWith
                                fadeOut(MotionRole.Swap.animation(MotionPhase.Exit))
                        },
                        label = "hero-chat",
                    ) { isEmpty ->
                        if (isEmpty) {
                            Column(
                                modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.Center,
                            ) {
                                Image(
                                    painter = painterResource(ai.opencode.core.R.drawable.paasta_app_icon),
                                    contentDescription = "PaastaCode",
                                    modifier = Modifier.size(62.dp).clip(RoundedCornerShape(16.dp)),
                                )
                                Spacer(Modifier.height(14.dp))
                                Text("PaastaCode", color = pal.text, fontSize = 26.sp, fontWeight = FontWeight.Bold)
                                Spacer(Modifier.height(4.dp))
                                Text(s.heroSubtitle, color = pal.muted, fontSize = 12.5.sp, textAlign = TextAlign.Center)
                                Spacer(Modifier.height(12.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(16.dp))
                                            .background(pal.accentSoft)
                                            .clickable { showModelPicker = true }
                                            .padding(horizontal = 11.dp, vertical = 5.dp),
                                    ) {
                                        Text(
                                            if (modelsLoading && models.isEmpty()) s.loadingModels else s.modelsReady(models.size),
                                            color = pal.accent,
                                            fontSize = 11.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                        )
                                    }
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(16.dp))
                                            .background(pal.surfaceAlt)
                                            .clickable { folderPicker.launch(null) }
                                            .padding(horizontal = 11.dp, vertical = 5.dp),
                                    ) {
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                            MiniIcon("folder", pal.muted, 13.dp)
                                            Text(activeFolder?.name ?: s.pickFolder, color = pal.text, fontSize = 11.5.sp)
                                        }
                                    }
                                }
                                Spacer(Modifier.height(22.dp))
                                s.starters.forEach { (title, prompt) ->
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(vertical = 4.dp)
                                            .clip(RoundedCornerShape(12.dp))
                                            .background(pal.surfaceAlt)
                                            .border(1.dp, pal.borderSoft, RoundedCornerShape(12.dp))
                                            .clickable { sendMessage(prompt) }
                                            .padding(horizontal = 14.dp, vertical = 12.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        MiniIcon("spark", pal.accent, 15.dp)
                                        Spacer(Modifier.width(10.dp))
                                        Column(Modifier.weight(1f)) {
                                            Text(title, color = pal.text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                            Text(prompt, color = pal.muted, fontSize = 11.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        }
                                    }
                                }
                            }
                        } else {
                            LazyColumn(
                                state = listState,
                                modifier = Modifier.fillMaxSize().padding(horizontal = 12.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                item { Spacer(Modifier.height(6.dp)) }
                                itemsIndexed(messages, key = { idx, _ -> "$activeSessionId:$idx" }) { _, msg ->
                                    val visibleState = remember { MutableTransitionState(false).apply { targetState = true } }
                                    androidx.compose.animation.AnimatedVisibility(
                                        visibleState = visibleState,
                                        enter = fadeIn(MotionRole.MicroIn.animation(MotionPhase.Enter)) + slideInVertically { it / 6 },
                                    ) {
                                        when (msg.role) {
                                            "user" -> Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                                                Box(
                                                    modifier = Modifier
                                                        .widthIn(max = 310.dp)
                                                        .clip(RoundedCornerShape(14.dp))
                                                        .background(pal.userBubble)
                                                        .border(1.dp, pal.borderSoft, RoundedCornerShape(14.dp))
                                                        .padding(horizontal = 13.dp, vertical = 9.dp),
                                                ) {
                                                    Text(msg.text, color = pal.text, fontSize = 13.5.sp, lineHeight = 20.sp)
                                                }
                                            }
                                            "tool" -> {
                                                var expanded by remember { mutableStateOf(false) }
                                                Column(
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .clip(RoundedCornerShape(10.dp))
                                                        .background(pal.surfaceAlt)
                                                        .border(1.dp, pal.borderSoft, RoundedCornerShape(10.dp))
                                                        .clickable { expanded = !expanded }
                                                        .padding(horizontal = 10.dp, vertical = 8.dp),
                                                    verticalArrangement = Arrangement.spacedBy(5.dp),
                                                ) {
                                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                                        MiniIcon("wrench", pal.accent, 13.dp)
                                                        Spacer(Modifier.width(7.dp))
                                                        Text(
                                                            msg.toolName.ifBlank { s.toolOutputLabel },
                                                            color = pal.text,
                                                            fontSize = 11.5.sp,
                                                            fontWeight = FontWeight.SemiBold,
                                                            fontFamily = OpenCodeFonts.monospace,
                                                            modifier = Modifier.weight(1f),
                                                        )
                                                        Text(
                                                            if (expanded) s.hideDetails else s.tapToExpand,
                                                            color = pal.faint,
                                                            fontSize = 10.sp,
                                                        )
                                                    }
                                                    Text(
                                                        if (expanded) msg.text else msg.text.take(120).replace('\n', ' '),
                                                        color = pal.muted,
                                                        fontSize = 11.sp,
                                                        fontFamily = OpenCodeFonts.monospace,
                                                        maxLines = if (expanded) 40 else 2,
                                                        overflow = TextOverflow.Ellipsis,
                                                        style = TextStyle(textDirection = TextDirection.Ltr),
                                                    )
                                                }
                                            }
                                            else -> AssistantMessageBubble(msg, pal, s) { txt ->
                                                copyToClipboard(ctx, txt)
                                            }
                                        }
                                    }
                                }
                                if (sending) {
                                    item {
                                        TypingIndicatorRow(
                                            label = if (activeToolLabel.isNotBlank()) s.runningTool(activeToolLabel) else s.thinking,
                                            pal = pal,
                                        )
                                    }
                                }
                                item { Spacer(Modifier.height(8.dp)) }
                            }
                        }
                    }
                }

                // Error banner
                AnimatedVisibility(visible = lastError.isNotBlank()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 4.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(Color(0x22EF4444))
                            .border(1.dp, pal.danger, RoundedCornerShape(10.dp))
                            .padding(horizontal = 10.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(lastError, color = pal.danger, fontSize = 11.5.sp, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        TextButton(onClick = { showModelPicker = true }) { Text(s.selectModel, fontSize = 11.sp) }
                    }
                }

                // Slash / @Mention Popover
                val isSlash = draft.startsWith("/") && !draft.contains(" ")
                val isMention = draft.contains("@") && draft.substringAfterLast("@").none { it == ' ' }
                SkillsAndMentionPopover(
                    visible = isSlash || isMention,
                    pal = pal,
                    skills = enabledSkills,
                    isSlash = isSlash,
                    filter = if (isSlash) draft.removePrefix("/") else draft.substringAfterLast("@"),
                    activeFolder = activeFolder,
                    mcpServers = mcpServers,
                    s = s,
                    onPickSkill = { sk ->
                        activeSkill = sk
                        draft = ""
                    },
                    onPickMention = { m ->
                        draft = draft.substringBeforeLast("@") + m
                    },
                )

                // Desktop-parity Composer Card
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 8.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .background(pal.surface)
                        .border(1.dp, pal.border, RoundedCornerShape(16.dp))
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    // Active Skill / Folder tag row
                    if (activeSkill != null || activeFolder != null) {
                        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            activeSkill?.let { sk ->
                                Row(
                                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(pal.accentSoft).padding(horizontal = 8.dp, vertical = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    MiniIcon("spark", pal.accent, 12.dp)
                                    Spacer(Modifier.width(4.dp))
                                    Text("/${sk.trigger}", color = pal.accent, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                                    Spacer(Modifier.width(5.dp))
                                    MiniIcon("close", pal.accent, 11.dp, Modifier.clickable { activeSkill = null })
                                }
                            }
                            activeFolder?.let { f ->
                                Row(
                                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(pal.surfaceAlt).clickable { settingsTab = "folders" }.padding(horizontal = 8.dp, vertical = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    MiniIcon("folder", pal.muted, 12.dp)
                                    Spacer(Modifier.width(4.dp))
                                    Text(f.name, color = pal.text, fontSize = 11.sp)
                                }
                            }
                        }
                    }

                    // Input box
                    Box(modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
                        if (draft.isEmpty()) Text(s.composerHint, color = pal.faint, fontSize = 13.5.sp)
                        BasicTextField(
                            value = draft,
                            onValueChange = { draft = it },
                            textStyle = TextStyle(color = pal.text, fontSize = 13.5.sp, lineHeight = 20.sp, fontFamily = OpenCodeFonts.vazirmatn),
                            cursorBrush = SolidColor(pal.accent),
                            maxLines = 5,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }

                    // Controls row: Build/Plan + Reasoning Effort + Model Picker + Send/Stop
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Row(
                            modifier = Modifier.weight(1f).horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            // Build / Plan Mode toggle
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (agentMode == AgentMode.PLAN) Color(0x26F59E0B) else pal.surfaceAlt)
                                    .border(1.dp, if (agentMode == AgentMode.PLAN) pal.warning else pal.borderSoft, RoundedCornerShape(8.dp))
                                    .clickable {
                                        agentMode = if (agentMode == AgentMode.BUILD) AgentMode.PLAN else AgentMode.BUILD
                                        prefs.edit().putString(KEY_MODE, agentMode.id).apply()
                                    }
                                    .padding(horizontal = 8.dp, vertical = 5.dp),
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                    MiniIcon(
                                        if (agentMode == AgentMode.PLAN) "plan" else "build",
                                        if (agentMode == AgentMode.PLAN) pal.warning else pal.text,
                                        13.dp,
                                    )
                                    Text(
                                        if (agentMode == AgentMode.PLAN) s.modePlan else s.modeBuild,
                                        color = if (agentMode == AgentMode.PLAN) pal.warning else pal.text,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                }
                            }

                            // Reasoning / Thinking Effort selector
                            if (selectedModel?.hasThink != false) {
                                val nextEffort = when (effort) {
                                    ReasoningEffort.DEFAULT -> ReasoningEffort.LOW
                                    ReasoningEffort.LOW -> ReasoningEffort.MEDIUM
                                    ReasoningEffort.MEDIUM -> ReasoningEffort.HIGH
                                    ReasoningEffort.HIGH -> ReasoningEffort.DEFAULT
                                }
                                val effortText = when (effort) {
                                    ReasoningEffort.DEFAULT -> s.thinkDefault
                                    ReasoningEffort.LOW -> s.thinkLow
                                    ReasoningEffort.MEDIUM -> s.thinkMedium
                                    ReasoningEffort.HIGH -> s.thinkHigh
                                }
                                val effActive = effort != ReasoningEffort.DEFAULT
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(if (effActive) pal.accentSoft else pal.surfaceAlt)
                                        .border(1.dp, if (effActive) pal.accent else pal.borderSoft, RoundedCornerShape(8.dp))
                                        .clickable {
                                            effort = nextEffort
                                            prefs.edit().putString(KEY_THINK, effort.id).apply()
                                        }
                                        .padding(horizontal = 8.dp, vertical = 5.dp),
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        MiniIcon("brain", if (effActive) pal.accent else pal.muted, 12.dp)
                                        Text(effortText, color = if (effActive) pal.accent else pal.muted, fontSize = 11.sp, fontWeight = FontWeight.Medium)
                                    }
                                }
                            }

                            // Model selector pill
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(pal.surfaceAlt)
                                    .border(1.dp, pal.borderSoft, RoundedCornerShape(8.dp))
                                    .clickable { showModelPicker = true }
                                    .padding(horizontal = 8.dp, vertical = 5.dp),
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(
                                        selectedModel?.label?.take(22) ?: s.selectModel,
                                        color = pal.text,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Medium,
                                        maxLines = 1,
                                    )
                                    MiniIcon("chevron", pal.muted, 11.dp)
                                }
                            }
                        }

                        // Send / Stop button
                        Box(
                            modifier = Modifier
                                .size(34.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (sending) pal.danger else if (draft.isNotBlank()) pal.accent else pal.surfaceAlt)
                                .clickable {
                                    if (sending) {
                                        sendJob?.cancel()
                                        sending = false
                                        activeToolLabel = ""
                                    } else {
                                        sendMessage()
                                    }
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            MiniIcon(
                                if (sending) "stop" else "send",
                                if (sending || draft.isNotBlank()) Color.White else pal.faint,
                                16.dp,
                            )
                        }
                    }
                }
            }
        }

        if (showModelPicker) {
            DesktopModelPickerSheet(
                s = s,
                pal = pal,
                models = models,
                selectedId = selectedModelId,
                loading = modelsLoading,
                onRefresh = { refreshCatalog() },
                onSelect = { m ->
                    selectedModelId = m.id
                    prefs.edit().putString(KEY_MODEL, m.id).apply()
                    showModelPicker = false
                },
                onDismiss = { showModelPicker = false },
            )
        }

        if (showUsageSheet) {
            UsageSheet(
                s = s,
                pal = pal,
                account = account,
                onRefresh = {
                    if (oauthToken.isNotBlank()) scope.launch { fetchAccountSummary(oauthToken)?.let { account = it } }
                },
                onDismiss = { showUsageSheet = false },
            )
        }

        if (showBrowserSheet) {
            PaastaBrowserSheet(
                s = s,
                pal = pal,
                onAttachContext = { title, url, snippet ->
                    val block = "[Web: $title ($url)]\n${snippet.take(2500)}"
                    draft = if (draft.isBlank()) block else "$draft\n\n$block"
                    showBrowserSheet = false
                },
                onDismiss = { showBrowserSheet = false },
            )
        }

        settingsTab?.let { initTab ->
            DesktopSettingsSheet(
                s = s,
                pal = pal,
                initialTab = initTab,
                darkOverride = darkOverride,
                onDarkOverride = onDarkOverride,
                langPref = langPref,
                onLangPref = onLangPref,
                account = account,
                apiKey = apiKey,
                onSaveApiKey = { newKey ->
                    apiKey = newKey
                    prefs.edit().putString(KEY_API, newKey).apply()
                    refreshCatalog()
                },
                onPairPc = onPairPc,
                onSignOut = {
                    oauthToken = ""; apiKey = ""; models = emptyList(); account = null
                    prefs.edit().remove(KEY_TOKEN).remove(KEY_API).apply()
                    settingsTab = null
                },
                modelsCount = models.size,
                onRefreshModels = { refreshCatalog() },
                enableFiles = enableFiles,
                onToggleFiles = { enableFiles = it; prefs.edit().putBoolean(KEY_BUILTIN_FILES, it).apply() },
                enableWeb = enableWeb,
                onToggleWeb = { enableWeb = it; prefs.edit().putBoolean(KEY_BUILTIN_WEB, it).apply() },
                enableDevice = enableDevice,
                onToggleDevice = { enableDevice = it; prefs.edit().putBoolean(KEY_BUILTIN_DEVICE, it).apply() },
                mcpServers = mcpServers,
                onUpdateMcpServers = { mcpServers = it; saveMcpServers(prefs, it) },
                allSkills = allSkills,
                disabledSkillIds = disabledSkillIds,
                onToggleSkill = { id, on ->
                    val next = if (on) disabledSkillIds - id else disabledSkillIds + id
                    disabledSkillIds = next
                    prefs.edit().putString(KEY_DISABLED_SKILLS, next.joinToString(",")).apply()
                },
                onAddSkill = { sk ->
                    val next = customSkills + sk
                    customSkills = next
                    saveCustomSkills(prefs, next)
                },
                onDeleteSkill = { id ->
                    val next = customSkills.filterNot { it.id == id }
                    customSkills = next
                    saveCustomSkills(prefs, next)
                },
                activeFolder = activeFolder,
                recentFolders = recentFolders,
                onPickFolder = { folderPicker.launch(null) },
                onSelectFolder = { f ->
                    activeFolderUri = f.uri
                    prefs.edit().putString(KEY_ACTIVE_FOLDER, f.uri).apply()
                },
                onClearFolder = {
                    activeFolderUri = ""
                    prefs.edit().remove(KEY_ACTIVE_FOLDER).apply()
                },
                defaultMode = agentMode,
                onDefaultMode = { agentMode = it; prefs.edit().putString(KEY_MODE, it.id).apply() },
                defaultEffort = effort,
                onDefaultEffort = { effort = it; prefs.edit().putString(KEY_THINK, it.id).apply() },
                autoCompact = autoCompact,
                onToggleAutoCompact = { autoCompact = it; prefs.edit().putBoolean(KEY_AUTO_COMPACT, it).apply() },
                onDismiss = { settingsTab = null },
            )
        }
    }
}

@Composable
private fun SidebarItem(label: String, icon: String, pal: DesktopPal, active: Boolean, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(9.dp))
            .background(if (active) pal.accentSoft else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        MiniIcon(icon, if (active) pal.accent else pal.muted, 16.dp)
        Spacer(Modifier.width(10.dp))
        Text(
            label,
            color = if (active) pal.accent else pal.text,
            fontSize = 13.sp,
            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun TypingIndicatorRow(label: String, pal: DesktopPal) {
    val inf = rememberInfiniteTransition(label = "typing")
    val a by inf.animateFloat(
        initialValue = 0.35f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(650), RepeatMode.Reverse),
        label = "pulse",
    )
    Row(
        modifier = Modifier.padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp, color = pal.accent)
        Text(label, color = pal.muted, fontSize = 12.sp, modifier = Modifier.alpha(a))
    }
}

@Composable
private fun AssistantMessageBubble(msg: ChatMsg, pal: DesktopPal, s: PaastaUiStrings, onCopy: (String) -> Unit) {
    val segments = remember(msg.text) { splitMarkdownCodeBlocks(msg.text) }
    Column(
        modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (msg.model.isNotBlank()) {
            Text(msg.model, color = pal.faint, fontSize = 10.5.sp, fontWeight = FontWeight.Medium)
        }
        segments.forEach { (isCode, lang, content) ->
            if (!isCode) {
                if (content.isNotBlank()) {
                    Text(content.trim(), color = pal.text, fontSize = 13.5.sp, lineHeight = 21.sp)
                }
            } else {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(pal.codeBg)
                            .border(1.dp, pal.border, RoundedCornerShape(10.dp)),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth().background(Color(0xFF18181B)).padding(horizontal = 10.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(lang.ifBlank { "code" }, color = Color(0xFFA1A1AA), fontSize = 11.sp, fontFamily = OpenCodeFonts.monospace)
                            Spacer(Modifier.weight(1f))
                            Row(
                                modifier = Modifier.clickable { onCopy(content) }.padding(horizontal = 6.dp, vertical = 2.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                MiniIcon("copy", Color(0xFFA1A1AA), 12.dp)
                                Text(s.copyCode, color = Color(0xFFA1A1AA), fontSize = 11.sp)
                            }
                        }
                        Text(
                            content.trimEnd(),
                            color = Color(0xFFF4F4F5),
                            fontSize = 12.sp,
                            fontFamily = OpenCodeFonts.monospace,
                            lineHeight = 18.sp,
                            style = TextStyle(textDirection = TextDirection.Ltr),
                            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(10.dp),
                        )
                    }
                }
            }
        }
        if (msg.imageUrl.isNotBlank()) {
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                Text(
                    "${s.imageGeneratedCaption}\n${msg.imageUrl}",
                    color = pal.accent,
                    fontSize = 12.sp,
                    modifier = Modifier.clickable { onCopy(msg.imageUrl) },
                )
            }
        }
    }
}

private fun splitMarkdownCodeBlocks(text: String): List<Triple<Boolean, String, String>> {
    val out = ArrayList<Triple<Boolean, String, String>>()
    val regex = Regex("```([a-zA-Z0-9_+-]*)\\r?\\n([\\s\\S]*?)```")
    var last = 0
    for (m in regex.findAll(text)) {
        if (m.range.first > last) out.add(Triple(false, "", text.substring(last, m.range.first)))
        out.add(Triple(true, m.groupValues[1], m.groupValues[2]))
        last = m.range.last + 1
    }
    if (last < text.length) out.add(Triple(false, "", text.substring(last)))
    if (out.isEmpty()) out.add(Triple(false, "", text))
    return out
}

@Composable
private fun StandaloneSignInView(
    s: PaastaUiStrings,
    pal: DesktopPal,
    langPref: LangPref,
    onLangPref: (LangPref) -> Unit,
    onPairPc: () -> Unit,
    onAuthenticated: (oauthToken: String, apiKey: String) -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var authUrl by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var showKey by remember { mutableStateOf(false) }
    var keyInput by remember { mutableStateOf("") }
    var loginJob by remember { mutableStateOf<Job?>(null) }

    Column(
        modifier = Modifier.fillMaxSize().background(pal.bg).statusBarsPadding().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        // Language quick toggle top
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(pal.surfaceAlt)
                    .clickable { onLangPref(if (s.fa) LangPref.EN else LangPref.FA) }
                    .padding(horizontal = 10.dp, vertical = 6.dp),
            ) {
                Text(if (s.fa) "English" else "فارسی", color = pal.accent, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            }
        }
        Spacer(Modifier.height(24.dp))
        Image(
            painter = painterResource(ai.opencode.core.R.drawable.paasta_app_icon),
            contentDescription = "PaastaCode",
            modifier = Modifier.size(72.dp).clip(RoundedCornerShape(18.dp)),
        )
        Spacer(Modifier.height(14.dp))
        Image(
            painter = painterResource(
                if (pal.dark) ai.opencode.core.R.drawable.paasta_logo_white else ai.opencode.core.R.drawable.paasta_logo_color,
            ),
            contentDescription = "PaastaCloud",
            modifier = Modifier.height(34.dp),
        )
        Spacer(Modifier.height(18.dp))
        Text(s.signInWithPaasta, color = pal.text, fontSize = 21.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
        Spacer(Modifier.height(6.dp))
        Text(s.signInHint, color = pal.muted, fontSize = 13.sp, textAlign = TextAlign.Center)
        Spacer(Modifier.height(6.dp))
        Text(s.signInRulesNote, color = pal.faint, fontSize = 11.sp, textAlign = TextAlign.Center)
        Spacer(Modifier.height(22.dp))

        if (authUrl.isNotBlank()) {
            Column(
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(pal.surfaceAlt).padding(14.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = pal.accent)
                Text(s.waitForApproval, color = pal.text, fontSize = 13.sp, textAlign = TextAlign.Center)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { openUrl(ctx, authUrl) }) { Text(s.openBrowserAgain, fontSize = 12.sp) }
                    OutlinedButton(onClick = { copyToClipboard(ctx, authUrl) }) { Text(s.copyLink, fontSize = 12.sp) }
                }
                TextButton(onClick = { loginJob?.cancel(); authUrl = ""; busy = false }) { Text(s.cancel, color = pal.danger) }
            }
        } else {
            Button(
                enabled = !busy,
                colors = ButtonDefaults.buttonColors(containerColor = pal.accent),
                onClick = {
                    busy = true; error = ""
                    loginJob = scope.launch {
                        val started = startDeviceLogin()
                        if (started == null) {
                            busy = false; error = s.loginFailed; return@launch
                        }
                        authUrl = started.second
                        openUrl(ctx, started.second)
                        val tok = pollDeviceToken(started.first)
                        if (tok == null) {
                            authUrl = ""; busy = false; error = s.loginFailed; return@launch
                        }
                        val k = fetchAiKey(tok).orEmpty()
                        authUrl = ""; busy = false
                        onAuthenticated(tok, k)
                    }
                },
                modifier = Modifier.fillMaxWidth().height(48.dp),
                shape = RoundedCornerShape(12.dp),
            ) {
                if (busy) CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = Color.White)
                else Text(s.signInWithBrowser, color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
            }
        }

        if (error.isNotBlank()) {
            Spacer(Modifier.height(10.dp))
            Text(error, color = pal.danger, fontSize = 12.sp, textAlign = TextAlign.Center)
        }

        Spacer(Modifier.height(14.dp))
        TextButton(onClick = { showKey = !showKey }) {
            Text(s.useApiKey, color = pal.accent, fontSize = 12.5.sp)
        }
        AnimatedVisibility(visible = showKey) {
            Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = keyInput,
                    onValueChange = { keyInput = it },
                    singleLine = true,
                    label = { Text(s.apiKeyLabel) },
                    modifier = Modifier.fillMaxWidth(),
                )
                Button(
                    enabled = keyInput.trim().length > 10,
                    onClick = { onAuthenticated("", keyInput.trim()) },
                    colors = ButtonDefaults.buttonColors(containerColor = pal.accent),
                    modifier = Modifier.fillMaxWidth(),
                ) { Text(s.saveAndContinue, color = Color.White) }
            }
        }

        Spacer(Modifier.height(10.dp))
        OutlinedButton(onClick = onPairPc, modifier = Modifier.fillMaxWidth()) {
            Text(s.pairWithPc)
        }
    }
}

private fun openUrl(ctx: Context, url: String) {
    runCatching {
        ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}

private fun copyToClipboard(ctx: Context, text: String) {
    val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
    cm.setPrimaryClip(ClipData.newPlainText("PaastaCode", text))
}
