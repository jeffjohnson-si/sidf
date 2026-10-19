const fs = require('fs');
const path = 'js/app.js';
let content = fs.readFileSync(path, 'utf8');

const oldCode = `async function isCurrentUserAdmin() {
  const user = await getCurrentUser();
  if (!user) return false;
  const { data, error } = await _sb.from("profiles")
    .select("is_admin")
    .eq("id", user.id)
    .single();
  if (error || !data) return false;
  return data.is_admin === true;
}`;

const newCode = `let _isAdminCache = null;
async function isCurrentUserAdmin() {
  if (_isAdminCache !== null) return _isAdminCache;
  const user = await getCurrentUser();
  if (!user) return false;
  const { data, error } = await _sb.from("profiles")
    .select("is_admin")
    .eq("id", user.id)
    .single();
  if (error || !data) return false;
  _isAdminCache = (data.is_admin === true);
  return _isAdminCache;
}`;

if (content.includes(oldCode)) {
  content = content.replace(oldCode, newCode);
  fs.writeFileSync(path, content, 'utf8');
  console.log('✅ Cached isCurrentUserAdmin result to stop duplicate requests.');
} else {
  console.log('❌ Could not find isCurrentUserAdmin pattern.');
}
