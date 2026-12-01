// Áp giao diện trước khi vẽ để không chớp màu (cùng khóa với src/core/theme.ts, QĐ-37).
// Tệp riêng thay cho script nhúng trong index.html để bản web chạy được với CSP script-src 'self' (QĐ-61).
;(function () {
  var pref = localStorage.getItem('troly.theme')
  var dark = pref === 'dark' || (pref !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  if (dark) document.documentElement.classList.add('dark')
})()
