import { z } from "zod";

/**
 * True only for http(s) links, which are safe to render as an href.
 * `z.string().url()` also accepts schemes like `javascript:` and `data:`,
 * so AI-suggested links must pass this before being stored or shown.
 */
export function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

export const WebsiteLinksSchema = z.object({
  websites: z.array(
    z.object({
      title: z.string().min(1),
      url: z.string().url(),
      description: z.string().min(1),
    }),
  ),
});

export const PdfLinksSchema = z.object({
  pdfs: z.array(
    z.object({
      title: z.string().min(1),
      url: z.string().url(),
      source: z.string().min(1),
    }),
  ),
});

export type WebsiteLinksResult = z.infer<typeof WebsiteLinksSchema>;
export type PdfLinksResult = z.infer<typeof PdfLinksSchema>;

export type ResourceMetadata = {
  channelTitle?: string;
  thumbnail?: string;
  description?: string;
  source?: string;
  videoId?: string;
};

export type CuratedVideo = {
  id: string;
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnail: string;
  url: string;
};

export type CuratedPdf = {
  id: string;
  title: string;
  source: string;
  url: string;
};

export type CuratedWebsite = {
  id: string;
  title: string;
  description: string;
  url: string;
};
