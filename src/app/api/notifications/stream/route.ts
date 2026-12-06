import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { subscribeUser } from "@/lib/notification-events";

// GET /api/notifications/stream — Server-Sent Events (SSE).
//
// Pushes a content-free "ping" the instant a Notification row is written
// for this user (see src/lib/prisma.ts), so NotificationBell can react in
// under a second instead of waiting for its next ~10s poll. The poll stays
// in place as a safety net — if this connection drops (a reverse proxy
// closing an idle connection, a network blip, the Hostinger process
// restarting), the dashboard keeps working exactly as it did before this
// endpoint existed, just slower until the stream reconnects.
//
// Must be dynamic (force-dynamic) — this is a long-lived streaming
// response, the opposite of a cacheable static route.
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return new Response("Unauthorized", { status: 401 });
  }
  const userId = session.user.id;

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (payload: string) => {
        try {
          controller.enqueue(encoder.encode(payload));
        } catch {
          // Controller already closed (client disconnected between the
          // ping firing and us writing to it) — cancel() below will have
          // already torn down the subscription/heartbeat; nothing to do.
        }
      };

      // Opens the connection with an immediate event so EventSource on the
      // client fires its onopen/first message right away rather than
      // waiting on the heartbeat.
      send(": connected\n\n");

      unsubscribe = subscribeUser(userId, () => {
        send("data: ping\n\n");
      });

      // SSE connections sitting idle for too long get silently closed by
      // some reverse proxies/load balancers. A periodic comment line (SSE
      // ignores lines starting with ":") keeps the connection visibly
      // active without the client treating it as a real notification.
      heartbeat = setInterval(() => send(": heartbeat\n\n"), 20000);
    },
    cancel() {
      // Fires when the client disconnects (tab closed, navigation, network
      // drop) — without this, the subscription and timer would leak for
      // the life of the server process.
      unsubscribe?.();
      if (heartbeat) clearInterval(heartbeat);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // Disables buffering on nginx-style proxies, which some hosts (and
      // Hostinger's own front end may be one — worth confirming after
      // deploy) put in front of the app; without it, a proxy can hold the
      // whole stream in a buffer and only flush it in chunks, defeating
      // the point of a push.
      "X-Accel-Buffering": "no",
    },
  });
}
