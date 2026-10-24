import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

type StoredPushSubscription = {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return respond(405, { error: "Method not allowed." });

  const authorization = request.headers.get("Authorization");
  if (!authorization) return respond(401, { error: "Authentication is required." });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  const vapidSubject = Deno.env.get("VAPID_SUBJECT");
  const siteUrl = Deno.env.get("SIDF_SITE_URL");
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !vapidPublicKey ||
      !vapidPrivateKey || !vapidSubject || !siteUrl) {
    console.error("Push notification function is missing required configuration.");
    return respond(500, { error: "Push notifications are not configured." });
  }

  let configuredSiteUrl: URL;
  try {
    configuredSiteUrl = new URL(siteUrl);
    if (configuredSiteUrl.protocol !== "https:") throw new Error("Site URL must use HTTPS.");
  } catch (error) {
    console.error("SIDF_SITE_URL must be an HTTPS URL:", error);
    return respond(500, { error: "Push notification site URL is invalid." });
  }

  let requestBody: { postId?: unknown };
  try {
    requestBody = await request.json();
  } catch (error) {
    console.error("Could not parse push request:", error);
    return respond(400, { error: "A valid JSON request body is required." });
  }
  if (typeof requestBody.postId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestBody.postId)) {
    return respond(400, { error: "A valid post ID is required." });
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) {
    console.error("Could not validate push notification caller:", authError);
    return respond(401, { error: "Authentication is invalid." });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: post, error: postError } = await admin.from("posts")
    .select("id, title, category, author_id, author_username, created_at")
    .eq("id", requestBody.postId)
    .maybeSingle();
  if (postError) {
    console.error("Could not load post for push notification:", postError);
    return respond(500, { error: "Could not load post." });
  }
  if (!post || post.author_id !== authData.user.id) {
    return respond(404, { error: "Post not found or caller is not its author." });
  }

  const createdAt = new Date(post.created_at).getTime();
  if (!Number.isFinite(createdAt) || Date.now() - createdAt > 5 * 60 * 1000) {
    return respond(400, { error: "Only newly created posts can trigger push notifications." });
  }

  const subscriptions: Array<{ endpoint: string; subscription: StoredPushSubscription }> = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data: page, error: subscriptionsError } = await admin
      .from("push_subscriptions")
      .select("endpoint, subscription")
      .order("endpoint")
      .range(offset, offset + pageSize - 1);
    if (subscriptionsError) {
      console.error("Could not load push subscriptions:", subscriptionsError);
      return respond(500, { error: "Could not load push subscriptions." });
    }
    subscriptions.push(...(page || []));
    if (!page || page.length < pageSize) break;
  }

  try {
    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
  } catch (error) {
    console.error("Could not configure Web Push credentials:", error);
    return respond(500, { error: "Push notification credentials are invalid." });
  }
  const postUrl = new URL("/pages/post.html", configuredSiteUrl);
  postUrl.searchParams.set("id", post.id);
  const payload = JSON.stringify({
    title: "New post on SIDF",
    body: "@" + post.author_username + " posted in r/" + post.category + ": " + post.title,
    url: postUrl.href,
    tag: "sidf-post-" + post.id
  });

  const { error: broadcastError } = await admin.from("push_broadcasts")
    .insert({ post_id: post.id });
  if (broadcastError?.code === "23505") {
    return respond(200, { sent: 0, duplicate: true });
  }
  if (broadcastError) {
    console.error("Could not register new-post push broadcast:", broadcastError);
    return respond(500, { error: "Could not register push broadcast." });
  }

  let sent = 0;
  let failed = 0;
  let expired = 0;
  const endpoints = subscriptions;
  for (let start = 0; start < endpoints.length; start += 25) {
    const batch = endpoints.slice(start, start + 25);
    const results = await Promise.allSettled(batch.map(async (entry) => {
      try {
        await webpush.sendNotification(entry.subscription, payload);
        sent++;
      } catch (error) {
        failed++;
        const statusCode = typeof error === "object" && error !== null && "statusCode" in error
          ? Number(error.statusCode)
          : 0;
        if (statusCode === 404 || statusCode === 410) {
          const { error: deleteError } = await admin.from("push_subscriptions")
            .delete()
            .eq("endpoint", entry.endpoint);
          if (deleteError) {
            console.error("Could not remove expired push subscription:", deleteError);
          } else {
            expired++;
          }
        } else {
          console.error("Push delivery failed:", error);
        }
      }
    }));
    results.forEach((result) => {
      if (result.status === "rejected") {
        failed++;
        console.error("Push delivery task failed:", result.reason);
      }
    });
  }

  if (endpoints.length > 0 && sent === 0 && failed > 0) {
    const { error: releaseError } = await admin.from("push_broadcasts")
      .delete()
      .eq("post_id", post.id);
    if (releaseError) {
      console.error("Could not release failed push broadcast for retry:", releaseError);
      return respond(500, { error: "Push delivery failed and retry state could not be restored." });
    }
    return respond(503, { error: "Push delivery failed; the broadcast can be retried." });
  }

  return respond(200, { sent, failed, expired });
});
