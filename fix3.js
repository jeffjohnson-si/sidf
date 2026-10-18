const fs = require('fs');
const path = 'js/app.js';
let content = fs.readFileSync(path, 'utf8');

// Insert the follow logic right before the return statement in renderPostCard
const target = "const avatarHTML = renderAvatar(post.author_username, \"sm\", null, getCachedAvatarUrl(post.author_username));";
const followLogic = `
  const avatarHTML = renderAvatar(post.author_username, "sm", null, getCachedAvatarUrl(post.author_username));

  let followBtnHTML = "";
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
  } catch(e) {}

  const followBtnString = followBtnHTML;
`;

if (!content.includes('let followBtnHTML')) {
  content = content.replace(target, followLogic);
  // Add the string next to the author name
  content = content.replace("avatarHTML + '<span>' + escapeHTML(getAuthorDisplayName(post)) + '</span>' +", "avatarHTML + '<span>' + escapeHTML(getAuthorDisplayName(post)) + '</span>' + followBtnString +");
  
  // Append the toggle function at the very bottom
  content += `

async function toggleFeedFollow(e, authorId, btn) {
  e.stopPropagation();
  e.preventDefault();
  const user = await getCurrentUser();
  if (!user) { window.location.href = "login.html"; return; }
  btn.disabled = true;
  const isFollowing = btn.classList.contains("following");
  try {
    if (isFollowing) {
      await _sb.from("follows").delete().eq("follower_id", user.id).eq("following_id", authorId);
      btn.textContent = "+ Follow";
      btn.classList.remove("following");
    } else {
      await _sb.from("follows").insert({ follower_id: user.id, following_id: authorId });
      btn.textContent = "Following";
      btn.classList.add("following");
    }
  } catch (err) { console.warn("Follow toggle failed:", err); }
  btn.disabled = false;
}
window.toggleFeedFollow = toggleFeedFollow;
`;
  fs.writeFileSync(path, content, 'utf8');
  console.log('✅ Follow button logic injected successfully.');
} else {
  console.log('✅ Follow logic already exists.');
}
