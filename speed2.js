const fs = require('fs');
const path = 'pages/home.html';
let content = fs.readFileSync(path, 'utf8');

// Find the renderFeed function
const startStr = 'async function renderFeed() {';
const endStr = '// Bulletproof injection - runs after cards are in DOM';

const startIndex = content.indexOf(startStr);
const endIndex = content.indexOf(endStr);

if (startIndex === -1 || endIndex === -1) {
  console.log('❌ Could not find function boundaries.');
  process.exit(1);
}

const newFunction = `async function renderFeed() {
      const container = document.getElementById("homePosts");
      if (!container) return;

      let filtered = allPosts.slice();

      // Filter by category
      if (currentCategory !== "all") {
        filtered = filtered.filter(function(p) { return p.category === currentCategory; });
      }

      // Fetch followed IDs ONCE for the whole feed
      let followedIds = new Set();
      if (currentUserCache) {
        const { data: follows } = await _sb.from("follows").select("following_id").eq("follower_id", currentUserCache.id);
        (follows || []).forEach(f => followedIds.add(f.following_id));
      }

      // Filter for Following Feed
      if (currentSort === "following") {
        if (!currentUserCache) {
          filtered = []; 
        } else {
          filtered = filtered.filter(function(p) { return followedIds.has(p.author_id) || p.author_id === currentUserCache.id; });
        }
      }

      // Sort
      if (currentSort === "agreed") {
        filtered = filtered.filter(function(p) { return (p.votes || 0) > 0; });
        filtered.sort(function(a, b) { return (b.votes || 0) - (a.votes || 0); });
      } else if (currentSort === "disagreed") {
        filtered = filtered.filter(function(p) { return (p.votes || 0) < 0; });
        filtered.sort(function(a, b) { return (a.votes || 0) - (b.votes || 0); });
      } else if (currentSort === "discussed") {
        filtered = filtered.filter(function(p) { return (allComments[p.id] || 0) > 0; });
        filtered.sort(function(a, b) { return (allComments[b.id] || 0) - (allComments[a.id] || 0); });
      } else {
        filtered.sort(function(a, b) { return new Date(b.created_at) - new Date(a.created_at); });
      }

      if (!filtered.length) {
        container.innerHTML = '<p class="empty-msg">No posts yet. Be the first to post!</p>';
        return;
      }

      // Build card HTML passing followedIds
      const cards = await Promise.all(filtered.map(async function(p) {
        return await renderPostCard(p, allComments[p.id] || 0, allVotes[p.id], followedIds);
      }));

      container.innerHTML = cards.join("");
    }

    `;

content = content.slice(0, startIndex) + newFunction + content.slice(endIndex);
fs.writeFileSync(path, content, 'utf8');
console.log('✅ Rewrote renderFeed for speed.');
