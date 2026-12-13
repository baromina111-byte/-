package com.officek3.realtycalc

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
    private val state: RealtyState by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        billing = BillingManager(this, listOf(Products.LIFETIME), listOf(Products.MONTHLY))
        setContent {
            AppTheme(seed = Color(0xFF1B5E20), seedDark = Color(0xFF81C784)) {
                AppShell(
                    title = "부자노트",
                    billing = billing,
                    tabs = listOf(
                        AppTab("🏦", "대출"),
                        AppTab("🤝", "중개보수"),
                        AppTab("📈", "임대수익"),
                        AppTab("⚖️", "경매·NPL"),
                    ),
                    benefits = listOf(
                        "임대수익률 계산 (레버리지·월 현금흐름)",
                        "경매·NPL 투자 수익 계산 (연환산 수익률)",
                        "대출 전체 상환 스케줄 (최대 50년)",
                        "앞으로 추가되는 모든 계산기 무료",
                    ),
                ) { tab, premium, openPaywall ->
                    when (tab) {
                        0 -> LoanScreen(state, premium, openPaywall)
                        1 -> BrokerageScreen(state)
                        2 -> YieldScreen(state, premium, openPaywall)
                        else -> FlipScreen(state, premium, openPaywall)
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
