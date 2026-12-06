// Vercel serverless function: runs on the server, so GROQ_API_KEY never reaches the browser.
const MAX_INPUT_CHARS = 20000;
// Set GROQ_MODEL in Vercel env vars to switch models without a code change.
const FALLBACK_MODELS = ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant'];
const MAX_ATTEMPTS = 4; // keep total time under the serverless timeout

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: { message: 'Method not allowed' } });
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: { message: 'GROQ_API_KEY is not set on the server.' } });
  }

  const { portfolioText, roastLevel = 'medium' } = req.body || {};
  if (typeof portfolioText !== 'string' || !portfolioText.trim()) {
    return res.status(400).json({ error: { message: 'portfolioText is required.' } });
  }
  if (portfolioText.length > MAX_INPUT_CHARS) {
    return res.status(413).json({ error: { message: `Portfolio text is too long (max ${MAX_INPUT_CHARS} characters).` } });
  }

  const levelInstructions = {
    mild: 'Be mildly sarcastic but ultimately constructive. Light roasting, like a friend teasing you.',
    medium: 'Be brutally honest and funny. Don\'t hold back but keep it professional. Really roast them.',
    savage: 'Go full savage mode. Absolutely destroy this portfolio with wit and humor. Be merciless but insightful. This is a comedy roast.',
  };

  const systemPrompt = `You are a brutally honest, witty senior developer who roasts developer portfolios.
You have 15+ years of experience and a sharp sense of humor.
${levelInstructions[roastLevel] || levelInstructions.medium}

Structure your response EXACTLY like this (use these exact headers):

🔥 OVERALL VERDICT
[2-3 sentence brutal summary]

💀 THE ROAST
[3-5 specific roast points as bullet points starting with •]

📉 WHAT'S ACTUALLY BAD
[3-4 specific technical/design criticisms as bullet points starting with •]

✅ WHAT'S NOT TERRIBLE
[2-3 genuine positives as bullet points starting with •]

🛠️ HOW TO NOT EMBARRASS YOURSELF
[3-4 actionable improvements as bullet points starting with •]

SCORE: [X]/10 — [funny one-liner about the score]

Keep each section punchy. Be specific, funny, and actually helpful despite the roasting.`;

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: `Here's my portfolio to roast:\n\n${portfolioText}` },
  ];

  try {
    const tried = new Set();
    let lastError = { status: 502, message: 'Groq request failed' };

    // 1) Preferred model + known fallbacks, 2) whatever Groq says is live right now.
    const attempt = async (model) => {
      if (!model || tried.has(model) || tried.size >= MAX_ATTEMPTS) return null;
      tried.add(model);
      const result = await callGroq(apiKey, model, messages);
      if (result.ok) return result;
      lastError = result;
      // Bad key etc. won't be fixed by switching models: stop right away.
      if (!isModelProblem(result)) throw result;
      console.warn(`Groq model "${model}" failed (${result.status}): ${result.message}. Trying another.`);
      return null;
    };

    for (const model of preferredModels()) {
      const ok = await attempt(model);
      if (ok) return res.status(200).json({ roast: ok.content, model: ok.model });
    }
    for (const model of await discoverModels(apiKey)) {
      const ok = await attempt(model);
      if (ok) return res.status(200).json({ roast: ok.content, model: ok.model });
    }

    return res.status(lastError.status).json({ error: { message: lastError.message } });
  } catch (e) {
    if (e && e.status) return res.status(e.status).json({ error: { message: e.message } });
    return res.status(502).json({ error: { message: 'Could not reach the Groq API.' } });
  }
};

function preferredModels() {
  return [process.env.GROQ_MODEL, ...FALLBACK_MODELS].filter(Boolean);
}

async function callGroq(apiKey, model, messages) {
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, max_tokens: 1000, messages }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      code: data.error?.code || '',
      message: data.error?.message || 'Groq request failed',
    };
  }
  const content = data.choices?.[0]?.message?.content || '';
  if (!content.trim()) return { ok: false, status: 502, code: 'empty_response', message: 'Model returned an empty response.' };
  return { ok: true, model, content };
}

// Errors where a different model could plausibly succeed.
function isModelProblem({ status, code, message }) {
  if (status === 401 || status === 403 || status === 413) return false;
  if (status === 404 || status === 429 || status >= 500) return true;
  return /model|decommission|not.?found|does not exist|empty_response/i.test(`${code} ${message}`);
}

// Ask Groq which chat models are currently active (best first: bigger context ≈ bigger model).
async function discoverModels(apiKey) {
  try {
    const response = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!response.ok) return [];
    const { data = [] } = await response.json();
    return data
      .filter((m) => m.active !== false)
      .filter((m) => !/whisper|tts|guard|embed|vision|orpheus|playai|distil|compound/i.test(m.id))
      .sort((a, b) => (b.context_window || 0) - (a.context_window || 0))
      .map((m) => m.id);
  } catch {
    return [];
  }
}