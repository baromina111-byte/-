package com.officek3.sellermargin

import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.officek3.calc.calcMargin
import com.officek3.calc.defaultChannels
import com.officek3.calc.num
import com.officek3.calc.pct
import com.officek3.calc.targetPrice
import com.officek3.calc.won
import com.officek3.common.ChipRow
import com.officek3.common.LockedCard
import com.officek3.common.NumberField
import com.officek3.common.ResultCard

@Composable
private fun Hint(text: String) {
    Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun CostFields(s: SellerState) {
    NumberField("원가 (매입가·제조원가)", s.cost, { s.cost = it })
    NumberField("배송비 (판매자 부담분)", s.shipping, { s.shipping = it })
    NumberField("포장·부자재비", s.packaging, { s.packaging = it })
    NumberField("개당 광고비", s.ad, { s.ad = it })
}

@Composable
fun MarginScreen(s: SellerState, premium: Boolean, openPaywall: () -> Unit) {
    var askName by remember { mutableStateOf(false) }

    ChipRow(defaultChannels, defaultChannels.find { it.name == s.channel }, { it.name }) {
        s.channel = it.name
        s.feePct = it.feePct.toString()
    }
    NumberField("판매가", s.price, { s.price = it })
    NumberField("수수료율 (카테고리에 맞게 수정)", s.feePct, { s.feePct = it }, suffix = "%")
    CostFields(s)
    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text("부가세 반영 (일반과세자 간이 추정)", modifier = Modifier.weight(1f))
        Switch(checked = s.vat, onCheckedChange = { s.vat = it })
    }

    if (s.price.num() <= 0) {
        Hint("판매가와 원가를 입력하면 바로 계산됩니다.")
        return
    }
    val r = calcMargin(s.input())
    ResultCard(
        title = "${s.channel} 마진",
        headline = "개당 순이익" to won(r.profit),
        rows = buildList {
            add("마진율" to (r.marginPct?.let { pct(it, 1) } ?: "-"))
            add("판매 수수료" to won(r.fee))
            if (s.vat) add("부가세 (추정)" to won(r.vat))
            add("총 비용" to won(r.totalCost))
            add("손익분기 ROAS" to (r.breakEvenRoasPct?.let { pct(it, 0) } ?: "광고 불가 (광고 전 적자)"))
        },
        note = "손익분기 ROAS: 광고 수익률이 이 값보다 높아야 광고를 돌려도 남습니다.",
    )
    Button(
        onClick = {
            if (premium || s.saved.size < SellerState.FREE_SAVE_LIMIT) askName = true else openPaywall()
        },
        modifier = Modifier.fillMaxWidth(),
    ) {
        Text("이 상품 저장")
    }
    if (!premium) {
        Hint("무료 저장 ${s.saved.size} / ${SellerState.FREE_SAVE_LIMIT}개")
    }

    if (askName) {
        var name by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { askName = false },
            title = { Text("상품명") },
            text = {
                OutlinedTextField(value = name, onValueChange = { name = it.take(40) }, singleLine = true)
            },
            confirmButton = {
                TextButton(
                    enabled = name.isNotBlank(),
                    onClick = {
                        s.save(name.trim())
                        askName = false
                    },
                ) { Text("저장") }
            },
            dismissButton = { TextButton(onClick = { askName = false }) { Text("취소") } },
        )
    }
}

