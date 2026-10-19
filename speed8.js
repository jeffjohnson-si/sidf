const fs = require('fs');
const path = 'js/app.js';
let content = fs.readFileSync(path, 'utf8');

const oldCode = `async function getCurrentUser() {
  const { data } = await _sb.auth.getUser();
  return data ? data.user : null;
}`;

const newCode = `let _cachedUser = null;
async function getCurrentUser() {
  if (_cachedUser !== null) return _cachedUser;
  const { data } = await _sb.auth.getUser();
  _cachedUser = data ? data.user : null;
  return _cachedUser;
}`;

if (content.includes(oldCode)) {
  content = content.replace(oldCode, newCode);
  fs.writeFileSync(path, content, 'utf8');
  console.log('✅ Cached getCurrentUser session');
} else {
  console.log('❌ Could not find getCurrentUser pattern.');
}
