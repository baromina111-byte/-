package com.officek3.realtycalc

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import com.officek3.calc.DealType
import com.officek3.calc.RepayType
import com.officek3.calc.Trade

/** 탭을 오가거나 화면을 돌려도 입력값이 유지되도록 한 곳에 모아 둔다. */
class RealtyState : ViewModel() {
    // 대출
    var loanAmount by mutableStateOf("300000000")
    var loanRate by mutableStateOf("4.5")
    var loanYears by mutableStateOf("30")
    var repayType by mutableStateOf(RepayType.EQUAL_PAYMENT)

    // 중개보수
    var dealType by mutableStateOf(DealType.SALE)
    var dealPrice by mutableStateOf("500000000")
    var dealDeposit by mutableStateOf("")
    var dealMonthly by mutableStateOf("")

    // 임대수익
    var yPrice by mutableStateOf("")
    var yCost by mutableStateOf("")
    var yLoan by mutableStateOf("")
    var yRate by mutableStateOf("4.5")
    var yDeposit by mutableStateOf("")
    var yRent by mutableStateOf("")
    var yExpense by mutableStateOf("")

    // 경매·NPL
    var fBuy by mutableStateOf("")
    var fBuyCost by mutableStateOf("")
    var fLoanRatio by mutableStateOf("80")
    var fLoanRate by mutableStateOf("6.0")
    var fMonths by mutableStateOf("6")
    var fExit by mutableStateOf("")
    var fExitCost by mutableStateOf("")

    // 실거래가
    var province by mutableStateOf(provinces.first())
    var region by mutableStateOf(provinces.first().regions.first { it.name == "노원구" })
    var tradeYm by mutableStateOf("")
    var tradeQuery by mutableStateOf("")
    var tradeRetry by mutableIntStateOf(0)
    val tradeCache = mutableStateMapOf<String, TradeLoad>()
    var appliedTrade by mutableStateOf<Trade?>(null)

    /** 고른 거래가를 다른 계산기 탭의 입력값으로 넣는다. */
    fun applyTrade(t: Trade) {
        val price = t.price.toLong()
        dealType = DealType.SALE
        dealPrice = price.toString()
        yPrice = price.toString()
        loanAmount = (price * 7 / 10).toString()
        appliedTrade = t
    }
}
