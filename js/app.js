/* =========================================================
   SIDF — Cloud Edition (Supabase)
   All posts, comments, votes, and accounts live in Supabase.
   ========================================================= */

/* ---------- SUPABASE CLIENT ---------- */
const _sb = supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});

const CATEGORIES = {
  politics:      { title: "Politics",         icon: "politics" },
  economy:       { title: "Economy",          icon: "economy" },
  education:     { title: "Education",        icon: "education" },
  sports:        { title: "Sports",           icon: "sports" },
  jokes:         { title: "Jokes & Memes",    icon: "jokes" },
  gender:        { title: "Gender",           icon: "gender" },
  health:        { title: "Health & Fitness", icon: "health" },
  news:          { title: "News",             icon: "news" },
  entertainment: { title: "Entertainment",    icon: "entertainment" },
};

function categoryBadge(catKey) {
  const cat = CATEGORIES[catKey] || { title: catKey, icon: null };
  const iconSvg = cat.icon && Icons[cat.icon] ? Icons[cat.icon] : "";
  return '<span class="post-category">' + iconSvg + ' r/' + cat.title + '</span>';
}

/* ---------- AUTH ---------- */
let _cachedUser;
let _currentUserRequest = null;
async function getCurrentUser() {
  if (_cachedUser !== undefined) return _cachedUser;
  if (!_currentUserRequest) {
    _currentUserRequest = _sb.auth.getUser()
      .then(function(result) {
        _cachedUser = result.data ? result.data.user : null;
        return _cachedUser;
      })
      .finally(function() {
        _currentUserRequest = null;
      });
  }
  return _currentUserRequest;
}

async function getUserProfile() {
  const user = await getCurrentUser();
  if (!user) return null;
  const { data } = await _sb.from("profiles").select("username, avatar_url, display_name").eq("id", user.id).single();
  return data ? { id: user.id, username: data.username, email: user.email, avatar_url: data.avatar_url, display_name: data.display_name } : null;
}

async function signUp(displayName, username, email, password) {
  const normalizedDisplayName = (displayName || "").trim().replace(/\s+/g, " ");
  if (!/^[\p{L}]+(?: [\p{L}]+)*$/u.test(normalizedDisplayName)) {
    return { ok: false, error: "Name can contain letters and spaces only." };
  }
  if (normalizedDisplayName.length > 40) {
    return { ok: false, error: "Name must be 40 characters or fewer." };
  }

  const normalizedUsername = (username || "").trim().toLowerCase();
  if (!/^[a-z0-9_]{3,30}$/.test(normalizedUsername)) {
    return { ok: false, error: "Username must be 3-30 characters and use only letters, numbers, or underscores." };
  }
  if (typeof password !== "string" || password.length < 8) {
    return { ok: false, error: "Password must be at least 8 characters." };
  }

  const { data, error } = await _sb.auth.signUp({
    email: email,
    password: password,
    options: {
      data: { username: normalizedUsername, display_name: normalizedDisplayName },
      emailRedirectTo: new URL("home.html", window.location.href).href
    }
  });
  if (error) return { ok: false, error: error.message };
  _cachedUser = undefined;
  return { ok: true, needsConfirmation: !data.session };
}

async function logIn(email, password) {
  const { error } = await _sb.auth.signInWithPassword({ email: email, password: password });
  if (error) return { ok: false, error: error.message };
  _cachedUser = undefined;
  return { ok: true };
}

async function logOut() {
  const { error } = await _sb.auth.signOut();
  if (error) throw error;
  _cachedUser = undefined;
}

/* ---------- POSTS ---------- */
function applyPostVoteCounts(posts, votes) {
  const counts = {};
  (votes || []).forEach(function(v) {
    if (!counts[v.post_id]) counts[v.post_id] = { likes: 0, dislikes: 0 };
    if (v.vote_type === "agree") counts[v.post_id].likes++;
    else if (v.vote_type === "disagree") counts[v.post_id].dislikes++;
  });

  posts.forEach(function(post) {
    const postCounts = counts[post.id] || { likes: 0, dislikes: 0 };
    post.likes_count = postCounts.likes;
    post.dislikes_count = postCounts.dislikes;
    post.votes = postCounts.likes - postCounts.dislikes;
    post.live_score = post.votes;
  });
}

async function getPostCommentCounts(postIds) {
  const counts = {};
  if (!postIds || !postIds.length) return counts;

  const { data, error } = await _sb.from("comments").select("post_id").in("post_id", postIds);
  if (error) {
    console.error("Could not load post comment counts:", error);
    return counts;
  }

  (data || []).forEach(function(comment) {
    counts[comment.post_id] = (counts[comment.post_id] || 0) + 1;
  });
  return counts;
}

async function getPosts(category) {
  let query = _sb.from("posts").select("*").order("created_at", { ascending: false });
  if (category) query = query.eq("category", category);
  const { data: posts, error } = await query;
  if (error) { console.error(error); return []; }
  if (!posts || !posts.length) return [];

  const postIds = posts.map(function(p) { return p.id; });
  const authorIds = [...new Set(posts.map(function(p) { return p.author_id; }))];
  const [bannedIds, votesResult, profilesResult, commentCounts] = await Promise.all([
    getBannedUserIds(),
    _sb.from("votes").select("post_id, vote_type").in("post_id", postIds),
    _sb.from("profiles")
      .select("id, username, display_name, avatar_url, avatar_color")
      .in("id", authorIds),
    getPostCommentCounts(postIds)
  ]);

  if (votesResult.error) console.error("Could not load post votes:", votesResult.error);
  if (profilesResult.error) console.error("Could not load post author profiles:", profilesResult.error);

  const filteredPosts = posts.filter(function(p) { return !bannedIds.has(p.author_id); });
  if (!filteredPosts.length) return [];

  applyPostVoteCounts(filteredPosts, votesResult.data);
  filteredPosts.forEach(function(post) {
    post.comments_count = commentCounts[post.id] || 0;
  });

  const profileMap = {};
  (profilesResult.data || []).forEach(function(profile) { profileMap[profile.id] = profile; });
  filteredPosts.forEach(function(post) {
    const profile = profileMap[post.author_id];
    if (!profile) return;
    post.author_username = profile.username;
    post.author_display_name = profile.display_name;
    post.author_avatar_url = profile.avatar_url;
    post.author_avatar_color = profile.avatar_color;
  });

  return filteredPosts;
}

async function getPost(id) {
  const [postResult, bannedIds] = await Promise.all([
    _sb.from("posts").select("*").eq("id", id).maybeSingle(),
    getBannedUserIds()
  ]);
  const data = postResult.data;
  if (postResult.error || !data) return null;
  if (bannedIds.has(data.author_id)) return null;

  const [profileResult, votesResult] = await Promise.all([
    _sb.from("profiles")
      .select("username, display_name, avatar_url, avatar_color")
      .eq("id", data.author_id)
      .maybeSingle(),
    _sb.from("votes").select("post_id, vote_type").eq("post_id", id)
  ]);

  if (profileResult.error) console.error("Could not load post author profile:", profileResult.error);
  if (profileResult.data) {
    data.author_username = profileResult.data.username;
    data.author_display_name = profileResult.data.display_name;
    data.author_avatar_url = profileResult.data.avatar_url;
    data.author_avatar_color = profileResult.data.avatar_color;
  }

  const votes = votesResult.data;
  const votesError = votesResult.error;
  if (votesError) console.error("Could not load post votes:", votesError);
  applyPostVoteCounts([data], votes);
  
  return data;
}

async function addPost(info) {
  const insertData = {
    category: info.category,
    title: info.title,
    author_id: info.author_id,
    author_username: info.author_username
  };
  if (info.image_url) insertData.image_url = info.image_url;
  if (info.content) insertData.content = info.content.slice(0, 5000);

  const { data, error } = await _sb.from("posts")
    .insert(insertData)
    .select()
    .single();
  if (error) { console.error(error); return null; }

  try {
    const requestPush = function() {
      return _sb.functions.invoke("notify-new-post", { body: { postId: data.id } });
    };
    let { error: pushError } = await requestPush();
    if (pushError) {
      console.warn("New-post push notification request failed; retrying once:", pushError);
      await new Promise(function(resolve) { setTimeout(resolve, 750); });
      ({ error: pushError } = await requestPush());
    }
    if (pushError) console.error("Could not send new-post push notifications:", pushError);
  } catch (pushError) {
    console.error("Could not send new-post push notifications:", pushError);
  }
  return data;
}

/* ---------- VOTES ---------- */
async function getMyVotes() {
  const user = await getCurrentUser();
  if (!user) return {};
  const { data } = await _sb.from("votes").select("post_id, vote_type").eq("user_id", user.id);
  const map = {};
  (data || []).forEach(function(v) { map[v.post_id] = v.vote_type; });
  return map;
}



/* ---------- COMMENTS ---------- */
async function getComments(postId) {
  const { data, error } = await _sb.from("comments")
    .select("*").eq("post_id", postId).order("created_at", { ascending: false });
  if (error) { console.error(error); return []; }
  const bannedIds = await getBannedUserIds();
  return (data || []).map(function(c) {
    if (bannedIds.has(c.author_id)) {
      return Object.assign({}, c, {
        text: "[removed by moderator]",
        author_username: "banned-user",
        author_display_name: "[banned user]",
        _isBanned: true
      });
    }
    return c;
  });
}

async function addComment(postId, authorId, authorUsername, text) {
  const { data, error } = await _sb.from("comments")
    .insert({
      post_id: postId,
      author_id: authorId,
      author_username: authorUsername,
      text: text
    })
    .select()
    .single();
  if (error) { console.error(error); return null; }

  try {
    // 1. Notify post author
    const { data: post } = await _sb.from("posts").select("author_id").eq("id", postId).single();
    if (post && post.author_id && post.author_id !== authorId) {
      await createNotification({
        userId: post.author_id, actorId: authorId, actorUsername: authorUsername,
        type: "comment_on_post", postId: postId, commentId: data.id, preview: text
      });
    }

    // 2. Notify @mentioned users
    const mentions = extractMentions(text);
    for (const u of mentions) {
      if (u.toLowerCase() === authorUsername.toLowerCase()) continue;
      await notifyUserByUsername(u, {
        actorId: authorId, actorUsername: authorUsername, type: "mention",
        postId: postId, commentId: data.id, preview: text
      });
    }
  } catch (e) { console.warn("Notification trigger failed:", e); }

  return data;
}

/* ---------- DELETE ---------- */
async function deletePost(postId) {
  const user = await getCurrentUser();
  if (!user) return false;

  const { data: post, error: lookupError } = await _sb.from("posts")
    .select("author_id")
    .eq("id", postId)
    .maybeSingle();
  if (lookupError) {
    console.error("Could not verify post ownership:", lookupError);
    alert("Could not verify post ownership. Please try again.");
    return false;
  }
  if (!post) {
    alert("Post not found.");
    return false;
  }
  if (post.author_id !== user.id) {
    alert("You can only delete your own posts.");
    return false;
  }

  const confirmed = await showConfirm({
    title: "Delete Post",
    message: "Are you sure you want to delete this post? This cannot be undone.",
    confirmText: "Delete",
    confirmStyle: "danger"
  });
  if (!confirmed) return false;
  const { data: deleted, error } = await _sb.from("posts")
    .delete()
    .eq("id", postId)
    .eq("author_id", user.id)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("Post delete failed:", error);
    alert("Could not delete post: " + error.message);
    return false;
  }
  if (!deleted) {
    alert("Post was not deleted. You may no longer have permission to delete it.");
    return false;
  }
  try {
    localStorage.removeItem("sidf_feed_cache");
  } catch (error) {
    console.warn("Could not clear cached feed after deleting post:", error);
  }
  return true;
}

async function deleteComment(commentId) {
  const confirmed = await showConfirm({
    title: "Delete Comment",
    message: "Are you sure you want to delete this comment?",
    confirmText: "Delete",
    confirmStyle: "danger"
  });
  if (!confirmed) return false;
  const { error } = await _sb.from("comments").delete().eq("id", commentId);
  if (error) { console.error(error); alert("Could not delete comment: " + error.message); return false; }
  return true;
}

async function handleDeletePost(postId, event) {
  if (event) event.stopPropagation();
  const ok = await deletePost(postId);
  if (ok) {
    const card = document.querySelector('.post-card[data-post-id="' + postId + '"]');
    if (card && card.closest("#postDetail")) {
      window.location.replace("home.html");
      return;
    }
    if (card) card.remove();
  }
}

async function handleDeleteComment(commentId, postId) {
  const ok = await deleteComment(commentId);
  if (ok && typeof window.reloadComments === "function") {
    window.reloadComments();
  }
}

/* ---------- HELPERS ---------- */
function escapeHTML(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML.replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function safeImageUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value, window.location.href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch (error) {
    return "";
  }
}

function timeAgo(ts) {
  const s = Math.floor((Date.now() - new Date(ts).getTime()) / 1000);
  if (s < 60) return s + "s ago";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  return Math.floor(s / 86400) + "d ago";
}

function handlePostCardClick(event, postId) {
  if (event.target.closest("a, button, input, select, textarea, [contenteditable='true']")) return;
  window.location.href = "post.html?id=" + encodeURIComponent(postId);
}

