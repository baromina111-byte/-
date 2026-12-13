package com.officek3.sellermargin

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
    private val state: SellerState by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        billing = BillingManager(this, listOf(Products.LIFETIME), listOf(Products.MONTHLY))
        state.load(SavedStore(this))
        setContent {
            AppTheme(seed = Color(0xFF0D47A1), seedDark = Color(0xFF90CAF9)) {
                AppShell(
                    title = "셀러마진",
                    billing = billing,
                    tabs = listOf(
                        AppTab("🧮", "마진"),
                        AppTab("📊", "채널비교"),
                        AppTab("🎯", "목표가"),
                        AppTab("📁", "저장"),
                    ),
                    benefits = listOf(
                        "채널별 순이익 한눈에 비교",
                        "목표 마진율로 판매가 역산",
                        "상품 저장 무제한 (무료 ${SellerState.FREE_SAVE_LIMIT}개)",
                        "저장 목록 CSV 내보내기",
                    ),
                ) { tab, premium, openPaywall ->
                    when (tab) {
                        0 -> MarginScreen(state, premium, openPaywall)
                        1 -> CompareScreen(state, premium, openPaywall)
                        2 -> TargetScreen(state, premium, openPaywall)
                        else -> SavedScreen(state, premium, openPaywall)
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
