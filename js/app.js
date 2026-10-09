/* =========================================================
   SIDF — Cloud Edition (Supabase)
   All posts, comments, votes, and accounts live in Supabase.
   ========================================================= */

/* ---------- SUPABASE CLIENT ---------- */
const _sb = supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);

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

/* Helper to render a category badge */
function categoryBadge(catKey) {
  const cat = CATEGORIES[catKey] || { title: catKey, icon: null };
  const iconSvg = cat.icon && Icons[cat.icon] ? Icons[cat.icon] : "";
  return '<span class="post-category">' + iconSvg + ' r/' + cat.title + '</span>';
}

/* ---------- AUTH ---------- */
async function getCurrentUser() {
  const { data } = await _sb.auth.getUser();
  return data ? data.user : null;
}

async function getUserProfile() {
  const user = await getCurrentUser();
  if (!user) return null;
  const { data } = await _sb.from("profiles").select("username").eq("id", user.id).single();
  return data ? { id: user.id, username: data.username, email: user.email } : null;
}

async function signUp(username, email, password) {
    const { data, error } = await _sb.auth.signUp({
    email: email,
    password: password,
    options: {
      data: { username: username },
      emailRedirectTo: "https://si-discussion-forum.netlify.app/pages/home.html"
    }
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, needsConfirmation: !data.session };
}

async function logIn(email, password) {
  const { error } = await _sb.auth.signInWithPassword({ email: email, password: password });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

async function logOut() {
  await _sb.auth.signOut();
}

/* ---------- POSTS ---------- */
async function getPosts(category) {
  let query = _sb.from("posts").select("*").order("created_at", { ascending: false });
  if (category) query = query.eq("category", category);
  const { data: posts, error } = await query;
  if (error) { console.error(error); return []; }
  if (!posts || !posts.length) return [];

  // Compute live scores from votes table
  const postIds = posts.map(function(p) { return p.id; });
  const { data: votesData } = await _sb
    .from("votes")
    .select("post_id, vote_type")
    .in("post_id", postIds);

  const scores = {};
  (votesData || []).forEach(function(v) {
    if (!scores[v.post_id]) scores[v.post_id] = 0;
    scores[v.post_id] += (v.vote_type === "agree" ? 1 : -1);
  });

  posts.forEach(function(p) {
    p.votes = scores[p.id] || 0;
    p.live_score = p.votes;
  });

  return posts;
}

async function getPost(id) {
  const { data: post, error } = await _sb.from("posts").select("*").eq("id", id).single();
  if (error) { console.error(error); return null; }

  // Compute live score from votes
  const { data: votesData } = await _sb
    .from("votes")
    .select("vote_type")
    .eq("post_id", id);

  let score = 0;
  (votesData || []).forEach(function(v) {
    score += (v.vote_type === "agree" ? 1 : -1);
  });
  post.votes = score;
  post.live_score = score;

  return post;
}

async function addPost(info) {
  const { data, error } = await _sb.from("posts")
    .insert({
      category: info.category,
      title: info.title,
      author_id: info.author_id,
      author_username: info.author_username
    })
    .select()
    .single();
  if (error) { console.error(error); return null; }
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

async function castVote(postId, voteType) {
  // voteType is "agree" or "disagree"
  const user = await getCurrentUser();
  if (!user) { window.location.href = "login.html"; return null; }

  const { data: post } = await _sb.from("posts").select("votes").eq("id", postId).single();
  if (!post) return null;

  const { data: existing } = await _sb.from("votes")
    .select("*").eq("post_id", postId).eq("user_id", user.id).maybeSingle();

  let delta = 0;

  if (!existing) {
    // First vote
    await _sb.from("votes").insert({ post_id: postId, user_id: user.id, vote_type: voteType });
    delta = voteType === "agree" ? 1 : -1;
  } else if (existing.vote_type === voteType) {
    // Clicked same option — remove vote
    await _sb.from("votes").delete().eq("id", existing.id);
    delta = voteType === "agree" ? -1 : 1;
  } else {
    // Changed vote — flips by 2 (undo old + apply new)
    await _sb.from("votes").update({ vote_type: voteType }).eq("id", existing.id);
    delta = voteType === "agree" ? 2 : -2;
  }

  // No longer update posts.votes — we compute the score live from the votes table
  return post.votes + delta;
}

/* ---------- COMMENTS ---------- */
async function getComments(postId) {
  const { data, error } = await _sb.from("comments")
    .select("*").eq("post_id", postId).order("created_at", { ascending: false });
  if (error) { console.error(error); return []; }
  return data || [];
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
  return data;
}

/* ---------- DELETE ---------- */
async function deletePost(postId) {
  if (!confirm("Delete this post? This cannot be undone.")) return false;
  const { error } = await _sb.from("posts").delete().eq("id", postId);
  if (error) {
    console.error(error);
    alert("Could not delete post: " + error.message);
    return false;
  }
  return true;
}

async function deleteComment(commentId) {
  if (!confirm("Delete this comment?")) return false;
  const { error } = await _sb.from("comments").delete().eq("id", commentId);
  if (error) {
    console.error(error);
    alert("Could not delete comment: " + error.message);
    return false;
  }
  return true;
}

async function handleDeletePost(postId, event) {
  if (event) event.stopPropagation();
  const ok = await deletePost(postId);
  if (ok) {
    const card = document.querySelector('.post-card[data-post-id="' + postId + '"]');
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
  return div.innerHTML;
}

function timeAgo(ts) {
  const s = Math.floor((Date.now() - new Date(ts).getTime()) / 1000);
  if (s < 60) return s + "s ago";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  return Math.floor(s / 86400) + "d ago";
}

async function renderPostCard(post, commentCount, myVote) {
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
    ? '<button class="delete-btn" title="Delete post" onclick="handleDeletePost(\'' + post.id + '\', event)">Delete</button>'
    : '';

  const avatarHTML = renderAvatar(post.author_username, "sm");

  return '<div class="post-card" data-post-id="' + post.id + '">' +
    '<div class="post-vote-col">' +
      '<button class="' + voteBtnClass + '" onclick="event.stopPropagation(); openVotePopup(\'' + post.id + '\', \'' + (myVote || "") + '\', this)">' +
        Icons.vote + '<span>' + voteBtnLabel + '</span>' +
      '</button>' +
      '<div class="post-score ' + scoreClass + '">' + scoreLabel + '</div>' +
    '</div>' +
    '<div class="post-content" onclick="window.location.href=\'post.html?id=' + post.id + '\'" style="cursor:pointer;">' +
      '<div class="post-header">' +
        categoryBadge(post.category) +
        deleteBtn +
      '</div>' +
      '<h4>' + escapeHTML(post.title) + '</h4>' +
      '<p class="post-meta">' +
        '<a class="post-author-chip" href="profile.html?u=' + encodeURIComponent(post.author_username) + '" onclick="event.stopPropagation();">' +
          avatarHTML + '<span>u/' + escapeHTML(post.author_username) + '</span>' +
        '</a>' +
        '<span>' + Icons.clock + ' ' + timeAgo(post.created_at) + '</span>' +
        '<span>' + Icons.comment + ' ' + count + ' comment' + (count === 1 ? '' : 's') + '</span>' +
      '</p>' +
    '</div>' +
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
  const { data: allComments } = await _sb.from("comments").select("post_id").in("post_id", postIds);
  const countMap = {};
  (allComments || []).forEach(function(c) {
    countMap[c.post_id] = (countMap[c.post_id] || 0) + 1;
  });

  const cards = await Promise.all(posts.map(function(p) {
    return renderPostCard(p, countMap[p.id] || 0, myVotes[p.id]);
  }));

  container.innerHTML = cards.join("");
}

async function handleVote(postId, direction, btn) {
  // Legacy — redirects to new system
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
  if (existing) existing.remove();

  const block = document.createElement("div");
  block.className = "nav-auth-block";

  const user = await getUserProfile();

    if (user) {
    // Fetch current user's custom avatar color if any
    let navColor = null;
    try {
      const full = await getMyFullProfile();
      if (full && full.avatar_color) navColor = full.avatar_color;
    } catch (e) { /* ignore */ }
    const avatarHTML = renderAvatar(user.username, "sm", navColor);
    block.innerHTML =
      '<a href="profile.html?u=' + encodeURIComponent(user.username) + '" class="nav-user-chip">' +
        avatarHTML + '<span>u/' + escapeHTML(user.username) + '</span>' +
      '</a>' +
      '<button class="btn btn-outline nav-logout">Log Out</button>';
    block.querySelector(".nav-logout").onclick = async function() {
      await logOut();
      window.location.reload();
    };
  } else {
    block.innerHTML =
      '<a href="login.html" class="btn btn-outline">Log In</a>' +
      '<a href="login.html?mode=signup" class="btn btn-primary">Sign Up</a>';
  }

  nav.appendChild(block);
}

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
window.addPost          = addPost;
window.getMyVotes       = getMyVotes;
window.castVote     = castVote;
window.getComments      = getComments;
window.addComment       = addComment;
window.escapeHTML       = escapeHTML;
window.timeAgo          = timeAgo;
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
/* On pages with a logo (#logoLink), decide where to send the user */
async function attachLogoBehavior() {
  const logo = document.getElementById("logoLink");
  if (!logo) return;

  // Only apply on pages inside /pages/ (relative paths)
  const inPages = window.location.pathname.includes("/pages/");
  if (!inPages) return;

  const user = await getCurrentUser();
  if (user) {
    // Logged in: clicking the logo always goes to home.html
    logo.setAttribute("href", "home.html");
  } else {
    // Logged out: clicking the logo goes to the landing page
    logo.setAttribute("href", "../index.html");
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

  // Position under the button
  const popupRect = popup.getBoundingClientRect();
  let top = rect.bottom + window.scrollY + 6;
  let left = rect.left + window.scrollX;

  // Keep on screen
  if (left + popupRect.width > window.innerWidth - 16) {
    left = window.innerWidth - popupRect.width - 16;
  }
  if (left < 16) left = 16;

  popup.style.top = top + "px";
  popup.style.left = left + "px";

  _activePopup = popup;

  // Close when clicking outside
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
  // Find the post card and refresh it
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

/* Deterministic color from username (same name = same color) */
function getAvatarColor(username) {
  const palette = [
    "#0057B8", /* SIDF blue */
    "#00A651", /* SIDF green */
    "#E67E22", /* orange */
    "#8E44AD", /* purple */
    "#E74C3C", /* red */
    "#16A085", /* teal */
    "#2980B9", /* lighter blue */
    "#F39C12", /* amber */
    "#E84393", /* pink */
    "#34495E"  /* slate */
  ];
  if (!username) return palette[0];
  let hash = 0;
  for (let i = 0; i < username.length; i++) {
    hash = ((hash << 5) - hash) + username.charCodeAt(i);
    hash = hash & hash;
  }
  return palette[Math.abs(hash) % palette.length];
}

/* Render a small avatar circle with the user's first letter */
function renderAvatar(username, size, customColor) {
  const letter = (username || "?").charAt(0).toUpperCase();
  const color = (customColor && customColor.trim()) ? customColor : getAvatarColor(username);
  const cls = size === "lg" ? "avatar avatar-lg" : (size === "sm" ? "avatar avatar-sm" : "avatar");
  return '<span class="' + cls + '" style="background-color:' + color + ';">' + letter + '</span>';
}

/* Fetch a profile by username */
async function getUserProfileByName(username) {
  const { data, error } = await _sb
    .from("profiles")
    .select("id, username, bio, avatar_color, created_at")
    .eq("username", username)
    .maybeSingle();
  if (error) { console.error(error); return null; }
  return data;
}

/* Fetch posts by a specific user id */
async function getUserPosts(userId) {
  const { data, error } = await _sb
    .from("posts")
    .select("*")
    .eq("author_id", userId)
    .order("created_at", { ascending: false });
  if (error) { console.error(error); return []; }
  return data || [];
}

/* Fetch comments by a specific user id */
async function getUserComments(userId) {
  const { data, error } = await _sb
    .from("comments")
    .select("*")
    .eq("author_id", userId)
    .order("created_at", { ascending: false });
  if (error) { console.error(error); return []; }
  return data || [];
}

/* Update the current user's profile */
async function updateMyProfile(bio, avatarColor) {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not logged in" };
  const { error } = await _sb
    .from("profiles")
    .update({ bio: bio, avatar_color: avatarColor })
    .eq("id", user.id);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/* Get the current user's full profile (with bio, color) */
async function getMyFullProfile() {
  const user = await getCurrentUser();
  if (!user) return null;
  const { data, error } = await _sb
    .from("profiles")
    .select("id, username, bio, avatar_color, created_at")
    .eq("id", user.id)
    .single();
  if (error) { console.error(error); return null; }
  return data;
}

/* Expose globally */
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

/* Add a reply to a comment (or to another reply) */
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
  return data;
}

/* Fetch all comments for a post (flat list) */
async function getAllCommentsFlat(postId) {
  const { data, error } = await _sb.from("comments")
    .select("*")
    .eq("post_id", postId)
    .order("created_at", { ascending: true });
  if (error) { console.error(error); return []; }
  return data || [];
}

/* Build a nested tree from a flat comment list */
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

  // Sort each level: newest first
  function sortLevel(list) {
    list.sort(function(a, b) {
      return new Date(b.created_at) - new Date(a.created_at);
    });
    list.forEach(function(c) { sortLevel(c.children); });
  }
  sortLevel(roots);

  return roots;
}

/* Fetch all usernames for @mention autocomplete */
async function getAllUsernames() {
  const { data, error } = await _sb.from("profiles").select("username");
  if (error) { console.error(error); return []; }
  return (data || []).map(function(p) { return p.username; });
}

/* Parse @mentions in text and convert to clickable links (returns HTML) */
function renderTextWithMentions(text) {
  const escaped = escapeHTML(text);
  // Match @username (letters, numbers, underscores, 3-30 chars)
  return escaped.replace(/@([A-Za-z0-9_]{3,30})/g, function(match, username) {
    return '<a href="profile.html?u=' + encodeURIComponent(username) + '" class="mention">@' + username + '</a>';
  });
}

/* Expose globally */
window.addReply                  = addReply;
window.getAllCommentsFlat        = getAllCommentsFlat;
window.buildCommentTree          = buildCommentTree;
window.getAllUsernames           = getAllUsernames;
window.renderTextWithMentions    = renderTextWithMentions;
