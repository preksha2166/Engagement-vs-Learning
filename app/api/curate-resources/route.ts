import { NextRequest, NextResponse } from "next/server";
import { prisma, DifficultyTier, ResourceType } from "@/lib/prisma";
import { requireUser, AuthError } from "@/lib/auth";
import { internalError } from "@/lib/api-errors";
import { canAccessSubject } from "@/lib/access";
import { checkRateLimit, tooManyRequests } from "@/lib/rate-limit";
import {
  WebsiteLinksSchema,
  PdfLinksSchema,
  isHttpUrl,
  type ResourceMetadata,
  type CuratedVideo,
  type CuratedPdf,
  type CuratedWebsite,
} from "@/lib/schemas/resources";

// ─── Constants ───────────────────────────────────────────────────────────────

const YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3/search";
const GEMINI_MODEL = "gemini-2.0-flash";
const GEMINI_API_BASE =
  "https://generativelanguage.googleapis.com/v1beta/models";

const CACHED_VIDEO_THRESHOLD = 3;
const CACHED_WEBSITE_THRESHOLD = 3;
const CACHED_PDF_THRESHOLD = 2;

const TIER_KEYWORDS: Record<DifficultyTier, string> = {
  ADVANCED: "advanced in depth",
  AVERAGE: "tutorial",
  POOR: "basics explained simply",
};

const ALLOWED_WEBSITE_DOMAINS = [
  "geeksforgeeks.org",
  "khanacademy.org",
  "nptel.ac.in",
  "wikipedia.org",
  "w3schools.com",
  "ocw.mit.edu",
];

// ─── Types ───────────────────────────────────────────────────────────────────

interface YouTubeSearchItem {
  id: { videoId: string };
  snippet: {
    title: string;
    channelTitle: string;
    thumbnails?: { medium?: { url?: string } };
  };
}

interface YouTubeSearchResponse {
  items?: YouTubeSearchItem[];
  error?: { message: string };
}

type DbResource = {
  id: string;
  title: string;
  url: string;
  metadata: unknown;
};

// ─── Metadata helpers ────────────────────────────────────────────────────────

function parseMetadata(raw: unknown): ResourceMetadata {
  if (!raw || typeof raw !== "object") return {};
  return raw as ResourceMetadata;
}

function extractVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes("youtube.com")) {
      return parsed.searchParams.get("v");
    }
    if (parsed.hostname.includes("youtu.be")) {
      return parsed.pathname.slice(1) || null;
    }
  } catch {
    return null;
  }
  return null;
}