async function renderPostCard(post, commentCount, myVote, followedIds) {
  const currentUser = await getCurrentUser();
  const ownerActions = buildPostOwnerActions(post, currentUser && currentUser.id);
  const score = post.votes || 0;
  let scoreClass = "";
  if (score > 0) scoreClass = "voted-like";
  else if (score < 0) scoreClass = "voted-dislike";

  let agreeClass = "";
  let disagreeClass = "";
  if (myVote === "agree") agreeClass = "voted-like";
  if (myVote === "disagree") disagreeClass = "voted-dislike";

  const likes = post.likes_count || 0;
  const dislikes = post.dislikes_count || 0;
  const comments = commentCount === undefined || commentCount === null
    ? (post.comments_count || 0)
    : commentCount;

  const cat = CATEGORIES[post.category] || { title: post.category };
  const avatar = renderAvatar(post.author_username, "sm", post.author_avatar_color, post.author_avatar_url);
  
  const imageUrl = safeImageUrl(post.image_url);
  let imageHTML = imageUrl ? '<img src="' + escapeHTML(imageUrl) + '" class="fb-post-image" alt="Post image" loading="lazy" decoding="async" role="button" tabindex="0" title="View full image" onclick="event.stopPropagation(); openLightbox(this.src)" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();event.stopPropagation();openLightbox(this.src)}">' : "";
  let contentPreview = "";
  if (post.content && post.content.trim()) {
    const plain = post.content.replace(/[#*_>\\-]/g, "").trim();
    contentPreview = '<div class="fb-post-content">' + escapeHTML(plain.substring(0, 300)) + (plain.length > 300 ? '... <span style="color:#1877F2;font-weight:600;">See more</span>' : '') + '</div>';
  }

  return '<div class="post-card fb-style" data-post-id="' + escapeHTML(post.id) + '" onclick="handlePostCardClick(event, \'' + escapeHTML(post.id) + '\')">' +
    '<div class="fb-post-header">' +
      '<div class="fb-post-header-left">' +
        '<a href="profile.html?u=' + encodeURIComponent(post.author_username) + '" onclick="event.stopPropagation();">' + avatar + '</a>' +
        '<div class="fb-post-header-info">' +
          '<a href="profile.html?u=' + encodeURIComponent(post.author_username) + '" class="fb-post-author" onclick="event.stopPropagation();">' + escapeHTML(post.author_username) + '</a>' +
          '<span class="fb-post-meta">' + timeAgo(post.created_at) + ' · r/' + cat.title + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="fb-post-header-actions">' +
      ownerActions +
      '<button class="save-btn" id="save-btn-' + escapeHTML(post.id) + '" data-post-id="' + escapeHTML(post.id) + '" aria-label="Save post" title="Save post" onclick="event.stopPropagation(); savePost(\'' + escapeHTML(post.id) + '\', this)">' +
        '<svg viewBox="0 0 24 24"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>' +
      '</button></div>' +
    '</div>' +
    
    '<div style="padding: 0 16px 12px 16px;">' +
      '<div class="fb-post-title">' + escapeHTML(post.title) + '</div>' +
      contentPreview +
    '</div>' +
    
    imageHTML +
    
    '<div class="fb-post-actions" style="display:flex; justify-content:space-around; align-items:center; padding: 8px 16px;">' +
      '<button class="fb-action-btn vote-action-btn ' + agreeClass + '" id="vote-agree-' + post.id + '" aria-label="Agree with post" title="Agree" style="padding: 8px; border-radius: 50%; display: flex; align-items: center; justify-content: center; gap: 6px; width: auto; min-width: 50px;" onclick="event.stopPropagation(); castVote(\'' + post.id + '\', \'agree\', \'' + post.author_id + '\', \'' + post.author_username + '\', this)">' +
        '<svg class="vote-arrow-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"></path><path d="m5 12 7-7 7 7"></path></svg>' +
        '<span class="vote-action-label">Agree</span>' +
        '<span id="like-count-' + post.id + '">' + formatNumber(likes) + '</span>' +
      '</button>' +
      '<button class="fb-action-btn vote-action-btn ' + disagreeClass + '" id="vote-disagree-' + post.id + '" aria-label="Disagree with post" title="Disagree" style="padding: 8px; border-radius: 50%; display: flex; align-items: center; justify-content: center; gap: 6px; width: auto; min-width: 50px;" onclick="event.stopPropagation(); castVote(\'' + post.id + '\', \'disagree\', \'' + post.author_id + '\', \'' + post.author_username + '\', this)">' +
        '<svg class="vote-arrow-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"></path><path d="m19 12-7 7-7-7"></path></svg>' +
        '<span class="vote-action-label">Disagree</span>' +
        '<span id="dislike-count-' + post.id + '">' + formatNumber(dislikes) + '</span>' +
      '</button>' +
      '<button class="fb-action-btn" style="padding: 8px 12px; border-radius: 20px; display: flex; align-items: center; justify-content: center; gap: 6px; width: auto; min-width: 56px; height: 40px;" aria-label="' + formatNumber(comments) + ' comments" onclick="event.stopPropagation(); window.location.href=\'post.html?id=' + post.id + '\'">' +
        '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>' +
        '<span id="comment-count-' + post.id + '">' + formatNumber(comments) + '</span>' +
      '</button>' +
      '<button class="fb-action-btn" style="padding: 8px; border-radius: 50%; display: flex; align-items: center; justify-content: center; width: 40px; height: 40px;" onclick="event.stopPropagation(); showShareModal(\'' + post.id + '\', \'' + escapeHTML(post.title).replace(/'/g, "\\'") + '\')">' +
        '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path><polyline points="16 6 12 2 8 6"></polyline><line x1="12" y1="2" x2="12" y2="15"></line></svg>' +
      '</button>' +
    '</div>' +
  '</div>';
}

function buildPostOwnerActions(post, currentUserId) {
  if (!post || !currentUserId || post.author_id !== currentUserId) return "";
  const postId = escapeHTML(post.id);
  return '<div class="post-owner-actions">' +
    '<button class="post-owner-btn" type="button" aria-label="Edit post" title="Edit post" onclick="event.stopPropagation(); openEditModal(\'' + postId + '\', event)">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg>' +
    '</button>' +
    '<button class="post-owner-btn post-owner-delete" type="button" aria-label="Delete post" title="Delete post" onclick="event.stopPropagation(); handleDeletePost(\'' + postId + '\', event)">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/></svg>' +
    '</button>' +
  '</div>';
}
async function renderPostList(posts, containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;

  if (!posts.length) {
    container.innerHTML = '<p class="empty-msg">No posts yet. Be the first to post!</p>';
    return;
  }

  const myVotes = await getMyVotes();

  const postIds = posts.map(function(p) { return p.id; });
  const countMap = await getPostCommentCounts(postIds);

  const cards = await Promise.all(posts.map(function(p) {
    return renderPostCard(p, countMap[p.id] || 0, myVotes[p.id]);
  }));

  container.innerHTML = cards.join("");
}

async function handleVote(postId, direction, btn) {
  await castVote(postId, direction === "up" ? "agree" : "disagree");
  window.location.reload();
}

function sortPosts(posts, mode) {
  const copy = posts.slice();
  if (mode === "trending") {
    copy.sort(function(a, b) {
      const boostA = (Date.now() - new Date(a.created_at).getTime() < 3600000) ? 10 : 0;
      const boostB = (Date.now() - new Date(b.created_at).getTime() < 3600000) ? 10 : 0;
      return (b.votes + boostB) - (a.votes + boostA);
    });
  }
  return copy;
}

/* ---------- NAVBAR AUTH ---------- */
async function renderNavbarAuth() {
    await attachLogoBehavior();
  const nav = document.querySelector(".navbar .nav-right");
  if (!nav) return;

  const existing = nav.querySelector(".nav-auth-block");
  if (existing) {
    if (existing._outsideClickHandler) {
      document.removeEventListener("click", existing._outsideClickHandler);
    }
    existing.remove();
  }

  const block = document.createElement("div");
  block.className = "nav-auth-block";

  const user = await getUserProfile();

  if (user) {
    let navColor = null;
    let navAvatarUrl = null;
    try {
      const full = await getMyFullProfile();
      if (full && full.avatar_color) navColor = full.avatar_color;
      if (full && full.avatar_url) navAvatarUrl = full.avatar_url;
    } catch (e) { /* ignore */ }
    const avatarHTML = renderAvatar(user.username, "sm", navColor, navAvatarUrl);

    let unreadCount = 0;
    try { unreadCount = await getUnreadNotificationCount(); } catch (e) { /* ignore */ }
    const badgeHTML = unreadCount > 0
      ? '<span class="notif-badge">' + (unreadCount > 99 ? "99+" : unreadCount) + '</span>'
      : '';
    const bellIcon = (Icons && Icons.bell) ? Icons.bell : "&#128276;";
    const plusIcon = (Icons && Icons.plus) ? Icons.plus : "+";
    const logoutIcon = (Icons && Icons.logout) ? Icons.logout : "&#8618;";
    const accountAvatarHTML = renderAvatar(user.username, "sm", navColor, navAvatarUrl, true);


      block.innerHTML =
      '<button class="notif-bell" id="notifBell" title="Notifications">' +
        bellIcon + badgeHTML +
      '</button>' +
      '<a href="profile.html?u=' + encodeURIComponent(user.username) + '" class="nav-user-chip" aria-label="Open profile for @' + escapeHTML(user.username) + '" title="@' + escapeHTML(user.username) + '">' +
        avatarHTML + '<span>' + escapeHTML((user.display_name || "").trim() || "@" + user.username) + '</span>' +
      '</a>' +
      '<button class="btn btn-outline nav-logout" type="button" aria-label="Log out" title="Log out">' +
        (Icons && Icons.logout ? Icons.logout : "↪") +
        '<span>Log Out</span>' +
      '</button>' +
      '<div class="nav-actions">' +
        '<button class="nav-actions-toggle" type="button" aria-label="Open actions menu" aria-expanded="false" aria-controls="navActionsMenu">' + plusIcon + '</button>' +
        '<div class="nav-actions-menu" id="navActionsMenu" hidden>' +
          '<a href="create.html" aria-label="Create post" title="Create post">' + plusIcon + '</a>' +
          '<a href="profile.html?u=' + encodeURIComponent(user.username) + '" aria-label="Account" title="Account">' + accountAvatarHTML + '</a>' +
          '<button class="nav-actions-logout" type="button" aria-label="Log out" title="Log out">' + logoutIcon + '</button>' +
        '</div>' +
      '</div>';
    block.querySelector(".nav-logout").onclick = function(e) {
      e.preventDefault();
      if (typeof showLogoutModal === "function") {
        showLogoutModal();
      }
    };
    block.querySelector(".nav-actions-logout").onclick = function(e) {
      e.preventDefault();
      if (typeof showLogoutModal === "function") {
        showLogoutModal();
      }
    };

    const actions = block.querySelector(".nav-actions");
    const actionsToggle = block.querySelector(".nav-actions-toggle");
    const actionsMenu = block.querySelector(".nav-actions-menu");
    actionsToggle.addEventListener("click", function() {
      const isExpanded = actionsToggle.getAttribute("aria-expanded") === "true";
      actionsToggle.setAttribute("aria-expanded", String(!isExpanded));
      actionsToggle.setAttribute("aria-label", isExpanded ? "Open actions menu" : "Close actions menu");
      actionsMenu.hidden = isExpanded;
    });
    actions.addEventListener("keydown", function(e) {
      if (e.key === "Escape" && !actionsMenu.hidden) {
        actionsMenu.hidden = true;
        actionsToggle.setAttribute("aria-expanded", "false");
        actionsToggle.setAttribute("aria-label", "Open actions menu");
        actionsToggle.focus();
      }
    });
    block._outsideClickHandler = function(e) {
      if (!actions.contains(e.target)) {
        actionsMenu.hidden = true;
        actionsToggle.setAttribute("aria-expanded", "false");
        actionsToggle.setAttribute("aria-label", "Open actions menu");
      }
    };
    document.addEventListener("click", block._outsideClickHandler);

    const bell = block.querySelector("#notifBell");
    if (bell) {
      bell.addEventListener("click", function(e) {
        e.stopPropagation();
        toggleNotifDropdown();
      });
    }
    maybePromptForPushNotifications(user.id);
  } else {
    block.innerHTML =
      '<a href="login.html" class="btn btn-outline">Log In</a>' +
      '<a href="login.html?mode=signup" class="btn btn-primary">Sign Up</a>';
  }

  nav.appendChild(block);
}

const PUSH_PROMPT_DISMISSED_KEY = "sidf_push_prompt_dismissed_";

function encodePushApplicationKey(key) {
  const normalized = key.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, function(character) { return character.charCodeAt(0); });
}

function maybePromptForPushNotifications(userId) {
  if (!userId || !window.SIDF_VAPID_PUBLIC_KEY || !("Notification" in window) ||
      !("serviceWorker" in navigator) || !("PushManager" in window)) return;

  if (Notification.permission === "granted") {
    savePushSubscription(userId).catch(function(error) {
      console.error("Could not sync push notification subscription:", error);
    });
    return;
  }
  if (Notification.permission !== "default") return;

  const dismissedKey = PUSH_PROMPT_DISMISSED_KEY + userId;
  try {
    if (localStorage.getItem(dismissedKey)) return;
  } catch (error) {
    console.warn("Could not read push notification prompt preference:", error);
  }

  if (document.getElementById("pushOptInModal")) return;
  const modal = document.createElement("div");
  modal.className = "modal-overlay";
  modal.id = "pushOptInModal";
  modal.innerHTML =
    '<div class="modal-content push-opt-in-content" role="dialog" aria-modal="true" aria-labelledby="pushOptInTitle">' +
      '<div class="modal-header"><h3 id="pushOptInTitle">Get new post alerts</h3></div>' +
      '<div class="modal-body"><p>Allow notifications to hear about new posts while SIDF is closed. You can change this in your browser settings.</p>' +
        '<div id="pushOptInError" class="auth-error" style="display:none;"></div></div>' +
      '<div class="modal-footer">' +
        '<button type="button" class="btn btn-outline" id="pushOptInLater">Not now</button>' +
        '<button type="button" class="btn btn-primary" id="pushOptInEnable">Enable notifications</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(modal);

  modal.querySelector("#pushOptInLater").addEventListener("click", function() {
    try {
      localStorage.setItem(dismissedKey, "1");
    } catch (error) {
      console.warn("Could not save push notification prompt preference:", error);
    }
    modal.remove();
  });
  modal.querySelector("#pushOptInEnable").addEventListener("click", function() {
    subscribeToPushNotifications(userId, modal);
  });
}

async function subscribeToPushNotifications(userId, modal) {
  const enableButton = modal.querySelector("#pushOptInEnable");
  const errorElement = modal.querySelector("#pushOptInError");
  enableButton.disabled = true;
  enableButton.textContent = "Enabling...";
  errorElement.style.display = "none";

  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      errorElement.textContent = permission === "denied"
        ? "Notifications are blocked in your browser. Allow them in browser settings to enable alerts."
        : "Notification permission was not granted.";
      errorElement.style.display = "block";
      enableButton.disabled = false;
      enableButton.textContent = "Try again";
      return;
    }

    await savePushSubscription(userId);

    try {
      localStorage.removeItem(PUSH_PROMPT_DISMISSED_KEY + userId);
    } catch (storageError) {
      console.warn("Could not clear push prompt preference:", storageError);
    }
    modal.remove();
    showToast("New post notifications enabled.", "success");
  } catch (error) {
    console.error("Could not enable push notifications:", error);
    errorElement.textContent = "Could not enable notifications. Please try again.";
    errorElement.style.display = "block";
    enableButton.disabled = false;
    enableButton.textContent = "Try again";
  }
}

async function savePushSubscription(userId) {
  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: encodePushApplicationKey(window.SIDF_VAPID_PUBLIC_KEY)
    });
  }

  const { error } = await _sb.from("push_subscriptions").upsert({
    user_id: userId,
    endpoint: subscription.endpoint,
    subscription: subscription.toJSON()
  }, { onConflict: "endpoint" });
  if (error) throw error;
}

window.maybePromptForPushNotifications = maybePromptForPushNotifications;

/* ---------- GLOBAL EXPORTS ---------- */
window.CATEGORIES       = CATEGORIES;
window.sb               = _sb;
window.getCurrentUser   = getCurrentUser;
window.getUserProfile   = getUserProfile;
window.signUp           = signUp;
window.logIn            = logIn;
window.logOut           = logOut;
window.getPosts         = getPosts;
window.getPost          = getPost;
window.getPostCommentCounts = getPostCommentCounts;
window.addPost          = addPost;
window.getMyVotes       = getMyVotes;
window.castVote         = castVote;
window.getComments      = getComments;
window.addComment       = addComment;
window.escapeHTML       = escapeHTML;
window.timeAgo          = timeAgo;
window.handlePostCardClick = handlePostCardClick;
window.renderPostCard   = renderPostCard;
window.renderPostList   = renderPostList;
window.handleVote       = handleVote;
window.deletePost          = deletePost;
window.deleteComment       = deleteComment;
window.handleDeletePost    = handleDeletePost;
window.handleDeleteComment = handleDeleteComment;
window.sortPosts        = sortPosts;
window.renderNavbarAuth = renderNavbarAuth;

/* ---------- SMART LOGO BEHAVIOR ---------- */
async function attachLogoBehavior() {
  const logo = document.getElementById("logoLink");
  if (!logo) return;

  const inPages = window.location.pathname.includes("/pages/");
  if (!inPages) return;

  // Check if we are in "Admin Mode" (set during admin login)
  const isAdminMode = localStorage.getItem("sidf_admin_mode") === "true";
  
  if (isAdminMode) {
    logo.setAttribute("href", "admin.html");
  } else {
    logo.setAttribute("href", "home.html");
  }
}

window.attachLogoBehavior = attachLogoBehavior;

/* ---------- VOTE POPUP ---------- */
let _activePopup = null;

function closeVotePopup() {
  if (_activePopup) {
    _activePopup.remove();
    _activePopup = null;
  }
}

async function openVotePopup(postId, currentVote, anchorBtn) {
  closeVotePopup();

  const user = await getCurrentUser();
  if (!user) {
    window.location.href = "login.html?redirect=" + encodeURIComponent(window.location.pathname.split("/").pop());
    return;
  }

  const rect = anchorBtn.getBoundingClientRect();

  const popup = document.createElement("div");
  popup.className = "vote-popup";

  const agreeClass = currentVote === "agree" ? " selected" : "";
  const disagreeClass = currentVote === "disagree" ? " selected" : "";

  popup.innerHTML =
    '<button class="vote-option agree-option' + agreeClass + '" onclick="castVoteFromPopup(\'' + postId + '\', \'agree\')">' +
      Icons.agree + '<span>Agree</span>' +
    '</button>' +
    '<button class="vote-option disagree-option' + disagreeClass + '" onclick="castVoteFromPopup(\'' + postId + '\', \'disagree\')">' +
      Icons.disagree + '<span>Disagree</span>' +
    '</button>';

  document.body.appendChild(popup);

  const popupRect = popup.getBoundingClientRect();
  let top = rect.bottom + window.scrollY + 6;
  let left = rect.left + window.scrollX;

  if (left + popupRect.width > window.innerWidth - 16) {
    left = window.innerWidth - popupRect.width - 16;
  }
  if (left < 16) left = 16;

  popup.style.top = top + "px";
  popup.style.left = left + "px";

  _activePopup = popup;

  setTimeout(() => {
    document.addEventListener("click", closeVotePopupOutside, { once: true });
  }, 0);
}

