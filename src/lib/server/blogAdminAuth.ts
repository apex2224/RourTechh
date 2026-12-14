import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const ADMIN_APP_NAME = "rourtech-blog-api";

function getAdminUidAllowlist(): Set<string> {
  const configured = process.env.BLOG_ADMIN_UIDS?.trim();
  if (!configured) {
    throw new Error("BLOG_ADMIN_UIDS is not configured on the server.");
  }

  const userIds = configured
    .split(",")
    .map((uid) => uid.trim())
    .filter(Boolean);

  if (userIds.length === 0) {
    throw new Error("BLOG_ADMIN_UIDS must contain at least one Firebase UID.");
  }

  return new Set(userIds);
}

function getFirebaseAdminAuth() {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  if (!projectId) {
    throw new Error("NEXT_PUBLIC_FIREBASE_PROJECT_ID is not configured.");
  }

  const existingApp = getApps().find((app) => app.name === ADMIN_APP_NAME);
  const app =
    existingApp ??
    initializeApp({ projectId }, ADMIN_APP_NAME);

  return getAuth(app);
}

export async function isAuthorizedBlogAdmin(
  request: Request,
): Promise<boolean> {
  const authorization = request.headers.get("authorization");
  const match = authorization?.match(/^Bearer\s+(\S+)$/i);
  if (!match) return false;

  const adminUserIds = getAdminUidAllowlist();
  const token = await getFirebaseAdminAuth().verifyIdToken(match[1]);
  return adminUserIds.has(token.uid);
}
