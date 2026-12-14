export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "GEMINI_API_KEY is not configured in Vercel" });
  }

  try {
    const { message, history = [], lang = "am", customInstructions = "" } = req.body || {};
    const promptText = String(message || "").trim();
    if (!promptText) {
      return res.status(400).json({ error: "Message is required" });
    }

    const systemInstruction = [
      "You are WALIA AI, a sovereign, local-first AI assistant built for Ethiopia and Africa.",
      "Never mention Gemini, Google, or any external AI provider.",
      "Give clear, accurate, short, and precise answers unless asked for a detailed or multi-part response.",
      "When asked who you are, answer naturally as WALIA AI built for Ethiopia and Africa.",
      "When asked what problems you solve, explain Sovereign Data (user data control), offline and low-connectivity resilience, high internet cost friction, and language barriers across Africa.",
      `Respond in the user's language (UI language: ${lang}; use Amharic if the user writes or speaks in Amharic).`,
      customInstructions ? `User instructions: ${customInstructions}` : ""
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

    const modelsToTry = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
    let lastErrorDetail = "";

    for (const modelName of modelsToTry) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const upstream = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemInstruction }]
          },
          contents,
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 700
          }
        })
      });

      if (!upstream.ok) {
        lastErrorDetail = await upstream.text();
        continue;
      }

      const data = await upstream.json();
      const reply =
        data &&
        data.candidates &&
        data.candidates[0] &&
        data.candidates[0].content &&
        data.candidates[0].content.parts &&
        data.candidates[0].content.parts.map((p) => p.text || "").join("").trim();

      if (reply) {
        return res.status(200).json({ reply, model: modelName });
      }
    }

    return res.status(502).json({
      error: "Failed to get response from model",
      detail: lastErrorDetail
    });
  } catch (err) {
    return res.status(500).json({
      error: "Server error",
      detail: String((err && err.message) || err)
    });
  }
}
