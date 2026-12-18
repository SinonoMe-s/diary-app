// 線画はすべてこのファイルに収録。外部フォントや通信を必要としない。
const glyphs = {
  tasks: '<path d="M20 12v7q0 2-2 2H5q-2 0-2-2V6q0-2 2-2h9"/><path d="m8 11 4 4L21 4"/>',
  brand: '<path d="M2 5.5C6 4.5 9 5.4 12 7.8c3-2.4 6-3.3 10-2.3v14c-4-1-7-.5-10 1.5-3-2-6-2.5-10-1.5z" fill="#e1eee2"/><path d="M12 8v13M5.2 9.5q2-.1 3.8 1M5.2 13.4q2-.1 3.8 1"/><path d="M15.5 2v11l2-1.8 2 1.8V2Z" fill="#cc7549" stroke="#b96738" stroke-width="1"/>',
  book: '<path d="M2.5 4.5q4.9-1.5 9.5 1.5 4.6-3 9.5-1.5v15q-5-1.5-9.5 1-4.5-2.5-9.5-1zM12 6v14"/>',
  chart: '<path d="M3 4v16h18M6.5 14.5l4-5 4 2 6-7"/><circle cx="10.5" cy="9.5" r="1" fill="currentColor"/><circle cx="14.5" cy="11.5" r="1" fill="currentColor"/>',
  mentor: '<path d="M21 11.5C21 16.5 17.1 20 12 20a12 12 0 0 1-4-.7L3 21l1.4-4.8A8 8 0 0 1 3 11.5C3 6.7 7 3 12 3c5.2 0 9 3.7 9 8.5Z"/><path d="M8.5 11.5h.1m3.4 0h.1m3.4 0h.1" stroke-width="2.5"/>',
  settings: '<path d="m10 2-.5 2.4-2.1 1.2-2.4-.7L3 8.3 4.8 10v3.7L3 15.6 5 19l2.5-.7 2 1.2.5 2.5h4l.5-2.5 2.1-1.2 2.4.7 2-3.4-1.8-1.9V10L21 8.3 19 5l-2.4.6-2.1-1.2L14 2Z"/><circle cx="12" cy="12" r="3.4"/>',
  left: '<path d="m14.5 5.5-6.2 6.5 6.2 6.5"/>',
  right: '<path d="m9.5 5.5 6.2 6.5-6.2 6.5"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  refresh: '<path d="M20 10a8 8 0 0 0-14-4l-2 3m0-5v5h5M4 14a8 8 0 0 0 14 4l2-3m0 5v-5h-5"/>',
  feather: '<path d="M5.5 17.5 6.2 11 14 3.4C18-1 24.2 5.2 20.2 9.3L17 12.5h-4l2 2-3.5 3.4zM3 21 15.3 8.6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M7 14h.1m4 0h.1m4 0h.1M7 17h.1m4 0h.1"/>',
  sun: '<circle cx="12" cy="12" r="4.5" fill="#f4cd80"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  cloud: '<path d="M7.3 19H6a4.5 4.5 0 1 1 .6-9 6.1 6.1 0 0 1 11.7 1A4 4 0 1 1 18 19H7.3Z"/>',
  partly: '<path d="M4.6 12.3a4.8 4.8 0 1 1 8.7-3.9" stroke="#bd772a" fill="#f5ce7a"/><path d="M8.7 1v1.6M2.4 4.3l1.1 1M1 10h1.5m12-5.9-1.1 1.1" stroke="#bd772a"/><path d="M10 20H7.5a3.8 3.8 0 1 1 .4-7.6 5.3 5.3 0 0 1 10.3 1.2A3.3 3.3 0 1 1 18 20Z" fill="var(--paper)"/>',
  rain: '<path d="M6 15a3.7 3.7 0 1 1 .7-7.2 5.6 5.6 0 0 1 10.8.7A3.3 3.3 0 1 1 18 15Zm2 3-1 3m6-3-1 3m6-3-1 3"/>',
  smile: '<circle cx="12" cy="12" r="9.3"/><path d="M8.5 9.5v1m7-1v1M8 14a4.8 4.8 0 0 0 8 0"/>',
  moon: '<path d="M20.7 14a9.2 9.2 0 1 1-11-11A8.8 8.8 0 0 0 20.7 14Z"/><path d="M17 2.5v6M14 5.5h6"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m4 12 5 5L20 6" stroke-width="2.2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  expand: '<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>',
  shrink: '<path d="M9 4v5H4m16 0h-5V4M4 15h5v5m6 0v-5h5"/>',
  pencil: '<path d="m4 15-1 6 6-1L21 8a2 2 0 0 0 0-3l-2-2a2 2 0 0 0-3 0ZM14 5l5 5M4 15l5 5"/>',
  sparkles: '<path d="M10 4c0 5 3 8 7 8-4 0-7 3-7 8 0-5-3-8-7-8 4 0 7-3 7-8Zm9-2v5m-2.5-2.5h5M18 17v4m-2-2h4"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
  upload: '<path d="M12 15V3M7 8l5-5 5 5M4 15v5h16v-5"/>',
  pressure: '<path d="M4 18a10 10 0 1 1 16 0Zm8-4 5-6M6 10l1 1M11 6l.3 1"/><circle cx="12" cy="14" r="1.2"/>',
  move: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/>',
  bookmark: '<path d="M5 4q0-1 1.5-1h11Q19 3 19 4v17l-7-5-7 5Z"/>',
  trash: '<path d="M4 6h16m-14 0 1 15h10l1-15M9 6V3h6v3M10 10v7m4-7v7"/>',
};
function icon(name, size = 19) {
  return `<svg class="icon" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${glyphs[name] || ""}</svg>`;
}
for (const el of document.querySelectorAll("[data-icon]")) {
  el.outerHTML = icon(el.dataset.icon, el.dataset.icon === "brand" ? 29 : 19);
}
