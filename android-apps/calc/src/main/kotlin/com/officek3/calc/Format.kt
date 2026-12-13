package com.officek3.calc

import java.util.Locale
import kotlin.math.roundToLong

fun won(v: Double): String = String.format(Locale.KOREA, "%,d원", v.roundToLong())

fun pct(v: Double, digits: Int = 2): String = String.format(Locale.KOREA, "%,.${digits}f%%", v)

/** 350000000 -> "3억 5,000만원". 만원 미만은 원 단위로 표시한다. */
fun koreanAmount(v: Double): String {
    val n = v.roundToLong()
    if (n < 0) return "-" + koreanAmount(-v)
    if (n < 10_000) return won(v)
    val eok = n / 100_000_000
    val man = (n % 100_000_000) / 10_000
    val parts = buildList {
        if (eok > 0) add(String.format(Locale.KOREA, "%,d억", eok))
        if (man > 0) add(String.format(Locale.KOREA, "%,d만", man))
    }
    return parts.joinToString(" ") + "원"
}

fun String.num(): Double = replace(",", "").trim().toDoubleOrNull() ?: 0.0
