// validate-jsonld.js
import Ajv from 'ajv';
const ajv = new Ajv();
export function isValidJsonLd(obj) {
  // very light validation: must be object with @context and @type
  if (!obj || typeof obj !== 'object') return false;
  if (!('@context' in obj) || !('@type' in obj)) return false;
  return true;
}