function closeVotePopupOutside(e) {
  if (_activePopup && !_activePopup.contains(e.target)) {
    closeVotePopup();
  }
}

async function castVoteFromPopup(postId, voteType) {
  closeVotePopup();
  await castVote(postId, voteType);
  const card = document.querySelector('.post-card[data-post-id="' + postId + '"]');
  if (card) {
    const post = await getPost(postId);
    const { count } = await _sb.from("comments").select("*", { count: "exact", head: true }).eq("post_id", postId);
    const myVotes = await getMyVotes();
    card.outerHTML = await renderPostCard(post, count || 0, myVotes[postId]);
  }
}

window.openVotePopup = openVotePopup;
window.closeVotePopup = closeVotePopup;
window.castVoteFromPopup = castVoteFromPopup;

/* =========================================================
   PHASE 3 — User Profiles & Avatars
   ========================================================= */

function getAvatarColor(username) {
  const palette = [
    "#0057B8", "#00A651", "#E67E22", "#8E44AD", "#E74C3C",
    "#16A085", "#2980B9", "#F39C12", "#E84393", "#34495E"
  ];
  if (!username) return palette[0];
  let hash = 0;
  for (let i = 0; i < username.length; i++) {
    hash = ((hash << 5) - hash) + username.charCodeAt(i);
    hash = hash & hash;
  }
  return palette[Math.abs(hash) % palette.length];
}