function toCuratedVideo(resource: DbResource): CuratedVideo | null {
  const meta = parseMetadata(resource.metadata);
  const videoId = meta.videoId ?? extractVideoId(resource.url);
  if (!videoId) return null;

  return {
    id: resource.id,
    videoId,
    title: resource.title,
    channelTitle: meta.channelTitle ?? "YouTube",
    thumbnail:
      meta.thumbnail ?? `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
    url: resource.url,
  };
}

function toCuratedPdf(resource: DbResource): CuratedPdf {
  const meta = parseMetadata(resource.metadata);
  let source = meta.source ?? "PDF";
  if (!meta.source) {
    try {
      source = new URL(resource.url).hostname.replace(/^www\./, "");
    } catch {
      source = "PDF";
    }
  }

  return {
    id: resource.id,
    title: resource.title,
    source,
    url: resource.url,
  };
}

function toCuratedWebsite(resource: DbResource): CuratedWebsite {
  const meta = parseMetadata(resource.metadata);
  return {
    id: resource.id,
    title: resource.title,
    description: meta.description ?? "Study resource for this topic.",
    url: resource.url,
  };
}

// ─── YouTube helper ──────────────────────────────────────────────────────────

async function searchYouTube(
  query: string,
  apiKey: string,
  maxResults: number,
): Promise<YouTubeSearchItem[]> {
  const params = new URLSearchParams({
    part: "snippet",
    q: query,
    maxResults: String(maxResults),
    type: "video",
    videoEmbeddable: "true",
    relevanceLanguage: "en",
    key: apiKey,
  });

  const response = await fetch(`${YOUTUBE_API_BASE}?${params.toString()}`);

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(
      `YouTube API error (${response.status}): ${errorBody.slice(0, 500)}`,
    );
  }

  const data: YouTubeSearchResponse = await response.json();

  if (data.error) {
    throw new Error(`YouTube API error: ${data.error.message}`);
  }

  return data.items ?? [];
}

// ─── Gemini helper ───────────────────────────────────────────────────────────

async function callGemini(systemPrompt: string): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured");
  }

  const url = `${GEMINI_API_BASE}/${GEMINI_MODEL}:generateContent?key=${apiKey}`;

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      generationConfig: {
        responseMimeType: "application/json",
      },
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: "Return the JSON now." }],
        },
      ],
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(
      `Gemini API error (${response.status}): ${errorBody.slice(0, 500)}`,
    );
  }

  const data = await response.json();
  const textContent = data?.candidates?.[0]?.content?.parts?.[0]?.text;

  if (!textContent) {
    throw new Error("Gemini returned an empty or malformed response");
  }

  return textContent;
}

function isAllowedWebsiteUrl(url: string): boolean {
  // Check the scheme too: `javascript://geeksforgeeks.org/...` has an
  // allowed hostname.
  if (!isHttpUrl(url)) return false;
  try {
    const hostname = new URL(url).hostname.replace(/^www\./, "");
    return ALLOWED_WEBSITE_DOMAINS.some(
      (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
    );
  } catch {
    return false;
  }
}

async function fetchWebsitesFromGemini(
  subtopicTitle: string,
  subjectName: string,
): Promise<Array<{ title: string; url: string; description: string }>> {
  const prompt = `Give 3 study website links for: ${subtopicTitle} from ${subjectName}.
Return ONLY JSON: { "websites": [{ "title": "string", "url": "string", "description": "string" }] }
Only real URLs from GeeksforGeeks, Khan Academy, NPTEL, Wikipedia, W3Schools, MIT OpenCourseWare.`;

  const raw = await callGemini(prompt);
  const json = JSON.parse(raw) as unknown;
  const parsed = WebsiteLinksSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error("Gemini website response failed validation");
  }

  return parsed.data.websites
    .filter((site) => isAllowedWebsiteUrl(site.url))
    .slice(0, CACHED_WEBSITE_THRESHOLD);
}

async function fetchPdfsFromGemini(
  subtopicTitle: string,
  subjectName: string,
): Promise<Array<{ title: string; url: string; source: string }>> {
  const prompt = `Give 2-3 free study PDF links for: ${subtopicTitle} from ${subjectName}.
Return ONLY JSON: { "pdfs": [{ "title": "string", "url": "string", "source": "string" }] }
Only real, publicly accessible PDF URLs from reputable educational sources.`;

  const raw = await callGemini(prompt);
  const json = JSON.parse(raw) as unknown;
  const parsed = PdfLinksSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error("Gemini PDF response failed validation");
  }

  return parsed.data.pdfs.filter((pdf) => isHttpUrl(pdf.url)).slice(0, 3);
}

