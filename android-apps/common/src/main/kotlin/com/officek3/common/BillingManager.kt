package com.officek3.common

import android.app.Activity
import android.content.Context
import android.content.pm.ApplicationInfo
import com.android.billingclient.api.AcknowledgePurchaseParams
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClient.BillingResponseCode
import com.android.billingclient.api.BillingClient.ProductType
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update

/** 스토어에서 받아온 판매 상품 한 개 */
class Offer internal constructor(
    val productId: String,
    val title: String,
    val price: String,
    val isSubscription: Boolean,
    internal val details: ProductDetails,
    internal val offerToken: String?,
)

/**
 * Google Play 결제 래퍼.
 * - 평생 이용권(일회성 상품)과 구독 상품 중 하나라도 보유하면 isPremium = true
 * - 권한은 기기에 캐시해 오프라인에서도 유지하고, 스토어에 연결될 때마다 다시 확인한다.
 */
class BillingManager(
    context: Context,
    private val inappIds: List<String>,
    private val subsIds: List<String>,
) : PurchasesUpdatedListener {

    private val app = context.applicationContext
    private val prefs = app.getSharedPreferences("entitlement", Context.MODE_PRIVATE)

    val isDebuggable: Boolean = (app.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

    private val _isPremium = MutableStateFlow(prefs.getBoolean(KEY_PREMIUM, false))
    val isPremium: StateFlow<Boolean> = _isPremium

    private val _offers = MutableStateFlow<List<Offer>>(emptyList())
    val offers: StateFlow<List<Offer>> = _offers

    private val _message = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = _message

    private val client: BillingClient = BillingClient.newBuilder(app)
        .setListener(this)
        .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
        .enableAutoServiceReconnection()
        .build()

    private val lock = Any()
    private var ownedInapp: Boolean? = null
    private var ownedSubs: Boolean? = null

    fun start() {
        if (client.isReady) {
            refreshPurchases()
            if (_offers.value.isEmpty()) queryOffers()
            return
        }
        client.startConnection(object : BillingClientStateListener {
            override fun onBillingSetupFinished(result: BillingResult) {
                if (result.responseCode == BillingResponseCode.OK) {
                    queryOffers()
                    refreshPurchases()
                }
            }

            override fun onBillingServiceDisconnected() = Unit
        })
    }

    fun end() {
        client.endConnection()
    }

    fun clearMessage() {
        _message.value = null
    }

    fun purchase(activity: Activity, offer: Offer) {
        val product = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(offer.details)
        offer.offerToken?.let { product.setOfferToken(it) }
        val params = BillingFlowParams.newBuilder()
            .setProductDetailsParamsList(listOf(product.build()))
            .build()
        val result = client.launchBillingFlow(activity, params)
        if (result.responseCode != BillingResponseCode.OK) {
            _message.value = "결제를 시작할 수 없습니다. 잠시 후 다시 시도해 주세요."
        }
    }

    /** 구매 복원: 스토어의 보유 내역을 다시 조회한다. */
    fun restore() {
        if (!client.isReady) {
            _message.value = "Play 스토어에 연결할 수 없습니다."
            start()
            return
        }
        refreshPurchases(announce = true)
    }

    /** 디버그 빌드 전용: 결제 없이 프리미엄 화면을 점검한다. */
    fun debugSetPremium(value: Boolean) {
        if (isDebuggable) setPremium(value)
    }

    override fun onPurchasesUpdated(result: BillingResult, purchases: MutableList<Purchase>?) {
        when (result.responseCode) {
            BillingResponseCode.OK -> {
                val list = purchases.orEmpty()
                acknowledgeAll(list)
                if (list.any { it.isEntitling() }) {
                    setPremium(true)
                    _message.value = "프리미엄이 활성화되었습니다. 감사합니다!"
                } else if (list.any { it.purchaseState == Purchase.PurchaseState.PENDING }) {
                    _message.value = "결제 승인 대기 중입니다. 승인되면 자동으로 활성화됩니다."
                }
            }
            BillingResponseCode.ITEM_ALREADY_OWNED -> refreshPurchases(announce = true)
            BillingResponseCode.USER_CANCELED -> Unit
            else -> _message.value = "결제가 완료되지 않았습니다. (${result.responseCode})"
        }
    }

    private fun queryOffers() {
        queryOffers(ProductType.INAPP, inappIds)
        queryOffers(ProductType.SUBS, subsIds)
    }

    private fun queryOffers(type: String, ids: List<String>) {
        if (ids.isEmpty()) return
        val products = ids.map {
            QueryProductDetailsParams.Product.newBuilder().setProductId(it).setProductType(type).build()
        }
        val params = QueryProductDetailsParams.newBuilder().setProductList(products).build()
        client.queryProductDetailsAsync(params) { result, response ->
            if (result.responseCode != BillingResponseCode.OK) return@queryProductDetailsAsync
            val isSubs = type == ProductType.SUBS
            val found = response.productDetailsList.mapNotNull { it.toOffer(isSubs) }
            _offers.update { old ->
                (old.filter { it.isSubscription != isSubs } + found).sortedBy { it.isSubscription }
            }
        }
    }

    private fun ProductDetails.toOffer(isSubs: Boolean): Offer? {
        if (!isSubs) {
            val one = oneTimePurchaseOfferDetails ?: return null
            return Offer(productId, name, one.formattedPrice, false, this, null)
        }
        val plan = subscriptionOfferDetails?.firstOrNull() ?: return null
        // 마지막 구간이 정상(반복) 가격이다. 앞 구간은 무료 체험·할인.
        val price = plan.pricingPhases.pricingPhaseList.lastOrNull()?.formattedPrice ?: return null
        return Offer(productId, name, price, true, this, plan.offerToken)
    }

    private fun refreshPurchases(announce: Boolean = false) {
        synchronized(lock) {
            ownedInapp = null
            ownedSubs = null
        }
        queryOwned(ProductType.INAPP, announce)
        queryOwned(ProductType.SUBS, announce)
    }

    private fun queryOwned(type: String, announce: Boolean) {
        val params = QueryPurchasesParams.newBuilder().setProductType(type).build()
        client.queryPurchasesAsync(params) { result, purchases ->
            // 조회 실패(오프라인 등) 시에는 캐시된 권한을 그대로 둔다.
            if (result.responseCode != BillingResponseCode.OK) return@queryPurchasesAsync
            acknowledgeAll(purchases)
            val owned = purchases.any { it.isEntitling() }
            val total = synchronized(lock) {
                if (type == ProductType.INAPP) ownedInapp = owned else ownedSubs = owned
                val a = ownedInapp
                val b = ownedSubs
                if (a == null || b == null) null else a || b
            } ?: return@queryPurchasesAsync
            setPremium(total)
            if (announce) {
                _message.value = if (total) "구매 내역을 복원했습니다." else "복원할 구매 내역이 없습니다."
            }
        }
    }

    private fun Purchase.isEntitling(): Boolean =
        purchaseState == Purchase.PurchaseState.PURCHASED &&
            products.any { it in inappIds || it in subsIds }

    private fun acknowledgeAll(purchases: List<Purchase>) {
        purchases
            .filter { it.purchaseState == Purchase.PurchaseState.PURCHASED && !it.isAcknowledged }
            .forEach { purchase ->
                val params = AcknowledgePurchaseParams.newBuilder()
                    .setPurchaseToken(purchase.purchaseToken)
                    .build()
                client.acknowledgePurchase(params) { }
            }
    }

    private fun setPremium(value: Boolean) {
        prefs.edit().putBoolean(KEY_PREMIUM, value).apply()
        _isPremium.value = value
    }

    companion object {
        private const val KEY_PREMIUM = "premium"

        /** 화면 없이(백그라운드 작업 등) 마지막으로 확인된 프리미엄 여부를 읽는다. */
        fun cachedPremium(context: Context): Boolean =
            context.applicationContext.getSharedPreferences("entitlement", Context.MODE_PRIVATE).getBoolean(KEY_PREMIUM, false)
    }
}
