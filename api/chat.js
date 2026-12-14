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
    .slice(-12)
    .filter((item) => item && typeof item.text === "string" && item.text.trim())
    .map((item) => ({
      role: item.role === "assistant" ? "model" : "user",
      parts: [{ text: item.text.trim() }]
    }));
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "Missing GEMINI_API_KEY environment variable in Vercel."
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const lang = typeof body.lang === "string" ? body.lang : "am";
    const customInstructions = typeof body.customInstructions === "string" ? body.customInstructions : "";
    const historyContents = normalizeHistory(body.history);

    if (!message) {
      return res.status(400).json({ error: "Message is required." });
    }

    const contents = [
      ...historyContents,
      { role: "user", parts: [{ text: message }] }
    ];

    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const upstreamRes = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: buildSystemInstruction(lang, customInstructions) }]
        },
        contents,
        generationConfig: {
          temperature: 0.5,
          maxOutputTokens: 1024
        }
      })
    });

    const data = await upstreamRes.json().catch(() => ({}));

    if (!upstreamRes.ok) {
      return res.status(upstreamRes.status).json({
        error: data?.error?.message || "Upstream model request failed."
      });
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const reply = parts
      .map((p) => (typeof p?.text === "string" ? p.text : ""))
      .join("")
      .trim();

    if (!reply) {
      return res.status(502).json({ error: "Empty response received from model." });
    }

    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || "Unexpected server error in /api/chat."
    });
  }
}
