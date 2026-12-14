import { auth } from "@/lib/firebase";
import type { BlogImageUpdates } from "@/lib/blogImages";
import type { BlogPost } from "@/types";

async function getAdminToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error("Please sign in with an authorized admin account.");
  return user.getIdToken();
}

async function readApiError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error.length > 0) {
      return body.error;
    }
  } catch {
    // Use the status-based message below when the response is not JSON.
  }
  return `Hostinger blog API request failed (${response.status}).`;
}

export async function loadAdminBlogArticles(): Promise<BlogPost[]> {
  const token = await getAdminToken();
  const response = await fetch("/api/v1/admin/blog", {
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(await readApiError(response));

  const articles: unknown = await response.json();
  if (!Array.isArray(articles)) {
    throw new Error("Hostinger returned an invalid CMS article list.");
  }
  return articles as BlogPost[];
}

export async function saveAdminBlogChanges(
  upserts: BlogPost[],
  deleteIds: string[],
  imageChanges: BlogImageUpdates,
): Promise<void> {
  const token = await getAdminToken();
  const response = await fetch("/api/v1/admin/blog", {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ upserts, deleteIds, imageChanges }),
  });
  if (!response.ok) throw new Error(await readApiError(response));
}

export async function loadHostingerPublishedArticles(): Promise<BlogPost[]> {
  const response = await fetch("/api/v1/blog", { cache: "no-store" });
  if (!response.ok) throw new Error(await readApiError(response));

  const articles: unknown = await response.json();
  if (!Array.isArray(articles)) {
    throw new Error("Hostinger returned an invalid public article list.");
  }
  return articles as BlogPost[];
}
