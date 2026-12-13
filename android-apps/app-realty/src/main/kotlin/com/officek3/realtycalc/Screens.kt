package com.officek3.realtycalc

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.officek3.calc.DealType
import com.officek3.calc.LoanRow
import com.officek3.calc.RepayType
import com.officek3.calc.calcBrokerage
import com.officek3.calc.calcFlip
import com.officek3.calc.calcLoan
import com.officek3.calc.calcRentalYield
import com.officek3.calc.koreanAmount
import com.officek3.calc.num
import com.officek3.calc.pct
import com.officek3.calc.won
import com.officek3.common.ChipRow
import com.officek3.common.LockedCard
import com.officek3.common.NumberField
import com.officek3.common.ResultCard

private const val FREE_SCHEDULE_MONTHS = 12

@Composable
fun LoanScreen(s: RealtyState, premium: Boolean, openPaywall: () -> Unit) {
    var showSchedule by remember { mutableStateOf(false) }

    NumberField("대출금", s.loanAmount, { s.loanAmount = it })
    NumberField("연 이자율", s.loanRate, { s.loanRate = it }, suffix = "%")
    NumberField("대출 기간", s.loanYears, { s.loanYears = it }, suffix = "년")
    ChipRow(RepayType.entries, s.repayType, { it.label }) { s.repayType = it }

    val months = (s.loanYears.num() * 12).toInt().coerceIn(0, 600)
    val result = calcLoan(s.loanAmount.num(), s.loanRate.num(), months, s.repayType)
    if (result.schedule.isEmpty()) {
        Text("대출금·이자율·기간을 입력하면 바로 계산됩니다.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        return
    }
    ResultCard(
        title = "상환 결과",
        headline = (if (s.repayType == RepayType.EQUAL_PAYMENT) "매월 상환액" else "첫 달 상환액") to won(result.firstPayment),
        rows = listOf(
            "총 이자" to koreanAmount(result.totalInterest),
            "총 상환액" to koreanAmount(result.totalPayment),
            "마지막 달 상환액" to won(result.schedule.last().payment),
        ),
    )
    OutlinedButton(
        onClick = { if (premium || months <= FREE_SCHEDULE_MONTHS) showSchedule = true else openPaywall() },
        modifier = Modifier.fillMaxWidth(),
    ) {
        Text(if (premium || months <= FREE_SCHEDULE_MONTHS) "전체 상환 스케줄 보기" else "🔒 전체 상환 스케줄 보기 (프리미엄)")
    }
    ScheduleTable(result.schedule.take(FREE_SCHEDULE_MONTHS))

    if (showSchedule) {
        AlertDialog(
            onDismissRequest = { showSchedule = false },
            confirmButton = { TextButton(onClick = { showSchedule = false }) { Text("닫기") } },
            title = { Text("상환 스케줄 (${months}개월)") },
            text = {
                LazyColumn(modifier = Modifier.heightIn(max = 480.dp)) {
                    item { ScheduleHeader() }
                    items(result.schedule) { ScheduleLine(it) }
                }
            },
        )
    }
}

@Composable
private fun ScheduleTable(rows: List<LoanRow>) {
    Text("처음 ${rows.size}개월", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
    ScheduleHeader()
    rows.forEach { ScheduleLine(it) }
}

@Composable
private fun ScheduleHeader() {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Cell("회차", 0.6f, bold = true)
        Cell("원금", 1f, bold = true)
        Cell("이자", 1f, bold = true)
        Cell("잔액", 1.3f, bold = true)
    }
}

@Composable
private fun ScheduleLine(row: LoanRow) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Cell("${row.month}", 0.6f)
        Cell(num(row.principal), 1f)
        Cell(num(row.interest), 1f)
        Cell(num(row.balance), 1.3f)
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.Cell(text: String, weight: Float, bold: Boolean = false) {
    Text(
        text,
        modifier = Modifier.weight(weight),
        textAlign = TextAlign.End,
        style = MaterialTheme.typography.bodySmall,
        fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal,
        maxLines = 1,
    )
}

private fun num(v: Double): String = won(v).removeSuffix("원")

@Composable
fun BrokerageScreen(s: RealtyState) {
    ChipRow(DealType.entries, s.dealType, { it.label }) { s.dealType = it }
    when (s.dealType) {
        DealType.SALE -> NumberField("매매가", s.dealPrice, { s.dealPrice = it })
        DealType.JEONSE -> NumberField("전세 보증금", s.dealDeposit, { s.dealDeposit = it })
        DealType.MONTHLY -> {
            NumberField("보증금", s.dealDeposit, { s.dealDeposit = it })
            NumberField("월세", s.dealMonthly, { s.dealMonthly = it })
        }
    }
    val r = calcBrokerage(s.dealType, s.dealPrice.num(), s.dealDeposit.num(), s.dealMonthly.num())
    if (r.basis <= 0) {
        Text("거래 금액을 입력하면 바로 계산됩니다.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        return
    }
    ResultCard(
        title = "주택 중개보수 (상한)",
        headline = "최대 중개보수 (부가세 별도)" to won(r.fee),
        rows = buildList {
            if (s.dealType == DealType.MONTHLY) add("환산 거래금액" to koreanAmount(r.basis))
            add("상한요율" to pct(r.ratePct, 1))
            r.cap?.let { add("한도액" to won(it)) }
            add("부가세 10% 포함 시" to won(r.fee + r.vat))
        },
        note = "주택 기준 상한요율이며, 실제 보수는 상한 이내에서 중개사와 협의해 정합니다. " +
            "오피스텔·상가·토지는 요율이 다릅니다. 간이과세 중개사는 부가세가 다를 수 있습니다.",
    )
}

@Composable
fun YieldScreen(s: RealtyState, premium: Boolean, openPaywall: () -> Unit) {
    NumberField("매입가", s.yPrice, { s.yPrice = it })
    NumberField("취득 부대비용 (취득세·중개보수·법무비 등)", s.yCost, { s.yCost = it })
    NumberField("대출금", s.yLoan, { s.yLoan = it })
    NumberField("대출 이자율", s.yRate, { s.yRate = it }, suffix = "%")
    NumberField("임대 보증금", s.yDeposit, { s.yDeposit = it })
    NumberField("월세", s.yRent, { s.yRent = it })
    NumberField("월 유지비 (관리비·수선비 등)", s.yExpense, { s.yExpense = it })

    if (s.yPrice.num() <= 0) {
        Text("매입가와 월세를 입력해 보세요.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        return
    }
    if (!premium) {
        LockedCard("임대수익률 결과", "실투자금 대비 수익률, 월 현금흐름, 대출 없이 샀을 때와의 비교를 보여드립니다.", openPaywall)
        return
    }
    val r = calcRentalYield(
        s.yPrice.num(), s.yCost.num(), s.yLoan.num(), s.yRate.num(),
        s.yDeposit.num(), s.yRent.num(), s.yExpense.num(),
    )
    ResultCard(
        title = "임대수익률",
        headline = "실투자금 대비 연 수익률" to (r.leveragedPct?.let { pct(it) } ?: "계산 불가 (실투자금 0 이하)"),
        rows = listOf(
            "실투자금" to koreanAmount(r.equity),
            "연 순수익 (이자 차감 후)" to koreanAmount(r.annualNet),
            "월 현금흐름" to won(r.monthlyCashflow),
            "연 이자" to koreanAmount(r.annualInterest),
            "대출 없이 샀을 때 수익률" to (r.unleveragedPct?.let { pct(it) } ?: "-"),
        ),
        note = "세금(임대소득세·재산세)과 공실은 반영되지 않은 세전 수익률입니다.",
    )
}

@Composable
fun FlipScreen(s: RealtyState, premium: Boolean, openPaywall: () -> Unit) {
    NumberField("낙찰가 / 채권 매입가", s.fBuy, { s.fBuy = it })
    NumberField("매입 부대비용 (취득세·법무비·명도비 등)", s.fBuyCost, { s.fBuyCost = it })
    NumberField("대출 비율 (경락잔금·질권대출)", s.fLoanRatio, { s.fLoanRatio = it }, suffix = "%")
    NumberField("대출 이자율", s.fLoanRate, { s.fLoanRate = it }, suffix = "%")
    NumberField("보유 기간", s.fMonths, { s.fMonths = it }, suffix = "개월")
    NumberField("예상 매각가 / 배당액", s.fExit, { s.fExit = it })
    NumberField("매각 비용 (중개보수·양도세 등)", s.fExitCost, { s.fExitCost = it })

    if (s.fBuy.num() <= 0 || s.fExit.num() <= 0) {
        Text("매입가와 예상 매각가를 입력해 보세요.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        return
    }
    if (!premium) {
        LockedCard("경매·NPL 수익 결과", "실투자금, 순이익, 투자수익률(ROI), 연환산 수익률을 보여드립니다.", openPaywall)
        return
    }
    val r = calcFlip(
        s.fBuy.num(), s.fBuyCost.num(), s.fLoanRatio.num().coerceIn(0.0, 100.0), s.fLoanRate.num(),
        s.fMonths.num().toInt(), s.fExit.num(), s.fExitCost.num(),
    )
    ResultCard(
        title = "투자 수익",
        headline = "순이익" to koreanAmount(r.profit),
        rows = listOf(
            "실투자금" to koreanAmount(r.equity),
            "대출금" to koreanAmount(r.loan),
            "보유 기간 이자" to koreanAmount(r.interestCost),
            "투자수익률 (ROI)" to (r.roiPct?.let { pct(it) } ?: "-"),
            "연환산 수익률 (단리)" to (r.annualizedPct?.let { pct(it) } ?: "-"),
        ),
        note = "입력한 가정에 따른 추정치이며 투자 권유가 아닙니다.",
    )
}
