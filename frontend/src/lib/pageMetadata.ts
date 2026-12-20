import type { Metadata } from "next";

export function pageMetadata(
  name: string,
  description: string,
  listed = false,
): Metadata {
  const title = name + " | StellCodex";
  return {
    title,
    description,
    robots: listed ? undefined : { index: false, follow: false },
    openGraph: {
      title,
      description,
      siteName: "StellCodex",
      locale: "tr_TR",
      type: "website",
      images: ["/android-chrome-512x512.png"],
    },
  };
}
