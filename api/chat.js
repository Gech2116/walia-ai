const LANG_NAMES = {
  am: "Amharic (አማርኛ)",
  om: "Afaan Oromo",
  ti: "Tigrigna (ትግርኛ)",
  en: "English",
  sw: "Kiswahili",
  zu: "isiZulu",
  ha: "Hausa",
  yo: "Yorùbá"
};

function buildSystemInstruction(lang, customInstructions) {
  const langLabel = LANG_NAMES[lang] || lang || "Amharic (አማርኛ)";
  const parts = [
    "You are WALIA AI, a sovereign, privacy-first, local-first AI assistant built to serve Ethiopia and Africa.",
    "Never claim to be Gemini or Google; speak consistently as WALIA AI.",
    "Keep responses clear, accurate, well-structured, and helpful.",
    `Primary response language preference: ${langLabel} (${lang || "am"}). If the user writes clearly in Amharic, English, Afaan Oromo, or Tigrigna, match their language naturally while respecting the selected workspace language when appropriate.`
  ];

  if (customInstructions && String(customInstructions).trim()) {
    parts.push(`User custom instructions: ${String(customInstructions).trim()}`);
  }

  return parts.join("\n");
}

function normalizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .slice(-10)
    .filter((item) => item && typeof item.text === "string" && item.text.trim())
    .map((item) => ({
      role: item.role === "assistant" ? "model" : "user",
      parts: [{ text: item.text.trim() }]
    }));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function requestModel(modelName, apiKey, payload, apiVersion = "v1beta") {
  const cleanModel = String(modelName || "").replace(/^models\//, "").trim();
  const url = `https://generativelanguage.googleapis.com/${apiVersion}/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await response.json().catch(() => ({}));
      const isTransient = [429, 500, 502, 503, 504].includes(response.status);

      if (response.ok || !isTransient || attempt === 2) {
        return { ok: response.ok, status: response.status, data };
      }
      await sleep(350 * attempt);
    } catch (err) {
      if (attempt === 2) {
        return { ok: false, status: 503, data: { error: { message: err?.message || "Network error" } } };
      }
      await sleep(350 * attempt);
    }
  }

  return { ok: false, status: 503, data: {} };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({
      error: "Missing GEMINI_API_KEY in Vercel Environment Variables."
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const lang = typeof body.lang === "string" ? body.lang : "am";
    const customInstructions = typeof body.customInstructions === "string" ? body.customInstructions : "";
    const historyContents = normalizeHistory(body.history);

    if (!message) {
