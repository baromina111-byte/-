package com.officek3.calc

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class CalcTest {
    private fun near(expected: Double, actual: Double, tol: Double = 1.0) =
        assertTrue(abs(expected - actual) <= tol, "expected $expected but was $actual")

    @Test fun equalPaymentLoan() {
        val r = calcLoan(100_000_000.0, 4.5, 360, RepayType.EQUAL_PAYMENT)
        near(506_685.0, r.firstPayment)
        near(0.0, r.schedule.last().balance)
        near(r.totalPayment, r.schedule.sumOf { it.payment })
        assertEquals(360, r.schedule.size)
    }

    @Test fun equalPrincipalLoan() {
        val r = calcLoan(120_000_000.0, 6.0, 12, RepayType.EQUAL_PRINCIPAL)
        near(10_600_000.0, r.firstPayment)
        near(3_900_000.0, r.totalInterest)
        near(0.0, r.schedule.last().balance)
    }

    @Test fun bulletLoan() {
        val r = calcLoan(100_000_000.0, 6.0, 24, RepayType.BULLET)
        near(500_000.0, r.firstPayment)
        near(12_000_000.0, r.totalInterest)
        near(100_500_000.0, r.schedule.last().payment)
    }

    @Test fun zeroRateAndInvalidLoan() {
        near(1_000_000.0, calcLoan(12_000_000.0, 0.0, 12, RepayType.EQUAL_PAYMENT).firstPayment)
        assertTrue(calcLoan(0.0, 5.0, 12, RepayType.EQUAL_PAYMENT).schedule.isEmpty())
    }

    @Test fun brokerageSale() {
        near(2_000_000.0, calcBrokerage(DealType.SALE, 500_000_000.0, 0.0, 0.0).fee)
        near(500_000.0, calcBrokerage(DealType.SALE, 100_000_000.0, 0.0, 0.0).fee)
        near(800_000.0, calcBrokerage(DealType.SALE, 190_000_000.0, 0.0, 0.0).fee) // 95만 -> 한도 80만
        near(240_000.0, calcBrokerage(DealType.SALE, 40_000_000.0, 0.0, 0.0).fee)
        near(4_500_000.0, calcBrokerage(DealType.SALE, 900_000_000.0, 0.0, 0.0).fee) // 9억 이상 0.5%
        near(14_000_000.0, calcBrokerage(DealType.SALE, 2_000_000_000.0, 0.0, 0.0).fee)
    }

    @Test fun brokerageLease() {
        near(900_000.0, calcBrokerage(DealType.JEONSE, 0.0, 300_000_000.0, 0.0).fee)
        val m = calcBrokerage(DealType.MONTHLY, 0.0, 10_000_000.0, 500_000.0)
        near(60_000_000.0, m.basis)
        near(240_000.0, m.fee)
        val small = calcBrokerage(DealType.MONTHLY, 0.0, 5_000_000.0, 300_000.0)
        near(26_000_000.0, small.basis) // 3,500만 < 5천만 -> ×70 환산
        near(130_000.0, small.fee)
    }

    @Test fun rentalYield() {
        val r = calcRentalYield(300_000_000.0, 10_000_000.0, 150_000_000.0, 4.0, 20_000_000.0, 1_200_000.0, 100_000.0)
        near(140_000_000.0, r.equity)
        near(7_200_000.0, r.annualNet)
        near(5.142857, r.leveragedPct!!, 0.001)
        near(4.551724, r.unleveragedPct!!, 0.001)
        assertNull(calcRentalYield(100.0, 0.0, 100.0, 4.0, 0.0, 1.0, 0.0).leveragedPct)
    }

    @Test fun flip() {
        val r = calcFlip(200_000_000.0, 6_000_000.0, 80.0, 6.0, 6, 240_000_000.0, 3_000_000.0)
        near(160_000_000.0, r.loan)
        near(46_000_000.0, r.equity)
        near(4_800_000.0, r.interestCost)
        near(26_200_000.0, r.profit)
        near(56.9565, r.roiPct!!, 0.001)
        near(113.913, r.annualizedPct!!, 0.001)
    }

    @Test fun margin() {
        val r = calcMargin(MarginInput(10_000.0, 3_000.0, 10.0, 3_000.0, 500.0))
        near(1_000.0, r.fee)
        near(2_500.0, r.profit)
        near(25.0, r.marginPct!!, 0.001)
        near(400.0, r.breakEvenRoasPct!!, 0.001)
        val withAd = calcMargin(MarginInput(10_000.0, 3_000.0, 10.0, 3_000.0, 500.0, adPerUnit = 300.0, applyVat = true))
        near(200.0, withAd.vat)
        near(2_000.0, withAd.profit)
        assertNull(calcMargin(MarginInput(10_000.0, 9_500.0, 10.0)).breakEvenRoasPct)
    }

    @Test fun targetPriceRoundTrip() {
        near(10_000.0, targetPrice(3_000.0, 3_000.0, 500.0, 0.0, 10.0, 25.0)!!, 0.001)
        assertNull(targetPrice(1_000.0, 0.0, 0.0, 0.0, 60.0, 40.0))
    }

    @Test fun formatting() {
        assertEquals("3억 5,000만원", koreanAmount(350_000_000.0))
        assertEquals("12억원", koreanAmount(1_200_000_000.0))
        assertEquals("9,500원", koreanAmount(9_500.0))
        assertEquals("1,234만 5,678원", koreanAmount(12_345_678.0))
        assertEquals("1만 2,900원", koreanAmount(12_900.0))
        assertEquals(1234567.0, "1,234,567".num())
        assertEquals(0.0, "abc".num())
    }

    @Test fun tradeStatsAndFilter() {
        val t = listOf(
            Trade("공릉 풍림아이원", "공릉동", 84.97, 12, 850_000_000.0, "2026-11-03", 2004),
            Trade("태릉해링턴", "공릉동", 59.9, 7, 700_000_000.0, "2026-11-21", 2021),
            Trade("중계그린", "중계동", 49.5, 3, 500_000_000.0, "2026-11-09", 1990),
        )
        val s = summarize(t)!!
        assertEquals(3, s.count)
        near(683_333_333.0, s.average)
        near(700_000_000.0, s.median)
        near(500_000_000.0, s.min)
        near(850_000_000.0, s.max)
        near(2_050_000_000.0 / ((84.97 + 59.9 + 49.5) / PYEONG), s.averagePerPyeong)
        near(775_000_000.0, summarize(t.take(2))!!.median)
        assertNull(summarize(emptyList()))
        near(850_000_000.0 / (84.97 / PYEONG), t[0].pricePerPyeong)
        assertEquals(1, filterTrades(t, "풍림 아이원").size)
        assertEquals(2, filterTrades(t, "공릉동").size)
        assertEquals(3, filterTrades(t, " ").size)
    }

    @Test fun bidHelpers() {
        val today = java.time.LocalDate.of(2026, 12, 13)
        assertEquals("D-4", deadlineLabel("2026-12-17 10:00:00", today))
        assertEquals("오늘 마감", deadlineLabel("2026-12-13 18:00:00", today))
        assertEquals("마감", deadlineLabel("2026-12-12 10:00:00", today))
        assertEquals("마감일 미정", deadlineLabel("", today))
        assertEquals(19L, daysLeft("2027-01-01 00:00:00", today))
        fun bid(id: String) = Bid(id, "t", "o", "d", "", "", 0.0, "", "")
        assertEquals(listOf("b"), newBids(listOf(bid("a"), bid("b")), setOf("a")).map { it.id })
        assertEquals(listOf("문구"), addKeyword(listOf("문구"), " 문구 "))
        assertEquals(listOf("문구", "A4"), addKeyword(listOf("문구"), "A4"))
        assertEquals(listOf("A4"), addKeyword(listOf("A4"), "a4"))
        assertEquals(emptyList(), addKeyword(emptyList(), "  "))
    }
}
