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
    "Write smoothly, clearly, and coherently without chopped or fragmented sentences.",
    `Selected language: ${langLabel} (${lang || "am"}). Always respond in ${langLabel} unless the user clearly asks in another language.`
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

async function callGemini(modelName, apiKey, payload, apiVersion = "v1beta") {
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
      const transient = [429, 500, 502, 503, 504].includes(response.status);
      if (response.ok || !transient || attempt === 2) {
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
      process.env.GEMINI_MODEL,
      "gemini-2.5-flash",
      "gemini-2.0-flash",
      "gemini-2.0-flash-lite",
      "gemini-3.5-flash"
    ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

    let lastStatus = 503;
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

      const canFallback = [404, 429, 500, 502, 503, 504].includes(result.status) || /not found/i.test(lastError);
      if (!canFallback) {
        break;
      }
    }

    return res.status(lastStatus).json({ error: lastError });
  } catch (error) {
    return res.status(500).json({
      error: error?.message || "Server error in /api/chat."
    });
  }
}
