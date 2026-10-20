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
        
        // Find where the real HTML starts
        const doctypeIndex = content.indexOf('<!DOCTYPE html>');
        
        if (doctypeIndex > 0) {
            // If there is text before <!DOCTYPE html>, remove it
            content = content.slice(doctypeIndex);
            fs.writeFileSync(file, content, 'utf8');
            console.log(`✅ Cleaned stray text from ${file}`);
        } else if (doctypeIndex === -1) {
            console.log(`⚠️ No <!DOCTYPE html> found in ${file}`);
        }
    }
});
console.log("Done!");
