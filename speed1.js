const fs = require('fs');
const path = 'js/app.js';
let content = fs.readFileSync(path, 'utf8');

// Find the renderPostCard function
const startStr = 'async function renderPostCard(post, commentCount, myVote) {';
const endStr = 'async function renderPostList(posts, containerId) {';

const startIndex = content.indexOf(startStr);
const endIndex = content.indexOf(endStr);

if (startIndex === -1 || endIndex === -1) {
  console.log('❌ Could not find function boundaries.');
  process.exit(1);
}

const newFunction = `async function renderPostCard(post, commentCount, myVote, followedIds) {
  const cat = CATEGORIES[post.category] || { title: post.category };
  const count = (commentCount !== undefined) ? commentCount : 0;
  const score = (post.live_score !== undefined && post.live_score !== null) ? post.live_score : (post.votes || 0);

  let scoreClass = "vote-neutral";
  let scoreLabel = "0";
  if (score > 0) { scoreClass = "vote-positive"; scoreLabel = "+" + score; }
  else if (score < 0) { scoreClass = "vote-negative"; scoreLabel = "" + score; }

  let voteBtnLabel = "Vote";
  let voteBtnClass = "vote-btn-new";
  if (myVote === "agree") { voteBtnLabel = "Agreed"; voteBtnClass += " voted-agree"; }
  else if (myVote === "disagree") { voteBtnLabel = "Disagreed"; voteBtnClass += " voted-disagree"; }

  let isAuthor = false;
  try {
    const user = await getCurrentUser();
    isAuthor = user && post.author_id === user.id;
  } catch (e) { /* not logged in */ }

  const deleteBtn = isAuthor
    ? '<button class="delete-btn" title="Delete post" onclick="handleDeletePost(\\'' + post.id + '\\', event)">Delete</button>'
    : '';
  const editBtn = isAuthor
    ? '<button class="edit-btn" title="Edit post" onclick="event.stopPropagation(); event.preventDefault(); openEditModal(\\'' + post.id + '\\')">Edit</button>'
    : '';

  const avatarHTML = renderAvatar(post.author_username, "sm", null, getCachedAvatarUrl(post.author_username));

  // --- FAST FOLLOW CHECK ---
  let followBtnHTML = "";
  if (followedIds && followedIds.has(post.author_id)) {
    followBtnHTML = '<button class="feed-follow-btn following" onclick="toggleFeedFollow(event, \\'' + post.author_id + '\\', this)">Following</button>';
  } else if (followedIds && post.author_id !== currentUserCache?.id) {
    followBtnHTML = '<button class="feed-follow-btn" onclick="toggleFeedFollow(event, \\'' + post.author_id + '\\', this)">+ Follow</button>';
  }

  return '<div class="post-card" data-post-id="' + post.id + '">' +
    '<div class="post-vote-col">' +
      '<button class="' + voteBtnClass + '" onclick="event.stopPropagation(); openVotePopup(\\'' + post.id + '\\', \\'' + (myVote || "") + '\\', this)">' +
        Icons.vote + '<span>' + voteBtnLabel + '</span>' +
      '</button>' +
      '<div class="post-score ' + scoreClass + '">' + scoreLabel + '</div>' +
    '</div>' +
    '<div class="post-content" onclick="window.location.href=\\'post.html?id=' + post.id + '\\'" style="cursor:pointer;">' +
      '<div class="post-header">' +
        categoryBadge(post.category) +
        '<div class="post-header-actions">' +
          buildSaveButton(post.id) +
          editBtn +
          deleteBtn +
          buildReportButton("post", post.id) +
        '</div>' +
      '</div>' +
      '<h4>' + escapeHTML(post.title) + '</h4>' +
      (post.content ? 
        '<div class="post-content-wrap">' +
          '<p class="post-content-preview">' + escapeHTML(post.content.slice(0, 150)) + (post.content.length > 150 ? '…' : '') + '</p>' +
          (post.content.length > 150 ? 
            '<div class="post-content-full" style="display:none;">' + escapeHTML(post.content) + '</div>' +
            '<button class="read-more-btn" onclick="toggleReadMore(event, this)">Read more</button>' 
          : '') +
        '</div>' 
      : '') +
      (post.image_url ? '<div class="post-image-wrap" onclick="event.stopPropagation(); openLightbox(\\'' + post.image_url + '\\')"><img class="post-image" src="' + post.image_url + '" alt="" loading="lazy"></div>' : '') +
      '<p class="post-meta">' +
        '<a class="post-author-chip" href="profile.html?u=' + encodeURIComponent(post.author_username) + '" onclick="event.stopPropagation();">' +
          avatarHTML + '<span>' + escapeHTML(getAuthorDisplayName(post)) + '</span>' + followBtnHTML +
        '</a>' +
        '<span>' + Icons.clock + ' ' + timeAgo(post.created_at) + '</span>' +
        '<span>' + Icons.comment + ' ' + count + ' comment' + (count === 1 ? '' : 's') + '</span>' +
        '<span>' + Icons.user + ' ' + formatViewCount(post.views || 0) + ' view' + ((post.views || 0) === 1 ? '' : 's') + '</span>' +
      '</p>' +
    '</div>' +
  '</div>';
}

`;

content = content.slice(0, startIndex) + newFunction + content.slice(endIndex);
fs.writeFileSync(path, content, 'utf8');
console.log('✅ Rewrote renderPostCard for speed.');
