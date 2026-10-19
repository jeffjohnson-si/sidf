const fs = require('fs');
const path = 'pages/home.html';
let content = fs.readFileSync(path, 'utf8');

const startStr = 'async function init() {';
const endStr = '// Wire Tabs';

const startIndex = content.indexOf(startStr);
const endIndex = content.indexOf(endStr);

if (startIndex === -1 || endIndex === -1) {
  console.log('❌ Could not find function boundaries.');
  process.exit(1);
}

const newFunction = `async function init() {
      if (typeof showPostSkeletons === "function") {
        showPostSkeletons("homePosts", 5);
      }
      
      try {
        // 1. Fetch everything ONCE in parallel
        const [profile, posts, votes, commentsData, avatarData] = await Promise.all([
          getUserProfile(),
          getPosts(),
          getMyVotes(),
          _sb.from("comments").select("post_id"),
          _sb.from("profiles").select("username, avatar_url, display_name")
        ]);

        currentUserCache = profile;
        window.currentUserCache = profile; // Make it globally available for renderPostCard
        allPosts = posts || [];
        allVotes = votes || {};
        
        // Build comment count map
        if (commentsData.data) {
          commentsData.data.forEach(function(c) {
            allComments[c.post_id] = (allComments[c.post_id] || 0) + 1;
          });
        }

        // Populate avatar cache instantly
        if (avatarData.data) {
           const cache = {};
           avatarData.data.forEach(p => { if(p.avatar_url) cache[p.username] = p.avatar_url; });
           if (typeof _avatarUrlCache !== 'undefined') _avatarUrlCache = cache;
        }

        // Render Navbar
        await renderNavbarAuth();
        if (typeof attachLogoBehavior === "function") await attachLogoBehavior();
        
        updateStatsBar();
        updateWelcomeCard();
        
        // 2. Render the feed (this will now be instant because no awaits inside)
        await renderFeed();
      } catch (e) {
        console.error("Init failed:", e);
        document.getElementById("homePosts").innerHTML = '<p class="empty-msg">Failed to load posts.</p>';
      }
    }

    `;

content = content.slice(0, startIndex) + newFunction + content.slice(endIndex);
fs.writeFileSync(path, content, 'utf8');
console.log('✅ Optimized home.html init()');
