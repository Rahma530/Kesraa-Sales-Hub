// Thin wrapper around Microsoft Graph's /onlineMeetings endpoint — plain
// fetch, no SDK, same lightweight pattern as src/lib/googleCalendar.ts and
// src/lib/fireflies.ts. This ONLY creates a real Microsoft Teams meeting
// link (a "join URL"). We do NOT use Teams' own recording/transcript
// features here — Fireflies still records and summarizes the call, exactly
// like it does for Google Meet (see src/lib/fireflies.ts). This keeps the
// rest of the pipeline (webhook, Gemini translation/recommendations)
// completely unchanged — only how the join link itself gets created differs.
//
// Requires FOUR environment variables in production:
//   MS_TEAMS_TENANT_ID     — your Microsoft 365 tenant (Directory) ID
//   MS_TEAMS_CLIENT_ID     — the Azure AD App Registration's Application ID
//   MS_TEAMS_CLIENT_SECRET — a Client Secret created for that App Registration
//   MS_TEAMS_ORGANIZER_ID  — the Object ID (or user principal name, e.g.
//                            sales@yourcompany.com) of the Microsoft 365
//                            user the meetings get created "as" (the
//                            organizer). This can be any one real licensed
//                            user on the tenant — it does not have to be a
//                            Sales employee's own account, and Sales reps
//                            don't need to be signed into anything for this
//                            to work (same idea as the one shared Gmail
//                            account used for Google Calendar).
//
// ---- One-time setup Rahma needs to do herself on portal.azure.com --------
//
// 1. Azure Portal → Azure Active Directory → App registrations → New
//    registration (any name, e.g. "Kesraa Sales Hub — Teams Meetings").
//    Copy the "Application (client) ID" and "Directory (tenant) ID" shown
//    on its Overview page → these are MS_TEAMS_CLIENT_ID and
//    MS_TEAMS_TENANT_ID.
//
// 2. In that App Registration → Certificates & secrets → New client secret
//    → copy the secret VALUE (not the Secret ID) immediately, it's only
//    shown once → this is MS_TEAMS_CLIENT_SECRET.
//
// 3. In that App Registration → API permissions → Add a permission →
//    Microsoft Graph → Application permissions (NOT Delegated — there's no
//    user signed in here, this runs as a background service, same as the
//    Google Calendar integration) → search for and add
//    "OnlineMeetings.ReadWrite.All" → then click "Grant admin consent for
//    <organization>" (you need to be a Global Admin or Teams Admin on the
//    tenant to do this step).
//
// 4. CRITICAL — an Application permission alone is NOT enough for Teams
//    specifically. Microsoft additionally requires an "Application Access
//    Policy" that explicitly allows this app to create meetings on behalf
//    of ONE SPECIFIC user (the organizer from step 5 below) — this is a
//    deliberate extra safety gate Microsoft put on top of Graph's normal
//    permission model, specific to Teams/Calls APIs. Skipping this step is
//    the single most common cause of a 403 Forbidden error here, even when
//    the permission in step 3 shows as "Granted". You need PowerShell for
//    this (the Azure Portal UI has no page for it):
//      Install-Module -Name MicrosoftTeams   (one-time, if not installed)
//      Connect-MicrosoftTeams
//      New-CsApplicationAccessPolicy -Identity "KesraaSalesHubPolicy" `
//        -AppIds "<MS_TEAMS_CLIENT_ID from step 1>" -Description "Kesraa Sales Hub"
//      Grant-CsApplicationAccessPolicy -PolicyName "KesraaSalesHubPolicy" `
//        -Identity "<the organizer's email/UPN — see step 5>"
//    (This can take up to ~30 minutes to actually take effect after
//    granting, per Microsoft's own docs — a 403 right after granting it
//    doesn't necessarily mean it's misconfigured, it may just need time.)
//
// 5. Decide which real, licensed Microsoft 365 user in your tenant will be
//    the "organizer" of every meeting this creates (any user works — it
//    does NOT need to be a Sales employee, think of it like the one shared
//    Gmail account used for Google Calendar). Get that user's Object ID
//    from Azure AD → Users → (the user) → Object ID, or just use their
//    email/UPN directly → this is MS_TEAMS_ORGANIZER_ID.
//
// 6. Put the four values from steps 1, 2, and 5 into .env as
//    MS_TEAMS_TENANT_ID, MS_TEAMS_CLIENT_ID, MS_TEAMS_CLIENT_SECRET,
//    MS_TEAMS_ORGANIZER_ID.
//
// Reference: https://learn.microsoft.com/en-us/graph/api/application-post-onlinemeetings

