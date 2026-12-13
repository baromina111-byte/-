package com.officek3.bidalert

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.officek3.calc.Bid
import com.officek3.calc.newBids
import com.officek3.common.BillingManager
import java.util.concurrent.TimeUnit

/** 등록한 키워드의 새 입찰공고를 주기적으로 확인해 알림을 보낸다(프리미엄). */
class BidCheckWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val store = BidStore(applicationContext)
        if (!BidApi.isConfigured || !store.alertsEnabled || !BillingManager.cachedPremium(applicationContext)) {
            return Result.success()
        }
        val found = LinkedHashMap<String, Bid>()
        try {
            for (keyword in store.keywords) {
                for (kind in listOf(BidKind.GOODS, BidKind.SERVICE)) {
                    BidApi.bids(keyword, kind, ALERT_DAYS).forEach { found[it.id] = it }
                }
            }
        } catch (e: Exception) {
            return if (runAttemptCount < 3) Result.retry() else Result.success()
        }
        val seen = store.seenIds
        val fresh = newBids(found.values.toList(), seen)
        store.seenIds = seen + fresh.map { it.id }
        if (store.primed && fresh.isNotEmpty()) notify(applicationContext, fresh)
        store.primed = true
        return Result.success()
    }

    companion object {
        private const val WORK_NAME = "bid-check"
        private const val CHANNEL = "new-bids"
        private const val ALERT_DAYS = 2
        private const val INTERVAL_HOURS = 3L

        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<BidCheckWorker>(INTERVAL_HOURS, TimeUnit.HOURS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.UPDATE, request)
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME)
        }

        fun canNotify(context: Context): Boolean =
            Build.VERSION.SDK_INT < 33 ||
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

        fun notify(context: Context, fresh: List<Bid>) {
            if (!canNotify(context)) return
            val manager = context.getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL, "새 입찰공고", NotificationManager.IMPORTANCE_DEFAULT)
            )
            val open = PendingIntent.getActivity(
                context, 0,
                Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val first = fresh.first()
            val notification = android.app.Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle("새 입찰공고 ${fresh.size}건")
                .setContentText(if (fresh.size == 1) first.title else "${first.title} 외 ${fresh.size - 1}건")
                .setContentIntent(open)
                .setAutoCancel(true)
                .build()
            manager.notify(1, notification)
        }
    }
}
