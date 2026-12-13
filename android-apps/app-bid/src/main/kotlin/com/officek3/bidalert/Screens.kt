package com.officek3.bidalert

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.officek3.calc.Bid
import com.officek3.calc.deadlineLabel
import com.officek3.calc.koreanAmount
import com.officek3.common.ChipRow
import java.time.LocalDate

private const val SOURCE_NOTE =
    "출처: 조달청 나라장터(공공데이터포털). 이 앱은 정부 기관이 만들거나 보증한 앱이 아닙니다. " +
        "공고명에 키워드가 들어간 공고만 찾으며, 입찰 전 반드시 나라장터 원문을 확인하세요."

@Composable
private fun Hint(text: String) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun BidCard(s: BidState, b: Bid) {
    val context = LocalContext.current
    val open = {
        if (b.url.startsWith("https://")) {
            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(b.url))) }
        }
    }
    Card(modifier = Modifier.fillMaxWidth().clickable { open() }) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(b.title, fontWeight = FontWeight.Bold)
            Hint(listOf(b.demand.ifEmpty { b.org }, b.method).filter { it.isNotEmpty() }.joinToString(" · "))
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        "${deadlineLabel(b.closes, LocalDate.now())}  ${b.closes.drop(5).take(11)}",
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary,
                    )
                    Text(if (b.budget > 0) "예산 ${koreanAmount(b.budget)}" else "예산 미공개")
                }
                TextButton(onClick = { s.toggleSaved(b) }) { Text(if (s.isSaved(b)) "★ 관심" else "☆ 관심") }
            }
        }
    }
}

@Composable
fun FeedScreen(s: BidState, premium: Boolean, openPaywall: () -> Unit) {
    val keyword = s.keyword
    if (keyword == null) {
        Text("키워드 탭에서 찾고 싶은 품목을 먼저 등록하세요. 예: 문구, 사무용품, 복사용지")
        Hint(SOURCE_NOTE)
        return
    }
    val sample = !BidApi.isConfigured
    if (!premium && s.days != BidState.FREE_DAYS) s.days = BidState.FREE_DAYS

    ChipRow(s.keywords.toList(), keyword, { it }) { s.keyword = it }
    ChipRow(BidKind.entries, s.kind, { it.label }) { s.kind = it }
    ChipRow(listOf(BidState.FREE_DAYS, BidState.PREMIUM_DAYS), s.days, { if (it == BidState.PREMIUM_DAYS && !premium) "🔒 최근 ${it}일" else "최근 ${it}일" }) {
        if (it == BidState.PREMIUM_DAYS && !premium) openPaywall() else s.days = it
    }

    val key = "$keyword|${s.kind.code}|${s.days}"
    LaunchedEffect(key, s.retry) {
        if (s.cache[key] is BidLoad.Loaded) return@LaunchedEffect
        s.cache[key] = BidLoad.Loading
        s.cache[key] = try {
            BidLoad.Loaded(if (sample) BidApi.sample(keyword) else BidApi.bids(keyword, s.kind, s.days))
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            BidLoad.Failed(e.message ?: "불러오지 못했습니다.")
        }
    }
    if (sample) Hint("⚠️ 서버 주소가 설정되지 않아 가상의 샘플 공고를 보여주고 있습니다. 실제 공고가 아닙니다.")

    when (val load = s.cache[key] ?: BidLoad.Loading) {
        BidLoad.Loading -> Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            CircularProgressIndicator(modifier = Modifier.padding(4.dp))
            Text("입찰공고를 불러오는 중…")
        }
        is BidLoad.Failed -> {
            Text("불러오지 못했습니다: ${load.message}", color = MaterialTheme.colorScheme.error)
            OutlinedButton(onClick = { s.retry++ }) { Text("다시 시도") }
        }
        is BidLoad.Loaded -> {
            Text("‘$keyword’ ${s.kind.label} 공고 ${load.bids.size}건", fontWeight = FontWeight.Bold)
            if (load.bids.isEmpty()) Hint("이 기간에 등록된 공고가 없습니다. 키워드를 더 짧게 바꿔 보세요.")
            load.bids.forEach { BidCard(s, it) }
            if (load.bids.size >= 100) Hint("최근 100건만 표시합니다.")
        }
    }
    Hint(SOURCE_NOTE)
}

@Composable
fun KeywordScreen(s: BidState, premium: Boolean, openPaywall: () -> Unit) {
    val context = LocalContext.current
    val limit = if (premium) BidState.MAX_KEYWORDS else BidState.FREE_KEYWORDS
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        s.setAlertsEnabled(granted)
        if (granted) BidCheckWorker.schedule(context)
    }

    OutlinedTextField(
        value = s.draft,
        onValueChange = { s.draft = it.take(BidState.MAX_KEYWORD_LENGTH) },
        label = { Text("키워드 (공고명에 들어갈 단어)") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth(),
    )
    Button(
        enabled = s.draft.isNotBlank(),
        onClick = { if (s.keywords.size >= limit) { if (premium) s.draft = "" else openPaywall() } else s.addDraft() },
        modifier = Modifier.fillMaxWidth(),
    ) {
        Text("키워드 추가")
    }
    Hint("등록 ${s.keywords.size} / ${limit}개" + if (premium) "" else " (프리미엄 ${BidState.MAX_KEYWORDS}개)")

    s.keywords.toList().forEach { k ->
        Card(modifier = Modifier.fillMaxWidth()) {
            Row(modifier = Modifier.fillMaxWidth().padding(start = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(k, modifier = Modifier.weight(1f), fontWeight = FontWeight.Bold)
                TextButton(onClick = { s.removeKeyword(k) }) { Text("삭제") }
            }
        }
    }

    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    (if (premium) "" else "🔒 ") + "새 공고 알림",
                    modifier = Modifier.weight(1f),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                )
                Switch(
                    checked = premium && s.alerts,
                    onCheckedChange = { on ->
                        when {
                            !premium -> openPaywall()
                            !on -> {
                                s.setAlertsEnabled(false)
                                BidCheckWorker.cancel(context)
                            }
                            Build.VERSION.SDK_INT >= 33 && !BidCheckWorker.canNotify(context) ->
                                permission.launch(Manifest.permission.POST_NOTIFICATIONS)
                            else -> {
                                s.setAlertsEnabled(true)
                                BidCheckWorker.schedule(context)
                            }
                        }
                    },
                )
            }
            Hint("등록한 키워드의 물품·용역 공고를 약 3시간마다 확인해, 새로 올라온 공고가 있으면 알려드립니다. 기기의 절전 설정에 따라 늦어질 수 있습니다.")
            if (!BidApi.isConfigured) Hint("서버 주소가 설정되지 않은 빌드에서는 알림이 동작하지 않습니다.")
        }
    }
}

@Composable
fun SavedScreen(s: BidState) {
    if (s.saved.isEmpty()) {
        Text("관심 공고가 없습니다. 공고 탭에서 ☆ 관심을 눌러 모아 두세요.")
        return
    }
    Text("관심 공고 ${s.saved.size}건 (마감 임박순)", fontWeight = FontWeight.Bold)
    s.saved.sortedBy { it.closes.ifEmpty { "9" } }.forEach { BidCard(s, it) }
}
