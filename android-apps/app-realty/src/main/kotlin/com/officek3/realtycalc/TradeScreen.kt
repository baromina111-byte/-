package com.officek3.realtycalc

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.officek3.calc.Trade
import com.officek3.calc.filterTrades
import com.officek3.calc.koreanAmount
import com.officek3.calc.summarize
import com.officek3.common.ChipRow
import com.officek3.common.LockedCard
import com.officek3.common.ResultCard
import java.time.YearMonth
import java.time.format.DateTimeFormatter

const val FREE_MONTHS = 2
const val PREMIUM_MONTHS = 24
private const val MAX_ROWS = 100
private val ymFormat = DateTimeFormatter.ofPattern("yyyyMM")

sealed interface TradeLoad {
    data object Loading : TradeLoad
    data class Failed(val message: String) : TradeLoad
    data class Loaded(val trades: List<Trade>) : TradeLoad
}

@Composable
private fun Hint(text: String) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
fun TradeScreen(s: RealtyState, premium: Boolean, openPaywall: () -> Unit) {
    val sample = !TradeApi.isConfigured
    val months = (0 until if (premium) PREMIUM_MONTHS else FREE_MONTHS).map { YearMonth.now().minusMonths(it.toLong()).format(ymFormat) }
    if (s.tradeYm !in months) s.tradeYm = months.first()

    ChipRow(provinces, s.province, { it.name }) {
        s.province = it
        s.region = it.regions.first()
    }
    ChipRow(s.province.regions, s.region, { it.name }) { s.region = it }
    ChipRow(months, s.tradeYm, { "${it.take(4)}.${it.drop(4)}" }) { s.tradeYm = it }
    if (!premium) {
        OutlinedButton(onClick = openPaywall, modifier = Modifier.fillMaxWidth()) {
            Text("🔒 지난 ${PREMIUM_MONTHS}개월 조회 (프리미엄)")
        }
    }

    val key = "${s.region.code}-${s.tradeYm}"
    LaunchedEffect(key, s.tradeRetry) {
        if (s.tradeCache[key] is TradeLoad.Loaded) return@LaunchedEffect
        s.tradeCache[key] = TradeLoad.Loading
        s.tradeCache[key] = try {
            TradeLoad.Loaded(if (sample) TradeApi.sample(s.tradeYm) else TradeApi.trades(s.region.code, s.tradeYm))
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            TradeLoad.Failed(e.message ?: "불러오지 못했습니다.")
        }
    }

    if (sample) {
        Hint("⚠️ 서버 주소가 설정되지 않아 가상의 샘플 데이터를 보여주고 있습니다. 실제 거래가 아닙니다.")
    }

    when (val load = s.tradeCache[key] ?: TradeLoad.Loading) {
        TradeLoad.Loading -> Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            CircularProgressIndicator(modifier = Modifier.padding(4.dp))
            Text("실거래가를 불러오는 중…")
        }
        is TradeLoad.Failed -> {
            Text("불러오지 못했습니다: ${load.message}", color = MaterialTheme.colorScheme.error)
            OutlinedButton(onClick = { s.tradeRetry++ }) { Text("다시 시도") }
        }
        is TradeLoad.Loaded -> TradeList(s, load.trades, premium, openPaywall)
    }

    Hint("출처: 국토교통부 실거래가 공개시스템(공공데이터포털). 이 앱은 정부 기관이 만들거나 보증한 앱이 아닙니다. 신고 기한(계약 후 30일) 때문에 최근 거래는 늦게 반영될 수 있습니다.")
}

@Composable
private fun TradeList(s: RealtyState, all: List<Trade>, premium: Boolean, openPaywall: () -> Unit) {
    OutlinedTextField(
        value = s.tradeQuery,
        onValueChange = { s.tradeQuery = it.take(30) },
        label = { Text("단지명·동 검색") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth(),
    )
    val trades = filterTrades(all, s.tradeQuery)
    val stats = summarize(trades)
    if (stats == null) {
        Text(if (all.isEmpty()) "이 달에 신고된 거래가 없습니다." else "검색 결과가 없습니다.")
        return
    }
    if (premium) {
        ResultCard(
            title = "${s.region.name} 거래 요약",
            headline = "평균 거래가" to koreanAmount(stats.average),
            rows = listOf(
                "거래 건수" to "${stats.count}건",
                "중위 가격" to koreanAmount(stats.median),
                "최저 ~ 최고" to "${koreanAmount(stats.min)} ~ ${koreanAmount(stats.max)}",
                "전용 3.3㎡당 평균" to koreanAmount(stats.averagePerPyeong),
            ),
        )
    } else {
        Text("거래 ${stats.count}건", fontWeight = FontWeight.Bold)
        LockedCard("거래 요약", "평균·중위 가격, 최저~최고, 전용 3.3㎡당 평균 가격을 보여드립니다.", openPaywall)
    }

    s.appliedTrade?.let {
        Text(
            "‘${it.apt}’ ${koreanAmount(it.price)}을 중개보수·임대수익 탭의 매매가와 대출 탭(70%)에 넣었습니다.",
            color = MaterialTheme.colorScheme.primary,
            fontWeight = FontWeight.Bold,
        )
    }
    Hint("거래를 누르면 그 가격으로 대출·중개보수·임대수익 계산을 준비합니다.")
    trades.take(MAX_ROWS).forEach { t ->
        Card(modifier = Modifier.fillMaxWidth().clickable { s.applyTrade(t) }) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(12.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(t.apt, fontWeight = FontWeight.Bold)
                    Hint("${t.dong} · 전용 ${"%.1f".format(t.area)}㎡ · ${t.floor}층 · ${t.buildYear}년 · ${t.date.drop(5)}")
                }
                Text(koreanAmount(t.price), fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
            }
        }
    }
    if (trades.size > MAX_ROWS) Hint("최근 ${MAX_ROWS}건만 표시합니다. 검색으로 좁혀 보세요.")
}
