// 配布用のHTMLを作る。
//   node scripts/build.js                       → dist/othello-coach.html（JSを埋め込んだ1ファイル版。Edaxは使えず内蔵AIで動く）
//   node scripts/build.js <出力先> --fragment --no-inline
//       → <html>/<head>/<body> を付けず、JSは外部ファイル参照のまま（Artifact公開用。src/ と engine/ を一緒に置く）
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const out = args.find((a) => !a.startsWith('--')) || path.join(root, 'dist', 'othello-coach.html');
const fragment = args.includes('--fragment');
const inline = !args.includes('--no-inline');
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
if (inline) {
  html = html.replace(/<script src="(src\/[^"]+)"><\/script>/g, (_, f) =>
    '<script>\n' + fs.readFileSync(path.join(root, f), 'utf8').replace(/<\/script/gi, '<\\/script') + '\n</script>');
}
if (fragment) {
  html = html.replace(/<!doctype html>\s*<html[^>]*>\s*<head>\s*/i, '')
    .replace(/<meta charset="utf-8">\s*<meta name="viewport"[^>]*>\s*/i, '')
    .replace(/<\/head>\s*<body>\s*/i, '')
    .replace(/<\/body>\s*<\/html>\s*$/i, '');
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log('wrote', out, (html.length / 1024).toFixed(1) + 'KB');
