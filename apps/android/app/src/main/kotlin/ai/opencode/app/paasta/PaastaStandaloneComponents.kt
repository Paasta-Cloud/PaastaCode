package ai.opencode.app.paasta

import ai.opencode.app.BuildConfig
import ai.opencode.core.motion.MotionPhase
import ai.opencode.core.motion.MotionRole
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import java.util.Locale
import java.util.UUID

val PaastaBlue = Color(0xFF145AF0)

data class DesktopPal(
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

fun desktopPal(dark: Boolean): DesktopPal = if (dark) {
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

@Composable
fun MiniIcon(
    name: String,
    tint: Color,
    size: Dp = 18.dp,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.size(size)) {
        val w = this.size.width
        val h = this.size.height
        val sw = w * 0.095f
        val stroke = Stroke(width = sw, cap = StrokeCap.Round, join = StrokeJoin.Round)
        when (name) {
            "menu" -> {
                drawLine(tint, Offset(w * 0.16f, h * 0.28f), Offset(w * 0.84f, h * 0.28f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.16f, h * 0.50f), Offset(w * 0.84f, h * 0.50f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.16f, h * 0.72f), Offset(w * 0.84f, h * 0.72f), sw, StrokeCap.Round)
            }
            "plus" -> {
                drawLine(tint, Offset(w * 0.5f, h * 0.2f), Offset(w * 0.5f, h * 0.8f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.2f, h * 0.5f), Offset(w * 0.8f, h * 0.5f), sw, StrokeCap.Round)
            }
            "search" -> {
                drawCircle(tint, radius = w * 0.27f, center = Offset(w * 0.43f, h * 0.43f), style = stroke)
                drawLine(tint, Offset(w * 0.63f, h * 0.63f), Offset(w * 0.84f, h * 0.84f), sw, StrokeCap.Round)
            }
            "send" -> {
                val p = Path().apply {
                    moveTo(w * 0.5f, h * 0.8f)
                    lineTo(w * 0.5f, h * 0.22f)
                    moveTo(w * 0.25f, h * 0.45f)
                    lineTo(w * 0.5f, h * 0.2f)
                    lineTo(w * 0.75f, h * 0.45f)
                }
                drawPath(p, tint, style = stroke)
            }
            "stop" -> {
                drawRoundRect(tint, topLeft = Offset(w * 0.28f, h * 0.28f), size = Size(w * 0.44f, h * 0.44f), cornerRadius = CornerRadius(w * 0.08f))
            }
            "close" -> {
                drawLine(tint, Offset(w * 0.24f, h * 0.24f), Offset(w * 0.76f, h * 0.76f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.76f, h * 0.24f), Offset(w * 0.24f, h * 0.76f), sw, StrokeCap.Round)
            }
            "folder" -> {
                val p = Path().apply {
                    moveTo(w * 0.14f, h * 0.28f)
                    lineTo(w * 0.42f, h * 0.28f)
                    lineTo(w * 0.52f, h * 0.39f)
                    lineTo(w * 0.86f, h * 0.39f)
                    lineTo(w * 0.86f, h * 0.76f)
                    lineTo(w * 0.14f, h * 0.76f)
                    close()
                }
                drawPath(p, tint, style = stroke)
            }
            "settings" -> {
                drawCircle(tint, radius = w * 0.16f, center = Offset(w * 0.5f, h * 0.5f), style = stroke)
                drawCircle(tint, radius = w * 0.33f, center = Offset(w * 0.5f, h * 0.5f), style = stroke)
                for (i in 0 until 4) {
                    val a = i * Math.PI / 2.0
                    val x1 = (0.5f + 0.33f * kotlin.math.cos(a)).toFloat() * w
                    val y1 = (0.5f + 0.33f * kotlin.math.sin(a)).toFloat() * h
                    val x2 = (0.5f + 0.44f * kotlin.math.cos(a)).toFloat() * w
                    val y2 = (0.5f + 0.44f * kotlin.math.sin(a)).toFloat() * h
                    drawLine(tint, Offset(x1, y1), Offset(x2, y2), sw, StrokeCap.Round)
                }
            }
            "plug" -> {
                drawLine(tint, Offset(w * 0.35f, h * 0.18f), Offset(w * 0.35f, h * 0.38f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.65f, h * 0.18f), Offset(w * 0.65f, h * 0.38f), sw, StrokeCap.Round)
                drawRoundRect(tint, Offset(w * 0.24f, h * 0.38f), Size(w * 0.52f, h * 0.26f), CornerRadius(w * 0.12f), style = stroke)
                drawLine(tint, Offset(w * 0.5f, h * 0.64f), Offset(w * 0.5f, h * 0.85f), sw, StrokeCap.Round)
            }
            "spark" -> {
                val p = Path().apply {
                    moveTo(w * 0.5f, h * 0.14f)
                    lineTo(w * 0.59f, h * 0.41f)
                    lineTo(w * 0.86f, h * 0.5f)
                    lineTo(w * 0.59f, h * 0.59f)
                    lineTo(w * 0.5f, h * 0.86f)
                    lineTo(w * 0.41f, h * 0.59f)
                    lineTo(w * 0.14f, h * 0.5f)
                    lineTo(w * 0.41f, h * 0.41f)
                    close()
                }
                drawPath(p, tint, style = stroke)
            }
            "brain" -> {
                drawCircle(tint, radius = w * 0.21f, center = Offset(w * 0.37f, h * 0.43f), style = stroke)
                drawCircle(tint, radius = w * 0.21f, center = Offset(w * 0.63f, h * 0.43f), style = stroke)
                drawLine(tint, Offset(w * 0.5f, h * 0.26f), Offset(w * 0.5f, h * 0.74f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.30f, h * 0.66f), Offset(w * 0.70f, h * 0.66f), sw, StrokeCap.Round)
            }
            "wrench" -> {
                drawLine(tint, Offset(w * 0.24f, h * 0.76f), Offset(w * 0.68f, h * 0.32f), sw * 1.15f, StrokeCap.Round)
                drawCircle(tint, radius = w * 0.16f, center = Offset(w * 0.72f, h * 0.28f), style = stroke)
            }
            "compass" -> {
                drawCircle(tint, radius = w * 0.34f, center = Offset(w * 0.5f, h * 0.5f), style = stroke)
                val p = Path().apply {
                    moveTo(w * 0.63f, h * 0.37f)
                    lineTo(w * 0.55f, h * 0.55f)
                    lineTo(w * 0.37f, h * 0.63f)
                    lineTo(w * 0.45f, h * 0.45f)
                    close()
                }
                drawPath(p, tint, style = stroke)
            }
            "wallet" -> {
                drawRoundRect(tint, Offset(w * 0.14f, h * 0.26f), Size(w * 0.72f, h * 0.5f), CornerRadius(w * 0.1f), style = stroke)
                drawCircle(tint, radius = w * 0.06f, center = Offset(w * 0.68f, h * 0.51f))
            }
            "refresh" -> {
                drawArc(tint, startAngle = 25f, sweepAngle = 290f, useCenter = false, topLeft = Offset(w * 0.2f, h * 0.2f), size = Size(w * 0.6f, h * 0.6f), style = stroke)
                drawLine(tint, Offset(w * 0.78f, h * 0.18f), Offset(w * 0.78f, h * 0.38f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.60f, h * 0.38f), Offset(w * 0.78f, h * 0.38f), sw, StrokeCap.Round)
            }
            "check" -> {
                val p = Path().apply {
                    moveTo(w * 0.2f, h * 0.52f)
                    lineTo(w * 0.42f, h * 0.74f)
                    lineTo(w * 0.82f, h * 0.28f)
                }
                drawPath(p, tint, style = stroke)
            }
            "chevron" -> {
                val p = Path().apply {
                    moveTo(w * 0.26f, h * 0.38f)
                    lineTo(w * 0.5f, h * 0.62f)
                    lineTo(w * 0.74f, h * 0.38f)
                }
                drawPath(p, tint, style = stroke)
            }
            "link" -> {
                drawRoundRect(tint, Offset(w * 0.16f, h * 0.36f), Size(w * 0.38f, h * 0.28f), CornerRadius(w * 0.14f), style = stroke)
                drawRoundRect(tint, Offset(w * 0.46f, h * 0.36f), Size(w * 0.38f, h * 0.28f), CornerRadius(w * 0.14f), style = stroke)
            }
            "globe" -> {
                drawCircle(tint, radius = w * 0.34f, center = Offset(w * 0.5f, h * 0.5f), style = stroke)
                drawLine(tint, Offset(w * 0.16f, h * 0.5f), Offset(w * 0.84f, h * 0.5f), sw * 0.8f, StrokeCap.Round)
                drawOval(tint, Offset(w * 0.34f, h * 0.16f), Size(w * 0.32f, h * 0.68f), style = stroke)
            }
            "trash" -> {
                drawLine(tint, Offset(w * 0.2f, h * 0.28f), Offset(w * 0.8f, h * 0.28f), sw, StrokeCap.Round)
                drawRoundRect(tint, Offset(w * 0.28f, h * 0.28f), Size(w * 0.44f, h * 0.52f), CornerRadius(w * 0.08f), style = stroke)
                drawLine(tint, Offset(w * 0.4f, h * 0.2f), Offset(w * 0.6f, h * 0.2f), sw, StrokeCap.Round)
            }
            "logout" -> {
                val p = Path().apply {
                    moveTo(w * 0.48f, h * 0.2f)
                    lineTo(w * 0.22f, h * 0.2f)
                    lineTo(w * 0.22f, h * 0.8f)
                    lineTo(w * 0.48f, h * 0.8f)
                }
                drawPath(p, tint, style = stroke)
                drawLine(tint, Offset(w * 0.42f, h * 0.5f), Offset(w * 0.82f, h * 0.5f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.67f, h * 0.34f), Offset(w * 0.82f, h * 0.5f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.67f, h * 0.66f), Offset(w * 0.82f, h * 0.5f), sw, StrokeCap.Round)
            }
            "home" -> {
                val p = Path().apply {
                    moveTo(w * 0.16f, h * 0.48f)
                    lineTo(w * 0.5f, h * 0.2f)
                    lineTo(w * 0.84f, h * 0.48f)
                    moveTo(w * 0.26f, h * 0.46f)
                    lineTo(w * 0.26f, h * 0.8f)
                    lineTo(w * 0.74f, h * 0.8f)
                    lineTo(w * 0.74f, h * 0.46f)
                }
                drawPath(p, tint, style = stroke)
            }
            "chat" -> {
                drawRoundRect(tint, Offset(w * 0.16f, h * 0.22f), Size(w * 0.68f, h * 0.48f), CornerRadius(w * 0.12f), style = stroke)
                drawLine(tint, Offset(w * 0.32f, h * 0.7f), Offset(w * 0.26f, h * 0.84f), sw, StrokeCap.Round)
            }
            "copy" -> {
                drawRoundRect(tint, Offset(w * 0.32f, h * 0.32f), Size(w * 0.48f, h * 0.48f), CornerRadius(w * 0.08f), style = stroke)
                drawLine(tint, Offset(w * 0.2f, h * 0.64f), Offset(w * 0.2f, h * 0.2f), sw, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.2f, h * 0.2f), Offset(w * 0.64f, h * 0.2f), sw, StrokeCap.Round)
            }
            "sun" -> {
                drawCircle(tint, radius = w * 0.2f, center = Offset(w * 0.5f, h * 0.5f), style = stroke)
                for (i in 0 until 8) {
                    val a = i * Math.PI / 4.0
                    drawLine(
                        tint,
                        Offset((0.5f + 0.3f * kotlin.math.cos(a)).toFloat() * w, (0.5f + 0.3f * kotlin.math.sin(a)).toFloat() * h),
                        Offset((0.5f + 0.42f * kotlin.math.cos(a)).toFloat() * w, (0.5f + 0.42f * kotlin.math.sin(a)).toFloat() * h),
                        sw * 0.8f, StrokeCap.Round,
                    )
                }
            }
            "moon" -> {
                drawCircle(tint, radius = w * 0.3f, center = Offset(w * 0.48f, h * 0.5f), style = stroke)
            }
        }
    }
}

