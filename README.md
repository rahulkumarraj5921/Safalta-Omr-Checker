# OMR Studio Pro — OpenRouter AI Vision + Offline Hybrid OMR Checker

High-accuracy OMR Sheet Checker for **Safalta Express Coaching Center** (50-Question 4-Column Sheet + Universal Custom Sheet), ready for GitHub + Vercel deployment.

## How to Deploy on GitHub & Vercel (with OpenRouter AI Vision)
1. Upload all files from this package (`public/`, `api/ai-omr.js`, `vercel.json`, `README.md`) to your GitHub repository.
2. Open your project in **Vercel** → **Settings** → **Environment Variables**.
3. Add a new variable:
   - **Key:** `OPENROUTER_API_KEY`
   - **Value:** Your OpenRouter API key (`sk-or-v1-...`)
4. Click **Save** and **Redeploy** from the Vercel Deployments tab.

> **Security Note:** Never paste your API key directly into `public/app.js` or commit it to GitHub. Vercel keeps `OPENROUTER_API_KEY` private on the server inside `api/ai-omr.js`.