@Composable
fun CompareScreen(s: SellerState, premium: Boolean, openPaywall: () -> Unit) {
    Text("같은 상품을 채널별로 팔았을 때", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
    NumberField("판매가", s.price, { s.price = it })
    CostFields(s)
    if (s.price.num() <= 0) {
        Hint("판매가와 원가를 입력해 보세요.")
        return
    }
    if (!premium) {
        LockedCard("채널별 순이익 비교", "스마트스토어·쿠팡·11번가·G마켓·자사몰의 순이익과 마진율을 한 번에 비교합니다.", openPaywall)
        return
    }
    val results = defaultChannels.map { it to calcMargin(s.input(it.feePct)) }.sortedByDescending { it.second.profit }
    results.forEachIndexed { index, (channel, r) ->
        ResultCard(
            title = (if (index == 0) "👑 " else "") + channel.name,
            headline = "개당 순이익" to won(r.profit),
            rows = listOf(
                "마진율" to (r.marginPct?.let { pct(it, 1) } ?: "-"),
                "수수료 (${pct(channel.feePct, 1)})" to won(r.fee),
            ),
        )
    }
    Hint("채널 수수료는 기본 추정치입니다. 실제 요율은 카테고리·등급에 따라 다릅니다.")
}

@Composable
fun TargetScreen(s: SellerState, premium: Boolean, openPaywall: () -> Unit) {
    Text("목표 마진율을 지키는 최소 판매가", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
    NumberField("목표 마진율", s.targetMargin, { s.targetMargin = it }, suffix = "%")
    CostFields(s)
    if (s.cost.num() <= 0) {
        Hint("원가를 입력해 보세요.")
        return
    }
    if (!premium) {
        LockedCard("채널별 권장 판매가", "목표 마진율을 지키려면 채널마다 얼마에 팔아야 하는지 역산합니다.", openPaywall)
        return
    }
    ResultCard(
        title = "채널별 최소 판매가",
        rows = defaultChannels.map { ch ->
            val p = targetPrice(s.cost.num(), s.shipping.num(), s.packaging.num(), s.ad.num(), ch.feePct, s.targetMargin.num())
            "${ch.name} (${pct(ch.feePct, 1)})" to (p?.let { won(it) } ?: "불가능")
        },
        note = "부가세 미반영 기준입니다. '불가능'은 수수료와 목표 마진의 합이 100%를 넘는 경우입니다.",
    )
}

@Composable
fun SavedScreen(s: SellerState, premium: Boolean, openPaywall: () -> Unit) {
    val context = LocalContext.current
    if (s.saved.isEmpty()) {
        Hint("저장한 상품이 없습니다. 마진 탭에서 계산 후 '이 상품 저장'을 눌러 보세요.")
        return
    }
    OutlinedButton(
        onClick = {
            if (!premium) {
                openPaywall()
            } else {
                val intent = Intent(Intent.ACTION_SEND)
                    .setType("text/plain")
                    .putExtra(Intent.EXTRA_SUBJECT, "셀러마진 저장 목록.csv")
                    .putExtra(Intent.EXTRA_TEXT, toCsv(s.saved))
                context.startActivity(Intent.createChooser(intent, "CSV 내보내기"))
            }
        },
        modifier = Modifier.fillMaxWidth(),
    ) {
        Text(if (premium) "CSV 내보내기" else "🔒 CSV 내보내기 (프리미엄)")
    }
    s.saved.forEach { item ->
        val r = calcMargin(item.toInput())
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(item.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text("${item.channel} · 판매가 ${won(item.price)} · 원가 ${won(item.cost)}")
                Text(
                    "순이익 ${won(r.profit)} · 마진율 ${r.marginPct?.let { pct(it, 1) } ?: "-"}",
                    color = MaterialTheme.colorScheme.primary,
                    fontWeight = FontWeight.Bold,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = { s.apply(item) }) { Text("불러오기") }
                    TextButton(onClick = { s.delete(item) }) { Text("삭제") }
                }
            }
        }
    }
}

private fun toCsv(items: List<SavedItem>): String = buildString {
    appendLine("상품명,채널,판매가,원가,수수료율(%),배송비,포장비,광고비,부가세반영,순이익,마진율(%)")
    items.forEach {
        val r = calcMargin(it.toInput())
        // 엑셀에서 수식으로 실행되지 않도록 =,+,-,@ 로 시작하는 이름은 앞에 ' 를 붙인다.
        val safe = if (it.name.firstOrNull() in listOf('=', '+', '-', '@')) "'" + it.name else it.name
        val name = "\"" + safe.replace("\"", "\"\"") + "\""
        appendLine(
            listOf(
                name, it.channel, it.price.toLong(), it.cost.toLong(), it.feePct, it.shipping.toLong(),
                it.packaging.toLong(), it.ad.toLong(), if (it.vat) "Y" else "N", Math.round(r.profit),
                r.marginPct?.let { m -> String.format(java.util.Locale.US, "%.1f", m) } ?: "",
            ).joinToString(",")
        )
    }
}
