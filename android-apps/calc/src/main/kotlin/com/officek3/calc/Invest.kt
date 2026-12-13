package com.officek3.calc

data class YieldResult(
    /** 실투자금 = 매입가 + 취득부대비용 - 대출 - 보증금 */
    val equity: Double,
    val annualInterest: Double,
    val annualNet: Double,
    val monthlyCashflow: Double,
    /** 대출 포함(레버리지) 수익률. 실투자금이 0 이하면 null */
    val leveragedPct: Double?,
    /** 대출 없이 샀을 때 수익률 */
    val unleveragedPct: Double?,
)

fun calcRentalYield(
    price: Double,
    acquisitionCost: Double,
    loan: Double,
    loanRatePct: Double,
    deposit: Double,
    monthlyRent: Double,
    monthlyExpense: Double,
): YieldResult {
    val equity = price + acquisitionCost - loan - deposit
    val interest = loan * loanRatePct / 100
    val noi = (monthlyRent - monthlyExpense) * 12
    val net = noi - interest
    val unleveredBase = price + acquisitionCost - deposit
    return YieldResult(
        equity = equity,
        annualInterest = interest,
        annualNet = net,
        monthlyCashflow = net / 12,
        leveragedPct = if (equity > 0) net / equity * 100 else null,
        unleveragedPct = if (unleveredBase > 0) noi / unleveredBase * 100 else null,
    )
}

data class FlipResult(
    val loan: Double,
    val equity: Double,
    val interestCost: Double,
    val profit: Double,
    val roiPct: Double?,
    /** 단리 연환산 수익률 */
    val annualizedPct: Double?,
)

/** 경매 낙찰·NPL 매입 후 매각(배당)까지의 단기 투자 수익 계산 */
fun calcFlip(
    buyPrice: Double,
    buyCost: Double,
    loanRatioPct: Double,
    loanRatePct: Double,
    holdMonths: Int,
    exitPrice: Double,
    exitCost: Double,
): FlipResult {
    val loan = buyPrice * loanRatioPct / 100
    val equity = buyPrice + buyCost - loan
    val interest = loan * loanRatePct / 100 * holdMonths / 12
    val profit = exitPrice - exitCost - buyPrice - buyCost - interest
    val roi = if (equity > 0) profit / equity * 100 else null
    return FlipResult(
        loan = loan,
        equity = equity,
        interestCost = interest,
        profit = profit,
        roiPct = roi,
        annualizedPct = if (roi != null && holdMonths > 0) roi * 12 / holdMonths else null,
    )
}
