// run-full-pipeline.js
import { execSync } from 'child_process';
import dotenv from 'dotenv';
dotenv.config();

console.log('Starting full pipeline: crawl -> ai -> push-wp -> push-sheets');

try {
  execSync('node crawler.js ' + (process.env.PAGES_INPUT || 'urls.txt'), { stdio: 'inherit' });
  execSync('node ai-runner.js audit.json', { stdio: 'inherit' });
  execSync('node wp-push.js generated-schemas.json', { stdio: 'inherit' });
  execSync('node sheets-push.js generated-schemas.json', { stdio: 'inherit' });
  console.log('Pipeline finished successfully.');
} catch (e) {
  console.error('Pipeline failed:', e.message);
  process.exit(1);
}