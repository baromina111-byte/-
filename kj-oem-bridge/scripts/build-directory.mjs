#!/usr/bin/env node
// data/manufacturers.csv → site/data.js (공개용: 회사명·연락처는 넣지 않는다)
//   node scripts/build-directory.mjs                       만들기
//   node scripts/build-directory.mjs --check <사이트 주소>  실서버 공개 목록과 번호·내용이 같은지 본다 (읽기 1회)
// 분류 규칙은 site/api/_lib/anon.js 하나만 쓴다. 번호는 CSV의 id 열이 정하고, 한 번 붙은 번호는 바꾸지 않는다.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { anon, parseCsv, tagList } from "../site/api/_lib/anon.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const rows = parseCsv(fs.readFileSync(path.join(root, "data/manufacturers.csv"), "utf8"));
const ids = rows.map(r => (r.id || "").trim());
const bad = ids.flatMap((x, i) => (/^M-\d{2,}$/.test(x) ? [] : [i + 2])), dup = [...new Set(ids.filter((x, i) => ids.indexOf(x) !== i))];
if (bad.length || dup.length) { console.error(`id 열을 확인하세요. 비었거나 잘못된 줄: ${bad} / 겹치는 번호: ${dup}`); process.exit(1); }
const makers = rows.filter(r => r["숨김"] !== "Y").map(anon);
fs.writeFileSync(path.join(root, "site/data.js"), `window.SB_TAGS=${JSON.stringify(tagList())};\nwindow.SB_MAKERS=${JSON.stringify(makers)};\n`);
const n = f => makers.filter(f).length, wear = t => t === "socks" || t === "apparel";
console.log(`공장 ${makers.length} / 공장등록 확인 ${n(m => m.registered)} / 최소 수량 공개 ${n(m => m.moq)} (${makers.map(m => m.moq).filter(Boolean).sort((a, b) => a - b)}) / 일본 거래 기재 ${n(m => m.japan)} / 해외 거래 기재 ${n(m => m.export)}`);
console.log(`향·화장품 ${n(m => m.tags.some(t => !wear(t)))} / 양말 ${n(m => m.tags.includes("socks"))} / 의류 ${n(m => m.tags.includes("apparel"))} / 품목 없음 ${makers.filter(m => !m.tags.length).map(m => m.id).join(",") || "없음"}`);

const i = process.argv.indexOf("--check");
if (i > 0) {
  const live = Object.fromEntries((await (await fetch(process.argv[i + 1].replace(/\/$/, "") + "/api/public/makers")).json()).makers.map(m => [m.id, m]));
  const mine = Object.fromEntries(makers.map(m => [m.id, m]));
  const diff = [...new Set([...Object.keys(live), ...Object.keys(mine)])].filter(k => JSON.stringify(live[k]) !== JSON.stringify(mine[k])).sort();
  // 이쪽 확인일이 더 늦으면 화면은 이쪽 내용을 보여 준다(SB.makers). 관리자 화면에서 CSV를 가져오면 저장소도 같아진다.
  const behind = diff.filter(k => live[k] && mine[k]?.checked > live[k].checked);
  // 관리자 화면에서 고친 공장(저쪽 확인일이 늦음)과 직접 넣은 공장(M-101부터)은 달라도 된다.
  const byAdmin = diff.filter(k => (mine[k] ? live[k]?.checked > mine[k].checked : Number(k.slice(2)) > 100)), wrong = diff.filter(k => !behind.includes(k) && !byAdmin.includes(k));
  if (byAdmin.length) console.log(`관리자 화면에서 고치거나 넣은 번호 ${byAdmin.length}개: ${byAdmin.join(", ")}`);
  if (behind.length) console.log(`저장소가 예전 내용인 번호 ${behind.length}개: ${behind.join(", ")} → 관리자 화면에서 data/manufacturers.csv를 '합치기'로 가져오세요`);
  if (wrong.length) { console.error(`실서버와 다른 번호 ${wrong.length}개: ${wrong.join(", ")}`); process.exit(1); }
  console.log(`실서버와 번호·내용이 맞습니다: ${makers.length}곳`);
}
