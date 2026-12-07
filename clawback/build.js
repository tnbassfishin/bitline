#!/usr/bin/env node
// Bundles src/ into one standalone, offline HTML file: clawback.html
// Usage: node build.js [--check]   (--check fails if clawback.html is stale)
const fs = require('fs'), path = require('path');
const root = __dirname;
const rd = p => fs.readFileSync(path.join(root, 'src', p), 'utf8');
const html = rd('index.html')
  .replace('{{style}}', () => rd('styles.css'))
  .replace(/\{\{script:([\w.-]+)\}\}/g, (_, n) => '/* --- ' + n + ' --- */\n' + rd('js/' + n))
  // each script block was "<script>\n/* --- name --- */\n"; keep that marker
  ;
const out = path.join(root, 'clawback.html');
if (process.argv.includes('--check')) {
  if (!fs.existsSync(out) || fs.readFileSync(out, 'utf8') !== html) {
    console.error('clawback.html is stale: run node build.js'); process.exit(1);
  }
  console.log('clawback.html is up to date'); process.exit(0);
}
fs.writeFileSync(out, html);
console.log('wrote clawback.html (' + html.length + ' bytes)');
