package com.officek3.realtycalc

import com.officek3.calc.Trade
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** 실거래가 중계 서버(android-apps/backend) 호출 */
object TradeApi {
    val baseUrl: String = BuildConfig.API_BASE_URL.trimEnd('/')
    val isConfigured: Boolean get() = baseUrl.isNotEmpty()

    suspend fun trades(lawd: String, ym: String): List<Trade> = withContext(Dispatchers.IO) {
        val conn = URL("$baseUrl/apt/trades?lawd=$lawd&ym=$ym").openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = 10_000
            conn.readTimeout = 20_000
            val ok = conn.responseCode in 200..299
            val text = (if (ok) conn.inputStream else conn.errorStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (!ok) {
                val message = runCatching { JSONObject(text).getString("error") }.getOrNull()
                throw IllegalStateException(message ?: "서버 오류 (${conn.responseCode})")
            }
            parse(text)
        } finally {
            conn.disconnect()
        }
    }

    fun parse(text: String): List<Trade> {
        val arr = JSONObject(text).getJSONArray("trades")
        return List(arr.length()) { i ->
            val o = arr.getJSONObject(i)
            Trade(
                apt = o.getString("apt"),
                dong = o.optString("dong"),
                area = o.getDouble("area"),
                floor = o.optInt("floor"),
                price = o.getDouble("price"),
                date = o.getString("date"),
                buildYear = o.optInt("buildYear"),
            )
        }
    }

    /** 서버 주소가 없는 디버그 빌드에서 화면을 점검하기 위한 가상 데이터 */
    fun sample(ym: String): List<Trade> {
        val d = "${ym.take(4)}-${ym.drop(4)}"
        return listOf(
            Trade("샘플 한빛아파트", "가상동", 84.97, 12, 850_000_000.0, "$d-21", 2004),
            Trade("샘플 푸른마을", "가상동", 59.92, 7, 698_000_000.0, "$d-18", 2019),
            Trade("샘플 한빛아파트", "가상동", 59.88, 3, 640_000_000.0, "$d-12", 2004),
            Trade("샘플 그린타운", "예시동", 49.5, 9, 495_000_000.0, "$d-09", 1992),
            Trade("샘플 센트럴", "예시동", 114.6, 21, 1_320_000_000.0, "$d-03", 2021),
        )
    }
}
