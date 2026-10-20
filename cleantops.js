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
        
        // Find the exact index of the doctype
        const doctypeIndex = content.indexOf('<!DOCTYPE html>');
        
        if (doctypeIndex > 0) {
            // Chop off everything before <!DOCTYPE html>
            content = content.slice(doctypeIndex);
            fs.writeFileSync(file, content, 'utf8');
            console.log(`✅ Removed stray text from top of ${file}`);
        }
    }
});
console.log("✅ Done cleaning all files.");