function renderAvatar(username, size, customColor, imageUrl, disableLightbox) {
  const cls = size === "lg" ? "avatar avatar-lg" : (size === "sm" ? "avatar avatar-sm" : "avatar");
  const safeUrl = safeImageUrl(imageUrl);

  if (safeUrl) {
    const escapedUrl = escapeHTML(safeUrl);
    const clickHandler = disableLightbox ? "" : 'onclick="event.stopPropagation(); event.preventDefault(); openLightbox(this.dataset.avatarUrl)" data-avatar-url="' + escapedUrl + '"';
    const clickableClass = disableLightbox ? "" : " avatar-clickable";
    return '<span class="' + cls + ' avatar-img-wrap' + clickableClass + '" ' + clickHandler + ' title="View profile picture"><img src="' + escapedUrl + '" alt="' + escapeHTML(username || '') + '" class="avatar-img" loading="lazy"></span>';
  }

  const color = (typeof customColor === "string" && /^#[0-9a-f]{3,8}$/i.test(customColor.trim()))
    ? customColor.trim()
    : "#0057B8";
  return '<span class="' + cls + ' avatar-default" style="background-color:' + color + ';" title="' + escapeHTML(username || "") + '">' +
    '<svg class="avatar-default-icon" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<path fill="currentColor" d="M12 12c2.761 0 5-2.239 5-5s-2.239-5-5-5-5 2.239-5 5 2.239 5 5 5zm0 2c-3.315 0-10 1.66-10 5v2h20v-2c0-3.34-6.685-5-10-5z"/>' +
    '</svg>' +
  '</span>';
}

async function getUserProfileByName(username) {
  // 1. Try to find by current username
  const { data, error } = await _sb
    .from("profiles")
    .select("id, username, bio, avatar_color, avatar_url, display_name, created_at")
    .ilike("username", username)
    .maybeSingle();
    
  if (!error && data) return data;

  // 2. If not found, check the username history
  try {
    const { data: history } = await _sb
      .from("username_history")
      .select("user_id")
      .ilike("old_username", username)
      .order("changed_at", { ascending: false })
      .limit(1)
      .maybeSingle();
      
    if (history && history.user_id) {
      const { data: newProfile } = await _sb
        .from("profiles")
        .select("id, username, bio, avatar_color, avatar_url, display_name, created_at")
        .eq("id", history.user_id)
        .single();
        
      if (newProfile) {
        // Redirect the URL so the browser shows the new name
        window.location.replace("profile.html?u=" + encodeURIComponent(newProfile.username));
        return newProfile;
      }
    }
  } catch (e) { console.warn("Username history check failed:", e); }

  return null;
}

async function getUserPosts(userId) {
  const { data: posts, error } = await _sb.from("posts")
    .select("*")
    .eq("author_id", userId)
    .order("created_at", { ascending: false });
  if (error || !posts) return [];

  const postIds = posts.map(p => p.id);
  if (postIds.length) {
    const { data: votes, error: votesError } = await _sb.from("votes").select("post_id, vote_type").in("post_id", postIds);
    if (votesError) console.error("Could not load post votes:", votesError);
    applyPostVoteCounts(posts, votes);
    const commentCounts = await getPostCommentCounts(postIds);
    posts.forEach(function(post) { post.comments_count = commentCounts[post.id] || 0; });
  }

  if (posts.length) {
    const authorIds = [...new Set(posts.map(p => p.author_id))];
    const { data: profiles } = await _sb.from("profiles").select("id, username, display_name, avatar_url, avatar_color").in("id", authorIds);
    const profileMap = {};
    (profiles || []).forEach(p => { profileMap[p.id] = p; });
    posts.forEach(p => {
      const fresh = profileMap[p.author_id];
      if (fresh) {
        p.author_username = fresh.username;
        p.author_display_name = fresh.display_name;
        p.author_avatar_url = fresh.avatar_url;
        p.author_avatar_color = fresh.avatar_color;
      }
    });
  }

  return posts;
}

async function getUserComments(userId) {
  const { data, error } = await _sb
    .from("comments")
    .select("*")
    .eq("author_id", userId)
    .order("created_at", { ascending: false });
  if (error) { console.error(error); return []; }
  const bannedIds = await getBannedUserIds();
  if (bannedIds.has(userId)) return [];
  return data || [];
}

async function updateMyProfile(bio, color, displayName, newUsername) {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not logged in" };

  const normalizedUsername = (newUsername || "").trim().toLowerCase();
  if (normalizedUsername && !/^[a-z0-9_]{3,30}$/.test(normalizedUsername)) {
    return { ok: false, error: "Username must be 3-30 characters and use only letters, numbers, or underscores." };
  }

  const payload = {
    bio: bio,
    avatar_color: color,
    display_name: displayName
  };

    // Only add username if it is provided and valid
  if (normalizedUsername) {
    payload.username = normalizedUsername;
    
    // Save the old username to history before changing
    const { data: oldProfile } = await _sb.from("profiles").select("username").eq("id", user.id).single();
    if (oldProfile && oldProfile.username !== payload.username) {
      try {
        await _sb.from("username_history").insert({
          user_id: user.id,
          old_username: oldProfile.username
        });
      } catch (e) { console.warn("Failed to save username history:", e); }
    }
  }

  const { error } = await _sb.from("profiles")
    .update(payload)
    .eq("id", user.id);

    if (error) {
    console.error("Update profile failed:", error);
    return { ok: false, error: error.message };
  }

  // Check for mentions in the new bio
  if (bio) {
    await processMentionsInText(bio, user.id, payload.username || newUsername || user.id, "bio");
  }

  return { ok: true, username: payload.username || normalizedUsername || null };
}

async function getMyFullProfile() {
  const user = await getCurrentUser();
  if (!user) return null;
  const { data, error } = await _sb
    .from("profiles")
    .select("id, username, bio, avatar_color, avatar_url, display_name, created_at")
    .eq("id", user.id)
    .single();
  if (error) { console.error(error); return null; }
  return data;
}

window.getAvatarColor         = getAvatarColor;
window.renderAvatar           = renderAvatar;
window.getUserProfileByName   = getUserProfileByName;
window.getUserPosts           = getUserPosts;
window.getUserComments        = getUserComments;
window.updateMyProfile        = updateMyProfile;
window.getMyFullProfile       = getMyFullProfile;

/* =========================================================
   PHASE 4 — Threaded Replies + Mentions
   ========================================================= */

async function addReply(postId, parentId, authorId, authorUsername, text) {
  const { data, error } = await _sb.from("comments")
    .insert({
      post_id: postId,
      parent_id: parentId,
      author_id: authorId,
      author_username: authorUsername,
      text: text
    })
    .select()
    .single();
  if (error) { console.error(error); return null; }

  try {
    // 1. Notify the parent comment's author
    const { data: parent } = await _sb.from("comments")
      .select("author_id").eq("id", parentId).single();
      
    let parentAuthorId = null;
    if (parent && parent.author_id && parent.author_id !== authorId) {
      parentAuthorId = parent.author_id;
      await createNotification({
        userId: parentAuthorId, actorId: authorId, actorUsername: authorUsername,
        type: "reply", postId: postId, commentId: data.id, preview: text
      });
    }

    // 2. Notify @mentioned users
    const mentions = extractMentions(text);
    for (const u of mentions) {
      if (u.toLowerCase() === authorUsername.toLowerCase()) continue;
      
      // Fetch the mentioned user's ID to check if they are the parent author
      const { data: mentionedUser } = await _sb.from("profiles").select("id").ilike("username", u).maybeSingle();
      
      // If they are the parent author, skip the mention notification (they already got the reply one)
      if (mentionedUser && mentionedUser.id === parentAuthorId) {
        continue; 
      }
      
      await notifyUserByUsername(u, {
        actorId: authorId, actorUsername: authorUsername, type: "mention",
        postId: postId, commentId: data.id, preview: text
      });
    }
  } catch (e) { console.warn("Notification trigger failed:", e); }

  return data;
}

async function getAllCommentsFlat(postId) {
  const { data, error } = await _sb.from("comments")
    .select("*")
    .eq("post_id", postId)
    .order("created_at", { ascending: true });
    
  if (error) { console.error(error); return []; }
  const comments = data || [];

  if (comments.length) {
    const authorIds = [...new Set(comments.map(c => c.author_id))];
    const commentIds = comments.map(c => c.id);
    const [profilesResult, bannedIds, votesResult] = await Promise.all([
      _sb.from("profiles")
        .select("id, username, display_name, avatar_url, avatar_color")
        .in("id", authorIds),
      getBannedUserIds(),
      _sb.from("comment_votes")
        .select("comment_id, vote_type")
        .in("comment_id", commentIds)
    ]);
    if (profilesResult.error) console.error("Could not load comment author profiles:", profilesResult.error);
    if (votesResult.error) console.error("Could not load comment votes:", votesResult.error);
      
    const profileMap = {};
    (profilesResult.data || []).forEach(p => { profileMap[p.id] = p; });

    comments.forEach(c => {
      const fresh = profileMap[c.author_id];
      if (fresh) {
        c.author_username = fresh.username;
        c.author_display_name = fresh.display_name;
        c.author_avatar_url = fresh.avatar_url;
        c.author_avatar_color = fresh.avatar_color;
      }
    });

    comments.forEach(function(comment) {
      if (bannedIds.has(comment.author_id)) {
        comment.text = "[removed by moderator]";
        comment.author_username = "banned-user";
        comment.author_display_name = "[banned user]";
        comment._isBanned = true;
      }
    });

    const countMap = {};
    (votesResult.data || []).forEach(v => {
      if (!countMap[v.comment_id]) countMap[v.comment_id] = { likes: 0, dislikes: 0 };
      if (v.vote_type === "like") countMap[v.comment_id].likes++;
      if (v.vote_type === "dislike") countMap[v.comment_id].dislikes++;
    });

    comments.forEach(c => {
      c.likes_count = countMap[c.id] ? countMap[c.id].likes : 0;
      c.dislikes_count = countMap[c.id] ? countMap[c.id].dislikes : 0;
    });
  }

  return comments;
}

function buildCommentTree(flatComments) {
  const byId = {};
  const roots = [];

  flatComments.forEach(function(c) {
    byId[c.id] = Object.assign({}, c, { children: [] });
  });

  flatComments.forEach(function(c) {
    if (c.parent_id && byId[c.parent_id]) {
      byId[c.parent_id].children.push(byId[c.id]);
    } else {
      roots.push(byId[c.id]);
    }
  });

    function sortLevel(list) {
    list.sort(function(a, b) {
      return new Date(a.created_at) - new Date(b.created_at);
    });
    list.forEach(function(c) { sortLevel(c.children); });
  }
  sortLevel(roots);

  return roots;
}

async function getAllUsernames() {
  const { data, error } = await _sb.from("profiles").select("username");
  if (error) { console.error(error); return []; }
  return (data || []).map(function(p) { return p.username; });
}

function renderTextWithMentions(text) {
  const escaped = escapeHTML(text);
  return escaped.replace(/@([A-Za-z0-9_]{3,30})/g, function(match, username) {
    return '<a href="profile.html?u=' + encodeURIComponent(username) + '" class="mention">@' + username + '</a>';
  });
}

window.addReply                  = addReply;
window.getAllCommentsFlat        = getAllCommentsFlat;
window.buildCommentTree          = buildCommentTree;
window.getAllUsernames           = getAllUsernames;
window.renderTextWithMentions    = renderTextWithMentions;

/* =========================================================
   MARKDOWN PARSER
   ========================================================= */

function parseMarkdown(text) {
  if (!text) return "";
  let html = escapeHTML(text);

  // Render @mentions. We keep the old text, but if we had a way to look up the new username, we'd do it here.
  // For now, we just make it a link to search for the profile.
  html = html.replace(/@([A-Za-z0-9_]{3,30})/g, function(match, username) {
    return '<a href="profile.html?u=' + encodeURIComponent(username) + '" class="mention">@' + username + '</a>';
  });

  const lines = html.split(/\r?\n/);
  const out = [];
  let inList = false;
  let listType = null;

  lines.forEach(function(line) {
    const trimmed = line.trim();

    if (/^- /.test(trimmed)) {
      if (!inList || listType !== "ul") {
        if (inList) out.push("</" + listType + ">");
        out.push('<ul class="md-list">');
        inList = true;
        listType = "ul";
      }
      out.push('<li>' + applyInlineMarkdown(trimmed.slice(2)) + '</li>');
      return;
    }

    if (/^\d+\. /.test(trimmed)) {
      if (!inList || listType !== "ol") {
        if (inList) out.push("</" + listType + ">");
        out.push('<ol class="md-list">');
        inList = true;
        listType = "ol";
      }
      out.push('<li>' + applyInlineMarkdown(trimmed.replace(/^\d+\. /, '')) + '</li>');
      return;
    }

    if (inList) {
      out.push("</" + listType + ">");
      inList = false;
      listType = null;
    }

    if (/^> /.test(trimmed)) {
      out.push('<blockquote class="md-quote">' + applyInlineMarkdown(trimmed.slice(2)) + '</blockquote>');
      return;
    }

    if (trimmed === "") {
      out.push("");
      return;
    }

    out.push('<p class="md-p">' + applyInlineMarkdown(trimmed) + '</p>');
  });

  if (inList) out.push("</" + listType + ">");
  return out.join("\n");
}

function applyInlineMarkdown(text) {
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>');
  text = text.replace(/`([^`]+)`/g, '<code class="md-code">$1</code>');
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, function(m, txt, url) {
    return '<a href="' + url + '" target="_blank" rel="noopener" class="md-link">' + txt + '</a>';
  });
  return text;
}

window.parseMarkdown = parseMarkdown;

/* =========================================================
   PHASE 5 — Notifications
   ========================================================= */

async function createNotification(opts) {
  if (!opts.userId || !opts.actorId) return null;
  const systemTypes = ["report_update", "warning"];
  if (opts.userId === opts.actorId && !systemTypes.includes(opts.type)) return null;

  const { error } = await _sb.from("notifications")
    .insert({
      user_id: opts.userId,
      actor_id: opts.actorId,
      actor_username: opts.actorUsername,
      type: opts.type,
      post_id: opts.postId || null,
      comment_id: opts.commentId || null,
      preview: (opts.preview || "").slice(0, 120),
      is_read: false
    });

  if (error) { console.error("Notification create failed:", error); return null; }
  return { ok: true };
}

async function getMyNotifications(limit) {
  const user = await getCurrentUser();
  if (!user) return [];
  const { data, error } = await _sb.from("notifications")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(limit || 30);
  if (error) { console.error(error); return []; }
  const notifications = data || [];
  const actorIds = [...new Set(notifications.map(function(notification) {
    return notification.actor_id;
  }).filter(Boolean))];
  if (!actorIds.length) return notifications;

  const { data: profiles, error: profilesError } = await _sb.from("profiles")
    .select("id, username, display_name")
    .in("id", actorIds);
  if (profilesError) {
    console.error("Could not load notification actor names:", profilesError);
    return notifications;
  }

  const profilesById = {};
  (profiles || []).forEach(function(profile) {
    profilesById[profile.id] = profile;
  });
  return notifications.map(function(notification) {
    const profile = profilesById[notification.actor_id];
    if (!profile) return notification;
    return Object.assign({}, notification, {
      actor_username: profile.username || notification.actor_username,
      actor_display_name: profile.display_name || ""
    });
  });
}

async function getUnreadNotificationCount() {
  const user = await getCurrentUser();
  if (!user) return 0;
  const { count, error } = await _sb.from("notifications")
    .select("*", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("is_read", false);
  if (error) { console.error(error); return 0; }
  return count || 0;
}

async function markAllNotificationsRead() {
  const user = await getCurrentUser();
  if (!user) return;
  await _sb.from("notifications")
    .update({ is_read: true })
    .eq("user_id", user.id)
    .eq("is_read", false);
}

async function markNotificationRead(id) {
  await _sb.from("notifications").update({ is_read: true }).eq("id", id);
}

function extractMentions(text) {
  if (!text) return [];
  const matches = text.match(/@([A-Za-z0-9_]{3,30})/g) || [];
  return matches.map(function(m) { return m.slice(1); });
}

async function notifyUserByUsername(username, opts) {
  if (!username) return null;
  const { data: target } = await _sb.from("profiles")
    .select("id, username").ilike("username", username).maybeSingle();
  if (!target) return null;
  return createNotification({
    userId: target.id,
    actorId: opts.actorId,
    actorUsername: opts.actorUsername,
    type: opts.type,
    postId: opts.postId,
    commentId: opts.commentId,
    preview: opts.preview
  });
}

window.createNotification          = createNotification;
window.getMyNotifications          = getMyNotifications;
window.getUnreadNotificationCount  = getUnreadNotificationCount;
window.markAllNotificationsRead    = markAllNotificationsRead;
window.markNotificationRead        = markNotificationRead;
window.extractMentions             = extractMentions;
window.notifyUserByUsername        = notifyUserByUsername;

/* =========================================================
   NOTIFICATION DROPDOWN
   ========================================================= */

let _notifDropdownOpen = false;

async function toggleNotifDropdown() {
  if (_notifDropdownOpen) {
    closeNotifDropdown();
    return;
  }

  const existing = document.getElementById("notifDropdown");
  if (existing) existing.remove();

  const user = await getCurrentUser();
  if (!user) return;

  const dropdown = document.createElement("div");
  dropdown.className = "notif-dropdown";
  dropdown.id = "notifDropdown";
  dropdown.innerHTML =
    '<div class="notif-dropdown-header">' +
      '<strong>Notifications</strong>' +
      '<button class="notif-close-btn" title="Close notifications" aria-label="Close notifications" onclick="closeNotifDropdown()">×</button>' +
    '</div>' +
    '<div class="notif-dropdown-body">' +
      (typeof buildNotifSkeletonBlock === "function" ? buildNotifSkeletonBlock() : '<div class="notif-empty">Loading…</div>') +
    '</div>';

  document.body.appendChild(dropdown);
  _notifDropdownOpen = true;

  const notifications = await getMyNotifications(20);

  let itemsHTML;
  if (!notifications.length) {
    itemsHTML = '<div class="notif-empty">No notifications yet.</div>';
  } else {
    itemsHTML = notifications.map(function(n) {
      let typeLabel = "";
      if (n.type === "reply") typeLabel = "replied to your comment";
      else if (n.type === "mention") typeLabel = "mentioned you";
      else if (n.type === "comment_on_post") typeLabel = "commented on your post";
      else if (n.type === "vote") typeLabel = "voted on your post";
      else if (n.type === "follow") typeLabel = "started following you";
      else if (n.type === "comment_vote") {
        if (n.preview && n.preview.includes("liked")) typeLabel = "liked your comment";
        else typeLabel = "disliked your comment";
      }
      else if (n.type === "report_update") typeLabel = "";
      else if (n.type === "warning") typeLabel = "";

      const unreadClass = n.is_read ? "" : " unread";
      const preview = (n.preview || "").slice(0, 80);
      const actorName = (n.actor_display_name || "").trim();
      const actorLabel = actorName && actorName.toLowerCase() !== ("@" + (n.actor_username || "")).toLowerCase()
        ? '<strong>' + escapeHTML(actorName) + '</strong> <span class="notif-actor-username">@' + escapeHTML(n.actor_username || "") + '</span>'
        : '<strong>@' + escapeHTML(n.actor_username || "user") + '</strong>';

      return '<div class="notif-item' + unreadClass + '" onclick="openNotification(\'' + n.id + '\', \'' + n.post_id + '\', \'' + (n.comment_id || '') + '\', \'' + n.actor_username + '\', \'' + n.type + '\')">' +
        '<div class="notif-header">' +
          actorLabel + ' ' + typeLabel +
        '</div>' +
        '<div class="notif-preview">' + escapeHTML(preview) + '</div>' +
        '<div class="notif-time">' + timeAgo(n.created_at) + '</div>' +
      '</div>';
    }).join("");
  }

  dropdown.innerHTML =
    '<div class="notif-dropdown-header">' +
      '<strong>Notifications</strong>' +
      '<button class="notif-close-btn" title="Close notifications" aria-label="Close notifications" onclick="closeNotifDropdown()">×</button>' +
    '</div>' +
    '<div class="notif-dropdown-body">' + itemsHTML + '</div>' +
    (notifications.length ? '<div class="notif-dropdown-footer"><button onclick="markAllReadAndReload()">Mark all as read</button>' : '<div class="notif-dropdown-footer">') +
    (window.SIDF_VAPID_PUBLIC_KEY && "Notification" in window && "serviceWorker" in navigator
      ? '<button type="button" id="enablePushNotificationsBtn">' +
        (Notification.permission === "granted" ? "Refresh push alerts" : "Enable push alerts") +
        '</button>'
      : '') +
    '</div>';

  document.body.appendChild(dropdown);

  const bell = document.getElementById("notifBell");
  if (bell) {
    const rect = bell.getBoundingClientRect();
    let left = rect.right - 340;
    if (left < 10) left = 10;
    dropdown.style.position = "fixed";
    dropdown.style.top = (rect.bottom + 8) + "px";
    dropdown.style.left = left + "px";
  }

  _notifDropdownOpen = true;

  const enablePushButton = dropdown.querySelector("#enablePushNotificationsBtn");
  if (enablePushButton) {
    enablePushButton.addEventListener("click", async function() {
      const permissionPromise = Notification.permission === "default"
        ? Notification.requestPermission()
        : Promise.resolve(Notification.permission);
      const currentUser = await getCurrentUser();
      if (!currentUser) return;
      enablePushButton.disabled = true;
      try {
        if (Notification.permission === "denied") {
          showToast("Notifications are blocked. Allow them in your browser settings first.", "error");
          enablePushButton.disabled = false;
          return;
        }
        if (Notification.permission === "default") {
          const permission = await permissionPromise;
          if (permission !== "granted") {
            showToast("Notification permission was not granted.", "info");
            enablePushButton.disabled = false;
            return;
          }
        }
        await savePushSubscription(currentUser.id);
        try {
          localStorage.removeItem(PUSH_PROMPT_DISMISSED_KEY + currentUser.id);
        } catch (storageError) {
          console.warn("Could not clear push prompt preference:", storageError);
        }
        showToast("New post notifications enabled.", "success");
        enablePushButton.textContent = "Push alerts enabled";
      } catch (error) {
        console.error("Could not enable push notifications:", error);
        showToast("Could not enable notifications. Please try again.", "error");
        enablePushButton.disabled = false;
      }
    });
  }

  setTimeout(() => {
    document.addEventListener("click", closeNotifDropdownOutside, { once: true });
  }, 0);
}

function closeNotifDropdownOutside(e) {
  const dd = document.getElementById("notifDropdown");
  if (dd && !dd.contains(e.target) && e.target.id !== "notifBell") {
    closeNotifDropdown();
  }
}

function closeNotifDropdown() {
  const dd = document.getElementById("notifDropdown");
  if (dd) dd.remove();
  _notifDropdownOpen = false;
}

async function markAllReadAndReload() {
  await markAllNotificationsRead();
  closeNotifDropdown();
  const bell = document.getElementById("notifBell");
  if (bell) {
    const badge = bell.querySelector(".notif-badge");
    if (badge) badge.remove();
  }
}

async function openNotification(id, postId, commentId, actorUsername, type) {
  await markNotificationRead(id);
  closeNotifDropdown();

  if (type === "follow" && actorUsername) {
    window.location.href = "profile.html?u=" + encodeURIComponent(actorUsername);
    return;
  }

  if (!postId) return;
  let url = "post.html?id=" + postId;
  if (commentId) url += "&comment=" + commentId;
  window.location.href = url;
}

window.toggleNotifDropdown   = toggleNotifDropdown;
window.closeNotifDropdown    = closeNotifDropdown;
window.markAllReadAndReload  = markAllReadAndReload;
window.openNotification      = openNotification;

/* =========================================================
   IMAGE UPLOAD
   ========================================================= */

async function uploadImage(file) {
  const user = await getUserProfile();
  if (!user) return { ok: false, error: "Not logged in" };

  if (file.size > 5 * 1024 * 1024) {
    return { ok: false, error: "Image must be under 5 MB" };
  }

  const allowed = ["image/jpeg", "image/png", "image/gif", "image/webp"];
  if (!allowed.includes(file.type)) {
    return { ok: false, error: "Only JPG, PNG, GIF, or WebP images are allowed" };
  }

  const ext = file.name.split('.').pop().toLowerCase() || "jpg";
  const fileName = user.id + "-" + Date.now() + "." + ext;

  const { data, error } = await _sb.storage
    .from("post-images")
    .upload(fileName, file, {
      cacheControl: "3600",
      upsert: false
    });

  if (error) {
    console.error("Upload failed:", error);
    return { ok: false, error: error.message };
  }

  const { data: urlData } = _sb.storage
    .from("post-images")
    .getPublicUrl(fileName);

  return { ok: true, url: urlData.publicUrl, path: fileName };
}

async function deleteImage(path) {
  if (!path) return;
  const { error } = await _sb.storage.from("post-images").remove([path]);
  if (error) console.error("Image delete failed:", error);
}

window.uploadImage = uploadImage;
window.deleteImage = deleteImage;

/* ---------- LIGHTBOX ---------- */
function openLightbox(url) {
  const safeUrl = typeof url === "string" && /^data:image\/(jpeg|png|gif|webp);base64,[a-z0-9+/]+=*$/i.test(url)
    ? url
    : safeImageUrl(url);
  if (!safeUrl) return;
  var overlay = document.createElement('div');
  overlay.className = 'lightbox-overlay';
  overlay.onclick = function(e) { if (e.target === overlay) closeLightbox(); };
  const closeButton = document.createElement("button");
  closeButton.className = "lightbox-close";
  closeButton.title = "Close image";
  closeButton.setAttribute("aria-label", "Close image");
  closeButton.textContent = "×";
  closeButton.addEventListener("click", closeLightbox);
  const image = document.createElement("img");
  image.className = "lightbox-image";
  image.src = safeUrl;
  image.alt = "";
  overlay.append(closeButton, image);
  overlay._escapeHandler = function(e) {
    if (e.key === "Escape") closeLightbox();
  };
  document.body.appendChild(overlay);
  document.addEventListener("keydown", overlay._escapeHandler);
}
function closeLightbox() {
  var el = document.querySelector('.lightbox-overlay');
  if (el) {
    if (el._escapeHandler) document.removeEventListener("keydown", el._escapeHandler);
    el.remove();
  }
}
window.openLightbox = openLightbox;
window.closeLightbox = closeLightbox;

/* =========================================================
   SAVE / BOOKMARK POSTS
   ========================================================= */

async function unsavePost(postId) {
  const user = await getUserProfile();
  if (!user) return { ok: false, error: "Not logged in" };

  const { error } = await _sb.from("saves")
    .delete()
    .eq("user_id", user.id)
    .eq("post_id", postId);
  if (error) {
    console.error("Unsave failed:", error);
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

async function toggleSavePost(postId, event) {
  if (event) {
    event.stopPropagation();
    event.preventDefault();
  }

  const user = await getCurrentUser();
  if (!user) {
    window.location.href = "login.html";
    return;
  }

  const currentlySaved = await isPostSaved(postId);

  if (currentlySaved) {
    await unsavePost(postId);
  } else {
    await savePost(postId);
  }

  const btn = document.querySelector('.save-btn[data-post-id="' + postId + '"]');
  if (btn) {
    const nowSaved = !currentlySaved;
    if (nowSaved) {
      btn.classList.add("saved");
      btn.title = "Remove from saved";
    } else {
      btn.classList.remove("saved");
      btn.title = "Save this post";
    }
  }
}

async function isPostSaved(postId) {
  const user = await getCurrentUser();
  if (!user) return false;
  const { data, error } = await _sb.from("saves")
    .select("id")
    .eq("user_id", user.id)
    .eq("post_id", postId)
    .maybeSingle();
  if (error) return false;
  return !!data;
}

async function getMySavedPostIds() {
  const user = await getCurrentUser();
  if (!user) return {};
  const { data, error } = await _sb.from("saves")
    .select("post_id")
    .eq("user_id", user.id);
  if (error) { console.error(error); return {}; }
  const map = {};
  (data || []).forEach(function(s) { map[s.post_id] = true; });
  return map;
}

async function getMySavedPosts() {
  const user = await getCurrentUser();
  if (!user) return [];
  const { data: saves, error } = await _sb.from("saves")
    .select("post_id, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });
  if (error) { console.error(error); return []; }
  if (!saves || !saves.length) return [];

  const postIds = saves.map(function(s) { return s.post_id; });
  const { data: posts, error: pErr } = await _sb.from("posts")
    .select("*").in("id", postIds);
  if (pErr) { console.error(pErr); return []; }

  const byId = {};
  (posts || []).forEach(function(p) { byId[p.id] = p; });
  const savedPosts = saves.map(function(s) { return byId[s.post_id]; }).filter(Boolean);
  const commentCounts = await getPostCommentCounts(savedPosts.map(function(post) { return post.id; }));
  savedPosts.forEach(function(post) { post.comments_count = commentCounts[post.id] || 0; });
  return savedPosts;
}

window.savePost            = savePost;
window.unsavePost          = unsavePost;
window.toggleSavePost      = toggleSavePost;
window.isPostSaved         = isPostSaved;
window.getMySavedPostIds   = getMySavedPostIds;
window.getMySavedPosts     = getMySavedPosts;

/* ---------- SAVE BUTTON RENDERER ---------- */
function buildSaveButton(postId) {
  return '<button class="save-btn" data-post-id="' + postId + '" title="Save this post" onclick="event.stopPropagation(); toggleSavePost(\'' + postId + '\', event)">' +
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>' +
    '</svg>' +
  '</button>';
}

window.buildSaveButton    = buildSaveButton;

/* =========================================================
   PROFILE PICTURE UPLOAD
   ========================================================= */

async function uploadAvatar(file) {
  const user = await getUserProfile();
  if (!user) return { ok: false, error: "Not logged in" };

  if (file.size > 2 * 1024 * 1024) {
    return { ok: false, error: "Image must be under 2 MB" };
  }

  const allowed = ["image/jpeg", "image/png", "image/gif", "image/webp"];
  if (allowed.indexOf(file.type) === -1) {
    return { ok: false, error: "Only JPG, PNG, GIF, or WebP images allowed" };
  }

  const ext = file.name.split('.').pop().toLowerCase() || "jpg";
  const fileName = user.id + "-" + Date.now() + "." + ext;

  const { error: uploadError } = await _sb.storage
    .from("avatars")
    .upload(fileName, file, {
      cacheControl: "3600",
      upsert: false
    });

  if (uploadError) {
    console.error("Avatar upload failed:", uploadError);
    return { ok: false, error: uploadError.message };
  }

  const { data: urlData } = _sb.storage
    .from("avatars")
    .getPublicUrl(fileName);

  const { error: dbError } = await _sb.from("profiles")
    .update({ avatar_url: urlData.publicUrl })
    .eq("id", user.id);

  if (dbError) {
    console.error("Profile update failed:", dbError);
    return { ok: false, error: dbError.message };
  }

  return { ok: true, url: urlData.publicUrl };
}

async function removeAvatar() {
  const user = await getUserProfile();
  if (!user) return { ok: false, error: "Not logged in" };

  const { error } = await _sb.from("profiles")
    .update({ avatar_url: "" })
    .eq("id", user.id);

  if (error) {
    console.error("Avatar remove failed:", error);
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

window.uploadAvatar = uploadAvatar;
window.removeAvatar = removeAvatar;

/* =========================================================
   AVATAR URL CACHE
   ========================================================= */

let _avatarUrlCache = null;

async function loadAvatarUrlCache() {
  if (_avatarUrlCache) return _avatarUrlCache;
  try {
    const { data } = await _sb.from("profiles").select("username, avatar_url");
    _avatarUrlCache = {};
    (data || []).forEach(function(p) {
      if (p.avatar_url) _avatarUrlCache[p.username] = p.avatar_url;
    });
  } catch (e) {
    _avatarUrlCache = {};
  }
  return _avatarUrlCache;
}

function getCachedAvatarUrl(username) {
  if (!_avatarUrlCache) return null;
  return _avatarUrlCache[username] || null;
}

window.loadAvatarUrlCache = loadAvatarUrlCache;
window.getCachedAvatarUrl = getCachedAvatarUrl;

/* =========================================================
   SPEED — Posts Cache
   ========================================================= */

const POSTS_CACHE_KEY = "sidf_posts_cache_v2";
const POSTS_CACHE_MAX_AGE = 5 * 60 * 1000;

function cachePostsToStorage(posts) {
  try {
    const payload = {
      timestamp: Date.now(),
      posts: posts
    };
    localStorage.setItem(POSTS_CACHE_KEY, JSON.stringify(payload));
  } catch (e) {
    // Storage might be full or disabled
  }
}

function getCachedPostsFromStorage() {
  try {
    const raw = localStorage.getItem(POSTS_CACHE_KEY);
    if (!raw) return null;
    const payload = JSON.parse(raw);
    if (!payload || !payload.timestamp) return null;
    const age = Date.now() - payload.timestamp;
    if (age > POSTS_CACHE_MAX_AGE) return null;
    return payload.posts || null;
  } catch (e) {
    return null;
  }
}

async function getPostsCached(category, options) {
  const forceFresh = options && options.fresh;

  if (!forceFresh) {
    const cached = getCachedPostsFromStorage();
    if (cached) {
      if (category) {
        return cached.filter(function(p) { return p.category === category; });
      }
      return cached;
    }
  }

  const fresh = await getPosts(category);
  cachePostsToStorage(fresh);
  return fresh;
}

window.cachePostsToStorage = cachePostsToStorage;
window.getCachedPostsFromStorage = getCachedPostsFromStorage;
window.getPostsCached = getPostsCached;

/* ---------- AUTHOR DISPLAY NAME HELPER (global) ---------- */
function getAuthorDisplayName(post) {
  if (!post) return "@unknown";
  const display = (post.author_display_name || "").trim();
  if (display) return display;
  return "@" + (post.author_username || "unknown");
}

window.getAuthorDisplayName = getAuthorDisplayName;

/* ---------- COMMENT DISPLAY NAME HELPER (global) ---------- */
function getCommentDisplayName(comment) {
  if (!comment) return "@unknown";
  const display = (comment.author_display_name || "").trim();
  if (display) return display;
  return "@" + (comment.author_username || "unknown");
}

window.getCommentDisplayName = getCommentDisplayName;

/* =========================================================
   USER SEARCH
   ========================================================= */

function fuzzyMatchUser(query, target) {
  if (!query || !target) return false;
  const q = query.toLowerCase();
  const t = target.toLowerCase();
  if (t.indexOf(q) !== -1) return true;
  if (q.length >= 2 && (t.startsWith(q) || t.endsWith(q))) return true;
  return false;
}

async function getUsersBySearch(query) {
  if (!query) return [];
  
  // Fetch all profiles to apply fuzzy matching locally (since SQL can't easily do Levenshtein)
  const { data: profiles, error } = await _sb
    .from("profiles")
    .select("id, username, display_name, bio, avatar_color, avatar_url, created_at");
    
  if (error || !profiles) return [];

  const q = query.trim();

  // Use our fuzzy matcher to filter users
  const matches = profiles.filter(function(u) {
    if (typeof isFuzzyMatch !== "function") return false;
    
    // Check username, display name, and bio
    return isFuzzyMatch(q, u.username) || 
           isFuzzyMatch(q, u.display_name || "") || 
           isFuzzyMatch(q, u.bio || "");
  });

  // Fetch post counts for the matched users
  const userIds = matches.map(m => m.id);
  if (userIds.length > 0) {
    const { data: postCounts } = await _sb.from("posts").select("author_id").in("author_id", userIds);
    const countMap = {};
    (postCounts || []).forEach(p => {
      countMap[p.author_id] = (countMap[p.author_id] || 0) + 1;
    });
    
    matches.forEach(m => {
      m.post_count = countMap[m.id] || 0;
    });
  }

  return matches;
}

window.getUsersBySearch = getUsersBySearch;
window.fuzzyMatchUser = fuzzyMatchUser;

/* =========================================================
   POST EDITING
   ========================================================= */

async function updatePost(postId, updates) {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Please log in to edit this post." };

  if (updates.title !== undefined) {
    const title = updates.title.trim();
    if (title.length < 4 || title.length > 140) {
      return { ok: false, error: "Title must be between 4 and 140 characters." };
    }
  }
  if (updates.category !== undefined && !CATEGORIES[updates.category]) {
    return { ok: false, error: "Please select a valid category." };
  }

  const { data: post, error: lookupError } = await _sb.from("posts")
    .select("author_id")
    .eq("id", postId)
    .maybeSingle();
  if (lookupError) {
    console.error("Could not verify post ownership:", lookupError);
    return { ok: false, error: "Could not verify post ownership. Please try again." };
  }
  if (!post) return { ok: false, error: "Post not found." };
  if (post.author_id !== user.id) return { ok: false, error: "You can only edit your own posts." };

  const payload = {};
  if (updates.title !== undefined) payload.title = updates.title.trim();
  if (updates.category !== undefined) payload.category = updates.category;
  if (updates.image_url !== undefined) payload.image_url = updates.image_url;
  if (updates.content !== undefined) payload.content = (updates.content || "").slice(0, 5000);

  payload.edited_at = new Date().toISOString();

  const { data: updated, error } = await _sb.from("posts")
    .update(payload)
    .eq("id", postId)
    .eq("author_id", user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("Edit failed:", error);
    return { ok: false, error: error.message };
  }
  if (!updated) return { ok: false, error: "Post could not be updated. Please try again." };
  try {
    localStorage.removeItem("sidf_feed_cache");
  } catch (cacheError) {
    console.warn("Could not clear cached feed after editing post:", cacheError);
  }
  return { ok: true };
}

window.updatePost = updatePost;

/* =========================================================
   EDIT POST MODAL
   ========================================================= */

async function openEditModal(postId, event) {
  if (event) event.stopPropagation();
  const existing = document.getElementById("editPostModal");
  if (existing) existing.remove();

  const post = await getPost(postId);
  if (!post) {
    alert("Could not load this post. It may have been deleted.");
    return;
  }
  const user = await getCurrentUser();
  if (!user || post.author_id !== user.id) {
    alert("You can only edit your own posts.");
    return;
  }

  const modal = document.createElement("div");
  modal.className = "modal-overlay";
  modal.id = "editPostModal";

  const categoryOptions = ["politics", "economy", "education", "sports", "jokes", "gender", "health", "news", "entertainment"]
    .map(function(catKey) {
      const selected = catKey === post.category ? " selected" : "";
      const label = (typeof CATEGORIES !== "undefined" && CATEGORIES[catKey]) ? CATEGORIES[catKey].title : catKey;
      return '<option value="' + catKey + '"' + selected + '>' + label + '</option>';
    }).join("");

  const imageUrl = safeImageUrl(post.image_url);
  const hasImage = Boolean(imageUrl);
  const imageHTML = hasImage
    ? '<img src="' + escapeHTML(imageUrl) + '" class="edit-modal-image-preview" id="editImagePreview">'
    : '<p class="edit-modal-no-image">No image attached</p>';

  modal.innerHTML =
    '<div class="modal-content">' +
      '<div class="modal-header">' +
        '<h3>Edit Post</h3>' +
        '<button class="modal-close" title="Close" aria-label="Close" onclick="closeEditModal()">×</button>' +
      '</div>' +
      '<div class="modal-body">' +
        '<label for="editTitleInput">Title</label>' +
        '<input type="text" id="editTitleInput" maxlength="140" value="' + escapeHTML(post.title || "") + '">' +
        '<label for="editContentInput">Content</label>' +
        '<textarea id="editContentInput" rows="4" maxlength="5000" placeholder="Write your post content here...">' + escapeHTML(post.content || "") + '</textarea>' +
        '<label for="editCatSelect">Category</label>' +
        '<select id="editCatSelect">' + categoryOptions + '</select>' +
        '<label>Image</label>' +
        '<div class="edit-modal-image-wrap">' + imageHTML + '</div>' +
        '<div class="edit-modal-image-actions">' +
          '<input type="file" id="editImageInput" accept="image/jpeg,image/png,image/gif,image/webp" style="display:none;">' +
          '<button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById(\'editImageInput\').click()">Change Image</button>' +
          (hasImage ? '<button type="button" class="btn btn-outline btn-sm" onclick="removeEditImage()">Remove Image</button>' : '') +
        '</div>' +
        '<div id="editError" class="auth-error" style="display:none;"></div>' +
      '</div>' +
      '<div class="modal-footer">' +
        '<button class="btn btn-outline" onclick="closeEditModal()">Cancel</button>' +
        '<button class="btn btn-primary" id="editSaveBtn" onclick="saveEdit(\'' + postId + '\')">Save Changes</button>' +
      '</div>' +
    '</div>';

  document.body.appendChild(modal);

  let newImageFile = null;
  let removeImage = false;

  const fileInput = document.getElementById("editImageInput");
  if (fileInput) {
    fileInput.addEventListener("change", function(e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        alert("Image must be under 5 MB");
        fileInput.value = "";
        return;
      }
      newImageFile = file;
      removeImage = false;
      
      // Save the file to the global state so it actually uploads on save
      if (window._editModalState) {
        window._editModalState.newImageFile = file;
        window._editModalState.removeImage = false;
      }

      const reader = new FileReader();
      reader.onload = function(ev) {
        const wrap = modal.querySelector(".edit-modal-image-wrap");
        if (wrap) wrap.innerHTML = '<img src="' + ev.target.result + '" class="edit-modal-image-preview">';
      };
      reader.readAsDataURL(file);
    });
  }

  window._editModalState = {
    postId: postId,
    newImageFile: newImageFile,
    removeImage: false
  };

  window._editModalImageUpdate = function() {
    if (window._editModalState) {
      window._editModalState.newImageFile = newImageFile;
      window._editModalState.removeImage = removeImage;
    }
  };
}

function removeEditImage() {
  const wrap = document.querySelector(".edit-modal-image-wrap");
  if (wrap) wrap.innerHTML = '<p class="edit-modal-no-image">No image attached</p>';
  if (window._editModalState) {
    window._editModalState.newImageFile = null;
    window._editModalState.removeImage = true;
  }
}

function closeEditModal() {
  const modal = document.getElementById("editPostModal");
  if (modal) modal.remove();
  window._editModalState = null;
}

async function saveEdit(postId) {
  const state = window._editModalState || {};
  const titleInput = document.getElementById("editTitleInput");
  const contentInput = document.getElementById("editContentInput");
  const catSelect = document.getElementById("editCatSelect");
  const errEl = document.getElementById("editError");
  const saveBtn = document.getElementById("editSaveBtn");

  if (!titleInput || !catSelect) return;

  const title = titleInput.value.trim();
  const content = contentInput ? contentInput.value.trim() : "";
  const category = catSelect.value;

  if (!title || title.length < 4) {
    errEl.textContent = "Title must be at least 4 characters";
    errEl.style.display = "block";
    return;
  }
  if (title.length > 140) {
    errEl.textContent = "Title must be 140 characters or fewer.";
    errEl.style.display = "block";
    return;
  }
  if (!CATEGORIES[category]) {
    errEl.textContent = "Please select a valid category.";
    errEl.style.display = "block";
    return;
  }

  saveBtn.disabled = true;
  saveBtn.textContent = "Saving...";
  errEl.style.display = "none";

  let newImageUrl = undefined;
  if (state.newImageFile) {
    saveBtn.textContent = "Uploading image...";
    const uploadRes = await uploadImage(state.newImageFile);
    if (!uploadRes.ok) {
      errEl.textContent = uploadRes.error;
      errEl.style.display = "block";
      saveBtn.disabled = false;
      saveBtn.textContent = "Save Changes";
      return;
    }
    newImageUrl = uploadRes.url;
  } else if (state.removeImage) {
    newImageUrl = "";
  }

  const updates = { title: title, category: category, content: content };
  if (newImageUrl !== undefined) updates.image_url = newImageUrl;

  saveBtn.textContent = "Saving...";
  const result = await updatePost(postId, updates);

  if (!result.ok) {
    errEl.textContent = result.error;
    errEl.style.display = "block";
    saveBtn.disabled = false;
    saveBtn.textContent = "Save Changes";
    return;
  }

  closeEditModal();
  window.location.reload();
}


window.closeEditModal = closeEditModal;
window.saveEdit = saveEdit;
window.openEditModal = openEditModal;
window.removeEditImage = removeEditImage;

/* =========================================================
   VIEW COUNTER
   ========================================================= */

async function incrementView(postId) {
  if (!postId) return;
  try {
    const cooldownKey = "sidf_viewed_" + postId;
    const lastViewed = localStorage.getItem(cooldownKey);
    if (lastViewed) {
      const elapsed = Date.now() - parseInt(lastViewed, 10);
      if (elapsed < 60 * 60 * 1000) return;
    }

    const { error } = await _sb.rpc("increment_post_views", { post_id: postId });
    if (error) {
      console.warn("View RPC failed:", error);
      return;
    }

    localStorage.setItem(cooldownKey, String(Date.now()));
  } catch (e) {
    console.warn("View increment failed:", e);
  }
}

function getViewCount(post) {
  if (!post) return 0;
  return post.views || 0;
}

function formatViewCount(n) {
  n = n || 0;
  if (n >= 1000000) return (n / 1000000).toFixed(1) + "M";
  if (n >= 1000) return (n / 1000).toFixed(1) + "K";
  return String(n);
}

window.incrementView = incrementView;
window.getViewCount = getViewCount;
window.formatViewCount = formatViewCount;

/* =========================================================
   MODERATION — Report System
   ========================================================= */

const REPORT_REASONS = [
  "Spam or scam",
  "Harassment or bullying",
  "Hate speech",
  "Misinformation",
  "Inappropriate content",
  "Other"
];

async function reportContent(contentType, contentId, reason, details) {
  const user = await getUserProfile();
  if (!user) return { ok: false, error: "Not logged in" };

  const { data: existing } = await _sb.from("reports")
    .select("id")
    .eq("reporter_id", user.id)
    .eq("content_type", contentType)
    .eq("content_id", contentId)
    .eq("status", "pending")
    .maybeSingle();

  if (existing) {
    return { ok: false, error: "You've already reported this. Our moderators will review it." };
  }

  const { error } = await _sb.from("reports").insert({
    reporter_id: user.id,
    reporter_username: user.username,
    content_type: contentType,
    content_id: contentId,
    reason: reason,
    details: details || null
  });

  if (error) {
    console.error("Report failed:", error);
    return { ok: false, error: error.message };
  }
  
  try {
    let authorId = null;
    if (contentType === "post") {
      const { data: post } = await _sb.from("posts").select("author_id").eq("id", contentId).single();
      if (post) authorId = post.author_id;
    } else {
      const { data: comment } = await _sb.from("comments").select("author_id").eq("id", contentId).single();
      if (comment) authorId = comment.author_id;
    }

    if (authorId) {
      await createNotification({
        userId: authorId,
        actorId: user.id,
        actorUsername: "SIDF Moderators",
        type: "content_reported",
        postId: contentType === "post" ? contentId : null,
        commentId: contentType === "comment" ? contentId : null,
        preview: "Your " + contentType + " was reported and is under review."
      });
    }
  } catch (e) {
    console.warn("Author notification failed:", e);
  }

  return { ok: true };
}

async function getMyReports() {
  const user = await getCurrentUser();
  if (!user) return [];
  const { data, error } = await _sb.from("reports")
    .select("*")
    .eq("reporter_id", user.id)
    .order("created_at", { ascending: false });
  if (error) { console.error(error); return []; }
  return data || [];
}

async function isCurrentUserAdmin() {
  const user = await getCurrentUser();
  if (!user) return false;
  const { data, error } = await _sb.from("profiles")
    .select("is_admin")
    .eq("id", user.id)
    .single();
  if (error || !data) return false;
  return data.is_admin === true;
}

window.REPORT_REASONS = REPORT_REASONS;
window.reportContent = reportContent;
window.getMyReports = getMyReports;
window.isCurrentUserAdmin = isCurrentUserAdmin;

/* =========================================================
   REPORT BUTTON + MODAL
   ========================================================= */

function buildReportButton(contentType, contentId) {
  return '<button class="report-btn" title="Report" onclick="event.stopPropagation(); event.preventDefault(); openReportModal(\'' + contentType + '\', \'' + contentId + '\')">' +
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="icon">' +
      '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/>' +
      '<line x1="4" y1="22" x2="4" y2="15"/>' +
    '</svg>' +
  '</button>';
}

async function openReportModal(contentType, contentId) {
  const existing = document.getElementById("reportModal");
  if (existing) existing.remove();

  const user = await getCurrentUser();
  if (!user) {
    window.location.href = "login.html";
    return;
  }

  const modal = document.createElement("div");
  modal.className = "modal-overlay";
  modal.id = "reportModal";

  const reasonOptions = REPORT_REASONS.map(function(r) {
    return '<option value="' + escapeHTML(r) + '">' + escapeHTML(r) + '</option>';
  }).join("");

  modal.innerHTML =
    '<div class="modal-content report-modal-content">' +
      '<div class="modal-header">' +
        '<h3>Report ' + (contentType === "post" ? "Post" : "Comment") + '</h3>' +
        '<button class="modal-close" title="Close" aria-label="Close" onclick="closeReportModal()">×</button>' +
      '</div>' +
      '<div class="modal-body">' +
        '<label for="reportReason">Reason</label>' +
        '<select id="reportReason">' + reasonOptions + '</select>' +
        '<label for="reportDetails">Additional details (optional)</label>' +
        '<textarea id="reportDetails" maxlength="500" rows="3" placeholder="Tell us more..."></textarea>' +
        '<div id="reportError" class="auth-error" style="display:none;"></div>' +
      '</div>' +
      '<div class="modal-footer">' +
        '<button class="btn btn-outline" onclick="closeReportModal()">Cancel</button>' +
        '<button class="btn btn-primary" id="reportSubmitBtn" onclick="submitReport(\'' + contentType + '\', \'' + contentId + '\')">Submit Report</button>' +
      '</div>' +
    '</div>';

  document.body.appendChild(modal);
}

function closeReportModal() {
  const modal = document.getElementById("reportModal");
  if (modal) modal.remove();
}

async function submitReport(contentType, contentId) {
  const reasonEl = document.getElementById("reportReason");
  const detailsEl = document.getElementById("reportDetails");
  const errEl = document.getElementById("reportError");
  const btn = document.getElementById("reportSubmitBtn");

  if (!reasonEl) return;

  const reason = reasonEl.value;
  const details = detailsEl ? detailsEl.value.trim() : "";

  btn.disabled = true;
  btn.textContent = "Submitting...";
  errEl.style.display = "none";

  const result = await reportContent(contentType, contentId, reason, details);

  if (!result.ok) {
    errEl.textContent = result.error;
    errEl.style.display = "block";
    btn.disabled = false;
    btn.textContent = "Submit Report";
    return;
  }

  btn.textContent = "Reported ✅";
  setTimeout(function() {
    closeReportModal();
  }, 1000);
}

window.buildReportButton = buildReportButton;
window.openReportModal = openReportModal;
window.closeReportModal = closeReportModal;
window.submitReport = submitReport;

/* =========================================================
   MODERATION — Admin Functions
   ========================================================= */

async function getPendingReports() {
  const isAdmin = await isCurrentUserAdmin();
  if (!isAdmin) return [];

  const { data, error } = await _sb.from("reports")
    .select("*")
    .eq("status", "pending")
    .order("created_at", { ascending: false });

  if (error) { console.error(error); return []; }
  return data || [];
}

async function getAllReports() {
  const isAdmin = await isCurrentUserAdmin();
  if (!isAdmin) return [];

  const { data, error } = await _sb.from("reports")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) { console.error(error); return []; }
  return data || [];
}

async function resolveReport(reportId, newStatus) {
    const isAdmin = await isCurrentUserAdmin();
    if (!isAdmin) return { ok: false, error: "Not authorized" };

    const user = await getCurrentUser();
    if (!user) return { ok: false, error: "Not logged in" };

    let report = null;
    try {
      const { data } = await _sb.from("reports")
        .select("reporter_id, reporter_username, reason, content_type, content_id")
        .eq("id", reportId)
        .single();
      report = data;
    } catch (e) { /* ignore */ }

    const { error } = await _sb.from("reports")
      .update({
        status: newStatus,
        resolved_by: user.id,
        resolved_at: new Date().toISOString()
      })
      .eq("id", reportId);

    if (error) {
      console.error("Resolve failed:", error);
      return { ok: false, error: error.message };
    }

    if (report && report.reporter_id) {
      try {
        const previewText = newStatus === "resolved"
          ? "✅ Your report has been reviewed and resolved. Thank you for helping keep SIDF safe."
          : "✅ Your report has been reviewed. No action was taken at this time.";

        await createNotification({
          userId: report.reporter_id,
          actorId: user.id,
          actorUsername: "SIDF Moderators",
          type: "report_update",
          postId: report.content_type === "post" ? report.content_id : null,
          commentId: report.content_type === "comment" ? report.content_id : null,
          preview: previewText
        });
      } catch (e) {
        console.warn("Reporter notification failed:", e);
      }
    }

    return { ok: true };
  }

async function getReportedContent(report) {
  if (!report) return null;
  const table = report.content_type === "post" ? "posts" : "comments";
  const { data, error } = await _sb.from(table)
    .select("*")
    .eq("id", report.content_id)
    .maybeSingle();
  if (error) { console.error(error); return null; }
  return data;
}

window.getPendingReports = getPendingReports;
window.getAllReports = getAllReports;
window.resolveReport = resolveReport;
window.getReportedContent = getReportedContent;

/* =========================================================
   MODERATION — User Management
   ========================================================= */

async function warnUser(userId, reason, reportId) {
  const isAdmin = await isCurrentUserAdmin();
  if (!isAdmin) return { ok: false, error: "Not authorized" };

  const { data: profile } = await _sb.from("profiles")
    .select("warnings, username")
    .eq("id", userId)
    .single();
  if (!profile) return { ok: false, error: "User not found" };

  const newWarningCount = (profile.warnings || 0) + 1;
  const shouldBan = newWarningCount >= 3;

  const updatePayload = { warnings: newWarningCount };
  if (shouldBan) {
    updatePayload.banned = true;
    updatePayload.banned_at = new Date().toISOString();
  }

  const { error: updateError } = await _sb.from("profiles")
    .update(updatePayload)
    .eq("id", userId);

  if (updateError) {
    console.error("Warn failed:", updateError);
    return { ok: false, error: updateError.message };
  }

  try {
    const currentUser = await getUserProfile();
    let confirmedCount = newWarningCount;
    let confirmedBanned = shouldBan;
    try {
      const { data: refreshed } = await _sb.from("profiles")
        .select("warnings, banned")
        .eq("id", userId)
        .single();
      if (refreshed) {
        confirmedCount = refreshed.warnings || newWarningCount;
        confirmedBanned = refreshed.banned === true || shouldBan;
      }
    } catch (e) { /* fall back */ }

    const previewText = confirmedBanned
      ? "You received a warning (" + confirmedCount + "/3). Your account has been banned."
      : "You received a warning. Total: " + confirmedCount + "/3. Reason: " + (reason || "Community guidelines violation");

    await createNotification({
      userId: userId,
      actorId: currentUser ? currentUser.id : userId,
      actorUsername: "SIDF Moderators",
      type: "warning",
      postId: null,
      commentId: null,
      preview: previewText
    });
  } catch (e) {
    console.warn("Warning notification failed:", e);
  }

  if (reportId) {
    await resolveReport(reportId, "resolved");
  }

  return { ok: true, warnings: newWarningCount, banned: shouldBan };
}

async function banUser(userId, reason, reportId) {
  const isAdmin = await isCurrentUserAdmin();
  if (!isAdmin) return { ok: false, error: "Not authorized" };

  const { error } = await _sb.from("profiles")
    .update({
      banned: true,
      banned_at: new Date().toISOString()
    })
    .eq("id", userId);

  if (error) {
    console.error("Ban failed:", error);
    return { ok: false, error: error.message };
  }

  try {
    const currentUser = await getUserProfile();
    await createNotification({
      userId: userId,
      actorId: currentUser ? currentUser.id : userId,
      actorUsername: "SIDF Moderators",
      type: "warning",
      postId: null,
      commentId: null,
      preview: "Your account has been banned for violating community guidelines."
    });
  } catch (e) {
    console.warn("Ban notification failed:", e);
  }

  if (reportId) {
    await resolveReport(reportId, "resolved");
  }

  return { ok: true };
}

async function removeAndWarnUser(contentType, contentId, userId, reason, reportId) {
  const isAdmin = await isCurrentUserAdmin();
  if (!isAdmin) return { ok: false, error: "Not authorized" };

  const table = contentType === "post" ? "posts" : "comments";
  const { error: delError } = await _sb.from(table).delete().eq("id", contentId);
  if (delError) {
    console.error("Delete failed:", delError);
    return { ok: false, error: delError.message };
  }

  const warnResult = await warnUser(userId, reason, reportId);
  return warnResult;
}

async function getReportedContentAuthor(report) {
  if (!report) return null;
  const table = report.content_type === "post" ? "posts" : "comments";
  const { data, error } = await _sb.from(table)
    .select("author_id, author_username")
    .eq("id", report.content_id)
    .maybeSingle();
  if (error) { console.error(error); return null; }
  return data;
}

async function isUserBanned(userId) {
  const { data } = await _sb.from("profiles").select("banned").eq("id", userId).single();
  return data ? data.banned === true : false;
}

window.warnUser = warnUser;
window.banUser = banUser;
window.removeAndWarnUser = removeAndWarnUser;
window.getReportedContentAuthor = getReportedContentAuthor;
window.isUserBanned = isUserBanned;

/* =========================================================
   BAN ENFORCEMENT
   ========================================================= */

async function checkAndEnforceBan() {
  if (window.location.pathname.indexOf("banned.html") !== -1) return;

  try {
    const user = await getCurrentUser();
    if (!user) return;

    const { data: profile } = await _sb.from("profiles")
      .select("banned")
      .eq("id", user.id)
      .single();

    if (profile && profile.banned === true) {
      await _sb.auth.signOut();
      localStorage.removeItem("redditsi_user");
      window.location.href = "banned.html";
      return;
    }
  } catch (e) {
    console.warn("Ban check failed:", e);
  }
}

async function submitBanAppeal(message) {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not logged in" };

  const { error } = await _sb.from("reports").insert({
    reporter_id: user.id,
    reporter_username: "BANNED_" + (user.email || "user"),
    content_type: "post",
    content_id: user.id,
    reason: "Ban appeal",
    details: message || "User is appealing their ban."
  });

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

window.checkAndEnforceBan = checkAndEnforceBan;
window.submitBanAppeal = submitBanAppeal;

/* =========================================================
   CUSTOM CONFIRM MODAL
   ========================================================= */

function showConfirm(opts) {
  return new Promise(function(resolve) {
    const existing = document.getElementById("confirmModal");
    if (existing) existing.remove();

    const modal = document.createElement("div");
    modal.className = "modal-overlay";
    modal.id = "confirmModal";

    const style = opts.confirmStyle || "danger";
    const confirmClass = style === "danger" ? "btn-danger" : "btn-primary";

    modal.innerHTML =
      '<div class="modal-content confirm-modal-content">' +
        '<div class="modal-header">' +
          '<h3>' + escapeHTML(opts.title || "Confirm") + '</h3>' +
          '<button class="modal-close" id="confirmCancel" title="Close" aria-label="Close">×</button>' +
        '</div>' +
        '<div class="modal-body">' +
          '<p class="confirm-message">' + escapeHTML(opts.message || "Are you sure?") + '</p>' +
        '</div>' +
        '<div class="modal-footer">' +
          '<button class="btn btn-outline" id="confirmCancelBtn">Cancel</button>' +
          '<button class="btn ' + confirmClass + '" id="confirmOkBtn">' + escapeHTML(opts.confirmText || "Confirm") + '</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(modal);

    function escHandler(e) {
      if (e.key === "Escape") close(false);
    }

    function close(result) {
      modal.remove();
      document.removeEventListener("keydown", escHandler);
      resolve(result);
    }

    modal.querySelector("#confirmCancel").addEventListener("click", function() { close(false); });
    modal.querySelector("#confirmCancelBtn").addEventListener("click", function() { close(false); });
    modal.querySelector("#confirmOkBtn").addEventListener("click", function() {
      if (opts.onConfirm) opts.onConfirm();
      close(true);
    });

    modal.addEventListener("click", function(e) {
      if (e.target === modal) close(false);
    });

    document.addEventListener("keydown", escHandler);
  });
}

window.showConfirm = showConfirm;

/* =========================================================
   TOAST NOTIFICATIONS
   ========================================================= */

function showToast(message, type) {
  type = type || "info";

  let container = document.getElementById("toastContainer");
  if (!container) {
    container = document.createElement("div");
    container.id = "toastContainer";
    container.className = "toast-container";
    document.body.appendChild(container);
  }

  const toast = document.createElement("div");
  toast.className = "toast toast-" + type;
  toast.innerHTML = escapeHTML(message);
  container.appendChild(toast);

  setTimeout(function() { toast.classList.add("toast-show"); }, 10);

  setTimeout(function() {
    toast.classList.remove("toast-show");
    setTimeout(function() { toast.remove(); }, 300);
  }, 4000);
}

window.showToast = showToast;

/* =========================================================
   LOADING SKELETONS
   ========================================================= */

function buildPostSkeleton() {
  return '<div class="skel-post-card">' +
    '<div class="skel-vote-col">' +
      '<div class="skel skel-vote-btn"></div>' +
      '<div class="skel skel-score"></div>' +
    '</div>' +
    '<div class="skel-content">' +
      '<div class="skel skel-badge"></div>' +
      '<div class="skel skel-title"></div>' +
      '<div class="skel skel-line"></div>' +
      '<div class="skel skel-line short"></div>' +
      '<div class="skel-meta">' +
        '<div class="skel skel-avatar"></div>' +
        '<div class="skel skel-meta-item"></div>' +
        '<div class="skel skel-meta-item"></div>' +
        '<div class="skel skel-meta-item"></div>' +
      '</div>' +
    '</div>' +
  '</div>';
}

function showPostSkeletons(containerId, count) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const n = count || 3;
  let html = '<div class="skeleton-list">';
  for (let i = 0; i < n; i++) html += buildPostSkeleton();
  html += '</div>';
  container.innerHTML = html;
}

window.buildPostSkeleton  = buildPostSkeleton;
window.showPostSkeletons  = showPostSkeletons;

/* =========================================================
   COMMENT SKELETONS
   ========================================================= */

function buildCommentSkeleton() {
  return '<div class="skel-comment">' +
    '<div class="skel skel-avatar-lg"></div>' +
    '<div class="skel-comment-body">' +
      '<div class="skel skel-line-meta"></div>' +
      '<div class="skel skel-line"></div>' +
      '<div class="skel skel-line short"></div>' +
    '</div>' +
  '</div>';
}

function showCommentSkeletons(containerId, count) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const n = count || 3;
  let html = '';
  for (let i = 0; i < n; i++) html += buildCommentSkeleton();
  container.innerHTML = html;
}

window.buildCommentSkeleton  = buildCommentSkeleton;
window.showCommentSkeletons  = showCommentSkeletons;

/* =========================================================
   REPORT SKELETONS
   ========================================================= */

function buildReportSkeleton() {
  return '<div class="skel-report-card">' +
    '<div class="skel skel-badge"></div>' +
    '<div class="skel skel-title"></div>' +
    '<div class="skel skel-line"></div>' +
    '<div class="skel skel-line short"></div>' +
    '<div class="skel-report-actions">' +
      '<div class="skel skel-action-btn"></div>' +
      '<div class="skel skel-action-btn"></div>' +
      '<div class="skel skel-action-btn"></div>' +
    '</div>' +
  '</div>';
}

function showReportSkeletons(containerId, count) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const n = count || 3;
  let html = '';
  for (let i = 0; i < n; i++) html += buildReportSkeleton();
  container.innerHTML = html;
}

window.buildReportSkeleton  = buildReportSkeleton;
window.showReportSkeletons  = showReportSkeletons;

/* =========================================================
   POST DETAIL SKELETON (large card)
   ========================================================= */

function buildPostDetailSkeleton() {
  return '<div class="skel-post-detail">' +
    '<div class="skel-detail-vote">' +
      '<div class="skel skel-vote-btn"></div>' +
      '<div class="skel skel-score"></div>' +
    '</div>' +
    '<div class="skel-detail-body">' +
      '<div class="skel skel-badge"></div>' +
      '<div class="skel skel-title-lg"></div>' +
      '<div class="skel skel-line"></div>' +
      '<div class="skel skel-line"></div>' +
      '<div class="skel skel-line short"></div>' +
      '<div class="skel-detail-meta">' +
        '<div class="skel skel-avatar"></div>' +
        '<div class="skel skel-meta-item"></div>' +
        '<div class="skel skel-meta-item"></div>' +
      '</div>' +
    '</div>' +
  '</div>';
}

function showPostDetailSkeleton(containerId) {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = buildPostDetailSkeleton();
}

window.buildPostDetailSkeleton = buildPostDetailSkeleton;
window.showPostDetailSkeleton = showPostDetailSkeleton;

/* =========================================================
   PROFILE SKELETON (header + post list)
   ========================================================= */

function buildProfileHeaderSkeleton() {
  return '<div class="skel-profile-header">' +
    '<div class="skel skel-avatar-xl"></div>' +
    '<div class="skel-profile-meta">' +
      '<div class="skel skel-title-lg"></div>' +
      '<div class="skel skel-line short"></div>' +
      '<div class="skel skel-line"></div>' +
    '</div>' +
  '</div>';
}

function showProfileSkeleton(containerId) {
  const el = document.getElementById(containerId);
  if (!el) return;
  let html = buildProfileHeaderSkeleton();
  html += '<div class="skeleton-list">';
  for (let i = 0; i < 3; i++) html += buildPostSkeleton();
  html += '</div>';
  el.innerHTML = html;
}

window.buildProfileHeaderSkeleton = buildProfileHeaderSkeleton;
window.showProfileSkeleton = showProfileSkeleton;

/* =========================================================
   USER CARD SKELETON (search page - users tab)
   ========================================================= */

function buildUserCardSkeleton() {
  return '<div class="skel-user-card">' +
    '<div class="skel skel-avatar-lg"></div>' +
    '<div class="skel-user-body">' +
      '<div class="skel skel-title"></div>' +
      '<div class="skel skel-line short"></div>' +
    '</div>' +
  '</div>';
}

function showUserSkeletons(containerId, count) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const n = count || 3;
  let html = '';
  for (let i = 0; i < n; i++) html += buildUserCardSkeleton();
  el.innerHTML = html;
}

window.buildUserCardSkeleton = buildUserCardSkeleton;
window.showUserSkeletons = showUserSkeletons;

/* =========================================================
   NOTIFICATION ROW SKELETON (bell dropdown)
   ========================================================= */

function buildNotifRowSkeleton() {
  return '<div class="skel-notif-row">' +
    '<div class="skel skel-avatar"></div>' +
    '<div class="skel-notif-body">' +
      '<div class="skel skel-line"></div>' +
      '<div class="skel skel-line short"></div>' +
    '</div>' +
  '</div>';
}

function buildNotifSkeletonBlock() {
  let html = '';
  for (let i = 0; i < 3; i++) html += buildNotifRowSkeleton();
  return html;
}

window.buildNotifRowSkeleton = buildNotifRowSkeleton;
window.buildNotifSkeletonBlock = buildNotifSkeletonBlock;

/* =========================================================
   BANNED USER FILTER (Option F)
   ========================================================= */

let _bannedIdsCache = null;
let _bannedIdsCacheTime = 0;

async function getBannedUserIds() {
  const now = Date.now();
  if (_bannedIdsCache && (now - _bannedIdsCacheTime) < 60000) {
    return _bannedIdsCache;
  }
  try {
    const { data } = await _sb
      .from("profiles")
      .select("id")
      .eq("banned", true);
    _bannedIdsCache = new Set((data || []).map(function(p) { return p.id; }));
    _bannedIdsCacheTime = now;
    return _bannedIdsCache;
  } catch (e) {
    console.warn("getBannedUserIds failed:", e);
    return _bannedIdsCache || new Set();
  }
}

function clearBannedIdsCache() {
  _bannedIdsCache = null;
  _bannedIdsCacheTime = 0;
}

window.getBannedUserIds = getBannedUserIds;
window.clearBannedIdsCache = clearBannedIdsCache;

/* =========================================================
   MOBILE KEYBOARD DISMISS (Option H)
   ========================================================= */

(function setupMobileKeyboardDismiss() {
  function isEditable(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
  }

  function handleOutsideTap(e) {
    const active = document.activeElement;
    if (!isEditable(active)) return;
    if (isEditable(e.target)) return;
    active.blur();
  }

  document.addEventListener("touchstart", handleOutsideTap, { passive: true });
  document.addEventListener("mousedown", handleOutsideTap, { passive: true });
})();

/* =========================================================
   FEED FOLLOW BUTTON
   ========================================================= */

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
      
      // Notify the user being followed
      try {
        const myProfile = await getUserProfile();
        const myUsername = (myProfile && myProfile.username) || (user.email ? user.email.split("@")[0] : "someone");
        await createNotification({
          userId: authorId,
          actorId: user.id,
          actorUsername: myUsername,
          type: "follow",
          postId: null,
          commentId: null,
          preview: "started following you."
        });
      } catch (err) {
        console.warn("Follow notification failed:", err);
      }
    }
  } catch (err) { console.warn("Follow toggle failed:", err); }
  btn.disabled = false;
}

window.toggleFeedFollow = toggleFeedFollow;

/* =========================================================
   READ MORE TOGGLE
   ========================================================= */
function toggleReadMore(e, btn) {
  e.stopPropagation();
  e.preventDefault();
  const wrap = btn.closest('.post-content-wrap');
  if (!wrap) return;
  
  const preview = wrap.querySelector('.post-content-preview');
  const full = wrap.querySelector('.post-content-full');
  
  if (preview.style.display === 'none') {
    preview.style.display = 'block';
    full.style.display = 'none';
    btn.textContent = 'Read more';
  } else {
    preview.style.display = 'none';
    full.style.display = 'block';
    btn.textContent = 'Show less';
  }
}
window.toggleReadMore = toggleReadMore;

window.currentUserCache = null;


/* =========================================================
   COMMENT VOTES (LIKE / DISLIKE)
   ========================================================= */



/* =========================================================
   COMMENT VOTES (LIKE / DISLIKE)
   ========================================================= */


window.castCommentVote = castCommentVote;

/* =========================================================
   GLOBAL MENTION AUTOCOMPLETE
   ========================================================= */

let _globalMentionsList = [];

async function loadGlobalMentions() {
  if (_globalMentionsList.length) return _globalMentionsList;
  try {
    const { data } = await _sb.from("profiles").select("username, avatar_url, avatar_color");
    _globalMentionsList = data || [];
  } catch (e) { _globalMentionsList = []; }
  return _globalMentionsList;
}

function attachGlobalMention(textareaId, suggestionsId, containerId) {
  const textarea = document.getElementById(textareaId);
  const suggestions = document.getElementById(suggestionsId);
  if (!textarea || !suggestions) return;

  // Prevent blur when clicking suggestions
  suggestions.addEventListener("mousedown", function(e) { e.preventDefault(); });

  textarea.addEventListener("input", async function() {
    const val = textarea.value;
    const cursorPos = textarea.selectionStart;
    const textBeforeCursor = val.substring(0, cursorPos);
    
    // Check if we are typing an @mention
    const match = textBeforeCursor.match(/@([A-Za-z0-9_]*)$/);
    if (!match) {
      suggestions.style.display = "none";
      return;
    }
    
    const query = match[1].toLowerCase();
    const allUsers = await loadGlobalMentions();
    
    const matches = allUsers.filter(function(u) {
      return u.username.toLowerCase().startsWith(query) && u.username.toLowerCase() !== query;
    }).slice(0, 5);
    
    if (!matches.length) {
      suggestions.style.display = "none";
      return;
    }
    
    suggestions.innerHTML = matches.map(function(u) {
      const avatar = renderAvatar(u.username, "sm", u.avatar_color, u.avatar_url);
      // We use a generic insert function that handles the replacement
            return '<button type="button" class="mention-item" onclick="insertGlobalMention(\'' + textareaId + '\', \'' + suggestionsId + '\', \'' + u.username + '\')">' + avatar + '<span>@' + u.username + '</span></button>';
    }).join("");
    suggestions.style.display = "block";
  });

  // Hide on click outside
  document.addEventListener("click", function(e) {
    if (!suggestions.contains(e.target) && e.target !== textarea) {
      suggestions.style.display = "none";
    }
  });
}

function insertGlobalMention(textareaId, suggestionsId, username) {
  const textarea = document.getElementById(textareaId);
  const val = textarea.value;
  const cursorPos = textarea.selectionStart;
  const textBeforeCursor = val.substring(0, cursorPos);
  const lastAt = textBeforeCursor.lastIndexOf("@");
  
  if (lastAt !== -1) {
    const before = val.substring(0, lastAt);
    const after = val.substring(cursorPos);
    textarea.value = before + "@" + username + " " + after;
    const newCursorPos = lastAt + username.length + 2; 
    textarea.focus();
    textarea.setSelectionRange(newCursorPos, newCursorPos);
  }
  document.getElementById(suggestionsId).style.display = "none";
}

window.attachGlobalMention = attachGlobalMention;
window.insertGlobalMention = insertGlobalMention;

/* =========================================================
   SEND MENTION NOTIFICATIONS FROM ANYWHERE
   ========================================================= */

async function processMentionsInText(text, actorId, actorUsername, contextType) {
  if (!text) return;
  const mentions = extractMentions(text);
  
  for (const u of mentions) {
    if (u.toLowerCase() === actorUsername.toLowerCase()) continue;
    
    try {
      await notifyUserByUsername(u, {
        actorId: actorId,
        actorUsername: actorUsername,
        type: "mention",
        postId: null,
        commentId: null,
        preview: "mentioned you in their " + contextType + "."
      });
    } catch (e) { console.warn("Mention notification failed for " + u, e); }
  }
}

window.processMentionsInText = processMentionsInText;


/* =========================================================
   FUZZY SEARCH (Handles typos and misspellings)
   ========================================================= */

function calculateLevenshteinDistance(a, b) {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const matrix = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

function isFuzzyMatch(query, targetText) {
  if (!targetText) return false;
  const q = query.toLowerCase().trim();
  const text = targetText.toLowerCase().trim();
  
  if (text.includes(q)) return true;
  
  const queryWords = q.split(/\s+/);
  const textWords = text.split(/\s+/);
  
  for (const qWord of queryWords) {
    if (qWord.length < 3) continue;
    
    let allowedTypos = 1;
    if (qWord.length >= 5) allowedTypos = 2;
    if (qWord.length >= 8) allowedTypos = 3;
    
    for (const tWord of textWords) {
      if (calculateLevenshteinDistance(qWord, tWord) <= allowedTypos) {
        return true;
      }
    }
  }
  return false;
}
window.isFuzzyMatch = isFuzzyMatch;


/* =========================================================
   CUSTOM LOGOUT MODAL
   ========================================================= */

function showLogoutModal() {
  // Remove existing modal if any
  const existing = document.getElementById("logoutModal");
  if (existing) existing.remove();

  const modal = document.createElement("div");
  modal.id = "logoutModal";
  modal.className = "modal-overlay";
  
  modal.innerHTML = `
    <div class="modal-content" style="max-width: 400px; text-align: center; padding: 30px;">
      <h3 style="margin-top: 0; font-size: 20px; color: #333;">Log Out</h3>
      <p style="color: #666; margin-bottom: 25px;">Are you sure you want to log out of SIDF?</p>
      <div style="display: flex; gap: 10px; justify-content: center;">
        <button id="cancelLogoutBtn" class="btn btn-outline" style="flex: 1;">Cancel</button>
        <button id="confirmLogoutBtn" class="btn btn-primary" style="flex: 1; background-color: #E74C3C; border-color: #E74C3C;">Log Out</button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  // Wire up buttons
  document.getElementById("cancelLogoutBtn").onclick = function() {
    modal.remove();
  };

  document.getElementById("confirmLogoutBtn").onclick = async function() {
    this.textContent = "Logging out...";
    this.disabled = true;
    try {
      await logOut();
      try {
        localStorage.removeItem("sidf_admin_mode");
      } catch (storageError) {
        console.warn("Could not clear the local admin display flag:", storageError);
      }
      window.location.replace("../index.html");
    } catch (error) {
      console.error("Log out failed:", error);
      this.disabled = false;
      this.textContent = "Log Out";
      showToast("Could not log out. Please try again.", "error");
    }
  };
  
  // Close on outside click
  modal.addEventListener("click", function(e) {
    if (e.target === modal) {
      modal.remove();
    }
  });
}

