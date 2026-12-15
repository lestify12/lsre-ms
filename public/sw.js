// LSRE service worker. It caches only the offline page and the app icons: client data is never stored
// on the phone. When a page can't load because the phone is offline, the offline page is shown instead.
// It also shows push notifications (new lead, task due, approvals; new email in the mail app) and opens the app
// when one is tapped.
const CACHE = "lsre-shell-v2";
const SHELL = ["/offline.html", "/icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() => caches.match("/offline.html")));
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: event.data ? event.data.text() : "LSRE" };
  }
  // Only icons of this app (the mail app sends its own).
  const icon = typeof data.icon === "string" && data.icon.startsWith("/icons/") ? data.icon : "/icons/icon-192.png";
  const shown = self.registration.showNotification(data.title || "LSRE", {
    body: data.body || "",
    tag: data.tag,
    icon,
    badge: icon,
    data: { url: data.url || "/" },
  });
  // The unread count on the app icon, where the phone supports it.
  const badge =
    typeof data.badge === "number" && self.navigator.setAppBadge
      ? (data.badge > 0 ? self.navigator.setAppBadge(data.badge) : self.navigator.clearAppBadge()).catch(() => {})
      : Promise.resolve();
  event.waitUntil(Promise.all([shown, badge]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only open pages of this app.
  const url = new URL(event.notification.data && event.notification.data.url ? event.notification.data.url : "/", self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => "focus" in w);
      if (open) return open.navigate(url.href).then((w) => (w || open).focus());
      return self.clients.openWindow(url.href);
    }),
  );
});
