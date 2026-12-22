// Every "subscribeToX" poller in the app (settingsService, documentService, etc.)
// silently stops updating when a fetch resolves with response.ok === false —
// it never surfaces the failure to the user. A JWT expires after 24h
// (see backend/services.ts), so once that happens every API call starts
// returning 401 and the affected screen is just stuck on its loading spinner
// forever instead of showing the login screen again.
//
// Patching window.fetch here catches that for every current and future
// caller in one place: any 401 from our own API forces a clean logout.
let handlingExpiredSession = false;

const originalFetch = window.fetch.bind(window);

window.fetch = async (...args: Parameters<typeof fetch>) => {
  const response = await originalFetch(...args);

  if (response.status === 401 && !handlingExpiredSession) {
    const input = args[0];
    const url = typeof input === 'string' ? input : (input as Request).url;
    const isOwnApi = url.includes('/api/');
    const isLoginCall = url.includes('/api/auth/login');
    // Background pollers (subscribeToSettings, subscribeToDocumentTypes, ...)
    // run even while logged out and naturally 401 with no token — that's not
    // an expired session, just an anonymous call. Only treat it as "session
    // expired" when there's actually a stored token that got rejected.
    const hasStoredToken = !!localStorage.getItem('token');
    if (isOwnApi && !isLoginCall && hasStoredToken) {
      handlingExpiredSession = true;
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.reload();
    }
  }

  return response;
};
