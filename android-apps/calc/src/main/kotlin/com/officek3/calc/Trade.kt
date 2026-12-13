package com.officek3.calc

/** 아파트 매매 실거래 한 건 */
data class Trade(
    val apt: String,
    val dong: String,
    /** 전용면적(㎡) */
    val area: Double,
    val floor: Int,
    /** 거래금액(원) */
    val price: Double,
    /** yyyy-MM-dd */
    val date: String,
    val buildYear: Int,
) {
    /** 전용면적 3.3㎡(1평)당 가격 */
    val pricePerPyeong: Double get() = if (area > 0) price / (area / PYEONG) else 0.0
}

const val PYEONG = 3.3058

data class TradeStats(
    val count: Int,
    val average: Double,
    val median: Double,
    val min: Double,
    val max: Double,
    val averagePerPyeong: Double,
)

fun summarize(trades: List<Trade>): TradeStats? {
    if (trades.isEmpty()) return null
    val prices = trades.map { it.price }.sorted()
    val mid = prices.size / 2
    return TradeStats(
        count = prices.size,
        average = prices.average(),
        median = if (prices.size % 2 == 1) prices[mid] else (prices[mid - 1] + prices[mid]) / 2,
        min = prices.first(),
        max = prices.last(),
        averagePerPyeong = trades.sumOf { it.price } / trades.sumOf { it.area / PYEONG },
    )
}

/** 단지명·동 이름에 검색어가 들어간 거래만 남긴다(공백 무시). */
fun filterTrades(trades: List<Trade>, query: String): List<Trade> {
    val q = query.replace(" ", "")
    if (q.isEmpty()) return trades
    return trades.filter { (it.apt + it.dong).replace(" ", "").contains(q, ignoreCase = true) }
}
