package com.officek3.common

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.officek3.calc.koreanAmount
import com.officek3.calc.num

@Composable
fun AppTheme(seed: Color, seedDark: Color, content: @Composable () -> Unit) {
    val scheme = if (isSystemInDarkTheme()) {
        darkColorScheme(primary = seedDark, secondary = seedDark, tertiary = seedDark)
    } else {
        lightColorScheme(primary = seed, secondary = seed, tertiary = seed)
    }
    MaterialTheme(colorScheme = scheme, content = content)
}

/** 숫자 입력칸. 금액(원)일 때는 아래에 "3억 5,000만원" 형태로 읽기 쉽게 보여준다. */
@Composable
fun NumberField(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    suffix: String = "원",
) {
    val isMoney = suffix == "원"
    OutlinedTextField(
        value = value,
        onValueChange = { raw ->
            val cleaned = raw.filter { it.isDigit() || (!isMoney && it == '.') }
            if (cleaned.length <= 15 && cleaned.count { it == '.' } <= 1) onChange(cleaned)
        },
        label = { Text(label) },
        suffix = { Text(suffix) },
        supportingText = if (isMoney && value.num() >= 10_000) {
            { Text(koreanAmount(value.num())) }
        } else null,
        keyboardOptions = KeyboardOptions(keyboardType = if (isMoney) KeyboardType.Number else KeyboardType.Decimal),
        singleLine = true,
        modifier = modifier.fillMaxWidth(),
    )
}

@Composable
fun <T> ChipRow(options: List<T>, selected: T?, label: (T) -> String, onSelect: (T) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        options.forEach { option ->
            FilterChip(
                selected = option == selected,
                onClick = { onSelect(option) },
                label = { Text(label(option)) },
            )
        }
    }
}

@Composable
fun ResultCard(
    title: String,
    rows: List<Pair<String, String>>,
    headline: Pair<String, String>? = null,
    note: String? = null,
) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            if (headline != null) {
                Text(headline.first, style = MaterialTheme.typography.labelLarge)
                Text(
                    headline.second,
                    style = MaterialTheme.typography.headlineMedium,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.primary,
                )
            }
            rows.forEach { (k, v) ->
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(k, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(v, fontWeight = FontWeight.Medium)
                }
            }
            if (note != null) {
                Text(
                    note,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

/** 무료 사용자에게 결과 대신 보여주는 잠금 카드 */
@Composable
fun LockedCard(title: String, description: String, onUnlock: () -> Unit) {
    OutlinedCard(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("🔒 $title", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            Text(description, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Button(onClick = onUnlock, modifier = Modifier.fillMaxWidth()) {
                Text("프리미엄으로 결과 보기")
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PaywallSheet(billing: BillingManager, benefits: List<String>, onDismiss: () -> Unit) {
    val offers by billing.offers.collectAsState()
    val premium by billing.isPremium.collectAsState()
    val activity = LocalContext.current.findActivity()

    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("프리미엄", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            benefits.forEach { Text("✓  $it") }

            if (premium) {
                Text(
                    "프리미엄 이용 중입니다.",
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.primary,
                )
            } else if (offers.isEmpty()) {
                Text(
                    "스토어에서 상품 정보를 불러오는 중입니다. 네트워크와 Play 스토어 로그인 상태를 확인해 주세요.",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            } else {
                offers.forEach { offer ->
                    Button(
                        onClick = { activity?.let { billing.purchase(it, offer) } },
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(
                            if (offer.isSubscription) "월 구독  ${offer.price} / 월"
                            else "평생 이용권  ${offer.price} (한 번 결제)"
                        )
                    }
                }
                Text(
                    "구독은 해지 전까지 매월 자동 갱신되며, Play 스토어 > 결제 및 정기 결제에서 언제든 해지할 수 있습니다.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            OutlinedButton(onClick = { billing.restore() }, modifier = Modifier.fillMaxWidth()) {
                Text("구매 복원")
            }
            if (billing.isDebuggable) {
                TextButton(onClick = { billing.debugSetPremium(!premium) }) {
                    Text(if (premium) "디버그: 프리미엄 끄기" else "디버그: 프리미엄 켜기")
                }
            }
        }
    }
}

fun Context.findActivity(): Activity? {
    var ctx: Context? = this
    while (ctx is ContextWrapper) {
        if (ctx is Activity) return ctx
        ctx = ctx.baseContext
    }
    return null
}
