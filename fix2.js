const fs = require('fs');
const path = 'js/app.js';
let content = fs.readFileSync(path, 'utf8');

// Fix 1: Add the missing followBtnHTML declaration
if (!content.includes('let followBtnHTML = "";')) {
    content = content.replace(
        "const avatarHTML = renderAvatar(post.author_username, \"sm\", null, getCachedAvatarUrl(post.author_username));",
        "const avatarHTML = renderAvatar(post.author_username, \"sm\", null, getCachedAvatarUrl(post.author_username));\n\n  let followBtnHTML = \"\";\n  try {\n    const _u = await getCurrentUser();\n    if (_u && _u.id !== post.author_id) {\n      const { data: _f } = await _sb.from(\"follows\").select(\"id\").eq(\"follower_id\", _u.id).eq(\"following_id\", post.author_id).maybeSingle();\n      if (_f) {\n        followBtnHTML = ''<button class=\"feed-follow-btn following\" onclick=\"toggleFeedFollow(event, \\'' + post.author_id + '\\', this)\">Following</button>'';\n      } else {\n        followBtnHTML = ''<button class=\"feed-follow-btn\" onclick=\"toggleFeedFollow(event, \\'' + post.author_id + '\\', this)\">+ Follow</button>'';\n      }\n    }\n  } catch(e) {}"
    );
    console.log("✅ Added missing followBtnHTML declaration.");
}

// Fix 2: Move the banned cache variables to the top of the file
const cacheStart = content.indexOf('let _bannedIdsCache = null;');
if (cacheStart !== -1) {
    // Remove the old block
    const cacheBlockEnd = content.indexOf('window.clearBannedIdsCache = clearBannedIdsCache;', cacheStart);
    if (cacheBlockEnd !== -1) {
        const blockToMove = content.substring(cacheStart, cacheBlockEnd + 44);
        content = content.replace(blockToMove, '');
        
        // Insert at the top of the file (after the Supabase client init)
        const insertPoint = content.indexOf('const CATEGORIES = {');
        if (insertPoint !== -1) {
            content = content.slice(0, insertPoint) + blockToMove + "\n\n" + content.slice(insertPoint);
            console.log("✅ Moved _bannedIdsCache variables to top of file.");
        }
    }
}

fs.writeFileSync(path, content, 'utf8');
console.log('✅ Fix script complete.');
