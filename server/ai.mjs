// AI writing helper for stylists: bio, weddings text, one-line intro, service descriptions and Instagram captions.
// Off unless ANTHROPIC_API_KEY is set. Uses Claude's smallest model (well under 0.1p a use).
// Three limits keep the cost fixed: AI_USES_PER_STYLIST a month each (default 30), AI_USES_TOTAL a month for everyone
// together (default 5000, about £2), and the prepaid credit on the Anthropic account itself (no auto top-up).
import Anthropic from "@anthropic-ai/sdk";

const MODEL = "claude-haiku-5-5";
const { ANTHROPIC_API_KEY = "" } = process.env;
const PER_STYLIST = Math.max(0, Number(process.env.AI_USES_PER_STYLIST ?? 30));
const TOTAL = Math.max(0, Number(process.env.AI_USES_TOTAL ?? 5000));
const client = ANTHROPIC_API_KEY ? new Anthropic({ apiKey: ANTHROPIC_API_KEY, maxRetries: 1, timeout: 30_000 }) : null;

export const aiOn = () => Boolean(client);

const SYSTEM = `You write short marketing text for independent UK hairdressers' booking pages.
Rules:
- British English spelling. Warm, confident, natural, like the stylist talking. No clichés like "look no further" or "unleash".
- Use only facts given to you. Never invent qualifications, awards, years of experience, prices, products or locations.
- No emojis or hashtags unless asked. No quotation marks around the answer. No headings or markdown.
- Reply with the text only, nothing before or after it.`;

const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, n);
const modeText = m => m === "mobile" ? "mobile: travels to clients' homes" : m === "both" ? "works from a salon and also visits clients at home" : "works from a salon";

function facts(st, services) {
  const cats = [...new Set(services.map(s => s.category))].slice(0, 12).join(", ");
  const names = services.slice(0, 40).map(s => s.name).join("; ");
  return [`Business name: ${clean(st.business_name, 80)}`, `Stylist's first name: ${clean(st.stylist_name, 40)}`,
    st.area && `Area: ${clean(st.area, 80)}`, `How they work: ${modeText(st.visit_mode)}`,
    st.instagram && `Instagram: ${clean(st.instagram, 40)}`, cats && `Service categories: ${cats}`, names && `Services: ${names}`,
    services.some(s => s.wedding) && "Also does wedding and occasion hair on location"].filter(Boolean).join("\n");
}

const TASKS = {
  bio: { max: 700, ask: (b) => `Write the "About me" text for the stylist's page, in the first person as the stylist. Two short paragraphs separated by a blank line, 60 to 100 words in total.${b.current ? `\nTheir current text, to improve and keep the facts of:\n${clean(b.current, 1500)}` : ""}` },
  wedding: { max: 500, ask: (b) => `Write the short weddings section for the stylist's page, in the first person. 35 to 60 words. Mention trials and that bookings for the day are by request.${b.current ? `\nTheir current text, to improve:\n${clean(b.current, 800)}` : ""}` },
  tagline: { max: 160, ask: (b) => `Write a one-line intro for the top of the booking page, at most 12 words, no full stop at the end.${b.current ? ` Current one: ${clean(b.current, 200)}` : ""}` },
  caption: { max: 900, ask: (b) => `Write an Instagram caption inviting followers to book online through the link in bio. 40 to 80 words. Friendly, may use up to 3 emojis, end with 5 to 8 relevant hashtags on their own line (include the area if there is one).${b.topic ? `\nWhat this post is about: ${clean(b.topic, 300)}` : ""}` },
  services: { max: 4000, ask: () => `Write a short description for each service below, one sentence of 8 to 20 words, saying what the client gets. Don't repeat the price or the service name word for word. Return JSON.` }
};

const SERVICES_SCHEMA = {
  type: "object", additionalProperties: false, required: ["items"],
  properties: { items: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "description"],
    properties: { id: { type: "string" }, description: { type: "string" } } } } }
};