@Composable
fun CapabilityPill(text: String, bg: Color, fg: Color) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(6.dp))
            .background(bg)
            .padding(horizontal = 6.dp, vertical = 2.dp),
    ) {
        Text(text, color = fg, fontSize = 10.sp, fontWeight = FontWeight.Medium, maxLines = 1)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DesktopModelPickerSheet(
    s: PaastaUiStrings,
    pal: DesktopPal,
    models: List<PaastaModel>,
    selectedId: String,
    loading: Boolean,
    onRefresh: () -> Unit,
    onSelect: (PaastaModel) -> Unit,
    onDismiss: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var query by remember { mutableStateOf("") }
    var tab by remember { mutableStateOf(ModelTab.ALL_CHAT) }
    var sort by remember { mutableStateOf(ModelSort.DEFAULT) }
    var brand by remember { mutableStateOf("") }

    val allChat = remember(models) { models.filter { it.kind == ModelKind.CHAT } }
    val creditModels = remember(allChat) { allChat.filter { it.isCreditPlan } }
    val walletModels = remember(allChat) { allChat.filter { it.isWallet } }
    val imageModels = remember(models) { models.filter { it.kind == ModelKind.IMAGE } }
    val videoModels = remember(models) { models.filter { it.kind == ModelKind.VIDEO } }

    val baseList = when (tab) {
        ModelTab.ALL_CHAT -> allChat
        ModelTab.CREDIT -> creditModels
        ModelTab.WALLET -> walletModels
        ModelTab.IMAGE -> imageModels
        ModelTab.VIDEO -> videoModels
    }

    val filtered = remember(baseList, query, sort, brand, tab) {
        val q = query.trim().lowercase(Locale.ROOT)
        val narrowed = baseList.filter { m ->
            val qOk = q.isEmpty() || m.label.lowercase(Locale.ROOT).contains(q) || m.id.lowercase(Locale.ROOT).contains(q)
            qOk && matchesBrand(m, brand)
        }
        sortPaastaModels(narrowed, sort, onCreditTab = tab == ModelTab.CREDIT)
    }

    val tabs = remember(allChat.size, creditModels.size, walletModels.size, imageModels.size, videoModels.size, s) {
        buildList {
            add(Triple(ModelTab.ALL_CHAT, s.tabAllChat, allChat.size))
            if (creditModels.isNotEmpty()) add(Triple(ModelTab.CREDIT, s.tabCredit, creditModels.size))
            add(Triple(ModelTab.WALLET, s.tabWallet, walletModels.size))
            add(Triple(ModelTab.IMAGE, s.tabImage, imageModels.size))
            add(Triple(ModelTab.VIDEO, s.tabVideo, videoModels.size))
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = pal.surface,
        contentColor = pal.text,
    ) {
        Column(modifier = Modifier.fillMaxWidth().fillMaxHeight(0.86f).padding(horizontal = 14.dp)) {
            // Header
            Row(
                modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(s.selectModel, color = pal.text, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.width(8.dp))
                CapabilityPill("${models.size}", pal.surfaceAlt, pal.muted)
                Spacer(Modifier.weight(1f))
                if (loading) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = pal.accent)
                    Spacer(Modifier.width(8.dp))
                }
                Box(
                    modifier = Modifier
                        .size(32.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(pal.surfaceAlt)
                        .clickable(onClick = onRefresh),
                    contentAlignment = Alignment.Center,
                ) {
                    MiniIcon("refresh", pal.text, 15.dp)
                }
                Spacer(Modifier.width(6.dp))
                Box(
                    modifier = Modifier
                        .size(32.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .clickable(onClick = onDismiss),
                    contentAlignment = Alignment.Center,
                ) {
                    MiniIcon("close", pal.muted, 15.dp)
                }
            }

            // Search
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(pal.surfaceAlt)
                    .border(1.dp, pal.borderSoft, RoundedCornerShape(10.dp))
                    .padding(horizontal = 10.dp, vertical = 9.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                MiniIcon("search", pal.muted, 15.dp)
                Spacer(Modifier.width(8.dp))
                Box(Modifier.weight(1f)) {
                    if (query.isEmpty()) Text(s.searchModels, color = pal.faint, fontSize = 13.sp)
                    BasicTextField(
                        value = query,
                        onValueChange = { query = it },
                        singleLine = true,
                        textStyle = TextStyle(color = pal.text, fontSize = 13.sp),
                        cursorBrush = SolidColor(pal.accent),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            Spacer(Modifier.height(10.dp))

            // Exact Desktop Tabs
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(pal.surfaceAlt)
                    .padding(3.dp)
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                tabs.forEach { (t, label, count) ->
                    val active = tab == t
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(if (active) pal.surface else Color.Transparent)
                            .clickable { tab = t }
                            .padding(horizontal = 10.dp, vertical = 7.dp),
                    ) {
                        Text(
                            "$label · $count",
                            color = if (active) pal.text else pal.muted,
                            fontSize = 12.sp,
                            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                            maxLines = 1,
                        )
                    }
                }
            }

            Spacer(Modifier.height(8.dp))

            // Sorts row
            Row(
                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(s.sortLabel, color = pal.faint, fontSize = 11.sp)
                listOf(
                    ModelSort.DEFAULT to s.sortDefault,
                    ModelSort.CHEAPEST to s.sortCheapest,
                    ModelSort.PRICIEST to s.sortPriciest,
                    ModelSort.BEST_VALUE to s.sortBestValue,
                    ModelSort.STRONGEST to s.sortStrongest,
                ).forEach { (so, label) ->
                    val active = sort == so
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(7.dp))
                            .background(if (active) pal.accentSoft else Color.Transparent)
                            .border(1.dp, if (active) pal.accent else pal.borderSoft, RoundedCornerShape(7.dp))
                            .clickable { sort = so }
                            .padding(horizontal = 9.dp, vertical = 4.dp),
                    ) {
                        Text(
                            label,
                            color = if (active) pal.accent else pal.muted,
                            fontSize = 11.sp,
                            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                        )
                    }
                }
            }

            Spacer(Modifier.height(6.dp))

            // 18-Brand filter row
            Row(
                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                PAASTA_BRANDS.forEach { (key, label) ->
                    val active = brand == key
                    val shown = if (key.isEmpty()) s.brandAll else label
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(14.dp))
                            .background(if (active) pal.text else pal.surfaceAlt)
                            .clickable { brand = key }
                            .padding(horizontal = 9.dp, vertical = 4.dp),
                    ) {
                        Text(
                            shown,
                            color = if (active) pal.bg else pal.muted,
                            fontSize = 10.5.sp,
                            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                        )
                    }
                }
            }

            Spacer(Modifier.height(8.dp))
            HorizontalDivider(color = pal.borderSoft)

            AnimatedContent(
                targetState = Triple(tab, sort, brand) to filtered.size,
                transitionSpec = {
                    fadeIn(MotionRole.Swap.animation(MotionPhase.Enter)) togetherWith
                        fadeOut(MotionRole.Swap.animation(MotionPhase.Exit))
                },
                label = "model-list",
                modifier = Modifier.weight(1f),
            ) { _ ->
                if (filtered.isEmpty()) {
                    Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
                        Text(if (loading) s.loadingModels else s.noModelsMatch, color = pal.muted, fontSize = 13.sp)
                    }
                } else {
                    LazyColumn(
                        modifier = Modifier.fillMaxWidth(),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        item { Spacer(Modifier.height(6.dp)) }
                        items(filtered, key = { "${it.kind}:${it.id}" }) { m ->
                            val isSel = m.id == selectedId
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(11.dp))
                                    .background(if (isSel) pal.accentSoft else pal.surfaceAlt)
                                    .border(1.dp, if (isSel) pal.accent else pal.borderSoft, RoundedCornerShape(11.dp))
                                    .clickable { onSelect(m) }
                                    .padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Text(
                                            m.label,
                                            color = pal.text,
                                            fontSize = 13.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f, fill = false),
                                        )
                                        if (isSel) MiniIcon("check", pal.accent, 14.dp)
                                    }
                                    Row(
                                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    ) {
                                        when {
                                            m.isFree -> CapabilityPill(s.free, Color(0x2610B981), pal.success)
                                            m.isCreditPlan -> CapabilityPill(
                                                "${String.format(Locale.US, "%.1f", m.creditWeight)}x · ${s.creditPlan}",
                                                pal.accentSoft,
                                                pal.accent,
                                            )
                                            else -> CapabilityPill(s.wallet, Color(0x26F59E0B), pal.warning)
                                        }
                                        if (m.hasImage) CapabilityPill(s.capImage, pal.surface, pal.muted)
                                        if (m.hasFile) CapabilityPill(s.capFile, pal.surface, pal.muted)
                                        if (m.hasThink) CapabilityPill(s.capThink, pal.surface, pal.muted)
                                        if (m.hasTools) CapabilityPill(s.capTools, pal.surface, pal.muted)
                                    }
                                }
                                Spacer(Modifier.width(8.dp))
                                Column(horizontalAlignment = Alignment.End) {
                                    val priceText = when (m.kind) {
                                        ModelKind.CHAT -> if (m.isFree) {
                                            "0"
                                        } else if (m.inputPrice != null || m.outputPrice != null) {
                                            "${formatTomanShort(m.inputPrice ?: 0.0)} / ${formatTomanShort(m.outputPrice ?: 0.0)}"
                                        } else ""
                                        ModelKind.IMAGE -> m.pricePerImage?.let { formatTomanShort(it) }.orEmpty()
                                        ModelKind.VIDEO -> m.pricePerSecond?.let { formatTomanShort(it) }.orEmpty()
                                    }
                                    val priceUnit = when (m.kind) {
                                        ModelKind.CHAT -> if (m.isFree) s.free else s.perMillion
                                        ModelKind.IMAGE -> s.perImage
                                        ModelKind.VIDEO -> s.perSecond
                                    }
                                    if (priceText.isNotEmpty()) {
                                        Text(priceText, color = pal.text, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                                        Text(priceUnit, color = pal.faint, fontSize = 9.5.sp)
                                    }
                                }
                            }
                        }
                        item { Spacer(Modifier.height(14.dp)) }
                    }
                }
            }

            Text(
                "${s.modelPickerFooter} · ${filtered.size}",
                color = pal.faint,
                fontSize = 10.5.sp,
                modifier = Modifier.padding(vertical = 8.dp),
            )
        }
    }
}

