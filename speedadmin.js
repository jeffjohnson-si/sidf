const fs = require('fs');
const path = 'pages/admin.html';
let content = fs.readFileSync(path, 'utf8');

const startStr = 'async function loadReports() {';
const endStr = 'function renderReports() {';

const startIndex = content.indexOf(startStr);
const endIndex = content.indexOf(endStr);

if (startIndex === -1 || endIndex === -1) {
  console.log('❌ Could not find function boundaries.');
  process.exit(1);
}

const newLoadFn = `async function loadReports() {
      const container = document.getElementById("adminReports");
      if (!container) return;

      // 1. Show Skeletons instantly
      if (typeof showReportSkeletons === "function") {
        showReportSkeletons("adminReports", 5);
      }

      try {
        // 2. Fetch all reports and all profiles IN PARALLEL
        const [reportsRes, profilesRes] = await Promise.all([
          _sb.from("reports").select("*").order("created_at", { ascending: false }).limit(100),
          _sb.from("profiles").select("id, username, display_name, is_admin")
        ]);

        if (reportsRes.error) throw reportsRes.error;

        allReports = reportsRes.data || [];
        
        // Build a fast lookup map for usernames
        const profileMap = {};
        (profilesRes.data || []).forEach(p => {
          profileMap[p.id] = p;
        });

        // Attach profile data to reports in memory (no extra database calls)
        allReports.forEach(r => {
          r._reporter_profile = profileMap[r.reporter_id] || null;
        });

        // 3. Render the feed
        renderReports();
      } catch (err) {
        console.error("Load reports failed:", err);
        container.innerHTML = '<p class="empty-msg">Failed to load reports.</p>';
      }
    }

    `;

content = content.slice(0, startIndex) + newLoadFn + content.slice(endIndex);
fs.writeFileSync(path, content, 'utf8');
console.log('✅ Optimized admin panel report loading.');
