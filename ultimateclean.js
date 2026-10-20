const fs = require('fs');
const path = require('path');

const files = [
    "index.html",
    "pages/admin.html",
    "pages/post.html",
    "pages/profile.html",
    "pages/search.html",
    "pages/create.html",
    "pages/login.html",
    "pages/forgot-password.html",
    "pages/reset-password.html",
    "pages/banned.html",
    "pages/admin-login.html",
    "pages/home.html",
    "pages/category.html"
];

files.forEach(file => {
    if (fs.existsSync(file)) {
        let content = fs.readFileSync(file, 'utf8');
        
        // Find where the actual HTML starts
        const doctypeIndex = content.indexOf('<!DOCTYPE html>');
        
        if (doctypeIndex > 0) {
            // 1. Chop off everything before <!DOCTYPE html>
            content = content.slice(doctypeIndex);
        }

        // 2. Clean up any stray text between <!DOCTYPE html> and <html>
        // This matches anything between > and <html>
        content = content.replace(/(<!DOCTYPE html>)[\s\S]*?(<html)/i, '$1\n$2');

        // 3. Ensure the <head> tag is clean
        const headIndex = content.indexOf('<head>');
        const metaIndex = content.indexOf('<meta charset="UTF-8">');
        if (headIndex !== -1 && metaIndex !== -1) {
            content = content.slice(0, headIndex) + '<head>\n  ' + content.slice(metaIndex);
        }

        fs.writeFileSync(file, content, 'utf8');
        console.log(`✅ Purged stray text from ${file}`);
    }
});
console.log("✅ Done! All files cleaned.");
