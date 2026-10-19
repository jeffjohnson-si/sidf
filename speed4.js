const fs = require('fs');
const path = 'js/app.js';
let content = fs.readFileSync(path, 'utf8');

// Find the function and replace the slow bits
const oldCode = `  let isAuthor = false;
  try {
    const user = await getCurrentUser();
    isAuthor = user && post.author_id === user.id;
  } catch (e) { /* not logged in */ }`;

const newCode = `  // Removed the await getCurrentUser() here to fix the massive N+1 slow down
  const isAuthor = currentUserCache && post.author_id === currentUserCache.id;`;

if (content.includes(oldCode)) {
  content = content.replace(oldCode, newCode);
  
  // Also remove the await from the follow button check
  const oldFollow = `  let followBtnHTML = "";
  try {
    const _u = await getCurrentUser();
    if (_u && _u.id !== post.author_id) {
      const { data: _f } = await _sb.from("follows").select("id").eq("follower_id", _u.id).eq("following_id", post.author_id).maybeSingle();
      if (_f) {
        followBtnHTML = '<button class="feed-follow-btn following" onclick="toggleFeedFollow(event, \\'' + post.author_id + '\\', this)">Following</button>';
      } else {
        followBtnHTML = '<button class="feed-follow-btn" onclick="toggleFeedFollow(event, \\'' + post.author_id + '\\', this)">+ Follow</button>';
      }
    }
  } catch(e) {}`;
  
  const newFollow = `  let followBtnHTML = "";
  if (followedIds && followedIds.has(post.author_id)) {
    followBtnHTML = '<button class="feed-follow-btn following" onclick="toggleFeedFollow(event, \\'' + post.author_id + '\\', this)">Following</button>';
  } else if (followedIds && currentUserCache && post.author_id !== currentUserCache.id) {
    followBtnHTML = '<button class="feed-follow-btn" onclick="toggleFeedFollow(event, \\'' + post.author_id + '\\', this)">+ Follow</button>';
  }`;

  if (content.includes(oldFollow)) {
     content = content.replace(oldFollow, newFollow);
  }
  
  fs.writeFileSync(path, content, 'utf8');
  console.log('✅ Removed the slow database calls from renderPostCard.');
} else {
  console.log('❌ Could not find the slow code pattern.');
}
