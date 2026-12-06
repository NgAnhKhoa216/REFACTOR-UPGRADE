/* ---------- Xuất dữ liệu sang phần mềm desktop (thêm vào bản HTML cũ, không đổi gì khác) ---------- */
function exportOnce(q) {
  // Lấy snapshot đầu tiên từ server (bỏ qua bản cache), tối đa chờ 15 giây.
  return new Promise(function (res, rej) {
    var last = null, done = false, unsub = null;
    function finish(s) { if (done) return; done = true; setTimeout(function () { if (unsub) unsub(); }, 0); res(s); }
    unsub = q.onSnapshot(function (s) { last = s; if (!s.metadata || !s.metadata.fromCache) finish(s); }, function (e) { if (!done) { done = true; rej(e); } });
    setTimeout(function () { if (last) finish(last); else if (!done) { done = true; rej(new Error('Hết thời gian chờ dữ liệu.')); } }, 15000);
  });
}
function exportData() {
  var btn = document.getElementById('btn-export');
  if (!S.db) return alert('Dữ liệu chưa tải xong, thử lại sau vài giây.');
  btn.disabled = true; btn.textContent = 'Đang xuất…';
  Promise.all([exportOnce(S.db.collection('shifts')), exportOnce(S.db.collection('entries'))]).then(function (r) {
    var docs = {}, shifts = {}, months = {};
    if (S.cfg) docs['config/main'] = S.cfg;
    r[0].docs.forEach(function (d) { var v = d.data(); docs['shifts/' + d.id] = v; shifts[d.id] = v; if (v && v.month) months[v.month] = 1; });
    var entries = r[1].docs.map(function (d) { var v = d.data(); docs['entries/' + d.id] = v; if (v && v.month) months[v.month] = 1; return v; });
    // Kết quả do chính công thức của bản HTML tính, để phần mềm mới đối chiếu từng con số.
    var computed = {};
    Object.keys(months).sort().forEach(function (m) {
      computed[m] = Calc.compute(cfg(), entries.filter(function (e) { return e && e.month === m; }), m, shifts).total;
    });
    var out = JSON.stringify({ format: 'tt-bill-export', version: 1, exportedAt: new Date().toISOString(), docs: docs, computed: computed });
    var name = 'tt-bill-export-' + todayKey() + '.json';
    try {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([out], { type: 'application/json' }));
      a.download = name; document.body.appendChild(a); a.click(); a.remove();
    } catch (e) {}
    exportShow(out, name, Object.keys(docs).length, Object.keys(months).length);
  }, function (e) { alert('Không xuất được: ' + (e.message || e.code || e)); })
    .then(function () { btn.disabled = false; btn.textContent = 'Xuất dữ liệu'; });
}
function exportShow(text, name, nDocs, nMonths) {
  // Phòng khi trình duyệt chặn tải file: hiện nội dung để sao chép, dán vào Notepad và lưu thành .json.
  var box = document.createElement('div');
  box.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:9999';
  box.innerHTML = '<div style="background:#fff;color:#111;max-width:640px;width:92%;border-radius:10px;padding:18px;font:14px system-ui">' +
    '<b>Đã xuất ' + nDocs + ' bản ghi, ' + nMonths + ' tháng.</b><p style="margin:8px 0">Nếu file <code>' + name + '</code> chưa tự tải về: bấm "Sao chép", mở Notepad, dán và lưu với tên <code>' + name + '</code> (kiểu tệp: All files). Sau đó mở phần mềm mới &gt; Sao lưu &amp; Phục hồi &gt; Chuyển dữ liệu từ bản HTML.</p>' +
    '<textarea readonly style="width:100%;height:140px;font:12px monospace"></textarea>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button type="button" class="btn" data-x="copy">Sao chép</button><button type="button" class="btn primary" data-x="close">Đóng</button></div></div>';
  box.querySelector('textarea').value = text;
  box.addEventListener('click', function (e) {
    var x = e.target.getAttribute && e.target.getAttribute('data-x');
    if (x === 'close' || e.target === box) box.remove();
    if (x === 'copy') { var t = box.querySelector('textarea'); t.select(); try { navigator.clipboard.writeText(text); } catch (err) { document.execCommand('copy'); } e.target.textContent = 'Đã sao chép'; }
  });
  document.body.appendChild(box);
}
document.getElementById('btn-export').addEventListener('click', exportData);