window.showLogoutModal = showLogoutModal;


/* =========================================================
   TRENDING ALGORITHM (Votes + Comments)
   ========================================================= */

function calculateTrendingScore(post, commentCount) {
  const votes = post.votes || 0;
  const comments = commentCount || 0;
  
  // Weight: Votes are worth 1 point, Comments are worth 3 points (discussion is key)
  const engagementScore = votes + (comments * 3);
  
  // Time decay: Newer posts get a slight boost, older posts fade out
  const hoursOld = (new Date() - new Date(post.created_at)) / (1000 * 60 * 60);
  
  // Avoid division by zero, add 2 hours to the denominator so scores don't explode
  return engagementScore / Math.pow(hoursOld + 2, 1.2);
}
window.calculateTrendingScore = calculateTrendingScore;


/* =========================================================
   NUMBER FORMATTER (1000 -> 1k, 1000000 -> 1M)
   ========================================================= */
function formatNumber(num) {
  if (num === undefined || num === null) return "0";
  const n = Number(num);
  if (n < 1000) return n.toString();
  
  if (n < 1000000) {
    const k = n / 1000;
    // If it's exactly 1k, 2k, etc., drop the .0
    return (k % 1 === 0 ? k : k.toFixed(1)) + "k";
  }
  
  if (n < 1000000000) {
    const m = n / 1000000;
    return (m % 1 === 0 ? m : m.toFixed(1)) + "M";
  }
  
  return n.toString();
}
window.formatNumber = formatNumber;


