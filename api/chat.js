const LANG_MAP = {
  am: "Amharic (አማርኛ)",
  om: "Afaan Oromo",
  ti: "Tigrigna (ትግርኛ)",
  en: "English",
  sw: "Kiswahili",
  zu: "isiZulu",
  ha: "Hausa",
  yo: "Yorùbá"
};

function containsAmharic(text) {
  return /[\u1200-\u137F]/.test(String(text || ""));
}

async function callGemini(apiKey, payload, timeoutMs = 15000) {
  const modelName = "gemini-3.5-flash-lite";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: json?.error?.message || `Gemini error (${response.status}) on ${modelName}`
      };
    }

    const text = (json?.candidates?.[0]?.content?.parts || [])
      .map((p) => (typeof p?.text === "string" ? p.text : ""))
      .join("")
      .trim();

    if (!text) {
      return { ok: false, status: 502, error: `Empty reply from ${modelName}.` };
    }

    return { ok: true, text, model: modelName };
  } catch (err) {
    return {
      ok: false,
      status: 503,
      error: err?.name === "AbortError" ? "Request timed out." : (err?.message || "Network error while contacting Gemini.")
    };
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({
      error: "GEMINI_API_KEY is not configured in Vercel Environment Variables."
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const question = String(body.question || body.message || "").trim();
    if (!question) {
      return res.status(400).json({ error: "Please enter a question." });
    }

    const requestedLang = typeof body.lang === "string" && body.lang.trim()
      ? body.lang.trim()
      : (typeof body.language === "string" && body.language.trim() ? body.language.trim() : "");

    const langCode = requestedLang || (containsAmharic(question) ? "am" : "en");
    const langLabel = LANG_MAP[langCode] || langCode;
    const customInstructions = typeof body.customInstructions === "string" ? body.customInstructions.trim() : "";

    const historyLines = Array.isArray(body.history)
      ? body.history
          .slice(-8)
          .filter((m) => m && typeof m.text === "string" && m.text.trim())
          .map((m) => `${m.role === "assistant" ? "Assistant" : "User"}: ${m.text.trim()}`)
          .join("\n")
      : "";

    const systemInstruction = [
      "You are WALIA AI, a sovereign, privacy-first, local-first AI assistant built to serve Ethiopia and Africa.",
      `CRITICAL LANGUAGE RULE: Respond clearly, naturally, and thoroughly in ${langLabel} (${langCode}).`,
      "Never claim to be Gemini or Google; speak consistently as WALIA AI.",
      customInstructions ? `User custom instructions: ${customInstructions}` : ""
    ]
      .filter(Boolean)
      .join("\n");

    const promptText = [
      historyLines ? `Recent conversation:\n${historyLines}` : "",
      `User question: ${question}`
    ]
      .filter(Boolean)
      .join("\n\n");

    const result = await callGemini(
      apiKey,
      {
        systemInstruction: {
          parts: [{ text: systemInstruction }]
        },
        contents: [
          {
            role: "user",
            parts: [{ text: promptText }]
          }
        ],
        generationConfig: {
          temperature: 0.35,
          maxOutputTokens: 2048
        }
      },
      15000
    );

    if (!result.ok) {
      return res.status(result.status || 502).json({
        error: result.error || "Unable to reach Gemini right now."
      });
    }

    return res.status(200).json({ reply: result.text, model: result.model });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || "Server error in /api/chat."
    });
  }
}
