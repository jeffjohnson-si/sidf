const fs = require('fs');
const path = 'js/app.js';
let content = fs.readFileSync(path, 'utf8');

// 1. Update the openNotification function signature
if (content.includes('async function openNotification(id, postId, commentId) {')) {
  content = content.replace(
    'async function openNotification(id, postId, commentId) {',
    'async function openNotification(id, postId, commentId, actorUsername, type) {'
  );
  console.log('✅ Updated openNotification signature.');
}

// 2. Add the profile redirect logic
if (content.includes('if (!postId) return;')) {
  content = content.replace(
    'if (!postId) return;',
    `if (type === "follow" && actorUsername) {\n    window.location.href = "profile.html?u=" + encodeURIComponent(actorUsername);\n    return;\n  }\n  if (!postId) return;`
  );
  console.log('✅ Added profile redirect for follow notifications.');
}

// 3. Update the onclick handler in the bell dropdown
// We find the exact string and replace it
const oldOnClick = 'onclick="openNotification(\\\'' + n.id + '\\\', \\\'' + n.post_id + '\\\', \\\'' + (n.comment_id || \\'\\') + '\\\')"';
const newOnClick = 'onclick="openNotification(\\\'' + n.id + '\\\', \\\'' + n.post_id + '\\\', \\\'' + (n.comment_id || \\'\\') + '\\\', \\\'' + n.actor_username + '\\\', \\\'' + n.type + '\\\')"';

if (content.includes(oldOnClick)) {
  content = content.replace(oldOnClick, newOnClick);
  console.log('✅ Updated notification click handler to pass username and type.');
} else {
  // Fallback for slight spacing differences
  const regex = /onclick="openNotification\('([^']+)', '([^']+)', '([^']+)'\)"/g;
  content = content.replace(regex, `onclick="openNotification('$1', '$2', '$3', ' + n.actor_username + ', ' + n.type + ')"`);
  console.log('✅ Updated notification click handler (via fallback).');
}

fs.writeFileSync(path, content, 'utf8');
console.log('✅ Done!');
