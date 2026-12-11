// Vercel Serverless Function: Dual-Model Consensus Vision AI OMR Engine (OpenRouter)
// Reads OPENROUTER_API_KEY from Vercel Environment Variables (never hardcode keys in GitHub!)

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '10mb'
    }
  }
};

function buildPrompt(totalQuestions, optionsCount, isSafalta50) {
  const letters = ['A', 'B', 'C', 'D', 'E'].slice(0, optionsCount);
  const letterList = letters.join(', ');

  const layoutGuide = isSafalta50
    ? `EXACT SHEET LAYOUT (Safalta Express Coaching Center 50-Question OMR):
- Header contains: NAME, CLASS, ROLL NO., DATE.
- The 50 questions are arranged in 4 VERTICAL COLUMNS separated by vertical lines:
  * Column 1 (leftmost): Questions 1 to 13 (13 rows top-to-bottom)
  * Column 2: Questions 14 to 26 (13 rows top-to-bottom)
  * Column 3: Questions 27 to 39 (13 rows top-to-bottom)
  * Column 4 (rightmost): Questions 40 to 50 (11 rows top-to-bottom)
- Each row has 4 circular bubbles printed with lowercase letters: (a) (b) (c) (d).`
    : `EXACT SHEET LAYOUT:
- Total Questions: ${totalQuestions} (numbered 1 to ${totalQuestions}).
- Options per question: ${optionsCount} bubbles (${letterList}).`;

  return `You are an expert, zero-error OMR (Optical Mark Recognition) Sheet Auditor.
Your job is to read EVERY SINGLE QUESTION on this student OMR answer sheet with 100% precision.

${layoutGuide}

CRITICAL ACCURACY RULES (FOLLOW STRICTLY):
1. Read ONE COLUMN AT A TIME from top to bottom. Never skip a row or shift question numbers.
2. Recognize ANY student pen/pencil fill: royal blue ballpoint pen, dark blue pen, black pen, or pencil shading.
3. Ignore uncolored empty printed circles that only show the printed letter (a), (b), (c), or (d) inside.
4. DOUBLE-MARK RULE: If a student colored/filled TWO OR MORE bubbles on the same question (even if one is lighter or crossed out), output "DOUBLE".
5. BLANK RULE: If NO bubble is colored on a question, output null.
6. Read the handwritten studentName and rollNumber from the top header if visible (else "").
7. Before finalizing, mentally verify the count of questions in each column (1-13, 14-26, 27-39, 40-50) to guarantee zero off-by-one shift.

Return ONLY valid raw JSON (no markdown code fences, no extra text) in this exact schema:
{
  "studentName": "",
  "rollNumber": "",
  "answers": {
    "1": "A",
    "2": "B",
    "3": null,
    "4": "DOUBLE"
  }
}`;
}

function normalizeAnswer(val, allowedLetters) {
  if (val === null || val === undefined || val === '') return null;
  const s = String(val).trim().toUpperCase();
  if (s === 'DOUBLE' || s === 'MULTIPLE' || s === 'INVALID' || s.length > 1) {
    // Check if it looks like "A,B" or "AB"
    if (s === 'NULL' || s === 'NONE' || s === 'BLANK' || s === '-') return null;
    if (s === 'DOUBLE' || s === 'MULTIPLE' || s === 'INVALID') return 'DOUBLE';
    const matches = s.match(/[A-E]/g);
    if (matches && matches.length >= 2) return 'DOUBLE';
    if (matches && matches.length === 1 && allowedLetters.includes(matches[0])) return matches[0];
    return null;
  }
  return allowedLetters.includes(s) ? s : null;
}

async function callOpenRouterModel(apiKey, model, prompt, imageDataUrl) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 24000);
  try {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://safaltaomr.vercel.app',
        'X-Title': 'OMR Studio Pro'
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              {
                type: 'image_url',
                image_url: { url: imageDataUrl, detail: 'high' }
              }
            ]
          }
        ]
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      return { ok: false, model, error: `${response.status}: ${errText.slice(0, 160)}` };
    }

    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content || '';
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { ok: false, model, error: 'No JSON object returned' };

    const parsed = JSON.parse(jsonMatch[0]);
    if (!parsed || typeof parsed.answers !== 'object') {
      return { ok: false, model, error: 'Missing answers map' };
    }
    return {
      ok: true,
      model,
      studentName: typeof parsed.studentName === 'string' ? parsed.studentName.trim() : '',
      rollNumber: typeof parsed.rollNumber === 'string' ? parsed.rollNumber.trim() : '',
      answers: parsed.answers
    };
  } catch (err) {
    return { ok: false, model, error: err.message || 'Request failed' };
  } finally {
    clearTimeout(timeout);
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: 'OPENROUTER_API_KEY is not set in Vercel Environment Variables.'
    });
  }

  try {
    const {
      imageBase64,
      totalQuestions = 50,
      optionsCount = 4,
      isSafalta50 = true,
      consensusMode = true
    } = req.body || {};

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      return res.status(400).json({ error: 'Missing imageBase64 payload.' });
    }

    const imageDataUrl = imageBase64.startsWith('data:')
      ? imageBase64
      : `data:image/jpeg;base64,${imageBase64}`;

    const prompt = buildPrompt(totalQuestions, optionsCount, isSafalta50);
    const allowedLetters = ['A', 'B', 'C', 'D', 'E'].slice(0, optionsCount);

    // Run 2 independent Vision AI models in parallel for Dual-AI Consensus accuracy!
    const primaryModel = 'google/gemini-2.5-flash';
    const secondaryModel = 'openai/gpt-4o-mini';

    const calls = consensusMode
      ? [
          callOpenRouterModel(apiKey, primaryModel, prompt, imageDataUrl),
          callOpenRouterModel(apiKey, secondaryModel, prompt, imageDataUrl)
        ]
      : [callOpenRouterModel(apiKey, primaryModel, prompt, imageDataUrl)];

    const results = await Promise.all(calls);
    const validResults = results.filter((r) => r.ok);

    if (validResults.length === 0) {
      return res.status(502).json({
        error: results.map((r) => `${r.model}: ${r.error}`).join(' | ')
      });
    }

    const r1 = validResults[0];
    const r2 = validResults[1] || null;

    const mergedAnswers = {};
    const disagreements = {};
    let agreedCount = 0;

    for (let q = 1; q <= totalQuestions; q++) {
      const k = String(q);
      const a1 = normalizeAnswer(r1.answers[k], allowedLetters);

      if (!r2) {
        mergedAnswers[k] = a1;
        agreedCount++;
      } else {
        const a2 = normalizeAnswer(r2.answers[k], allowedLetters);
        if (a1 === a2) {
          mergedAnswers[k] = a1;
          agreedCount++;
        } else {
          // Disagreement detected! Prefer primary model (Gemini 2.5 Flash) or DOUBLE if either saw DOUBLE,
          // AND flag for instant 1-click teacher verification so zero silent errors slip through!
          mergedAnswers[k] = a1 === 'DOUBLE' || a2 === 'DOUBLE' ? 'DOUBLE' : a1;
          disagreements[k] = {
            ai1: a1 || 'Blank',
            ai2: a2 || 'Blank'
          };
        }
      }
    }

    return res.status(200).json({
      modelsUsed: validResults.map((r) => r.model),
      consensusMode: Boolean(r2),
      agreedCount,
      totalQuestions,
      studentName: r1.studentName || (r2 && r2.studentName) || '',
      rollNumber: r1.rollNumber || (r2 && r2.rollNumber) || '',
      answers: mergedAnswers,
      disagreements
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Internal server error' });
  }
}
