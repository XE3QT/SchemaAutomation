// crawler.js
import fs from 'fs';
import axios from 'axios';
import * as cheerio from 'cheerio';
import puppeteer from 'puppeteer';
import dotenv from 'dotenv';
dotenv.config();

const CONCURRENCY = parseInt(process.env.CONCURRENT_CRAWL || '4', 10);

async function fetchWithAxios(url) {
  try {
    const res = await axios.get(url, { timeout: 20000, headers: { 'User-Agent': 'SchemaAuditBot/1.0' } });
    return res.data;
  } catch (e) {
    throw new Error('Axios fetch failed: ' + e.message);
  }
}

async function fetchWithPuppeteer(url) {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setUserAgent('SchemaAuditBot/1.0');
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
    const html = await page.content();
    await page.close();
    return html;
  } finally {
    await browser.close();
  }
}

function extractFromHtml(html, url) {
  const $ = cheerio.load(html);
  const jsonld = [];
  $('script[type="application/ld+json"]').each((i, el) => {
    const txt = $(el).contents().text();
    if (!txt) return;
    try {
      const parsed = JSON.parse(txt);
      jsonld.push(parsed);
    } catch (e) {
      jsonld.push({ raw: txt, parseError: e.message });
    }
  });

  const meta = {
    title: $('head > title').text() || null,
    description: $('meta[name="description"]').attr('content') || null,
    canonical: $('link[rel="canonical"]').attr('href') || url,
    h1: $('h1').first().text() || null
  };

  return { jsonld, meta };
}

async function processUrl(url) {
  let html = null;
  try {
    // First try axios (fast). If no meaningful content or no jsonld, render with puppeteer.
    html = await fetchWithAxios(url);
    let parsed = extractFromHtml(html, url);
    if (parsed.jsonld.length === 0) {
      // render
      html = await fetchWithPuppeteer(url);
      parsed = extractFromHtml(html, url);
    }
    return { url, status: 'ok', meta: parsed.meta, jsonld: parsed.jsonld };
  } catch (err) {
    return { url, status: 'error', error: String(err) };
  }
}

async function main() {
  const input = process.env.PAGES_INPUT || 'urls.txt';
  if (!fs.existsSync(input)) { console.error('Input file not found:', input); process.exit(1); }
  const lines = fs.readFileSync(input, 'utf8').split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
  const results = [];
  for (let i=0;i<lines.length;i+=CONCURRENCY) {
    const batch = lines.slice(i,i+CONCURRENCY);
    const proms = batch.map(u => processUrl(u));
    const res = await Promise.all(proms);
    results.push(...res);
    console.log(`Processed ${results.length}/${lines.length}`);
  }
  fs.writeFileSync('audit.json', JSON.stringify(results, null, 2));
  console.log('audit.json written --', results.length, 'pages');
}

if (process.argv[1] && process.argv[1].endsWith('crawler.js')) {
  main().catch(e=>{ console.error(e); process.exit(1); });
}
export default { processUrl };