private enum class SettingsTab { APPEARANCE, ACCOUNT, MCP, SKILLS, FOLDERS, DEFAULTS, ABOUT }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DesktopSettingsSheet(
    s: PaastaUiStrings,
    pal: DesktopPal,
    initialTab: String = "appearance",
    darkOverride: String,
    onDarkOverride: (String) -> Unit,
    langPref: LangPref,
    onLangPref: (LangPref) -> Unit,
    account: AccountSummary?,
    apiKey: String,
    onSaveApiKey: (String) -> Unit,
    onPairPc: () -> Unit,
    onSignOut: () -> Unit,
    modelsCount: Int,
    onRefreshModels: () -> Unit,
    enableFiles: Boolean,
    onToggleFiles: (Boolean) -> Unit,
    enableWeb: Boolean,
    onToggleWeb: (Boolean) -> Unit,
    enableDevice: Boolean,
    onToggleDevice: (Boolean) -> Unit,
    mcpServers: List<McpServerConfig>,
    onUpdateMcpServers: (List<McpServerConfig>) -> Unit,
    allSkills: List<PaastaSkill>,
    disabledSkillIds: Set<String>,
    onToggleSkill: (String, Boolean) -> Unit,
    onAddSkill: (PaastaSkill) -> Unit,
    onDeleteSkill: (String) -> Unit,
    activeFolder: SavedFolder?,
    recentFolders: List<SavedFolder>,
    onPickFolder: () -> Unit,
    onSelectFolder: (SavedFolder) -> Unit,
    onClearFolder: () -> Unit,
    defaultMode: AgentMode,
    onDefaultMode: (AgentMode) -> Unit,
    defaultEffort: ReasoningEffort,
    onDefaultEffort: (ReasoningEffort) -> Unit,
    autoCompact: Boolean,
    onToggleAutoCompact: (Boolean) -> Unit,
    onDismiss: () -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var tab by remember(initialTab) {
        mutableStateOf(
            when (initialTab) {
                "mcp" -> SettingsTab.MCP
                "skills" -> SettingsTab.SKILLS
                "folders" -> SettingsTab.FOLDERS
                "account" -> SettingsTab.ACCOUNT
                "about" -> SettingsTab.ABOUT
                else -> SettingsTab.APPEARANCE
            },
        )
    }

    var keyDraft by remember(apiKey) { mutableStateOf(apiKey) }
    var mcpName by remember { mutableStateOf("") }
    var mcpUrl by remember { mutableStateOf("") }
    var mcpToken by remember { mutableStateOf("") }
    var mcpStatus by remember { mutableStateOf<Map<String, String>>(emptyMap()) }

    var skillName by remember { mutableStateOf("") }
    var skillTrigger by remember { mutableStateOf("") }
    var skillDesc by remember { mutableStateOf("") }
    var skillPrompt by remember { mutableStateOf("") }

    var checkingUpdate by remember { mutableStateOf(false) }
    var updateResult by remember { mutableStateOf<PaastaReleaseUpdate?>(null) }
    var updateMessage by remember { mutableStateOf("") }
    var downloadingUpdate by remember { mutableStateOf(false) }
    var downloadProgress by remember { mutableFloatStateOf(0f) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = pal.surface,
        contentColor = pal.text,
    ) {
        Column(modifier = Modifier.fillMaxWidth().fillMaxHeight(0.88f).padding(horizontal = 14.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                MiniIcon("settings", pal.accent, 18.dp)
                Spacer(Modifier.width(8.dp))
                Text(s.settings, color = pal.text, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.weight(1f))
                Box(
                    modifier = Modifier.size(32.dp).clip(RoundedCornerShape(8.dp)).clickable(onClick = onDismiss),
                    contentAlignment = Alignment.Center,
                ) {
                    MiniIcon("close", pal.muted, 15.dp)
                }
            }
            Spacer(Modifier.height(10.dp))

            // Horizontal section tabs matching Desktop Settings nav
            Row(
                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                listOf(
                    SettingsTab.APPEARANCE to s.appearance,
                    SettingsTab.ACCOUNT to s.accountAndProviders,
                    SettingsTab.MCP to s.mcpServers,
                    SettingsTab.SKILLS to s.skills,
                    SettingsTab.FOLDERS to s.projects,
                    SettingsTab.DEFAULTS to s.defaults,
                    SettingsTab.ABOUT to s.aboutAndUpdates,
                ).forEach { (t, label) ->
                    val active = tab == t
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(9.dp))
                            .background(if (active) pal.accentSoft else pal.surfaceAlt)
                            .border(1.dp, if (active) pal.accent else Color.Transparent, RoundedCornerShape(9.dp))
                            .clickable { tab = t }
                            .padding(horizontal = 11.dp, vertical = 7.dp),
                    ) {
                        Text(label, color = if (active) pal.accent else pal.muted, fontSize = 12.sp, fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal)
                    }
                }
            }
            Spacer(Modifier.height(10.dp))
            HorizontalDivider(color = pal.borderSoft)

            Column(
                modifier = Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                when (tab) {
                    SettingsTab.APPEARANCE -> {
                        SettingsCard(pal) {
                            Text(s.theme, color = pal.text, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                listOf("" to s.themeSystem, "dark" to s.themeDark, "light" to s.themeLight).forEach { (code, label) ->
                                    val active = darkOverride == code
                                    SelectableChip(label, active, pal) { onDarkOverride(code) }
                                }
                            }
                        }
                        SettingsCard(pal) {
                            Text(s.language, color = pal.text, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                listOf(LangPref.AUTO to s.langAuto, LangPref.FA to s.langFa, LangPref.EN to s.langEn).forEach { (lp, label) ->
                                    SelectableChip(label, langPref == lp, pal) { onLangPref(lp) }
                                }
                            }
                            Text(
                                if (s.fa) "در زبان فارسی سایدبار از راست باز می‌شود؛ در زبان انگلیسی از چپ."
                                else "Sidebar opens from the right in Persian (RTL) and left in English (LTR).",
                                color = pal.faint,
                                fontSize = 11.5.sp,
                            )
                        }
                    }

                    SettingsTab.ACCOUNT -> {
                        SettingsCard(pal) {
                            Text(s.accountAndProviders, color = pal.text, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            Text(
                                account?.name?.ifBlank { account.email } ?: s.connected,
                                color = pal.muted,
                                fontSize = 13.sp,
                            )
                            Text(s.modelsReady(modelsCount), color = pal.accent, fontSize = 12.sp)
                            Text(s.signInRulesNote, color = pal.faint, fontSize = 11.sp)
                            OutlinedButton(onClick = onRefreshModels, modifier = Modifier.fillMaxWidth()) {
                                Text(s.refresh)
                            }
                        }
                        SettingsCard(pal) {
                            Text(s.useApiKey, color = pal.text, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            OutlinedTextField(
                                value = keyDraft,
                                onValueChange = { keyDraft = it },
                                singleLine = true,
                                label = { Text(s.apiKeyLabel) },
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Button(
                                onClick = { onSaveApiKey(keyDraft.trim()) },
                                colors = ButtonDefaults.buttonColors(containerColor = pal.accent),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text(s.save, color = Color.White)
                            }
                        }
                        SettingsCard(pal) {
                            OutlinedButton(onClick = onPairPc, modifier = Modifier.fillMaxWidth()) {
                                Text(s.pairWithPc)
                            }
                            OutlinedButton(
                                onClick = onSignOut,
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text(s.signOut, color = pal.danger)
                            }
                        }
                    }

                    SettingsTab.MCP -> {
                        SettingsCard(pal) {
                            Text(s.builtinAndroidTools, color = pal.text, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            ToggleRow(s.toolProjectFiles, s.toolProjectFilesDesc, enableFiles, pal, onToggleFiles)
                            ToggleRow(s.toolWebFetch, s.toolWebFetchDesc, enableWeb, pal, onToggleWeb)
                            ToggleRow(s.toolDeviceContext, s.toolDeviceContextDesc, enableDevice, pal, onToggleDevice)
                        }
                        SettingsCard(pal) {
                            Text(s.remoteMcpServers, color = pal.text, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            mcpServers.forEach { srv ->
                                Column(
                                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(9.dp)).background(pal.surfaceAlt).padding(10.dp),
                                    verticalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Column(Modifier.weight(1f)) {
                                            Text(srv.name, color = pal.text, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                            Text(srv.url, color = pal.muted, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        }
                                        Switch(
                                            checked = srv.enabled,
                                            onCheckedChange = { en ->
                                                onUpdateMcpServers(mcpServers.map { if (it.id == srv.id) it.copy(enabled = en) else it })
                                            },
                                        )
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        TextButton(
                                            onClick = {
                                                scope.launch {
                                                    val res = mcpListTools(srv)
                                                    val msg = res.fold(
                                                        onSuccess = { s.mcpTestOk(it.size) },
                                                        onFailure = { s.mcpTestFail(it.message ?: "error") },
                                                    )
                                                    mcpStatus = mcpStatus + (srv.id to msg)
                                                }
                                            },
                                        ) { Text(s.test, fontSize = 12.sp) }
                                        TextButton(
                                            onClick = { onUpdateMcpServers(mcpServers.filterNot { it.id == srv.id }) },
                                        ) { Text(s.delete, color = pal.danger, fontSize = 12.sp) }
                                    }
                                    mcpStatus[srv.id]?.let {
                                        Text(it, color = pal.accent, fontSize = 11.sp)
                                    }
                                }
                            }
                            HorizontalDivider(color = pal.borderSoft)
                            Text(s.addMcpServer, color = pal.text, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                            OutlinedTextField(value = mcpName, onValueChange = { mcpName = it }, singleLine = true, label = { Text(s.mcpName) }, modifier = Modifier.fillMaxWidth())
                            OutlinedTextField(value = mcpUrl, onValueChange = { mcpUrl = it }, singleLine = true, label = { Text(s.mcpUrl) }, modifier = Modifier.fillMaxWidth())
                            OutlinedTextField(value = mcpToken, onValueChange = { mcpToken = it }, singleLine = true, label = { Text(s.mcpTokenOptional) }, modifier = Modifier.fillMaxWidth())
                            Button(
                                enabled = mcpName.isNotBlank() && mcpUrl.startsWith("http"),
                                colors = ButtonDefaults.buttonColors(containerColor = pal.accent),
                                onClick = {
                                    val newSrv = McpServerConfig(UUID.randomUUID().toString(), mcpName.trim(), mcpUrl.trim(), mcpToken.trim(), true)
                                    onUpdateMcpServers(mcpServers + newSrv)
                                    mcpName = ""; mcpUrl = ""; mcpToken = ""
                                },
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text(s.add, color = Color.White) }
                        }
                    }

                    SettingsTab.SKILLS -> {
                        SettingsCard(pal) {
                            Text(s.skills, color = pal.text, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            allSkills.forEach { sk ->
                                val enabled = sk.id !in disabledSkillIds
                                Row(
                                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(9.dp)).background(pal.surfaceAlt).padding(10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(Modifier.weight(1f)) {
                                        Text("/${sk.trigger} · ${sk.name}", color = pal.text, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                        Text(if (s.fa) sk.descFa.ifBlank { sk.descEn } else sk.descEn.ifBlank { sk.descFa }, color = pal.muted, fontSize = 11.5.sp)
                                    }
                                    if (!sk.builtIn) {
                                        Box(
                                            modifier = Modifier.size(30.dp).clickable { onDeleteSkill(sk.id) },
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            MiniIcon("trash", pal.danger, 15.dp)
                                        }
                                    }
                                    Switch(checked = enabled, onCheckedChange = { onToggleSkill(sk.id, it) })
                                }
                            }
                        }
                        SettingsCard(pal) {
                            Text(s.addSkill, color = pal.text, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            OutlinedTextField(value = skillName, onValueChange = { skillName = it }, singleLine = true, label = { Text(s.skillName) }, modifier = Modifier.fillMaxWidth())
                            OutlinedTextField(value = skillTrigger, onValueChange = { skillTrigger = it.lowercase(Locale.ROOT).replace(" ", "-") }, singleLine = true, label = { Text(s.skillTrigger) }, modifier = Modifier.fillMaxWidth())
                            OutlinedTextField(value = skillDesc, onValueChange = { skillDesc = it }, singleLine = true, label = { Text(s.skillDesc) }, modifier = Modifier.fillMaxWidth())
                            OutlinedTextField(value = skillPrompt, onValueChange = { skillPrompt = it }, label = { Text(s.skillPrompt) }, minLines = 2, modifier = Modifier.fillMaxWidth())
                            Button(
                                enabled = skillName.isNotBlank() && skillTrigger.isNotBlank() && skillPrompt.isNotBlank(),
                                colors = ButtonDefaults.buttonColors(containerColor = pal.accent),
                                onClick = {
                                    onAddSkill(
                                        PaastaSkill(
                                            id = "custom-${UUID.randomUUID()}",
                                            name = skillName.trim(),
                                            trigger = skillTrigger.trim().removePrefix("/"),
                                            descFa = skillDesc.trim(),
                                            descEn = skillDesc.trim(),
                                            prompt = skillPrompt.trim(),
                                            builtIn = false,
                                        ),
                                    )
                                    skillName = ""; skillTrigger = ""; skillDesc = ""; skillPrompt = ""
                                },
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text(s.add, color = Color.White) }
                        }
                    }

                    SettingsTab.FOLDERS -> {
                        SettingsCard(pal) {
                            Text(s.activeFolder, color = pal.text, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            Text(activeFolder?.name ?: s.noFolderSelected, color = if (activeFolder != null) pal.accent else pal.muted, fontSize = 13.sp)
                            Text(s.folderReadOnlyHint, color = pal.faint, fontSize = 11.sp)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(
                                    onClick = onPickFolder,
                                    colors = ButtonDefaults.buttonColors(containerColor = pal.accent),
                                    modifier = Modifier.weight(1f),
                                ) { Text(if (activeFolder == null) s.pickFolder else s.changeFolder, color = Color.White) }
                                if (activeFolder != null) {
                                    OutlinedButton(onClick = onClearFolder) { Text(s.clearFolder, color = pal.danger) }
                                }
                            }
                        }
                        if (recentFolders.isNotEmpty()) {
                            SettingsCard(pal) {
                                Text(s.recentFolders, color = pal.text, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                                recentFolders.forEach { f ->
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(pal.surfaceAlt)
                                            .clickable { onSelectFolder(f) }
                                            .padding(10.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        MiniIcon("folder", pal.accent, 16.dp)
                                        Spacer(Modifier.width(8.dp))
                                        Text(f.name, color = pal.text, fontSize = 13.sp, modifier = Modifier.weight(1f))
                                        if (activeFolder?.uri == f.uri) MiniIcon("check", pal.success, 15.dp)
                                    }
                                }
                            }
                        }
                    }

                    SettingsTab.DEFAULTS -> {
                        SettingsCard(pal) {
                            Text(s.defaultMode, color = pal.text, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                SelectableChip(s.modeBuild, defaultMode == AgentMode.BUILD, pal) { onDefaultMode(AgentMode.BUILD) }
                                SelectableChip(s.modePlan, defaultMode == AgentMode.PLAN, pal) { onDefaultMode(AgentMode.PLAN) }
                            }
                        }
                        SettingsCard(pal) {
                            Text(s.defaultThinking, color = pal.text, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            Row(
                                modifier = Modifier.horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                listOf(
                                    ReasoningEffort.DEFAULT to s.thinkDefault,
                                    ReasoningEffort.LOW to s.thinkLow,
                                    ReasoningEffort.MEDIUM to s.thinkMedium,
                                    ReasoningEffort.HIGH to s.thinkHigh,
                                ).forEach { (ef, label) ->
                                    SelectableChip(label, defaultEffort == ef, pal) { onDefaultEffort(ef) }
                                }
                            }
                        }
                        SettingsCard(pal) {
                            ToggleRow(s.autoCompactLabel, "", autoCompact, pal, onToggleAutoCompact)
                        }
                    }

                    SettingsTab.ABOUT -> {
                        SettingsCard(pal) {
                            Text("PaastaCode Android", color = pal.text, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                            Text("${s.currentVersion}: ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})", color = pal.muted, fontSize = 13.sp)
                            Text(s.signInRulesNote, color = pal.faint, fontSize = 11.5.sp)
                            Button(
                                enabled = !checkingUpdate && !downloadingUpdate,
                                colors = ButtonDefaults.buttonColors(containerColor = pal.accent),
                                onClick = {
                                    checkingUpdate = true
                                    updateMessage = s.checkingUpdates
                                    scope.launch {
                                        val res = checkLatestPaastaAndroidUpdate(BuildConfig.VERSION_NAME)
                                        checkingUpdate = false
                                        updateResult = res
                                        updateMessage = if (res != null) s.updateFound(res.tag) else s.upToDate
                                    }
                                },
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text(if (checkingUpdate) s.checkingUpdates else s.checkForUpdates, color = Color.White) }
                            if (updateMessage.isNotBlank()) {
                                Text(updateMessage, color = if (updateResult != null) pal.accent else pal.muted, fontSize = 12.5.sp)
                            }
                            updateResult?.let { upd ->
                                if (downloadingUpdate) {
                                    LinearProgressIndicator(progress = { downloadProgress }, modifier = Modifier.fillMaxWidth())
                                } else {
                                    OutlinedButton(
                                        onClick = {
                                            downloadingUpdate = true
                                            downloadProgress = 0f
                                            scope.launch {
                                                val r = downloadAndLaunchInstaller(ctx, upd) { p -> downloadProgress = p }
                                                downloadingUpdate = false
                                                r.onFailure { err -> updateMessage = err.message ?: "error" }
                                            }
                                        },
                                        modifier = Modifier.fillMaxWidth(),
                                    ) { Text(s.downloadAndInstall) }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SettingsCard(pal: DesktopPal, content: @Composable () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(pal.bg)
            .border(1.dp, pal.borderSoft, RoundedCornerShape(12.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) { content() }
}

@Composable
private fun SelectableChip(label: String, active: Boolean, pal: DesktopPal, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .background(if (active) pal.accentSoft else pal.surfaceAlt)
            .border(1.dp, if (active) pal.accent else pal.borderSoft, RoundedCornerShape(8.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 7.dp),
    ) {
        Text(label, color = if (active) pal.accent else pal.text, fontSize = 12.5.sp, fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal)
    }
}

@Composable
private fun ToggleRow(title: String, desc: String, checked: Boolean, pal: DesktopPal, onChange: (Boolean) -> Unit) {
    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, color = pal.text, fontSize = 13.sp, fontWeight = FontWeight.Medium)
            if (desc.isNotBlank()) Text(desc, color = pal.muted, fontSize = 11.sp)
        }
        Spacer(Modifier.width(8.dp))
        Switch(checked = checked, onCheckedChange = onChange)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun UsageSheet(
    s: PaastaUiStrings,
    pal: DesktopPal,
    account: AccountSummary?,
    onRefresh: () -> Unit,
    onDismiss: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = pal.surface,
        contentColor = pal.text,
    ) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                MiniIcon("wallet", pal.accent, 19.dp)
                Spacer(Modifier.width(8.dp))
                Text(s.usageAndSub, color = pal.text, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.weight(1f))
                TextButton(onClick = onRefresh) { Text(s.refresh) }
            }
            SettingsCard(pal) {
                Text(s.wallet, color = pal.muted, fontSize = 12.sp)
                Text(
                    account?.walletToman?.let { "${formatTomanFull(it)} ${s.toman}" } ?: s.unavailable,
                    color = pal.text,
                    fontSize = 20.sp,
                    fontWeight = FontWeight.Bold,
                )
                if (!account?.planName.isNullOrBlank()) {
                    CapabilityPill(account?.planName.orEmpty(), pal.accentSoft, pal.accent)
                }
            }
            SettingsCard(pal) {
                Text(s.quota5h, color = pal.text, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                LinearProgressIndicator(
                    progress = { (account?.quota5hPct ?: 0f).coerceIn(0f, 1f) },
                    modifier = Modifier.fillMaxWidth().height(7.dp).clip(RoundedCornerShape(4.dp)),
                    color = pal.accent,
                    trackColor = pal.surfaceAlt,
                )
                Text(account?.quota5hText?.ifBlank { s.unavailable } ?: s.unavailable, color = pal.muted, fontSize = 11.5.sp)
            }
            SettingsCard(pal) {
                Text(s.quotaWeek, color = pal.text, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                LinearProgressIndicator(
                    progress = { (account?.quotaWeekPct ?: 0f).coerceIn(0f, 1f) },
                    modifier = Modifier.fillMaxWidth().height(7.dp).clip(RoundedCornerShape(4.dp)),
                    color = pal.success,
                    trackColor = pal.surfaceAlt,
                )
                Text(account?.quotaWeekText?.ifBlank { s.unavailable } ?: s.unavailable, color = pal.muted, fontSize = 11.5.sp)
            }
            Spacer(Modifier.height(14.dp))
        }
    }
}

@Composable
fun SkillsAndMentionPopover(
    visible: Boolean,
    pal: DesktopPal,
    skills: List<PaastaSkill>,
    isSlash: Boolean,
    filter: String,
    activeFolder: SavedFolder?,
    mcpServers: List<McpServerConfig>,
    s: PaastaUiStrings,
    onPickSkill: (PaastaSkill) -> Unit,
    onPickMention: (String) -> Unit,
) {
    AnimatedVisibility(
        visible = visible,
        enter = fadeIn(MotionRole.MicroIn.animation(MotionPhase.Enter)) + expandVertically(),
        exit = fadeOut(MotionRole.MicroOut.animation(MotionPhase.Exit)) + shrinkVertically(),
    ) {
        val q = filter.lowercase(Locale.ROOT)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 4.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(pal.surface)
                .border(1.dp, pal.border, RoundedCornerShape(12.dp))
                .heightIn(max = 180.dp)
                .verticalScroll(rememberScrollState())
                .padding(6.dp),
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            if (isSlash) {
                val matches = skills.filter { q.isEmpty() || it.trigger.contains(q) || it.name.lowercase(Locale.ROOT).contains(q) }
                matches.forEach { sk ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { onPickSkill(sk) }
                            .padding(horizontal = 10.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        MiniIcon("spark", pal.accent, 14.dp)
                        Spacer(Modifier.width(8.dp))
                        Text("/${sk.trigger}", color = pal.accent, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold)
                        Spacer(Modifier.width(8.dp))
                        Text(if (s.fa) sk.descFa.ifBlank { sk.descEn } else sk.descEn.ifBlank { sk.descFa }, color = pal.muted, fontSize = 11.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            } else {
                if (activeFolder != null) {
                    Row(
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { onPickMention("@folder:${activeFolder.name} ") }.padding(horizontal = 10.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        MiniIcon("folder", pal.accent, 14.dp)
                        Spacer(Modifier.width(8.dp))
                        Text("@folder:${activeFolder.name}", color = pal.text, fontSize = 12.5.sp, fontWeight = FontWeight.Medium)
                    }
                }
                mcpServers.filter { it.enabled }.forEach { srv ->
                    Row(
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { onPickMention("@mcp:${srv.name} ") }.padding(horizontal = 10.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        MiniIcon("plug", pal.warning, 14.dp)
                        Spacer(Modifier.width(8.dp))
                        Text("@mcp:${srv.name}", color = pal.text, fontSize = 12.5.sp, fontWeight = FontWeight.Medium)
                    }
                }
                skills.forEach { sk ->
                    Row(
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { onPickSkill(sk) }.padding(horizontal = 10.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        MiniIcon("spark", pal.accent, 14.dp)
                        Spacer(Modifier.width(8.dp))
                        Text("@skill:${sk.trigger}", color = pal.text, fontSize = 12.5.sp)
                    }
                }
            }
        }
    }
}