function showShareModal(postId, postTitle) {
  const existing = document.getElementById("shareModal");
  if (existing) existing.remove();
  const url = window.location.origin + window.location.pathname.replace(/\/[^\/]*$/, "") + "/post.html?id=" + postId;
  const encodedUrl = encodeURIComponent(url);
  const encodedText = encodeURIComponent("Check out this post on SIDF: " + postTitle);
  const fbShare = "https://www.facebook.com/sharer/sharer.php?u=" + encodedUrl;
  const twShare = "https://twitter.com/intent/tweet?text=" + encodedText + "&url=" + encodedUrl;
  const waShare = "https://api.whatsapp.com/send?text=" + encodedText + "%20" + encodedUrl;
  
  const modal = document.createElement("div");
  modal.id = "shareModal"; modal.className = "modal-overlay";
  modal.innerHTML = `<div class="modal-content" style="max-width: 450px; padding: 24px;">
      <div class="modal-header" style="padding: 0 0 16px 0; border-bottom: 1px solid #e4e6eb; margin-bottom: 16px;">
        <h3 style="margin: 0; font-size: 20px; color: #050505;">Share Post</h3>
        <button class="modal-close" id="closeShareModal" style="font-size: 24px; color: #65676B;">&times;</button>
      </div>
      <div style="margin-bottom: 24px;">
        <p style="font-weight: 600; margin-bottom: 12px; color: #050505;">Copy Link</p>
        <button id="copyLinkBtn" class="btn btn-outline" style="width: 100%; padding: 10px;">Copy Link to Clipboard</button>
      </div>
      <div style="margin-bottom: 24px;">
        <p style="font-weight: 600; margin-bottom: 12px; color: #050505;">Share to Social Media</p>
        <div style="display: flex; gap: 20px; justify-content: center;">
          <a href="${fbShare}" target="_blank" style="display:flex; align-items:center; justify-content:center; width:48px; height:48px; border-radius:50%; background:#1877F2; color:white;"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg></a>
          <a href="${twShare}" target="_blank" style="display:flex; align-items:center; justify-content:center; width:48px; height:48px; border-radius:50%; background:#000000; color:white;"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg></a>
          <a href="${waShare}" target="_blank" style="display:flex; align-items:center; justify-content:center; width:48px; height:48px; border-radius:50%; background:#25D366; color:white;"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg></a>
        </div>
      </div>
      <div>
        <p style="font-weight: 600; margin-bottom: 8px; color: #050505;">Share to SIDF</p>
        <textarea id="shareCaption" placeholder="Write a caption (optional)..." style="width: 100%; padding: 12px; border: 1px solid #ccd0d5; border-radius: 8px; font-family: inherit; font-size: 14px; resize: vertical; min-height: 80px; margin-bottom: 12px;"></textarea>
        <button id="shareToSidfBtn" class="btn btn-primary" style="width: 100%; padding: 10px;">Share to SIDF</button>
      </div>
  </div>`;
  document.body.appendChild(modal);
  document.getElementById("closeShareModal").onclick = function() { modal.remove(); };
  document.getElementById("copyLinkBtn").onclick = async function() {
    try { await navigator.clipboard.writeText(url); if (typeof showToast === "function") showToast("Link copied!", "success"); else alert("Link copied!"); modal.remove(); } 
    catch (err) { prompt("Copy this link:", url); }
  };
  document.getElementById("shareToSidfBtn").onclick = async function() {
    const caption = document.getElementById("shareCaption").value.trim();
    this.textContent = "Sharing..."; this.disabled = true;
    const user = await getUserProfile();
    if (!user) { window.location.href = "login.html"; return; }
    const newPost = await addPost({ category: "share", title: caption || "Shared a post: " + postTitle, content: "Shared from post.html?id=" + postId, author_id: user.id, author_username: user.username, image_url: null });
    if (newPost) {
      if (typeof showToast === "function") showToast("Shared to profile!", "success");
      modal.remove(); if (window.location.pathname.includes("home.html")) window.location.reload(); else window.location.href = "home.html";
    } else { alert("Failed."); this.textContent = "Share to SIDF"; this.disabled = false; }
  };
  modal.addEventListener("click", function(e) { if (e.target === modal) modal.remove(); });
}
window.showShareModal = showShareModal;