// body: { kind, current?, notes?, topic?, services?: [{id,name,category,mins}] }
export async function aiWrite(admin, st, body) {
  if (!client) return { error: "AI writing isn't switched on yet.", off: true };
  const task = TASKS[body.kind];
  if (!task) return { error: "Unknown request." };

  const { data: full } = await admin.from("stylists").select("*").eq("id", st.id).single();
  const { data: services = [] } = await admin.from("services").select("*").eq("stylist_id", st.id).eq("active", true).order("sort").limit(200);

  let list = [];
  if (body.kind === "services") {
    const known = new Map((services || []).map(s => [s.id, s]));
    const asked = Array.isArray(body.services) ? body.services : [];
    list = asked.filter(s => s && typeof s.name === "string" && s.name.trim()).slice(0, 40)
      .map((s, i) => ({ id: String(s.id || "new" + i).slice(0, 60), name: clean(s.name, 80), category: clean(s.category || known.get(s.id)?.category, 40), mins: Number(s.mins) || undefined }));
    if (!list.length) return { error: "Add some services first, then try again." };
  }

  const month = new Date().toISOString().slice(0, 7);
  const { data: left, error: e1 } = await admin.rpc("ai_take_use", { p_stylist: st.id, p_month: month, p_limit: PER_STYLIST, p_total: TOTAL });
  if (e1) { console.error("ai_take_use", e1.message); return { error: "AI writing needs a quick update on our side. Please try again later." }; }
  if (left === -1) return { error: `You've used all ${PER_STYLIST} AI writes for this month. They reset on the 1st.`, left: 0 };
  if (left === -2) return { error: "AI writing is resting until the 1st of next month. Please write this one yourself for now." };

  const prompt = `${task.ask(body)}\n\nAbout the stylist:\n${facts(full || st, services || [])}`
    + (body.notes ? `\n\nThe stylist's own notes (facts they want included):\n${clean(body.notes, 600)}` : "")
    + (list.length ? `\n\nServices to describe:\n${JSON.stringify(list)}` : "");

  try {
    const r = await client.messages.create({
      model: MODEL, max_tokens: 3000, system: SYSTEM,
      output_config: { effort: "low", ...(list.length ? { format: { type: "json_schema", schema: SERVICES_SCHEMA } } : {}) },
      messages: [{ role: "user", content: prompt }]
    });
    const u = r.usage || {};
    admin.from("ai_usage").select("input_tokens,output_tokens").eq("stylist_id", st.id).eq("month", month).single()
      .then(({ data }) => data && admin.from("ai_usage").update({ input_tokens: data.input_tokens + (u.input_tokens || 0), output_tokens: data.output_tokens + (u.output_tokens || 0) }).eq("stylist_id", st.id).eq("month", month))
      .catch(() => {});
    if (r.stop_reason === "refusal") return { error: "The AI couldn't write that one. Try different notes.", left };
    const text = r.content.filter(b => b.type === "text").map(b => b.text).join("").trim();
    if (list.length) {
      let items = [];
      try { items = JSON.parse(text).items || []; } catch { return { error: "That didn't work. Please try again.", left }; }
      const ids = new Set(list.map(s => s.id));
      return { left, items: items.filter(x => ids.has(x.id)).map(x => ({ id: x.id, description: clean(x.description, 300) })) };
    }
    return { left, text: text.replace(/^["“]|["”]$/g, "").slice(0, task.max) };
  } catch (e) {
    console.error("ai", e.status || "", e.message);
    // A failed call costs nothing, so give the use back.
    await admin.from("ai_usage").select("uses").eq("stylist_id", st.id).eq("month", month).single()
      .then(({ data }) => data && data.uses > 0 && admin.from("ai_usage").update({ uses: data.uses - 1 }).eq("stylist_id", st.id).eq("month", month)).catch(() => {});
    return { error: e.status === 400 && /credit/i.test(e.message) ? "AI writing is resting for now. Please write this one yourself." : "AI writing is busy right now. Please try again in a minute." };
  }
}
