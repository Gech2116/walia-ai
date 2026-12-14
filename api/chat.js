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

async function callGeminiModel(modelName, apiKey, payload, apiVersion = "v1beta") {
  const cleanModel = String(modelName || "").replace(/^models\//, "").trim();
  const endpoint = `https://generativelanguage.googleapis.com/${apiVersion}/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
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

    const payload = {
      systemInstruction: {
        parts: [{ text: buildSystemInstruction(lang, customInstructions) }]
      },
      contents: [
        ...historyContents,
        { role: "user", parts: [{ text: message }] }
      ],
      generationConfig: {
        temperature: 0.5,
        maxOutputTokens: 1024
      }
    };

    const candidateModels = [
      process.env.GEMINI_MODEL,
      "gemini-3.8-flash",
      "gemini-3.5-flash",
      "gemini-3.8",
      "gemini-3.5",
      "gemini-3.8-pro",
      "gemini-3.5-pro",
      "gemini-flash-latest",
      "gemini-pro-latest"
    ].filter((v, idx, arr) => v && arr.indexOf(v) === idx);

    let lastStatus = 500;
    let lastError = "Failed to get response from model.";

    for (const modelName of candidateModels) {
      let attempt = await callGeminiModel(modelName, apiKey, payload, "v1beta");
      if (!attempt.ok && attempt.status === 404) {
        attempt = await callGeminiModel(modelName, apiKey, payload, "v1");
      }

      if (attempt.ok) {
        const parts = attempt.data?.candidates?.[0]?.content?.parts || [];
        const reply = parts
          .map((p) => (typeof p?.text === "string" ? p.text : ""))
          .join("")
          .trim();

        if (reply) {
          return res.status(200).json({ reply, modelUsed: modelName });
        }
        lastStatus = 502;
        lastError = "Empty response received from model.";
        continue;
      }

      lastStatus = attempt.status;
      lastError = attempt.data?.error?.message || `Model ${modelName} failed (${attempt.status}).`;

      if (attempt.status !== 404 && !/not found/i.test(lastError)) {
        break;
      }
    }

    return res.status(lastStatus).json({ error: lastError });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || "Unexpected server error in /api/chat."
    });
  }
}