function sharePost(postId, postTitle) { if (typeof showShareModal === "function") { showShareModal(postId, postTitle); } }
window.sharePost = sharePost;


/* =========================================================
   CLEAN SAVE POST OVERRIDE (Fixes 409 Conflict)
   ========================================================= */

/* =========================================================
   FINAL SAVE POST LOGIC (Table: saves)
   ========================================================= */
async function savePost(postId, btnElement) {
  if (!postId) return;
  const isSaved = btnElement && btnElement.classList.contains("saved");
  if (btnElement) {
    btnElement.disabled = true;
    btnElement.classList.toggle("saved", !isSaved);
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      if (btnElement) btnElement.classList.toggle("saved", isSaved);
      window.location.href = "login.html";
      return;
    }
    
    const { data: existing, error: lookupError } = await _sb.from("saves")
      .select("post_id")
      .eq("user_id", user.id)
      .eq("post_id", postId)
      .maybeSingle();
    if (lookupError) throw lookupError;

    if (existing) {
      const { error } = await _sb.from("saves")
        .delete()
        .eq("user_id", user.id)
        .eq("post_id", postId);
      if (error) throw error;
      if (btnElement) btnElement.classList.remove("saved");
      if (typeof showToast === "function") showToast("Post removed from saved", "info");
    } else {
      const { error } = await _sb.from("saves").insert({ user_id: user.id, post_id: postId });
      if (error) throw error;
      if (btnElement) btnElement.classList.add("saved");
      if (typeof showToast === "function") showToast("Post saved!", "success");
    }
  } catch (error) {
    console.error("Save post failed:", error);
    if (btnElement) btnElement.classList.toggle("saved", isSaved);
    if (typeof showToast === "function") {
      showToast("Could not update saved post. Please try again.", "error");
    }
  } finally {
    if (btnElement) btnElement.disabled = false;
  }
}
window.savePost = savePost;

