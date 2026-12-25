// Which interface this is. Each comes as its own chunk, so the desktop does not carry the phone's screens
// and the phone does not set up the window's. The choice cannot wait for `get_state`: Android's webview
// says so itself (and `AppState.platform` is 'android' there).
const phone = /Android/i.test(navigator.userAgent)
  || (import.meta.env.DEV && new URLSearchParams(location.search).get('platform') === 'android');

// Two statements on purpose: from one `a ? import() : import()` Vite preloads one list of styles for both,
// and the phone's stylesheet is not in it.
if (phone) void import('./phone/main.ts');
if (!phone) void import('./main.ts');
