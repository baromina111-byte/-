package com.officek3.calc

enum class DealType(val label: String) {
    SALE("매매"),
    JEONSE("전세"),
    MONTHLY("월세"),
}

data class BrokerageResult(
    /** 거래금액(월세는 환산보증금) */
    val basis: Double,
    val ratePct: Double,
    /** 한도액. 없으면 null */
    val cap: Double?,
    /** 상한 중개보수 (부가세 별도) */
    val fee: Double,
    val vat: Double,
)

private class Tier(val below: Double, val ratePct: Double, val cap: Double?)

// 주택 중개보수 상한요율 (2021.10.19 시행 공인중개사법 시행규칙 별표 1)
private val saleTiers = listOf(
    Tier(50_000_000.0, 0.6, 250_000.0),
    Tier(200_000_000.0, 0.5, 800_000.0),
    Tier(900_000_000.0, 0.4, null),
    Tier(1_200_000_000.0, 0.5, null),
    Tier(1_500_000_000.0, 0.6, null),
    Tier(Double.MAX_VALUE, 0.7, null),
)
private val leaseTiers = listOf(
    Tier(50_000_000.0, 0.5, 200_000.0),
    Tier(100_000_000.0, 0.4, 300_000.0),
    Tier(600_000_000.0, 0.3, null),
    Tier(1_200_000_000.0, 0.4, null),
    Tier(1_500_000_000.0, 0.5, null),
    Tier(Double.MAX_VALUE, 0.6, null),
)

/**
 * 주택 중개보수 상한액.
 * 월세 환산: 보증금 + 월세×100, 그 금액이 5천만원 미만이면 보증금 + 월세×70.
 */
fun calcBrokerage(type: DealType, price: Double, deposit: Double, monthlyRent: Double): BrokerageResult {
    val basis = when (type) {
        DealType.SALE -> price
        DealType.JEONSE -> deposit
        DealType.MONTHLY -> {
            val x = deposit + monthlyRent * 100
            if (x < 50_000_000) deposit + monthlyRent * 70 else x
        }
    }
    if (basis <= 0) return BrokerageResult(0.0, 0.0, null, 0.0, 0.0)
    val tier = (if (type == DealType.SALE) saleTiers else leaseTiers).first { basis < it.below }
    val raw = basis * tier.ratePct / 100
    val fee = tier.cap?.let { minOf(raw, it) } ?: raw
    return BrokerageResult(basis, tier.ratePct, tier.cap, fee, fee * 0.1)
}
