package com.officek3.realtycalc

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.Composable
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
                // 실거래가 탭은 서버 주소가 설정됐거나 디버그 빌드일 때만 보인다.
                val showTrades = TradeApi.isConfigured || billing.isDebuggable
                val screens = buildList<Pair<AppTab, @Composable (Boolean, () -> Unit) -> Unit>> {
                    if (showTrades) add(AppTab("🏢", "실거래가") to { premium, paywall -> TradeScreen(state, premium, paywall) })
                    add(AppTab("🏦", "대출") to { premium, paywall -> LoanScreen(state, premium, paywall) })
                    add(AppTab("🤝", "중개보수") to { _, _ -> BrokerageScreen(state) })
                    add(AppTab("📈", "임대수익") to { premium, paywall -> YieldScreen(state, premium, paywall) })
                    add(AppTab("⚖️", "경매·NPL") to { premium, paywall -> FlipScreen(state, premium, paywall) })
                }
                AppShell(
                    title = "부자노트",
                    billing = billing,
                    tabs = screens.map { it.first },
                    benefits = listOfNotNull(
                        if (showTrades) "실거래가 지난 ${PREMIUM_MONTHS}개월 조회 + 거래 요약 (평균·중위·3.3㎡당)" else null,
                        "임대수익률 계산 (레버리지·월 현금흐름)",
                        "경매·NPL 투자 수익 계산 (연환산 수익률)",
                        "대출 전체 상환 스케줄 (최대 50년)",
                        "앞으로 추가되는 모든 계산기 무료",
                    ),
                ) { tab, premium, openPaywall ->
                    screens[tab].second(premium, openPaywall)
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
