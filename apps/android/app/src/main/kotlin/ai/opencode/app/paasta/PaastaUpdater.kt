package ai.opencode.app.paasta

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import ai.opencode.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.util.Locale
import java.util.concurrent.TimeUnit

class PaastaUpdateFileProvider : FileProvider()

data class PaastaReleaseUpdate(
    val tag: String,
    val version: String,
    val notes: String,
    val apkUrl: String,
    val apkName: String,
    val htmlUrl: String,
)

private val updateHttp by lazy {
    OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .build()
}

private val updateJson = Json { ignoreUnknownKeys = true }

private data class ParsedVer(val nums: List<Int>, val isPre: Boolean, val preName: String, val preNum: Int) : Comparable<ParsedVer> {
    override fun compareTo(other: ParsedVer): Int {
        val len = maxOf(nums.size, other.nums.size)
        for (i in 0 until len) {
            val a = nums.getOrElse(i) { 0 }
            val b = other.nums.getOrElse(i) { 0 }
            if (a != b) return a.compareTo(b)
        }
        if (isPre != other.isPre) return if (isPre) -1 else 1
        if (!isPre) return 0
        val nameCmp = preName.compareTo(other.preName)
        if (nameCmp != 0) return nameCmp
        return preNum.compareTo(other.preNum)
    }
}

private fun parseVer(raw: String): ParsedVer? {
    val clean = raw.trim().removePrefix("v").removePrefix("V")
    val parts = clean.split("-", limit = 2)
    val nums = parts[0].split(".").map { it.toIntOrNull() ?: return null }
    if (parts.size == 1) return ParsedVer(nums, false, "", 0)
    val preParts = parts[1].split(".", limit = 2)
    return ParsedVer(
        nums = nums,
        isPre = true,
        preName = preParts[0],
        preNum = preParts.getOrNull(1)?.toIntOrNull() ?: 0,
    )
}

private fun isNewer(currentRaw: String, candidateRaw: String): Boolean {
    val cur = parseVer(currentRaw) ?: return false
    val cand = parseVer(candidateRaw) ?: return false
    return cand > cur
}

suspend fun checkLatestPaastaAndroidUpdate(currentVersion: String): PaastaReleaseUpdate? = withContext(Dispatchers.IO) {
    runCatching {
        val req = Request.Builder()
            .url("https://api.github.com/repos/Paasta-Cloud/PaastaCode/releases?per_page=10")
            .header("Accept", "application/vnd.github+json")
            .header("User-Agent", "PaastaCode-Android/$currentVersion")
            .build()
        updateHttp.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) return@withContext null
            val body = resp.body?.string() ?: return@withContext null
            val releases = updateJson.parseToJsonElement(body).jsonArray
            for (item in releases) {
                val obj = item.jsonObject
                if (obj["draft"]?.jsonPrimitive?.booleanOrNull == true) continue
                val tag = obj["tag_name"]?.jsonPrimitive?.content ?: continue
                val ver = tag.removePrefix("v").removePrefix("V")
                if (!isNewer(currentVersion, ver)) continue
                val assets = obj["assets"]?.jsonArray ?: continue
                val apkAsset = assets.firstOrNull { a ->
                    val name = a.jsonObject["name"]?.jsonPrimitive?.content.orEmpty()
                    name.endsWith(".apk", ignoreCase = true) && !name.contains("unsigned", ignoreCase = true)
                }?.jsonObject ?: continue
                val apkUrl = apkAsset["browser_download_url"]?.jsonPrimitive?.content ?: continue
                val apkName = apkAsset["name"]?.jsonPrimitive?.content ?: "PaastaCode-Android-$ver.apk"
                val notes = obj["body"]?.jsonPrimitive?.content.orEmpty().take(900)
                val htmlUrl = obj["html_url"]?.jsonPrimitive?.content ?: "https://github.com/Paasta-Cloud/PaastaCode/releases/tag/$tag"
                return@withContext PaastaReleaseUpdate(tag, ver, notes, apkUrl, apkName, htmlUrl)
            }
            null
        }
    }.getOrNull()
}

private suspend fun downloadAndLaunchInstaller(
    context: Context,
    update: PaastaReleaseUpdate,
    onProgress: (Float) -> Unit,
): Result<Unit> = withContext(Dispatchers.IO) {
    runCatching {
        val dir = File(context.cacheDir, "updates").apply { mkdirs() }
        val target = File(dir, update.apkName)
        val req = Request.Builder()
            .url(update.apkUrl)
            .header("User-Agent", "PaastaCode-Android/${BuildConfig.VERSION_NAME}")
            .build()
        updateHttp.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) error("HTTP ${resp.code}")
            val body = resp.body ?: error("Empty download")
            val total = body.contentLength()
            body.byteStream().use { input ->
                target.outputStream().use { output ->
                    val buf = ByteArray(16 * 1024)
                    var readTotal = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        output.write(buf, 0, n)
                        readTotal += n
                        if (total > 0) onProgress((readTotal.toFloat() / total.toFloat()).coerceIn(0f, 1f))
                    }
                }
            }
        }
        withContext(Dispatchers.Main) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
                val perm = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${context.packageName}"),
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(perm)
                return@withContext
            }
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.paasta.updates", target)
            val install = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(install)
        }
    }
}

@Composable
fun PaastaUpdateDialogHost() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val fa = remember { Locale.getDefault().language == "fa" }
    var available by remember { mutableStateOf<PaastaReleaseUpdate?>(null) }
    var downloading by remember { mutableStateOf(false) }
    var progress by remember { mutableFloatStateOf(0f) }
    var errorText by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        available = checkLatestPaastaAndroidUpdate(BuildConfig.VERSION_NAME)
    }

    val update = available ?: return
    AlertDialog(
        onDismissRequest = { if (!downloading) available = null },
        title = {
            Text(
                if (fa) "به‌روزرسانی جدید پاستاکد (${update.tag})"
                else "New PaastaCode update (${update.tag})",
            )
        },
        text = {
            Column(
                modifier = Modifier.fillMaxWidth().heightIn(max = 280.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    if (fa) "نسخهٔ فعلی: ${BuildConfig.VERSION_NAME} ← نسخهٔ جدید: ${update.version}"
                    else "Current: ${BuildConfig.VERSION_NAME} → New: ${update.version}",
                    style = MaterialTheme.typography.bodyMedium,
                )
                if (update.notes.isNotBlank()) {
                    Text(update.notes, style = MaterialTheme.typography.bodySmall)
                }
                if (downloading) {
                    LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth())
                    Text(
                        if (fa) "در حال دانلود: ${(progress * 100).toInt()}٪"
                        else "Downloading: ${(progress * 100).toInt()}%",
                        style = MaterialTheme.typography.labelMedium,
                    )
                }
                errorText?.let {
                    Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                }
            }
        },
        confirmButton = {
            TextButton(
                enabled = !downloading,
                onClick = {
                    downloading = true
                    errorText = null
                    progress = 0f
                    scope.launch {
                        val res = downloadAndLaunchInstaller(context, update) { p -> progress = p }
                        downloading = false
                        res.onFailure { err ->
                            errorText = if (fa) "خطا در دانلود/نصب: ${err.message}" else "Download/install failed: ${err.message}"
                        }
                    }
                },
            ) {
                Text(if (fa) "دانلود و نصب" else "Download & install")
            }
        },
        dismissButton = {
            TextButton(enabled = !downloading, onClick = { available = null }) {
                Text(if (fa) "بعداً" else "Later")
            }
        },
    )
}
