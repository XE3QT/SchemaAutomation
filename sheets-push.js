// sheets-push.js
import fs from 'fs';
import { google } from 'googleapis';
import dotenv from 'dotenv';
dotenv.config();

const SCOPES = ['https://www.googleapis.com/auth/spreadsheets','https://www.googleapis.com/auth/drive'];
const SERVICE_ACCOUNT_EMAIL = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
const PRIVATE_KEY = (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g,'\n');
let SHEET_ID = process.env.GOOGLE_SHEET_ID || '';

if (!SERVICE_ACCOUNT_EMAIL || !PRIVATE_KEY) { console.error('Missing Google service account env'); process.exit(1); }

const auth = new google.auth.GoogleAuth({
  credentials: { client_email: SERVICE_ACCOUNT_EMAIL, private_key: PRIVATE_KEY },
  scopes: SCOPES
});

async function ensureSheet(authClient) {
  if (SHEET_ID) return SHEET_ID;
  // create a new Sheet
  const sheets = google.sheets({ version: 'v4', auth: authClient });
  const drive = google.drive({ version: 'v3', auth: authClient });
  const resource = {
    properties: { title: `Schema Audit ${new Date().toISOString()}` },
    sheets: [
      { properties: { title: 'Audit Results' } },
      { properties: { title: 'Generated Schemas' } },
      { properties: { title: 'Before/After' } }
    ]
  };
  const res = await sheets.spreadsheets.create({ resource });
  SHEET_ID = res.data.spreadsheetId;
  console.log('Created sheet', SHEET_ID);
  return SHEET_ID;
}

function flattenJsonLd(jsonld) {
  try { return JSON.stringify(jsonld); } catch(e) { return String(jsonld); }
}

async function main() {
  const inFile = process.argv[2] || 'generated-schemas.json';
  const rowsData = JSON.parse(fs.readFileSync(inFile,'utf8'));
  const authClient = await auth.getClient();
  const sheets = google.sheets({ version: 'v4', auth: authClient });
  const sheetId = await ensureSheet(authClient);

  // write headers
  await sheets.spreadsheets.values.update({
    spreadsheetId: sheetId,
    range: 'Audit Results!A1:G1',
    valueInputOption: 'RAW',
    requestBody: { values: [['URL','Existing Schemas','Status','Missing Fields','Recommended Schemas','Priority','Notes']] }
  });

  const auditRows = [];
  for (const item of rowsData) {
    const existing = (item.page.jsonld && item.page.jsonld.length) ? item.page.jsonld.map(j => j['@type']||j['type']||'JSON-LD').join(', ') : 'None';
    const missing = (item.analysis.recommendations||[]).map(r => (r.missingFields||[]).join(', ')).join('; ');
    const recommended = (item.analysis.recommendations||[]).map(r => r.type).join(', ');
    const priority = (item.analysis.recommendations||[]).map(r => r.priority || '').join('; ');
    auditRows.push([item.url, existing, item.page.status || '', missing, recommended, priority, '']);
  }
  await sheets.spreadsheets.values.append({
    spreadsheetId: sheetId,
    range: 'Audit Results!A2',
    valueInputOption: 'RAW',
    requestBody: { values: auditRows }
  });

  // Generated Schemas
  await sheets.spreadsheets.values.update({
    spreadsheetId: sheetId,
    range: 'Generated Schemas!A1:F1',
    valueInputOption: 'RAW',
    requestBody: { values: [['URL','Schema Type','Action Taken','JSON-LD','Status','Notes']] }
  });
  const genRows = [];
  for (const item of rowsData) {
    for (const r of (item.analysis.recommendations || [])) {
      genRows.push([item.url, r.type, 'Generated', flattenJsonLd(r.jsonld), 'Implemented', '']);
    }
  }
  if (genRows.length) {
    await sheets.spreadsheets.values.append({
      spreadsheetId: sheetId,
      range: 'Generated Schemas!A2',
      valueInputOption: 'RAW',
      requestBody: { values: genRows }
    });
  }

  // Before/After stub: read backups and show summary (simple)
  await sheets.spreadsheets.values.update({
    spreadsheetId: sheetId,
    range: 'Before/After!A1:D1',
    valueInputOption: 'RAW',
    requestBody: { values: [['URL','Before','After','Improvement']] }
  });
  // We will log minimal rows indicating "Before: had X, After: added Y"
  const beforeRows = [];
  for (const item of rowsData) {
    const before = (item.page.jsonld||[]).map(j => j['@type']||'JSON-LD').join(', ') || 'None';
    const after = (item.analysis.recommendations||[]).map(r => r.type).join(', ') || 'None';
    const improvement = 'Completeness + ' + (item.analysis.recommendations?.length || 0);
    beforeRows.push([item.url, before, after, improvement]);
  }
  if (beforeRows.length) {
    await sheets.spreadsheets.values.append({
      spreadsheetId: sheetId,
      range: 'Before/After!A2',
      valueInputOption: 'RAW',
      requestBody: { values: beforeRows }
    });
  }

  console.log('Sheet populated:', sheetId);
  console.log('Open it: https://docs.google.com/spreadsheets/d/' + sheetId);
  // print ID for persistence
  fs.writeFileSync('sheet-id.txt', sheetId);
}

if (process.argv[1] && process.argv[1].endsWith('sheets-push.js')) {
  main().catch(e=>{ console.error(e); process.exit(1); });
}
export default {};
