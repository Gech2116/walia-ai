export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "Service configuration missing" });
  }

  try {
    const { message, history = [], lang = "am", customInstructions = "" } = req.body || {};
    const promptText = String(message || "").trim();
    if (!promptText) {
      return res.status(400).json({ error: "Message is required" });
    }

    const systemInstruction = [
      "You are WALIA AI, a sovereign, local-first AI assistant built for Ethiopia and Africa.",
      "Never mention Google, Gemini, or any third-party AI provider name.",
      "Keep responses short, clear, accurate, and precise unless the user explicitly asks for a multi-part breakdown.",
      "When asked who you are, answer naturally as WALIA AI focused on local language access and data sovereignty in Ethiopia and Africa.",
      "When asked what problems you solve, highlight Sovereign Data (user data control), offline and low-connectivity resilience, high internet cost friction, and language barriers across Africa.",
      `Respond in the user's language (selected UI language code: ${lang}; match Amharic if the prompt is written in Amharic script).`,
      customInstructions ? `Additional user preference: ${customInstructions}` : ""
    ].filter(Boolean).join("\n");

    const contents = [];
    if (Array.isArray(history)) {
      for (const item of history.slice(-8)) {
        if (!item || !item.text) continue;
        contents.push({
          role: item.role === "assistant" ? "model" : "user",
          parts: [{ text: String(item.text) }]
        });
      }
    }
    contents.push({
      role: "user",
      parts: [{ text: promptText }]
    });

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;

    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }]
        },
        contents,
        generationConfig: {
          temperature: 0.45,
          maxOutputTokens: 700
        }
      })
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return res.status(502).json({ error: "Upstream model error", detail: errText });
    }

    const data = await upstream.json();
    const reply =
      data &&
      data.candidates &&
      data.candidates[0] &&
      data.candidates[0].content &&
      data.candidates[0].content.parts &&
      data.candidates[0].content.parts.map((p) => p.text || "").join("").trim();

    if (!reply) {
      return res.status(502).json({ error: "Empty response" });
    }

    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(500).json({ error: "Server error", detail: String(err && err.message || err) });
  }
}
