/* eslint-disable @typescript-eslint/no-explicit-any */
import { getSupabaseServer } from "@/lib/supabase-server";
import { alertTokenUsage } from "@/lib/pipeline-alert";

// Classification runs on the larger model; every other step uses the small one.
export const CLASSIFY_MODEL = "gpt-6.1-sol";
export const SMALL_MODEL = "gpt-5.6-terra";

// Daily token levels (UTC days) at which the site admin is emailed.
const ALERT_AT = { large: 800_000, small: 8_000_000 };

export type ChatResult = { ok: boolean; status: number; json: any };

/**
 * Call the chat completions API and record the tokens used.
 */
export async function chatCompletion(
  step: string,
  model: string,
  body: Record<string, unknown>,
  signal?: AbortSignal
): Promise<ChatResult> {
  const resp = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify({ model, ...body }),
    signal,
  });
  const json = await resp.json().catch(() => null);

  const tokens = Number(json?.usage?.total_tokens) || 0;
  if (tokens > 0) {
    try {
      const supabase = getSupabaseServer();
      const { error } = await supabase.rpc("record_ai_usage", { p_step: step, p_model: model, p_tokens: tokens });
      if (error) console.warn("openai:usage_write_failed", error.message);

      const day = new Date().toISOString().slice(0, 10);
      const { data } = await supabase.from("ai_usage").select("tokens").eq("day", day).eq("model", model);
      const used = (data || []).reduce((sum, row) => sum + (Number(row.tokens) || 0), 0);
      const alertAt = model === CLASSIFY_MODEL ? ALERT_AT.large : ALERT_AT.small;
      if (used >= alertAt) await alertTokenUsage({ model, used, alertAt });
    } catch (e) {
      console.warn("openai:usage_write_failed", String(e));
    }
  }
  return { ok: resp.ok, status: resp.status, json };
}
