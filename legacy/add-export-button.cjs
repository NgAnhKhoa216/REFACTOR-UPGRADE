// Tạo bản HTML cũ có thêm nút "Xuất dữ liệu" (không đổi code nào khác).
//   node legacy/add-export-button.cjs "<file gốc>.html" "<file ra>.html"
'use strict';
const fs = require('fs');
const path = require('path');
const [src, dst] = process.argv.slice(2);
if (!src || !dst) { console.error('Cách dùng: node legacy/add-export-button.cjs <vào.html> <ra.html>'); process.exit(1); }
let html = fs.readFileSync(src, 'utf8');
const BTN_ANCHOR = '<button type="button" class="btn" id="btn-settings"';
const JS_ANCHOR = 'init();\n})();';
if (html.includes('id="btn-export"')) { console.error('File đã có nút xuất.'); process.exit(1); }
if (!html.includes(BTN_ANCHOR) || !html.includes(JS_ANCHOR)) { console.error('Không nhận ra cấu trúc file HTML.'); process.exit(1); }
const js = fs.readFileSync(path.join(__dirname, 'export-button.js'), 'utf8');
html = html.replace(BTN_ANCHOR, '<button type="button" class="btn" id="btn-export">Xuất dữ liệu</button>\n      ' + BTN_ANCHOR);
html = html.replace(JS_ANCHOR, js + '\ninit();\n})();');
fs.writeFileSync(dst, html);
console.log('Đã ghi', dst);
