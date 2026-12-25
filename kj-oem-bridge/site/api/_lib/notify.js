// 대표에게 알림 메일. 환경변수가 없으면 아무 일도 하지 않고, 실패해도 접수에는 영향을 주지 않는다.
// 필요한 환경변수: RESEND_API_KEY(발송 서비스 키), NOTIFY_TO(받는 주소), NOTIFY_FROM(보내는 주소, 없으면 시험용 주소)
const line = v => String(v ?? "").replace(/[\r\n]+/g, " ").trim();
export async function notify(title, fields = {}) {
  const key = process.env.RESEND_API_KEY, to = process.env.NOTIFY_TO;
  if (!key || !to) return false;
  try {
    const text = Object.entries(fields).filter(([, v]) => v != null && String(v) !== "").map(([k, v]) => `${k}: ${v}`).join("\n");
    const r = await fetch(process.env.NOTIFY_URL || "https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(3000),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.NOTIFY_FROM || "SCENT BRIDGE <onboarding@resend.dev>", to: [to], subject: line(`[SCENT BRIDGE] ${title}`).slice(0, 150), text }),
    });
    if (!r.ok) console.error("notify", r.status);
    return r.ok;
  } catch (e) { console.error("notify", e?.name || "error"); return false; }
}

// 저장하고 알린다. 저장이 실패하면(저장소 정지 등) 전체 내용을 메일로 보내고, 그 메일이 나갔을 때만 접수로 친다.
export async function saveAndNotify(title, save, brief, full) {
  let it;
  try { it = await save(); }
  catch (e) {
    if (typeof e?.code === "number") throw e; // 입력 오류는 그대로 돌려준다
    console.error("save_failed", e);
    if (await notify("(저장 실패) " + title, full)) return { ok: true, saved: false };
    throw e;
  }
  await notify(title, brief);
  return { ok: true, id: it.id };
}
