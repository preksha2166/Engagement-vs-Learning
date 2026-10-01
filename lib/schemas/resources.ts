import { z } from "zod";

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
