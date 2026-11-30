// Vercel serverless function: runs on the server, so GROQ_API_KEY never reaches the browser.
const MAX_INPUT_CHARS = 20000;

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

  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'openai/gpt-oss-120b',
        max_tokens: 1000,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `Here's my portfolio to roast:\n\n${portfolioText}` },
        ],
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(response.status).json({ error: { message: data.error?.message || 'Groq request failed' } });
    }
    return res.status(200).json({ roast: data.choices?.[0]?.message?.content || '' });
  } catch (e) {
    return res.status(502).json({ error: { message: 'Could not reach the Groq API.' } });
  }
};