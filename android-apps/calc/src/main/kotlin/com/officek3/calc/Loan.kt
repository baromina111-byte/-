package com.officek3.calc

import kotlin.math.pow

enum class RepayType(val label: String) {
    EQUAL_PAYMENT("원리금균등"),
    EQUAL_PRINCIPAL("원금균등"),
    BULLET("만기일시"),
}

data class LoanRow(
    val month: Int,
    val payment: Double,
    val principal: Double,
    val interest: Double,
    val balance: Double,
)

data class LoanResult(
    val firstPayment: Double,
    val totalInterest: Double,
    val totalPayment: Double,
    val schedule: List<LoanRow>,
)

fun calcLoan(principal: Double, annualRatePct: Double, months: Int, type: RepayType): LoanResult {
    if (principal <= 0 || months <= 0 || annualRatePct < 0) return LoanResult(0.0, 0.0, 0.0, emptyList())
    val r = annualRatePct / 100 / 12
    val levelPayment = if (r == 0.0) principal / months else {
        val f = (1 + r).pow(months)
        principal * r * f / (f - 1)
    }
    var balance = principal
    val rows = ArrayList<LoanRow>(months)
    for (m in 1..months) {
        val interest = balance * r
        val last = m == months
        val princ = when (type) {
            RepayType.EQUAL_PAYMENT -> if (last) balance else levelPayment - interest
            RepayType.EQUAL_PRINCIPAL -> if (last) balance else principal / months
            RepayType.BULLET -> if (last) balance else 0.0
        }
        balance = (balance - princ).coerceAtLeast(0.0)
        rows += LoanRow(m, princ + interest, princ, interest, balance)
    }
    val totalInterest = rows.sumOf { it.interest }
    return LoanResult(rows.first().payment, totalInterest, principal + totalInterest, rows)
}
