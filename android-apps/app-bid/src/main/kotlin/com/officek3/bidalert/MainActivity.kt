package com.officek3.bidalert

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.ui.graphics.Color
import com.officek3.common.AppShell
import com.officek3.common.AppTab
import com.officek3.common.AppTheme
import com.officek3.common.BillingManager

/** Play Console > 수익 창출 에서 아래 ID 그대로 상품을 만든다. */
object Products {
    const val LIFETIME = "premium_lifetime"
    const val MONTHLY = "premium_monthly"
}

class MainActivity : ComponentActivity() {
    private lateinit var billing: BillingManager
    private val state: BidState by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        billing = BillingManager(this, listOf(Products.LIFETIME), listOf(Products.MONTHLY))
        state.load(BidStore(this))
        setContent {
            AppTheme(seed = Color(0xFF4A148C), seedDark = Color(0xFFCE93D8)) {
                AppShell(
                    title = "입찰알리미",
                    billing = billing,
                    tabs = listOf(AppTab("📋", "공고"), AppTab("🔑", "키워드"), AppTab("⭐", "관심")),
                    benefits = listOf(
                        "새 공고 알림 (약 3시간마다 자동 확인)",
                        "키워드 ${BidState.MAX_KEYWORDS}개 등록 (무료 ${BidState.FREE_KEYWORDS}개)",
                        "최근 ${BidState.PREMIUM_DAYS}일 공고 조회 (무료 ${BidState.FREE_DAYS}일)",
                    ),
                ) { tab, premium, openPaywall ->
                    when (tab) {
                        0 -> FeedScreen(state, premium, openPaywall)
                        1 -> KeywordScreen(state, premium, openPaywall)
                        else -> SavedScreen(state)
                    }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        billing.start()
    }

    override fun onDestroy() {
        billing.end()
        super.onDestroy()
    }
}
