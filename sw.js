self.addEventListener("push", function(event) {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch (error) {
    console.error("Received an invalid push notification payload:", error);
    return;
  }

  const title = payload.title || "SIDF";
  const options = {
    body: payload.body || "There's a new post on SIDF.",
    icon: "/images/sidf-logo.jpg",
    badge: "/images/sidf-logo.jpg",
    tag: payload.tag || "sidf-new-post",
    data: { url: payload.url || "/" }
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", function(event) {
  event.notification.close();

  let targetUrl;
  try {
    targetUrl = new URL(event.notification.data.url || "/", self.location.origin);
    if (targetUrl.origin !== self.location.origin) targetUrl = new URL("/", self.location.origin);
  } catch (error) {
    console.error("Could not resolve notification destination:", error);
    targetUrl = new URL("/", self.location.origin);
  }

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(function(clientList) {
      for (const client of clientList) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          return client.navigate(targetUrl.href).then(function(navigatedClient) {
            return (navigatedClient || client).focus();
          });
        }
      }
      return clients.openWindow(targetUrl.href);
    })
  );
});
