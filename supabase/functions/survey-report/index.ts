// 설문 결과를 AI 로 분석하는 서버 기능. 관리 화면의 "AI 보고서"에서 부른다.
// 관리 비밀번호는 저장소 함수(admin_report_begin)가 확인하고, 하루 횟수도 거기서 막는다.
// AI 열쇠(ANTHROPIC_API_KEY)는 Supabase 의 비밀 값에만 둔다.
import Anthropic from "npm:@anthropic-ai/sdk@1.20.0";
import { analyze, MAX_MATERIAL, readKey } from "./core.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { ...cors, "Content-Type": "application/json" } });
const fail = (error: string) => json({ ok: false, error });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail("bad_request");
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return fail("bad_request");

    const found = readKey(Deno.env.get("ANTHROPIC_API_KEY"));
    if (body.action === "status") return json({ ok: true, ready: "key" in found, error: "error" in found ? found.error : null });
    if (body.action !== "analyze") return fail("bad_request");
    if ("error" in found) return fail(found.error);

    const { pw, survey_id, material } = body;
    const focus = typeof body.focus === "string" ? body.focus.trim().slice(0, 500) : "";
    if (typeof pw !== "string" || typeof survey_id !== "string" || typeof material !== "string" || !material.trim()) {
      return fail("bad_request");
    }
    if (material.length > MAX_MATERIAL) return fail("too_big");

    const gate = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/admin_report_begin`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: req.headers.get("apikey") ?? "" },
      body: JSON.stringify({ p_pw: pw, p_id: survey_id }),
    });
    if (!gate.ok) {
      console.error("survey-report: gate failed", gate.status);
      return fail("server");
    }
    const allowed = await gate.json();
    if (!allowed.ok) return fail(allowed.error);

    return json(await analyze(new Anthropic({ apiKey: found.key, maxRetries: 1 }), material, focus));
  } catch (e) {
    console.error("survey-report: failed", e instanceof Error ? e.message : e);
    return fail("server");
  }
});
