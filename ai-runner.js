// ai-runner.js
import fs from 'fs';
import dotenv from 'dotenv';
import OpenAI from 'openai';
import slugify from 'slugify';
import Ajv from 'ajv';
import pRetry from 'p-retry';
dotenv.config();

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';

function buildPrompt(page) {
  const existing = (page.jsonld && page.jsonld.length) ? JSON.stringify(page.jsonld, null, 2) : 'None';
  const meta = JSON.stringify(page.meta || {}, null, 2);
  return `
You are a schema.org / structured data expert. For the page below produce a JSON ONLY response with this shape:
{
  "recommendations": [
    {
      "type": "Article|Product|FAQPage|Organization|Service|BreadcrumbList",
      "priority": "High|Medium|Low",
      "missingFields": ["field1","field2"],
      "jsonld": { ... valid JSON-LD object ... }
    }, ...
  ],
  "summary": "one line summary"
}

Page:
URL: ${page.url}
Meta: ${meta}
Existing JSON-LD: ${existing}

Rules:
- Output only valid JSON with the exact keys above.
- Use placeholders of the form \"__UNKNOWN_{FIELDNAME}__\" only if a value cannot be inferred.
- Make the JSON-LD valid and minimal: include @context and @type and only fields that make sense.
- Use correct schema.org fields (author as Person, datePublished/dateModified as ISO dates or placeholders).
- Limit to max 3 recommended schema blocks per page unless page clearly needs more.
`;
}

async function callOpenAI(prompt) {
  return pRetry(()=>client.chat.completions.create({
    model: MODEL,
    messages: [{ role: 'user', content: prompt }],
    max_tokens: 1200,
    temperature: 0
  }), { retries: 3 });
}

function tryParseJson(text) {
  try { return JSON.parse(text); } catch(e) {
    // try to extract first JSON object
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end === -1) throw e;
    return JSON.parse(text.slice(start, end+1));
  }
}

async function analyzeAll() {
  const raw = JSON.parse(fs.readFileSync('audit.json','utf8'));
  const out = [];
  for (const page of raw) {
    if (page.status !== 'ok') {
      out.push({ url: page.url, slug: null, page, analysis: { recommendations: [], summary: 'fetch error' } });
      continue;
    }
    const prompt = buildPrompt(page);
    console.log('Calling OpenAI for', page.url);
    const resp = await callOpenAI(prompt);
    const text = resp.choices?.[0]?.message?.content || resp.choices?.[0]?.text || '';
    let parsed;
    try {
      parsed = tryParseJson(text);
    } catch (e) {
      console.error('Failed to parse JSON from model for', page.url, 'response:', text);
      parsed = { recommendations: [], summary: 'parse error' };
    }

    // attach slug for WP mapping
    const slug = slugify((new URL(page.url)).pathname.split('/').filter(Boolean).pop() || 'home', { lower: true, strict: true });

    // Basic validation: ensure each recommendation has jsonld and type
    parsed.recommendations = (parsed.recommendations || []).map(r => {
      if (!r.jsonld) r.jsonld = { "@context": "https://schema.org", "@type": r.type || "WebPage", "name": page.meta.title || "__UNKNOWN_TITLE__" };
      return r;
    });

    out.push({ url: page.url, slug, page, analysis: parsed });
  }
  fs.writeFileSync('generated-schemas.json', JSON.stringify(out, null, 2));
  console.log('Wrote generated-schemas.json with', out.length, 'entries');
}

if (process.argv[1] && process.argv[1].endsWith('ai-runner.js')) {
  analyzeAll().catch(e=>{ console.error(e); process.exit(1); });
}
export default {};