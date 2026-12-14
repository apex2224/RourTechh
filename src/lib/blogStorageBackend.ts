export type BlogStorageBackend = "firestore" | "mysql";

export function getBlogStorageBackend(): BlogStorageBackend {
  const configuredBackend =
    process.env.NEXT_PUBLIC_BLOG_STORAGE_BACKEND?.trim() || "firestore";

  if (configuredBackend === "firestore" || configuredBackend === "mysql") {
    return configuredBackend;
  }

  throw new Error(
    "NEXT_PUBLIC_BLOG_STORAGE_BACKEND must be either firestore or mysql.",
  );
}