const TOKEN_URL_BASE = "https://login.microsoftonline.com";
const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

async function getAppOnlyAccessToken(): Promise<string | null> {
  const tenantId = process.env.MS_TEAMS_TENANT_ID;
  const clientId = process.env.MS_TEAMS_CLIENT_ID;
  const clientSecret = process.env.MS_TEAMS_CLIENT_SECRET;

  if (!tenantId || !clientId || !clientSecret) {
    console.error("microsoftTeams: MS_TEAMS_* env vars are not fully configured");
    return null;
  }

  try {
    const res = await fetch(`${TOKEN_URL_BASE}/${tenantId}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        scope: "https://graph.microsoft.com/.default",
        grant_type: "client_credentials",
      }),
    });

    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.access_token) {
      console.error("microsoftTeams: failed to acquire app-only access token", json);
      return null;
    }
    return json.access_token as string;
  } catch (e) {
    console.error("microsoftTeams: error acquiring access token", e);
    return null;
  }
}

export interface CreatedTeamsMeeting {
  meetingLink: string;
}

// Creates a Teams meeting starting now (30 minutes long by default) and
// returns its join link. Fireflies is invited to this link exactly the same
// way it's invited to a Google Meet link (see inviteFirefliesBot in
// src/lib/fireflies.ts) — Fireflies supports joining Teams meetings
// natively, so no change was needed there.
export async function createTeamsMeeting(params: {
  subject: string;
  durationMinutes?: number;
}): Promise<{ success: boolean; meeting?: CreatedTeamsMeeting; error?: string }> {
  const organizerId = process.env.MS_TEAMS_ORGANIZER_ID;
  if (!organizerId) {
    return { success: false, error: "Microsoft Teams isn't configured on the server (missing organizer)" };
  }

  const accessToken = await getAppOnlyAccessToken();
  if (!accessToken) {
    return { success: false, error: "Microsoft Teams isn't configured on the server" };
  }

  const now = new Date();
  const end = new Date(now.getTime() + (params.durationMinutes ?? 30) * 60 * 1000);

  try {
    const res = await fetch(`${GRAPH_BASE}/users/${encodeURIComponent(organizerId)}/onlineMeetings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        startDateTime: now.toISOString(),
        endDateTime: end.toISOString(),
        subject: params.subject,
      }),
    });

    const json = await res.json().catch(() => null);

    if (!res.ok) {
      const message = json?.error?.message || `HTTP ${res.status}`;
      // A 403 here almost always means the Application Access Policy (setup
      // step 4 above) is missing or hasn't propagated yet, NOT a bad
      // client id/secret — see the setup comment at the top of this file.
      console.error("createTeamsMeeting: Microsoft Graph returned an error", message);
      return { success: false, error: message };
    }

    const meetingLink: string | undefined = json?.joinWebUrl;
    if (!meetingLink) {
      return { success: false, error: "Microsoft Graph did not return a meeting join link" };
    }

    return { success: true, meeting: { meetingLink } };
  } catch (e) {
    console.error("createTeamsMeeting: request to Microsoft Graph failed", e);
    return { success: false, error: "Failed to reach Microsoft Graph" };
  }
}
