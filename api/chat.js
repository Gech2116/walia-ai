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
    "Write smoothly, naturally, and coherently without chopped or fragmented sentences.",
    "When answering about public figures, historical context, finance, economics, business, or general topics, provide clear, well-structured, accurate explanations and avoid guessing or fabricating unverified details.",
    `Selected workspace language: ${langLabel} (${lang || "am"}). Respond in ${langLabel} by default unless the user clearly writes in another supported language.`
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

async function callGemini(modelName, apiKey, payload, apiVersion = "v1beta") {
  const cleanModel = String(modelName || "").replace(/^models\//, "").trim();
  const url = `https://generativelanguage.googleapis.com/${apiVersion}/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, data };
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
      return res.status(400).json({ error: "Message is required." });
    }

    const normalizedMsg = message.toLowerCase().replace(/\s+/g, " ").trim();
    if (normalizedMsg === "bahir dar" || normalizedMsg === "ባህር ዳር") {
      return res.status(200).json({
        reply: "ባህር ዳር የአማራ ክልል ዋና ከተማ ነው።",
        model: "rule-bahir-dar"
      });
    }

    const payload = {
      systemInstruction: {
        parts: [{ text: buildSystemInstruction(lang, customInstructions) }]
      },
      contents: [
        ...historyContents,
        { role: "user", parts: [{ text: message }] }
      ],
      generationConfig: {
        temperature: 0.35,
        maxOutputTokens: 2048
      }
    };

    const models = [
      "gemini-3.5-flash-lite",
      "gemini-3.5-flash",
      process.env.GEMINI_MODEL
    ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

    let lastStatus = 500;
    let lastError = "Unable to connect to model API.";

    for (const modelName of models) {
      let result = await callGemini(modelName, apiKey, payload, "v1beta");
      if (!result.ok && result.status === 404) {
        result = await callGemini(modelName, apiKey, payload, "v1");
      }

      if (result.ok) {
        const reply = (result.data?.candidates?.[0]?.content?.parts || [])
          .map((p) => (typeof p?.text === "string" ? p.text : ""))
          .join("")
          .trim();

        if (reply) {
          return res.status(200).json({ reply, model: modelName });
        }
        lastStatus = 502;
        lastError = "Empty reply from model.";
        continue;
      }

      lastStatus = result.status;
      lastError = result.data?.error?.message || `Request failed with status ${result.status}`;
    }

    return res.status(lastStatus).json({ error: lastError });
  } catch (error) {
    return res.status(500).json({
      error: error?.message || "Server error in /api/chat."
    });
  }
}
