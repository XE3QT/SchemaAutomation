// wp-push.js
import fs from 'fs';
import axios from 'axios';
import base64 from 'base-64';
import dotenv from 'dotenv';
import { isValidJsonLd } from './validate-jsonld.js';
dotenv.config();

const WP_SITE = process.env.WP_SITE;
const WP_USER = process.env.WP_USER;
const WP_APP_PASSWORD = process.env.WP_APP_PASSWORD;
if (!WP_SITE || !WP_USER || !WP_APP_PASSWORD) {
  console.error('Missing WP env vars');
  process.exit(1);
}
const auth = 'Basic ' + base64.encode(`${WP_USER}:${WP_APP_PASSWORD}`);

async function findPost(slug) {
  const url = `${WP_SITE.replace(/\/$/,'')}/wp-json/wp/v2/posts?slug=${encodeURIComponent(slug)}&per_page=1`;
  const res = await axios.get(url, { headers: { Authorization: auth }});
  return res.data?.[0] || null;
}

async function backupPostContent(post) {
  const path = `backups/post-${post.id}.html`;
  fs.mkdirSync('backups', { recursive: true });
  fs.writeFileSync(path, post.content?.rendered || '');
  return path;
}

function buildScriptTag(jsonld) {
  return `<script type="application/ld+json">\n${JSON.stringify(jsonld, null, 2)}\n</script>\n`;
}

async function updatePost(postId, newContent) {
  const url = `${WP_SITE.replace(/\/$/,'')}/wp-json/wp/v2/posts/${postId}`;
  const res = await axios.post(url, { content: newContent }, { headers: { Authorization: auth }});
  return res.data;
}

async function main() {
  const input = process.argv[2] || 'generated-schemas.json';
  const all = JSON.parse(fs.readFileSync(input,'utf8'));
  for (const item of all) {
    try {
      const { url, slug, analysis } = item;
      if (!analysis || !analysis.recommendations || analysis.recommendations.length === 0) {
        console.log('No recs for', url); continue;
      }
      const post = await findPost(slug);
      if (!post) { console.warn('No WP post for slug', slug, '(url)', url); continue; }
      console.log('Found post', post.id, 'for', url);
      await backupPostContent(post);

      // Fetch canonical existing content
      let content = post.content?.raw || post.content?.rendered || '';

      // remove previously injected JSON-LD blocks (safe replace)
      content = content.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>\s*/g, '');

      // enrich recommendations: if placeholders exist like __UNKNOWN_AUTHOR__ try to extract from post.acf or post.author
      for (const r of analysis.recommendations) {
        const j = r.jsonld;
        if (j && j.author && j.author.name && j.author.name.startsWith('__UNKNOWN')) {
          // try to get author from WP post
          if (post.author && post.author_name) {
            j.author.name = post.author_name || post.author;
          } else {
            // attempt to fetch author endpoint
            try {
              const a = await axios.get(`${WP_SITE.replace(/\/$/,'')}/wp-json/wp/v2/users/${post.author}`, { headers: { Authorization: auth }});
              j.author = { "@type": "Person", "name": a.data.name || a.data.slug || "__UNKNOWN_AUTHOR__" };
            } catch(e) { /* leave placeholder */ }
          }
        }
        // dates
        if (j && j.datePublished && j.datePublished.startsWith('__UNKNOWN')) {
          j.datePublished = post.date || j.datePublished;
        }
        if (j && j.dateModified && j.dateModified.startsWith('__UNKNOWN')) {
          j.dateModified = post.modified || j.dateModified;
        }
      }

      // validate jsonld blocks and build script tags
      const scripts = analysis.recommendations.filter(r => isValidJsonLd(r.jsonld)).map(r => buildScriptTag(r.jsonld)).join('\n');

      const newContent = content + '\n' + scripts;
      await updatePost(post.id, newContent);
      console.log('Updated post', post.id);
      // add to before/after log file
      fs.appendFileSync('before-after.log', JSON.stringify({ url, postId: post.id, timestamp: new Date().toISOString(), status: 'implemented' }) + '\n');
    } catch (err) {
      console.error('Error on item', item.url, err.message);
    }
  }
  console.log('WP push complete');
}

if (process.argv[1] && process.argv[1].endsWith('wp-push.js')) {
  main().catch(e=>{ console.error(e); process.exit(1); });
}