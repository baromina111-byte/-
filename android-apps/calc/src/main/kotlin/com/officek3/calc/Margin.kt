package com.officek3.calc

data class Channel(val name: String, val feePct: Double)

/**
 * 채널별 수수료 기본값(결제·연동 수수료 포함 추정치).
 * 카테고리·등급·프로모션에 따라 달라지므로 앱에서 직접 수정할 수 있다.
 */
val defaultChannels = listOf(
    Channel("스마트스토어", 6.0),
    Channel("쿠팡", 10.8),
    Channel("11번가", 13.0),
    Channel("G마켓·옥션", 13.0),
    Channel("자사몰", 3.5),
)

data class MarginInput(
    val price: Double,
    val cost: Double,
    val feePct: Double,
    val shipping: Double = 0.0,
    val packaging: Double = 0.0,
    val adPerUnit: Double = 0.0,
    /** 일반과세자 부가세(매출세액-매입세액) 간이 추정 반영 */
    val applyVat: Boolean = false,
)

data class MarginResult(
    val fee: Double,
    val vat: Double,
    val totalCost: Double,
    val profit: Double,
    val marginPct: Double?,
    /** 광고 전 이익으로 광고비를 감당할 수 있는 최소 ROAS(%). 광고 전 이익이 0 이하면 null */
    val breakEvenRoasPct: Double?,
)

fun calcMargin(i: MarginInput): MarginResult {
    val fee = i.price * i.feePct / 100
    val beforeAd = i.price - i.cost - fee - i.shipping - i.packaging
    val vat = if (i.applyVat) ((beforeAd - i.adPerUnit) / 11).coerceAtLeast(0.0) else 0.0
    val profit = beforeAd - i.adPerUnit - vat
    return MarginResult(
        fee = fee,
        vat = vat,
        totalCost = i.price - profit,
        profit = profit,
        marginPct = if (i.price > 0) profit / i.price * 100 else null,
        breakEvenRoasPct = if (beforeAd > 0 && i.price > 0) i.price / beforeAd * 100 else null,
    )
}

/** 목표 마진율을 맞추기 위한 최소 판매가(부가세 미반영). 수수료+목표마진이 100% 이상이면 null */
fun targetPrice(
    cost: Double,
    shipping: Double,
    packaging: Double,
    adPerUnit: Double,
    feePct: Double,
    targetMarginPct: Double,
): Double? {
    val denom = 1 - feePct / 100 - targetMarginPct / 100
    if (denom <= 0) return null
    return (cost + shipping + packaging + adPerUnit) / denom
}
