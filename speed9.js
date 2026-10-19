const fs = require('fs');
const path = 'pages/home.html';
let content = fs.readFileSync(path, 'utf8');

const startStr = 'async function init() {';
const endStr = 'function updateStatsBar() {';

const startIndex = content.indexOf(startStr);
const endIndex = content.indexOf(endStr);

if (startIndex === -1 || endIndex === -1) {
  console.log('❌ Could not find function boundaries.');
  process.exit(1);
}

const newFunction = `async function init() {
      // 1. INSTANT LOAD from cache
      const cachedFeed = localStorage.getItem("sidf_feed_cache");
      if (cachedFeed) {
        try {
          const parsed = JSON.parse(cachedFeed);
          allPosts = parsed.posts || [];
          allVotes = parsed.votes || {};
          allComments = parsed.comments || {};
          currentUserCache = parsed.user || null;
          window.currentUserCache = currentUserCache;
          
          updateStatsBar();
          updateWelcomeCard();
          await renderFeed(); // Render instantly
        } catch(e) {}
      } else {
        if (typeof showPostSkeletons === "function") {
          showPostSkeletons("homePosts", 5);
        }
      }
      
      // 2. FETCH FRESH DATA in background
      try {
        const [profile, posts, votes, commentsData, avatarData] = await Promise.all([
          getUserProfile(),
          getPosts(),
          getMyVotes(),
          _sb.from("comments").select("post_id"),
          _sb.from("profiles").select("username, avatar_url, display_name")
        ]);

        currentUserCache = profile;
        window.currentUserCache = profile;
        allPosts = posts || [];
        allVotes = votes || {};
        
        if (commentsData.data) {
          commentsData.data.forEach(function(c) {
            allComments[c.post_id] = (allComments[c.post_id] || 0) + 1;
          });
        }

        if (avatarData.data) {
           const cache = {};
           avatarData.data.forEach(p => { if(p.avatar_url) cache[p.username] = p.avatar_url; });
           if (typeof _avatarUrlCache !== 'undefined') _avatarUrlCache = cache;
        }

        // Save to cache for next time
        localStorage.setItem("sidf_feed_cache", JSON.stringify({
          posts: allPosts,
          votes: allVotes,
          comments: allComments,
          user: currentUserCache,
          timestamp: Date.now()
        }));

        await renderNavbarAuth();
        if (typeof attachLogoBehavior === "function") await attachLogoBehavior();
        
        updateStatsBar();
        updateWelcomeCard();
        
        await renderFeed(); // Re-render with fresh data
      } catch (e) {
        console.error("Init failed:", e);
        if (document.getElementById("homePosts").innerHTML.includes("Loading")) {
           document.getElementById("homePosts").innerHTML = '<p class="empty-msg">Failed to load posts.</p>';
        }
      }
    }

    `;

content = content.slice(0, startIndex) + newFunction + content.slice(endIndex);
fs.writeFileSync(path, content, 'utf8');
console.log('✅ Added localStorage caching for instant loads.');
