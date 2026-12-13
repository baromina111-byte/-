package com.officek3.sellermargin

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import com.officek3.calc.MarginInput
import com.officek3.calc.defaultChannels
import com.officek3.calc.num
import org.json.JSONArray
import org.json.JSONObject

data class SavedItem(
    val name: String,
    val channel: String,
    val price: Double,
    val cost: Double,
    val feePct: Double,
    val shipping: Double,
    val packaging: Double,
    val ad: Double,
    val vat: Boolean,
) {
    fun toInput() = MarginInput(price, cost, feePct, shipping, packaging, ad, vat)
}

/** 저장 목록을 기기 안(SharedPreferences)에만 보관한다. 서버 전송 없음. */
class SavedStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("saved_items", Context.MODE_PRIVATE)

    fun read(): List<SavedItem> = runCatching {
        val arr = JSONArray(prefs.getString(KEY, "[]"))
        List(arr.length()) { i ->
            val o = arr.getJSONObject(i)
            SavedItem(
                o.getString("name"), o.getString("channel"), o.getDouble("price"), o.getDouble("cost"),
                o.getDouble("feePct"), o.getDouble("shipping"), o.getDouble("packaging"),
                o.getDouble("ad"), o.getBoolean("vat"),
            )
        }
    }.getOrDefault(emptyList())

    fun write(items: List<SavedItem>) {
        val arr = JSONArray()
        items.forEach {
            arr.put(
                JSONObject()
                    .put("name", it.name).put("channel", it.channel).put("price", it.price)
                    .put("cost", it.cost).put("feePct", it.feePct).put("shipping", it.shipping)
                    .put("packaging", it.packaging).put("ad", it.ad).put("vat", it.vat)
            )
        }
        prefs.edit().putString(KEY, arr.toString()).apply()
    }

    private companion object {
        const val KEY = "items"
    }
}

class SellerState : ViewModel() {
    var channel by mutableStateOf(defaultChannels.first().name)
    var price by mutableStateOf("")
    var cost by mutableStateOf("")
    var feePct by mutableStateOf(defaultChannels.first().feePct.toString())
    var shipping by mutableStateOf("3000")
    var packaging by mutableStateOf("")
    var ad by mutableStateOf("")
    var vat by mutableStateOf(false)
    var targetMargin by mutableStateOf("30")

    val saved = mutableStateListOf<SavedItem>()
    private var store: SavedStore? = null

    fun load(store: SavedStore) {
        if (this.store != null) return
        this.store = store
        saved.addAll(store.read())
    }

    fun input(fee: Double = feePct.num()) =
        MarginInput(price.num(), cost.num(), fee, shipping.num(), packaging.num(), ad.num(), vat)

    fun save(name: String) {
        saved.add(
            0,
            SavedItem(name, channel, price.num(), cost.num(), feePct.num(), shipping.num(), packaging.num(), ad.num(), vat),
        )
        store?.write(saved)
    }

    fun delete(item: SavedItem) {
        saved.remove(item)
        store?.write(saved)
    }

    fun apply(item: SavedItem) {
        fun f(v: Double) = if (v == 0.0) "" else if (v % 1.0 == 0.0) v.toLong().toString() else v.toString()
        channel = item.channel
        price = f(item.price)
        cost = f(item.cost)
        feePct = item.feePct.toString()
        shipping = f(item.shipping)
        packaging = f(item.packaging)
        ad = f(item.ad)
        vat = item.vat
    }

    companion object {
        const val FREE_SAVE_LIMIT = 3
    }
}
