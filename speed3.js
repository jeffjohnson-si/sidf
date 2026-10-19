const fs = require('fs');
const path = 'pages/home.html';
let content = fs.readFileSync(path, 'utf8');

const old = `if (typeof showPostSkeletons === "function") {
        showPostSkeletons("homePosts", 3);
      }`;

const newCode = `if (typeof showPostSkeletons === "function") {
        showPostSkeletons("homePosts", 5);
      }`;

if (content.includes(old)) {
  content = content.replace(old, newCode);
  fs.writeFileSync(path, content, 'utf8');
  console.log('✅ Increased skeleton count to 5');
} else {
  console.log('⚠️ Could not find skeleton code');
}
