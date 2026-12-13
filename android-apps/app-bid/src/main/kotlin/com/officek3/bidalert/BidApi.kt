package com.officek3.bidalert

import com.officek3.calc.Bid
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.LocalDate

enum class BidKind(val code: String, val label: String) {
    GOODS("thng", "물품"),
    SERVICE("servc", "용역"),
    CONSTRUCTION("cnstwk", "공사"),
}

/** 입찰공고 중계 서버(android-apps/backend) 호출 */
object BidApi {
    val baseUrl: String = BuildConfig.API_BASE_URL.trimEnd('/')
    val isConfigured: Boolean get() = baseUrl.isNotEmpty()

    suspend fun bids(keyword: String, kind: BidKind, days: Int): List<Bid> = withContext(Dispatchers.IO) {
        val q = URLEncoder.encode(keyword, "UTF-8")
        val conn = URL("$baseUrl/bids?q=$q&kind=${kind.code}&days=$days").openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = 10_000
            conn.readTimeout = 20_000
            val ok = conn.responseCode in 200..299
            val text = (if (ok) conn.inputStream else conn.errorStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (!ok) {
                val message = runCatching { JSONObject(text).getString("error") }.getOrNull()
                throw IllegalStateException(message ?: "서버 오류 (${conn.responseCode})")
            }
            val arr = JSONObject(text).getJSONArray("bids")
            List(arr.length()) { fromJson(arr.getJSONObject(it)) }
        } finally {
            conn.disconnect()
        }
    }

    fun fromJson(o: JSONObject) = Bid(
        id = o.getString("id"),
        title = o.getString("title"),
        org = o.optString("org"),
        demand = o.optString("demand"),
        posted = o.optString("posted"),
        closes = o.optString("closes"),
        budget = o.optDouble("budget", 0.0),
        method = o.optString("method"),
        url = o.optString("url"),
    )

    fun toJson(b: Bid): JSONObject = JSONObject()
        .put("id", b.id).put("title", b.title).put("org", b.org).put("demand", b.demand)
        .put("posted", b.posted).put("closes", b.closes).put("budget", b.budget)
        .put("method", b.method).put("url", b.url)

    /** 서버 주소가 없는 디버그 빌드에서 화면을 점검하기 위한 가상 공고 */
    fun sample(keyword: String): List<Bid> {
        val t = LocalDate.now()
        fun bid(n: Int, title: String, org: String, budget: Double, closeIn: Long) = Bid(
            "SAMPLE$n-000", "[샘플] $title", org, org, "${t.minusDays(n.toLong())} 09:00:00",
            "${t.plusDays(closeIn)} 10:00:00", budget, "제한경쟁", "",
        )
        return listOf(
            bid(1, "$keyword 연간 단가계약", "가상교육지원청", 18_500_000.0, 4),
            bid(2, "신학기 $keyword 구매", "예시초등학교", 6_200_000.0, 0),
            bid(3, "$keyword 및 사무용품 납품", "가상군청", 42_000_000.0, 9),
        )
    }
}
