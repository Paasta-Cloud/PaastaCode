package ai.opencode.app.paasta

import ai.opencode.app.BuildConfig
import ai.opencode.core.motion.MotionPhase
import ai.opencode.core.motion.MotionRole
import ai.opencode.core.ui.OpenCodeFonts
import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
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
import androidx.compose.foundation.layout.fillMaxSize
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
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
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
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.launch
import org.json.JSONTokener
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
        val sw = w * 0.079f
        val stroke = Stroke(width = sw, cap = StrokeCap.Round, join = StrokeJoin.Round)
        val thinStroke = Stroke(width = sw * 0.88f, cap = StrokeCap.Round, join = StrokeJoin.Round)
        fun px(x: Float) = x / 24f * w
        fun py(y: Float) = y / 24f * h
        when (name) {
            "menu" -> {
                drawLine(tint, Offset(px(4f), py(6.5f)), Offset(px(20f), py(6.5f)), sw, StrokeCap.Round)
                drawLine(tint, Offset(px(4f), py(12f)), Offset(px(20f), py(12f)), sw, StrokeCap.Round)
                drawLine(tint, Offset(px(4f), py(17.5f)), Offset(px(20f), py(17.5f)), sw, StrokeCap.Round)
            }
            "plus" -> {
                drawLine(tint, Offset(px(12f), py(5f)), Offset(px(12f), py(19f)), sw, StrokeCap.Round)
                drawLine(tint, Offset(px(5f), py(12f)), Offset(px(19f), py(12f)), sw, StrokeCap.Round)
            }
            "search" -> {
                drawCircle(tint, radius = px(6.8f), center = Offset(px(10.8f), py(10.8f)), style = stroke)
                drawLine(tint, Offset(px(16f), py(16f)), Offset(px(20.5f), py(20.5f)), sw, StrokeCap.Round)
            }
            "send" -> {
                val p = Path().apply {
                    moveTo(px(12f), py(19f))
                    lineTo(px(12f), py(5.5f))
                    moveTo(px(6f), py(11f))
                    lineTo(px(12f), py(5f))
                    lineTo(px(18f), py(11f))
                }
                drawPath(p, tint, style = stroke)
            }
            "stop" -> {
                drawRoundRect(
                    tint,
                    topLeft = Offset(px(6.5f), py(6.5f)),
                    size = Size(px(11f), py(11f)),
                    cornerRadius = CornerRadius(px(2.4f)),
                )
            }
            "close" -> {
                drawLine(tint, Offset(px(6f), py(6f)), Offset(px(18f), py(18f)), sw, StrokeCap.Round)
                drawLine(tint, Offset(px(18f), py(6f)), Offset(px(6f), py(18f)), sw, StrokeCap.Round)
            }
            "folder" -> {
                val p = Path().apply {
                    moveTo(px(3f), py(7f))
                    cubicTo(px(3f), py(5.9f), px(3.9f), py(5f), px(5f), py(5f))
                    lineTo(px(9.2f), py(5f))
                    lineTo(px(11.3f), py(7.6f))
                    lineTo(px(19f), py(7.6f))
                    cubicTo(px(20.1f), py(7.6f), px(21f), py(8.5f), px(21f), py(9.6f))
                    lineTo(px(21f), py(17f))
                    cubicTo(px(21f), py(18.1f), px(20.1f), py(19f), px(19f), py(19f))
                    lineTo(px(5f), py(19f))
                    cubicTo(px(3.9f), py(19f), px(3f), py(18.1f), px(3f), py(17f))
                    close()
                }
                drawPath(p, tint, style = stroke)
            }
            "settings" -> {
                // Crisp 8-tooth Lucide-style gear with rounded teeth and central bore
                val teeth = 8
                val rInner = 6.95f
                val rOuter = 9.75f
                val p = Path()
                for (i in 0 until teeth) {
                    val base = i * (2.0 * Math.PI / teeth) - Math.PI / 2.0
                    val pts = arrayOf(
                        (base - 0.235) to rInner,
                        (base - 0.135) to rOuter,
                        (base + 0.135) to rOuter,
                        (base + 0.235) to rInner,
                    )
                    pts.forEachIndexed { idx, (ang, rad) ->
                        val x = px(12f + (rad * kotlin.math.cos(ang)).toFloat())
                        val y = py(12f + (rad * kotlin.math.sin(ang)).toFloat())
                        if (i == 0 && idx == 0) p.moveTo(x, y) else p.lineTo(x, y)
                    }
                }
                p.close()
                drawPath(p, tint, style = stroke)
                drawCircle(tint, radius = px(3.05f), center = Offset(px(12f), py(12f)), style = stroke)
            }
            "sliders" -> {
                drawLine(tint, Offset(px(4f), py(6.5f)), Offset(px(12.5f), py(6.5f)), sw, StrokeCap.Round)
                drawLine(tint, Offset(px(17.5f), py(6.5f)), Offset(px(20f), py(6.5f)), sw, StrokeCap.Round)
                drawCircle(tint, radius = px(2.2f), center = Offset(px(15f), py(6.5f)), style = stroke)
                drawLine(tint, Offset(px(4f), py(12f)), Offset(px(6.5f), py(12f)), sw, StrokeCap.Round)
                drawLine(tint, Offset(px(11.5f), py(12f)), Offset(px(20f), py(12f)), sw, StrokeCap.Round)
                drawCircle(tint, radius = px(2.2f), center = Offset(px(9f), py(12f)), style = stroke)
                drawLine(tint, Offset(px(4f), py(17.5f)), Offset(px(13.5f), py(17.5f)), sw, StrokeCap.Round)
                drawLine(tint, Offset(px(18.5f), py(17.5f)), Offset(px(20f), py(17.5f)), sw, StrokeCap.Round)
                drawCircle(tint, radius = px(2.2f), center = Offset(px(16f), py(17.5f)), style = stroke)
            }
            "palette" -> {
                val p = Path().apply {
                    moveTo(px(12f), py(3.2f))
                    cubicTo(px(6.9f), py(3.2f), px(3f), py(7f), px(3f), py(12f))
                    cubicTo(px(3f), py(16.9f), px(7f), py(20.8f), px(11.8f), py(20.8f))
                    cubicTo(px(13.3f), py(20.8f), px(14.3f), py(19.7f), px(14.3f), py(18.5f))
                    cubicTo(px(14.3f), py(17.3f), px(15.2f), py(16.4f), px(16.4f), py(16.4f))
                    lineTo(px(18f), py(16.4f))
                    cubicTo(px(19.8f), py(16.4f), px(21f), py(14.8f), px(21f), py(12.6f))
                    cubicTo(px(21f), py(7.4f), px(17.1f), py(3.2f), px(12f), py(3.2f))
                    close()
                }
                drawPath(p, tint, style = stroke)
                drawCircle(tint, radius = px(1.05f), center = Offset(px(8.2f), py(10.6f)))
                drawCircle(tint, radius = px(1.05f), center = Offset(px(11.6f), py(7.8f)))
                drawCircle(tint, radius = px(1.05f), center = Offset(px(15.6f), py(9.2f)))
            }
            "user" -> {
                drawCircle(tint, radius = px(3.8f), center = Offset(px(12f), py(8f)), style = stroke)
                val p = Path().apply {
                    moveTo(px(4.8f), py(19.6f))
                    cubicTo(px(4.8f), py(16.2f), px(8f), py(14f), px(12f), py(14f))
                    cubicTo(px(16f), py(14f), px(19.2f), py(16.2f), px(19.2f), py(19.6f))
                }
                drawPath(p, tint, style = stroke)
            }
            "info" -> {
                drawCircle(tint, radius = px(8.8f), center = Offset(px(12f), py(12f)), style = stroke)
                drawLine(tint, Offset(px(12f), py(11.3f)), Offset(px(12f), py(16.4f)), sw, StrokeCap.Round)
                drawCircle(tint, radius = px(0.95f), center = Offset(px(12f), py(7.8f)))
            }
            "plug" -> {
                drawLine(tint, Offset(px(9f), py(3.5f)), Offset(px(9f), py(8f)), sw, StrokeCap.Round)
                drawLine(tint, Offset(px(15f), py(3.5f)), Offset(px(15f), py(8f)), sw, StrokeCap.Round)
                val p = Path().apply {
                    moveTo(px(6.2f), py(8f))
                    lineTo(px(17.8f), py(8f))
                    lineTo(px(17.8f), py(11.4f))
                    cubicTo(px(17.8f), py(14.5f), px(15.2f), py(16.8f), px(12f), py(16.8f))
                    cubicTo(px(8.8f), py(16.8f), px(6.2f), py(14.5f), px(6.2f), py(11.4f))
                    close()
                }
                drawPath(p, tint, style = stroke)
                drawLine(tint, Offset(px(12f), py(16.8f)), Offset(px(12f), py(20.8f)), sw, StrokeCap.Round)
            }
            "spark" -> {
                val p = Path().apply {
                    moveTo(px(12f), py(2.8f))
                    quadraticTo(px(13.6f), py(10.4f), px(21.2f), py(12f))
                    quadraticTo(px(13.6f), py(13.6f), px(12f), py(21.2f))
                    quadraticTo(px(10.4f), py(13.6f), px(2.8f), py(12f))
                    quadraticTo(px(10.4f), py(10.4f), px(12f), py(2.8f))
                    close()
                }
                drawPath(p, tint, style = stroke)
            }
            "brain" -> {
                // Smooth two-hemisphere reasoning icon matching Desktop ic::BRAIN
                val p = Path().apply {
                    // Left hemisphere
                    moveTo(px(12f), py(6.2f))
                    cubicTo(px(11.4f), py(4.1f), px(8.8f), py(3.6f), px(7.6f), py(5.3f))
                    cubicTo(px(5.4f), py(5.4f), px(4.1f), py(7.2f), px(4.7f), py(9.2f))
                    cubicTo(px(3.2f), py(10.5f), px(3.2f), py(13.4f), px(4.9f), py(14.7f))
                    cubicTo(px(4.5f), py(17f), px(6.1f), py(19.1f), px(8.4f), py(19f))
                    cubicTo(px(9.4f), py(20.6f), px(11.5f), py(20.3f), px(12f), py(18.5f))
                    // Right hemisphere
                    cubicTo(px(12.5f), py(20.3f), px(14.6f), py(20.6f), px(15.6f), py(19f))
                    cubicTo(px(17.9f), py(19.1f), px(19.5f), py(17f), px(19.1f), py(14.7f))
                    cubicTo(px(20.8f), py(13.4f), px(20.8f), py(10.5f), px(19.3f), py(9.2f))
                    cubicTo(px(19.9f), py(7.2f), px(18.6f), py(5.4f), px(16.4f), py(5.3f))
                    cubicTo(px(15.2f), py(3.6f), px(12.6f), py(4.1f), px(12f), py(6.2f))
                }
                drawPath(p, tint, style = thinStroke)
                drawLine(tint, Offset(px(12f), py(6.2f)), Offset(px(12f), py(18.5f)), sw * 0.85f, StrokeCap.Round)
                drawArc(
                    tint,
                    startAngle = 200f,
                    sweepAngle = 140f,
                    useCenter = false,
                    topLeft = Offset(px(6.6f), py(9.8f)),
                    size = Size(px(3.8f), py(3.6f)),
                    style = thinStroke,
                )
                drawArc(
                    tint,
                    startAngle = 200f,
                    sweepAngle = 140f,
                    useCenter = false,
                    topLeft = Offset(px(13.6f), py(9.8f)),
                    size = Size(px(3.8f), py(3.6f)),
                    style = thinStroke,
                )
            }
            "build" -> {
                // Crisp terminal prompt icon (>_) distinct from thinking & plan
                drawRoundRect(
                    tint,
                    topLeft = Offset(px(3f), py(4.5f)),
                    size = Size(px(18f), py(15f)),
                    cornerRadius = CornerRadius(px(3f)),
                    style = stroke,
                )
                val p = Path().apply {
                    moveTo(px(7.2f), py(9.2f))
                    lineTo(px(10.6f), py(12f))
                    lineTo(px(7.2f), py(14.8f))
                }
                drawPath(p, tint, style = stroke)
                drawLine(tint, Offset(px(12.5f), py(14.8f)), Offset(px(16.8f), py(14.8f)), sw, StrokeCap.Round)
            }
            "plan" -> {
                // Crisp roadmap checklist icon distinct from build & thinking
                val c1 = Path().apply {
                    moveTo(px(4f), py(7.2f))
                    lineTo(px(5.6f), py(8.8f))
                    lineTo(px(8.4f), py(5.8f))
                }
                drawPath(c1, tint, style = thinStroke)
                drawLine(tint, Offset(px(11.5f), py(7.2f)), Offset(px(20f), py(7.2f)), sw, StrokeCap.Round)
                drawCircle(tint, radius = px(1.5f), center = Offset(px(6f), py(12.5f)), style = thinStroke)
                drawLine(tint, Offset(px(11.5f), py(12.5f)), Offset(px(20f), py(12.5f)), sw, StrokeCap.Round)
                drawCircle(tint, radius = px(1.5f), center = Offset(px(6f), py(17.8f)), style = thinStroke)
                drawLine(tint, Offset(px(11.5f), py(17.8f)), Offset(px(17.5f), py(17.8f)), sw, StrokeCap.Round)
            }
            "wrench" -> {
                val p = Path().apply {
                    moveTo(px(14.7f), py(6.3f))
                    cubicTo(px(14.5f), py(6.5f), px(14.5f), py(6.8f), px(14.7f), py(7f))
                    lineTo(px(17f), py(9.3f))
                    cubicTo(px(17.2f), py(9.5f), px(17.5f), py(9.5f), px(17.7f), py(9.3f))
                    lineTo(px(20.6f), py(6.4f))
                    cubicTo(px(21.4f), py(8.7f), px(20.7f), py(11.3f), px(18.7f), py(12.7f))
                    cubicTo(px(17.1f), py(13.8f), px(15.1f), py(13.9f), px(13.4f), py(13.1f))
                    lineTo(px(6.8f), py(19.7f))
                    cubicTo(px(5.9f), py(20.6f), px(4.3f), py(20.6f), px(3.4f), py(19.7f))
                    cubicTo(px(2.5f), py(18.8f), px(2.5f), py(17.2f), px(3.4f), py(16.3f))
                    lineTo(px(10f), py(9.7f))
                    cubicTo(px(9.2f), py(8f), px(9.3f), py(6f), px(10.4f), py(4.4f))
                    cubicTo(px(11.8f), py(2.4f), px(14.4f), py(1.7f), px(16.7f), py(2.5f))
                    lineTo(px(14.7f), py(6.3f))
                    close()
                }
                drawPath(p, tint, style = thinStroke)
            }
            "compass" -> {
                drawCircle(tint, radius = px(8.8f), center = Offset(px(12f), py(12f)), style = stroke)
                val p = Path().apply {
                    moveTo(px(15.8f), py(8.2f))
                    lineTo(px(13.6f), py(13.6f))
                    lineTo(px(8.2f), py(15.8f))
                    lineTo(px(10.4f), py(10.4f))
                    close()
                }
                drawPath(p, tint, style = thinStroke)
            }
            "wallet" -> {
                drawRoundRect(
                    tint,
                    topLeft = Offset(px(3f), py(5.8f)),
                    size = Size(px(18f), py(13f)),
                    cornerRadius = CornerRadius(px(2.6f)),
                    style = stroke,
                )
                drawLine(tint, Offset(px(3.5f), py(9.2f)), Offset(px(20.5f), py(9.2f)), sw * 0.85f, StrokeCap.Round)
                drawCircle(tint, radius = px(1.3f), center = Offset(px(16.6f), py(13.6f)))
            }
            "refresh" -> {
                drawArc(
                    tint,
                    startAngle = -55f,
                    sweepAngle = 290f,
                    useCenter = false,
                    topLeft = Offset(px(4.5f), py(4.5f)),
                    size = Size(px(15f), py(15f)),
                    style = stroke,
                )
                val head = Path().apply {
                    moveTo(px(19.3f), py(4.5f))
                    lineTo(px(19.3f), py(9.1f))
                    lineTo(px(14.7f), py(9.1f))
                }
                drawPath(head, tint, style = stroke)
            }
            "check" -> {
                val p = Path().apply {
                    moveTo(px(4.8f), py(12.5f))
                    lineTo(px(9.6f), py(17.3f))
                    lineTo(px(19.2f), py(7.2f))
                }
                drawPath(p, tint, style = stroke)
            }
            "chevron" -> {
                val p = Path().apply {
                    moveTo(px(6f), py(9.5f))
                    lineTo(px(12f), py(15.5f))
                    lineTo(px(18f), py(9.5f))
                }
                drawPath(p, tint, style = stroke)
            }
            "chevron-right" -> {
                val p = Path().apply {
                    moveTo(px(9.5f), py(6f))
                    lineTo(px(15.5f), py(12f))
                    lineTo(px(9.5f), py(18f))
                }
                drawPath(p, tint, style = stroke)
            }
            "back" -> {
                val p = Path().apply {
                    moveTo(px(15f), py(6f))
                    lineTo(px(9f), py(12f))
                    lineTo(px(15f), py(18f))
                }
                drawPath(p, tint, style = stroke)
            }
            "forward" -> {
                val p = Path().apply {
                    moveTo(px(9f), py(6f))
                    lineTo(px(15f), py(12f))
                    lineTo(px(9f), py(18f))
                }
                drawPath(p, tint, style = stroke)
            }
            "external" -> {
                val p = Path().apply {
                    moveTo(px(14f), py(4.5f))
                    lineTo(px(19.5f), py(4.5f))
                    lineTo(px(19.5f), py(10f))
                    moveTo(px(10.5f), py(13.5f))
                    lineTo(px(19.5f), py(4.5f))
                    moveTo(px(18f), py(13.2f))
                    lineTo(px(18f), py(18f))
                    cubicTo(px(18f), py(19.1f), px(17.1f), py(20f), px(16f), py(20f))
                    lineTo(px(6f), py(20f))
                    cubicTo(px(4.9f), py(20f), px(4f), py(19.1f), px(4f), py(18f))
                    lineTo(px(4f), py(8f))
                    cubicTo(px(4f), py(6.9f), px(4.9f), py(6f), px(6f), py(6f))
                    lineTo(px(10.8f), py(6f))
                }
                drawPath(p, tint, style = stroke)
            }
            "code" -> {
                val left = Path().apply {
                    moveTo(px(8.5f), py(7.5f))
                    lineTo(px(3.8f), py(12f))
                    lineTo(px(8.5f), py(16.5f))
                }
                val right = Path().apply {
                    moveTo(px(15.5f), py(7.5f))
                    lineTo(px(20.2f), py(12f))
                    lineTo(px(15.5f), py(16.5f))
                }
                drawPath(left, tint, style = stroke)
                drawPath(right, tint, style = stroke)
                drawLine(tint, Offset(px(13.4f), py(6f)), Offset(px(10.6f), py(18f)), sw * 0.9f, StrokeCap.Round)
            }
            "attach" -> {
                val p = Path().apply {
                    moveTo(px(18.8f), py(11.3f))
                    lineTo(px(11.1f), py(19f))
                    cubicTo(px(8.8f), py(21.3f), px(5.1f), py(21.3f), px(2.9f), py(19f))
                    cubicTo(px(0.6f), py(16.8f), px(0.6f), py(13.1f), px(2.9f), py(10.8f))
                    lineTo(px(11.8f), py(1.9f))
                    cubicTo(px(13.3f), py(0.4f), px(15.8f), py(0.4f), px(17.3f), py(1.9f))
                    cubicTo(px(18.8f), py(3.4f), px(18.8f), py(5.9f), px(17.3f), py(7.4f))
                    lineTo(px(8.4f), py(16.3f))
                    cubicTo(px(7.6f), py(17.1f), px(6.4f), py(17.1f), px(5.6f), py(16.3f))
                    cubicTo(px(4.8f), py(15.5f), px(4.8f), py(14.3f), px(5.6f), py(13.5f))
                    lineTo(px(12.8f), py(6.3f))
                }
                drawPath(p, tint, style = thinStroke)
            }
            "link" -> {
                val left = Path().apply {
                    moveTo(px(9.8f), py(13.8f))
                    cubicTo(px(11.2f), py(15.2f), px(13.5f), py(15.2f), px(14.9f), py(13.8f))
                    lineTo(px(17.6f), py(11.1f))
                    cubicTo(px(19.1f), py(9.6f), px(19.1f), py(7.2f), px(17.6f), py(5.7f))
                    cubicTo(px(16.1f), py(4.2f), px(13.7f), py(4.2f), px(12.2f), py(5.7f))
                    lineTo(px(10.9f), py(7f))
                }
                val right = Path().apply {
                    moveTo(px(14.2f), py(10.2f))
                    cubicTo(px(12.8f), py(8.8f), px(10.5f), py(8.8f), px(9.1f), py(10.2f))
                    lineTo(px(6.4f), py(12.9f))
                    cubicTo(px(4.9f), py(14.4f), px(4.9f), py(16.8f), px(6.4f), py(18.3f))
                    cubicTo(px(7.9f), py(19.8f), px(10.3f), py(19.8f), px(11.8f), py(18.3f))
                    lineTo(px(13.1f), py(17f))
                }
                drawPath(left, tint, style = stroke)
                drawPath(right, tint, style = stroke)
            }
            "browser", "globe" -> {
                drawCircle(tint, radius = px(8.8f), center = Offset(px(12f), py(12f)), style = stroke)
                drawLine(tint, Offset(px(3.4f), py(12f)), Offset(px(20.6f), py(12f)), sw * 0.85f, StrokeCap.Round)
                drawOval(tint, Offset(px(8.2f), py(3.2f)), Size(px(7.6f), py(17.6f)), style = thinStroke)
            }
            "trash" -> {
                drawLine(tint, Offset(px(4f), py(6.8f)), Offset(px(20f), py(6.8f)), sw, StrokeCap.Round)
                val top = Path().apply {
                    moveTo(px(9f), py(6.8f))
                    lineTo(px(9f), py(4.8f))
                    cubicTo(px(9f), py(4f), px(9.7f), py(3.4f), px(10.5f), py(3.4f))
                    lineTo(px(13.5f), py(3.4f))
                    cubicTo(px(14.3f), py(3.4f), px(15f), py(4f), px(15f), py(4.8f))
                    lineTo(px(15f), py(6.8f))
                }
                drawPath(top, tint, style = stroke)
                val body = Path().apply {
                    moveTo(px(6.2f), py(6.8f))
                    lineTo(px(7f), py(18.4f))
                    cubicTo(px(7.1f), py(19.6f), px(8.1f), py(20.5f), px(9.2f), py(20.5f))
                    lineTo(px(14.8f), py(20.5f))
                    cubicTo(px(15.9f), py(20.5f), px(16.9f), py(19.6f), px(17f), py(18.4f))
                    lineTo(px(17.8f), py(6.8f))
                }
                drawPath(body, tint, style = stroke)
                drawLine(tint, Offset(px(10.2f), py(11f)), Offset(px(10.2f), py(16.2f)), sw * 0.8f, StrokeCap.Round)
                drawLine(tint, Offset(px(13.8f), py(11f)), Offset(px(13.8f), py(16.2f)), sw * 0.8f, StrokeCap.Round)
            }
            "logout" -> {
                val door = Path().apply {
                    moveTo(px(9.5f), py(20f))
                    lineTo(px(6f), py(20f))
                    cubicTo(px(4.9f), py(20f), px(4f), py(19.1f), px(4f), py(18f))
                    lineTo(px(4f), py(6f))
                    cubicTo(px(4f), py(4.9f), px(4.9f), py(4f), px(6f), py(4f))
                    lineTo(px(9.5f), py(4f))
                }
                drawPath(door, tint, style = stroke)
                drawLine(tint, Offset(px(9.5f), py(12f)), Offset(px(20f), py(12f)), sw, StrokeCap.Round)
                val arrow = Path().apply {
                    moveTo(px(15.8f), py(8f))
                    lineTo(px(20f), py(12f))
                    lineTo(px(15.8f), py(16f))
                }
                drawPath(arrow, tint, style = stroke)
            }
            "home" -> {
                val p = Path().apply {
                    moveTo(px(3.5f), py(10.5f))
                    lineTo(px(12f), py(3.5f))
                    lineTo(px(20.5f), py(10.5f))
                    moveTo(px(5.5f), py(9.2f))
                    lineTo(px(5.5f), py(18.5f))
                    cubicTo(px(5.5f), py(19.6f), px(6.4f), py(20.5f), px(7.5f), py(20.5f))
                    lineTo(px(16.5f), py(20.5f))
                    cubicTo(px(17.6f), py(20.5f), px(18.5f), py(19.6f), px(18.5f), py(18.5f))
                    lineTo(px(18.5f), py(9.2f))
                }
                drawPath(p, tint, style = stroke)
            }
            "chat" -> {
                val p = Path().apply {
                    moveTo(px(4f), py(19.8f))
                    lineTo(px(4f), py(6.8f))
                    cubicTo(px(4f), py(5.3f), px(5.3f), py(4f), px(6.8f), py(4f))
                    lineTo(px(17.2f), py(4f))
                    cubicTo(px(18.7f), py(4f), px(20f), py(5.3f), px(20f), py(6.8f))
                    lineTo(px(20f), py(14.4f))
                    cubicTo(px(20f), py(15.9f), px(18.7f), py(17.2f), px(17.2f), py(17.2f))
                    lineTo(px(8.2f), py(17.2f))
                    close()
                }
                drawPath(p, tint, style = stroke)
            }
            "copy" -> {
                drawRoundRect(
                    tint,
                    topLeft = Offset(px(8.2f), py(8.2f)),
                    size = Size(px(11.8f), py(11.8f)),
                    cornerRadius = CornerRadius(px(2.4f)),
                    style = stroke,
                )
                val back = Path().apply {
                    moveTo(px(5.2f), py(15.2f))
                    cubicTo(px(4.5f), py(15.2f), px(4f), py(14.6f), px(4f), py(13.8f))
                    lineTo(px(4f), py(6f))
                    cubicTo(px(4f), py(4.9f), px(4.9f), py(4f), px(6f), py(4f))
                    lineTo(px(13.8f), py(4f))
                    cubicTo(px(14.6f), py(4f), px(15.2f), py(4.5f), px(15.2f), py(5.2f))
                }
                drawPath(back, tint, style = stroke)
            }
            "sun" -> {
                drawCircle(tint, radius = px(4.2f), center = Offset(px(12f), py(12f)), style = stroke)
                for (i in 0 until 8) {
                    val a = i * Math.PI / 4.0
                    drawLine(
                        tint,
                        Offset(px(12f + (7.2f * kotlin.math.cos(a)).toFloat()), py(12f + (7.2f * kotlin.math.sin(a)).toFloat())),
                        Offset(px(12f + (9.6f * kotlin.math.cos(a)).toFloat()), py(12f + (9.6f * kotlin.math.sin(a)).toFloat())),
                        sw * 0.85f,
                        StrokeCap.Round,
                    )
                }
            }
            "moon" -> {
                val p = Path().apply {
                    moveTo(px(19.6f), py(14.4f))
                    cubicTo(px(18.6f), py(14.9f), px(17.4f), py(15.2f), px(16.1f), py(15.2f))
                    cubicTo(px(11.6f), py(15.2f), px(8f), py(11.6f), px(8f), py(7.1f))
                    cubicTo(px(8f), py(5.9f), px(8.3f), py(4.8f), px(8.8f), py(3.8f))
                    cubicTo(px(5.4f), py(5f), px(3.2f), py(8.3f), px(3.2f), py(12.2f))
                    cubicTo(px(3.2f), py(17.1f), px(7.1f), py(21f), px(12f), py(21f))
                    cubicTo(px(15.5f), py(21f), px(18.4f), py(18.2f), px(19.6f), py(14.4f))
                    close()
                }
                drawPath(p, tint, style = stroke)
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
                                                "${formatCreditWeight(m.creditWeight)} · ${s.billingCredit}",
                                                pal.accentSoft,
                                                pal.accent,
                                            )
                                            else -> CapabilityPill(s.billingWallet, Color(0x26F59E0B), pal.warning)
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
                                        ModelKind.CHAT -> if (m.isFree) s.free else s.perMillionShort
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

            // Icon-led section rail matching Desktop Settings navigation
            Row(
                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                listOf(
                    Triple(SettingsTab.APPEARANCE, "palette", s.appearance),
                    Triple(SettingsTab.ACCOUNT, "user", s.accountAndProviders),
                    Triple(SettingsTab.MCP, "plug", s.mcpServers),
                    Triple(SettingsTab.SKILLS, "spark", s.skills),
                    Triple(SettingsTab.FOLDERS, "folder", s.projects),
                    Triple(SettingsTab.DEFAULTS, "sliders", s.defaults),
                    Triple(SettingsTab.ABOUT, "info", s.aboutAndUpdates),
                ).forEach { (t, icon, label) ->
                    val active = tab == t
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(9.dp))
                            .background(if (active) pal.accentSoft else pal.surfaceAlt)
                            .border(1.dp, if (active) pal.accent else Color.Transparent, RoundedCornerShape(9.dp))
                            .clickable { tab = t }
                            .padding(horizontal = 11.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        MiniIcon(icon, if (active) pal.accent else pal.muted, 14.dp)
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
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(11.dp),
                            ) {
                                Box(
                                    modifier = Modifier.size(42.dp).clip(CircleShape).background(pal.accent),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    val init = (account?.name?.ifBlank { account.email }?.take(1) ?: "P").uppercase()
                                    Text(init, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                                }
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(
                                        account?.name?.ifBlank { account.email.ifBlank { s.connected } } ?: s.connected,
                                        color = pal.text,
                                        fontWeight = FontWeight.SemiBold,
                                        fontSize = 14.5.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    if (!account?.email.isNullOrBlank()) {
                                        Text(account?.email.orEmpty(), color = pal.muted, fontSize = 11.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                    if (!account?.planLabel.isNullOrBlank()) {
                                        CapabilityPill("${s.planLabel}: ${account?.planLabel}", pal.accentSoft, pal.accent)
                                    }
                                }
                            }
                            account?.walletToman?.let { bal ->
                                HorizontalDivider(color = pal.borderSoft)
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    Text(s.walletLabel, color = pal.muted, fontSize = 12.sp, modifier = Modifier.weight(1f))
                                    Text("${formatTomanFull(bal)} ${s.toman}", color = pal.text, fontSize = 13.5.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                            account?.quota5hPct?.let { pct ->
                                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                        Text(s.quota5h, color = pal.muted, fontSize = 11.5.sp, modifier = Modifier.weight(1f))
                                        Text(account.quota5hText, color = pal.text, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                                    }
                                    LinearProgressIndicator(
                                        progress = { pct.coerceIn(0f, 1f) },
                                        modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(4.dp)),
                                        color = pal.accent,
                                        trackColor = pal.surfaceAlt,
                                    )
                                }
                            }
                            account?.quotaWeekPct?.let { pct ->
                                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                        Text(s.weeklyQuotaShort, color = pal.muted, fontSize = 11.5.sp, modifier = Modifier.weight(1f))
                                        Text(account.quotaWeekText, color = pal.text, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                                    }
                                    LinearProgressIndicator(
                                        progress = { pct.coerceIn(0f, 1f) },
                                        modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(4.dp)),
                                        color = pal.success,
                                        trackColor = pal.surfaceAlt,
                                    )
                                }
                            }
                            HorizontalDivider(color = pal.borderSoft)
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

@SuppressLint("SetJavaScriptEnabled")
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PaastaBrowserSheet(
    s: PaastaUiStrings,
    pal: DesktopPal,
    onAttachContext: (title: String, url: String, snippet: String) -> Unit,
    onDismiss: () -> Unit,
) {
    val ctx = LocalContext.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var currentUrl by remember { mutableStateOf("https://paasta.cloud/docs") }
    var urlInput by remember { mutableStateOf("https://paasta.cloud/docs") }
    var pageTitle by remember { mutableStateOf(s.browser) }
    var progress by remember { mutableIntStateOf(0) }
    var canBack by remember { mutableStateOf(false) }
    var canFwd by remember { mutableStateOf(false) }
    var webViewRef by remember { mutableStateOf<WebView?>(null) }

    fun normalizeAndLoad(raw: String) {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return
        val target = when {
            trimmed.startsWith("http://") || trimmed.startsWith("https://") -> trimmed
            !trimmed.contains(" ") && trimmed.contains(".") -> "https://$trimmed"
            else -> "https://duckduckgo.com/?q=${Uri.encode(trimmed)}"
        }
        urlInput = target
        webViewRef?.loadUrl(target)
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = pal.surface,
        dragHandle = null,
    ) {
        Column(modifier = Modifier.fillMaxWidth().fillMaxHeight(0.95f)) {
            // Browser toolbar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(pal.surface)
                    .padding(horizontal = 8.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Box(
                    modifier = Modifier.size(32.dp).clip(RoundedCornerShape(8.dp)).clickable(onClick = onDismiss),
                    contentAlignment = Alignment.Center,
                ) { MiniIcon("close", pal.muted, 15.dp) }
                Box(
                    modifier = Modifier
                        .size(30.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .clickable(enabled = canBack) { webViewRef?.goBack() },
                    contentAlignment = Alignment.Center,
                ) { MiniIcon("back", if (canBack) pal.text else pal.faint, 15.dp) }
                Box(
                    modifier = Modifier
                        .size(30.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .clickable(enabled = canFwd) { webViewRef?.goForward() },
                    contentAlignment = Alignment.Center,
                ) { MiniIcon("forward", if (canFwd) pal.text else pal.faint, 15.dp) }
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(9.dp))
                        .background(pal.surfaceAlt)
                        .border(1.dp, pal.borderSoft, RoundedCornerShape(9.dp))
                        .padding(horizontal = 10.dp, vertical = 7.dp),
                ) {
                    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                        if (urlInput.isEmpty()) Text(s.browserUrlHint, color = pal.faint, fontSize = 12.sp, maxLines = 1)
                        BasicTextField(
                            value = urlInput,
                            onValueChange = { urlInput = it },
                            singleLine = true,
                            textStyle = TextStyle(
                                color = pal.text,
                                fontSize = 12.sp,
                                fontFamily = OpenCodeFonts.vazirmatn,
                                textDirection = TextDirection.Ltr,
                            ),
                            cursorBrush = SolidColor(pal.accent),
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Go),
                            keyboardActions = KeyboardActions(onGo = { normalizeAndLoad(urlInput) }),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
                Box(
                    modifier = Modifier
                        .size(30.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .clickable { webViewRef?.reload() },
                    contentAlignment = Alignment.Center,
                ) { MiniIcon("refresh", pal.text, 15.dp) }
                Box(
                    modifier = Modifier
                        .size(30.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .clickable {
                            runCatching {
                                ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(currentUrl)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                            }
                        },
                    contentAlignment = Alignment.Center,
                ) { MiniIcon("external", pal.text, 15.dp) }
            }

            // Quick bookmarks & attach-page action
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 10.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(pal.accentSoft)
                        .border(1.dp, pal.accent.copy(alpha = 0.35f), RoundedCornerShape(8.dp))
                        .clickable {
                            val wv = webViewRef ?: return@clickable
                            wv.evaluateJavascript("(function(){return (document.body&&document.body.innerText?document.body.innerText:'').slice(0,2500);})()") { raw ->
                                val decoded = runCatching {
                                    if (raw == null || raw == "null") "" else JSONTokener(raw).nextValue()?.toString().orEmpty()
                                }.getOrDefault("")
                                onAttachContext(pageTitle.ifBlank { currentUrl }, currentUrl, decoded)
                            }
                        }
                        .padding(horizontal = 10.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    MiniIcon("attach", pal.accent, 13.dp)
                    Text(s.attachPage, color = pal.accent, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold)
                }
                listOf(
                    "Docs" to "https://paasta.cloud/docs",
                    "Console" to "https://console.paasta.cloud",
                    "GitHub" to "https://github.com/Paasta-Cloud/PaastaCode",
                    "Search" to "https://duckduckgo.com",
                ).forEach { (label, url) ->
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(pal.surfaceAlt)
                            .clickable { normalizeAndLoad(url) }
                            .padding(horizontal = 10.dp, vertical = 5.dp),
                    ) { Text(label, color = pal.muted, fontSize = 11.5.sp) }
                }
            }

            if (progress in 1..99) {
                LinearProgressIndicator(
                    progress = { progress / 100f },
                    modifier = Modifier.fillMaxWidth().height(2.5.dp),
                    color = pal.accent,
                    trackColor = pal.surfaceAlt,
                )
            } else {
                HorizontalDivider(color = pal.borderSoft)
            }

            AndroidView(
                modifier = Modifier.weight(1f).fillMaxWidth(),
                factory = { context ->
                    WebView(context).apply {
                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        settings.loadWithOverviewMode = true
                        settings.useWideViewPort = true
                        settings.builtInZoomControls = true
                        settings.displayZoomControls = false
                        webChromeClient = object : WebChromeClient() {
                            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                                progress = newProgress
                            }
                            override fun onReceivedTitle(view: WebView?, title: String?) {
                                if (!title.isNullOrBlank()) pageTitle = title
                            }
                        }
                        webViewClient = object : WebViewClient() {
                            override fun onPageFinished(view: WebView?, url: String?) {
                                if (!url.isNullOrBlank()) {
                                    currentUrl = url
                                    urlInput = url
                                }
                                canBack = view?.canGoBack() == true
                                canFwd = view?.canGoForward() == true
                            }
                        }
                        loadUrl(currentUrl)
                        webViewRef = this
                    }
                },
            )
            DisposableEffect(Unit) {
                onDispose {
                    webViewRef?.stopLoading()
                    webViewRef?.destroy()
                    webViewRef = null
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
