package com.officek3.bidalert

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import com.officek3.calc.Bid
import com.officek3.calc.addKeyword

sealed interface BidLoad {
    data object Loading : BidLoad
    data class Failed(val message: String) : BidLoad
    data class Loaded(val bids: List<Bid>) : BidLoad
}

class BidState : ViewModel() {
    val keywords = mutableStateListOf<String>()
    val saved = mutableStateListOf<Bid>()
    var keyword by mutableStateOf<String?>(null)
    var kind by mutableStateOf(BidKind.GOODS)
    var days by mutableIntStateOf(FREE_DAYS)
    var retry by mutableIntStateOf(0)
    var alerts by mutableStateOf(false)
    var draft by mutableStateOf("")
    val cache = mutableStateMapOf<String, BidLoad>()

    private var store: BidStore? = null

    fun load(store: BidStore) {
        if (this.store != null) return
        this.store = store
        keywords.addAll(store.keywords)
        saved.addAll(store.saved)
        alerts = store.alertsEnabled
        keyword = keywords.firstOrNull()
    }

    /** 추가됐으면 true */
    fun addDraft(): Boolean {
        val next = addKeyword(keywords, draft.take(MAX_KEYWORD_LENGTH))
        val added = next.size > keywords.size
        if (added) {
            keywords.add(next.last())
            store?.keywords = keywords
            if (keyword == null) keyword = keywords.first()
        }
        draft = ""
        return added
    }

    fun removeKeyword(k: String) {
        keywords.remove(k)
        store?.keywords = keywords
        if (keyword == k) keyword = keywords.firstOrNull()
    }

    fun isSaved(b: Bid) = saved.any { it.id == b.id }

    fun toggleSaved(b: Bid) {
        if (!saved.removeAll { it.id == b.id }) saved.add(0, b)
        store?.saved = saved
    }

    fun setAlertsEnabled(value: Boolean) {
        alerts = value
        store?.alertsEnabled = value
        if (value) store?.primed = false
    }

    companion object {
        const val FREE_KEYWORDS = 2
        const val MAX_KEYWORDS = 20
        const val MAX_KEYWORD_LENGTH = 30
        const val FREE_DAYS = 7
        const val PREMIUM_DAYS = 30
    }
}
