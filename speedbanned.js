const fs = require('fs');
const path = 'pages/admin.html';
let content = fs.readFileSync(path, 'utf8');

const startStr = 'async function loadBannedUsers() {';
const endStr = 'function showReportsView() {';

const startIndex = content.indexOf(startStr);
const endIndex = content.indexOf(endStr);

if (startIndex === -1 || endIndex === -1) {
  console.log('❌ Could not find banned users function boundaries.');
  // Fallback: just try to replace the query
  const oldQuery = `.select("id, username, banned, banned_at, warnings, avatar_color, avatar_url")`;
  const newQuery = `.select("id, username, banned, banned_at, warnings, avatar_color, avatar_url")`;
  console.log('Skipping fallback.');
} else {
  const newBannedFn = `async function loadBannedUsers() {
      const container = document.getElementById("adminBanned");
      if (!container) return;
      container.innerHTML = '<p class="empty-msg">Loading banned users…</p>';

      const { data, error } = await _sb
        .from("profiles")
        .select("id, username, banned, banned_at, warnings, avatar_color, avatar_url")
        .eq("banned", true)
        .order("banned_at", { ascending: false });

      if (error) {
        console.error("Load banned users failed:", error);
        container.innerHTML = '<p class="empty-msg">Could not load banned users.</p>';
        return;
      }

      if (!data || !data.length) {
        container.innerHTML = '<p class="empty-msg">No banned users. All clear! 🎉</p>';
        return;
      }

      container.innerHTML = data.map(function(u) {
        const bannedAgo = u.banned_at ? timeAgo(u.banned_at) : "unknown";
        const warns = u.warnings || 0;
        const avatarHTML = typeof renderAvatar === "function"
          ? renderAvatar(u.username, "sm", u.avatar_color, u.avatar_url)
          : '';
        return '<div class="banned-user-card">' +
          '<div class="banned-user-top">' +
            '<a class="banned-user-name" href="profile.html?u=' + encodeURIComponent(u.username) + '">' +
              avatarHTML + '<span>u/' + escapeHTML(u.username) + '</span>' +
            '</a>' +
            '<span class="banned-badge">BANNED</span>' +
          '</div>' +
          '<div class="banned-user-meta">' +
            '<span>Banned ' + bannedAgo + '</span>' +
            '<span>·</span>' +
            '<span>' + warns + ' warning' + (warns === 1 ? '' : 's') + '</span>' +
          '</div>' +
          '<div class="banned-user-actions">' +
            '<a class="btn btn-outline" href="profile.html?u=' + encodeURIComponent(u.username) + '">View Profile</a>' +
            '<button class="btn btn-primary" onclick="handleUnban(\\'' + u.id + '\\', \\'' + escapeHTML(u.username) + '\\')">Unban</button>' +
          '</div>' +
        '</div>';
      }).join("");
    }

    `;
  content = content.slice(0, startIndex) + newBannedFn + content.slice(endIndex);
  fs.writeFileSync(path, content, 'utf8');
  console.log('✅ Optimized banned users loading.');
}
