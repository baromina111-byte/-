package com.officek3.bidalert

import android.content.Context
import com.officek3.calc.Bid
import org.json.JSONArray

/** 키워드·관심 공고·알림 설정을 기기 안에만 보관한다. */
class BidStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("bid_store", Context.MODE_PRIVATE)

    var keywords: List<String>
        get() = runCatching {
            val arr = JSONArray(prefs.getString("keywords", "[]"))
            List(arr.length()) { arr.getString(it) }
        }.getOrDefault(emptyList())
        set(value) = prefs.edit().putString("keywords", JSONArray(value).toString()).apply()

    var saved: List<Bid>
        get() = runCatching {
            val arr = JSONArray(prefs.getString("saved", "[]"))
            List(arr.length()) { BidApi.fromJson(arr.getJSONObject(it)) }
        }.getOrDefault(emptyList())
        set(value) {
            val arr = JSONArray()
            value.forEach { arr.put(BidApi.toJson(it)) }
            prefs.edit().putString("saved", arr.toString()).apply()
        }

    var alertsEnabled: Boolean
        get() = prefs.getBoolean("alerts", false)
        set(value) = prefs.edit().putBoolean("alerts", value).apply()

    /** 알림을 이미 보냈거나 처음 훑을 때 본 공고 ID (최근 것만 유지) */
    var seenIds: Set<String>
        get() = prefs.getStringSet("seen", emptySet()).orEmpty()
        set(value) = prefs.edit().putStringSet("seen", value.toList().takeLast(MAX_SEEN).toSet()).apply()

    /** 알림을 처음 켠 뒤 첫 확인에서는 기존 공고를 '본 것'으로만 표시한다. */
    var primed: Boolean
        get() = prefs.getBoolean("primed", false)
        set(value) = prefs.edit().putBoolean("primed", value).apply()

    private companion object {
        const val MAX_SEEN = 1000
    }
}