// Hydrate save buttons on load
async function hydrateSaveButtons() {
  const btns = document.querySelectorAll('.save-btn[data-post-id]');
  if (!btns.length) return;
  const user = await getCurrentUser();
  if (!user) return;
  
  const postIds = Array.from(btns).map(b => b.dataset.postId);
  const { data: savesData, error } = await _sb.from("saves")
    .select("post_id")
    .eq("user_id", user.id)
    .in("post_id", postIds);
  if (error) {
    console.error("Could not load saved posts:", error);
    return;
  }
  const savedSet = new Set((savesData || []).map(s => s.post_id));
  
  btns.forEach(btn => {
    if (savedSet.has(btn.dataset.postId)) {
      btn.classList.add("saved");
    } else {
      btn.classList.remove("saved");
    }
  });
}
window.hydrateSaveButtons = hydrateSaveButtons;
setTimeout(hydrateSaveButtons, 500);


/* =========================================================
   INSTANT OPTIMISTIC VOTING (Speed Upgrade)
   ========================================================= */

window.castVote = castVote;
window.castVote = castVote;
window.castVote = castVote;
window.castVote = castVote;
window.castVote = castVote;
window.castVote = castVote;

window.castVote = castVote;


/* =========================================================
   INSTANT COMMENT VOTING (Speed Upgrade)
   ========================================================= */

window.castCommentVote = castCommentVote;


/* =========================================================
   INSTANT COMMENT VOTE (0ms)
   ========================================================= */

window.castCommentVote = castCommentVote;


/* =========================================================
   ULTIMATE INSTANT VOTE (No Cache Blocking)
   ========================================================= */

window.castVote = castVote;


/* =========================================================
   TRULY INSTANT VOTE (UI First, DB Later)
   ========================================================= */

window.castVote = castVote;


/* =========================================================
   TRULY INSTANT COMMENT VOTE
   ========================================================= */

window.castCommentVote = castCommentVote;


/* =========================================================
   INSTANT COMMENT VOTE (Color + Count)
   ========================================================= */
function castCommentVote(commentId, voteType, authorId, authorUsername, btnElement) {
  if (voteType !== "like" && voteType !== "dislike") return;

  const likeBtn = document.getElementById("like-btn-" + commentId);
  const dislikeBtn = document.getElementById("dislike-btn-" + commentId);
  const likeCountEl = document.getElementById("like-count-" + commentId);
  const dislikeCountEl = document.getElementById("dislike-count-" + commentId);

  const previousState = {
    isLiked: likeBtn && likeBtn.classList.contains("voted-like"),
    isDisliked: dislikeBtn && dislikeBtn.classList.contains("voted-dislike"),
    likes: likeCountEl ? likeCountEl.textContent : null,
    dislikes: dislikeCountEl ? dislikeCountEl.textContent : null
  };
  const currentLikes = parseInt(previousState.likes || "0", 10) || 0;
  const currentDislikes = parseInt(previousState.dislikes || "0", 10) || 0;

  if (voteType === "like" && previousState.isLiked) {
    if (likeBtn) likeBtn.classList.remove("voted-like");
    if (likeCountEl) likeCountEl.textContent = Math.max(0, currentLikes - 1);
  } else if (voteType === "like") {
    if (likeBtn) likeBtn.classList.add("voted-like");
    if (dislikeBtn) dislikeBtn.classList.remove("voted-dislike");
    if (likeCountEl) likeCountEl.textContent = currentLikes + 1;
    if (previousState.isDisliked && dislikeCountEl) {
      dislikeCountEl.textContent = Math.max(0, currentDislikes - 1);
    }
  } else if (previousState.isDisliked) {
    if (dislikeBtn) dislikeBtn.classList.remove("voted-dislike");
    if (dislikeCountEl) dislikeCountEl.textContent = Math.max(0, currentDislikes - 1);
  } else {
    if (dislikeBtn) dislikeBtn.classList.add("voted-dislike");
    if (likeBtn) likeBtn.classList.remove("voted-like");
    if (dislikeCountEl) dislikeCountEl.textContent = currentDislikes + 1;
    if (previousState.isLiked && likeCountEl) {
      likeCountEl.textContent = Math.max(0, currentLikes - 1);
    }
  }

  function restorePreviousState() {
    if (likeBtn) likeBtn.classList.toggle("voted-like", previousState.isLiked);
    if (dislikeBtn) dislikeBtn.classList.toggle("voted-dislike", previousState.isDisliked);
    if (likeCountEl && previousState.likes !== null) likeCountEl.textContent = previousState.likes;
    if (dislikeCountEl && previousState.dislikes !== null) dislikeCountEl.textContent = previousState.dislikes;
  }

  const buttons = [likeBtn, dislikeBtn].filter(Boolean);
  buttons.forEach(function(button) { button.disabled = true; });
  (async function() {
    try {
      const user = await getCurrentUser();
      if (!user) {
        restorePreviousState();
        alert("Please log in to vote.");
        return;
      }

      const { data: existing, error: lookupError } = await _sb.from("comment_votes")
        .select("id, vote_type")
        .eq("user_id", user.id)
        .eq("comment_id", commentId)
        .maybeSingle();
      if (lookupError) throw lookupError;

      if (existing) {
        if (existing.vote_type === voteType) {
          const { error } = await _sb.from("comment_votes").delete().eq("id", existing.id);
          if (error) throw error;
        } else {
          const { error } = await _sb.from("comment_votes").update({ vote_type: voteType }).eq("id", existing.id);
          if (error) throw error;
        }
      } else {
        const { error } = await _sb.from("comment_votes").insert({ user_id: user.id, comment_id: commentId, vote_type: voteType });
        if (error) throw error;
      }
    } catch (e) {
      console.error("Background comment vote failed:", e);
      restorePreviousState();
      alert("Could not save vote: " + (e && e.message ? e.message : "Please check your connection and try again."));
    } finally {
      buttons.forEach(function(button) { button.disabled = false; });
    }
  })();
}
window.castCommentVote = castCommentVote;


/* =========================================================
   INSTANT POST VOTE (Color + Count)
   ========================================================= */
async function castVote(postId, voteType, authorId, authorUsername, btnElement) {
  if (voteType !== "agree" && voteType !== "disagree") return;

  const agreeBtn = document.getElementById("vote-agree-" + postId);
  const disagreeBtn = document.getElementById("vote-disagree-" + postId);
  const likeCountEl = document.getElementById("like-count-" + postId);
  const dislikeCountEl = document.getElementById("dislike-count-" + postId);

  const previousState = {
    agreeClass: agreeBtn && agreeBtn.classList.contains("voted-like"),
    disagreeClass: disagreeBtn && disagreeBtn.classList.contains("voted-dislike"),
    likes: likeCountEl ? likeCountEl.textContent : null,
    dislikes: dislikeCountEl ? dislikeCountEl.textContent : null
  };
  const currentLikes = parseInt((previousState.likes || "0").replace(/,/g, ""), 10) || 0;
  const currentDislikes = parseInt((previousState.dislikes || "0").replace(/,/g, ""), 10) || 0;

  if (voteType === "agree") {
    if (previousState.agreeClass) {
      if (agreeBtn) agreeBtn.classList.remove("voted-like");
      if (likeCountEl) likeCountEl.textContent = formatNumber(Math.max(0, currentLikes - 1));
    } else {
      if (agreeBtn) agreeBtn.classList.add("voted-like");
      if (disagreeBtn) disagreeBtn.classList.remove("voted-dislike");
      if (likeCountEl) likeCountEl.textContent = formatNumber(currentLikes + 1);
      if (previousState.disagreeClass && dislikeCountEl) {
        dislikeCountEl.textContent = formatNumber(Math.max(0, currentDislikes - 1));
      }
    }
  } else if (previousState.disagreeClass) {
    if (disagreeBtn) disagreeBtn.classList.remove("voted-dislike");
    if (dislikeCountEl) dislikeCountEl.textContent = formatNumber(Math.max(0, currentDislikes - 1));
  } else {
    if (disagreeBtn) disagreeBtn.classList.add("voted-dislike");
    if (agreeBtn) agreeBtn.classList.remove("voted-like");
    if (dislikeCountEl) dislikeCountEl.textContent = formatNumber(currentDislikes + 1);
    if (previousState.agreeClass && likeCountEl) {
      likeCountEl.textContent = formatNumber(Math.max(0, currentLikes - 1));
    }
  }

  function restorePreviousVoteState() {
    if (agreeBtn) agreeBtn.classList.toggle("voted-like", previousState.agreeClass);
    if (disagreeBtn) disagreeBtn.classList.toggle("voted-dislike", previousState.disagreeClass);
    if (likeCountEl && previousState.likes !== null) likeCountEl.textContent = previousState.likes;
    if (dislikeCountEl && previousState.dislikes !== null) dislikeCountEl.textContent = previousState.dislikes;
  }

  const buttons = [agreeBtn, disagreeBtn].filter(Boolean);
  buttons.forEach(function(button) { button.disabled = true; });
  try {
    const user = await getCurrentUser();
    if (!user) {
      restorePreviousVoteState();
      alert("Please log in to vote.");
      return;
    }

    const { data: existing, error: lookupError } = await _sb.from("votes")
      .select("id, vote_type")
      .eq("user_id", user.id)
      .eq("post_id", postId)
      .maybeSingle();
    if (lookupError) throw lookupError;

    if (existing) {
      if (existing.vote_type === voteType) {
        const { error } = await _sb.from("votes").delete().eq("id", existing.id);
        if (error) throw error;
      } else {
        const { error } = await _sb.from("votes").update({ vote_type: voteType }).eq("id", existing.id);
        if (error) throw error;
      }
    } else {
      const { error } = await _sb.from("votes").insert({ user_id: user.id, post_id: postId, vote_type: voteType });
      if (error) throw error;
    }

    try {
      localStorage.removeItem(POSTS_CACHE_KEY);
      localStorage.removeItem("sidf_feed_cache");
    } catch (cacheError) {
      console.warn("Could not clear post caches after vote:", cacheError);
    }

    if (authorId && authorId !== user.id) {
      try {
        const currentUsername = user.username || "user";
        await createNotification({
          userId: authorId, actorId: user.id, actorUsername: currentUsername,
          type: "vote", postId: postId, commentId: null, preview: "voted on your post"
        });
      } catch (notifError) {
        console.warn("Notification failed (but vote was saved):", notifError);
      }
    }
  } catch (e) {
    console.error("VOTE SAVE FAILED:", e);
    restorePreviousVoteState();
    alert("Could not save vote: " + (e && e.message ? e.message : "Please check your connection and try again."));
  } finally {
    buttons.forEach(function(button) { button.disabled = false; });
  }
}
window.castVote = castVote;
window.castVote = castVote;
window.castVote = castVote;
window.castVote = castVote;
window.castVote = castVote;
window.castVote = castVote;
window.castVote = castVote;
