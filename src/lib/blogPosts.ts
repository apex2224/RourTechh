import {
  collection,
  getDocs,
  query,
  where,
} from "firebase/firestore";
import { BlogPost } from "@/types";
import { db, hasFirestoreConfig } from "@/lib/firebase";
import { sortBlogPostsNewestFirst } from "@/lib/blogOrdering";
import { getBlogStorageBackend } from "@/lib/blogStorageBackend";
import { loadHostingerPublishedArticles } from "@/lib/blogApiClient";

function isExpectedAbort(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;

  const candidate = error as { name?: unknown; message?: unknown };
  const name = typeof candidate.name === "string" ? candidate.name : "";
  const message =
    typeof candidate.message === "string" ? candidate.message : "";

  return name === "AbortError" || /signal is aborted/i.test(message);
}

export async function loadPublishedBlogPosts(): Promise<BlogPost[] | null> {
  if (getBlogStorageBackend() === "mysql") {
    return sortBlogPostsNewestFirst(await loadHostingerPublishedArticles());
  }

  if (!hasFirestoreConfig) return null;

  try {
    const publishedArticles = await getDocs(
      query(collection(db, "articles"), where("status", "==", "published")),
    );

    return sortBlogPostsNewestFirst(
      publishedArticles.docs.map((article) => article.data() as BlogPost),
    );
  } catch (error) {
    if (isExpectedAbort(error)) return null;
    throw error;
  }
}
