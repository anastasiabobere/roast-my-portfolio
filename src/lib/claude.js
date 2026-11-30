// Calls our own serverless function (api/roast.js), which holds the Groq key server-side.
export async function roastPortfolio(portfolioText, roastLevel = 'medium') {
  const response = await fetch('/api/roast', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ portfolioText, roastLevel }),
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(body.error?.message || `API request failed (${response.status})`);
    err.status = response.status;
    throw err;
  }
  return body.roast;
}