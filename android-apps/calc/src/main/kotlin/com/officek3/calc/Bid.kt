package com.officek3.calc

import java.time.LocalDate
import java.time.temporal.ChronoUnit

/** 나라장터 입찰공고 한 건 */
data class Bid(
    /** 공고번호-차수 */
    val id: String,
    val title: String,
    /** 공고기관 */
    val org: String,
    /** 수요기관 */
    val demand: String,
    /** yyyy-MM-dd HH:mm:ss */
    val posted: String,
    val closes: String,
    /** 배정예산(없으면 추정가격), 원 */
    val budget: Double,
    val method: String,
    val url: String,
)

/** 마감까지 남은 일수. 마감일을 읽을 수 없으면 null, 지났으면 음수 */
fun daysLeft(closes: String, today: LocalDate): Long? =
    runCatching { ChronoUnit.DAYS.between(today, LocalDate.parse(closes.take(10))) }.getOrNull()

/** "D-3", "오늘 마감", "마감" */
fun deadlineLabel(closes: String, today: LocalDate): String {
    val d = daysLeft(closes, today) ?: return "마감일 미정"
    return when {
        d < 0 -> "마감"
        d == 0L -> "오늘 마감"
        else -> "D-$d"
    }
}

/** 아직 본 적 없는 공고만 고른다. */
fun newBids(bids: List<Bid>, seenIds: Set<String>): List<Bid> = bids.filter { it.id !in seenIds }

/** 키워드 정리: 앞뒤 공백 제거, 중복·빈 값 제외 */
fun addKeyword(current: List<String>, raw: String): List<String> {
    val k = raw.trim()
    return if (k.isEmpty() || current.any { it.equals(k, ignoreCase = true) }) current else current + k
}