// ─── Route handler ───────────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  try {
    let currentUser;
    try {
      currentUser = await requireUser();
    } catch (err) {
      if (err instanceof AuthError) {
        return NextResponse.json({ error: err.message }, { status: 401 });
      }
      throw err;
    }

    const { searchParams } = req.nextUrl;
    const subtopicId = searchParams.get("subtopicId");
    const tier = searchParams.get("tier");

    if (!subtopicId || !subtopicId.trim()) {
      return NextResponse.json(
        { error: "Missing or empty 'subtopicId' query param." },
        { status: 400 },
      );
    }

    if (!tier || !Object.values(DifficultyTier).includes(tier as DifficultyTier)) {
      return NextResponse.json(
        { error: "'tier' must be one of: POOR, AVERAGE, ADVANCED." },
        { status: 400 },
      );
    }

    const validTier = tier as DifficultyTier;

    const subtopic = await prisma.subtopic.findUnique({
      where: { id: subtopicId },
      include: {
        chapter: {
          include: {
            subject: { select: { id: true, name: true, ownerId: true } },
          },
        },
      },
    });

    if (!subtopic) {
      return NextResponse.json(
        { error: `Subtopic '${subtopicId}' not found.` },
        { status: 404 },
      );
    }

    if (!(await canAccessSubject(currentUser.id, subtopic.chapter.subject))) {
      return NextResponse.json(
        { error: "You do not have access to this resource." },
        { status: 403 },
      );
    }

    const subtopicTitle = subtopic.title;
    const subjectName = subtopic.chapter.subject.name;

    // ── Check caches ───────────────────────────────────────────────────
    const [cachedVideos, cachedWebsites, teacherPdfs, cachedGeminiPdfs] =
      await Promise.all([
        prisma.resource.findMany({
          where: {
            subtopicId,
            type: ResourceType.VIDEO,
            difficultyTier: validTier,
          },
          take: CACHED_VIDEO_THRESHOLD,
        }),
        prisma.resource.findMany({
          where: {
            subtopicId,
            type: ResourceType.WEBSITE,
            difficultyTier: validTier,
          },
          take: CACHED_WEBSITE_THRESHOLD,
        }),
        prisma.resource.findMany({
          where: {
            subtopicId,
            type: ResourceType.PDF,
            uploadedByTeacherId: { not: null },
          },
        }),
        prisma.resource.findMany({
          where: {
            subtopicId,
            type: ResourceType.PDF,
            uploadedByTeacherId: null,
            difficultyTier: validTier,
          },
          take: 3,
        }),
      ]);

    let videos = cachedVideos;
    let websites = cachedWebsites;
    let pdfs = teacherPdfs.length > 0 ? teacherPdfs : cachedGeminiPdfs;

    // Only rate-limit requests that will call YouTube/Gemini; cache hits are free.
    const needsExternalFetch =
      cachedVideos.length < CACHED_VIDEO_THRESHOLD ||
      cachedWebsites.length < CACHED_WEBSITE_THRESHOLD ||
      (teacherPdfs.length === 0 &&
        cachedGeminiPdfs.length < CACHED_PDF_THRESHOLD);
    if (needsExternalFetch) {
      const retryAfter = checkRateLimit("curateResources", currentUser.id);
      if (retryAfter !== null) {
        return tooManyRequests(retryAfter);
      }
    }

    // ── YouTube (only if cache miss) ───────────────────────────────────
    if (cachedVideos.length < CACHED_VIDEO_THRESHOLD) {
      const apiKey = process.env.YOUTUBE_API_KEY;
      if (!apiKey) {
        return NextResponse.json(
          { error: "YOUTUBE_API_KEY is not configured." },
          { status: 500 },
        );
      }

      const tierKeyword = TIER_KEYWORDS[validTier];
      const query = `${subtopicTitle} ${subjectName} ${tierKeyword}`;
      const needed = CACHED_VIDEO_THRESHOLD - cachedVideos.length;

      const youtubeResults = await searchYouTube(query, apiKey, needed);

      const newVideos = await Promise.all(
        youtubeResults.map((item) => {
          const videoId = item.id.videoId;
          const thumbnail =
            item.snippet.thumbnails?.medium?.url ??
            `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`;

          return prisma.resource.create({
            data: {
              subtopicId,
              type: ResourceType.VIDEO,
              title: item.snippet.title,
              url: `https://www.youtube.com/watch?v=${videoId}`,
              difficultyTier: validTier,
              metadata: {
                videoId,
                channelTitle: item.snippet.channelTitle,
                thumbnail,
              },
            },
          });
        }),
      );

      videos = [...cachedVideos, ...newVideos].slice(0, CACHED_VIDEO_THRESHOLD);
    }

    // ── Gemini websites (only if cache miss) ───────────────────────────
    if (cachedWebsites.length < CACHED_WEBSITE_THRESHOLD) {
      const geminiKey = process.env.GEMINI_API_KEY;
      if (!geminiKey) {
        return NextResponse.json(
          { error: "GEMINI_API_KEY is not configured." },
          { status: 500 },
        );
      }

      const websiteResults = await fetchWebsitesFromGemini(
        subtopicTitle,
        subjectName,
      );

      const newWebsites = await Promise.all(
        websiteResults.map((site) =>
          prisma.resource.create({
            data: {
              subtopicId,
              type: ResourceType.WEBSITE,
              title: site.title,
              url: site.url,
              difficultyTier: validTier,
              metadata: { description: site.description },
            },
          }),
        ),
      );

      websites = [...cachedWebsites, ...newWebsites].slice(
        0,
        CACHED_WEBSITE_THRESHOLD,
      );
    }

    // ── Gemini PDF fallback (only if no teacher PDFs + cache miss) ─────
    if (
      teacherPdfs.length === 0 &&
      cachedGeminiPdfs.length < CACHED_PDF_THRESHOLD
    ) {
      const geminiKey = process.env.GEMINI_API_KEY;
      if (!geminiKey) {
        return NextResponse.json(
          { error: "GEMINI_API_KEY is not configured." },
          { status: 500 },
        );
      }

      const pdfResults = await fetchPdfsFromGemini(subtopicTitle, subjectName);

      const newPdfs = await Promise.all(
        pdfResults.map((pdf) =>
          prisma.resource.create({
            data: {
              subtopicId,
              type: ResourceType.PDF,
              title: pdf.title,
              url: pdf.url,
              difficultyTier: validTier,
              metadata: { source: pdf.source },
            },
          }),
        ),
      );

      pdfs = [...cachedGeminiPdfs, ...newPdfs].slice(0, 3);
    }

    return NextResponse.json(
      {
        videos: videos
          .map(toCuratedVideo)
          .filter((v): v is CuratedVideo => v !== null),
        pdfs: pdfs.map(toCuratedPdf),
        websites: websites.map(toCuratedWebsite),
      },
      { status: 200 },
    );
  } catch (err: unknown) {
    return internalError("curate-resources", err);
  }
}
